# Delivery redesign chat: hand-over for the check and for later chats (2026-12-01)

Status: Delivery Worker finished, waiting for check (`GrandProject/WholeSystemUI/REDESIGN_BRIEF.md` Section 7).
Read `handover/CLIENT_CHAT_HANDOVER.md` and `handover/WAREHOUSE_CHAT_HANDOVER.md` first; this note adds what the
Delivery chat built. It is the last of the three redesign chats, so this note is for the controlling chat's check,
for Codex's migration (`migration/DELIVERY_MIGRATION_FOR_CODEX.md`) and for anyone who extends the app later.

## What exists now

- Delivery frame: `src/delivery/DeliveryFrame.tsx` on the shared `RoleFrame` (wordmark "LMS Delivery", menu "Delivery
  pages", groups Work to do (Pickup, My deliveries, Returns, with counters) / Look up (Attempt history, Notifications,
  Decisions and integrations) / Testing, and the Today block "N delivered today, M still to go"). Routes in
  `src/App.tsx` under `/delivery` (`RequireRole role="DELIVERY_WORKER"`, every page `React.lazy`). The placeholder
  `NotBuiltYet` route is gone. `src/shared/roles.ts`: `DELIVERY_WORKER.start = "/delivery/overview"`. The log in page
  lists `dl_driver_01`, `dl_driver_03`, `dl_driver_04` and the banned `dl_driver_02`.
- Pages (`src/delivery/pages/`): Overview, Pickup (`#/delivery/pickup`), Pickup list (`/…/{n}`), My deliveries
  (`#/delivery/deliveries`), Delivery (`/…/ORD-…`), Record outcome (`/…/ORD-…/outcome`), Returns, Attempt history,
  Notifications, Decisions and integrations, Test tools, Not found.
- API (`src/delivery/api/delivery.ts`): one function per live endpoint (`readWorkspace`, `claimList`,
  `collectPackage`, `cannotCollect`, `closeList`, `startDelivery`, `uploadProof`, `recordOutcome`, `reportReturn`),
  with the backend's rules, refusal texts and request-ID replay (`DeliveryCommands`). `api/types.ts` is the
  workspace answer field for field (times as numbers). No GAP part: every agreed Delivery function has an endpoint.
  Test tools in `src/delivery/api/testTools.ts`.
- Delivery-only parts (`src/delivery/components/`): `NextStepCard`, `DeliveringTo` (the one place an address or a
  phone appears; `compact` and `call` for list cards), `ClaimBox` (the list-code scan box with its camera, on Pickup
  and on a list that waits for its claim), `Dialogs` (start delivery, report return with tap reasons, cannot collect,
  close list), `LostAnswer`, `ProofWindow`, `PageStates`. `src/delivery/lib/useTouch.ts` (`pointer: coarse`): on a touch
  screen the camera leads every scan box. Record outcome keeps its main button in a bar at the bottom of a phone (the
  "Outcome bar", MASTER 19.4), and "Confirm delivered" lands on the Overview with the delivered band. Words and derived counts in `src/delivery/lib/words.ts`; the lost-answer store (shared by a window and
  the page behind it) in `src/delivery/lib/usePendingChange.ts`.

## Shared parts added or changed (MASTER 19.4)

| Part | File | Note |
|---|---|---|
| Capture box (MASTER 12.15) | `src/shared/components/CaptureBox.tsx` (`CaptureBox`, `SignatureWindow`) | Photo through a hidden file input (`capture="environment"`, and "Choose a file"), signature drawn in a window; the 12.15 marker in MASTER now names this file |
| Camera scan window | `src/shared/components/CameraScanWindow.tsx` | `BarcodeDetector`, else `@zxing/browser` (new dependencies `@zxing/browser` 0.2.1 and `@zxing/library` 0.23.0, loaded only when the window opens); `returnFocus` puts the cursor back in the scan field; `continuous` keeps the camera open for several codes and shows the page's `status` (answer and count) |
| Notice list | `src/shared/components/NoticeList.tsx` | `text` accepts a node (the Delivery notices keep codes whole); the Client and Warehouse pass strings as before |
| Frame | `src/shared/components/Frame.tsx` | The drawer header keeps the wordmark and "Close menu" on one line each (it wrapped with "LMS Delivery" at 390 px) |
| Keep codes | `src/shared/lib/keepCodes.tsx` | The Warehouse helper, shared (the Warehouse keeps its own copy) |
| Journey | `src/shared/components/Journey.tsx` | The columns now follow the number of stops (seven for an order, as before; three for a delivery) |
| DataTable | `src/shared/components/DataTable.tsx` | `mobileHidden` now also leaves an empty field out of a phone card (it was used only on an actions column, so earlier pages do not change) |
| Status words | `src/shared/lib/status.ts` | `AWAITING_CLIENT_INSTRUCTION` "Waiting for client", `AWAITING_ADMIN_APPROVAL` "Waiting for Admin", `ON_HOLD` "On hold", `LOCAL_IMPLEMENTATION` "Built", `PARTIAL_PLACE_HOLDER` "Partly built", `PLACE_HOLDER` "Not built yet" |

