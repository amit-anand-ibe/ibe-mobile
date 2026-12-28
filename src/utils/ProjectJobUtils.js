import { API_ENDPOINTS, APP, INTSTATUS, TEST_MODE } from "../constants";
import { fetchData } from "./APIUtils";
import {
  fetchFieldServiceExecutionRecord,
  fetchFieldServiceReviewItems,
  getTaskSummary,
  getUpdateFieldsErrorMessage,
  hasUpdateFieldsError,
  mapBackendExecutionRecord,
  saveFieldServiceExecutionRecord,
} from "./FieldEngineerUtils";
import updateFields from "./UpdateUtils";

const PROJECT_JOB_FETCH_LIMIT = 500;
const PROJECT_TASK_FETCH_LIMIT = 500;
const PROJECT_COMPLETE_PERCENT = 100;
const TASK_DONE_PERCENT = 100;
const PROJECT_TASK_INT_STATUSES = [INTSTATUS.ACTIVE, 1];

const PROJECT_JOB_FIELDS = [
  "ProjectWBS-id",
  "ProjectWBS-extID",
  "ProjectWBS-text:text",
  "ProjectWBS-text-text",
  "ProjectWBS-customerID",
  "ProjectWBS-customerID:Customer-extID",
  "ProjectWBS-customerID:Customer-name-text",
  "ProjectWBS-responsible",
  "ProjectWBS-responsible:Person-name-knownAs",
  "ProjectWBS-assigned",
  "ProjectWBS-percentComplete",
  "ProjectWBS-dates-plannedStart",
  "ProjectWBS-dates-plannedFinish",
  "ProjectWBS-changedOn",
];

const PROJECT_JOB_DETAIL_FIELDS = [
  ...PROJECT_JOB_FIELDS,
  "ProjectWBS-jobCardID",
  "ProjectWBS-files",
  "ProjectWBS-location",
  "ProjectWBS-alternateContact",
  "ProjectWBS-billingContactID",
  "ProjectWBS-billingContactID:Person-name-knownAs",
  "ProjectWBS-billingContactID:Person-jobTitle",
  "ProjectWBS-billingContactID:Person-preferredEmail",
  "ProjectWBS-billingContactID:Person-mobilePhone",
  "ProjectWBS-customerID:Customer-addressText",
  "ProjectWBS-customerID:Customer-address",
  "ProjectWBS-customerID:Customer-address-officePhone",
  "ProjectWBS-customerID:Customer-address-locationID",
  "ProjectWBS-customerID:Customer-address-locationID:Location-extID",
  "ProjectWBS-customerID:Customer-address-locationID:Location-text-text",
  "ProjectWBS-customerID:Customer-address-locationID:Location-address",
  "ProjectWBS-customerID:Customer-primaryContact",
  "ProjectWBS-customerID:Customer-primaryContact:Person-name-knownAs",
  "ProjectWBS-customerID:Customer-primaryContact:Person-name-fullName",
  "ProjectWBS-customerID:Customer-primaryContact:Person-jobTitle",
  "ProjectWBS-customerID:Customer-primaryContact:Person-preferredEmail",
  "ProjectWBS-customerID:Customer-primaryContact:Person-mobilePhone",
  "ProjectWBS-customerID:Customer-primaryContact:Person-comms",
];

const PROJECT_TASK_FIELDS = [
  "Task-id",
  "Task-extID",
  "Task-text:text",
  "Task-text-text",
  "Task-type",
  "Task-percentComplete",
  "Task-dates-actualStart",
  "Task-dates-actualFinish",
  "Task-dates-plannedLateFinish",
  "Task-serviceID",
  "Task-serviceID:Product-extID",
  "Task-serviceID:Product-text-text",
  "Task-quantities-plannedQuantity",
  "Task-quantities-actualQuantity",
  "Task-quantities-plannedQuantity-unit:Unit-name",
  "Task-quantities-actualQuantity-unit:Unit-name",
];

