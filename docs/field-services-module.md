# Field Services Module

This document is a shared reference for testers, developers, and business analysts working with the mobile Field Services, displayed as Jobs in the app.

## Purpose

Field Services is a personal work execution module for field users. It helps a user see assigned work, review customer and assignment information, capture execution evidence, collect customer acknowledgement, and complete jobs from the mobile app.

## Access

Access is controlled from the logged-in user's `accessRoles` value.

| Role | Behavior |
| --- | --- |
| `FieldServices` | Shows the Jobs card and allows the user to work with assigned jobs. |
| `FieldServicesAdmin` | Shows the Jobs card and the Job Settings menu. Admin access implies normal Field Services access. |
| `ProjectJobs` | Shows the Project Jobs card. Independent of the Field Services roles; give both values to see both cards. |

The app checks `accessRoles` / `User-accessRoles`. It does not use `User-access`, because that field is a boolean.

## Main Screens

### Home

The Home screen shows the Jobs card only when the user has Field Services access. The card count is hidden until job data finishes loading, so users do not briefly see an incorrect zero count.

### Jobs Dashboard

The dashboard gives a high-level work summary:

- Assigned count
- In Progress count
- Completed count
- Quick actions: View All Assignments, Start Next Assignment, Open Map
- Active Assignments needing attention

Active Assignments are assigned or in-progress jobs that still require action. They are ordered by urgency, with breached and at-risk SLA work first.

### Assignment List

The full list screen supports:

- Status filters
- Priority filters
- SLA status filters
- Customer filtering
- Date range filtering
- Sorting by target completion date, priority, or recently updated
- Search by job/task description

Header counts reflect the filtered result set.

### Job Detail

The Job Detail screen is the main execution workspace. It displays:

- Job summary and status
- SLA status and target completion
- Customer information
- Customer review items
- Checklist
- Work photos
- Customer sign-off
- Status progression
- Status history
- Additional information

### Project Jobs

The Home screen shows a Project Jobs card directly below Jobs for users with the `ProjectJobs` access role. It lists open projects for the logged-in person, matching the web "Search List Projects" screen:

| Rule | Condition |
| --- | --- |
| Open | `ProjectWBS-percentComplete != 100` |
| Mine | `ProjectWBS-assigned` contains the person (projects the person only leads are not listed) |

Each project shows Project ID, customer, description, planned finish, and percent complete. The search box filters the loaded projects by Project ID, customer, or description.

#### Project Detail

Tapping a project opens Project Detail. The header shows the customer, Project ID, % complete, description, project leader, planned start–finish and Site (`ProjectWBS-location`, with a Navigate icon) — each line hidden when empty; there is no SLA section.

| Section | Content and source |
| --- | --- |
| Customer Information | Customer, contact, email, phone, alternate contact (`ProjectWBS-alternateContact`), customer location (hidden when the customer has no address; the project site is shown in the header instead). Email, phone and location rows have Email, Call and Navigate icons. Contact is the project billing contact (`ProjectWBS-billingContactID`), falling back to the customer's primary contact. |
| Job Documents | Scope of Work (the review items Job Detail resolves: review templates plus `src/config/fieldServiceReviewOverrides.js`, excluding the Job Card) and one Job Card row ("Not printed yet. Print it in iBE Web." when missing). Once signed, the Job Card row opens the signed copy and shows "Signed". Each row shows View, or "Not available". |
| Tasks | Tasks with `Task-projectWbsID` = project id and `Task-billingMilestone` not true, intStatus 0 or 1. Shows service, description, planned and actual quantity, and a Done or Open status label (`Task-percentComplete` = 100). The whole row opens Task Detail. |
| Customer Sign-Off | Sign-off status, Collect Customer Sign-Off, Send Job Card. |

Job Card and sign-off rules:

