# Warehouse migration for Codex: the new Warehouse Worker pages on the live backend

Written 2026-11-23 by the Warehouse redesign chat. Part 8 (answers to Codex's first review) and the lines it
corrects were added 2026-12-02. It builds on the Client migration
(`migration/CLIENT_MIGRATION_FOR_CODEX.md`), which builds on the Admin migration
(`GrandProject/AdminMigrationPreview/`, branch `admin-react-preview`: `docs/previews/ADMIN_UI_PREVIEW.md`,
`frontend/scripts/stage-spring-preview.mjs`, `deploy/compose/compose.preview.yaml`, `frontend/src/api/http.ts`, the `live*.ts`
adapters, `docs/testing/testcase.md`). Every endpoint below names the file it was read from. Paths starting with `Integration/`
are inside `GrandProject/Integration/` (a copy of `integration/lms-20261122`); `.../warehouse/` means
`Integration/backend/src/main/java/com/lms/backend/warehouse/`, `.../static/warehouse/` means
`Integration/backend/src/main/resources/static/warehouse/`.

---

## 1. Prompt for Codex (paste as it is)

> You are migrating the **Warehouse Worker** pages of the LMS (Logistics Management System) to the live Spring
> Boot backend, the way the Admin pages were migrated on branch `admin-react-preview`
> (`GrandProject/AdminMigrationPreview/`) and the Client pages after them
> (`GrandProject/WholeSystemUI/migration/CLIENT_MIGRATION_FOR_CODEX.md`).
>
> The new Warehouse pages are the `#/warehouse/...` routes of the React app in `GrandProject/WholeSystemUI/`
> (React 19, TypeScript, Tailwind 4, Vite, `HashRouter`). They run today on a stand-in API with a sample world:
> every page reads and acts only through `src/warehouse/api/warehouse.ts` (and the shared `src/shared/auth.ts`),
> and each function in its Part 1 is named after the Spring endpoint it stands for, with the same request and
> answer fields (`src/warehouse/api/types.ts`). Part 2 of that file holds agreed Warehouse functions that have no
> endpoint yet; they stay switched off on the live backend through the `connected` flags. Your job: add live
> adapters for Part 1, stage the built app for Spring to serve on the same origin, and set up a side-by-side
> preview on its own port and database. Do not redesign pages and do not change the backend's rules.
>
> Read first, in this order: `GrandProject/WholeSystemUI/migration/WAREHOUSE_MIGRATION_FOR_CODEX.md` (this file),
> `GrandProject/WholeSystemUI/migration/CLIENT_MIGRATION_FOR_CODEX.md` (the HTTP layer, staging and preview this
> file reuses), `GrandProject/WholeSystemUI/README.md` (Warehouse section), `GrandProject/WholeSystemUI/REDESIGN_BRIEF.md`,
> `GrandProject/AdminMigrationPreview/ADMIN_UI_PREVIEW.md` and its `frontend/src/api/http.ts`, the Warehouse
> Java in `GrandProject/Integration/backend/src/main/java/com/lms/backend/warehouse/` (`WarehouseController.java`,
> `WarehousePickupListController.java`, `WarehousePickingService.java`, `WarehouseOrderService.java`,
> `WarehousePickupListService.java`, `WarehousePickingCommands.java`), and the current pages in
> `GrandProject/Integration/backend/src/main/resources/static/warehouse/` (especially `warehouse.js`,
> `warehouse-task.js` and `warehouse-views.js`, whose checks the adapters must keep).
>
> Your first reply is a read-only review: do not change any file yet. Confirm the page map (Part 3) and the
> function map (Part 4) against the code, list anything that does not match, and ask **at most three** focused
> questions about what this file leaves open (the GAP lines of Part 4 are the likely ones). Then wait for the
> answers.

---

## 2. Decisions already made

1. **Same origin, real APIs.** The React app talks to the real Spring Boot APIs with `fetch`; Spring serves the
   built app on the same origin. Spring keeps sessions, the CSRF token, password changes, the idle timeout and the
   role checks.
2. **Reuse the HTTP layer of the Client migration.** `src/shared/api/http.ts` (copied from
   `AdminMigrationPreview/frontend/src/api/http.ts` in the Client migration: CSRF header from
   `GET /api/shared/session`, one retry on `SHARED_SECURITY_TOKEN_INVALID`, `ApiError` with status, code and
   field). If the Client migration is not merged yet, create it exactly as its Part 2 says. Every live adapter
   returns the stand-in's shape: `ActionResult<T>` (`src/shared/lib/result.ts`) with `ok`, `message`, `data`,
   `code`, `status`, `field`.
3. **One switch between stand-in and live.** Add `src/warehouse/api/live.ts` with one live function per Part 1
   function of `warehouse.ts`, picked at build time (`import.meta.env.VITE_LMS_LIVE === "1"`), as the Client
   migration does. In live mode set every flag of `connected` (top of `warehouse.ts`) to `false` except those
   whose endpoint you add; the pages then show the agreed functions blocked with "This is not connected to the
   live system yet." (MASTER 19.3). The stand-in stays for `npm run dev` and the checks.
4. **Shared pages.** Log in, welcome and change password already use the new design (Admin migration). Only
   their routing changes: `SharedStartPageRule.java` line 34 sends `WAREHOUSE_WORKER` to the new start page
   (Part 3) instead of `/warehouse/warehouse-available-orders.html`, and the welcome page's Warehouse link points
   there.
5. **Where the Warehouse app is served.** Build `WholeSystemUI` with `--base /warehouse/redesign/` and stage it at
   `/warehouse/redesign/` (entry `/warehouse/redesign/index.html#/warehouse/overview`). Everything under
   `/warehouse/**` and `/api/warehouse/**` is `hasRole(WAREHOUSE_WORKER)` in
   `shared/login/SharedSecurityConfiguration.java` (lines 74 to 75), so the static pages keep the role check.
6. **Side-by-side preview first.** Review on its own local port and database: **port 18094**, Compose project
   **`lms-warehouse-redesign-preview`**, its own session cookie (`LMS_WAREHOUSE_PREVIEW_SESSION`), Stripe
   disabled, profile `delivery-full` on (the pickup-list endpoints need it) and `admintest` on (fixtures, Part 7).
   The current entry points (`/warehouse/*.html`) are switched only after sign-off. Start from branch
   `delivery-react-preview` (it holds the Client and Delivery migrations; decided 2026-12-01,
   `DELIVERY_MIGRATION_FOR_CODEX.md` Part 8.1), in a new local clone of `GrandProject/DeliveryMigrationPreview/`.
   `admin-react-preview` alone has no Warehouse backend and is never the starting point.
7. **Old addresses keep working.** As the Admin preview did with `legacy-admin-entry.js`, each old Warehouse page
   file becomes a small entry page that forwards to the new route with the same meaning (Part 3).
8. **Nothing private.** The Warehouse rows hold no client name, address or phone (`WarehouseOrderRow.java`
   comment); keep it so. The pages hide unknown scanned texts and long digit runs (`src/shared/lib/privacy.ts`).

---

## 3. Page map

| New page (route in WholeSystemUI) | File in `src/warehouse/` | Replaces (current file in `.../static/warehouse/`) | Address before | Address after |
|---|---|---|---|---|
| Overview (start page) | `pages/OverviewPage.tsx` | none (new; workers landed on Available orders, `SharedStartPageRule.java` line 34) | `/warehouse/warehouse-available-orders.html` (start page today) | `/warehouse/redesign/index.html#/warehouse/overview` |
| My orders | `pages/MyOrdersPage.tsx` (+ `components/CurrentTask.tsx`) | `warehouse-my-orders.html` | `/warehouse/warehouse-my-orders.html` | `#/warehouse/tasks` (`?page=N`) |
| Available orders | `pages/AvailableOrdersPage.tsx` | `warehouse-available-orders.html` | `/warehouse/warehouse-available-orders.html` | `#/warehouse/available` (`?page=N`) |
| Picking task | `pages/PickingTaskPage.tsx` (+ `components/ReversePickDialog.tsx`, `ReportShortageDialog.tsx`, `src/shared/components/ScanBox.tsx`, `QRLabel.tsx`, `ProgressCount.tsx`) | `warehouse-picking-task.html` + `warehouse-task.js` | `/warehouse/warehouse-picking-task.html?order=ORD-…` | `#/warehouse/tasks/ORD-…` (reference URL-encoded) |
| Notifications | `pages/NotificationsPage.tsx` | `warehouse-notifications.html` | `/warehouse/warehouse-notifications.html` | `#/warehouse/notifications` |
| All orders history | `pages/HistoryPage.tsx` | `warehouse-order-history.html` (list) | `/warehouse/warehouse-order-history.html?order=ORD-…` | `#/warehouse/history?q=ORD-…&status=…&page=N` |
| Order (detail) | `pages/OrderPage.tsx` | the "Order details" window of `warehouse-order-history.html` | (a window on the history page) | `#/warehouse/history/ORD-…` |
| Scan log | `pages/ScanLogPage.tsx` | `warehouse-scan-log.html` | `/warehouse/warehouse-scan-log.html` | `#/warehouse/scan-log` |
| Pickup lists | `pages/PickupListsPage.tsx` | none (new; GAP 4.4) | none | `#/warehouse/pickup-lists?show=…` |
| Pickup list (detail) | `pages/PickupListPage.tsx` | none (new; GAP 4.4) | none | `#/warehouse/pickup-lists/{id}` |
| Returns | `pages/ReturnsPage.tsx` | none (new; GAP 4.5) | none | `#/warehouse/returns` |
| Receive return | `pages/ReceiveReturnPage.tsx` | none (new; GAP 4.5) | none | `#/warehouse/returns/{returnId}` |
| Stock | `pages/StockPage.tsx` | none (new; GAP 4.6) | none | `#/warehouse/stock?q=&show=low\|shortfall&page=N` |
| Test tools | `pages/TestToolsPage.tsx` | none (the current pages have no test tools; Part 6) | none | `#/warehouse/test-tools` (test mode only) |
| Not found | `pages/WarehouseNotFoundPage.tsx` | none | none | any other `#/warehouse/…` |
| The frame | `WarehouseFrame.tsx` on `src/shared/components/Frame.tsx` | the shell built by `warehouse.js` | every page | every page |

Forwarding entries (old file → new address, kept for bookmarks): `warehouse-available-orders.html` →
`#/warehouse/available`; `warehouse-my-orders.html` → `#/warehouse/tasks`; `warehouse-picking-task.html?order=X`
→ `#/warehouse/tasks/X`; `warehouse-notifications.html` → `#/warehouse/notifications`;
`warehouse-order-history.html?order=X` → `#/warehouse/history?q=X`; `warehouse-scan-log.html` →
`#/warehouse/scan-log`.

---

## 4. Function map

Every function of `src/warehouse/api/warehouse.ts`. Times arrive as ISO instants (`Instant`) and become numbers
in the adapter (`Date.parse`). Lists answer `{ <name>RowList, isLimited }` and are filtered and paged in the page
(`WarehouseOrderService.java` Section 1: 200 rows, 500 for the history).

### 4.1 Frame, Overview and lists

| Function | Endpoint | Request | Answer fields used | Source |
|---|---|---|---|---|
| `readSummary` (frame counters, Overview) | `GET /api/warehouse/summary` | – | `availableOrderCount`, `myTaskCount`, `unreadAdminNotificationCount`, `newOrderReferenceList` | `WarehouseController.java` Section 2, `WarehouseViewSummaryResponse.java`, `warehouse.js` `updateSummary` |
| `readAvailableOrders` | `GET /api/warehouse/orders/available` | – | `orderRowList[]` (`orderReference`, `orderStatus`, `createdTime`, `unitsOrdered`, `unitsPicked`), `isLimited` | `WarehouseOrderService.warehouseSearchAvailableOrders`, `WarehouseOrderRow.java` |
| `readMyOrders` | `GET /api/warehouse/orders/mine` | – | as above plus `isMine`, `remainingItemText`. **GAP (small):** the stand-in adds `hasOpenShortage` and `assignedTime`; live: read `GET …/picking-task` of each row (a worker has few) for `hasOpenShortage`, and show "Yours since" as `-` | `WarehouseOrderService.warehouseSearchMyOrders` |
| `readOrderHistory` | `GET /api/warehouse/orders` | – | as above (`isMine` = open assignment of this worker) | `WarehouseOrderService.warehouseSearchOrderHistory` |
| `readOrder` (Order page) | `GET /api/warehouse/orders/{orderReference}` | – | `orderReference`, `orderStatus`, `createdTime`, `lineList[]` (`orderItemID`, `sku`, `productName`, `orderedQuantity`, `pickedQuantity`), `timelineRowList[]` (`time`, `kind`, `text`) | `WarehouseOrderService.warehouseViewOrder`, `WarehouseViewOrderResponse.java` |
| `readActivity` (Scan log, Today block, Last scans) | `GET /api/warehouse/activity` | – | `activityRowList[]` and `scanErrorRowList[]` (`time`, `orderReference`, `kind`, `text`); the stand-in's extra `scanned` is not live: the page reads the code from `text` (`codeFromText`) | `WarehouseOrderService.warehouseSearchMyActivity` |

`readWarehouseWork` (counts of Pickup lists, Returns, low stock for the frame and the Overview) is **GAP**: live,
return zeros and set `connected.pickupListsPage`, `returns`, `stock` to `false`, so the counters and queue lines
read 0 and their pages say they are not connected.

### 4.2 Picking task

| Function | Endpoint | Request | Answer | Source |
|---|---|---|---|---|
| `readPickingTask` | `GET /api/warehouse/orders/{ref}/picking-task` | – | `orderReference`, `orderStatus`, `taskStatus` (PENDING, IN_PROGRESS, PACKED), `assignedUsername`, `isMine`, `canScan`, `canConfirmPacking`, `hasOpenShortage`, `startTime`, `confirmPackingTime`, `lineList[]`. Refusals: 404 `WAREHOUSE_ORDER_NOT_FOUND`, 403 `WAREHOUSE_TASK_NOT_YOURS`, 409 `WAREHOUSE_TASK_CLOSED` (the page shows them as a refused state). The stand-in's `shortageCases` and `reassigned` are not live (**GAP**): live, leave them undefined; the page then shows only "A shortage case of this order waits for an Admin decision." | `WarehousePickingService.warehouseViewPickingTask`, `WarehouseViewPickingTaskResponse.java` |
| `recordScan` | `POST /api/warehouse/orders/{ref}/picking-task/scans` | `{ scannedIdentifier, requestId }` (a new UUID per scan, the same on a retry) | `{ result: ACCEPTED\|REJECTED, message, task }` | `WarehousePickingService.warehouseRecordScan`, `WarehouseRecordScanRequest.java`, `WarehousePickingCommands.java` |
| `lowerPickedQuantity` ("Reverse pick") | `POST /api/warehouse/orders/{ref}/picking-task/items/{orderItemID}/picked-quantity` | `{ pickedQuantity, reason, requestId }` | `{ result: REVERSED, message, task }`; 400 `WAREHOUSE_PICKED_QUANTITY_INVALID` (field `quantity`), `WAREHOUSE_REVERSAL_REASON_INVALID` (field `reason`) | `WarehousePickingService.warehouseLowerPickedQuantity`, `WarehouseLowerPickedQuantityRequest.java` |
| `confirmPacking` | `POST /api/warehouse/orders/{ref}/picking-task/confirm-packing` | no body (no request ID; a second call answers "Packing was already confirmed.") | `{ result: PACKED, message, task }`; 409 `WAREHOUSE_PICKING_INCOMPLETE`, `WAREHOUSE_SHORTAGE_OPEN`, `WAREHOUSE_PACKAGE_EXISTS`, `WAREHOUSE_PAYMENT_OR_HOLDS_UNRESOLVED` | `WarehousePickingService.warehouseConfirmPacking` |
| `readPackage` | `GET /api/warehouse/orders/{ref}/package` | – | `{ packageQrCode }` (live: `ORD-…-PACKAGE`; the sample world shows `PKG-…`); 404 `WAREHOUSE_PACKAGE_NOT_FOUND` | `WarehouseController.warehouseViewPackage`, `WarehouseOrderService.warehouseReadPackedPackageQR` |
| `readOrderPickupList` | `GET /api/warehouse/orders/{ref}/pickup-list` (profile `delivery-full`) | – | `{}` or `{ pickupListId, listQrCode }` (`PL-` and a UUID); 404 when the profile is off: show "Pickup list creation is unavailable on this server." as `warehouse-task.js` does | `WarehousePickupListController.java`, `WarehousePickupListService.activeList` |
| `createOrderPickupList` | `POST /api/warehouse/orders/{ref}/pickup-list` | `{ requestId }` | `{ pickupListId, listQrCode }`; 409 `WAREHOUSE_HANDOFF_NOT_READY` | `WarehousePickupListService.create` |
| QR windows (order, package, list) | `GET …/orders/{ref}/qr-code`, `…/package/qr-code`, `…/pickup-list/{listId}/qr-code` (PNG, `no-store`) | – | The new pages draw the same QR from the same text with the `qrcode` package (`src/shared/components/QRLabel.tsx`), so no adapter is needed. The PNG endpoints stay for the old "Open … QR" links; the QR content is the same text | `WarehouseController.java` Section 3, `WarehousePickupListController.qr` |
| `reportShortage` | none — **GAP** | `{ orderItemID, quantity, kind, note }` | Live: `connected.reportShortage = false` (button blocked with the reason). The agreed rule: PROJECT_DETAILS 6.3 and 8 ("Warehouse reports a verified shortage and pauses affected work"); the Admin side exists (`admin/shortage/`), the Warehouse write does not (only Admin test tool `shortage-report`) | `src/warehouse/api/warehouse.ts` Part 2 |
| `resolveShortage` ("Resolve after restock") | none — **GAP** | `shortageCaseID` | Live: no button at all, since the task answer has only `hasOpenShortage` and cannot tell a case that waits for restock (Part 8.1). Agreed: a case that waits for restock is resolved by the Warehouse (`AdminShortageInputPlaceholder.java` line 130, Admin test tool `shortage-resolved`) | as above |

### 4.3 Notifications

| Function | Endpoint | Answer / effect | Source |
|---|---|---|---|
| `readNotifications` | `GET /api/warehouse/notifications` | `adminRowList[]` (`notificationID`, `type`, `message`, `createdTime`, `isRead`, `orderReference`, `orderStatus`), `newOrderRowList[]` (`orderReference`, `readyTime`, `unitsOrdered`, `orderStatus`, `isMine`; the last 7 days) | `WarehouseOrderService.warehouseSearchNotifications` |
| `markNotificationRead` | `POST /api/warehouse/notifications/{notificationID}/read` | `{}`; 404 `WAREHOUSE_NOTIFICATION_NOT_FOUND` | `WarehouseController.warehouseMarkNotificationRead` |
| `markAllNotificationsRead` | `POST /api/warehouse/notifications/read-all` | `{ markedCount }` | `WarehouseController.warehouseMarkAllNotificationsRead` |

Notice titles come from `type`: `WORKER_PICKING_TASK_ASSIGNED` "Task assigned to you", `WORKER_PICKING_TASK_REMOVED`
"Task moved to another worker" (`shared/notification/SharedNotificationType.java`). The stand-in also sends
`WORKER_SHORTAGE_DECIDED` "Shortage case decided" when an Admin decides a case the worker reported: **GAP** (the
backend sends no notification to the reporter; agreed input PO-08 "Unread notification rows about an Admin
decision", `WarehouseOrderService.java` Section 8).

### 4.4 GAP: pickup lists of several packages, collection problems, the list pages (PROJECT_DETAILS 9)

| Function | What the live backend has | What is missing |
|---|---|---|
| `readPickupWork` (ready packages, collection problems, lists) | Only the per-order read of 4.2; the Delivery side reads lists (`delivery/workspace/`) | A Warehouse list of packed packages that are on no open list, of `CANNOT_COLLECT` items, and of lists with their items |
| `readPickupList(id)` | The list QR per order | A Warehouse read of one list with its items and outcomes |
| `createPickupList(packageIDs, requestId)` | `DeliveryPickupService.createList(actor, packageIds, …)` already takes several packages (`delivery/pickup/DeliveryPickupService.java` line 210); `WarehousePickupListService.create` passes one | A Warehouse endpoint `POST /api/warehouse/pickup-lists { packageIds[], requestId }`; until then `connected.multiPackageLists = false` blocks a choice of more than one package |
| `releaseForNewList(listID, packageID)` | `POST /api/delivery/pickup-lists/{listId}/close` releases uncollected items and makes a replacement list (Delivery Worker) | A Warehouse decision per `CANNOT_COLLECT` item (PROJECT_DETAILS 9.2: vehicle full → release; packaging damaged → repack, then release) |
| `reportCollectionShortage` | none | Goods damaged at collection follow the shortage process (9.2) |
| Lists of a redelivery (`READY_FOR_REDELIVERY`) | `WarehousePickupListService.createLocked` refuses a package with a return receipt (first pickup only) | A list for a new pickup cycle after an approved redelivery (5.1, 9.1) |

### 4.5 GAP: returns (PROJECT_DETAILS 6.1, 8 point 9, 9.3, 10.1)

| Function | What the live backend has | What is missing |
|---|---|---|
| `readReturns`, `readReturn(id)` | `delivery_return_receipt` rows with status `AWAITING_WAREHOUSE`, written by `POST /api/delivery/packages/{id}/return` (`delivery/returns/DeliveryReturnService.java`) | A Warehouse read of them |
| `confirmReturnReceipt(id, { packageCode, lines[{productID, received, damaged}], packaging, note })` | nothing (`docs/integration/README.md` "Remaining limits": "Physical return receipt, condition-based stock adjustments, and redelivery need separate approval and integration") | The receipt: custody back to the warehouse, the event "Return received", intact units back to physical and reserved stock together, a discrepancy to the shortage process. Exact accounting is U-06 (undecided); the stand-in's choice is recorded in MASTER 19.3 and README |

### 4.6 GAP: stock (PROJECT_DETAILS 6, 8 point 8)

| Function | What the live backend has | What is missing |
|---|---|---|
| `readStock` | `inventory` rows; the Admin product endpoints read them (`admin/product/AdminProductService.java` line 401: "Warehouse writes restocks to the stock row when integrated") | A Warehouse read of products with physical, reserved, available stock and the low-stock level |
| `recordRestock(productID, units, note, requestId)` | none (Admin test tool `product-stock` only) | A logged restock that raises physical stock |
| `recordCount(productID, counted, reason, requestId)` | none | A logged count that replaces physical stock (a genuine 0 must be recordable, 6.3) |

### 4.7 Shared session

As the Client migration's 4.7: `GET /api/shared/session`, `POST /api/shared/login`, `/logout`, `/session/extend`,
`/change-password` (`shared/login/SharedLoginController.java`). `db.testModeIsEnabled` becomes
`sharedViewSessionTestModeIsEnabled`.

---

## 5. Rules the live backend enforces that the adapters must keep

- **CSRF.** Every POST sends the header named by `sharedViewSessionSecurityTokenHeaderName` with
  `sharedViewSessionSecurityToken` (`http.ts`); retry once on `403 SHARED_SECURITY_TOKEN_INVALID`.
- **Request IDs of picking changes.** Scans, reversals and per-order pickup lists need a `requestId` (UUID);
  the backend saves the answer per order, worker and request ID and replays it for the same payload. A different
  payload is refused with `409 WAREHOUSE_REQUEST_ID_REUSED` for scans and reversals (`WarehousePickingCommands.java`)
  and with `409 DELIVERY_CONFLICT` for pickup-list creation, which runs through Delivery's replay service
  (`WarehousePickupListService.create` → `delivery/support/DeliveryCommands.java`). Save the pending change before
  sending it, not after a failed answer (Part 8.2). The pages already make one ID per change and keep it on "Retry …"
  (`src/warehouse/lib/usePendingChange.ts`). The current page also keeps the pending change in `sessionStorage`
  under `lms-warehouse-pending:` + `[username, reference]` (`warehouse-task.js` `storedAction`), so a reload keeps
  the retry: do the same in the live build (the stand-in keeps it in memory because a reload rebuilds its world).
- **Lost answers.** A network error, a time-out (keep 30 s, `AbortController`) or a `5xx` is "answer not known":
  the adapter answers `{ ok: false, status: 0 }`, and the page shows "Retry the same scan". A definite refusal
  (`4xx` other than 401, 403 and the CSRF code) clears the pending change, as `warehouse-task.js` `run` does.
- **The first scan claims the order.** There is no "start picking" request; the first accepted scan of an
  available order makes it the worker's (`WarehousePickingService.applyScan`). Never add one.
- **Scanned text.** The page trims the code, sends a typed `sku-…` or `test-…` in capitals, and sends at most 160
  characters (`WAREHOUSE_SCAN_IDENTIFIER_MAX_LENGTH`).
  The backend compares the SKU exactly (placeholder PO-09). Refusal messages quote the scanned text: the page
  never shows raw text that is not a code (`displayCode`), so build the answer from `result` and the task lines
  as the stand-in pages do (`scanAnswerText`), not from `message`. Scan-log reasons pass `hidePrivateValue`.
- **Packing.** `canConfirmPacking` from the answer decides the main button; the page never packs on the last scan.
- **Session timer and redirects.** As the Client migration Part 5: `useLoad` and `RequireRole` react to `401`,
  `SHARED_PASSWORD_CHANGE_REQUIRED` and `SHARED_ACCESS_DENIED`; the timer restarts on every answered request;
  `warehouse.js` checks the session again on `visibilitychange` (keep it) and reloads when another user signed in
  in the same browser (`username !== session.username`).
- **Error shape.** `SharedErrorResponse { code, message }` (`shared/error/`); no `field`: map
  `WAREHOUSE_PICKED_QUANTITY_INVALID` → `quantity` and `WAREHOUSE_REVERSAL_REASON_INVALID` → `reason`.
- **Caching.** QR PNGs answer `no-store`; fetch every GET with `cache: "no-store"`.
- **Uploads:** none. **QR:** the order QR holds the order reference, the package QR `ORD-…-PACKAGE`, the list QR
  `PL-<uuid>`; the new pages draw exactly these texts.

---

## 6. Test tools

The current Warehouse pages have no test tools. The new page `#/warehouse/test-tools` (test mode only,
`src/warehouse/api/testTools.ts`) stands in for the other roles; on the live backend hide it (route it to Not found
when `sharedViewSessionTestModeIsEnabled` is false) or keep it stand-in only.

| Test tool | Stand-in effect | On the live backend |
|---|---|---|
| Pay an order as its client | Accepts an unpaid order's payment (order Ready for picking) | Admin test tool `POST /api/admin/temporary-test/sample-order-set` or `picking-order` (profile `admintest`, Admin session; `admin/temporarytest/AdminTemporaryTestToolController.java` lines 214 and 255) |
| Lose the answer of the next picking change | The next change is saved, its answer dropped | No endpoint: switch the browser offline right after a scan, then online and "Retry the same scan" (the saved answer comes back) |
| Decide a shortage case as an Admin | Wait for restock or cancel and refund | Admin pages, Warehouse cases (`admin/shortage/AdminShortageController.java`); test tool `shortage-report` makes a case |
| Reassign a picking task to me as an Admin | The task changes worker, both get a notification | Admin order page "Reassign picking" (`admin/picking/AdminPickingService.java`); test tool `worker-with-active-work` makes a task |
| Claim a pickup list as a Delivery Worker | The list becomes Claimed | Delivery pages, `POST /api/delivery/pickup-lists/claim` (`delivery/pickup/DeliveryPickupController.java`) |
| Collect a package as a Delivery Worker (or Cannot collect) | Collected: order Shipped, stock falls; Cannot collect: a collection problem | `POST /api/delivery/pickup-lists/{listId}/collect` and `/cannot-collect` |
| Report a return as a Delivery Worker | A failed attempt (if out for delivery) and a return report | `POST /api/delivery/packages/{id}/start`, `/outcome`, `/return` (`delivery/attempts/`, `delivery/returns/`) |

---

## 7. Review and cutover

### 7.1 Build and stage

Add to `WholeSystemUI/package.json` (keep `dev` and `build` as they are):

```json
"build:preview:warehouse": "tsc --noEmit -p tsconfig.json && vite build --base /warehouse/redesign/ --mode live && node scripts/stage-warehouse-preview.mjs"
```

`scripts/stage-warehouse-preview.mjs` (model: `AdminMigrationPreview/frontend/scripts/stage-spring-preview.mjs`, and
the Client's `stage-client-preview.mjs`) copies `dist/` to `.spring-preview/warehouse/redesign/`, writes the six
forwarding entries of Part 3 with `warehouse-legacy-entry.js`, and removes stale assets.

### 7.2 Preview start and stop

`deploy/compose/compose.warehouse-preview.yaml` extends the Delivery integration overlay so the pickup-list endpoints exist.
The Warehouse stack has its own `lms_warehouse_preview` database, Compose volumes, and session cookie. It enables
the inherited Client and Delivery previews on the same database so a Delivery Worker can verify the handoff.
See the [Compose overlay](../../deploy/compose/compose.warehouse-preview.yaml) and [Warehouse preview record](../../docs/previews/WAREHOUSE_UI_PREVIEW.md)
for the configuration, bootstrap setup and test commands.

```powershell
npm ci --prefix WholeSystemUI
npm ci --prefix frontend
npm run build:preview:client --prefix WholeSystemUI
npm run build:preview:delivery --prefix WholeSystemUI
npm run build:preview:warehouse --prefix WholeSystemUI
npm run build:preview --prefix frontend
docker compose -p lms-warehouse-redesign-preview -f compose.yaml -f deploy/compose/compose.delivery-integration.yaml -f deploy/compose/compose.warehouse-preview.yaml up -d --build backend
```

Stop it (data kept):

```powershell
docker compose -p lms-warehouse-redesign-preview -f compose.yaml -f deploy/compose/compose.delivery-integration.yaml -f deploy/compose/compose.warehouse-preview.yaml stop
```

Migration 08 (`08_warehouse_picking_commands.sql`) must be applied (`Integration/docs/integration/README.md`).
Fixtures: as Admin with Test tools, `sample-order-set` (orders of every status), `picking-order` (a task with one
accepted scan for a named worker), `shortage-report`, `worker-with-active-work`; create the Warehouse Worker
account (`demo_picker`) and the two Delivery Workers (`demo_driver`, `demo_driver_2`) in Admin Users.

### 7.3 Manual test cases

Run on the preview (http://127.0.0.1:18094/) as `demo_picker`, Stripe disabled, Admin test tools on.

#### TC-W01 · Sign-in lands on the Overview
1. In a private window open `/warehouse/warehouse-available-orders.html`. Sign in as `demo_picker`.
2. Check the address, the menu counters and the Today block.

**Expected result.** Signing in leads to `/warehouse/redesign/index.html#/warehouse/overview` (the old address
forwards to Available orders after sign-in). "My orders" and "Available orders" show the counts of
`/api/warehouse/summary`; "Pickup lists" and "Returns" show no counter (not connected); the Today block counts the
worker's packed orders of today from `/api/warehouse/activity`.

#### TC-W02 · Take an available order with the first scan
1. Open Available orders, choose "Start picking" on the oldest order.
2. Scan a text that is not a code (for example a phone number), then a SKU of another product, then a SKU of the order.

**Expected result.** The first two scans are refused ("[unknown code] is not a product code …", "SKU-… is not in
this order …") and the order stays Ready for picking; the third is accepted ("Picked 1 unit of …"), the order
becomes Picking and "My orders" counts it. The raw scanned text appears nowhere on the page or in the Scan log.

#### TC-W03 · Survive a lost answer
1. On a task in progress, scan a SKU while the browser lets the request reach Spring and drops only the answer
   (a Playwright route that fetches the request and then aborts it, Part 8.2), so the scan is saved but its answer
   is lost.
2. Reload the page, then choose "Retry the same scan".

**Expected result.** "The answer did not arrive …" with "Retry the same scan"; every other picking control is
blocked with "Retry the last change first." After the reload the retry is still offered. The retry returns the
saved answer; the unit is counted once (`picking_scan_history` holds one accepted row for that request ID), and the
progress and the menu counters show the new count.

#### TC-W04 · Reverse a pick
1. On a task with a picked unit, choose "Reverse pick" on its line, type a reason of 3 characters, then a real one.

**Expected result.** The button stays blocked until the reason has 5 characters; after it, the line's count
goes down and `picking_scan_history` holds a `REVERSED` row with the reason and `original_scan_id`.

#### TC-W05 · Confirm packing and make the pickup list
1. Pick every unit; check that the last scan does not pack. Choose "Confirm packing", read the window, confirm.
2. Show the package QR, then "Create pickup list", then show the list QR.

**Expected result.** Packing needs the window; after it the order is Ready for pickup, the counts are locked, the
package label shows the package code the server sent, the list QR holds `PL-<uuid>` and stays available on the
task, and the Delivery Worker the list is assigned to (by the workload rule, `DELIVERY_MIGRATION_FOR_CODEX.md`
Part 8.2) claims it with that QR on this preview's Delivery pages.

#### TC-W06 · Another worker's task and a shortage
1. As Admin use test tool `worker-with-active-work`; as `demo_picker` open that order's task address.
2. Use `shortage-report` on one of `demo_picker`'s orders and open its task.

**Expected result.** The other worker's task is refused ("… is being picked by another worker.") with a link to the
order. The task with a shortage case shows "A shortage case of this order waits for an Admin decision.",
Confirm packing stays blocked (`canConfirmPacking` false), and "Report shortage" is blocked as not connected.
There is no "Resolve after restock" button on the live page (Part 8.1).

#### TC-W07 · Notifications and history
1. As Admin reassign a task to `demo_picker` (Admin order page). Open Notifications; mark one and then all as read.
2. Open All orders history, search an order reference, filter by status, open the order and its QR.

**Expected result.** "Task assigned to you" with the flag New; the counter falls to 0. The history keeps the
search and status in the address; the order page shows the journey, the items and the milestones, and no client
details.

#### TC-W08 · Tablet and phone
1. At about 1024 × 768 and 768 × 1024, then 390 × 844, open the picking task and scan with a keyboard-wedge scanner
   (or type and press Enter quickly several times).

**Expected result.** The scan box keeps focus and empties after each code; codes sent during a check wait and are
checked in turn; the progress count, the items and Confirm packing are reachable without sideways scrolling.

### 7.4 Scripts of `tests/` against the preview

- `python tests/a11y_scan.py warehouse-live 1440 900` and `python tests/screenshots.py warehouse-live 390 844 <folder>`
  use the preview's account and order references from the environment. Run both checks at 390 and 1440 px.
  Login goes through `/shared/shared-login.html`. The [preview record](../../docs/previews/WAREHOUSE_UI_PREVIEW.md) lists the variables.
- `tests/flows_warehouse.py` checks the stand-in end to end (it uses the stand-in's test tools); run it with
  `npm run dev` before and after the adapter work to prove the pages did not change. The Client checks
  (`tests/flows_client.py`) must still pass.
- `Integration/backend/src/test/js/warehouse-ui.test.mjs` tests the old pages; write its counterpart for the new
  entry (the same fixture server can answer the new pages, which call the same endpoints).
- `npm run build` and `npm run build:preview:warehouse` must pass.

### 7.5 Sign-off before the switch

1. TC-W01 to TC-W08 pass on the preview and are recorded with the order references used.
2. Every function of Part 4 works live, or shows its GAP behaviour exactly as written there.
3. The accessibility scan and the screenshot check report no problems at 390 and 1440 px on the preview.
4. The team accepts the GAP list (4.2 shortage report and resolve, 4.3 shortage notice, 4.4 pickup lists, 4.5
   returns, 4.6 stock) or schedules the endpoints.
5. Then switch: `SharedStartPageRule` `WAREHOUSE_WORKER` → `/warehouse/redesign/index.html#/warehouse/overview`;
   replace the old Warehouse page files with the forwarding entries; keep the old `.js` files one release for rollback.

---

## 8. Answers to Codex's first review (2026-12-02)

Codex's read-only review listed corrections and asked one question. The answer and the accepted corrections are
final. The lines they change (the opening note, the Part 3 GAP numbers, "Resolve after restock" in Part 4.2, the
request IDs in Part 5, the account names in Part 7, TC-W03, TC-W05, TC-W06 and Part 7.4) already match.

### 8.1 TC-W06: the shortage notice on the live task

**The generic notice and a blocked "Report shortage" only; no "Resolve after restock" button.** This is Codex's
recommendation. `WarehouseViewPickingTaskResponse` gives only `hasOpenShortage`, so the page cannot tell a case
that waits for an Admin decision from one that waits for restock. A blocked Resolve button would point at a step
that may not apply to the case and would sit on every task with a shortage as a dead control. Confirm packing
follows `canConfirmPacking`. When the team adds a Warehouse read of shortage cases with their status (GAP 4.2),
the button returns for cases that wait for restock, as in the stand-in.

### 8.2 The corrections Codex listed: accepted

All accepted as Codex described them, within these limits:

1. **Routing.** Give the Warehouse the same base-specific live routing and session guard as the Delivery. Add a
   preview-only flag beside the Client and Delivery ones:
   `lms.shared.warehouse-preview-enabled=${LMS_WAREHOUSE_PREVIEW_ENABLED:false}` in `application.properties`, read in
   `SharedLoginService` and passed to `SharedStartPageRule` as the Delivery preview did (commit `4388eae`). With it
   on, sign-in and the shared Welcome link go to `#/warehouse/overview` and the six old addresses forward on 18094.
   It is off by default, so no other stack changes. A signed-out bookmark goes through sign-in to the Overview;
   reopened while signed in, it reaches its page (as in Client Part 8.2).
2. **Picking and pickup lists.** Use the server's `canConfirmPacking` and package code, never a sample `PKG-…`
   code. Keep the order's list QR on the task. If reading the order's list fails, show the failure and offer no
   "Create pickup list"; when `delivery-full` is off, say that list creation is unavailable. Remove the link to list
   details from the live build (no Warehouse endpoint; GAP 4.4). This changes what the page reads, not its design.
3. **Retries and counters.** Save the pending change in `sessionStorage` (the key of Part 5) before sending it,
   keep it after a reload, and keep "Retry the same scan" on a packed task while a change is pending. After every
   accepted write, read the task, the menu counters and the Today block again.
4. **Privacy in the Scan log.** Show only codes the page recognises (a SKU of the order, the package code, a list
   code). Mask any other text from the server, including values Spring quotes in a refusal, with the shared helpers
   of `src/shared/lib/privacy.ts` (`hidePrivateValue`, `displayCode`), so a scanned phone number or address never
   shows. TC-W02 already expects this.
5. **Conflict codes.** `DELIVERY_CONFLICT` for a reused pickup-list request ID, `WAREHOUSE_REQUEST_ID_REUSED` for
   scans and reversals (Part 5 corrected).
6. **Accounts.** `demo_picker`, `demo_driver` and `demo_driver_2`: the Admin username rule is `[A-Za-z0-9_]{4,30}`
   (`AdminUserRule.java` line 28). Corrected here and in `DELIVERY_MIGRATION_FOR_CODEX.md`.
7. **TC-W03.** Let Spring save the scan and drop only its answer, then reload and retry. Offline mode stops the
   request before it reaches Spring, so it cannot prove that a retry records the scan once.
8. **TC-W05.** Use the Delivery Worker the list is assigned to, on the same preview database.
9. **Visual scripts.** Add an authenticated `warehouse-live` mode to `a11y_scan.py` and `screenshots.py`, as
   `delivery-live` was added.
10. **Part 3.** The pickup-list, returns and stock rows point to GAP 4.4, 4.5 and 4.6 (corrected).

Where to work, as Part 2 item 6 says: a local clone of `GrandProject/DeliveryMigrationPreview/` at
`GrandProject/WarehouseMigrationPreview/`, branch `warehouse-react-preview` from `delivery-react-preview` at
`4388eae`. Leave the Client and Delivery clones and their previews untouched; merge (not rebase) any later fixes
from those branches. Change shared files (`App.tsx`, `http.ts`, the test scripts) only as far as the Warehouse
needs; `tests/flows_client.py` and `tests/flows_delivery.py` must still pass. Push only when the owner says so.