const PROJECT_TASK_DETAIL_FIELDS = [
  ...PROJECT_TASK_FIELDS,
  "Task-remark:text",
  "Task-projectWbsID",
  "Task-projectWbsID:ProjectWBS-extID",
  "Task-customerID",
  "Task-customerID:Customer-name-text",
  "Task-plannedEffort",
  "Task-actualEffort",
  "Task-remainingEffort",
  "Task-billable",
  "Task-allResources",
  "Task-resources",
  "Task-type:TaskType-timeConfAllowed",
  "Task-type:TaskType-quantityAllowed",
  "Task-type:TaskType-actualQtyUpdate",
];

const ACTUAL_QTY_FROM_PERCENT = "2";
const ACTUAL_QTY_FROM_COMPLETE = "4";

const getActualQuantityLock = (actualQtyUpdate, done) => {
  if (actualQtyUpdate === ACTUAL_QTY_FROM_PERCENT) {
    return "percent";
  }
  if (actualQtyUpdate === ACTUAL_QTY_FROM_COMPLETE && done) {
    return "complete";
  }
  return "";
};

const TIME_CONFIRMATION_FETCH_LIMIT = 100;
const MAX_TIME_ENTRY_HOURS = 24;
const DELETED_INT_STATUS = INTSTATUS.DELETED;
const SIGNED_JOB_CARD_PREFIX = "JobCard-Signed-";

const queryRecords = async ({
  queryFields,
  intStatus = [INTSTATUS.ACTIVE],
  limit = 1,
  sort,
}) => {
  const params = {
    userID: APP.LOGIN_USER_ID,
    client: parseInt(APP.LOGIN_USER_CLIENT, 10),
    language: APP.LOGIN_USER_LANGUAGE,
    query: JSON.stringify(queryFields),
    testMode: TEST_MODE,
    intStatus: JSON.stringify(intStatus),
    page: 1,
    limit,
    start: 0,
  };

  if (sort) {
    params.sort = JSON.stringify(sort);
  }

  const response = await fetchData(
    API_ENDPOINTS.QUERY,
    "POST",
    {
      "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
    },
    new URLSearchParams(params).toString()
  );

  if (!response?.success && !Array.isArray(response?.data)) {
    throw new Error("Query failed");
  }

  return Array.isArray(response?.data) ? response.data : [];
};

const getFirstText = (record = {}, keys = []) => {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) {
      return value.trim();
    }
    if (typeof value === "number") {
      return String(value);
    }
  }
  return "";
};

const stripHtml = (value = "") =>
  value
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();

const formatAddress = (address) => {
  if (!address || typeof address !== "object" || Array.isArray(address)) {
    return typeof address === "string" ? address.trim() : "";
  }
  return [
    address.building,
    address.street,
    address.townCity,
    address.stateRegion,
    address.postZip,
    address.country,
  ]
    .filter((part) => typeof part === "string" && part.trim())
    .join(", ");
};

const getQuantityValue = (quantity) => {
  const value =
    quantity && typeof quantity === "object" ? quantity.quantity : quantity;
  if (value === undefined || value === null || value === "") {
    return null;
  }
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};

const formatQuantity = (quantity, unit) => {
  const value = getQuantityValue(quantity);
  if (value === null) {
    return "";
  }
  return [String(value), unit].filter(Boolean).join(" ");
};

const getQuantityUnitId = (quantity) =>
  quantity && typeof quantity === "object" && quantity.unit
    ? quantity.unit
    : "";

const MS_PER_HOUR = 3600000;

const msToHours = (value) => {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) {
    return 0;
  }
  return Math.round((number / MS_PER_HOUR) * 100) / 100;
};

const getBusText = (value) => {
  if (typeof value === "string") {
    return stripHtml(value);
  }
  if (Array.isArray(value)) {
    const texts = value.filter((entry) => entry && entry.text);
    const inLanguage = texts.filter(
      (entry) => entry.language === APP.LOGIN_USER_LANGUAGE
    );
    const match = (inLanguage.length ? inLanguage : texts)[0];
    return match ? stripHtml(match.text) : "";
  }
  if (value && typeof value === "object") {
    return stripHtml(value.text || "");
  }
  return "";
};

