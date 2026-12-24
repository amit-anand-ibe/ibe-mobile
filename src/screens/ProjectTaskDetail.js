import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import Checkbox from "expo-checkbox";
import { format, isValid } from "date-fns";
import { useTranslation } from "react-i18next";

import { APP } from "../constants";
import CustomBackButton from "../components/CustomBackButton";
import CustomDateTimePicker from "../components/CustomDateTimePicker";
import Loader from "../components/Loader";
import ScreenHeader from "../components/ScreenHeader";
import { convertToDateFNSFormat } from "../utils/FormatUtils";
import { screenDimension } from "../utils/ScreenUtils";
import { showToast } from "../utils/MessageUtils";
import {
  fetchProjectTaskDetail,
  fetchProjectTaskSignOffs,
  fetchProjectTaskTimeEntries,
  saveProjectTaskActualQuantity,
  saveProjectTaskDone,
  saveProjectTaskTimeEntry,
} from "../utils/ProjectJobUtils";

const MAX_TIME_ENTRY_HOURS = 24;
const DESCRIPTION_PREVIEW_LINES = 4;

const formatDate = (value) => {
  const parsedDate = new Date(value);
  if (!value || !isValid(parsedDate)) {
    return "";
  }
  return format(parsedDate, convertToDateFNSFormat(APP.LOGIN_USER_DATE_FORMAT));
};

const formatDateTime = (value) => {
  const parsedDate = new Date(value);
  if (!value || !isValid(parsedDate)) {
    return "";
  }
  return format(
    parsedDate,
    `${convertToDateFNSFormat(APP.LOGIN_USER_DATE_FORMAT)} HH:mm`
  );
};

const parseDecimal = (value) => {
  const normalized = String(value ?? "")
    .trim()
    .replace(",", ".");
  if (!normalized) {
    return null;
  }
  const number = Number(normalized);
  return Number.isFinite(number) ? number : null;
};

const formatNumber = (value) =>
  value === null || value === undefined ? "" : String(value);

const ReadOnlyRow = ({ label, value }) => {
  if (!value && value !== 0) {
    return null;
  }

  return (
    <View style={styles.readOnlyRow}>
      <Text style={styles.readOnlyLabel}>{label}</Text>
      <Text style={styles.readOnlyValue}>{value}</Text>
    </View>
  );
};

