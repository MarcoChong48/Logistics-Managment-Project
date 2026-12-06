# Delivery migration for Codex: the new Delivery Worker pages on the live backend

Written 2026-11-23 by the Delivery redesign chat. Part 8 (answers to Codex's first review) and the lines it
corrects were added 2026-12-01; the Delivery migration now runs before the Warehouse one (Part 8.1). It builds on the Warehouse migration
(`migration/WAREHOUSE_MIGRATION_FOR_CODEX.md`), which builds on the Client migration
(`migration/CLIENT_MIGRATION_FOR_CODEX.md`), which builds on the Admin migration (`GrandProject/AdminMigrationPreview/`,
branch `admin-react-preview`: `docs/previews/ADMIN_UI_PREVIEW.md`, `frontend/scripts/stage-spring-preview.mjs`,
`deploy/compose/compose.preview.yaml`, `frontend/src/api/http.ts`, the `live*.ts` adapters, `docs/testing/testcase.md`). Every endpoint below
names the file it was read from. Paths starting with `Integration/` are inside `GrandProject/Integration/` (a copy of
`integration/lms-20261122`); `.../delivery/` means `Integration/backend/src/main/java/com/lms/backend/delivery/`,
`.../static/delivery/` means `Integration/backend/src/main/resources/static/delivery/`.

---

## 1. Prompt for Codex (paste as it is)

> You are migrating the **Delivery Worker** pages of the LMS (Logistics Management System) to the live Spring Boot
> backend, the way the Admin pages were migrated on branch `admin-react-preview` (`GrandProject/AdminMigrationPreview/`)
> and the Client and Warehouse pages after them (`GrandProject/WholeSystemUI/migration/CLIENT_MIGRATION_FOR_CODEX.md`,
> `WAREHOUSE_MIGRATION_FOR_CODEX.md`).
>
> The new Delivery pages are the `#/delivery/...` routes of the React app in `GrandProject/WholeSystemUI/` (React 19,
> TypeScript, Tailwind 4, Vite, `HashRouter`). They run today on a stand-in API with a sample world: every page reads
> and acts only through `src/delivery/api/delivery.ts` (and the shared `src/shared/auth.ts`). Each exported function
> of that file is named after the Spring endpoint it stands for, with the same request and answer fields
> (`src/delivery/api/types.ts` is the answer of `GET /api/delivery/workspace`, field for field). Every agreed
> Delivery function has a live endpoint, so the file has no switched-off part. Your job: add live adapters for those
> functions, stage the built app for Spring to serve on the same origin, and set up a side-by-side preview on its
> own port and database. Do not redesign pages and do not change the backend's rules.
>
> Read first, in this order: `GrandProject/WholeSystemUI/migration/DELIVERY_MIGRATION_FOR_CODEX.md` (this file),
> `WAREHOUSE_MIGRATION_FOR_CODEX.md` and `CLIENT_MIGRATION_FOR_CODEX.md` (the HTTP layer, staging and preview this
> file reuses), `GrandProject/WholeSystemUI/README.md` (Delivery section), `GrandProject/WholeSystemUI/REDESIGN_BRIEF.md`,
> `GrandProject/AdminMigrationPreview/ADMIN_UI_PREVIEW.md` and its `frontend/src/api/http.ts`, the Delivery Java in
> `GrandProject/Integration/backend/src/main/java/com/lms/backend/delivery/` (`workspace/DeliveryWorkspaceController.java`,
> `workspace/DeliveryWorkspaceService.java`, `workspace/DeliveryFullWorkspaceData.java`, `pickup/DeliveryPickupController.java`,
> `pickup/DeliveryPickupService.java`, `attempts/DeliveryAttemptController.java`, `attempts/DeliveryAttemptService.java`,
> `attempts/DeliveryProofStore.java`, `returns/DeliveryReturnController.java`, `returns/DeliveryReturnService.java`,
> `support/DeliveryCommands.java`, `support/DeliveryValues.java`), `GrandProject/Integration/docs/DELIVERY_INTEGRATION_ZH_HK.md`
> and `docs/roles/DELIVERY_TEAM_HANDOFF_ZH_HK.md`, and the current pages in
> `GrandProject/Integration/backend/src/main/resources/static/delivery/` (especially `assets/app/workspace.js`, whose
> request keys, retry and redirect rules the adapters must keep).
>
> Your first reply is a read-only review: do not change any file yet. Confirm the page map (Part 3) and the function
> map (Part 4) against the code, list anything that does not match, and ask **at most three** focused questions about
> what this file leaves open (the GAP lines of Part 4 and the differences in Part 5 are the likely ones). Then wait
> for the answers.

---

## 2. Decisions already made

1. **Same origin, real APIs.** The React app talks to the real Spring Boot APIs with `fetch`; Spring serves the built
   app on the same origin. Spring keeps sessions, the CSRF token, password changes, the idle timeout and the role
   checks.
2. **Reuse the HTTP layer of the Client migration.** `src/shared/api/http.ts` (CSRF header from
   `GET /api/shared/session`, one retry on `SHARED_SECURITY_TOKEN_INVALID`, `ApiError` with status, code and field).
   If the Client and Warehouse migrations are not merged yet, create it exactly as the Client migration's Part 2
   says. Every live adapter returns the stand-in's shape: `ActionResult<T>` (`src/shared/lib/result.ts`) with `ok`,
   `message`, `data`, `code`, `status`, `field`. Add one multipart helper (`postForm(path, FormData)`) that sends the
   CSRF header and no `Content-Type` (the browser sets the boundary), as `shared-common.js` `sharedSendRequest` does
   for a `FormData` body (`Integration/backend/src/main/resources/static/shared/shared-common.js` lines 56 to 72).
3. **One switch between stand-in and live.** Add `src/delivery/api/live.ts` with one live function per exported
   function of `delivery.ts`, picked at build time (`import.meta.env.VITE_LMS_LIVE === "1"`), as the Client and
   Warehouse migrations do. The stand-in stays for `npm run dev` and the checks. `src/delivery/api/testTools.ts`
   stays stand-in only (Part 6).
4. **Shared pages.** Log in, welcome and change password already use the new design (Admin migration). Only their
   routing changes: `shared/login/SharedStartPageRule.java` line 35 sends `DELIVERY_WORKER` to the new start page
   (Part 3) instead of `/delivery/index.html`, and the welcome page's Delivery link points there.
5. **Where the Delivery app is served.** Build `WholeSystemUI` with `--base /delivery/redesign/` and stage it at
   `/delivery/redesign/` (entry `/delivery/redesign/index.html#/delivery/overview`). Everything under `/delivery/**`
   and `/api/delivery/**` is `hasRole(DELIVERY_WORKER)` in `shared/login/SharedSecurityConfiguration.java` line 76, so
   the static pages keep the role check.
6. **Side-by-side preview first.** Review on its own local port and database: **port 18095**, Compose project
   **`lms-delivery-redesign-preview`**, its own session cookie (`LMS_DELIVERY_PREVIEW_SESSION`), Stripe disabled,
   profile `delivery-full` on (every write endpoint of Part 4 needs it) with the Delivery overlay
   (`Integration/compose.delivery-integration.yaml`: migration 07 and the private proof volume), and `admintest` on
   (fixtures, Part 7). The current entry point (`/delivery/index.html`) is switched only after sign-off. Start from
   branch `client-react-preview` at `56c5fdb` in a new local clone (Part 8.1). `admin-react-preview` alone has no
   Delivery backend and is never the starting point.
7. **Old address keeps working.** The current Delivery pages are one file with hash views (`index.html#overview`,
   `#pickup`, `#deliveries`, `#delivery-detail/{packageId}`, `#record-outcome/{packageId}`, `#returns`, `#history`,
   `#notifications`, `#integrations`). As the Admin preview did with `legacy-admin-entry.js`, `index.html` becomes a
   small entry page that forwards each old hash to the new route (Part 3); the two item views need the package ID
   turned into an order reference, which the forwarding entry reads from `GET /api/delivery/workspace`
   (`tasks[].id` → `tasks[].orderReference`, else `attempts[]`).
8. **Privacy by custody.** The workspace sends `recipientName`, `phone` and `address` only for a package the worker
   holds and is responsible for (`DeliveryWorkspaceService.activeTasks`, the `details` lateral join), and a proof
   `url` only while its attempt is on the way (`proofMetadata`, `active`). The pages show exactly that and never
   keep it: no address or name goes into the URL, a page title, `localStorage` (the saved filters keep only `ORD-`
   and `PKG-` codes, `DeliveriesPage.tsx` `saveFilter`) or the console.

---

## 3. Page map

| New page (route in WholeSystemUI) | File in `src/delivery/` | Replaces (view of `.../static/delivery/`) | Address before | Address after |
|---|---|---|---|---|
| Overview (start page) | `pages/OverviewPage.tsx` (+ `components/NextStepCard.tsx`) | `assets/features/overview/index.js` | `/delivery/index.html#overview` | `/delivery/redesign/index.html#/delivery/overview` (`?done=ORD-…` after "Confirm delivered" shows the delivered band) |
| Pickup | `pages/PickupPage.tsx` (+ `components/ClaimBox.tsx`, `src/shared/components/ScanBox.tsx`, `CameraScanWindow.tsx`) | `assets/features/pickup/index.js` (the claim form and the list cards) | `#pickup` | `#/delivery/pickup` (`?claim=1` opens the camera on a touch screen, focuses the claim field with a mouse) |
| Pickup list (detail, collect by scan, claim an open list) | `pages/PickupListPage.tsx` (+ `components/ClaimBox.tsx`, `components/Dialogs.tsx` `CannotCollectDialog`, `CloseListDialog`) | the per-list section of `pickup/index.js` (collect form, Cannot collect, Close list) | `#pickup` | `#/delivery/pickup/{pickupListId}` |
| My deliveries | `pages/DeliveriesPage.tsx` (+ `components/DeliveringTo.tsx`, `Dialogs.tsx`) | `assets/features/deliveries/index.js` `renderDeliveries` | `#deliveries` | `#/delivery/deliveries?show=all\|road\|start\|failed\|back` (`&q=` only for an order or package code; a typed name stays in the page) |
| Delivery (detail) | `pages/DeliveryPage.tsx` (+ `components/ProofWindow.tsx`) | `deliveries/index.js` `renderDeliveryDetails` | `#delivery-detail/{packageId}` | `#/delivery/deliveries/{orderReference}` |
| Record outcome | `pages/RecordOutcomePage.tsx` (+ `src/shared/components/CaptureBox.tsx`) | `assets/features/deliveries/outcome.js` | `#record-outcome/{packageId}` | `#/delivery/deliveries/{orderReference}/outcome?outcome=delivered\|failed` |
| Returns | `pages/ReturnsPage.tsx` | `assets/features/returns/index.js` ("Return handoffs") | `#returns` | `#/delivery/returns?page=N` |
| Attempt history | `pages/HistoryPage.tsx` | `assets/features/history/index.js` | `#history` | `#/delivery/history?q=&outcome=&proof=&page=N` |
| Notifications | `pages/NotificationsPage.tsx` | `assets/features/notifications/index.js` (notices and review queue) | `#notifications` | `#/delivery/notifications?show=all\|unread&page=N` (`#reviews` jumps to the reviews) |
| Decisions and integrations | `pages/IntegrationsPage.tsx` | `assets/features/integrations/index.js` | `#integrations` | `#/delivery/integrations` |
| Test tools | `pages/TestToolsPage.tsx` | none (the current pages have no test tools; Part 6) | none | `#/delivery/test-tools` (test mode only) |
| Not found | `pages/DeliveryNotFoundPage.tsx` | none | none | any other `#/delivery/…` |
| The frame | `DeliveryFrame.tsx` on `src/shared/components/Frame.tsx` | `assets/app/shell.js` and the session parts of `index.html` | every view | every page |

---

## 4. Function map

Every exported function of `src/delivery/api/delivery.ts`. The backend answers times as ISO instants
(`Instant.toString()`); the adapter turns each into a number (`Date.parse`) so the pages' formats work unchanged.
IDs are strings in both. Every write needs a UUID `requestId` (Part 5).

### 4.1 Read

| Function | Endpoint | Answer fields used | Source |
|---|---|---|---|
| `readWorkspace` (every page and the frame) | `GET /api/delivery/workspace` | `user` (`id`, `username`), `capabilities` (`pickup`, `attempts`, `returns`, `proofs`), `stats` (`readyLists`, `inTransit`, `deliveredToday`, `pendingReturns`, `failedAttempts`), `pickupLists[]` (`id`, `qrCode`, `status`, `createdAt`, `assignedTo`, `claimedBy`, `claimedAt`, `stale`, `packages[]`: `id`, `qrCode`, `orderReference`, `status`, `itemSummary`, `collectionOutcome`, `cannotCollectReason`, `holdReason`), `tasks[]` (`id`, `qrCode`, `orderReference`, `status`, `custody`, `recipientName`, `phone`, `address`, `products[]`, `attemptCount`, `activeAttemptId`, `returnPending`, `canStart`, `canDeliver`, `canFail`, `canReturn`), `attempts[]` (`id`, `packageId`, `orderReference`, `workerName`, `startedAt`, `endedAt`, `outcome`, `reason`, `note`, `proofs[]`: `id`, `type`, `createdAt`, `url`), `returns[]` (`id`, `packageId`, `orderReference`, `reason`, `status`, `createdAt`, `receivedAt`, `condition`, `awaitingInstruction`, `followUpStatus`), `notifications[]` (`id`, `type`, `message`, `createdAt`, `read`), `reviewQueue[]` (`id`, `type`, `title`, `reference`, `createdAt`, `message`), `retainedSummaries[]`, `decisions[]`, `settings`, `storageHealth`, `integrations[]` | `workspace/DeliveryWorkspaceService.readWorkspace`, `activeTasks`, `attempts`, `proofMetadata`, `notifications`, `stats`; `workspace/DeliveryFullWorkspaceData.returns`, `followUp`, `reviews`, `retained`, `storageHealth`; `workspace/DeliveryDecisions.items` |

The adapter must keep these readings of the answer, which the pages rely on:
- A proof `url` is `/api/delivery/proofs/{id}` (same origin, session cookie), so `<img src>` works as it is; it is
  `null` once the attempt ended. The stand-in returns a data address instead.
- `capabilities.*` is `false` without the `delivery-full` profile: then every write button must be blocked. The
  pages do not read `capabilities` yet (the stand-in is always full): **GAP (small)** — in the live build, when
  `capabilities.pickup` is false, block the claim and collect boxes with "Pickup actions are pending integration."
  (the words of `pickup/index.js`), and when `capabilities.attempts` is false block Start, Record outcome and Report
  return the same way.
- `reviewQueue[].type` decides the words; the pages never show the backend's `title`/`message`
  (`src/delivery/lib/words.ts` `reviewLine`). `STALE_CLAIM` carries the list's `qrCode` as `reference`.
- `notifications[].message` of an outcome holds a reason code (`"Delivery failed: CLIENT_NOT_HOME."`,
  `DeliveryAttemptService.outcome`): turn the code into its words (`FAILURE_WORDS`) in the adapter.
- The stand-in's sample worker notices name the order; live notices do not. Nothing in the pages depends on it.

### 4.2 Pickup

| Function | Endpoint | Request | Answer / refusals | Source |
|---|---|---|---|---|
| `claimList(qrCode, requestId)` | `POST /api/delivery/pickup-lists/claim` | `{ qrCode, requestId }` | `{ message }` ("Pickup list confirmed. …" or "Your pickup list is ready to continue."). 404 `DELIVERY_NOT_FOUND` "Pickup list not found."; 403 `DELIVERY_ACCESS_DENIED` (assigned to another worker); 409 `DELIVERY_CONFLICT` "This pickup list is closed.". The page words come from the status (`PickupPage.tsx` `check`) | `pickup/DeliveryPickupController.claim`, `DeliveryPickupService.claim` |
| `collectPackage(listId, packageQrCode, requestId)` | `POST /api/delivery/pickup-lists/{listId}/collect` | `{ packageQrCode, requestId }` | `{ message }`. 404 "Package QR code not found in this pickup list."; 409 "This package has already been handled on this list.", "This package is not ready for pickup.", "Warehouse must reconcile …"; 403 not the collector. The page matches the 409 messages to its words (`PickupListPage.tsx` `check`) | `DeliveryPickupService.collect` |
| `cannotCollect(listId, { packageId, reason, note }, requestId)` | `POST /api/delivery/pickup-lists/{listId}/cannot-collect` | `{ packageId, reason: VEHICLE_FULL\|PACKAGING_DAMAGED\|GOODS_DAMAGED\|OTHER, note, requestId }` | `{ message }`; 400 "Add a note for Other."; 409 already handled | `DeliveryPickupService.cannotCollect` |
| `closeList(listId, requestId)` | `POST /api/delivery/pickup-lists/{listId}/close` | `{ requestId }` | `{ message, replacementListId }` | `DeliveryPickupService.close`, `closeList` |

### 4.3 Attempts and proof

| Function | Endpoint | Request | Answer / refusals | Source |
|---|---|---|---|---|
| `startDelivery(packageId, requestId)` | `POST /api/delivery/packages/{id}/start` | `{ requestId }` | `{ message, attemptId }`; 409 "Collect this package before starting delivery.", "A delivery attempt is already active.", "Resolve the package hold …" | `attempts/DeliveryAttemptController.start`, `DeliveryAttemptService.start` |
| `uploadProof(packageId, type, file, requestId)` | `POST /api/delivery/packages/{id}/proofs` (multipart) | form fields `type` (`PHOTO`\|`SIGNATURE`), `file` (PNG or JPEG, at most 5 MB, at most 20 million pixels), `requestId` | `{ id, type, url, message }`; 400 "Choose a valid PNG or JPEG image.", "Draw a signature before saving." (a signature needs ink and background), "This attempt already has enough saved images. Use a saved proof." (10 per attempt) | `DeliveryAttemptService.upload`, `saveProof`; `attempts/DeliveryProofStore.extension` |
| (proof picture) | `GET /api/delivery/proofs/{id}` | – | the image (`no-store`, `nosniff`), only for the worker of an attempt on the way; used directly as `<img src>` | `DeliveryAttemptController.proof`, `DeliveryAttemptService.readProof` |
| `recordOutcome(packageId, { outcome, reason, note, proofIds }, requestId)` | `POST /api/delivery/packages/{id}/outcome` | `{ outcome: DELIVERED, proofIds[] , requestId }` or `{ outcome: FAILED, reason: CLIENT_NOT_HOME\|WRONG_ADDRESS\|CLIENT_REFUSED\|UNABLE_TO_CONTACT\|OTHER, note, proofIds: [], requestId }` | `{ message }`; 400 "Select at least one saved proof.", "Add a note for Other." | `DeliveryAttemptService.outcome`, `markSelectedProofs` |

### 4.4 Returns

| Function | Endpoint | Request | Answer / refusals | Source |
|---|---|---|---|---|
| `reportReturn(packageId, reason, requestId)` | `POST /api/delivery/packages/{id}/return` | `{ reason, requestId }` (at most 600 characters) | `{ message, returnId }`; 409 "Finish the active delivery attempt before reporting a return.", "This pickup already has a return report." | `returns/DeliveryReturnController.report`, `DeliveryReturnService.report` |

### 4.5 Shared session

As the Client migration's 4.7: `GET /api/shared/session`, `POST /api/shared/login`, `/logout`, `/session/extend`,
`/change-password` (`shared/login/SharedLoginController.java`). `db.testModeIsEnabled` becomes
`sharedViewSessionTestModeIsEnabled`.

### 4.6 GAP list

Every function the agreed rules give the Delivery Worker (PROJECT_DETAILS Section 3: claim a list, scan actual
collection, record inability to collect, start delivery per order, record outcomes and proof, return packages) has
a live endpoint. What is still open:

| Item | New pages | Live backend | What to do |
|---|---|---|---|
| Marking a notice as read | Not built: Notifications shows the flag "New" with the note "The Delivery system does not mark notices as read yet." and keeps "Unread only" (the current page's function) | No Delivery endpoint writes `notification.is_read` (`DeliveryWorkspaceService.notifications` only reads) | Not agreed in PROJECT_DETAILS; the handoff recommends "各角色的已讀狀態" (`docs/roles/DELIVERY_TEAM_HANDOFF_ZH_HK.md` 2, 通知負責人). If the team adds `POST /api/delivery/notifications/{id}/read`, add "Mark as read" with the shared `NoticeList` (`onMarkRead`), as the Warehouse page does |
| Who may claim a list | Assigned lists only (the backend's Plan B, U-10): a list is shown and claimable only by the worker it is assigned to | `DeliveryPickupService.claim` refuses an owner other than the assigned worker; `assignOpenLists` gives each open list to the active worker with the fewest lists | PROJECT_DETAILS 9.1 says "No normal delivery pre-assignment is required. The first Delivery worker to claim the list is its one collector." The pages follow the backend; the team decides U-10 |
| Releasing a package that could not be collected | The stand-in releases waiting and "Vehicle full" packages on Close list and keeps a package with a hold (packaging damaged, goods damaged, other) as a collection problem for the Warehouse | `closeList` marks every waiting and `CANNOT_COLLECT` item `RELEASED` and keeps `delivery_hold_reason` on the package | No page change: the live Warehouse needs a read of held packages (Warehouse migration 4.4) |
| A reassigned delivery's new worker | The page says "An Admin moved this delivery to another worker." without a name | The workspace sends no name (`responsible` is a boolean in `activeTasks`) | Nothing, unless the team wants the name shown |
| Notices of a reassignment | The sample world sends a notice to the worker who holds a reassigned package | `AdminHeldPackageService` reassignment sends none to the old worker | Optional; the pages show whatever `notifications[]` holds |
| Camera decoder on the live build | `CameraScanWindow.tsx` uses `BarcodeDetector`, else `@zxing/browser` from the app bundle | The current page loads `/delivery/assets/shared/vendor/zxing-browser.min.js` (0 bytes in this copy of the branch) | Nothing to add: the bundle carries the decoder; the vendor file can go with the old pages |

---

## 5. Rules the live backend enforces that the adapters must keep

- **CSRF.** Every POST (JSON and multipart) sends the header named by `sharedViewSessionSecurityTokenHeaderName`
  with `sharedViewSessionSecurityToken`; retry once on `403 SHARED_SECURITY_TOKEN_INVALID`.
- **Request IDs of every write.** All Delivery writes need a UUID `requestId` (`support/DeliveryCommands.run`): the
  backend saves the answer per worker, action, target and request ID, replays it for the same body, and answers
  `409 DELIVERY_CONFLICT` "This request ID was used for another change." for another body. A proof's body for the
  replay check is `{ type, sha256 of the file }` (`DeliveryAttemptService.upload`), so a retried upload must send the
  same file. The pages already make one ID per change and keep it until the answer arrives
  (`src/delivery/lib/usePendingChange.ts`); the current page does the same (`workspace.js` `requestKeys`: the key is
  kept when `error.uncertain`, and a new one is made after a definite answer).
- **Lost answers.** A network error, a time-out (keep 30 s, `AbortController`), a `5xx`, or the shared
  `SHARED_UNEXPECTED_ERROR` with status 200 (`workspace.js` `api`) is "answer not known": the adapter answers
  `{ ok: false, status: 0, code: "ANSWER_LOST" }` and the page shows "Retry the same …". Any other refusal clears
  the pending change.
- **A 409 reloads the workspace** (`workspace.js` `submit`): the pages reload it on every change anyway (`useLoad`);
  in the live build call `reload()` after every answered write, success or refusal.
- **Codes as typed.** The backend compares `list_qr_code` and `package_qr_code` exactly. The pages trim the code, send
  at most 160 characters, write a typed `pl-…` as `PL-` with the rest in small letters (the stored UUID form) and a
  typed `pkg-…`/`ord-…` in capitals (`words.ts` `normaliseCode`). The live package QR holds `ORD-…-PACKAGE`
  (Warehouse migration 5), which passes through unchanged. Never show a refused raw text: the pages use
  `displayCode` ("[unknown code]").
- **Camera scanning.** On a touch screen the camera leads every scan box; collecting keeps the camera open
  (`CameraScanWindow` `continuous`) and sends each code read to `collectPackage` one at a time, waiting for the answer
  before the next. The adapter needs nothing extra: a camera code and a typed code are the same request.
- **Proof files.** PNG or JPEG only, at most `settings.photoLimitBytes` (5 MB; `SPRING_SERVLET_MULTIPART_MAX_FILE_SIZE`
  5MB in `deploy/compose/compose.delivery-integration.yaml`). The pages check type and size before sending
  (`RecordOutcomePage.tsx` `capture`); a signature is drawn on white and saved as PNG (`CaptureBox.tsx`
  `SignatureWindow`), which passes the backend's ink check.
- **Outcome rules.** Delivered needs at least one saved proof of the active attempt; Failed needs a reason, and a
  note for Other (both at most 600 characters). The pages block the buttons with these reasons before sending.
- **Session timer and redirects.** As the Client migration Part 5: `useLoad` and `RequireRole` react to `401`,
  `SHARED_PASSWORD_CHANGE_REQUIRED` and `SHARED_ACCESS_DENIED`; `GET /api/delivery/workspace` answers
  `403 DELIVERY_FORBIDDEN` "This page is for Delivery Workers." for another role: map it to `SHARED_ACCESS_DENIED`.
  The timer restarts on every answered request.
- **Error shape.** `SharedErrorResponse { code, message }` (`shared/error/`), codes `DELIVERY_INVALID_INPUT` (400),
  `DELIVERY_ACCESS_DENIED` (403), `DELIVERY_NOT_FOUND` (404), `DELIVERY_CONFLICT` (409) (`support/DeliveryValues.java`).
  No `field`: map "Add a note for Other." → `note` and "Choose a delivery failure reason." → `reason`.
- **Caching.** Proof pictures answer `no-store`; fetch every GET with `cache: "no-store"`.
- **Time zone.** `stats.deliveredToday` counts from midnight in the backend's zone (`DeliveryWorkspaceService.stats`);
  the pages count today's attempts from `attempts[]` in the browser's own time (MASTER 13.5). Keep the pages' count.

---

## 6. Test tools

The current Delivery pages have no test tools (the Delivery demo API and test tools live on the separate branch
`feature/delivery-v4-demo`, `docs/roles/DELIVERY_INTEGRATION_ZH_HK.md`). The new page `#/delivery/test-tools` (test mode only,
`src/delivery/api/testTools.ts`) stands in for the other roles; on the live backend hide it (route it to Not found
when `sharedViewSessionTestModeIsEnabled` is false) or keep it stand-in only.

| Test tool | Stand-in effect | On the live backend |
|---|---|---|
| Show the codes on my pickup lists | Shows the list QR and package codes of the worker's open lists | The Warehouse pages: "Show list QR" and "Show package QR" (Warehouse migration 4.2) |
| Make a pickup list for me as the Warehouse | Packs a paid order if needed and lists a ready package, assigned to the worker | Warehouse pages: pick, confirm packing, "Create pickup list" (`POST /api/warehouse/orders/{ref}/pickup-list`); the backend assigns the list to the worker with the fewest lists |
| Let 30 minutes pass on a claimed list | The list gets the flag "No scan for 30 min" and a review | Wait 30 minutes without a scan (`DeliveryWorkspaceService.pickupLists` `stale`) |
| Lose the answer of my next change | The next change is saved, its answer dropped | Switch the browser offline right after a scan or an outcome, then online and retry |
| Receive a return as the Warehouse | The return is received intact or with a damaged unit | No endpoint yet (Warehouse migration 4.5, GAP) |
| Record the client's choice | A pending redelivery or cancellation request | Client pages (Client migration 4.6, GAP) or Admin `POST /api/admin/failed-delivery-cases/{orderID}/client-instruction` (`admin/delivery/AdminDeliveryCaseController.java` line 66) |
| Approve a request as an Admin | Redelivery: Ready for redelivery; cancellation: cancelled with a refund request | Admin `POST /api/admin/client-instructions/{id}/approve-redelivery` or `/approve-cancellation` (lines 79 and 92) |
| Let days pass on a return | The receipt is 3 or 7 days old | Admin test tool `failed-delivery-case` (`admin/temporarytest/AdminTemporaryTestToolController.java` line 270) |
| Run the proof retention check | The last check now, finished or failed | `DeliveryAttemptService.retainCompletedAttempts` runs every `lms.delivery.maintenance-delay-ms` (one hour by default) |
| Retain an attempt after one year | The attempt becomes a retained summary | Only after 365 days; or set `end_time` back on a disposable database and wait for the check |

---

## 7. Review and cutover

### 7.1 Build and stage

Add to `WholeSystemUI/package.json` (keep `dev` and `build` as they are):

```json
"build:preview:delivery": "tsc --noEmit -p tsconfig.json && vite build --base /delivery/redesign/ --mode live && node scripts/stage-delivery-preview.mjs"
```

`scripts/stage-delivery-preview.mjs` (model: `AdminMigrationPreview/frontend/scripts/stage-spring-preview.mjs` and
the Warehouse's `stage-warehouse-preview.mjs`) copies `dist/` to `.spring-preview/delivery/redesign/`, writes the
forwarding `index.html` of decision 7 with `delivery-legacy-entry.js`, and removes stale assets.

### 7.2 Preview start and stop

`deploy/compose/compose.delivery-preview.yaml` (model: `AdminMigrationPreview/compose.preview.yaml` and the Warehouse one), with the
Delivery overlay so migration 07, the profile and the proof volume are in place:

```yaml
name: lms-delivery-redesign-preview

services:
  backend:
    ports: !override
      - "127.0.0.1:${LMS_DELIVERY_PREVIEW_PORT:-18095}:8081"
    environment:
      SERVER_SERVLET_SESSION_COOKIE_NAME: LMS_DELIVERY_PREVIEW_SESSION
      SPRING_PROFILES_ACTIVE: delivery-full,admintest
      SPRING_WEB_RESOURCES_STATIC_LOCATIONS: file:/lms-delivery-preview/,file:/lms-admin-preview/,classpath:/static/
      LMS_BOOTSTRAP_ADMIN_RESET_ON_START: "false"
      LMS_CLIENT_STRIPE_ENABLED: "false"
    volumes:
      - ./WholeSystemUI/.spring-preview:/lms-delivery-preview:ro
      - ./frontend/.spring-preview:/lms-admin-preview:ro
```

```powershell
npm ci --prefix WholeSystemUI
npm run build:preview:delivery --prefix WholeSystemUI
npm run build:preview --prefix frontend
docker compose -p lms-delivery-redesign-preview -f compose.yaml -f deploy/compose/compose.delivery-integration.yaml -f deploy/compose/compose.delivery-preview.yaml up -d --build backend
```

Stop it (data and proofs kept):

```powershell
docker compose -p lms-delivery-redesign-preview -f compose.yaml -f deploy/compose/compose.delivery-integration.yaml -f deploy/compose/compose.delivery-preview.yaml stop
```

Migrations 07 and 08 must be applied (`Integration/docs/integration/README.md`). Fixtures: as Admin with Test tools,
`sample-order-set`, `picking-order`, `held-package` (a package held by a Delivery Worker) and `failed-delivery-case`;
create the Delivery Worker accounts `demo-driver` and `demo-driver-2` and the Warehouse Worker `demo-picker` in Admin
Users, and complete each first-login password change. Pick and pack orders as `demo-picker` on the current
Warehouse pages (`/warehouse/...`; the Warehouse React pages are not migrated yet) and create single-package lists
with their "Create pickup list"; each list is assigned by the workload rule of Part 8.2. The lists with two and
three packages that TC-D03 and TC-D04 need are seeded as Part 8.2 says.

### 7.3 Manual test cases

Run on the preview (http://127.0.0.1:18095/) as `demo-driver`, Stripe disabled, Admin test tools on. Use a phone
(390 × 844) for TC-D02 to TC-D06.

#### TC-D01 · Sign-in lands on the Overview
1. In a private window open `/delivery/index.html#deliveries`. Sign in as `demo-driver`.
2. Check the address, the menu counters, the Today block and the Next step card.

**Expected result.** Signing in leads to `/delivery/redesign/index.html#/delivery/overview` (the old address forwards
to My deliveries after sign-in). "Pickup" counts the list assigned to `demo-driver`; "My deliveries" and "Returns"
count from `tasks[]`; the Today block counts today's attempts of the worker; the Next step card offers "Claim
pickup list N". Another role opening `#/delivery/overview` lands on the welcome page with "You are not allowed to
open that page."

#### TC-D02 · Claim the assigned list by its QR
1. On Pickup, type a text that is not a list code, then scan (or type) the QR of a list assigned to `demo-driver-2`.
2. Scan the QR of the list assigned to `demo-driver`, then scan it again. Try "Scan with camera" on the phone.

**Expected result.** The first two are refused ("That code is not a pickup list …", "This pickup list is not assigned
to you …"); the third claims it ("Pickup list N is yours …") and no order status or stock changes
(`pickup_list.claimed_by_delivery_user_id` set, `customer_order.order_status` still `READY_FOR_PICKUP`); the fourth
says it is already yours. The camera window shows the back camera and reads the QR; without a camera it says so and
"Type the code instead" puts the cursor in the field.

#### TC-D03 · Collect, survive a lost answer, close the list
1. On the list page scan a package of another list, then the list's package (switch the browser offline right after
   the scan, then online, then "Retry the same scan").
2. On a list with two packages record "Report problem" → "Vehicle full" for the second; close the list.

**Expected result.** The foreign package is refused ("… is not on pickup list N …"). The lost answer offers "Retry the
same scan" and blocks "Close list" with "Retry the last change first."; the retry collects once (one `PICKED_UP`
custody event, one `PICKUP` stock movement per item, order `SHIPPED`, the client gets a `SHIPPED` notification). Close list lists what changes and answers "Pickup list N is closed. Pickup list M holds the packages
that were left."; list M holds only the "Vehicle full" package and is assigned by the workload rule (Part 8.2):
the active Delivery Worker with the fewest lists not closed, ties to the lower user ID. The closing worker is not
left out, so list M can come back to them. Record both workers' list counts just before closing.

#### TC-D04 · Start, proof, delivered
1. On My deliveries choose "Start delivery" for the collected order and confirm. Open "Record outcome".
2. Add a signature (draw, Save signature) and take a photo; remove the photo; choose "Confirm delivered" and confirm.

**Expected result.** Only this order becomes `OUT_FOR_DELIVERY`. "Confirm delivered" stays blocked with "Add a
signature or a photo first." until a proof is saved; each saved proof shows in its box with its time and in "Saved
proof of this attempt". After confirming, the order is `DELIVERED`, `delivery_proof.delivery_used_for_outcome` is true
only for the signature, the page lands on the Overview with "Order … is delivered." and the next stop, the client sees
"Delivered", and the order's page no longer shows the address, phone or proof. On a phone, collect three packages
with "Scan with camera": the camera stays open and shows "1 of 3 collected", "2 of 3 collected" in turn.

#### TC-D05 · Failed with Other, then the return
1. Start another delivery, choose the Failed tab, reason "Other" without a note, then with a note holding a long number.
2. Confirm, then "Report return" with the filled-in reason.

**Expected result.** "Record failed attempt" stays blocked until the note is typed; the window shows what the client
is told ("The delivery could not be completed."). The attempt is `FAILED` with the note; the client never sees the
note; the history shows it with "[hidden number]". The return report creates a `delivery_return_receipt` with status
`AWAITING_WAREHOUSE`; Returns shows "On the way back" and the frame's "Returns" counter counts it until the Warehouse
receives it.

#### TC-D06 · A reassigned package and privacy
1. As Admin, reassign a package `demo-driver` holds to `demo-driver-2` (`POST /api/admin/held-packages/{id}/reassign`,
   Admin "Held packages").
2. As `demo-driver` open My deliveries and the order's page.

**Expected result.** The package shows the flag "Reassigned", no recipient, address or phone, and no buttons; the
order page says "An Admin moved this delivery to another worker. …".

#### TC-D07 · History, notifications, decisions
1. Open Attempt history: search an order, filter Failed, filter No proof, page 2.
2. Open Notifications (Unread only), then Decisions and integrations.

**Expected result.** Filters and page live in the address; a proof of an ended attempt reads "Saved, not shown".
Notifications lists the outcome notices with the reason in words and the review queue in the pages' words; Decisions
and integrations shows the 16 Plan B decisions, the last retention check in the browser's own time, and the settings.

#### TC-D08 · Phone and desktop
1. At 390 × 844 and 1440 × 900 open every page of the page map.

**Expected result.** No sideways scrolling; lists are cards below 1280 px with their buttons at the end of each card;
the capture boxes are full width on the phone; every button and link is at least 44 px high on the phone.

### 7.4 Scripts of `tests/` against the preview

- `python tests/flows_delivery_live.py --visual-only` runs the accessibility and screenshot checks at 390 and
  1440 px using the `delivery-live` role. It signs in through `/shared/shared-login.html` and finds list and order
  references in the authorized workspace. Run without `--visual-only` on fresh disposable fixtures for the live
  workflow. See the [Delivery preview record](../../docs/previews/DELIVERY_UI_PREVIEW.md) for setup and fixture references.
- `tests/flows_delivery.py` checks the stand-in end to end (it uses the stand-in's test tools); run it with `npm run
  dev` before and after the adapter work to prove the pages did not change. `tests/flows_client.py` and
  `tests/flows_warehouse.py` must still pass.
- `npm run build` and `npm run build:preview:delivery` must pass.

### 7.5 Sign-off before the switch

1. TC-D01 to TC-D08 pass on the preview and are recorded with the list numbers and order references used.
2. Every function of Part 4 works live; the GAP list of 4.6 is accepted or scheduled by the team (U-10 for who may
   claim a list).
3. The accessibility scan and the screenshot check report no problems at 390 and 1440 px on the preview.
4. Then switch: `SharedStartPageRule` `DELIVERY_WORKER` → `/delivery/redesign/index.html#/delivery/overview`; replace
   the old `index.html` with the forwarding entry; keep the old `assets/` one release for rollback.

---

## 8. Answers to Codex's first review (2026-12-01)

Codex's read-only review asked two questions. These answers are final. The lines they correct (the opening note,
Part 2 item 6, Part 7.2 fixtures, TC-D03, and Part 2 item 6 of `WAREHOUSE_MIGRATION_FOR_CODEX.md`) already match.

### 8.1 Where the 18095 preview starts

**Yes: branch from `client-react-preview` at `56c5fdb`.** It holds the Integration backend (with the Delivery code,
database files 07 and 08 and the `delivery-full` profile), the Admin and shared React pages, and the shared HTTP
layer that Part 2 item 2 reuses. The Warehouse migration has not started, so the order is now Client, Delivery,
Warehouse. The open Client sign-off does not block a preview.

1. `client-react-preview` exists only in `GrandProject/ClientMigrationPreview/` (it is not on GitHub). Make a local
   clone of that folder at `GrandProject/DeliveryMigrationPreview/`, create branch `delivery-react-preview` at
   `56c5fdb`, and set its `origin` to the GitHub address `ClientMigrationPreview` uses. Leave
   `ClientMigrationPreview` and its 18093 preview untouched.
2. Change Client files only where the Delivery work shares them (`src/shared/api/http.ts` gains `postForm`,
   `package.json` a script, `tests/roles.py` an entry), and only by adding. `tests/flows_client.py` still passes.
3. If `client-react-preview` gets commits during its sign-off, merge them into `delivery-react-preview` (merge, not
   rebase).
4. Each system keeps its own sign-off and cutover. The Client cuts over first; the Delivery cutover follows, because
   this branch carries the Client work.
5. The Warehouse migration later starts from `delivery-react-preview` (its file's Part 2 item 6 now says so).
6. Commit on the branch; push only when the owner says so.

### 8.2 Lists with two and three packages, and the replacement list

**Yes: seed them in the isolated preview database, in the narrow way below, and check the replacement list against
the backend's workload rule.**

Why seeding is needed: the live backend makes a pickup list for one package only
(`WarehousePickupListService.createLocked` calls `DeliveryPickupService.createList(actor, List.of(packageId), null)`).
Lists with several packages are a Warehouse GAP, and no Admin test tool makes an open, ready list with several packages.

1. Bring every package to "ready for pickup" through the real paths: Admin test tools for paid orders, then
   `demo-picker` picks and confirms packing on the current Warehouse pages. Do not press "Create pickup list" for
   these orders. No order, payment, package or stock row is written by hand.
2. Write by hand only what `DeliveryPickupService.createList` writes, in one transaction: one `pickup_list` row
   (`list_qr_code` `PL-` plus a random UUID, `created_by_worker_id` = `demo-picker`, `status` `OPEN`,
   `assigned_to_delivery_user_id` NULL) and one `pickup_list_item` row per package (`collection_outcome` left at its
   default, `PENDING`). Before inserting, check each package against the conditions of
   `WarehousePickupListService.createLocked` (order `READY_FOR_PICKUP`, picking task `PACKED` with
   `confirm_packing_time`, custody `WAREHOUSE` with no handler, no hold, no return receipt, a delivery detail, on no
   list that is not closed, and the held payment `FulfillmentEligibility.heldPayment` requires). Stop on any failure.
3. Never set `assigned_to_delivery_user_id` or `claimed_by_delivery_user_id` by hand. The backend assigns new lists
   on the next workspace read (`DeliveryWorkspaceService` line 44 calls `refreshAssignments`). Record which worker
   each list went to and run the case as that worker; seed the lists one at a time if that helps them land where
   the cases need them.
4. Seed one list with two packages (TC-D03 step 2) and one with three (TC-D04, the camera's "1 of 3 collected").
   The script prints each list's number, list QR and package QR codes for the test record.
5. Keep the script at `preview-fixtures/delivery-multi-package-lists.sql` in the branch, outside `backend/` and
   `database/` so it never runs on a real database. Run it only through
   `docker compose -p lms-delivery-redesign-preview ... exec db psql`, and name it in the preview record with the
   list numbers used.

The workload rule (`DeliveryPickupService.assignOpenLists`): each open list that nobody has claimed or been given
goes, oldest first, to the active Delivery Worker with the fewest lists that are not closed (claimed or assigned),
ties to the lower user ID. "Close list" closes the list first, then makes the replacement with
`createList(list.createdBy(), eligible, null)`. The replacement holds only packages that are still ready (a "Vehicle
full" package; a package with a hold stays out), and the closing worker is **not** left out, so it can come back to
them. TC-D03 used to say it goes to another worker; that line is corrected. Check the assignee against both
workers' list counts recorded just before closing.

For the Delivery owner, not this migration: `assignOpenLists` can already leave a worker out (`skipWorker`), but
`closeList` passes `null`. If the team wants a "Vehicle full" package to go to a different worker, that is a backend
change; PROJECT_DETAILS only says the package is released "for another list".