const getProjectJobSummary = (record = {}) => ({
  id: getFirstText(record, ["ProjectWBS-id"]),
  extId: getFirstText(record, ["ProjectWBS-extID"]),
  description: stripHtml(
    getFirstText(record, ["ProjectWBS-text:text", "ProjectWBS-text-text"])
  ),
  customerId: getFirstText(record, ["ProjectWBS-customerID"]),
  customer: getFirstText(record, [
    "ProjectWBS-customerID:Customer-name-text",
    "ProjectWBS-customerID:Customer-extID",
  ]),
  projectLeader: getFirstText(record, [
    "ProjectWBS-responsible:Person-name-knownAs",
  ]),
  percentComplete: Number(record["ProjectWBS-percentComplete"]) || 0,
  plannedStart: getFirstText(record, ["ProjectWBS-dates-plannedStart"]),
  plannedFinish: getFirstText(record, ["ProjectWBS-dates-plannedFinish"]),
  changedOn: getFirstText(record, ["ProjectWBS-changedOn"]),
  raw: record,
});

const toTaskShapedCustomerRecord = (record = {}) =>
  Object.keys(record).reduce(
    (taskRecord, key) => {
      if (key.startsWith("ProjectWBS-customerID")) {
        taskRecord[key.replace("ProjectWBS-customerID", "Task-customerID")] =
          record[key];
      }
      return taskRecord;
    },
    { "Task-projectWbsID": record["ProjectWBS-id"] }
  );

const getProjectJobDetail = (record = {}) => {
  const summary = getProjectJobSummary(record);
  const customerInfo = getTaskSummary(toTaskShapedCustomerRecord(record));
  const billingContactName = getFirstText(record, [
    "ProjectWBS-billingContactID:Person-name-knownAs",
  ]);

  return {
    ...summary,
    jobCardId: getFirstText(record, ["ProjectWBS-jobCardID"]),
    files: (Array.isArray(record["ProjectWBS-files"])
      ? record["ProjectWBS-files"]
      : []
    ).filter((fileId) => typeof fileId === "string" && fileId),
    alternateContact: getFirstText(record, ["ProjectWBS-alternateContact"]),
    projectLocation: formatAddress(record["ProjectWBS-location"]),
    customerAddress: customerInfo.customerAddress,
    customerNavigationLocation: customerInfo.customerNavigationLocation,
    contactName: billingContactName || customerInfo.contactName,
    contactJobTitle: billingContactName
      ? getFirstText(record, ["ProjectWBS-billingContactID:Person-jobTitle"])
      : customerInfo.customerPrimaryContactJobTitle,
    contactEmail:
      getFirstText(record, [
        "ProjectWBS-billingContactID:Person-preferredEmail",
      ]) || customerInfo.contactEmail,
    contactPhone:
      getFirstText(record, [
        "ProjectWBS-billingContactID:Person-mobilePhone",
      ]) || customerInfo.contactPhone,
  };
};

const getProjectTask = (record = {}) => {
  const summary = getTaskSummary(record);
  const percentComplete = Number(record["Task-percentComplete"]) || 0;

  return {
    ...summary,
    service: getFirstText(record, [
      "Task-serviceID:Product-text-text",
      "Task-serviceID:Product-extID",
    ]),
    plannedQuantity: formatQuantity(
      record["Task-quantities-plannedQuantity"],
      getFirstText(record, ["Task-quantities-plannedQuantity-unit:Unit-name"])
    ),
    actualQuantity: formatQuantity(
      record["Task-quantities-actualQuantity"],
      getFirstText(record, ["Task-quantities-actualQuantity-unit:Unit-name"])
    ),
    percentComplete,
    done: percentComplete >= TASK_DONE_PERCENT,
  };
};

