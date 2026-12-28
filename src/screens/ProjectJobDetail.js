import React, {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ActivityIndicator,
  Alert,
  Keyboard,
  KeyboardAvoidingView,
  Linking,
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
import { useFocusEffect } from "@react-navigation/native";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import { format, isValid } from "date-fns";
import { useTranslation } from "react-i18next";
import { WebView } from "react-native-webview";

import { APP } from "../constants";
import CustomBackButton from "../components/CustomBackButton";
import Loader from "../components/Loader";
import ScreenHeader from "../components/ScreenHeader";
import { fetchAndCacheResource, uploadBinaryResource } from "../utils/APIUtils";
import { convertToDateFNSFormat } from "../utils/FormatUtils";
import { screenDimension } from "../utils/ScreenUtils";
import { showToast } from "../utils/MessageUtils";
import {
  DEFAULT_SIGN_OFF_SKIP_REASONS,
  fetchAttachmentResourceInfo,
} from "../utils/FieldEngineerUtils";
import {
  addAttachmentToProjectFiles,
  fetchJobCardRecipients,
  fetchProjectJobDetail,
  fetchProjectReviewItems,
  fetchProjectTaskSignOffs,
  fetchProjectTasks,
  fetchSignedJobCard,
  saveProjectTaskSignOffs,
  sendJobCardEmail,
  SIGNED_JOB_CARD_PREFIX,
} from "../utils/ProjectJobUtils";
import { buildSignedJobCardPdf } from "../utils/JobCardPdfUtils";
import {
  DEFAULT_SIGNATURE_PAD_WIDTH,
  SIGNATURE_PAD_HEIGHT,
  getSignaturePathData,
  hasSignatureInk,
} from "../components/SignaturePad";
import SignatureField from "../components/SignatureField";
import { LoggedInUserInfoContext } from "../../context/LoggedInUserInfoContext";

const DEFAULT_PAD_SIZE = {
  width: DEFAULT_SIGNATURE_PAD_WIDTH,
  height: SIGNATURE_PAD_HEIGHT,
};

const JOB_CARD_EXTENSIONS = {
  "application/pdf": "pdf",
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
};
const JOB_CARD_MIME_TYPES = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
};

const MODAL_SWITCH_DELAY_MS = 400;

const formatDate = (value, withTime = false) => {
  const parsedDate = new Date(value);
  if (!value || !isValid(parsedDate)) {
    return "";
  }
  const dateFormat = convertToDateFNSFormat(APP.LOGIN_USER_DATE_FORMAT);
  return format(parsedDate, withTime ? `${dateFormat} HH:mm` : dateFormat);
};

const sanitizeFileNamePart = (value) =>
  String(value || "project")
    .replace(/[^a-z0-9-]/gi, "")
    .slice(0, 40) || "project";

const getPhoneDialValue = (value = "") => {
  const dialValue = String(value)
    .trim()
    .replace(/[^\d+]/g, "");
  return dialValue.replace(/\D/g, "").length >= 3 ? dialValue : "";
};

const getEmailAddress = (value = "") => {
  const emailAddress = String(value).trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailAddress) ? emailAddress : "";
};

const getJobCardExtension = (mimeType = "", fileName = "") => {
  const knownExtension = JOB_CARD_EXTENSIONS[String(mimeType).toLowerCase()];
  if (knownExtension) {
    return knownExtension;
  }
  const fileExtension = String(fileName).split(".").pop();
  return fileExtension && fileExtension !== fileName
    ? fileExtension.toLowerCase()
    : "pdf";
};

const escapeHtml = (value = "") =>
  String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const getRecordCreatedTime = (recordId = "") =>
  /^[0-9a-f]{24}$/i.test(recordId) ? parseInt(recordId.slice(0, 8), 16) : 0;

const formatFileTimestamp = (date = new Date()) =>
  format(date, "yyyyMMdd-HHmmss");