## Sample world (`src/sample/deliveryWorld.ts`, called from `store.ts` after `extendForWarehouse`)

- `db.delivery` (initialised in `seed.ts` with `emptyDeliveryRows()`): list assignments (the backend's Plan B: an open
  list goes to the active worker with the fewest lists; list 6 is assigned to `dl_driver_01`), the last scan time of
  each claimed list (lists 1 and 2 have no scan for over 30 minutes at 09:14), proof rows (every delivered attempt of
  the seed has a signature, a photo or both; `ORD-10247` has a photo taken at 08:41 and not used yet), worker notices
  (one per ended attempt, and the reassignment notice of `ORD-10240`), retained summaries (none until the test tool),
  saved Delivery changes by request ID, the last retention check, and the lost-answer switch.
- Rules shared with the API and the test tools: `assignOpenLists`, `listOwner`, `lastActivityOf`, `touchList`,
  `notReadyForList`, `holdReasonOf`. A collection problem other than "Vehicle full" holds the package until the
  Warehouse settles it (release or shortage report).
- Nothing the Client and Warehouse pages show changes: the Delivery rows sit beside the earlier rows. The Delivery
  pages write the same rows and event texts as the Client and Warehouse test tools ("Package event: Picked up.",
  "Delivery attempt started by …", "Delivery attempt ended: Delivered.", "Delivery attempt ended: Failed. Reason: ….",
  "Package event: Return requested.", a `db.warehouse.returns` row with status `AWAITING_WAREHOUSE`, client notices
  SHIPPED, DELIVERED and DELIVERY_FAILED with the standard words).
- `dl_driver_01`: list 6 to claim (package `PKG-10255`), list 1 claimed with 4 of 4 collected (no scan for 30 min),
  three deliveries on the way (`ORD-10235`, `ORD-10247`, `ORD-10250`), one to start (`ORD-10249`), one reassigned to
  `dl_driver_03` (`ORD-10240`), eleven return records (Waiting for client with Reminder due `ORD-10222`, On hold
  `ORD-10229`, Waiting for Admin `ORD-10233`). `dl_driver_03`: list 2, a return on the way back (`PKG-10252`).
  `dl_driver_04`: list 5 with `PKG-10238` left behind (vehicle full), list 3 closed.

## Decisions recorded by this chat

- Lists are claimed only by the worker they are assigned to (the backend's U-10 Plan B); PROJECT_DETAILS 9.1 says the
  first worker to claim a list is its collector. Recorded in the migration's GAP list.
- A list is claimed by scanning its QR, never by a button (the scan proves presence at the warehouse).
- Close list releases waiting and "Vehicle full" packages and keeps a package with a hold as a collection problem for
  the Warehouse (the live backend marks both released and keeps the hold; migration 4.6).
- No "Mark as read" on Notifications: the Delivery backend has no such request and the rules do not ask for it; the
  page says so. Notifications is under "Look up" without a menu counter (MASTER 10.1); its unread count is in its
  header and on the Overview.
- Delivery details and proof pictures follow the workspace exactly (privacy by custody, MASTER 19.4 Section 14 entry).
- The current Delivery pages have no test tools; the Test tools page is stand-in only (migration Part 6).

## Lessons for later work

- Run the Client and Warehouse flows alone: a run that overlaps edits (Vite reloads) or other browser sessions on the
  same dev server can fail two receive-return checks; rerun alone, they pass.
- The shared notice list renders rows off screen lazily (`content-visibility: auto`): a full-page screenshot shows the
  last rows blank, a scrolled view shows them. It is not a layout problem.
- In Git Bash, pass `MSYS_NO_PATHCONV=1` before `python tests/…` when an argument starts with `#/`, or the shell turns
  it into a Windows path.

## Checks

`tests/roles.py` has the `delivery` role (25 pages and states of `dl_driver_01`, `dl_driver_03`, `dl_driver_04`).
`tests/flows_delivery.py` (every function, the test tools, the Client's and Warehouse's view of the Delivery
Worker's work), `tests/states.py delivery …` (`delivery_states`), `tests/screenshots.py delivery …`,
`tests/a11y_scan.py delivery …`. Results are in the README's Delivery section and `test-output/delivery/`.

## Records

MASTER.md Section 19.4 (Delivery Worker) is written; the 12.15 marker is replaced. Design records:
`design/DESIGN_PLAN_DELIVERY.md`, `design/critique/delivery/`, `design/WEB_GUIDELINES_REVIEW_DELIVERY.md`.
Migration file: `migration/DELIVERY_MIGRATION_FOR_CODEX.md` (preview port 18095).