const matchesProjectJobSearch = (project = {}, searchText = "") => {
  const normalizedSearch = searchText.trim().toLowerCase();
  if (!normalizedSearch) {
    return true;
  }
  return [project.extId, project.description, project.customer].some((value) =>
    (value || "").toLowerCase().includes(normalizedSearch)
  );
};

const fetchProjectJobs = async ({ limit = PROJECT_JOB_FETCH_LIMIT } = {}) => {
  const personId = APP.LOGIN_USER_PERSON_ID;

  const records = await queryRecords({
    queryFields: {
      fields: PROJECT_JOB_FIELDS,
      where: [
        {
          fieldName: "ProjectWBS-percentComplete",
          operator: "!=",
          value: PROJECT_COMPLETE_PERCENT,
        },
        {
          fieldName: "ProjectWBS-assigned",
          operator: "in",
          value: [personId],
        },
      ],
    },
    limit,
    sort: [
      { property: "ProjectWBS-dates-plannedFinish", direction: "ASC" },
      { property: "ProjectWBS-extID", direction: "ASC" },
    ],
  });

  const projects = records
    .map(getProjectJobSummary)
    .filter((project) => project.id);

  return { data: projects, totalCount: projects.length };
};

const fetchProjectJobDetail = async (projectId = "") => {
  if (!projectId) {
    return null;
  }

  const records = await queryRecords({
    queryFields: {
      fields: PROJECT_JOB_DETAIL_FIELDS,
      where: [{ fieldName: "ProjectWBS-id", operator: "=", value: projectId }],
    },
  });

  return records[0] ? getProjectJobDetail(records[0]) : null;
};

const fetchProjectTasks = async (projectId = "") => {
  if (!projectId) {
    return [];
  }

  const records = await queryRecords({
    queryFields: {
      fields: PROJECT_TASK_FIELDS,
      where: [
        { fieldName: "Task-projectWbsID", operator: "=", value: projectId },
        { fieldName: "Task-billingMilestone", operator: "!=", value: true },
      ],
    },
    intStatus: PROJECT_TASK_INT_STATUSES,
    limit: PROJECT_TASK_FETCH_LIMIT,
    sort: [{ property: "Task-extID", direction: "ASC" }],
  });

  return records.map(getProjectTask).filter((task) => task.id);
};

const isJobCardReviewItem = (item = {}, project = {}) =>
  (!!project.jobCardId && item.resourceId === project.jobCardId) ||
  /job-?card/i.test(String(item.id || "")) ||
  /^\s*job\s*card\s*$/i.test(String(item.title || ""));

const fetchProjectReviewItems = async (project = {}) => {
  if (!project.id) {
    return [];
  }

  const items = await fetchFieldServiceReviewItems({
    projectId: project.id,
    customerId: project.customerId,
    raw: {
      "Task-projectWbsID": project.id,
      "Task-customerID": project.customerId,
      "Task-projectWbsID:ProjectWBS-jobCardID": project.jobCardId,
    },
  });

  return items.filter((item) => !isJobCardReviewItem(item, project));
};

const fetchProjectTaskSignOffs = async (tasks = []) => {
  const taskIds = tasks.map((task) => task.id).filter(Boolean);

  if (!taskIds.length) {
    return {};
  }

  const records = await queryRecords({
    queryFields: {
      fields: [
        "FieldServiceExecution-id",
        "FieldServiceExecution-taskID",
        "FieldServiceExecution-signOff",
      ],
      where: [
        {
          fieldName: "FieldServiceExecution-taskID",
          operator: "in",
          value: taskIds,
        },
      ],
    },
    limit: taskIds.length,
  });

  return records.reduce((signOffsByTask, record) => {
    const execution = mapBackendExecutionRecord(record);
    if (execution.taskID && execution.signOff?.type) {
      signOffsByTask[execution.taskID] = execution.signOff;
    }
    return signOffsByTask;
  }, {});
};