- The original Job Card is `ProjectWBS-jobCardID`, printed from iBE Web (Job Traveller).
- Project Task Detail shows a read-only Customer Sign-Off card: signed by whom and when, skipped with the reason, or not collected yet.
- On iOS the Job Card opens in the app. On Android it opens through the share sheet.
- Collect / Update Customer Sign-Off is greyed out, and shows the reason when tapped, if the project has no tasks, has no Job Card, or the Job Card has not been opened since the project screen was opened.
- Every sign-off is new: signatures always start empty, and saving replaces the previous sign-off. When updating, the sheet shows "Last signed by <name> on <date>. Signing again replaces it." (or the skipped date). Old signatures are never reused.
- The sheet has two modes, Customer Signs and Customer Not Available. Customer Signs needs the customer's name (filled from the last sign-off or the project contact) and signature; Customer Not Available needs a reason. The engineer's signature is always required, and the engineer's name comes from the logged-in user. Switching modes keeps what was entered.
- The Job Card's own acceptance text ("Signing of this document shall constitute acceptance of the project as stated above. This document serves as a proof of delivery for invoicing purposes and closes the order.") is shown above the customer signature in the app and printed once under the Project ID on the sign-off page.
- Save stays disabled until everything needed is filled in, with a "Still needed: …" line listing what is missing.
- Each signature is a "Tap to sign" box (`src/components/SignatureField.js`). Once signed it shows the signature with "Tap to change". Tapping opens a full-screen signing view with the current signature and Clear, Cancel and Done at the bottom. Done keeps what is on the pad (an empty pad removes the signature); Cancel leaves it unchanged. Scrolling the sheet cannot draw on a signature.
- The confirm pop-up warns when tasks are not done ("2 of 5 tasks are not done. Sign off anyway?"). It warns but does not block.
- After a successful save the app asks "Send the signed Job Card now?" and opens the Send sheet with the customer contact ticked (or Me when the customer has no email). It is not offered when some tasks failed to save.
- The added sign-off page is titled "Job Information Card Sign-Off" and carries the Project ID, the acceptance text, then "Signature of Service Engineer / ZEISS" and "Signature of Customer / Company" boxes, each with name and date (the same wording as the printed card). Signatures are drawn as vector paths, centred and scaled to the box. When the customer did not sign, their box shows "Customer did not sign: <reason>" with no name or date line.
- A grey "Electronic sign-off" box with an info icon closes the page. It says the signatures were captured electronically on a digital device on the sign-off date and time, and that the printed signature lines on the Job Information Card are not required. When the customer did not sign, it says only the engineer signed electronically and the customer signature was not collected. It does not quote a page number, because the printed signing section can fall on any page of the card.
- On save, the app builds a signed Job Card PDF on the device (`src/utils/JobCardPdfUtils.js`, pdf-lib). It is the original Job Card plus the sign-off page (or the skip reason in place of the customer signature). If the original is not a PDF, the signed file is the sign-off page alone.
- The signed PDF is uploaded as `JobCard-Signed-<projectId>-<yyyyMMdd-HHmmss>.pdf` and added to `ProjectWBS-files`. The original stays as it is. The newest `JobCard-Signed-` file in the project's files is the signed copy.
- The app shows one Job Card. It uses the signed copy only when it was created after the current original; the creation time is read from the attachment ids. If the Job Card was reprinted in web after the last sign-off, the row opens the new original with "Reprinted after the last sign-off. Collect sign-off again." If there is no original, a signed copy is ignored and sign-off stays blocked.
- Viewing the Job Card (original or signed) counts as viewed. If the project's Job Card changes on refresh, it must be viewed again. Re-signing always starts from the original, never from an earlier signed copy.
- One customer signature (or skip reason) is uploaded once and recorded on every task of the project, in each task's `FieldServiceExecution.signOff` with a sign-off history entry. The task's checklist, photos and status are kept. The same sign-off then shows on each task's Job Detail screen.
- Send Job Card opens a sheet with checkboxes for Me (logged-in person's preferred email), My Manager (`Resource-manager` of the employee record; when there is no manager, or the manager has no email, the row is shown greyed with "No manager is assigned on your employee record." or "Your manager <name> has no email address.") and the customer contact, plus an Other email field. More than one recipient can be chosen. It emails the same file the Job Card row opens (signed copy, otherwise the original), through `MailApi.sendMailWithFiles`, linked to the project. "Share with another app" opens the device share sheet as a fallback.
- If some tasks fail to save, the screen reports how many were saved; pulling to refresh shows the current state.

#### Task Detail

Tapping a task in Project Detail opens Task Detail. Project Detail reloads when the user comes back, so Done and quantities are current.

| Area | Behavior |
| --- | --- |
| Read-only | Service, description (first lines, with View full description opening a pop-up that also shows `Task-remark`), planned quantity, planned and actual effort in hours (shown only when either is set). |
| Done | Checking sets `Task-percentComplete` = 100, `Task-dates-actualFinish` = now, `Task-remainingEffort` = 0, and `actualStart` if it is empty. Unchecking asks for confirmation, then sets `percentComplete` = 0 and clears `actualFinish`. Per-resource progress on `Task-resources` is not changed (the web does change it). |
| Actual Qty | Saves `Task-quantities-actualQuantity` as `{quantity, unit}`, keeping the existing unit (actual, else planned). Hidden when the task type does not allow quantities. Read-only, with a note, when the server would overwrite it: task type `actualQtyUpdate` = 2 (calculated from % complete, always) or 4 (set to the planned quantity once the task is 100% complete, while the task is done). The same server rule applies to web saves. |
| Time Entry | Date, hours (more than 0, up to 24), remark and Billable. Saved through `/api/invoke` `TimeConfirmationApi.createEntryForTaskDate`, the same call the web uses, for the logged-in user's employee. The server finds or creates the timesheet that covers the date. Billable and non-billable time are separate lines: saving again for the same date and billable choice replaces that day's entry. On a done task a warning says not to enter time after the finish date (it does not block, as on web). |
| Billable | Defaults like the web time pop-up: the user's own resource line billable flag (or the task's billable flag when the task is open to all resources and the user has no line). It is greyed out as non-billable, with a note, when the server would record the time as non-billable anyway: the task is not billable, or the user's resource line is not billable and the task is not open to all resources. Quantity-based task types have non-billable resource lines, so their time is always non-billable. |
| My Time Entries | The user's entries on this task, read from `TimeConfirmation` (`tasks[].items[]`), newest first, with the remark (the first text in the user's language) and a read-only Billable or Non-billable label from the timesheet task line. |

