import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect } from "@react-navigation/native";
import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import { format, isValid } from "date-fns";
import { useTranslation } from "react-i18next";

import { APP } from "../constants";
import CustomBackButton from "../components/CustomBackButton";
import Loader from "../components/Loader";
import ScreenHeader from "../components/ScreenHeader";
import { convertToDateFNSFormat } from "../utils/FormatUtils";
import { screenDimension } from "../utils/ScreenUtils";
import {
  fetchProjectJobs,
  matchesProjectJobSearch,
} from "../utils/ProjectJobUtils";

const formatDate = (value) => {
  const parsedDate = new Date(value);
  if (!value || !isValid(parsedDate)) {
    return "";
  }
  return format(parsedDate, convertToDateFNSFormat(APP.LOGIN_USER_DATE_FORMAT));
};

const ProjectJobs = ({ navigation }) => {
  const { t } = useTranslation();

  const [projects, setProjects] = useState([]);
  const [searchText, setSearchText] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);

  const filteredProjects = useMemo(
    () =>
      projects.filter((project) =>
        matchesProjectJobSearch(project, searchText)
      ),
    [projects, searchText]
  );

  const loadProjects = useCallback(
    async ({ isRefresh = false } = {}) => {
      if (isRefresh) {
        setRefreshing(true);
      }
      setError(null);

      try {
        const response = await fetchProjectJobs();
        setProjects(response.data || []);
      } catch (loadError) {
        console.error("Error loading project jobs:", loadError);
        setError(t("project_jobs_error"));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [t]
  );

  useFocusEffect(
    useCallback(() => {
      loadProjects();
    }, [loadProjects])
  );

  const headerLeft = useCallback(
    () => (
      <View style={styles.headerLeftContainer}>
        <CustomBackButton navigation={navigation} t={t} />
        <Text style={styles.headerText} numberOfLines={1} ellipsizeMode="tail">
          {t("project_jobs")}
        </Text>
      </View>
    ),
    [navigation, t]
  );

  useEffect(() => {
    navigation.setOptions({ headerTitle: "", headerLeft });
  }, [headerLeft, navigation]);

  const renderProjectCard = ({ item: project }) => {
    const plannedFinish = formatDate(project.plannedFinish);

    return (
      <TouchableOpacity
        style={styles.projectCard}
        testID={`project-job-${project.id}`}
        onPress={() =>
          navigation.navigate("ProjectJobDetail", {
            project: {
              id: project.id,
              extId: project.extId,
              customer: project.customer,
              customerId: project.customerId,
              description: project.description,
              percentComplete: project.percentComplete,
            },
          })
        }
        activeOpacity={0.78}
        accessibilityRole="button"
      >
        <View style={styles.projectTopRow}>
          <Text style={styles.projectId} numberOfLines={1}>
            {project.extId}
          </Text>
          <View style={styles.progressPill}>
            <Text style={styles.progressText}>
              {t("project_jobs_percent_complete", {
                percent: Math.round(project.percentComplete),
              })}
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={17} color="#005eb8" />
        </View>
        {!!project.customer && (
          <View style={styles.customerRow}>
            <MaterialCommunityIcons
              name="office-building-outline"
              size={15}
              color="#4b5563"
            />
            <Text style={styles.customerText} numberOfLines={1}>
              {project.customer}
            </Text>
          </View>
        )}
        {!!project.description && (
          <Text style={styles.descriptionText} numberOfLines={2}>
            {project.description}
          </Text>
        )}
        {!!plannedFinish && (
          <Text style={styles.metaText}>
            {t("project_jobs_planned_finish")}: {plannedFinish}
          </Text>
        )}
      </TouchableOpacity>
    );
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

  return (
    <View style={styles.container}>
      <ScreenHeader left={headerLeft()} />
      <SafeAreaView
        style={styles.container}
        edges={["left", "right", "bottom"]}
      >
        <View style={styles.content}>
          <View style={styles.searchBox}>
            <Ionicons name="search" size={18} color="#6b7280" />
            <TextInput
              style={styles.searchInput}
              value={searchText}
              onChangeText={setSearchText}
              placeholder={t("project_jobs_search_placeholder")}
              placeholderTextColor="#9ca3af"
              autoCapitalize="characters"
              autoCorrect={false}
              returnKeyType="search"
              clearButtonMode="never"
              accessibilityLabel={t("project_jobs_search_placeholder")}
              testID="project-jobs-search"
            />
            {!!searchText && (
              <TouchableOpacity
                onPress={() => setSearchText("")}
                accessibilityRole="button"
                accessibilityLabel={t("project_jobs_clear_search")}
              >
                <Ionicons name="close-circle" size={18} color="#9ca3af" />
              </TouchableOpacity>
            )}
          </View>

          {error && (
            <View style={styles.errorContainer}>
              <Text style={styles.errorText}>{error}</Text>
              <TouchableOpacity onPress={() => loadProjects()}>
                <Text style={styles.retryText}>
                  {t("field_engineer_retry")}
                </Text>
              </TouchableOpacity>
            </View>
          )}

          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>
              {t("project_jobs_open_projects")}
            </Text>
            <Text style={styles.sectionCount}>{filteredProjects.length}</Text>
          </View>
          <Text style={styles.sectionHelperText}>
            {t("project_jobs_open_projects_help")}
          </Text>

          <FlatList
            style={styles.list}
            data={filteredProjects}
            keyExtractor={(item) => `project-job-${item.id}`}
            renderItem={renderProjectCard}
            keyboardShouldPersistTaps="handled"
            ListEmptyComponent={
              <View style={styles.emptyCard}>
                <Text style={styles.emptyText}>
                  {searchText
                    ? t("project_jobs_no_search_results")
                    : t("project_jobs_no_projects")}
                </Text>
              </View>
            }
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                tintColor="#005eb8"
                title={t("pull_to_refresh")}
                titleColor="#005eb8"
                colors={["#005eb8"]}
                onRefresh={() => loadProjects({ isRefresh: true })}
              />
            }
            contentContainerStyle={styles.listContent}
            showsVerticalScrollIndicator={false}
          />
        </View>
      </SafeAreaView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#f6f8fb",
  },
  content: {
    flex: 1,
    paddingHorizontal: 14,
    paddingTop: 12,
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
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    columnGap: 8,
    minHeight: 46,
    paddingHorizontal: 12,
    backgroundColor: "#fff",
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#b9d5ef",
  },
  searchInput: {
    flex: 1,
    paddingVertical: 10,
    color: "#111827",
    fontSize: 15,
  },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 18,
    marginBottom: 2,
  },
  sectionTitle: {
    color: "#111827",
    fontSize: 16,
    fontWeight: "bold",
  },
  sectionCount: {
    color: "#005eb8",
    fontWeight: "bold",
  },
  sectionHelperText: {
    color: "#6b7280",
    fontSize: 12,
    marginBottom: 12,
  },
  list: {
    flex: 1,
  },
  listContent: {
    paddingBottom: 24,
  },
  projectCard: {
    backgroundColor: "#fff",
    borderRadius: 8,
    padding: 12,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: "#d7dee8",
  },
  projectTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    columnGap: 8,
  },
  projectId: {
    flex: 1,
    color: "#005eb8",
    fontSize: 16,
    fontWeight: "bold",
  },
  progressPill: {
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
    backgroundColor: "#e5eef7",
  },
  progressText: {
    color: "#005eb8",
    fontSize: 12,
    fontWeight: "bold",
  },
  customerRow: {
    flexDirection: "row",
    alignItems: "center",
    columnGap: 5,
    marginTop: 6,
  },
  customerText: {
    flex: 1,
    color: "#111827",
    fontSize: 14,
    fontWeight: "600",
  },
  descriptionText: {
    color: "#4b5563",
    marginTop: 6,
  },
  metaText: {
    color: "#4b5563",
    fontSize: 12,
    fontWeight: "600",
    marginTop: 8,
  },
  emptyCard: {
    backgroundColor: "#fff",
    borderRadius: 8,
    padding: 16,
    borderWidth: 0.5,
    borderColor: "#d7dee8",
  },
  emptyText: {
    color: "#6b7280",
    textAlign: "center",
  },
  errorContainer: {
    backgroundColor: "#fff1f2",
    borderColor: "#fecdd3",
    borderWidth: 1,
    borderRadius: 8,
    padding: 12,
    marginTop: 12,
  },
  errorText: {
    color: "#9f1239",
  },
  retryText: {
    color: "#005eb8",
    fontWeight: "bold",
    marginTop: 8,
  },
});

export default ProjectJobs;