const saveProjectTaskSignOffs = async ({
  tasks = [],
  signOff,
  historyEntry,
}) => {
  const failedTasks = [];

  await Promise.all(
    tasks.map(async (task) => {
      try {
        const existingRecord = await fetchFieldServiceExecutionRecord(task);
        const existingExecution = existingRecord
          ? mapBackendExecutionRecord(existingRecord)
          : {};

        await saveFieldServiceExecutionRecord({
          task,
          existingRecord,
          executionState: {
            signOff: { ...signOff, assignmentId: task.id },
            signOffHistory: [
              ...(existingExecution.signOffHistory || []),
              historyEntry,
            ],
          },
        });
      } catch (error) {
        console.error(`Error saving sign-off for task ${task.id}:`, error);
        failedTasks.push(task);
      }
    })
  );

  return {
    savedCount: tasks.length - failedTasks.length,
    failedTasks,
  };
};

const getActiveResourcePersonIds = (resources) =>
  (Array.isArray(resources) ? resources : [])
    .filter(
      (resource) =>
        resource &&
        resource.personID &&
        Number(resource.intStatus || 0) !== DELETED_INT_STATUS
    )
    .map((resource) => resource.personID);

const getProjectTaskDetail = (record = {}) => {
  const task = getProjectTask(record);
  const resourcePersonIds = getActiveResourcePersonIds(
    record["Task-resources"]
  );
  const personId = APP.LOGIN_USER_PERSON_ID;
  const taskBillable = record["Task-billable"] === true;
  const allResources = record["Task-allResources"] === true;
  const isResource = !!personId && resourcePersonIds.includes(personId);
  const myResourceBillable = (
    Array.isArray(record["Task-resources"]) ? record["Task-resources"] : []
  ).some(
    (resource) =>
      resource &&
      resource.personID === personId &&
      Number(resource.intStatus || 0) !== DELETED_INT_STATUS &&
      resource.billable === true
  );
  const timeBillableAllowed =
    taskBillable && (myResourceBillable || allResources);

  return {
    ...task,
    timeBillableAllowed,
    timeBillableDefault:
      timeBillableAllowed && (isResource ? myResourceBillable : taskBillable),
    remark: stripHtml(getFirstText(record, ["Task-remark:text"])),
    projectExtId: getFirstText(record, ["Task-projectWbsID:ProjectWBS-extID"]),
    plannedQuantityValue: getQuantityValue(
      record["Task-quantities-plannedQuantity"]
    ),
    actualQuantityValue: getQuantityValue(
      record["Task-quantities-actualQuantity"]
    ),
    quantityUnitId:
      getQuantityUnitId(record["Task-quantities-actualQuantity"]) ||
      getQuantityUnitId(record["Task-quantities-plannedQuantity"]),
    quantityUnitName: getFirstText(record, [
      "Task-quantities-actualQuantity-unit:Unit-name",
      "Task-quantities-plannedQuantity-unit:Unit-name",
    ]),
    plannedEffortHours: msToHours(record["Task-plannedEffort"]),
    actualEffortHours: msToHours(record["Task-actualEffort"]),
    billable: taskBillable,
    allResources,
    isResource,
    timeConfAllowed: record["Task-type:TaskType-timeConfAllowed"] !== false,
    quantityAllowed: record["Task-type:TaskType-quantityAllowed"] !== false,
    actualQuantityLock: getActualQuantityLock(
      String(record["Task-type:TaskType-actualQtyUpdate"] ?? ""),
      task.done
    ),
  };
};

const fetchProjectTaskDetail = async (taskId = "") => {
  if (!taskId) {
    return null;
  }

  const records = await queryRecords({
    queryFields: {
      fields: PROJECT_TASK_DETAIL_FIELDS,
      where: [{ fieldName: "Task-id", operator: "=", value: taskId }],
    },
    intStatus: PROJECT_TASK_INT_STATUSES,
  });

  return records[0] ? getProjectTaskDetail(records[0]) : null;
};