const buildSignatureSvg = (paths = [], { width, height } = DEFAULT_PAD_SIZE) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${paths
    .map(
      (points) =>
        `<path d="${getSignaturePathData(points)}" fill="none" stroke="#111827" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`
    )
    .join("")}</svg>`;

const getPersonDisplayName = (person = {}) =>
  person.knownAs ||
  person.name ||
  person.fullName ||
  person.personId ||
  APP.LOGIN_USER_ID ||
  "";

const DetailRow = ({ label, value, actionIconName, onPress }) => {
  if (!value) {
    return null;
  }

  return (
    <View style={styles.detailRow}>
      <View style={styles.detailTextContainer}>
        <Text style={styles.detailLabel}>{label}</Text>
        <Text style={styles.detailValue}>{value}</Text>
      </View>
      {actionIconName && onPress && (
        <TouchableOpacity
          style={styles.detailActionButton}
          onPress={onPress}
          accessibilityRole="button"
          accessibilityLabel={label}
        >
          <Ionicons name={actionIconName} size={18} color="#005eb8" />
        </TouchableOpacity>
      )}
    </View>
  );
};

const SectionCard = ({ title, rightText, children }) => (
  <View style={styles.sectionCard}>
    <View style={styles.sectionHeader}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {!!rightText && <Text style={styles.sectionRightText}>{rightText}</Text>}
    </View>
    {children}
  </View>
);

const ProjectJobDetail = ({ route, navigation }) => {
  const { t } = useTranslation();
  const { loggedInUserInfo = {} } = useContext(LoggedInUserInfoContext);
  const initialProject = route?.params?.project || {};
  const projectId = initialProject.id;

  const [project, setProject] = useState(initialProject);
  const [tasks, setTasks] = useState([]);
  const [reviewItems, setReviewItems] = useState([]);
  const [taskSignOffs, setTaskSignOffs] = useState({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);

  const [reviewModalItem, setReviewModalItem] = useState(null);
  const [jobCardFile, setJobCardFile] = useState(null);
  const [signedJobCard, setSignedJobCard] = useState(null);
  const [jobCardLoading, setJobCardLoading] = useState(false);
  const preparedFilesRef = useRef({});

  const [sendVisible, setSendVisible] = useState(false);
  const [sendRecipients, setSendRecipients] = useState([]);
  const [selectedRecipientKeys, setSelectedRecipientKeys] = useState([]);
  const [otherEmail, setOtherEmail] = useState("");
  const [loadingRecipients, setLoadingRecipients] = useState(false);
  const [managerUnavailable, setManagerUnavailable] = useState("");
  const [managerName, setManagerName] = useState("");
  const [sendingJobCard, setSendingJobCard] = useState(false);
  const [jobCardViewed, setJobCardViewed] = useState(false);
  const [jobCardVisible, setJobCardVisible] = useState(false);

  const [signOffVisible, setSignOffVisible] = useState(false);
  const [signOffMode, setSignOffMode] = useState("signature");
  const [customerSignOffName, setCustomerSignOffName] = useState("");
  const [skipReason, setSkipReason] = useState("");
  const [signaturePaths, setSignaturePaths] = useState([]);
  const [signaturePadSize, setSignaturePadSize] = useState(DEFAULT_PAD_SIZE);
  const [engineerSignaturePaths, setEngineerSignaturePaths] = useState([]);
  const [engineerPadSize, setEngineerPadSize] = useState(DEFAULT_PAD_SIZE);
  const [savingSignOff, setSavingSignOff] = useState(false);

  const doneTaskCount = useMemo(
    () => tasks.filter((task) => task.done).length,
    [tasks]
  );

  const signedTasks = useMemo(
    () => tasks.filter((task) => taskSignOffs[task.id]),
    [taskSignOffs, tasks]
  );

  const latestSignOff = useMemo(
    () =>
      signedTasks
        .map((task) => taskSignOffs[task.id])
        .sort(
          (a, b) =>
            new Date(b.timestamp || 0).getTime() -
            new Date(a.timestamp || 0).getTime()
        )[0] || null,
    [signedTasks, taskSignOffs]
  );

  const contactPhone = getPhoneDialValue(project.contactPhone);
  const contactEmail = getEmailAddress(project.contactEmail);
  const navigationTarget =
    project.customerNavigationLocation || project.customerAddress;
  const hasJobCard = !!project.jobCardId;
  const signedIsCurrent =
    hasJobCard &&
    !!signedJobCard &&
    getRecordCreatedTime(signedJobCard.attachmentId) >=
      getRecordCreatedTime(project.jobCardId);
  const currentSignedJobCard = signedIsCurrent ? signedJobCard : null;
  const jobCardReprinted = hasJobCard && !!signedJobCard && !signedIsCurrent;
  const mustViewJobCard = hasJobCard && !jobCardViewed;
  const contactDisplay = [project.contactName, project.contactJobTitle]
    .filter(Boolean)
    .join(", ");
  const plannedStartText = formatDate(project.plannedStart);
  const plannedFinishText = formatDate(project.plannedFinish);
  let plannedDatesText = "";
  if (plannedStartText && plannedFinishText) {
    plannedDatesText = `${t("project_jobs_planned")}: ${plannedStartText} – ${plannedFinishText}`;
  } else if (plannedStartText) {
    plannedDatesText = `${t("field_engineer_planned_start")}: ${plannedStartText}`;
  } else if (plannedFinishText) {
    plannedDatesText = `${t("project_jobs_planned_finish")}: ${plannedFinishText}`;
  }

  const loadProject = useCallback(
    async ({ isRefresh = false } = {}) => {
      if (!projectId) {
        setError(t("project_jobs_not_found"));
        setLoading(false);
        return;
      }

      if (isRefresh) {
        setRefreshing(true);
      }
      setError(null);

      try {
        const [detail, projectTasks] = await Promise.all([
          fetchProjectJobDetail(projectId),
          fetchProjectTasks(projectId),
        ]);

        if (!detail) {
          setError(t("project_jobs_not_found"));
          return;
        }

        setProject(detail);
        setTasks(projectTasks);

        const [projectReviewItems, signOffs, signedFile] = await Promise.all([
          fetchProjectReviewItems(detail).catch((reviewError) => {
            console.error("Error loading project scope of work:", reviewError);
            return [];
          }),
          fetchProjectTaskSignOffs(projectTasks).catch((signOffError) => {
            console.error("Error loading project sign-offs:", signOffError);
            return {};
          }),
          fetchSignedJobCard(detail).catch((signedError) => {
            console.error("Error loading signed Job Card:", signedError);
            return null;
          }),
        ]);

        setReviewItems(projectReviewItems);
        setTaskSignOffs(signOffs);
        setSignedJobCard(signedFile);
      } catch (loadError) {
        console.error("Error loading project job detail:", loadError);
        setError(t("project_jobs_error"));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [projectId, t]
  );

  useFocusEffect(
    useCallback(() => {
      loadProject();
    }, [loadProject])
  );

  const headerLeft = useCallback(
    () => (
      <View style={styles.headerLeftContainer}>
        <CustomBackButton navigation={navigation} t={t} />
        <Text style={styles.headerText} numberOfLines={1} ellipsizeMode="tail">
          {project.extId || t("project_jobs_detail")}
        </Text>
      </View>
    ),
    [navigation, project.extId, t]
  );

  useEffect(() => {
    navigation.setOptions({ headerTitle: "", headerLeft });
  }, [headerLeft, navigation]);

  const viewedJobCardIdRef = useRef(project.jobCardId);
  useEffect(() => {
    if (viewedJobCardIdRef.current !== project.jobCardId) {
      viewedJobCardIdRef.current = project.jobCardId;
      setJobCardViewed(false);
    }
  }, [project.jobCardId]);

  const openUrl = async (url) => {
    try {
      await Linking.openURL(url);
    } catch (openError) {
      console.error("Error opening project job action:", openError);
      showToast(t("field_engineer_action_unavailable"), "error");
    }
  };

  const callContact = () => contactPhone && openUrl(`tel:${contactPhone}`);
  const emailContact = () =>
    contactEmail &&
    openUrl(
      `mailto:${contactEmail}?subject=${encodeURIComponent(
        [project.extId, project.customer].filter(Boolean).join(" - ")
      )}`
    );
  const openMap = (target) =>
    target &&
    openUrl(
      `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
        target
      )}`
    );
  const navigateToSite = () => openMap(project.projectLocation);
  const navigateToCustomer = () => openMap(navigationTarget);

  const prepareAttachmentFile = async (attachmentId, filePrefix) => {
    if (preparedFilesRef.current[attachmentId]) {
      return preparedFilesRef.current[attachmentId];
    }

    const attachmentInfo = await fetchAttachmentResourceInfo(attachmentId);
    const cachedPath = await fetchAndCacheResource(
      attachmentInfo.original || attachmentId
    );

    if (!cachedPath) {
      throw new Error("Job Card resource could not be downloaded");
    }

    const extension = getJobCardExtension(
      attachmentInfo.mimeType,
      attachmentInfo.fileName
    );
    const mimeType =
      JOB_CARD_MIME_TYPES[extension] ||
      attachmentInfo.mimeType ||
      "application/pdf";
    const fileUri = `${FileSystem.cacheDirectory}${filePrefix}-${sanitizeFileNamePart(
      project.extId || project.id
    )}.${extension}`;

    await FileSystem.deleteAsync(fileUri, { idempotent: true });
    await FileSystem.copyAsync({ from: cachedPath, to: fileUri });

    const preparedFile = { uri: fileUri, mimeType, extension, attachmentId };
    preparedFilesRef.current[attachmentId] = preparedFile;
    return preparedFile;
  };

  const prepareJobCardFile = async () => {
    const preparedFile = currentSignedJobCard
      ? await prepareAttachmentFile(
          currentSignedJobCard.attachmentId,
          "JobCard-Signed"
        )
      : await prepareAttachmentFile(project.jobCardId, "JobCard");
    setJobCardFile(preparedFile);
    return preparedFile;
  };

  const shareJobCard = async (preparedFile) => {
    const isAvailable = await Sharing.isAvailableAsync();
    if (!isAvailable) {
      showToast(t("preview_download_unavailable"), "warning");
      return;
    }

    await Sharing.shareAsync(preparedFile.uri, {
      dialogTitle: t("project_jobs_send_job_card"),
      mimeType: preparedFile.mimeType,
      UTI: preparedFile.extension === "pdf" ? "com.adobe.pdf" : undefined,
    });
  };

  const runJobCardAction = async (action) => {
    if (!hasJobCard) {
      showToast(t("project_jobs_job_card_missing"), "warning");
      return;
    }

    setJobCardLoading(true);
    try {
      const preparedFile = await prepareJobCardFile();
      await action(preparedFile);
    } catch (jobCardError) {
      console.error("Error opening project Job Card:", jobCardError);
      showToast(t("project_jobs_job_card_unavailable"), "error");
    } finally {
      setJobCardLoading(false);
    }
  };

  const openJobCardPreview = async (preparedFile) => {
    if (Platform.OS === "ios") {
      setJobCardVisible(true);
      return;
    }
    await shareJobCard(preparedFile);
  };

  const viewJobCard = () =>
    runJobCardAction(async (preparedFile) => {
      setJobCardViewed(true);
      await openJobCardPreview(preparedFile);
    });

  const openSendSheet = async ({ preferCustomer = false } = {}) => {
    if (!hasJobCard) {
      showToast(t("project_jobs_job_card_missing"), "warning");
      return;
    }

    setOtherEmail("");
    setSendVisible(true);
    setLoadingRecipients(true);
    try {
      const recipients = await fetchJobCardRecipients().catch(
        (recipientError) => {
          console.error("Error loading Job Card recipients:", recipientError);
          return [];
        }
      );
      const contactEmail = getEmailAddress(project.contactEmail);
      const managerEntry = recipients.find(
        (recipient) => recipient.key === "manager"
      );
      setManagerUnavailable(
        !managerEntry
          ? "manager"
          : managerEntry.missing ||
              (getEmailAddress(managerEntry.email) ? "" : "email")
      );
      setManagerName(managerEntry?.name || "");
      const allRecipients = [
        ...recipients
          .filter((recipient) => getEmailAddress(recipient.email))
          .map((recipient) => ({
            ...recipient,
            label:
              recipient.key === "manager"
                ? t("project_jobs_send_my_manager")
                : t("project_jobs_send_me"),
          })),
        ...(contactEmail
          ? [
              {
                key: "customer",
                label: t("project_jobs_send_customer"),
                name: project.contactName,
                email: contactEmail,
              },
            ]
          : []),
      ];
      const uniqueRecipients = allRecipients.filter(
        (recipient, index) =>
          allRecipients.findIndex(
            (other) =>
              other.email.toLowerCase() === recipient.email.toLowerCase()
          ) === index
      );
      setSendRecipients(uniqueRecipients);
      const preferredKey =
        preferCustomer &&
        uniqueRecipients.some((recipient) => recipient.key === "customer")
          ? "customer"
          : "me";
      setSelectedRecipientKeys(
        uniqueRecipients.some((recipient) => recipient.key === preferredKey)
          ? [preferredKey]
          : []
      );
    } finally {
      setLoadingRecipients(false);
    }
  };

  const toggleRecipient = (key) =>
    setSelectedRecipientKeys((currentKeys) =>
      currentKeys.includes(key)
        ? currentKeys.filter((currentKey) => currentKey !== key)
        : [...currentKeys, key]
    );

  const sendJobCardByEmail = async () => {
    Keyboard.dismiss();
    const typedEmail = otherEmail.trim();
    if (typedEmail && !getEmailAddress(typedEmail)) {
      showToast(t("project_jobs_send_invalid_email"), "warning");
      return;
    }

    const emails = [
      ...sendRecipients
        .filter((recipient) => selectedRecipientKeys.includes(recipient.key))
        .map((recipient) => recipient.email),
      ...(typedEmail ? [typedEmail] : []),
    ].filter(
      (email, index, list) =>
        list.findIndex(
          (other) => other.toLowerCase() === email.toLowerCase()
        ) === index
    );

    if (!emails.length) {
      showToast(t("project_jobs_send_select_recipient"), "warning");
      return;
    }

    setSendingJobCard(true);
    try {
      const projectLabel = [project.extId, project.description]
        .filter(Boolean)
        .join(" - ");
      await sendJobCardEmail({
        projectId: project.id,
        toRecipients: emails,
        subject: t("project_jobs_send_subject", { project: projectLabel }),
        body: `<p>${escapeHtml(
          t(
            currentSignedJobCard
              ? "project_jobs_send_body_signed"
              : "project_jobs_send_body",
            { project: projectLabel }
          )
        )}</p>`,
        attachmentId: currentSignedJobCard?.attachmentId || project.jobCardId,
      });
      showToast(t("project_jobs_send_success"));
      setSendVisible(false);
    } catch (sendError) {
      console.error("Error emailing Job Card:", sendError);
      showToast(t("project_jobs_send_failed"), "error");
    } finally {
      setSendingJobCard(false);
    }
  };

  const shareJobCardFromSheet = () => {
    setSendVisible(false);
    setTimeout(() => runJobCardAction(shareJobCard), MODAL_SWITCH_DELAY_MS);
  };

  const clearSignature = () => {
    setSignaturePaths([]);
    setEngineerSignaturePaths([]);
  };

  const updateCustomerSignature = (paths, size) => {
    setSignaturePaths(paths);
    setSignaturePadSize(size);
  };

  const updateEngineerSignature = (paths, size) => {
    setEngineerSignaturePaths(paths);
    setEngineerPadSize(size);
  };

  const signatureFieldLabels = {
    tapToSign: t("project_jobs_tap_to_sign"),
    tapToChange: t("project_jobs_tap_to_change"),
    signHere: t("field_engineer_sign_here"),
    clear: t("project_jobs_signature_clear"),
    cancel: t("cancel"),
    done: t("project_jobs_signature_done"),
  };

  const signOffMissingItems = (
    signOffMode === "signature"
      ? [
          !customerSignOffName.trim() && "project_jobs_missing_customer_name",
          !hasSignatureInk(signaturePaths) &&
            "project_jobs_missing_customer_signature",
        ]
      : [!skipReason.trim() && "project_jobs_missing_skip_reason"]
  )
    .concat(
      !hasSignatureInk(engineerSignaturePaths) &&
        "project_jobs_missing_engineer_signature"
    )
    .filter(Boolean)
    .map((key) => t(key));
  const canSaveSignOff = !signOffMissingItems.length && !savingSignOff;
  const openTaskCount = tasks.length - doneTaskCount;

  const buildConfirmMessage = (messageKey) =>
    [
      t(messageKey, { count: tasks.length }),
      openTaskCount > 0 &&
        t("project_jobs_confirm_open_tasks", {
          open: openTaskCount,
          total: tasks.length,
        }),
    ]
      .filter(Boolean)
      .join("\n\n");

  const openSignOff = () => {
    if (!tasks.length) {
      showToast(t("project_jobs_signoff_no_tasks"), "warning");
      return;
    }

    if (!hasJobCard) {
      showToast(t("project_jobs_job_card_missing"), "warning");
      return;
    }

    if (mustViewJobCard) {
      showToast(t("project_jobs_job_card_view_first"), "warning");
      return;
    }

    clearSignature();
    setSignOffMode("signature");
    setCustomerSignOffName(
      latestSignOff?.customerName || project.contactName || ""
    );
    setSkipReason("");
    setSignOffVisible(true);
  };

  const closeSignOff = () => {
    if (!savingSignOff) {
      setSignOffVisible(false);
    }
  };

  const uploadSignature = async (timestamp) => {
    const fileName = `project-signature-${sanitizeFileNamePart(
      project.extId || project.id
    )}-${Date.now()}.svg`;
    const signatureUri = `${FileSystem.documentDirectory}${fileName}`;
    const signatureSvg = buildSignatureSvg(signaturePaths, signaturePadSize);

    await FileSystem.writeAsStringAsync(signatureUri, signatureSvg);

    const uploadedSignature = await uploadBinaryResource(
      signatureUri,
      false,
      { type: "image/svg+xml", name: fileName, ocrCheck: "image/svg+xml" },
      { client: APP.LOGIN_USER_CLIENT, user: APP.LOGIN_USER_ID }
    );

    if (!uploadedSignature?.attachmentId) {
      throw new Error(
        "Customer signature upload did not return an attachment id"
      );
    }

    const attachmentInfo = await fetchAttachmentResourceInfo(
      uploadedSignature.attachmentId
    );

    return {
      signatureImage: signatureSvg,
      signatureFileName: fileName,
      signatureResourceID:
        attachmentInfo.original ||
        uploadedSignature.resourceId ||
        uploadedSignature.attachmentId,
      signatureAttachmentID: uploadedSignature.attachmentId,
      signatureTimestamp: timestamp,
    };
  };

  const readOriginalJobCardBase64 = async () => {
    if (!hasJobCard) {
      return null;
    }
    const originalFile = await prepareAttachmentFile(
      project.jobCardId,
      "JobCard"
    );
    if (originalFile.extension !== "pdf") {
      return null;
    }
    return FileSystem.readAsStringAsync(originalFile.uri, {
      encoding: FileSystem.EncodingType.Base64,
    });
  };

  const createSignedJobCard = async ({ signedAt, engineerName, customer }) => {
    const pdfBase64 = await buildSignedJobCardPdf({
      jobCardBase64: await readOriginalJobCardBase64(),
      title: t("project_jobs_signed_job_card_title"),
      signedOn: formatDate(signedAt, true),
      details: [
        {
          label: t("project_jobs_pdf_project"),
          value: project.extId,
        },
      ],
      customer: {
        ...customer,
        padWidth: signaturePadSize.width,
        padHeight: signaturePadSize.height,
      },
      engineer: {
        name: engineerName,
        paths: engineerSignaturePaths,
        padWidth: engineerPadSize.width,
        padHeight: engineerPadSize.height,
      },
      labels: {
        name: t("project_jobs_pdf_name"),
        customerSignature: t("project_jobs_pdf_customer_signature"),
        engineerSignature: t("project_jobs_pdf_engineer_signature"),
        notSigned: t("project_jobs_pdf_not_signed"),
        date: t("project_jobs_pdf_date"),
        statement: t("project_jobs_signoff_statement"),
        disclaimerTitle: t("project_jobs_pdf_esign_title"),
        disclaimer: t("project_jobs_pdf_esign_both", {
          date: formatDate(signedAt, true),
        }),
        disclaimerEngineerOnly: t("project_jobs_pdf_esign_engineer_only", {
          date: formatDate(signedAt, true),
        }),
      },
    });

    const fileName = `${SIGNED_JOB_CARD_PREFIX}${sanitizeFileNamePart(
      project.extId || project.id
    )}-${formatFileTimestamp(new Date(signedAt))}.pdf`;
    const fileUri = `${FileSystem.cacheDirectory}${fileName}`;
    await FileSystem.writeAsStringAsync(fileUri, pdfBase64, {
      encoding: FileSystem.EncodingType.Base64,
    });

    const uploaded = await uploadBinaryResource(
      fileUri,
      false,
      { type: "application/pdf", name: fileName, ocrCheck: "application/pdf" },
      { client: APP.LOGIN_USER_CLIENT, user: APP.LOGIN_USER_ID }
    );

    if (!uploaded?.attachmentId) {
      throw new Error("Signed Job Card upload did not return an attachment id");
    }

    await addAttachmentToProjectFiles(project.id, uploaded.attachmentId);

    const signedFile = {
      uri: fileUri,
      mimeType: "application/pdf",
      extension: "pdf",
      attachmentId: uploaded.attachmentId,
    };
    preparedFilesRef.current[uploaded.attachmentId] = signedFile;
    setSignedJobCard({ attachmentId: uploaded.attachmentId, fileName });
    setJobCardFile(signedFile);
    return uploaded.attachmentId;
  };

  const persistSignOff = async ({
    buildSignOff,
    eventKey,
    historyDetails,
    customer,
  }) => {
    setSavingSignOff(true);
    try {
      const timestamp = new Date().toISOString();
      const collectorId = APP.LOGIN_USER_PERSON_ID || APP.LOGIN_USER_ID || "";
      const collectorName = getPersonDisplayName(loggedInUserInfo);
      const [signedJobCardId, signOffDetails] = await Promise.all([
        createSignedJobCard({
          signedAt: timestamp,
          engineerName: collectorName,
          customer,
        }),
        buildSignOff(timestamp),
      ]);
      const signOff = {
        ...signOffDetails,
        signedJobCardID: signedJobCardId,
        timestamp,
        projectId: project.id,
        projectExtID: project.extId,
        collectedBy: collectorId,
        engineerUserId: collectorId,
        engineerUserName: collectorName,
      };

      const { savedCount, failedTasks } = await saveProjectTaskSignOffs({
        tasks,
        signOff,
        historyEntry: {
          eventKey,
          timestamp,
          engineerUserId: collectorId,
          engineerUserName: collectorName,
          ...historyDetails,
        },
      });

      setSignOffVisible(false);
      loadProject({ isRefresh: true });

      if (failedTasks.length) {
        showToast(
          t("project_jobs_signoff_partial_failure", {
            saved: savedCount,
            total: tasks.length,
          }),
          "error"
        );
        return;
      }

      showToast(t("field_engineer_signoff_saved"));
      setTimeout(
        () =>
          Alert.alert(
            t("project_jobs_send_now_title"),
            t("project_jobs_send_now_message"),
            [
              { text: t("project_jobs_not_now"), style: "cancel" },
              {
                text: t("project_jobs_send_now"),
                onPress: () => openSendSheet({ preferCustomer: true }),
              },
            ]
          ),
        MODAL_SWITCH_DELAY_MS
      );
    } catch (saveError) {
      console.error("Error saving project sign-off:", saveError);
      showToast(t("field_engineer_signoff_save_failed"), "error");
    } finally {
      setSavingSignOff(false);
    }
  };

  const saveSignatureSignOff = () => {
    if (!canSaveSignOff) {
      return;
    }

    const customerName = customerSignOffName.trim();

    Alert.alert(
      t("field_engineer_confirm_signoff_title"),
      buildConfirmMessage("project_jobs_confirm_signoff_message"),
      [
        { text: t("cancel"), style: "cancel" },
        {
          text: t("confirm"),
          onPress: () =>
            persistSignOff({
              eventKey: "field_engineer_signature_collected",
              historyDetails: { customerName },
              customer: { name: customerName, paths: signaturePaths },
              buildSignOff: async (timestamp) => ({
                type: "signed",
                customerName,
                signaturePaths,
                ...(await uploadSignature(timestamp)),
              }),
            }),
        },
      ]
    );
  };

  const saveSkippedSignOff = () => {
    if (!canSaveSignOff) {
      return;
    }

    const reason = skipReason.trim();
    const customerName = customerSignOffName.trim();

    Alert.alert(
      t("field_engineer_confirm_skip_signoff_title"),
      buildConfirmMessage("project_jobs_confirm_skip_message"),
      [
        { text: t("cancel"), style: "cancel" },
        {
          text: t("confirm"),
          onPress: () =>
            persistSignOff({
              eventKey: "field_engineer_signature_skipped",
              historyDetails: { reason },
              customer: { name: customerName, paths: [], skipReason: reason },
              buildSignOff: async () => ({
                type: "skipped",
                reason,
                skipReason: reason,
              }),
            }),
        },
      ]
    );
  };

  const renderSignOffStatus = () => {
    if (!latestSignOff) {
      return (
        <Text style={styles.mutedText}>
          {t("project_jobs_signoff_not_collected")}
        </Text>
      );
    }

    const signedOn = formatDate(latestSignOff.timestamp, true);

    return (
      <View style={styles.signOffStatusBox}>
        <Ionicons
          name={
            latestSignOff.type === "skipped"
              ? "alert-circle-outline"
              : "checkmark-circle"
          }
          size={20}
          color={latestSignOff.type === "skipped" ? "#c2410c" : "#17633a"}
        />
        <View style={styles.signOffStatusTextContainer}>
          <Text style={styles.signOffStatusText}>
            {latestSignOff.type === "skipped"
              ? t("project_jobs_signoff_skipped", {
                  date: signedOn,
                  reason: latestSignOff.reason,
                })
              : t("project_jobs_signoff_signed", {
                  name: latestSignOff.customerName,
                  date: signedOn,
                })}
          </Text>
          <Text style={styles.mutedText}>
            {t("project_jobs_signoff_task_count", {
              signed: signedTasks.length,
              total: tasks.length,
            })}
          </Text>
        </View>
      </View>
    );
  };

  const renderDocumentRow = ({
    key,
    title,
    onPress,
    loading,
    viewed,
    signed,
    note,
    unavailableText,
  }) => (
    <View key={key} style={styles.reviewItemRow}>
      <View style={styles.detailTextContainer}>
        <Text style={styles.reviewItemTitle}>{title}</Text>
        {!onPress && !!unavailableText && (
          <Text style={styles.mutedText}>{unavailableText}</Text>
        )}
        {(signed || viewed) && (
          <Text style={styles.viewedText}>
            {[
              signed && t("project_jobs_job_card_signed"),
              viewed && t("project_jobs_job_card_viewed"),
            ]
              .filter(Boolean)
              .join(" · ")}
          </Text>
        )}
        {!!note && <Text style={styles.mutedText}>{note}</Text>}
      </View>
      {onPress ? (
        <TouchableOpacity
          style={styles.outlineButton}
          onPress={onPress}
          disabled={loading}
          accessibilityRole="button"
          accessibilityLabel={title}
        >
          {loading ? (
            <ActivityIndicator size="small" color="#005eb8" />
          ) : (
            <Text style={styles.outlineButtonText}>
              {t("field_engineer_view_review_item")}
            </Text>
          )}
        </TouchableOpacity>
      ) : (
        <Text style={styles.mutedText}>{t("project_jobs_not_available")}</Text>
      )}
    </View>
  );

  const renderTask = (task) => {
    const quantities = [
      task.plannedQuantity &&
        `${t("project_jobs_planned_qty")}: ${task.plannedQuantity}`,
      task.actualQuantity &&
        `${t("project_jobs_actual_qty")}: ${task.actualQuantity}`,
    ]
      .filter(Boolean)
      .join("   ");

    return (
      <TouchableOpacity
        key={task.id}
        style={styles.taskRow}
        testID={`project-task-${task.id}`}
        accessibilityRole="button"
        onPress={() =>
          navigation.navigate("ProjectTaskDetail", {
            taskId: task.id,
            projectExtId: project.extId,
            customer: project.customer,
          })
        }
      >
        <View style={styles.taskTextContainer}>
          <Text style={styles.taskService} numberOfLines={2}>
            {task.service || task.title}
          </Text>
          {!!task.service && !!task.title && (
            <Text style={styles.taskDescription} numberOfLines={2}>
              {task.title}
            </Text>
          )}
          {!!quantities && <Text style={styles.taskMeta}>{quantities}</Text>}
        </View>
        <View
          style={[
            styles.taskStatusPill,
            task.done ? styles.taskStatusDone : styles.taskStatusOpen,
          ]}
        >
          <Text
            style={[
              styles.taskStatusText,
              task.done ? styles.taskStatusDoneText : styles.taskStatusOpenText,
            ]}
          >
            {task.done
              ? t("project_jobs_task_done")
              : t("project_jobs_task_open")}
          </Text>
        </View>
        <Ionicons
          name="chevron-forward"
          size={20}
          color="#9ca3af"
          style={styles.taskChevron}
        />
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
        <ScrollView
          contentContainerStyle={styles.content}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              tintColor="#005eb8"
              colors={["#005eb8"]}
              onRefresh={() => loadProject({ isRefresh: true })}
            />
          }
        >
          {error && (
            <View style={styles.errorContainer}>
              <Text style={styles.errorText}>{error}</Text>
              <TouchableOpacity onPress={() => loadProject()}>
                <Text style={styles.retryText}>
                  {t("field_engineer_retry")}
                </Text>
              </TouchableOpacity>
            </View>
          )}

          <View style={styles.heroCard}>
            <View style={styles.heroIcon}>
              <MaterialCommunityIcons
                name="briefcase-outline"
                size={28}
                color="#005eb8"
              />
            </View>
            <View style={styles.heroTextContainer}>
              <Text style={styles.heroTitle}>
                {project.customer || project.extId}
              </Text>
              <View style={styles.heroBadgeRow}>
                {!!project.extId && (
                  <View style={styles.projectIdPill}>
                    <Text style={styles.projectIdText}>{project.extId}</Text>
                  </View>
                )}
                <Text style={styles.heroMeta}>
                  {t("project_jobs_percent_complete", {
                    percent: Math.round(project.percentComplete || 0),
                  })}
                </Text>
              </View>
              {!!project.description && (
                <Text style={styles.heroDescription}>
                  {project.description}
                </Text>
              )}
              {(!!project.projectLeader ||
                !!plannedDatesText ||
                !!project.projectLocation) && (
                <View style={styles.heroDivider}>
                  {!!project.projectLeader && (
                    <Text style={styles.heroInfo}>
                      {t("project_jobs_project_leader")}:{" "}
                      {project.projectLeader}
                    </Text>
                  )}
                  {!!plannedDatesText && (
                    <Text style={styles.heroInfo}>{plannedDatesText}</Text>
                  )}
                  {!!project.projectLocation && (
                    <View style={styles.heroSiteRow}>
                      <Text style={[styles.heroInfo, styles.heroSiteText]}>
                        {t("project_jobs_site")}: {project.projectLocation}
                      </Text>
                      <TouchableOpacity
                        style={styles.detailActionButton}
                        onPress={navigateToSite}
                        accessibilityRole="button"
                        accessibilityLabel={t("project_jobs_site")}
                      >
                        <Ionicons
                          name="navigate-outline"
                          size={18}
                          color="#005eb8"
                        />
                      </TouchableOpacity>
                    </View>
                  )}
                </View>
              )}
            </View>
          </View>

          <SectionCard title={t("field_engineer_customer_information")}>
            <DetailRow label={t("customer")} value={project.customer} />
            <DetailRow
              label={t("field_engineer_contact_name")}
              value={contactDisplay}
            />
            <DetailRow
              label={t("email")}
              value={project.contactEmail}
              actionIconName={contactEmail ? "mail-outline" : undefined}
              onPress={emailContact}
            />
            <DetailRow
              label={t("phone")}
              value={project.contactPhone}
              actionIconName={contactPhone ? "call-outline" : undefined}
              onPress={callContact}
            />
            <DetailRow
              label={t("project_jobs_alternate_contact")}
              value={project.alternateContact}
            />
            <DetailRow
              label={t("location")}
              value={project.customerAddress}
              actionIconName="navigate-outline"
              onPress={navigateToCustomer}
            />
          </SectionCard>

          <SectionCard title={t("project_jobs_documents")}>
            {reviewItems.length
              ? reviewItems.map((item) =>
                  renderDocumentRow({
                    key: item.id,
                    title:
                      reviewItems.length > 1
                        ? item.title
                        : t("project_jobs_scope_of_work"),
                    onPress: () => setReviewModalItem(item),
                  })
                )
              : renderDocumentRow({
                  key: "scope-of-work",
                  title: t("project_jobs_scope_of_work"),
                })}
            {renderDocumentRow({
              key: "job-card",
              title: t("project_jobs_job_card"),
              onPress: hasJobCard ? viewJobCard : undefined,
              loading: jobCardLoading,
              viewed: hasJobCard && jobCardViewed,
              signed: !!currentSignedJobCard,
              note: jobCardReprinted
                ? t("project_jobs_job_card_reprinted")
                : "",
              unavailableText: t("project_jobs_job_card_not_printed"),
            })}
          </SectionCard>

          <SectionCard
            title={t("project_jobs_tasks")}
            rightText={
              tasks.length
                ? t("project_jobs_tasks_done", {
                    done: doneTaskCount,
                    total: tasks.length,
                  })
                : ""
            }
          >
            {tasks.length ? (
              tasks.map(renderTask)
            ) : (
              <Text style={styles.mutedText}>{t("project_jobs_no_tasks")}</Text>
            )}
          </SectionCard>

          <SectionCard title={t("field_engineer_customer_signoff")}>
            {!hasJobCard && (
              <Text style={styles.mutedText}>
                {t("project_jobs_job_card_missing")}
              </Text>
            )}
            {mustViewJobCard && (
              <Text style={styles.mutedText}>
                {t("project_jobs_job_card_view_first")}
              </Text>
            )}

            {renderSignOffStatus()}

            <TouchableOpacity
              style={[
                styles.primaryButton,
                (!hasJobCard || mustViewJobCard || !tasks.length) &&
                  styles.actionButtonDisabled,
              ]}
              onPress={openSignOff}
              accessibilityRole="button"
            >
              <Ionicons name="create-outline" size={20} color="#fff" />
              <Text style={styles.primaryButtonText}>
                {latestSignOff
                  ? t("project_jobs_update_signoff")
                  : t("project_jobs_collect_signoff")}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[
                styles.secondaryButton,
                (!hasJobCard || jobCardLoading) && styles.actionButtonDisabled,
              ]}
              onPress={openSendSheet}
              disabled={!hasJobCard || jobCardLoading}
              accessibilityRole="button"
            >
              <Ionicons name="mail-outline" size={20} color="#005eb8" />
              <Text style={styles.secondaryButtonText}>
                {t("project_jobs_send_job_card")}
              </Text>
            </TouchableOpacity>
          </SectionCard>
        </ScrollView>

        <Modal
          visible={!!reviewModalItem}
          transparent={true}
          animationType="slide"
          onRequestClose={() => setReviewModalItem(null)}
        >
          <SafeAreaView
            style={styles.modalBackdrop}
            edges={["top", "right", "bottom", "left"]}
          >
            <View style={styles.sheet}>
              <View style={styles.sheetHeader}>
                <Text style={styles.sheetTitle} numberOfLines={2}>
                  {reviewModalItem?.title}
                </Text>
                <TouchableOpacity onPress={() => setReviewModalItem(null)}>
                  <Ionicons name="close-outline" size={26} color="#111827" />
                </TouchableOpacity>
              </View>
              {reviewModalItem?.content ? (
                <WebView
                  originWhitelist={["*"]}
                  source={{
                    html: `<html><head><meta name="viewport" content="width=device-width, initial-scale=1.0"></head><body style="font-family:-apple-system,Roboto,sans-serif;">${reviewModalItem.content}</body></html>`,
                  }}
                  style={styles.sheetWebView}
                />
              ) : (
                <Text style={styles.mutedText}>
                  {t("project_jobs_no_scope_of_work")}
                </Text>
              )}
            </View>
          </SafeAreaView>
        </Modal>

        <Modal
          visible={jobCardVisible}
          transparent={true}
          animationType="slide"
          onRequestClose={() => setJobCardVisible(false)}
        >
          <SafeAreaView
            style={styles.modalBackdrop}
            edges={["top", "right", "bottom", "left"]}
          >
            <View style={styles.sheet}>
              <View style={styles.sheetHeader}>
                <Text style={styles.sheetTitle} numberOfLines={1}>
                  {t("project_jobs_job_card")}
                </Text>
                <View style={styles.sheetHeaderActions}>
                  <TouchableOpacity
                    onPress={() => {
                      setJobCardVisible(false);
                      setTimeout(openSendSheet, MODAL_SWITCH_DELAY_MS);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={t("project_jobs_send_job_card")}
                  >
                    <Ionicons name="mail-outline" size={24} color="#005eb8" />
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => setJobCardVisible(false)}>
                    <Ionicons name="close-outline" size={26} color="#111827" />
                  </TouchableOpacity>
                </View>
              </View>
              {!!jobCardFile && (
                <WebView
                  originWhitelist={["*"]}
                  source={{ uri: jobCardFile.uri }}
                  allowFileAccess={true}
                  allowingReadAccessToURL={FileSystem.cacheDirectory}
                  style={styles.sheetWebView}
                />
              )}
            </View>
          </SafeAreaView>
        </Modal>

        <Modal
          visible={signOffVisible}
          transparent={true}
          animationType="slide"
          onRequestClose={closeSignOff}
        >
          <SafeAreaView
            style={styles.modalBackdrop}
            edges={["top", "right", "bottom", "left"]}
          >
            <KeyboardAvoidingView
              style={styles.sheetKeyboardContainer}
              behavior="padding"
            >
              <View style={styles.sheet}>
                <View style={styles.sheetHeader}>
                  <Text style={styles.sheetTitle}>
                    {t("field_engineer_customer_signoff")}
                  </Text>
                  <TouchableOpacity
                    onPress={closeSignOff}
                    disabled={savingSignOff}
                  >
                    <Ionicons name="close-outline" size={26} color="#111827" />
                  </TouchableOpacity>
                </View>
                <ScrollView
                  contentContainerStyle={styles.sheetContent}
                  keyboardShouldPersistTaps="handled"
                >
                  {!!latestSignOff && (
                    <View style={styles.replaceNotice}>
                      <Ionicons
                        name="information-circle-outline"
                        size={18}
                        color="#005eb8"
                      />
                      <Text style={styles.replaceNoticeText}>
                        {latestSignOff.type === "skipped"
                          ? t("project_jobs_signoff_replace_skipped", {
                              date: formatDate(latestSignOff.timestamp, true),
                            })
                          : t("project_jobs_signoff_replace_signed", {
                              name: latestSignOff.customerName,
                              date: formatDate(latestSignOff.timestamp, true),
                            })}
                      </Text>
                    </View>
                  )}

                  <View style={styles.modeRow}>
                    {["signature", "skip"].map((mode) => (
                      <TouchableOpacity
                        key={mode}
                        style={[
                          styles.modeButton,
                          signOffMode === mode && styles.modeButtonActive,
                        ]}
                        onPress={() => setSignOffMode(mode)}
                        accessibilityRole="button"
                      >
                        <Text
                          style={[
                            styles.modeText,
                            signOffMode === mode && styles.modeTextActive,
                          ]}
                        >
                          {mode === "signature"
                            ? t("project_jobs_customer_signs")
                            : t("field_engineer_customer_not_available")}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>

                  {signOffMode === "signature" ? (
                    <View>
                      <Text style={styles.detailLabel}>
                        {t("field_engineer_customer_name")}
                      </Text>
                      <TextInput
                        style={styles.input}
                        value={customerSignOffName}
                        onChangeText={setCustomerSignOffName}
                        placeholder={t(
                          "field_engineer_customer_name_placeholder"
                        )}
                        placeholderTextColor="#8a94a6"
                      />
                      <Text style={styles.detailLabel}>
                        {t("field_engineer_customer_signature")}
                      </Text>
                      <Text style={styles.statementText}>
                        {t("project_jobs_signoff_statement")}
                      </Text>
                      <SignatureField
                        title={t("project_jobs_customer_signature")}
                        paths={signaturePaths}
                        onChange={updateCustomerSignature}
                        labels={signatureFieldLabels}
                      />
                    </View>
                  ) : (
                    <View>
                      <Text style={styles.detailLabel}>
                        {t("field_engineer_skip_reason")}
                      </Text>
                      <TextInput
                        style={[styles.input, styles.multilineInput]}
                        value={skipReason}
                        onChangeText={setSkipReason}
                        placeholder={t(
                          "field_engineer_skip_reason_placeholder"
                        )}
                        placeholderTextColor="#8a94a6"
                        multiline={true}
                      />
                      <View style={styles.reasonChips}>
                        {DEFAULT_SIGN_OFF_SKIP_REASONS.map((reason) => (
                          <TouchableOpacity
                            key={reason}
                            style={styles.reasonChip}
                            onPress={() => setSkipReason(reason)}
                            accessibilityRole="button"
                          >
                            <Text style={styles.reasonChipText}>{reason}</Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    </View>
                  )}

                  <View style={styles.engineerSignOffBlock}>
                    <Text style={styles.detailLabel}>
                      {t("project_jobs_engineer_signature")}
                    </Text>
                    <Text style={styles.engineerNameText}>
                      {getPersonDisplayName(loggedInUserInfo)}
                    </Text>
                    <SignatureField
                      title={t("project_jobs_engineer_signature")}
                      paths={engineerSignaturePaths}
                      onChange={updateEngineerSignature}
                      labels={signatureFieldLabels}
                    />
                  </View>

                  {savingSignOff ? (
                    <Text style={styles.mutedText}>
                      {t("project_jobs_signoff_saving")}
                    </Text>
                  ) : (
                    !!signOffMissingItems.length && (
                      <Text style={styles.missingText}>
                        {t("project_jobs_signoff_still_needed", {
                          items: signOffMissingItems.join(", "),
                        })}
                      </Text>
                    )
                  )}
                  <TouchableOpacity
                    style={[
                      styles.primaryButton,
                      !canSaveSignOff && styles.actionButtonDisabled,
                    ]}
                    onPress={
                      signOffMode === "signature"
                        ? saveSignatureSignOff
                        : saveSkippedSignOff
                    }
                    disabled={!canSaveSignOff}
                    accessibilityRole="button"
                  >
                    {savingSignOff ? (
                      <ActivityIndicator color="#fff" />
                    ) : (
                      <Text style={styles.primaryButtonText}>
                        {signOffMode === "signature"
                          ? t("field_engineer_save_signoff")
                          : t("field_engineer_save_skip_reason")}
                      </Text>
                    )}
                  </TouchableOpacity>
                </ScrollView>
              </View>
            </KeyboardAvoidingView>
          </SafeAreaView>
        </Modal>

        <Modal
          visible={sendVisible}
          transparent={true}
          animationType="slide"
          onRequestClose={() => !sendingJobCard && setSendVisible(false)}
        >
          <SafeAreaView
            style={styles.modalBackdrop}
            edges={["top", "right", "bottom", "left"]}
          >
            <KeyboardAvoidingView
              style={styles.sheetKeyboardContainer}
              behavior="padding"
            >
              <View style={styles.sheet}>
                <View style={styles.sheetHeader}>
                  <Text style={styles.sheetTitle}>
                    {t("project_jobs_send_job_card")}
                  </Text>
                  <TouchableOpacity
                    onPress={() => setSendVisible(false)}
                    disabled={sendingJobCard}
                  >
                    <Ionicons name="close-outline" size={26} color="#111827" />
                  </TouchableOpacity>
                </View>
                <ScrollView
                  contentContainerStyle={styles.sheetContent}
                  keyboardShouldPersistTaps="handled"
                >
                  <Text style={styles.mutedText}>
                    {currentSignedJobCard
                      ? t("project_jobs_send_signed_copy")
                      : t("project_jobs_send_unsigned_copy")}
                  </Text>
                  <Text style={styles.detailLabel}>
                    {t("project_jobs_send_to")}
                  </Text>
                  {loadingRecipients ? (
                    <ActivityIndicator size="small" color="#005eb8" />
                  ) : (
                    sendRecipients.map((recipient) => {
                      const selected = selectedRecipientKeys.includes(
                        recipient.key
                      );
                      return (
                        <TouchableOpacity
                          key={recipient.key}
                          style={styles.recipientRow}
                          onPress={() => toggleRecipient(recipient.key)}
                          accessibilityRole="checkbox"
                          accessibilityState={{ checked: selected }}
                        >
                          <Ionicons
                            name={selected ? "checkbox" : "square-outline"}
                            size={22}
                            color="#005eb8"
                          />
                          <View style={styles.detailTextContainer}>
                            <Text style={styles.reviewItemTitle}>
                              {recipient.label}
                            </Text>
                            <Text style={styles.mutedText}>
                              {[recipient.name, recipient.email]
                                .filter(Boolean)
                                .join(" · ")}
                            </Text>
                          </View>
                        </TouchableOpacity>
                      );
                    })
                  )}
                  {!loadingRecipients && !!managerUnavailable && (
                    <View
                      style={[styles.recipientRow, styles.recipientRowDisabled]}
                    >
                      <Ionicons
                        name="square-outline"
                        size={22}
                        color="#9ca3af"
                      />
                      <View style={styles.detailTextContainer}>
                        <Text style={styles.reviewItemTitle}>
                          {t("project_jobs_send_my_manager")}
                        </Text>
                        <Text style={styles.mutedText}>
                          {managerUnavailable === "email"
                            ? t("project_jobs_send_manager_no_email", {
                                name: managerName,
                              })
                            : t("project_jobs_send_manager_missing")}
                        </Text>
                      </View>
                    </View>
                  )}
                  <Text style={styles.detailLabel}>
                    {t("project_jobs_send_other_email")}
                  </Text>
                  <TextInput
                    style={styles.input}
                    value={otherEmail}
                    onChangeText={setOtherEmail}
                    placeholder="name@example.com"
                    placeholderTextColor="#8a94a6"
                    keyboardType="email-address"
                    autoCapitalize="none"
                    autoCorrect={false}
                  />
                  <TouchableOpacity
                    style={[
                      styles.primaryButton,
                      sendingJobCard && styles.actionButtonDisabled,
                    ]}
                    onPress={sendJobCardByEmail}
                    disabled={sendingJobCard}
                    accessibilityRole="button"
                  >
                    {sendingJobCard ? (
                      <ActivityIndicator color="#fff" />
                    ) : (
                      <>
                        <Ionicons name="send-outline" size={20} color="#fff" />
                        <Text style={styles.primaryButtonText}>
                          {t("project_jobs_send_email")}
                        </Text>
                      </>
                    )}
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.secondaryButton}
                    onPress={shareJobCardFromSheet}
                    disabled={sendingJobCard}
                    accessibilityRole="button"
                  >
                    <Ionicons name="share-outline" size={20} color="#005eb8" />
                    <Text style={styles.secondaryButtonText}>
                      {t("project_jobs_share_other_app")}
                    </Text>
                  </TouchableOpacity>
                </ScrollView>
              </View>
            </KeyboardAvoidingView>
          </SafeAreaView>
        </Modal>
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
  heroCard: {
    flexDirection: "row",
    backgroundColor: "#fff",
    borderRadius: 8,
    padding: 14,
    borderWidth: 0.5,
    borderColor: "#d7dee8",
  },
  heroIcon: {
    width: 54,
    height: 54,
    borderRadius: 8,
    backgroundColor: "#e5eef7",
    alignItems: "center",
    justifyContent: "center",
    marginRight: 12,
  },
  heroTextContainer: {
    flex: 1,
  },
  heroTitle: {
    color: "#111827",
    fontSize: 20,
    fontWeight: "bold",
  },
  heroBadgeRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    columnGap: 10,
    rowGap: 6,
    marginTop: 6,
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
  heroMeta: {
    color: "#4b5563",
    fontSize: 13,
    fontWeight: "600",
  },
  heroDescription: {
    color: "#4b5563",
    marginTop: 8,
  },
  heroDivider: {
    borderTopWidth: 1,
    borderTopColor: "#e5e7eb",
    marginTop: 10,
    paddingTop: 8,
    rowGap: 3,
  },
  heroInfo: {
    color: "#374151",
    fontSize: 13,
  },
  heroSiteRow: {
    flexDirection: "row",
    alignItems: "center",
    columnGap: 8,
  },
  heroSiteText: {
    flex: 1,
  },
  actionButtonDisabled: {
    opacity: 0.45,
  },
  sectionCard: {
    backgroundColor: "#fff",
    borderRadius: 8,
    padding: 14,
    borderWidth: 0.5,
    borderColor: "#d7dee8",
    rowGap: 10,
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
  sectionRightText: {
    color: "#4b5563",
    fontSize: 13,
    fontWeight: "600",
  },
  detailRow: {
    flexDirection: "row",
    alignItems: "center",
    columnGap: 8,
  },
  detailTextContainer: {
    flex: 1,
  },
  detailLabel: {
    color: "#4b5563",
    fontSize: 12,
    fontWeight: "600",
    marginBottom: 2,
  },
  detailValue: {
    color: "#111827",
    fontSize: 15,
  },
  detailActionButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "#e5eef7",
    alignItems: "center",
    justifyContent: "center",
  },
  mutedText: {
    color: "#6b7280",
    fontSize: 13,
  },
  viewedText: {
    color: "#17633a",
    fontSize: 12,
    fontWeight: "600",
    marginTop: 2,
  },
  reviewItemRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    columnGap: 10,
    borderWidth: 0.5,
    borderColor: "#d7dee8",
    borderRadius: 8,
    padding: 12,
  },
  reviewItemTitle: {
    flex: 1,
    color: "#111827",
    fontSize: 15,
    fontWeight: "bold",
  },
  outlineButton: {
    minWidth: 72,
    minHeight: 36,
    paddingHorizontal: 14,
    borderRadius: 8,
    borderWidth: 1.5,
    borderColor: "#005eb8",
    alignItems: "center",
    justifyContent: "center",
  },
  outlineButtonText: {
    color: "#005eb8",
    fontWeight: "bold",
  },
  taskRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    columnGap: 10,
    paddingVertical: 8,
    borderBottomWidth: 0.5,
    borderBottomColor: "#eef0f3",
  },
  taskTextContainer: {
    flex: 1,
  },
  taskStatusPill: {
    alignSelf: "flex-start",
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 999,
    marginTop: 1,
  },
  taskStatusDone: {
    backgroundColor: "#e6f4ea",
  },
  taskStatusOpen: {
    backgroundColor: "#f1f3f5",
  },
  taskStatusText: {
    fontSize: 12,
    fontWeight: "700",
  },
  taskStatusDoneText: {
    color: "#17633a",
  },
  taskStatusOpenText: {
    color: "#4b5563",
  },
  taskChevron: {
    marginTop: 1,
  },
  taskService: {
    color: "#111827",
    fontSize: 15,
    fontWeight: "600",
  },
  taskDescription: {
    color: "#4b5563",
    marginTop: 2,
  },
  taskMeta: {
    color: "#4b5563",
    fontSize: 12,
    fontWeight: "600",
    marginTop: 4,
  },
  signOffStatusBox: {
    flexDirection: "row",
    alignItems: "flex-start",
    columnGap: 8,
    backgroundColor: "#f6f8fb",
    borderRadius: 8,
    padding: 10,
  },
  signOffStatusTextContainer: {
    flex: 1,
    rowGap: 2,
  },
  signOffStatusText: {
    color: "#111827",
    fontWeight: "600",
  },
  primaryButton: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    columnGap: 8,
    backgroundColor: "#005eb8",
    borderRadius: 8,
    marginTop: 4,
  },
  primaryButtonText: {
    color: "#fff",
    fontSize: 16,
    fontWeight: "bold",
  },
  secondaryButton: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    columnGap: 8,
    borderRadius: 8,
    borderWidth: 1.5,
    borderColor: "#005eb8",
  },
  secondaryButtonText: {
    color: "#005eb8",
    fontSize: 16,
    fontWeight: "bold",
  },
  errorContainer: {
    backgroundColor: "#fff1f2",
    borderColor: "#fecdd3",
    borderWidth: 1,
    borderRadius: 8,
    padding: 12,
  },
  errorText: {
    color: "#9f1239",
  },
  retryText: {
    color: "#005eb8",
    fontWeight: "bold",
    marginTop: 8,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.35)",
    justifyContent: "flex-end",
  },
  sheetKeyboardContainer: {
    flex: 1,
    justifyContent: "flex-end",
  },
  sheet: {
    maxHeight: "92%",
    minHeight: "60%",
    backgroundColor: "#fff",
    borderTopLeftRadius: 14,
    borderTopRightRadius: 14,
    padding: 16,
  },
  sheetHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    columnGap: 12,
    marginBottom: 12,
  },
  sheetHeaderActions: {
    flexDirection: "row",
    alignItems: "center",
    columnGap: 18,
  },
  sheetTitle: {
    flex: 1,
    color: "#111827",
    fontSize: 18,
    fontWeight: "bold",
  },
  sheetWebView: {
    flex: 1,
    minHeight: 400,
  },
  sheetContent: {
    rowGap: 10,
    paddingBottom: 24,
  },
  modeRow: {
    flexDirection: "row",
    columnGap: 8,
    marginTop: 4,
  },
  modeButton: {
    flex: 1,
    minHeight: 42,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#d7dee8",
  },
  modeButtonActive: {
    backgroundColor: "#005eb8",
    borderColor: "#005eb8",
  },
  modeText: {
    color: "#111827",
    fontWeight: "600",
  },
  modeTextActive: {
    color: "#fff",
  },
  replaceNotice: {
    flexDirection: "row",
    alignItems: "flex-start",
    columnGap: 8,
    padding: 10,
    borderRadius: 8,
    backgroundColor: "#eef5fc",
  },
  replaceNoticeText: {
    flex: 1,
    color: "#1f3b57",
    fontSize: 14,
    lineHeight: 20,
  },
  statementText: {
    color: "#374151",
    fontSize: 14,
    fontStyle: "italic",
    lineHeight: 20,
    marginBottom: 8,
  },
  missingText: {
    color: "#b45309",
    fontSize: 14,
    fontWeight: "600",
  },
  input: {
    minHeight: 44,
    borderWidth: 1,
    borderColor: "#d7dee8",
    borderRadius: 8,
    paddingHorizontal: 12,
    color: "#111827",
    fontSize: 15,
    marginBottom: 10,
  },
  multilineInput: {
    minHeight: 90,
    paddingTop: 10,
    textAlignVertical: "top",
  },
  engineerSignOffBlock: {
    marginTop: 6,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: "#e5e7eb",
  },
  engineerNameText: {
    color: "#111827",
    fontSize: 15,
    fontWeight: "600",
    marginBottom: 8,
  },
  recipientRow: {
    flexDirection: "row",
    alignItems: "center",
    columnGap: 10,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: "#eef2f7",
  },
  recipientRowDisabled: {
    opacity: 0.7,
  },
  reasonChips: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginBottom: 6,
  },
  reasonChip: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#b9d5ef",
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  reasonChipText: {
    color: "#005eb8",
    fontWeight: "600",
  },
});

export default ProjectJobDetail;