Time entry is blocked, with a message, when the user has no employee record, the task type does not allow time recording, or the user is not an active resource on the task and the task is not open to all resources. Server errors, such as a submitted timesheet, are shown as returned.

The selected date is sent as 12:00 local time in UTC, so the day does not shift across time zones.

## My Tasks Rule

A task belongs to the current user's Field Services work if the logged-in person is linked to the task by one of these relationships:

- `Task-responsible`
- `Task-assigned`
- `Task-extStatus-recipient`
- `Task-extStatus-recipientList`

Only active tasks are shown.

## Status Classification

The app derives status from task execution fields, not Kanban status.

| Status | Rule |
| --- | --- |
| Completed | `actualFinish` is populated, or `percentComplete >= 100` |
| In Progress | `actualStart` is populated, `actualFinish` is empty, and `percentComplete > 0` |
| Assigned | `actualStart` and `actualFinish` are empty, and `percentComplete == 0` |

## SLA Rules

SLA status is derived from the target completion date.

| SLA Status | Rule |
| --- | --- |
| Breached | Current date/time is after target completion. |
| At Risk | Target completion is within the configured at-risk window. |
| On Track | Target completion is outside the at-risk window. |

The default at-risk window is four hours unless overridden by policy.

## Execution Workflow

Supported workflow statuses:

- Assigned
- En Route
- Arrived Onsite
- Work Started
- Blocked
- Completed

Users cannot skip required workflow steps:

Assigned -> En Route -> Arrived Onsite -> Work Started -> Completed

Blocked can be selected from active stages and requires a reason.

Each status update records:

- Previous status
- New status
- Timestamp
- GPS coordinates when available
- User/person who recorded the change
- Reason when applicable

## Completion Validation

The app prevents completion until configured requirements are met:

- Required checklist items completed
- Required work photos captured/uploaded
- Required customer review acknowledgement completed
- Required customer sign-off captured or skipped with a reason
- Current status allows completion

Once sign-off is captured or skipped, earlier evidence such as checklist and photos is locked to preserve what the customer acknowledged.

## Customer Information

Customer information is derived from `Task-customerID -> Customer`.

Displayed information includes:

- Customer name
- Customer address
- Primary contact name
- Contact job title
- Contact email
- Contact phone

If the customer has `primaryContact`, that person is used as the default contact. Customer address navigation prefers coordinates when available, then location/address details.

## Customer Review

Customer Review is separate from Customer Sign-Off. It is intended for information the customer should review before acknowledgement, such as scope, job card, work instructions, or safety information.

Review items can come from:

- `FieldServiceReviewTemplate` records
- Client-specific mobile overrides in `src/config/fieldServiceReviewOverrides.js`

The template model is generic. It supports configured review items without hardcoding document labels in the main UI. The current mobile override file exists for client-specific sources that are not yet modeled consistently in backend configuration.