const updateTaskFields = async (updateData, fallbackMessage) => {
  const updateResponse = await updateFields(
    { data: updateData },
    {
      userID: APP.LOGIN_USER_ID,
      client: APP.LOGIN_USER_CLIENT,
      language: APP.LOGIN_USER_LANGUAGE,
      testMode: TEST_MODE,
      component: "platform",
      doNotReplaceAnyList: true,
    }
  );

  if (hasUpdateFieldsError(updateResponse)) {
    throw new Error(
      getUpdateFieldsErrorMessage(updateResponse) || fallbackMessage
    );
  }

  return updateResponse;
};

const saveProjectTaskDone = async (task = {}, done = true) => {
  if (!task.id) {
    return null;
  }

  const timestamp = new Date().toISOString();
  const updateData = { "Task-id": task.id };

  if (done) {
    updateData["Task-percentComplete"] = TASK_DONE_PERCENT;
    updateData["Task-dates-actualFinish"] = timestamp;
    updateData["Task-remainingEffort"] = 0;
    if (!task.actualStart) {
      updateData["Task-dates-actualStart"] = timestamp;
    }
  } else {
    updateData["Task-percentComplete"] = 0;
    updateData["Task-dates-actualFinish"] = null;
  }

  return updateTaskFields(updateData, "Unable to update task status.");
};

const saveProjectTaskActualQuantity = async (task = {}, quantity) => {
  if (!task.id) {
    return null;
  }

  const actualQuantity = { quantity: Number(quantity) };
  if (task.quantityUnitId) {
    actualQuantity.unit = task.quantityUnitId;
  }

  return updateTaskFields(
    {
      "Task-id": task.id,
      "Task-quantities-actualQuantity": actualQuantity,
    },
    "Unable to update actual quantity."
  );
};

const pad = (value) => String(value).padStart(2, "0");

const formatUtcDateTime = (date) =>
  `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(
    date.getUTCDate()
  )}T${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(
    date.getUTCSeconds()
  )}-0000`;

const getEntryDate = (date) => {
  const entryDate = new Date(date);
  entryDate.setHours(12, 0, 0, 0);
  return entryDate;
};

const fetchProjectTaskTimeEntries = async (taskId = "") => {
  const employeeId = APP.LOGIN_USER_EMPLOYEE_ID;
  if (!taskId || !employeeId) {
    return [];
  }

  const records = await queryRecords({
    queryFields: {
      fields: [
        "TimeConfirmation-id",
        "TimeConfirmation-extID",
        "TimeConfirmation-tasks",
      ],
      where: [
        {
          fieldName: "TimeConfirmation-tasks-taskID",
          operator: "=",
          value: taskId,
        },
        {
          fieldName: "TimeConfirmation-employeeID",
          operator: "=",
          value: employeeId,
        },
      ],
    },
    limit: TIME_CONFIRMATION_FETCH_LIMIT,
  });

  const entries = [];

  records.forEach((record) => {
    const tasks = Array.isArray(record["TimeConfirmation-tasks"])
      ? record["TimeConfirmation-tasks"]
      : [];

    tasks
      .filter(
        (timeTask) =>
          timeTask?.taskID === taskId &&
          Number(timeTask.intStatus || 0) !== DELETED_INT_STATUS
      )
      .forEach((timeTask) => {
        (Array.isArray(timeTask.items) ? timeTask.items : [])
          .filter(
            (item) => item && Number(item.intStatus || 0) !== DELETED_INT_STATUS
          )
          .forEach((item) => {
            entries.push({
              key: `${record["TimeConfirmation-id"]}-${item.subID || entries.length}`,
              timesheetId: record["TimeConfirmation-id"],
              start: item.start || "",
              hours: msToHours(item.actualTime),
              remark: getBusText(item.remark),
              billable: timeTask.billable === true,
            });
          });
      });
  });

  return entries.sort(
    (first, second) =>
      new Date(second.start).getTime() - new Date(first.start).getTime()
  );
};

