# Warehouse redesign chat: hand-over for the check and for the Delivery chat (2026-11-23)

Status: Warehouse Worker finished, waiting for check (`GrandProject/WholeSystemUI/REDESIGN_BRIEF.md` Section 7).
Read `handover/CLIENT_CHAT_HANDOVER.md` first; this note adds what the Warehouse chat built.

## What exists now

- Warehouse frame: `src/warehouse/WarehouseFrame.tsx` on the shared `RoleFrame` (wordmark "LMS Warehouse", menu
  "Warehouse pages", groups Work to do / Manage / Look up / Testing, counters, the Today block through the `foot`
  prop). Routes in `src/App.tsx` under `/warehouse` (`RequireRole role="WAREHOUSE_WORKER"`, every page `React.lazy`).
  `src/shared/roles.ts`: `WAREHOUSE_WORKER.start = "/warehouse/overview"`. The log in page lists `wh_picker_02`,
  `wh_picker_04` and `wh_picker_03` (temporary password).
- Pages (`src/warehouse/pages/`): Overview, My orders (`#/warehouse/tasks`), Available orders, Picking task
  (`#/warehouse/tasks/ORD-…`), Pickup lists and Pickup list, Returns and Receive return, Notifications, Stock,
  All orders history and Order (`#/warehouse/history/ORD-…`), Scan log, Test tools, Not found.
- API (`src/warehouse/api/warehouse.ts`): Part 1 = one function per live endpoint; Part 2 = agreed functions
  without an endpoint (shortage report and resolve, pickup lists of several packages, collection problems, returns,
  stock), switched by the `connected` flags. Test tools in `src/warehouse/api/testTools.ts`.

## Shared parts added for the Delivery pages (MASTER 19.3)

| Part | File | Use in Delivery |
|---|---|---|
| Scan box (MASTER 12.14) | `src/shared/components/ScanBox.tsx` (`ScanBox`, `LastScans`) | Claim a list by its QR (`label="List code"`), collect a package (`label="Package code"`). Pass `onCheck(code)` (async; the box queues codes sent while one is checked and shows "Checking… 1 more code waits" beside its label), `answer` (`{ kind, text }`, a node: wrap codes with a no-wrap span as `src/warehouse/lib/keepCodes.tsx` does), `answerAction` (a retry button), `lastScans` (or place `<LastScans rows framed={false} />` in its own card, as the picking task does), `focusOnOpen` (only on a page whose one job is scanning; never on phones), `blockedReason`. Unknown texts show as "[unknown code]" (`displayCode` in `src/shared/lib/privacy.ts`: SKU-, TEST-, PKG-, ORD- and PL- codes pass) |
| Progress count | `src/shared/components/ProgressCount.tsx` | "2 of 5 packages collected" on a pickup list, "3 of 6 delivered" today |
| QR label and window | `src/shared/components/QRLabel.tsx` (`QRLabel`, `QRWindow`, `printLabel`) | Show a code large when a scan does not work |
| Queue panel, Today | `src/shared/components/QueuePanel.tsx` (`QueuePanel`, `QueueRow`, `TodayBand`, `MenuToday`) | The Delivery start page and the menu's Today block |
| Privacy | `src/shared/lib/privacy.ts` (`hidePrivateValue`, `displayCode`) | Notes of attempts and returns |
| Status words | `src/shared/lib/status.ts`: CLAIMED (Road), CLOSED, COLLECTED (Road), CANNOT_COLLECT (Problem), RELEASED, AWAITING_WAREHOUSE "On the way back" (Road), RECEIVED (Done); `waitingLook()` turns a Turn word Waiting for a role that does not decide it | Pickup list and return badges; note that `OPEN` is Turn in the shared table, so pass `{ label: "Open", family: "waiting" }` for a pickup list |

The capture box (MASTER 12.15) is still not built: it is the Delivery chat's.

## Sample world (`src/sample/warehouseWorld.ts`, called from `store.ts` after `extendForClient`)

- `db.warehouse.lists` and `db.warehouse.listItems`: the full rows of pickup lists 1 to 6 (`listCode` "PL-" and a
  UUID made from the list number). Lists 1, 2 and 5 are claimed (by `dl_driver_01`, `dl_driver_03`, `dl_driver_04`),
  3 and 4 closed, 6 open (package of `ORD-10255`). The collected packages of today are on lists 1 to 4; list 5's
  package (`ORD-10238`, `PKG-10238`) is "Cannot collect, vehicle full". `db.pickupLists` (the base rows) follows them
  and now allows `OPEN` and `claimedBy: null`.
- `db.warehouse.returns`: one receipt per earlier "Return received" event (all intact except the crushed box of
  `ORD-10229`), plus one return waiting for the warehouse: `PKG-10252` of the shipped order `ORD-10252`, reported by
  `dl_driver_03` at 09:02 (return id 26). The Client still sees that order as Shipped.
- `db.warehouse.stockMoves`, `db.warehouse.notices` (worker notifications: shortage decisions; case 8 unread for
  `wh_picker_02`), `db.warehouse.commands` (saved picking commands by request ID), `db.switches.loseNextPickingAnswer`.
- New counters in `db.nextID`: `workerNotice`, `returnReceipt`, `stockMove`; `pickupList` is 7.
- Event texts the Warehouse writes (read by the Client tracking): "Picking task assigned to …", "Picking started.",
  "Packing confirmed.", "Package event: Return received.", "Shortage reported: N of SKU-….", "Package event: Picked
  up." (test tool), "Package event: Return requested." (test tool). Packing makes `PKG-` + the order number.
- Delivery extends this world in its own file (for example `deliveryWorld.ts`) after `extendForWarehouse`: claim and
  collect lists, attempts, proofs, returns. Keep the list and return rows above, and keep what Client and Warehouse
  pages show.

## Lessons for the Delivery pages

- A code inside a sentence breaks at its hyphen on a phone ("SKU-" / "1001"): wrap it (`keepCodes`), and give code
  cells in tables `whitespace-nowrap`.
- At 1024 px the work area is 704 px: put a summary or QR card beside the main column only from 1280 px.
- The automatic layout check does not see two things overlapping inside a card (a flag running into a badge): look at
  the 390 px screenshots by eye.
- `cn()` does not let a later class win: choose a blocked look's classes instead of appending them.

## Checks

`tests/roles.py` has the `warehouse` role (25 pages and states of `wh_picker_02` and `wh_picker_04`).
`tests/flows_warehouse.py` (every function, the test tools, the Client view of a packed order),
`tests/states.py warehouse …` (`warehouse_states`), `tests/screenshots.py warehouse …`, `tests/a11y_scan.py warehouse …`.
Results are in the README's Warehouse section and `test-output/warehouse/`.

## Records

MASTER.md Section 19.3 (Warehouse Worker) is written; the 12.14 marker is replaced. Design records:
`design/DESIGN_PLAN_WAREHOUSE.md`, `design/critique/warehouse/`, `design/WEB_GUIDELINES_REVIEW_WAREHOUSE.md`.
Migration file: `migration/WAREHOUSE_MIGRATION_FOR_CODEX.md` (preview port 18094).
