# WholeSystemUI: the LMS pages of the Client, Warehouse Worker and Delivery Worker

One React app (React 19, TypeScript, Tailwind CSS 4, Vite, `react-router` with a `HashRouter`) that holds the
redesigned pages of the three LMS systems that are not Admin, plus the shared pages (log in, welcome, change
password). The design system is the master copy `GrandProject/AdminWebApp/design-system/lms-admin/MASTER.md`;
the fixed decisions are in `REDESIGN_BRIEF.md`. The app runs on a stand-in API with one shared sample world, so
every screen is filled with realistic data; the migration files in `migration/` say how Codex connects each
system to the live Spring Boot backend.

| System | Status | Section |
|---|---|---|
| Client (and the shared pages) | Finished, waiting for check | [Client](#client) |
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
| `src/sample/` | The one sample world: `seed.ts` (the AdminWebApp seed, unchanged rows), `clientWorld.ts` (delivery details, saved details, notifications, checkout windows), `warehouseWorld.ts` (returns, stock changes, worker notifications, picking commands), `deliveryWorld.ts` (proofs, Delivery Worker notices, saved Delivery changes), `changesWorld.ts` (the order statuses, package assignments and stock history of the changes of 2026-12-03), `fulfilment.ts` (the rules that the stand-ins of all roles share), `store.ts`, `types.ts` |
| `src/delivery/` | The Delivery Worker: `DeliveryFrame.tsx`, `pages/`, `components/` (Delivery-only parts), `api/` (the stand-in Delivery API and its test tools), `lib/` (words and counts, the pending change) |
| `src/warehouse/` | The Warehouse Worker: `WarehouseFrame.tsx`, `pages/`, `components/` (Warehouse-only parts), `api/` (the Warehouse API with its stand-in, the live adapter and the test tools), `lib/` (words, the pending change, one request of a window) |
| `src/client/` | The Client: `ClientFrame.tsx`, `pages/`, `components/` (Client-only parts), `api/` (the Client API with its stand-in, the live adapter and the test tools), `lib/` (order words and the journey) |
| `tests/` | `roles.py` (page lists and sample accounts per role), `flows_client.py`, `flows_warehouse.py`, `flows_delivery.py`, `wire_client.py` (the live Client pages against answers in the backend's wire format), `fulfilment_rules.mjs` (the shared rules), `screenshots.py`, `states.py`, `a11y_scan.py` |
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
returns, stock changes, notifications to warehouse workers and the saved changes, without changing what the Client pages show.
`deliveryWorld.ts` adds the proof saved with every delivered attempt (a signature, a photo or both), the notices to Delivery
Workers, the summaries kept after the retention period, the saved results of Delivery changes and the last proof retention
check, without changing what the Client and Warehouse pages show.

---

## Client

The Client pages: a calm, warm and motivating ordering and tracking app, phone first. The changes of 2026-12-03
(`GrandProject/WholeSystemUI/changes/CHANGE_PLAN.md`) made payments testable, brought the new order statuses, and replaced the client's
requests after a failed delivery: the package goes out again by itself, and the client can correct where it goes.

### Sample accounts (test mode)

Every account uses the password `Linen7Route` unless the line says otherwise.

| Account | What it shows |
|---|---|
| `client_0461` | The main account: an order to pay (`ORD-10260`), one out for delivery (`ORD-10247`), delivered orders, a cancelled order whose refund failed (`ORD-10225`), 2 unread notifications |
| `client_0473` | A payment that was left open, with its items held (`ORD-10263`) |
| `client_0453` | An order that was refunded and can be paid again (`ORD-10222`) |
| `client_0479` | A failed delivery: the package goes back to the warehouse (`ORD-10245`) |
| `client_0462` | A package that will be delivered again (`ORD-10234`), an order delivered at the second attempt (`ORD-10233`) |
| `client_0459` | A returned package that was damaged (`ORD-10229`) |
| `client_0456` | An order that the warehouse could not prepare (`ORD-10254`) |
| `client_0450`, `client_0455` | A cancelled order whose refund was requested (`ORD-10206`, `ORD-10227`) |
| `client_0466` | No saved delivery details |
| `client_0476` | Temporary password `Rb4t-Lc8n-Vw2p`: must choose its own password first |
| `wh_picker_02` | The Warehouse pages ([Warehouse Worker](#warehouse-worker)) |
| `dl_driver_01` | The Delivery pages ([Delivery Worker](#delivery-worker)) |

### Pages

| Page | Address | Kind (MASTER 11) | What it does |
|---|---|---|---|
| Overview | `#/client/overview` | Start page | "Needs you" (orders to pay), "In progress" with each order's progress or with what happens to it, latest notifications, counts of all orders |
| My orders | `#/client/orders` | Work page | Every order, those that need you first; filter Need you, In progress, Delivered, Cancelled, All (in the address); 20 a page; the row's step (Pay for order, Check delivery details, Open) |
| Order | `#/client/orders/ORD-…` | Detail page | Journey of seven steps with a "Now:" line, "Pay for this order", the delivery details (first, with "Change delivery details", while the package is on its way back), items, payments and refunds, delivery attempts, tracking timeline, "Cancel order" while allowed |
| Pay for order | `#/client/orders/ORD-…/pay` | Form page | Starts a payment or continues the one that was left open (items held for 30 minutes, never past the deadline): the test payment window, or Stripe's own page; "Checking your payment…" |
| Place an order | `#/client/place-order` | Form page | Search and refresh products, a quantity per row checked against the available stock, delivery details filled in from the saved ones, the summary with the total, the problem list, one key per order, retry of a lost answer, "Start a different order", "Leave this order?", the stock-changed refusal, the result card with "Pay" |
| Notifications | `#/client/notifications` | List page | Newest first, 20 at a time with "Show more", mark one or all as read, a link to each order |
| Account settings | `#/client/account` | Form | Saved delivery details (save, clear by leaving empty, reload), account facts, Change password |
| Test tools | `#/client/test-tools` | Tools page | Test mode only: lose the next order's answer, sell out a product, let the deadline pass, move an order on, stop an order in the warehouse, record a failed delivery, bring the package back, set an order to any status as an Admin (also while you pay), confirm a refund |
| Log in, Welcome, Change password | `#/login`, `#/welcome`, `#/change-password` | Pages without the frame | Shared by the three roles |

### Checks

With the dev server running (`npm run dev`), from this folder (Python with `pip install playwright` and
`python -m playwright install chromium`; below 768 px the scripts behave like a touch phone):

```
node tests/fulfilment_rules.mjs              # the shared rules: 5,000 random steps of all roles
python tests/flows_client.py 390 844         # also 1440 900
python tests/screenshots.py client 390 844 test-output/client/screenshots/390   # also 768, 1024, 1440
python tests/states.py client 390 844 test-output/client/states/390             # also 1440 900
python tests/a11y_scan.py client 390 844                                        # also 1440 900
```

`tests/wire_client.py` checks the live pages without a backend: it answers in the backend's wire format. Run `npm run build:preview:client`
first. `tests/roles.py` holds the page list and sample accounts of each role. `LMS_UI_BASE` points the scripts at another address.

Results, decisions and open points: `GrandProject/WholeSystemUI/changes/handover/CLIENT_PAGES_HANDOVER.md`. Design records:
`design/DESIGN_PLAN_CLIENT.md`, `design/DESIGN_PLAN_CLIENT_CHANGES.md`, `design/critique/client/` and
`design/WEB_GUIDELINES_REVIEW_CLIENT.md`. The live preview of the Client pages alone: [Client UI preview](../docs/previews/CLIENT_UI_PREVIEW.md).

---

## Warehouse Worker

The Warehouse Worker pages: a calm, warm and motivating picking tool for a tablet or handheld scanner (768 to 1024 px), also usable on
a phone and a desktop. The changes of 2026-12-03 (`GrandProject/WholeSystemUI/changes/CHANGE_PLAN.md`) replaced the pickup lists, the
shortage reports and the return receipt: a packed package has a package ID and a Delivery Worker who collects it, picking can be
cancelled, a returned package is checked, and stock has its history.

### Sample accounts (test mode)

Every account uses the password `Linen7Route` unless the line says otherwise.

| Account | What it shows |
|---|---|
| `wh_picker_02` | The main account: three picking tasks in progress (`ORD-10261` with 1 of 4 picked and its scan story; `ORD-10244` and `ORD-10256` with an Admin's shortage case), three packages ready for pickup, two returns to check, one product with a shortfall, 3 unread notifications |
| `wh_picker_04` | No task in progress: start one from the four available orders |
| `wh_picker_03` | Temporary password `Kd7p-Wm3x-Qh9t`: must choose its own password first |
| `wh_picker_01` | Locked after 5 wrong passwords (until 09:26 sample time): the log in refusal |

Orders to look at: `ORD-10234` (Ready for redelivery), `ORD-10245` and `ORD-10252` (Awaiting Warehouse), `ORD-10229` (Return damaged),
`ORD-10254` (Picking failed after packing), `ORD-10258` (Picking failed before picking), `ORD-10248` (picked by somebody else).

### Pages

| Page | Address | Kind (MASTER 11) | What it does |
|---|---|---|---|
| Overview | `#/warehouse/overview` | Start page | Current picking task with "Continue picking" (the one main step), Work to do, Today, Shortfall and Low stock |
| My orders | `#/warehouse/tasks` | Work page | Current picking task, the tasks in progress, packed today |
| Available orders | `#/warehouse/available` | Work page | Paid orders nobody started, oldest first, "Start picking" |
| Picking task | `#/warehouse/tasks/ORD-…` | Detail page with the scan box | Progress count, next item, scan box, Confirm packing, Reverse pick, last scans, the lost-answer retry, order QR, Cancel picking. After packing: the package label and what happened since |
| Ready for pickup | `#/warehouse/ready-for-pickup` | List page | Packages that wait for collection, the longest wait first, with their Delivery Worker |
| Packing and pickup | `#/warehouse/ready-for-pickup/ORD-…`, `#/warehouse/history/ORD-…/packing` | Detail page | The same packed view, read by any Warehouse Worker until the order is delivered or cancelled |
| Returns | `#/warehouse/returns` | Work page | Returns to check, and those checked in the last 7 days with their result |
| Check return | `#/warehouse/returns/{id}` | Form page | Scan the package or type its package ID, count the good and broken units; the missing ones are worked out |
| Stock | `#/warehouse/stock` | List page with windows | Physical, reserved and available stock, search and filters; restock, count and broken items |
| Product stock | `#/warehouse/stock/SKU-…` | Detail page | The stock as a sum, the same three changes, the last 20 stock movements |
| Notifications | `#/warehouse/notifications` | List page | Messages for the worker, and the new orders of the last 7 days |
| All orders history | `#/warehouse/history` | List page | Search or scan an order reference, status filter |
| Order | `#/warehouse/history/ORD-…` | Detail page | Journey, items, activity, order QR, "View packing and pickup" |
| Scan log | `#/warehouse/scan-log` | List page | Activity today and scan errors |
| Test tools | `#/warehouse/test-tools` | Tools page | Test mode only: pay an order, lose the next answer, reassign a task, set an order to any status as an Admin, collect and hand back a package as its Delivery Worker, send the Delivery Workers home |
| Log in, Welcome, Change password | `#/login`, `#/welcome`, `#/change-password` | Pages without the frame | Shared by the three roles |

### Checks

```
node tests/fulfilment_rules.mjs              # the shared rules: 5,000 random steps of all roles
python tests/flows_warehouse.py 1440 900     # also 390 844
python tests/screenshots.py warehouse 1440 900 test-output/warehouse/screenshots/1440   # also 390
python tests/states.py warehouse 1440 900 test-output/warehouse/states/1440             # also 390
python tests/a11y_scan.py warehouse 390 844                                             # also 1440 900
```

Run `python tests/flows_warehouse_live.py` from `WholeSystemUI` against [Changes Preview](../docs/previews/CHANGES_PREVIEW.md). This run creates local test fixtures and verifies that the worker assigned at packing collects the package by ID in Delivery. Set `LMS_PREVIEW_URL` and `LMS_CHANGES_TEST_PROJECT` together if you run a separate Changes Preview test stack.

Results, decisions and open points: `GrandProject/WholeSystemUI/changes/handover/WAREHOUSE_PAGES_HANDOVER.md`. Design records:
`design/DESIGN_PLAN_WAREHOUSE_CHANGES.md`, `design/critique/warehouse/` and `design/WEB_GUIDELINES_REVIEW_WAREHOUSE.md`.

## Delivery Worker

The Delivery Worker pages: a calm, warm and motivating tool for a phone on the move (390 px), also usable on a tablet and a desktop. The
changes of 2026-12-03 (`GrandProject/WholeSystemUI/changes/CHANGE_PLAN.md`) replaced the pickup lists: each packed package is assigned to a
Delivery Worker, who collects it by its package ID or QR and hands it back when it was not delivered. The number on the box names a package
on every page.

### Sample accounts (test mode)

Every account uses the password `Linen7Route`.

| Account | What it shows |
|---|---|
| `dl_driver_01` | The main account: package 236 to collect, three deliveries on the way (222, 232 with a photo already saved, 234), one to start (233), one that an Admin moved to another worker (226), eleven finished returns |
| `dl_driver_04` | Two packages to collect (221 is a redelivery, 224), one on the way (228), one to start (229), one to bring back (230) |
| `dl_driver_03` | Two on the way (223, 225), one to start (227), one to bring back (235), and a notice about a package that no longer waits |
| `dl_driver_02` | Banned: the log in is refused |

"Bring it back: the order was cancelled" has no sample order. The test tool "Set an order to any status as an Admin" makes one.

### Pages

| Page | Address | Kind (MASTER 11) | What it does |
|---|---|---|---|
| Overview | `#/delivery/overview` | Start page | The one next step of the round with its main button, Work to do, Today, the packages with you, Reviews |
| Collect | `#/delivery/collect` | Work page with the scan box | The packages that wait for you at the warehouse, "1 of 3 packages collected", the camera, the typed package ID, a refusal for each wrong package, the lost-answer retry. The old addresses of the pickup lists lead here |
| My deliveries | `#/delivery/deliveries` | Work page | Every package to deliver: search, filters, filters saved on the device, the address with "Call", Record outcome, Start delivery, Hand back |
| Package | `#/delivery/deliveries/ORD-…` | Detail page | Its next step, the delivery details while it is yours, where it stands, saved proof, attempts and returns |
| Record outcome | `#/delivery/deliveries/ORD-…/outcome` | Form page | Delivered with a signature or a photo, or failed with its reason |
| Returns | `#/delivery/returns` | Work page | The packages that go back to the warehouse (to hand back, then Awaiting Warehouse), and the finished returns with their result |
| Attempt history | `#/delivery/history` | List page | Every attempt with its proof, search, the Outcome and Proof filters, retained summaries |
| Notifications | `#/delivery/notifications` | List page | Notices with the way to their work, "Unread only", and Reviews (deliveries that failed more than once) |
| Decisions and integrations | `#/delivery/integrations` | Reference page | Team integrations, private proof storage, Delivery settings, the Plan B decisions |
| Test tools | `#/delivery/test-tools` | Tools page | Test mode only: pack an order for me, move a package to another worker, show the labels, lose the next answer, set an order to any status as an Admin (also during my next action), check a return as the Warehouse, run the retention check, retain an attempt |
| Log in, Welcome, Change password | `#/login`, `#/welcome`, `#/change-password` | Pages without the frame | Shared by the three roles |

### Checks

```
node tests/fulfilment_rules.mjs              # the shared rules: 5,000 random steps of all roles
python tests/flows_delivery.py 390 844       # also 1440 900
python tests/screenshots.py delivery 390 844 test-output/delivery/screenshots/390   # also 768, 1024, 1440
python tests/states.py delivery 390 844 test-output/delivery/states/390             # also 1440 900
python tests/a11y_scan.py delivery 390 844                                          # also 1440 900
```

Run `python tests/flows_delivery_live.py` against Changes Preview with disposable orders and accounts. Supply `LMS_DELIVERY_PREVIEW_DRIVER`, `LMS_DELIVERY_PREVIEW_OTHER_DRIVER` and `LMS_DELIVERY_PREVIEW_ADMIN` credentials with `_USERNAME` and `_PASSWORD` suffixes. The first driver needs two packages to collect and two collected packages to start. The second driver needs at least one package to collect, or two for `--with-camera` (requires Python `qrcode`). Use `--visual-only` for screenshots and layout checks without changing the orders. That run needs a pending collection and an active delivery for the selected driver.

Results, decisions and open points: `GrandProject/WholeSystemUI/changes/handover/DELIVERY_PAGES_HANDOVER.md`. Design records:
`design/DESIGN_PLAN_DELIVERY_CHANGES.md`, `design/critique/delivery/` and `design/WEB_GUIDELINES_REVIEW_DELIVERY.md`.