const ProjectTaskDetail = ({ navigation, route }) => {
  const { t } = useTranslation();
  const taskId = route?.params?.taskId || "";
  const projectExtId = route?.params?.projectExtId || "";

  const [task, setTask] = useState(null);
  const [timeEntries, setTimeEntries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);
  const [savingDone, setSavingDone] = useState(false);
  const [actualQuantityInput, setActualQuantityInput] = useState("");
  const [savingQuantity, setSavingQuantity] = useState(false);
  const [entryDate, setEntryDate] = useState(new Date());
  const [entryHours, setEntryHours] = useState("");
  const [entryRemark, setEntryRemark] = useState("");
  const [entryBillable, setEntryBillable] = useState(false);
  const [savingTime, setSavingTime] = useState(false);
  const [descriptionVisible, setDescriptionVisible] = useState(false);
  const [signOff, setSignOff] = useState(null);

  const loadTask = useCallback(
    async ({ isRefresh = false } = {}) => {
      if (!taskId) {
        setError(t("project_jobs_task_not_found"));
        setLoading(false);
        return;
      }

      if (isRefresh) {
        setRefreshing(true);
      }
      setError(null);

      try {
        const [detail, entries, signOffs] = await Promise.all([
          fetchProjectTaskDetail(taskId),
          fetchProjectTaskTimeEntries(taskId).catch((entriesError) => {
            console.error("Error loading task time entries:", entriesError);
            return [];
          }),
          fetchProjectTaskSignOffs([{ id: taskId }]).catch((signOffError) => {
            console.error("Error loading task sign-off:", signOffError);
            return {};
          }),
        ]);

        if (!detail) {
          setError(t("project_jobs_task_not_found"));
          return;
        }

        setTask(detail);
        setSignOff(signOffs[taskId] || null);
        setActualQuantityInput(formatNumber(detail.actualQuantityValue));
        setEntryBillable(detail.timeBillableDefault);
        setTimeEntries(entries);
      } catch (loadError) {
        console.error("Error loading project task detail:", loadError);
        setError(t("project_jobs_error"));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [taskId, t]
  );

  useEffect(() => {
    loadTask();
  }, [loadTask]);

  const headerLeft = useCallback(
    () => (
      <View style={styles.headerLeftContainer}>
        <CustomBackButton navigation={navigation} t={t} />
        <Text style={styles.headerText} numberOfLines={1} ellipsizeMode="tail">
          {task?.extId || t("project_jobs_task_detail")}
        </Text>
      </View>
    ),
    [navigation, task?.extId, t]
  );

  useEffect(() => {
    navigation.setOptions({ headerTitle: "", headerLeft });
  }, [headerLeft, navigation]);

  const showSaveError = (saveError) => {
    showToast(
      t("project_jobs_save_failed", {
        message: saveError?.message || "",
      }),
      "error"
    );
  };

  const persistDone = async (done) => {
    setSavingDone(true);
    try {
      await saveProjectTaskDone(task, done);
      showToast(
        done ? t("project_jobs_done_saved") : t("project_jobs_done_undone")
      );
      await loadTask({ isRefresh: true });
    } catch (saveError) {
      console.error("Error saving task done:", saveError);
      showSaveError(saveError);
    } finally {
      setSavingDone(false);
    }
  };

  const onToggleDone = (done) => {
    if (savingDone || !task) {
      return;
    }
    if (done) {
      persistDone(true);
      return;
    }
    Alert.alert(
      t("project_jobs_undo_done_title"),
      t("project_jobs_undo_done_message"),
      [
        { text: t("cancel"), style: "cancel" },
        { text: t("confirm"), onPress: () => persistDone(false) },
      ]
    );
  };

  const actualQuantityNumber = parseDecimal(actualQuantityInput);
  const actualQuantityChanged =
    actualQuantityNumber !== (task?.actualQuantityValue ?? null);

  const saveActualQuantity = async () => {
    Keyboard.dismiss();
    if (actualQuantityNumber === null || actualQuantityNumber < 0) {
      showToast(t("project_jobs_actual_qty_invalid"), "error");
      return;
    }

    setSavingQuantity(true);
    try {
      await saveProjectTaskActualQuantity(task, actualQuantityNumber);
      showToast(t("project_jobs_actual_qty_saved"));
      await loadTask({ isRefresh: true });
    } catch (saveError) {
      console.error("Error saving actual quantity:", saveError);
      showSaveError(saveError);
    } finally {
      setSavingQuantity(false);
    }
  };

  const getTimeEntryBlockedMessage = () => {
    if (!task) {
      return "";
    }
    if (!APP.LOGIN_USER_EMPLOYEE_ID) {
      return t("project_jobs_time_no_employee");
    }
    if (!task.timeConfAllowed) {
      return t("project_jobs_time_not_allowed");
    }
    if (!task.isResource && !task.allResources) {
      return t("project_jobs_time_not_resource");
    }
    return "";
  };

  const saveTimeEntry = async () => {
    Keyboard.dismiss();
    const hours = parseDecimal(entryHours);
    if (hours === null || hours <= 0 || hours > MAX_TIME_ENTRY_HOURS) {
      showToast(t("project_jobs_time_hours_invalid"), "error");
      return;
    }

    setSavingTime(true);
    try {
      await saveProjectTaskTimeEntry({
        task,
        date: entryDate,
        hours,
        remark: entryRemark,
        billable: entryBillable,
      });
      showToast(t("project_jobs_time_saved"));
      setEntryHours("");
      setEntryRemark("");
      await loadTask({ isRefresh: true });
    } catch (saveError) {
      console.error("Error saving time entry:", saveError);
      showSaveError(saveError);
    } finally {
      setSavingTime(false);
    }
  };

  if (loading && !refreshing) {
    return (
      <View style={styles.container}>
        <ScreenHeader left={headerLeft()} />
        <View style={styles.container}>
          <Loader color="#005eb8" />
        </View>
      </View>
    );
  }

  const timeEntryBlockedMessage = getTimeEntryBlockedMessage();
  const unitName = task?.quantityUnitName || "";
  const description = task?.title || "";
  const fullDescription = [task?.title, task?.remark]
    .filter(Boolean)
    .join("\n\n");
  const hasMoreDescription =
    !!task?.remark || description.length > DESCRIPTION_PREVIEW_LINES * 40;

  return (
    <View style={styles.container}>
      <ScreenHeader left={headerLeft()} />
      <SafeAreaView
        style={styles.container}
        edges={["left", "right", "bottom"]}
      >
        <KeyboardAvoidingView
          style={styles.container}
          behavior="padding"
          keyboardVerticalOffset={Platform.OS === "ios" ? 90 : 0}
        >
          <ScrollView
            contentContainerStyle={styles.content}
            keyboardShouldPersistTaps="handled"
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                tintColor="#005eb8"
                colors={["#005eb8"]}
                onRefresh={() => loadTask({ isRefresh: true })}
              />
            }
          >
            {error && (
              <View style={styles.errorContainer}>
                <Text style={styles.errorText}>{error}</Text>
                <TouchableOpacity onPress={() => loadTask()}>
                  <Text style={styles.retryText}>
                    {t("field_engineer_retry")}
                  </Text>
                </TouchableOpacity>
              </View>
            )}

            {!!task && (
              <>
                <View style={styles.sectionCard}>
                  <View style={styles.sectionHeader}>
                    <Text style={styles.sectionTitle}>
                      {t("project_jobs_task_detail")}
                    </Text>
                    {!!(task.projectExtId || projectExtId) && (
                      <View style={styles.projectIdPill}>
                        <Text style={styles.projectIdText}>
                          {task.projectExtId || projectExtId}
                        </Text>
                      </View>
                    )}
                  </View>
                  <ReadOnlyRow
                    label={t("project_jobs_service")}
                    value={task.service}
                  />
                  {!!description && (
                    <View style={styles.readOnlyRow}>
                      <Text style={styles.readOnlyLabel}>
                        {t("project_jobs_description")}
                      </Text>
                      <Text
                        style={styles.readOnlyValue}
                        numberOfLines={DESCRIPTION_PREVIEW_LINES}
                      >
                        {description}
                      </Text>
                      {hasMoreDescription && (
                        <TouchableOpacity
                          onPress={() => setDescriptionVisible(true)}
                          accessibilityRole="button"
                        >
                          <Text style={styles.linkText}>
                            {t("project_jobs_view_full_description")}
                          </Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  )}
                  <ReadOnlyRow
                    label={t("project_jobs_planned_qty")}
                    value={task.plannedQuantity}
                  />
                  {(task.plannedEffortHours > 0 ||
                    task.actualEffortHours > 0) && (
                    <View style={styles.effortRow}>
                      <View style={styles.effortItem}>
                        <Text style={styles.readOnlyLabel}>
                          {t("project_jobs_planned_effort")}
                        </Text>
                        <Text style={styles.readOnlyValue}>
                          {t("project_jobs_hours_value", {
                            hours: task.plannedEffortHours,
                          })}
                        </Text>
                      </View>
                      <View style={styles.effortItem}>
                        <Text style={styles.readOnlyLabel}>
                          {t("project_jobs_actual_effort")}
                        </Text>
                        <Text style={styles.readOnlyValue}>
                          {t("project_jobs_hours_value", {
                            hours: task.actualEffortHours,
                          })}
                        </Text>
                      </View>
                    </View>
                  )}
                </View>

                <View style={styles.sectionCard}>
                  <TouchableOpacity
                    style={styles.doneRow}
                    onPress={() => onToggleDone(!task.done)}
                    disabled={savingDone}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: task.done }}
                  >
                    <Checkbox
                      value={task.done}
                      onValueChange={onToggleDone}
                      disabled={savingDone}
                      color={task.done ? "#17633a" : undefined}
                    />
                    <Text style={styles.doneText}>
                      {t("project_jobs_mark_done")}
                    </Text>
                    {savingDone && (
                      <ActivityIndicator size="small" color="#005eb8" />
                    )}
                  </TouchableOpacity>

                  {task.quantityAllowed && !!task.actualQuantityLock && (
                    <View style={styles.inputGroup}>
                      <Text style={styles.readOnlyLabel}>
                        {t("project_jobs_actual_qty")}
                        {unitName ? ` (${unitName})` : ""}
                      </Text>
                      <Text style={styles.readOnlyValue}>
                        {task.actualQuantityValue ?? 0}
                      </Text>
                      <Text style={styles.hintText}>
                        {task.actualQuantityLock === "percent"
                          ? t("project_jobs_actual_qty_from_percent")
                          : t("project_jobs_actual_qty_from_complete")}
                      </Text>
                    </View>
                  )}

                  {task.quantityAllowed && !task.actualQuantityLock && (
                    <View style={styles.inputGroup}>
                      <Text style={styles.readOnlyLabel}>
                        {t("project_jobs_actual_qty")}
                        {unitName ? ` (${unitName})` : ""}
                      </Text>
                      <View style={styles.inlineInputRow}>
                        <TextInput
                          style={[styles.textInput, styles.inlineInput]}
                          value={actualQuantityInput}
                          onChangeText={setActualQuantityInput}
                          keyboardType="decimal-pad"
                          editable={!savingQuantity}
                          placeholder="0"
                          placeholderTextColor="#9ca3af"
                        />
                        <TouchableOpacity
                          style={[
                            styles.primaryButton,
                            (!actualQuantityChanged || savingQuantity) &&
                              styles.buttonDisabled,
                          ]}
                          onPress={saveActualQuantity}
                          disabled={!actualQuantityChanged || savingQuantity}
                          accessibilityRole="button"
                        >
                          {savingQuantity ? (
                            <ActivityIndicator size="small" color="#fff" />
                          ) : (
                            <Text style={styles.primaryButtonText}>
                              {t("save")}
                            </Text>
                          )}
                        </TouchableOpacity>
                      </View>
                    </View>
                  )}
                </View>

                <View style={styles.sectionCard}>
                  <Text style={styles.sectionTitle}>
                    {t("field_engineer_customer_signoff")}
                  </Text>
                  {signOff ? (
                    <View style={styles.signOffRow}>
                      <Ionicons
                        name={
                          signOff.type === "skipped"
                            ? "alert-circle-outline"
                            : "checkmark-circle"
                        }
                        size={20}
                        color={
                          signOff.type === "skipped" ? "#c2410c" : "#17633a"
                        }
                      />
                      <Text style={styles.signOffText}>
                        {signOff.type === "skipped"
                          ? t("project_jobs_task_signoff_skipped", {
                              date: formatDateTime(signOff.timestamp),
                              reason: signOff.reason,
                            })
                          : t("project_jobs_task_signoff_signed", {
                              name: signOff.customerName,
                              date: formatDateTime(signOff.timestamp),
                            })}
                      </Text>
                    </View>
                  ) : (
                    <Text style={styles.signOffMutedText}>
                      {t("project_jobs_task_signoff_none")}
                    </Text>
                  )}
                </View>

                <View style={styles.sectionCard}>
                  <View style={styles.sectionHeader}>
                    <Text style={styles.sectionTitle}>
                      {t("project_jobs_time_entry")}
                    </Text>
                  </View>

                  {timeEntryBlockedMessage ? (
                    <View style={styles.noticeBox}>
                      <Ionicons
                        name="information-circle-outline"
                        size={20}
                        color="#92400e"
                      />
                      <Text style={styles.noticeText}>
                        {timeEntryBlockedMessage}
                      </Text>
                    </View>
                  ) : (
                    <>
                      <View style={styles.timeFormRow}>
                        <View style={styles.timeDateColumn}>
                          <Text style={styles.readOnlyLabel}>
                            {t("project_jobs_time_date")}
                          </Text>
                          <CustomDateTimePicker
                            placeholder=""
                            value={entryDate}
                            isTimePickerVisible={false}
                            showClearButton={false}
                            isDisabled={savingTime}
                            onFilter={(date) => date && setEntryDate(date)}
                          />
                        </View>
                        <View style={styles.timeHoursColumn}>
                          <Text style={styles.readOnlyLabel}>
                            {t("project_jobs_time_hours")}
                          </Text>
                          <TextInput
                            style={styles.textInput}
                            value={entryHours}
                            onChangeText={setEntryHours}
                            keyboardType="decimal-pad"
                            editable={!savingTime}
                            placeholder="0"
                            placeholderTextColor="#9ca3af"
                          />
                        </View>
                      </View>
                      <View style={styles.inputGroup}>
                        <Text style={styles.readOnlyLabel}>
                          {t("project_jobs_time_remark")}
                        </Text>
                        <TextInput
                          style={[styles.textInput, styles.remarkInput]}
                          value={entryRemark}
                          onChangeText={setEntryRemark}
                          editable={!savingTime}
                          multiline
                        />
                      </View>
                      <TouchableOpacity
                        style={styles.billableRow}
                        onPress={() => setEntryBillable((value) => !value)}
                        disabled={savingTime || !task.timeBillableAllowed}
                        accessibilityRole="checkbox"
                        accessibilityState={{
                          checked: entryBillable,
                          disabled: !task.timeBillableAllowed,
                        }}
                      >
                        <Checkbox
                          value={entryBillable}
                          onValueChange={setEntryBillable}
                          disabled={savingTime || !task.timeBillableAllowed}
                          color={entryBillable ? "#005eb8" : undefined}
                        />
                        <Text
                          style={[
                            styles.billableLabel,
                            !task.timeBillableAllowed &&
                              styles.billableLabelLocked,
                          ]}
                        >
                          {t("project_jobs_time_billable")}
                        </Text>
                      </TouchableOpacity>
                      {!task.timeBillableAllowed && (
                        <Text style={styles.hintText}>
                          {t("project_jobs_time_billable_locked")}
                        </Text>
                      )}
                      <Text style={styles.hintText}>
                        {t("project_jobs_time_replace_hint")}
                      </Text>
                      {task.done && (
                        <Text style={styles.warningHintText}>
                          {t("project_jobs_time_task_done_hint")}
                        </Text>
                      )}
                      <TouchableOpacity
                        style={[
                          styles.primaryButton,
                          styles.fullWidthButton,
                          (savingTime || !entryHours) && styles.buttonDisabled,
                        ]}
                        onPress={saveTimeEntry}
                        disabled={savingTime || !entryHours}
                        accessibilityRole="button"
                      >
                        {savingTime ? (
                          <ActivityIndicator size="small" color="#fff" />
                        ) : (
                          <Text style={styles.primaryButtonText}>
                            {t("project_jobs_time_add")}
                          </Text>
                        )}
                      </TouchableOpacity>
                    </>
                  )}

                  <Text style={styles.subSectionTitle}>
                    {t("project_jobs_time_entries")}
                  </Text>
                  {timeEntries.length === 0 ? (
                    <Text style={styles.emptyText}>
                      {t("project_jobs_no_time_entries")}
                    </Text>
                  ) : (
                    timeEntries.map((entry) => (
                      <View key={entry.key} style={styles.timeEntryRow}>
                        <View style={styles.timeEntryText}>
                          <Text style={styles.timeEntryDate}>
                            {formatDate(entry.start)}
                          </Text>
                          {!!entry.remark && (
                            <Text style={styles.timeEntryRemark}>
                              {entry.remark}
                            </Text>
                          )}
                          <Text
                            style={[
                              styles.billableText,
                              entry.billable
                                ? styles.billableYes
                                : styles.billableNo,
                            ]}
                          >
                            {entry.billable
                              ? t("project_jobs_time_billable")
                              : t("project_jobs_time_non_billable")}
                          </Text>
                        </View>
                        <Text style={styles.timeEntryHours}>
                          {t("project_jobs_hours_value", {
                            hours: entry.hours,
                          })}
                        </Text>
                      </View>
                    ))
                  )}
                </View>
              </>
            )}
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>

      <Modal
        visible={descriptionVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setDescriptionVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>
                {t("project_jobs_description")}
              </Text>
              <TouchableOpacity
                onPress={() => setDescriptionVisible(false)}
                accessibilityRole="button"
                accessibilityLabel={t("close")}
              >
                <Ionicons name="close" size={24} color="#111827" />
              </TouchableOpacity>
            </View>
            <ScrollView contentContainerStyle={styles.modalContent}>
              <Text style={styles.readOnlyValue}>{fullDescription}</Text>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#f6f8fb",
  },
  content: {
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 32,
    rowGap: 12,
  },
  headerLeftContainer: {
    maxWidth: screenDimension.width / 1.4,
    flexDirection: "row",
    alignItems: "center",
  },
  headerText: {
    color: "#fff",
    fontSize: screenDimension.width > 400 ? 18 : 16,
    fontWeight: "bold",
  },
  errorContainer: {
    backgroundColor: "#fdecea",
    borderRadius: 8,
    padding: 12,
    rowGap: 6,
  },
  errorText: {
    color: "#b42318",
  },
  retryText: {
    color: "#005eb8",
    fontWeight: "bold",
  },
  sectionCard: {
    backgroundColor: "#fff",
    borderRadius: 8,
    padding: 14,
    borderWidth: 0.5,
    borderColor: "#d7dee8",
    rowGap: 12,
  },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingBottom: 8,
    borderBottomWidth: 0.5,
    borderBottomColor: "#e5e7eb",
  },
  sectionTitle: {
    color: "#111827",
    fontSize: 17,
    fontWeight: "bold",
  },
  signOffRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    columnGap: 8,
  },
  signOffText: {
    flex: 1,
    color: "#111827",
    fontSize: 14,
  },
  signOffMutedText: {
    color: "#6b7280",
    fontSize: 13,
  },
  subSectionTitle: {
    color: "#111827",
    fontSize: 15,
    fontWeight: "bold",
    marginTop: 4,
  },
  projectIdPill: {
    backgroundColor: "#005eb8",
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  projectIdText: {
    color: "#fff",
    fontSize: 13,
    fontWeight: "bold",
  },
  readOnlyRow: {
    rowGap: 2,
  },
  readOnlyLabel: {
    color: "#6b7280",
    fontSize: 12,
    fontWeight: "600",
  },
  readOnlyValue: {
    color: "#111827",
    fontSize: 15,
  },
  linkText: {
    color: "#005eb8",
    fontWeight: "bold",
    marginTop: 4,
  },
  effortRow: {
    flexDirection: "row",
    columnGap: 12,
  },
  effortItem: {
    flex: 1,
    rowGap: 2,
  },
  doneRow: {
    flexDirection: "row",
    alignItems: "center",
    columnGap: 10,
  },
  doneText: {
    color: "#111827",
    fontSize: 16,
    fontWeight: "bold",
    flex: 1,
  },
  inputGroup: {
    rowGap: 4,
  },
  inlineInputRow: {
    flexDirection: "row",
    alignItems: "center",
    columnGap: 8,
  },
  inlineInput: {
    flex: 1,
  },
  textInput: {
    borderWidth: 1,
    borderColor: "black",
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    color: "#111827",
    backgroundColor: "#fff",
    fontSize: 15,
  },
  remarkInput: {
    minHeight: 60,
    textAlignVertical: "top",
  },
  primaryButton: {
    backgroundColor: "#005eb8",
    borderRadius: 8,
    paddingHorizontal: 16,
    paddingVertical: 10,
    alignItems: "center",
    justifyContent: "center",
    minWidth: 80,
  },
  fullWidthButton: {
    alignSelf: "stretch",
  },
  primaryButtonText: {
    color: "#fff",
    fontWeight: "bold",
  },
  buttonDisabled: {
    opacity: 0.45,
  },
  timeFormRow: {
    flexDirection: "row",
    columnGap: 10,
  },
  timeDateColumn: {
    flex: 2,
    rowGap: 4,
  },
  timeHoursColumn: {
    flex: 1,
    rowGap: 4,
  },
  hintText: {
    color: "#6b7280",
    fontSize: 12,
  },
  billableRow: {
    flexDirection: "row",
    alignItems: "center",
    columnGap: 10,
    paddingVertical: 4,
  },
  billableLabel: {
    color: "#111827",
    fontSize: 15,
  },
  billableLabelLocked: {
    color: "#9ca3af",
  },
  billableText: {
    fontSize: 12,
    fontWeight: "600",
    marginTop: 2,
  },
  billableYes: {
    color: "#17633a",
  },
  billableNo: {
    color: "#6b7280",
  },
  warningHintText: {
    color: "#b45309",
    fontSize: 12,
    fontWeight: "600",
  },
  noticeBox: {
    flexDirection: "row",
    columnGap: 8,
    backgroundColor: "#fef3c7",
    borderRadius: 8,
    padding: 10,
  },
  noticeText: {
    color: "#92400e",
    flex: 1,
  },
  emptyText: {
    color: "#6b7280",
  },
  timeEntryRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    columnGap: 6,
    paddingVertical: 8,
    borderTopWidth: 0.5,
    borderTopColor: "#e5e7eb",
  },
  timeEntryText: {
    flex: 1,
  },
  timeEntryDate: {
    color: "#111827",
    fontWeight: "600",
  },
  timeEntryRemark: {
    color: "#4b5563",
    fontSize: 13,
    marginTop: 2,
  },
  timeEntryHours: {
    color: "#111827",
    fontWeight: "bold",
    minWidth: 32,
    textAlign: "right",
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(17, 24, 39, 0.45)",
    justifyContent: "flex-end",
  },
  modalCard: {
    backgroundColor: "#fff",
    borderTopLeftRadius: 12,
    borderTopRightRadius: 12,
    padding: 16,
    maxHeight: "80%",
  },
  modalContent: {
    paddingTop: 12,
    paddingBottom: 24,
  },
});

export default ProjectTaskDetail;