const saveProjectTaskTimeEntry = async ({
  task = {},
  date,
  hours,
  remark = "",
  billable = false,
}) => {
  const employeeId = APP.LOGIN_USER_EMPLOYEE_ID;
  const hoursNumber = Number(hours);

  if (!task.id || !employeeId || !date) {
    throw new Error("Required parameters missing.");
  }
  if (
    !Number.isFinite(hoursNumber) ||
    hoursNumber <= 0 ||
    hoursNumber > MAX_TIME_ENTRY_HOURS
  ) {
    throw new Error("Invalid hours.");
  }

  const dateString = formatUtcDateTime(getEntryDate(date));

  const response = await fetchData(
    API_ENDPOINTS.INVOKE,
    "POST",
    { "Content-Type": "application/json" },
    JSON.stringify({
      interfaceName: "TimeConfirmationApi",
      methodName: "createEntryForTaskDate",
      userID: APP.LOGIN_USER_ID,
      paramsMap: {
        timeEntries: [
          {
            startDateStr: dateString,
            endDateStr: dateString,
            actualTime: Math.round(hoursNumber * MS_PER_HOUR),
            taskID: task.id,
            itemRemark: remark.trim(),
            billable: !!task.timeBillableAllowed && !!billable,
            clientSequence: Math.floor(100000 + Math.random() * 900000),
          },
        ],
        employeeID: employeeId,
        languageID: APP.LOGIN_USER_LANGUAGE,
        userID: APP.LOGIN_USER_ID,
        clientID: parseInt(APP.LOGIN_USER_CLIENT, 10),
        createNewEntry: false,
      },
    })
  );

  const messages = Array.isArray(response?.retVal?.messages)
    ? response.retVal.messages
    : [];
  const failedMessages = messages
    .filter((message) => message && message.success === false)
    .map((message) => message.message_text)
    .filter(Boolean);

  if (!response?.success || failedMessages.length) {
    throw new Error(
      failedMessages.join(" | ") ||
        response?.message ||
        "Unable to save time entry."
    );
  }

  return response;
};

const fetchSignedJobCard = async (project = {}) => {
  const fileIds = project.files || [];
  if (!fileIds.length) {
    return null;
  }

  const records = await queryRecords({
    queryFields: {
      fields: [
        "Attachment-id",
        "Attachment-original",
        "Attachment-sourceFile",
        "Attachment-mIMEtype",
      ],
      where: [{ fieldName: "Attachment-id", operator: "in", value: fileIds }],
    },
    limit: fileIds.length,
  });

  const signed = records
    .map((record) => ({
      attachmentId: record["Attachment-id"] || "",
      original: record["Attachment-original"] || "",
      fileName: record["Attachment-sourceFile"] || "",
    }))
    .map((file) => ({
      ...file,
      signedName: file.fileName.slice(
        file.fileName.indexOf(SIGNED_JOB_CARD_PREFIX)
      ),
    }))
    .filter(
      (file) =>
        file.attachmentId && file.fileName.includes(SIGNED_JOB_CARD_PREFIX)
    )
    .sort((a, b) => b.signedName.localeCompare(a.signedName));

  return signed[0] || null;
};

const addAttachmentToProjectFiles = async (projectId, attachmentId) => {
  const [record] = await queryRecords({
    queryFields: {
      fields: ["ProjectWBS-id", "ProjectWBS-files"],
      where: [{ fieldName: "ProjectWBS-id", operator: "=", value: projectId }],
    },
  });
  const currentFiles = Array.isArray(record?.["ProjectWBS-files"])
    ? record["ProjectWBS-files"]
    : [];

  if (currentFiles.includes(attachmentId)) {
    return;
  }

  const updateResponse = await updateFields(
    {
      data: [
        {
          "ProjectWBS-id": projectId,
          "ProjectWBS-files": [...currentFiles, attachmentId],
        },
      ],
    },
    {
      userID: APP.LOGIN_USER_ID,
      client: APP.LOGIN_USER_CLIENT,
      language: APP.LOGIN_USER_LANGUAGE,
      testMode: TEST_MODE,
      component: "platform",
    }
  );

  if (hasUpdateFieldsError(updateResponse)) {
    throw new Error(
      getUpdateFieldsErrorMessage(updateResponse) ||
        "Unable to attach the signed Job Card to the project."
    );
  }
};

