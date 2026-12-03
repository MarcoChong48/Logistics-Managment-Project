# WholeSystemUI: the LMS pages of the Client, Warehouse Worker and Delivery Worker

One React app (React 19, TypeScript, Tailwind CSS 4, Vite, `react-router` with a `HashRouter`) that holds the
redesigned pages of the three LMS systems that are not Admin, plus the shared pages (log in, welcome, change
password). The design system is the master copy `GrandProject/AdminWebApp/design-system/lms-admin/MASTER.md`;
the fixed decisions are in `REDESIGN_BRIEF.md`. The app runs on a stand-in API with one shared sample world, so
every screen is filled with realistic data; the migration files in `migration/` say how Codex connects each
system to the live Spring Boot backend.

| System | Status | Section |
|---|---|---|
| Client (and the shared pages) | Verified in the isolated Spring preview | [Client](#client) |
| Warehouse Worker | Finished, waiting for check | [Warehouse Worker](#warehouse-worker) |
| Delivery Worker | Finished, waiting for check | [Delivery Worker](#delivery-worker) |

## Run it

```
npm install
npm run dev        # http://127.0.0.1:5174 (strict port, so the Admin app on 5173 can run beside it)
npm run build      # type check and production build into dist/ (works from any static folder)
npm run preview    # serves the build on http://127.0.0.1:4174
```

The sample world lives in memory: reloading the browser brings back the original world, so every action and
test tool can be tried again. In test mode the log in page lists the sample accounts of every role.

## Where things are

| Path | What it holds |
|---|---|
| `src/shared/` | The design-system parts copied from AdminWebApp (MASTER 17.2) and the parts added for these roles (`QuantityField`, `Summary`, `NoticeList`, `ProblemList`, `ResultCard`, `Journey`, `BackLink`; for the Warehouse and Delivery: `ScanBox`, `ProgressCount`, `QRLabel`, `QueuePanel`, `lib/privacy.ts`; for the Delivery: `CaptureBox`, `CameraScanWindow`, `lib/keepCodes.tsx`), the frame shared by every role (`components/Frame.tsx`), the shared pages (`pages/`), log in, log out and password actions (`auth.ts`), the session timer (`session.ts`), the role start pages (`roles.ts`), formats and status words (`lib/`) |
| `src/sample/` | The one sample world: `seed.ts` (the AdminWebApp seed, unchanged rows), `clientWorld.ts` (delivery details, saved details, notifications, checkout windows), `warehouseWorld.ts` (pickup list rows, return receipts, stock changes, worker notifications, picking commands), `deliveryWorld.ts` (list assignments, proofs, Delivery Worker notices, saved Delivery changes), `store.ts`, `types.ts` |
| `src/delivery/` | The Delivery Worker: `DeliveryFrame.tsx`, `pages/`, `components/` (Delivery-only parts), `api/` (the stand-in Delivery API and its test tools), `lib/` (words and counts, the pending change) |
| `src/warehouse/` | The Warehouse Worker: `WarehouseFrame.tsx`, `pages/`, `components/` (Warehouse-only parts), `api/` (the stand-in Warehouse API, its GAP functions and test tools), `lib/` (scan words, the pending change) |
| `src/client/` | The Client: `ClientFrame.tsx`, `pages/`, `components/` (Client-only parts), `api/` (the stand-in Client API, its rules and test tools), `lib/` (order words and the journey) |
| `tests/` | `roles.py` (page lists and sample accounts per role), `flows_client.py`, `flows_warehouse.py`, `flows_delivery.py`, `screenshots.py`, `states.py`, `a11y_scan.py` |
| `design/` | `DESIGN_PLAN_CLIENT.md`, `DESIGN_PLAN_WAREHOUSE.md` and `DESIGN_PLAN_DELIVERY.md` (Step B), `critique/client/`, `critique/warehouse/` and `critique/delivery/` (Step C), `WEB_GUIDELINES_REVIEW_CLIENT.md`, `WEB_GUIDELINES_REVIEW_WAREHOUSE.md` and `WEB_GUIDELINES_REVIEW_DELIVERY.md` (Step D) |
| `migration/` | `CLIENT_MIGRATION_FOR_CODEX.md`, `WAREHOUSE_MIGRATION_FOR_CODEX.md`, `DELIVERY_MIGRATION_FOR_CODEX.md` |
| `test-output/delivery/` | The same for the Delivery pages, plus `flows_*.txt` and the Client and Warehouse checks rerun after the Delivery changes |
| `test-output/warehouse/` | The same for the Warehouse pages, plus `flows_*.txt` and the Client checks rerun after the Warehouse changes |
| `test-output/client/` | Screenshots (`screenshots/390`, `/1440`, plus `/768`, `/1024`), states (`states/390`, `/1440`) and the text output of the checks |

## The one sample world

Built from the AdminWebApp seed (`src/sample/seed.ts`, copied unchanged): the same 128 products and SKUs, the same
42 accounts, the same 265 orders with the same references, items, amounts and states, and the same sample clock
(2026-11-12 09:14, moving on in real time). `clientWorld.ts` adds, with its own random numbers so the Admin rows
stay as they are: the delivery details of every order (each saved version), the saved delivery details of each
client (three clients saved none), the in-app notifications (payment confirmed, shipped, delivery failed,
delivered, one general notice), and the 30-minute window of every checkout. Two deliberate differences from the
Admin build: payment deadlines follow the 24-hour rule of PROJECT_DETAILS 7.3 (the Admin seed uses 60 minutes for
its unpaid sample orders), and a checkout whose window has ended is shown as "Ended unpaid". Invented people,
made-up building and street names, no city, region or time zone (brief Section 3.6). `warehouseWorld.ts` adds the
full rows of pickup lists 1 to 6 with their packages and collection outcomes, the return receipts (one return waits
for the warehouse), stock changes, notifications to warehouse workers and the saved picking commands, without
changing what the Client pages show. `deliveryWorld.ts` adds which Delivery Worker each open list is assigned to, when
each claimed list last saw a scan, the proof saved with every delivered attempt (a signature, a photo or both), the
notices to Delivery Workers, the summaries kept after the retention period, the saved results of Delivery changes and
the last proof retention check, without changing what the Client and Warehouse pages show.

---

## Client

The redesigned Client pages: a calm, warm and motivating ordering and tracking app, phone first. They keep
every function of the current Client pages (`Integration/backend/src/main/resources/static/client/`) and add
what the business rules ask for (paying an order, the choice after a failed delivery, a start page).

### Sample accounts (test mode)

Every account uses the password `Linen7Route` unless the line says otherwise.

| Account | What it shows |
|---|---|
| `client_0461` | The main account: an order to pay (`ORD-10260`), one out for delivery (`ORD-10247`), delivered orders, a cancelled order whose refund failed (`ORD-10225`), 2 unread notifications |
| `client_0453` | A failed delivery back at the warehouse that waits for the client's choice (`ORD-10222`) |
| `client_0462` | A redelivery request waiting for review (`ORD-10233`), an order ready for redelivery (`ORD-10234`) |
| `client_0473` | An order whose payment page is still open, with its items held (`ORD-10263`) |
| `client_0455` | A cancellation request waiting for review (`ORD-10227`) |
| `client_0466` | No saved delivery details |
| `client_0476` | Temporary password `Rb4t-Lc8n-Vw2p`: must choose its own password first |
| `wh_picker_02` | The Warehouse pages ([Warehouse Worker](#warehouse-worker)) |
| `dl_driver_01` | The Delivery pages ([Delivery Worker](#delivery-worker)) |

### Pages

| Page | Address | Kind (MASTER 11) | What it does |
|---|---|---|---|
| Overview | `#/client/overview` | Start page | "Needs you" (orders to pay, failed deliveries to decide), "On the way" with each order's progress, latest notifications, counts of all orders |
| My orders | `#/client/orders` | Work page | Every order, those that need you first; filter Need you, In progress, Delivered, Cancelled, All (in the address); 20 a page; the row's step (Pay, Choose, Open) |
| Order | `#/client/orders/ORD-…` | Detail page | Journey of seven steps with a "Now:" line, "Pay for this order", the choice after a failed delivery (change this order's delivery details, request redelivery or cancellation), items, payment and refunds, delivery details, delivery attempts, tracking timeline, "Cancel order" while allowed |
| Pay for order | `#/client/orders/ORD-…/pay` | Form page | Starts the checkout (items held for 30 minutes, never past the deadline), the test payment page in test mode, declined cards, the end of the window, "Checking your payment…" |
| Place an order | `#/client/place-order` | Form page | Search and refresh products, a quantity per row checked against the available stock, delivery details filled in from the saved ones, the summary with the total, the problem list, one key per order, retry of a lost answer, "Start a different order", "Leave this order?", the stock-changed refusal, the result card with "Pay" |
| Notifications | `#/client/notifications` | List page | Newest first, 20 at a time with "Show more", mark one or all as read, a link to each order |
| Account settings | `#/client/account` | Form | Saved delivery details (save, clear by leaving empty, reload), account facts, Change password |
| Test tools | `#/client/test-tools` | Tools page | Test mode only: lose the next order's answer, sell out a product, let the deadline pass, move an order on, record a failed delivery, bring the package back, decide a request as an Admin, confirm a refund |
| Log in, Welcome, Change password | `#/login`, `#/welcome`, `#/change-password` | Pages without the frame | Shared by the three roles |

### Functions of the current Client pages and where they are now

| Current page and function | New page |
|---|---|
| Create Order: product search, refresh, product lines with stock, quantities, delivery details from the saved ones, estimated total, create order with an Idempotency-Key, retry of the original submission, "Start a different order", leave warning, stock-changed refusal, created-order result | Place an order (quantities per product row instead of product lines; every check and message kept) |
| My Orders & Tracking: order history, 20 at a time, load more, refresh, view details | My orders (all pages loaded, filter and pager), Overview |
| Order details: summary, tracking timeline, delivery attempts, items with historical prices, delivery details with version, payment attempts and refunds, cancel with confirmation and its four refusals, refresh, failed-delivery requests (disabled) | Order (requests work in the stand-in; on the live backend they stay blocked until an endpoint exists, migration Part 4.6) |
| Notifications: inbox, unread count, mark one, mark all, load more, refresh, link to the order | Notifications, Overview, menu counter |
| Account Settings: account facts, saved delivery details (save, clear, reload), change password link | Account settings |
| Client shell: session check, role check, password-change redirect, session countdown and "Session ending soon", log out, menu, skip link | The frame (`ClientFrame.tsx` on `shared/components/Frame.tsx`), `RequireRole` in `App.tsx`, `useLoad` |
| Test tools | The current Client pages have none; the new Test tools page is stand-in only (migration Part 6) |

### Checks

With the dev server running (`npm run dev`), from this folder (Python with `pip install playwright` and
`python -m playwright install chromium`; below 768 px the scripts behave like a touch phone):

```
python tests/flows_client.py 1440 900        # also 390 844, 768 1024, 1024 768
python tests/screenshots.py client 1440 900 test-output/client/screenshots/1440   # also 390, 768, 1024
python tests/states.py client 390 844 test-output/client/states/390               # also 1440 900
python tests/a11y_scan.py client 390 844                                          # also 1440 900
npm run build
```

`tests/roles.py` holds the page list and sample accounts of each role; the Warehouse and Delivery chats add
their roles there. `LMS_UI_BASE` points the scripts at another address (the live preview).

### Last results (2026-11-23)

| Check | Result |
|---|---|
| `npm run build` | passes (type check and production build); main bundle 305 kB (95 kB gzip); every page loads as its own chunk, the Client API as one 24 kB chunk |
| `tests/flows_client.py` | 68 of 68 checks pass at 1440 x 900, 1024 x 768, 768 x 1024 and 390 x 844 (every function of the current Client pages, the test tools, the shared pages, no console errors) |
| `tests/screenshots.py` | 21 pages and states of 7 accounts at 390, 768, 1024 and 1440 px: no sideways scroll, nothing out of its card, no cut-off text, no wrapped button, no touch target under 40 px on the phone, no console errors |
| `tests/states.py` | 18 states at 390 px (with the drawer and the total bar) and 16 at 1440 px: windows, errors, the test payment page, the lost-answer retry, the leave question, toasts; no console errors |
| `tests/a11y_scan.py` | 21 pages at 390 and 1440 px: every button and link named, every field labelled and named, headings in order, one h1 per page, no exposed icons |
| `impeccable detect` | 0 findings in `src/client` and `src/shared` |

Screenshots: `test-output/client/screenshots/{390,768,1024,1440}/`, states: `test-output/client/states/{390,1440}/`,
text output of each run: `test-output/client/*.txt`.

### Design records (Steps A to E)

| Step | Record |
|---|---|
| A, `ui-ux-pro-max` | MASTER.md Section 19.2 (Client) and 19.5 (Shared pages); markers of 12.16 to 12.18 replaced with their files |
| B, `frontend-design` | `design/DESIGN_PLAN_CLIENT.md` (plan per page, review against the brief) |
| C, `/impeccable critique` and `polish` | `design/critique/client/CRITIQUE_2026-11-23.md` (26/40, every priority issue fixed), `FIXES_2026-11-23.md`, `POLISH_2026-11-23.md`; Impeccable's own snapshot in `.impeccable/critique/` |
| D, `web-design-guidelines` | `design/WEB_GUIDELINES_REVIEW_CLIENT.md` (0 high, 6 medium and 4 low findings, all fixed) |
| E, `webapp-testing` | The screenshots and results above; fixes: product cards at 1024 px, the pager, the back link on touch phones, row buttons on one line at 1440 px |

### Connecting the live backend

The [Client UI preview](../CLIENT_UI_PREVIEW.md) connects this copy to the Integration Spring backend on port 18093. It records local setup, TC-C01 through TC-C09, and the remaining team sign-off. Run the accessibility and screenshot scripts with the `client-live` role on that preview. The original `client` role and `npm run dev` use the stand-in.

`migration/CLIENT_MIGRATION_FOR_CODEX.md`: the prompt for Codex, the decisions already made, the page map, the
function map (every function of `src/client/api/client.ts` with its endpoint and source file, and the gaps), the
rules the live backend enforces, the test tools, and the review and cutover plan (preview on port 18093).

### Open points

- No Client endpoint yet for the choice after a failed delivery (change this order's details, request
  redelivery or cancellation): the stand-in has it; the live adapter shows the buttons blocked with the reason.
- The order list has no payment, refund or request fields; the live list shows only "Pay for order" from the
  status (migration Part 4.3).
- A pending request cannot be withdrawn and there is no "Order again": neither is in the agreed rules (U-08).
- Proposal in MASTER 19.2: the delivery attempt outcome `IN_PROGRESS` in the Road family.

---

## Warehouse Worker

The redesigned Warehouse Worker pages: a calm, warm and motivating picking tool for a tablet or handheld scanner
(768 to 1024 px), also usable on a phone and a desktop. They keep every function of the current Warehouse pages
(`Integration/backend/src/main/resources/static/warehouse/`) and add the agreed Warehouse functions of
PROJECT_DETAILS that the backend does not have yet (as stand-ins, marked GAP in the migration file): reporting and
resolving shortages, pickup lists of several packages and collection problems, return receipt, restocks and counts.

### Sample accounts (test mode)

Every account uses the password `Linen7Route` unless the line says otherwise.

| Account | What it shows |
|---|---|
| `wh_picker_02` | The main account: three picking tasks in progress (`ORD-10261` with 1 of 4 picked and its scan story; `ORD-10244` waiting for restock, shortage case 8; `ORD-10256` with open shortage case 10), four orders packed today, a package that could not be collected (`PKG-10238`, vehicle full), a return to receive (`PKG-10252`), 1 unread notification |
| `wh_picker_04` | No task in progress: start one from the six available orders |
| `wh_picker_03` | Temporary password `Kd7p-Wm3x-Qh9t`: must choose its own password first |
| `wh_picker_01` | Locked after 5 wrong passwords (until 09:26 sample time): the log in refusal |

Six orders are ready for picking (`ORD-10251` is the oldest). `ORD-10248` is picked by the deactivated
`wh_picker_05` (its task is refused; the test tool "Reassign a picking task to me as an Admin" moves it to you);
`ORD-10255` was packed by `wh_picker_04` (its task is refused, its order page is open).

### Pages

| Page | Address | Kind (MASTER 11) | What it does |
|---|---|---|---|
| Overview | `#/warehouse/overview` | Start page | Current picking task with "Continue picking" (the one main step), Work to do (My orders, Available orders, Pickup lists, Returns, Notifications) with Also check, Today (orders packed, units picked), Low stock |
| My orders | `#/warehouse/tasks` | Work page | Current picking task, the tasks in progress (picked of ordered, next item, the open shortage case flag), packed today |
| Available orders | `#/warehouse/available` | Work page | Paid orders nobody started, oldest first, "Start picking"; 20 a page; the server's row limit note |
| Picking task | `#/warehouse/tasks/ORD-…` | Detail page with the scan box | Progress count, next item, scan box (queue, unknown codes hidden), Confirm packing (confirm window), items with Reverse pick, last scans, the lost-answer retry, Report shortage, Resolve after restock, order, package and list QR, package label, the pickup list of this order, the hand-off to the next task |
| Pickup lists | `#/warehouse/pickup-lists` | Work page | Packages ready for a list (choose, "Create list of N packages"), collection problems ("Release for a new list", "Report shortage"), lists with a filter in the address |
| Pickup list | `#/warehouse/pickup-lists/{id}` | Detail page | Collection progress, facts, packages with their outcomes, the list QR with "Print label" |
| Returns | `#/warehouse/returns` | Work page | Returns to receive ("Receive return"), returns received in the last 7 days with the Discrepancy flag |
| Receive return | `#/warehouse/returns/{id}` | Form page | Scan the package code, count received and damaged units per item, outer packaging, note; "Confirm receipt" (a confirm window on a discrepancy) |
| Notifications | `#/warehouse/notifications` | List page | Notices from Admins (mark one or all as read), new orders of the last 7 days with their step |
| Stock | `#/warehouse/stock` | List page with windows | Physical, reserved and available stock, the Low stock and Shortfall flags, search and filter in the address, "Record restock", "Record count" |
| All orders history | `#/warehouse/history` | List page | Search or scan an order reference, status filter, 20 a page, "Open order" |
| Order | `#/warehouse/history/ORD-…` | Detail page | Journey with "Now:", items, order activity, "Show order QR", the order's next step |
| Scan log | `#/warehouse/scan-log` | List page | Current picking task, activity today and scan errors (20 a page each) |
| Test tools | `#/warehouse/test-tools` | Tools page | Test mode only: pay an order as its client, lose the next picking answer, decide a shortage case as an Admin, reassign a task to me, claim a list and collect a package as a Delivery Worker, report a return |
| Log in, Welcome, Change password | `#/login`, `#/welcome`, `#/change-password` | Pages without the frame | Shared by the three roles |

### Functions of the current Warehouse pages and where they are now

| Current page and function | New page |
|---|---|
| Shell: session check, role check, password-change redirect, session countdown and "Session ending soon", log out, menu with the counts of Notifications, My orders and Available orders, Refresh on every page, skip link, change password | The frame (`WarehouseFrame.tsx` on `shared/components/Frame.tsx`), `RequireRole`, `useLoad`, Refresh on the list pages |
| Available orders: orders ready for picking, units, status, "Start picking", 20 a page, limit note | Available orders |
| My orders: current picking task (progress, next item, "Resume picking"), orders assigned to you, 20 a page | My orders ("Continue picking", MASTER 11.9), Overview |
| Picking task: facts (status, assigned to, units remaining), progress, read-only notice, scan form (the first accepted scan assigns), scan feedback, retry of a pending action with the same request ID, items with "Reverse pick" (corrected quantity and reason), "Confirm packing" with its window, "Open order QR", package label and "Open package QR", pickup list ("Create Pickup List", "Open Pickup List QR") | Picking task (every function kept; the QR codes are drawn in the page and printable) |
| Notifications: new orders (received, units, status, start, resume or history link), Admin notifications (mark as read, mark all as read) | Notifications |
| All orders history: search or scan an order reference, status filter of the statuses present, 20 a page, "View details" window (status, created, items, order activity, order QR, start or resume, packing and pickup) | All orders history and the Order page (a detail page instead of a window) |
| Scan log: current picking task, warehouse activity today, scan errors | Scan log |
| Test tools | The current Warehouse pages have none; the new Test tools page is stand-in only (migration Part 6) |

### Checks

With the dev server running (`npm run dev`), from this folder:

```
python tests/flows_warehouse.py 1440 900     # also 390 844, 768 1024, 1024 768
python tests/screenshots.py warehouse 1440 900 test-output/warehouse/screenshots/1440   # also 390, 768, 1024
python tests/states.py warehouse 390 844 test-output/warehouse/states/390               # also 1440 900
python tests/a11y_scan.py warehouse 390 844                                             # also 1440 900
python tests/flows_client.py 1440 900        # the Client checks must still pass (also 390 844)
npm run build
```

### Last results (2026-11-23)

| Check | Result |
|---|---|
| `npm run build` | passes (type check and production build); main bundle 318 kB (99 kB gzip); every Warehouse page loads as its own chunk, the Warehouse API as one 32 kB chunk |
| `tests/flows_warehouse.py` | 113 of 113 checks at 1440 x 900 and 1024 x 768, 112 of 112 at 768 x 1024, 111 of 111 at 390 x 844 (every function of the current Warehouse pages, the GAP stand-ins, the test tools, the Client's view of a packed order, the shared pages, no console errors; a few checks apply only from 768 or 1024 px) |
| `tests/screenshots.py warehouse` | 25 pages and states of 2 accounts at 390, 768, 1024 and 1440 px: no sideways scroll, nothing out of its card, no cut-off text, no wrapped button, no touch target under 40 px on the phone, no console errors |
| `tests/states.py warehouse` | 18 states at 390 px (with the drawer) and 17 at 1440 px: windows, scan answers, the lost-answer retry, the problem list, toasts; no console errors |
| `tests/a11y_scan.py warehouse` | 25 pages at 390 and 1440 px: every button and link named, every field labelled and named, headings in order, one h1 per page, no exposed icons |
| `impeccable detect` | 0 findings in `src/warehouse` and the four shared parts added for it |
| Client checks after the Warehouse changes | `tests/flows_client.py` 68 of 68 at 1440, 1024, 768 and 390 px; `tests/screenshots.py client` 21 pages at 390 and 1440 px without problems |

Screenshots: `test-output/warehouse/screenshots/{390,768,1024,1440}/`, states: `test-output/warehouse/states/{390,1440}/`,
text output of each run: `test-output/warehouse/*.txt`.

### Design records (Steps A to E)

| Step | Record |
|---|---|
| A, `ui-ux-pro-max` | MASTER.md Section 19.3 (Warehouse Worker); the 12.14 marker replaced with `ScanBox.tsx` |
| B, `frontend-design` | `design/DESIGN_PLAN_WAREHOUSE.md` (plan per page, review against the brief) |
| C, `/impeccable critique` and `polish` | `design/critique/warehouse/CRITIQUE_2026-11-23.md` (28/40, every priority issue fixed), `FIXES_2026-11-23.md`, `POLISH_2026-11-23.md`; Impeccable's own snapshot in `.impeccable/critique/` |
| D, `web-design-guidelines` | `design/WEB_GUIDELINES_REVIEW_WAREHOUSE.md` (0 high, 3 medium and 11 low findings; every medium fixed) |
| E, `webapp-testing` | The screenshots and results above; fixes: codes kept whole in sentences and on phone cards, the empty answer gap under the scan box, scan error reasons written as sentences |

### Connecting the live backend

`migration/WAREHOUSE_MIGRATION_FOR_CODEX.md`: the prompt for Codex, the decisions already made, the page map, the
function map (every function of `src/warehouse/api/warehouse.ts` with its endpoint and source file, and the GAP list),
the rules the live backend enforces, the test tools, and the review and cutover plan (preview on port 18094).

The [Warehouse preview record](../WAREHOUSE_UI_PREVIEW.md) has startup steps and verified cases.

### Decisions recorded by this chat

- The first accepted scan claims an available order (the backend's rule); there is no separate "Start picking" request.
- Pickup lists, returns, stock, shortage reports and the shortage decision notice are stand-ins (agreed rules, no
  endpoint yet): live, their buttons stay blocked with "This is not connected to the live system yet." (`connected` flags).
- A return before any delivery attempt puts the order back to Ready for pickup when it is received; intact units go
  back to physical and reserved stock together; a discrepancy opens a shortage case for an Admin (U-06 and U-10 are
  undecided; these are the stand-in's choices).
- The package code of the sample world is `PKG-` and the order number (the Admin seed); the live backend's package
  QR holds `ORD-…-PACKAGE`.
- A typed SKU in small letters is sent in capitals; other scanned texts are sent as they are.

### Open points

- No shelf or bin location on order items, so the pages cannot sort the items in walking order.
- No Warehouse endpoints for the GAP functions (migration Part 4.4 to 4.6, the shortage report and resolve in 4.2, the
  shortage decision notice in 4.3).
- Scanning an order or package QR to open its task is not offered (the history search takes a scanned reference).

---

## Delivery Worker

The redesigned Delivery Worker pages: a calm, warm and motivating tool for a phone on the move (390 px), also usable on
a tablet and a desktop. They keep every function of the current Delivery pages
(`Integration/backend/src/main/resources/static/delivery/`): claim a list by its QR (typed, scanned or with the
camera), collect packages by scan, record a package that cannot be collected, close a list, start a delivery, save a
signature or a photo, record the outcome, report a return, and look up attempts, notices, reviews and the Delivery
team's decisions. Every agreed Delivery function of PROJECT_DETAILS has a live endpoint, so nothing here is a GAP
stand-in; the Test tools page is stand-in only.

### Sample accounts (test mode)

Every account uses the password `Linen7Route`.

| Account | What it shows |
|---|---|
| `dl_driver_01` | The main account: pickup list 6 to claim (`PKG-10255`), list 1 claimed with 4 of 4 collected and no scan for 30 minutes, three deliveries on the way (`ORD-10235`, `ORD-10247` with a photo already saved, `ORD-10250`), one to start (`ORD-10249`), one an Admin moved to `dl_driver_03` (`ORD-10240`), eleven return records (Waiting for client with Reminder due, On hold, Waiting for Admin), one unread notice |
| `dl_driver_03` | Two deliveries on the way, one to start, and a return on its way back to the warehouse (`PKG-10252`) |
| `dl_driver_04` | Pickup list 5 with `PKG-10238` left behind (vehicle full): close the list and a new list takes it; a closed list |
| `dl_driver_02` | Banned: the log in is refused |

### Pages

| Page | Address | Kind (MASTER 11) | What it does |
|---|---|---|---|
| Overview | `#/delivery/overview` | Start page | The delivered band after "Confirm delivered" (`?done=ORD-…`), the Next step card (the one main step: record the outcome of the delivery on the way, start a collected one, collect a claimed list, claim an assigned list, or report a failed delivery's return, with the recipient and address), Work to do (Pickup, My deliveries, Returns) with Also check, Today (delivered today of all), With you now, Reviews |
| Pickup | `#/delivery/pickup` | Work page | Claim a pickup list: "Scan with camera" first on a touch screen, the scan box "List code" (typed or scanned), refusals for unknown, foreign and closed lists; your lists with their progress and the flag "No scan for 30 min"; closed lists |
| Pickup list | `#/delivery/pickup/{n}` | Detail page with the scan box | A list to claim is claimed here with its QR; progress count, "Scan with camera" (first on a touch screen; the camera stays open for every package), scan box "Package code", Last scans, the lost-answer retry, packages as cards with their outcome and "Report problem" (Cannot collect with its reason and note), "Close list" (main once nothing is left to scan; a replacement list takes the packages left) |
| My deliveries | `#/delivery/deliveries` | Work page | Every package with you, those on the way first: search, filters (Out for delivery, To start, Failed, On the way back) in the address, filters saved on the device (only order and package codes), Delivering to (recipient, address, "Call"), items, what happens now, "Record outcome", "Start delivery", "Report return"; on a phone search and saved filters sit behind "Search" |
| Delivery | `#/delivery/deliveries/ORD-…` | Detail page | The next-step band, where it stands (Collected, Out for delivery, Delivered or Failed with "Now:"), Delivering to while it is yours, the saved proof with "Show", the latest return, attempts and returns as a timeline; the flag Reassigned |
| Record outcome | `#/delivery/deliveries/ORD-…/outcome` | Form page | Tabs Delivered (signature and photo capture boxes, saved proof with ticks, "Confirm delivered" blocked until a proof) and Failed (reason, note required for Other, what the client is told, "Record failed attempt"), each with a confirm window |
| Returns | `#/delivery/returns` | Work page | Packages you can return ("Report return" with a reason), return records with their state, follow-up (Waiting for client, Waiting for Admin, On hold, Ready for redelivery, Cancelled), condition, times, reason and the flags Reminder due and Final review |
| Attempt history | `#/delivery/history` | List page | Every attempt, search and the Outcome and Proof filters in the address, 20 a page, proof ("Show" while on the way, else "Saved, not shown"), retained summaries |
| Notifications | `#/delivery/notifications` | List page | Notices with "Unread only" in the address, 20 a page; Reviews (no scan for 30 min, failed twice, client reminder, final review) |
| Decisions and integrations | `#/delivery/integrations` | Reference page | Team integrations, private proof storage (last retention check), Delivery settings, the 16 Plan B decisions |
| Test tools | `#/delivery/test-tools` | Tools page | Test mode only: show the codes of my lists (with QR), make a pickup list for me as the Warehouse, let 30 minutes pass on a list, lose the next answer, receive a return as the Warehouse, record the client's choice, approve it as an Admin, let days pass on a return, run the retention check, retain an attempt |
| Log in, Welcome, Change password | `#/login`, `#/welcome`, `#/change-password` | Pages without the frame | Shared by the three roles |

### Functions of the current Delivery pages and where they are now

| Current view and function | New page |
|---|---|
| Shell: session check, role check, password-change redirect, session countdown and "Session ending soon", log out, menu (Overview; Pickup, My deliveries, Return handoffs with its count; Attempt history, Notifications with its unread count, Decisions & integrations), skip link, change password, "Retry connection" | The frame (`DeliveryFrame.tsx` on `shared/components/Frame.tsx`), `RequireRole`, `useLoad` ("Load again"); the unread count moved to the Notifications header and the Overview (MASTER 10.1 keeps counters on "Work to do") |
| Overview: workload numbers, review queue, current deliveries, the next page's button, Refresh | Overview (Work to do, Also check, Today, With you now, Reviews, the Next step card) |
| Pickup: confirm a list by its QR (typed or camera), list cards (assigned, confirmed, Review, collected of all, created), collect by package QR (typed or camera), Cannot collect with reason and note, Close list with its window | Pickup and Pickup list |
| My deliveries: search, status filter, saved filters on the device, delivery details with the phone link, Return handoff, Start delivery, Record outcome, the delivered row | My deliveries (the delivered row became the Overview's delivered band, with today's count and the next stop) |
| Delivery details: package, state, recipient, phone, address, items, latest return handoff, attempt timeline with proof preview, retained summaries | Delivery |
| Record outcome: tabs, signature pad (clear, save), photo (take, choose file, JPEG or PNG, 5 MB), saved proof with ticks and preview, Confirm delivered; failure reason and internal note (required for Other), Record failed attempt | Record outcome |
| Return handoffs: packages you can return, Report return with its reason, handoff records with follow-up and condition | Returns |
| Attempt history: search, outcome and proof filters, attempts with reason, note, times and proof preview, retained summaries | Attempt history |
| Notifications: event notices with "Unread only", review queue | Notifications |
| Decisions & integrations: team integrations, Plan B decisions, private proof storage, Delivery settings | Decisions and integrations |
| Test tools | The current Delivery pages have none; the new Test tools page is stand-in only (migration Part 6) |

### Checks

With the dev server running (`npm run dev`), from this folder:

```
python tests/flows_delivery.py 1440 900      # also 390 844, 768 1024, 1024 768
python tests/screenshots.py delivery 1440 900 test-output/delivery/screenshots/1440   # also 390, 768, 1024
python tests/states.py delivery 390 844 test-output/delivery/states/390               # also 1440 900
python tests/a11y_scan.py delivery 390 844                                            # also 1440 900
python tests/flows_client.py 1440 900        # the Client and Warehouse checks must still pass (also 390 844)
python tests/flows_warehouse.py 1440 900
npm run build
```

### Last results (2026-12-01)

| Check | Result |
|---|---|
| `npm run build` | passes (type check and production build); main bundle 331 kB (102 kB gzip); every Delivery page loads as its own chunk, the Delivery API as one 24 kB chunk; the camera decoder (`@zxing/browser` and `@zxing/library`, 501 kB, 134 kB gzip) loads only when a camera window opens |
| `tests/flows_delivery.py` | 98 of 98 checks at 390 x 844 and 768 x 1024, 97 of 97 at 1440 x 900 and 1024 x 768 (every function of the current Delivery pages, the test tools, the privacy of the search address, the Client's and the Warehouse's view of the Delivery Worker's work, the shared pages, no console errors; the drawer check applies below 1024 px) |
| `tests/screenshots.py delivery` | 25 pages and states of 3 accounts at 390, 768, 1024 and 1440 px: no sideways scroll, nothing out of its card, no cut-off text, no wrapped button, no touch target under 40 px on the phone, no console errors |
| `tests/states.py delivery` | 21 states at 390 px (with the drawer) and 20 at 1440 px: claim answers, the camera window without a camera, collect answers, the lost-answer retry, close list, cannot collect, start delivery, the signature window, captured proof, confirm delivered, the delivered band, failed with Other, report return, filtered to nothing, unread only; no console errors |
| `tests/a11y_scan.py delivery` | 25 pages at 390 and 1440 px: every button and link named, every field labelled and named, headings in order, one h1 per page, no exposed icons |
| `impeccable detect` | 0 findings in `src/delivery` and the shared parts added or changed for it |
| Client and Warehouse checks after the Delivery changes | `tests/flows_client.py` 68 of 68 and `tests/flows_warehouse.py` 113 of 113 at 1440 x 900, 68 of 68 and 111 of 111 at 390 x 844; `tests/screenshots.py client` (21 pages) and `warehouse` (25 pages) at 390 px without problems |

Screenshots: `test-output/delivery/screenshots/{390,768,1024,1440}/`, states: `test-output/delivery/states/{390,1440}/`,
text output of each run: `test-output/delivery/*.txt`, the Client and Warehouse screenshots rerun after the Delivery
changes: `test-output/delivery/rerun/`.

### Design records (Steps A to E)

| Step | Record |
|---|---|
| A, `ui-ux-pro-max` | MASTER.md Section 19.4 (Delivery Worker); the 12.15 marker replaced with `CaptureBox.tsx` |
| B, `frontend-design` | `design/DESIGN_PLAN_DELIVERY.md` (plan per page, review against the brief) |
| C, `/impeccable critique` and `polish` | `design/critique/delivery/CRITIQUE_2026-12-01.md` (28/40, two P1 and three P2 issues, all fixed), `FIXES_2026-12-01.md`, `POLISH_2026-12-01.md`; Impeccable's own snapshot in `.impeccable/critique/` |
| D, `web-design-guidelines` | `design/WEB_GUIDELINES_REVIEW_DELIVERY.md` (0 high, 11 medium and 15 low findings; every medium fixed) |
| E, `webapp-testing` | The screenshots and results above; fixes: the words of a list with a package left behind ("1 package could not be collected"); the blank rows at the end of a full-page Notifications screenshot are the shared notice list's lazy rendering, not a layout problem (they render when scrolled into view) |

### Connecting the live backend

`migration/DELIVERY_MIGRATION_FOR_CODEX.md`: the prompt for Codex, the decisions already made, the page map, the
function map (every function of `src/delivery/api/delivery.ts` with its endpoint and source file, and the GAP list),
the rules the live backend enforces, the test tools, and the review and cutover plan (preview on port 18095).

See the [Delivery live preview record](../DELIVERY_UI_PREVIEW.md) for the local Spring setup, fixture references,
browser checks, and cutover status.

### Decisions recorded by this chat

- A pickup list is claimed only by the worker it is assigned to, by scanning its QR (the backend's Plan B, U-10);
  PROJECT_DETAILS 9.1 lets the first worker claim it. Recorded in the migration's GAP list.
- Close list releases waiting and "Vehicle full" packages onto a replacement list and keeps a package with a hold as a
  collection problem for the Warehouse.
- An address, a phone number and a proof picture appear only while the delivery is the worker's to handle (the
  workspace's rule); notes pass `hidePrivateValue`; saved filters keep only order and package codes.
- No "Mark as read" for Delivery notices: no endpoint and no agreed rule; the page says so.
- The camera decoder is the browser's `BarcodeDetector`, else ZXing (`@zxing/browser`, the current pages' library),
  loaded only when the camera window opens.

### Open points

- No Delivery request marks a notice as read (migration 4.6).
- PROJECT_DETAILS 9.1 (any worker may claim) and the backend's assigned lists (U-10) disagree; the pages follow the
  backend.
- The workspace does not name the worker a delivery was reassigned to, nor the time a package was collected, so the
  pages do not show them.