Supported review item styles include:

- Rich text / field group content
- Resource/document references, such as PDF attachments

## Job Settings

Job Settings are visible only for users with `FieldServicesAdmin`.

Settings include:

- Policies
- Checklist templates
- Review templates

### Policies

Policies configure execution behavior such as:

- SLA at-risk hours
- Required work photo count
- Checklist required
- Customer sign-off required
- Customer review required
- Checklist template
- Review template
- Skip reason list ID
- Blocked reason list ID
- Task changed-since cutoff

Policy scope can be narrowed by task type, customer, project, and effective dates. More specific matching policies win over generic defaults.

Reason lists are maintained in the standard `Lists` collection. The mobile policy editor uses fixed list IDs so each reason type stays separate:

| Reason Type | Lists ID |
| --- | --- |
| Customer sign-off skip reasons | `FieldServiceSignOffSkipReasons` |
| Blocked assignment reasons | `FieldServiceBlockedReasons` |

If either list is unavailable or has no usable entries, the app falls back to standard built-in reasons.

### Checklist Templates

Checklist templates define the checklist shown on Job Detail. Items support:

- Item label
- Required flag
- Sequence
- Help text

Required items block job completion until checked.

### Review Templates

Review templates define customer-facing review items. Items should be configured generically where possible. Client-specific hardcoded paths should be avoided unless backend data is not yet normalized.

## Backend Objects

Field Services execution data is stored separately from Task to avoid overloading the Task object.

Main objects:

- `FieldServiceExecution`
- `FieldServicePolicy`
- `FieldServiceChecklistTemplate`
- `FieldServiceReviewTemplate`

`FieldServiceExecution` stores:

- Linked task ID
- Current execution status
- Status history
- Checklist completion
- Work photos
- Customer review acknowledgement
- Customer sign-off
- Sign-off history
- Completion metadata

On completion, the app also updates Task completion fields:

- `actualFinish`
- `percentComplete = 100`

## Date Handling

Execution timestamps are saved in UTC ISO format. UI display should be local time.

## Testing Checklist

Recommended test flow:

1. Give the test user `accessRoles = FieldServices`.
2. Confirm Jobs card appears and Job Settings does not.
3. Give the test user `accessRoles = FieldServicesAdmin`.
4. Confirm Jobs card and Job Settings appear.
5. Open Jobs and verify dashboard counts.
6. Open View All Assignments and verify filters, search, sorting, and header count.
7. Open a job detail.
8. Progress status from Assigned to Work Started.
9. Complete all required checklist items.
10. Capture the required number of work photos.
11. Review required customer review items and record acknowledgement.
12. Capture customer sign-off, or skip with a reason if allowed.
13. Complete the job.
14. Reopen the job and confirm execution state was saved to backend.

## Known Limitations and Technical Debt

### Configuration

- Some customer review items are still resolved through client-specific mobile overrides in `src/config/fieldServiceReviewOverrides.js`.
- The preferred long-term design is to keep review item definitions fully backend-configurable through `FieldServiceReviewTemplate`.
- Mobile overrides should be treated as temporary compatibility logic for customer/project data that is not yet normalized in backend configuration.

### Documents and Preview

- PDF and document handling depends on platform capabilities.
- Unsupported document types are offered for download/share instead of in-app preview.
- A native PDF viewer dependency should be considered if production requires reliable in-app PDF viewing across Android and iOS.

### Notifications and Offline Use

- Assignment notifications still need separate production validation if they are required for rollout.
- Offline execution and sync conflict handling should be reviewed before supporting disconnected field work as a formal requirement.

### Access and Authentication

- Role values must be returned reliably in authentication data as `accessRoles` / `User-accessRoles`.
- The app does not use `User-access` for Field Services authorization because that field is boolean.

### Backend Consistency

- Field Services objects must exist in backend metadata and collections before mobile execution data can be saved reliably.
- Checklist, review template, policy, and execution objects should be included in deployment/setup scripts for each environment.
- Existing tasks may not have matching Field Services execution records; the mobile app creates execution state as users start interacting with the assignment.

### Testing Gaps

- End-to-end completion should be tested on both Android and iOS real devices.
- Store/TestFlight builds should verify camera, location, document preview/download, call, email, and map actions.
- Large assignment lists should be tested with realistic production-like task volumes and policy cutoff dates.