const fetchJobCardRecipients = async () => {
  const recipients = [];

  try {
    if (APP.LOGIN_USER_PERSON_ID) {
      const [person] = await queryRecords({
        queryFields: {
          fields: ["Person-id", "Person-name-knownAs", "Person-preferredEmail"],
          where: [
            {
              fieldName: "Person-id",
              operator: "=",
              value: APP.LOGIN_USER_PERSON_ID,
            },
          ],
        },
      });
      if (person?.["Person-preferredEmail"]) {
        recipients.push({
          key: "me",
          name: person["Person-name-knownAs"] || "",
          email: person["Person-preferredEmail"],
        });
      }
    }
  } catch (error) {
    console.error("Error loading own email:", error);
  }

  let manager = { key: "manager", name: "", email: "", missing: "manager" };
  try {
    if (APP.LOGIN_USER_EMPLOYEE_ID) {
      const [employee] = await queryRecords({
        queryFields: {
          fields: [
            "Resource-id",
            "Resource-manager",
            "Resource-manager:Person-name-knownAs",
            "Resource-manager:Person-preferredEmail",
          ],
          where: [
            {
              fieldName: "Resource-id",
              operator: "=",
              value: APP.LOGIN_USER_EMPLOYEE_ID,
            },
          ],
        },
      });
      if (employee?.["Resource-manager"]) {
        const managerEmail =
          employee["Resource-manager:Person-preferredEmail"] || "";
        manager = {
          key: "manager",
          name: employee["Resource-manager:Person-name-knownAs"] || "",
          email: managerEmail,
          missing: managerEmail ? "" : "email",
        };
      }
    }
  } catch (error) {
    console.error("Error loading manager email:", error);
  }

  recipients.push(manager);
  return recipients;
};

const sendJobCardEmail = async ({
  projectId,
  toRecipients,
  subject,
  body,
  attachmentId,
}) => {
  const response = await fetchData(
    API_ENDPOINTS.INVOKE,
    "POST",
    { "Content-Type": "application/json" },
    JSON.stringify({
      interfaceName: "MailApi",
      methodName: "sendMailWithFiles",
      userID: APP.LOGIN_USER_ID,
      paramsMap: {
        subject,
        body,
        toRecipients,
        from: APP.LOGIN_USER_ID,
        ccRecipients: [],
        msgType: "",
        busObjCat: "ProjectWBS",
        busObjID: projectId,
        userID: APP.LOGIN_USER_ID,
        client: String(APP.LOGIN_USER_CLIENT),
        languageID: APP.LOGIN_USER_LANGUAGE,
        attachments: attachmentId ? [attachmentId] : [],
      },
    })
  );

  if (!response || response.success === false) {
    throw new Error(response?.message || "Unable to send the Job Card.");
  }

  return response;
};

export {
  addAttachmentToProjectFiles,
  fetchJobCardRecipients,
  fetchSignedJobCard,
  sendJobCardEmail,
  SIGNED_JOB_CARD_PREFIX,
  fetchProjectJobDetail,
  fetchProjectJobs,
  fetchProjectReviewItems,
  fetchProjectTaskDetail,
  fetchProjectTaskSignOffs,
  fetchProjectTasks,
  fetchProjectTaskTimeEntries,
  getProjectJobSummary,
  matchesProjectJobSearch,
  saveProjectTaskActualQuantity,
  saveProjectTaskDone,
  saveProjectTaskSignOffs,
  saveProjectTaskTimeEntry,
};
