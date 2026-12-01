# Design plan: LMS Warehouse Worker pages (Step B)

Written 2026-11-23 with the `frontend-design` skill, inside the LMS design system
(`GrandProject/AdminWebApp/design-system/lms-admin/MASTER.md` v2.0). No token, font, colour, radius, shadow or
motion is new; every new part, word and rule is in MASTER Section 19.3 (Warehouse Worker).

Brief: calm, warm and motivating; every number and every small text highly readable.

## 1. Subject, audience, job

- **Subject:** the warehouse of a homeware and stationery shop (the LMS sample world: linen notebooks, gel pens,
  stoneware mugs, candle jars). Orders arrive paid; a picker walks the shelves with a tablet or a handheld
  scanner, scans each unit, confirms packing, puts the package on a pickup list for a Delivery Worker, and
  later checks the packages that come back.
- **Audience:** Warehouse Workers standing at a shelf or a packing table, one hand holding goods, looking at a
  768 to 1024 px screen from arm's length (MASTER 9.3); sometimes a desktop at the packing desk.
- **Primary job of the role:** know the next unit to pick and see the count go up, without reading more than
  one line; finish an order only when every line matches; never lose a scan.

## 2. Token system (taken from MASTER, named for this plan)

| Name in this plan | Token | Hex | Role on the Warehouse pages |
|---|---|---|---|
| Linen desk | `paper` | `#F3F2ED` | Page background |
| Shelf slip | `surface` | `#FFFFFF` | Cards, tables, windows, the scan box field |
| Warm ink | `ink` | `#24201C` | Every count, every code, every title |
| Teal | `teal` | `#0F6E66` | The one main button (Confirm packing, Create list, Confirm receipt), links, focus |
| Evergreen | `evergreen` | `#173A36` | The frame (menu, Today block) |
| Apricot | `apricot-fill` / `apricot-tint` | `#B5651D` / `#FCEBD8` | Picking progress, today's count, menu counters |

Type: Atkinson Hyperlegible Next for everything; Atkinson Hyperlegible Mono only inside the scan box field and
for raw QR codes (`PL-…`), where a 0 and an O must never be confused. Hierarchy by size and weight
(MASTER 5.1); the progress count uses `text-big-number` (34/40, 28/32 on cards). Every count, quantity and
time is tabular and right-aligned in tables.

Alignment: everything starts at the left edge of the work area. Counts align right in their column. Only the
empty states, the All clear and the QR label are centred.

## 3. Principles of the Warehouse pages

1. **The count is the hero.** On the picking task the memorable element is the progress count: "3 of 5"
   large and tabular, "units picked" beside it, the apricot bar under it, "2 still to pick" under that. It is
   the one bold thing; the rest is quiet slips on linen.
2. **The scanner never waits for the page.** The scan field stays enabled and focused; Enter checks; codes
   arriving during a check wait in a queue; each answer is one line that names the product and the progress.
3. **Packing is a deliberate act.** The last scan only says "confirm packing next"; "Confirm packing" is the
   page's one main button and opens a window that lists what changes and that the counts lock.
4. **Work first, in the order of the flow.** The menu's "Work to do" follows the order's life: My orders,
   Available orders, Pickup lists, Returns, Notifications. Each counter is real work waiting.
5. **Honest about what is not live yet.** Agreed functions without a live endpoint work in the stand-in and show
   a blocked button with its reason on the live backend (MASTER 19.3).
6. **Calm motion.** Only state changes move: the bar fills, the scanned line fades from pale green, windows and
   toasts. No entrance effects.

## 4. Pages

### 4.1 Overview (start page, `#/warehouse/overview`)

Job: what waits for the worker, today's progress, and the one next step. Main button: "Continue picking
ORD-…" for the worker's oldest task in progress, or "Start picking ORD-…" for the oldest available order when the
worker has none (a link that looks like a button; one per page).

```
┌ Overview ──────────────────────────────────── Last loaded 09:14 [Refresh] ┐
│ 2 orders in progress, 6 ready for picking.                                │
├───────────────────────────────────────┬──────────────────────────────────┤
│ Work to do                            │ Today (apricot band)             │
│ [▣] My orders          in progress  2 [Open] │  1 packed                  │
│ [▣] Available orders   ready        6 [Open] │  1 of 3 orders packed, ... │
│ [▣] Pickup lists       to list      2 [Open] │  ████░░░░░░                │
│ [▣] Returns            to receive   2 [Open] │  09:02 Packed ORD-…        │
│ [▣] Notifications      unread       2 [Open] ├──────────────────────────┤
│ Also check: Low stock 7 · Collection problems 1 · Open shortage cases 2  │ Current picking task  │
│                                       │  ORD-10249  1 of 4  ███░░░░      │
│                                       │  Next: SKU-1002 Gel pens…        │
│                                       │  [Continue picking ORD-10249]    │
├───────────────────────────────────────┴──────────────────────────────────┤
│ Keep an eye on: Low stock (number lines, each a link to Stock)            │
└──────────────────────────────────────────────────────────────────────────┘
```

Below 1024 px one column: the current task first (the next action), then Work to do, Today, Low stock.

### 4.2 My orders (work page, `#/warehouse/tasks`)

Job: continue the worker's own tasks. Card "Current picking task" (the oldest assigned task: progress count,
next item, "Continue picking" main), card "In progress" (work table: Order, Placed, Picked "1 of 4" with a
slim bar, Next item, Status, "Continue picking ORD-…"), card "Packed today" (from the activity rows: time,
order, link to the order). Empty: All clear "No picking task is in progress." with "Open available orders".

### 4.3 Available orders (work page, `#/warehouse/available`)

Job: take the oldest paid order. Card "Ready for picking" with its count and a strip note "The first accepted
scan makes the order yours. The oldest orders are first." Work table: Order (bold, sub "Placed … , 2 hours
ago"), Units, Status, "Start picking order ORD-…" (small secondary link). Pager of 20; the server's row limit
note. Empty: All clear "No order waits for picking."

### 4.4 Picking task (detail page, `#/warehouse/tasks/ORD-…`)

Job: scan every unit, then confirm packing. Back link to My orders or Available orders. Title "Picking task
ORD-10249" with the order badge; count line "4 units in 3 items, placed 2026-11-12 08:40". A reassigned task
shows the information message first.

```
768-1279 px (one column)                         1280 px and more
┌ Scan items ─────────────────────────────┐      ┌ Scan items ──────────────┐ ┌ Packing ───────────┐
│  3 of 5  units picked                   │      │ 3 of 5 units picked      │ │ [Confirm packing]  │
│  ███████████████░░░░░░░░░               │      │ ██████████░░░░           │ │ Pick all 5 units   │
│  2 still to pick                        │      │ Product code [____][Chk] │ │ first. 2 still...  │
│  Product code                           │      │ ✓ Picked 1 unit of …     │ │ [Report shortage]  │
│  [ SKU-1002_______________ ] [Check code]│      │ Last scans (5)          │ │ [Show order QR]    │
│  Scan the QR code on the product, …     │      ├ Items to pick 3 ─────────┤ │ Package label …    │
│  ✓ Picked 1 unit of SKU-1002 … 2 of 3   │      │ SKU  Ordered Picked Left │ │ Pickup list …      │
│  Last scans: 09:14 SKU-1002 Accepted …  │      └──────────────────────────┘ └────────────────────┘
├ Items to pick 3 ────────────────────────┤
│ card: SKU-1001 Linen notebook  Ordered 2 Picked 2 of 2  All picked ✓   [Reverse pick] │
├ Packing ────────────────────────────────┤
│ [Confirm packing] (blocked) "Pick all 5 units first. 2 still to pick."                │
│ [Report shortage] [Show order QR]                                                       │
│ Shortage case 10 (part) Open, 1 of SKU-1002 …                                          │
│ after packing: Package label PKG-10249 [Show package QR]; Pickup list [Create list]    │
└─────────────────────────────────────────┘
```

Windows: "Reverse picks of SKU-1001" (picked quantity after the reversal, reason; confirm "Reverse 1 pick"),
"Confirm packing of order ORD-10249?" (facts that change; confirm "Confirm packing"), "Report shortage on
order ORD-10249" (product, units, what is wrong, note), "Resolve shortage case 8?" and the QR windows.

### 4.5 Pickup lists (work page, `#/warehouse/pickup-lists`)

Job: put packed packages on a list a Delivery Worker can claim, and settle collection problems. Card
"Ready for a list" (tick box per package, "Choose all", main "Create list of 2 packages" in the header); card
"Collection problems" (rows with the reason and the two decisions "Release for a new list" and "Report
shortage"); card "Lists" with a segmented filter (Open, Claimed, Closed today, All): List, Packages, Collected
"1 of 2", Status, "Open list 7".

### 4.6 Pickup list (detail page, `#/warehouse/pickup-lists/:id`)

Back to pickup lists; title "Pickup list 7" with its badge; facts (created by, created, claimed by); the QR label
large beside the facts from 1024 px with "Print label"; the packages table with each outcome badge and time.

### 4.7 Returns (work page, `#/warehouse/returns`)

Card "To receive" (Package, Order, Kind "Failed delivery" or "Before delivery", Reported by and time, Reason,
"Receive return of PKG-…"); card "Received in the last 7 days" (outcome, Discrepancy flag). Empty: All clear.

### 4.8 Receive return (form page, `#/warehouse/returns/:id`)

Scan box "Package code" first, then the cards Contents and Outer packaging, the summary card with the one main
button "Confirm receipt" beside them from 1024 px and under them below.

### 4.9 Notifications (list page, `#/warehouse/notifications`)

Card "From Admins" (the notice list with "Mark as read" and "Mark all as read"), then card "New orders" (the
last 7 days: Received, Order, Units, Status, Start picking / Continue picking / Open order).

### 4.10 Stock (list page, `#/warehouse/stock`)

Header count "128 products, 7 low stock". Filter bar: search by SKU or name, a segmented filter (All, Low
stock, Shortfall), Clear. List table: Product (SKU bold, name), Physical, Reserved, Available (bold), Low-stock
level, flags, Actions ("Record restock", "Record count" as two small buttons on the row). Windows "Record
restock for SKU-1001" (units received, note) and "Record count for SKU-1001" (counted units, reason; a warning
line when the count is under the reserved units). Pager of 20; filters in the address.

### 4.11 All orders history (list page, `#/warehouse/history`) and Order (`#/warehouse/history/ORD-…`)

Filter bar: "Order reference" search that also takes a scan, a Status select of the statuses present, Clear.
Table: Order, Placed, Units, Picked, Status, "Open order ORD-…". The Order page: journey of the warehouse
steps with a "Now:" line, items table (SKU, Product, Ordered, Picked), Order activity timeline, "Show order QR",
"Start picking" or "Continue picking" or "Open packing and pickup".

### 4.12 Scan log (list page, `#/warehouse/scan-log`)

Card "Current picking task" (as on My orders), card "Activity today" (Time, Order, Event badge, Details;
newest first), card "Scan errors" (the refused scans; unknown codes and digit runs hidden).

### 4.13 Test tools (`#/warehouse/test-tools`, test mode only)

Stage list and tool cards as on the Client's page: make paid orders ready for picking, let the next picking
answer get lost, decide a shortage case as an Admin, reassign a task to me as an Admin, claim and collect a
list as a Delivery Worker, record a collection problem, report a return, send an Admin notification.

## 5. Questions of MASTER 2.3, answered per page

| Page | One job and main button | What waits comes first | Dangerous actions | Table or cards at 768-1279 | Phone first screen |
|---|---|---|---|---|---|
| Overview | Next task; "Continue picking ORD-…" | Current task, then Work to do | none | number lines | current task |
| My orders | Continue; "Continue picking" in the current task card | current task | none | cards | current task |
| Available orders | Take the oldest; none (row links) | oldest first | none | cards | first rows |
| Picking task | Scan, then "Confirm packing" | scan box | Confirm packing (locks counts: confirm window) | cards | progress + scan |
| Pickup lists | "Create list of N packages" | ready packages | Release (confirm) | cards | ready packages |
| Pickup list | read; "Print label" secondary | QR | none | table | QR |
| Returns | none (row links) | to receive | none | cards | first rows |
| Receive return | "Confirm receipt" | package code | none (a check, confirm on discrepancy) | rows as cards | scan box |
| Notifications | none | unread Admin notices | none | list | notices |
| Stock | none (row windows) | low stock filter count | Record count (replaces stock: confirm lines) | table | search |
| All orders history, Order | none | - | none | table | filter |
| Scan log | none | current task | none | cards | current task |

## 6. Review of the plan against the brief

Worked through "a warehouse picking app" as a generic prompt: it lands on a dark dashboard with a neon scan
accent, a big camera viewfinder and a grid of KPI tiles. The plan above was checked against that and against
the brief, and these parts were revised:

1. **KPI tiles on the Overview** (first draft: four tiles "Picked today", "Packed", "Ready", "Returns"). Replaced
   by the MASTER queue panel and one Today band, because tiles are the generic default, MASTER 9.2 allows
   tiles three abreast only from 1280 px, and every count must be a link to its work.
2. **A camera viewfinder in the scan box** (first draft: a framed square with corner marks). Removed: the role's
   scanners type the code (a keyboard wedge), the backend compares text, and a fake viewfinder would promise a
   camera that does not exist. The field itself is the scan target: 48 px, mono, its label above.
3. **A coloured strip on the current task card** (first draft: an apricot left edge). Removed: MASTER 16 forbids
   coloured stripes; the apricot lives in the progress bar only.
4. **Per-line mini bars in the items table.** Replaced by "1 of 2" and "All picked" with a tick: eight thin bars
   in a table compete with the one hero count, and words read better at arm's length.
5. **Warm-up copy** ("Great job, 3 to go"). Replaced by counts that state facts ("2 still to pick", "All units
   picked: confirm packing next"), in the MASTER voice (encouraging, never cheesy).

What stays distinct: the count as the hero of the task page; the queue-and-Today start page shared with Admin;
the scan box that never makes a scanner wait.

## 7. Applied

Every page of Section 4 is built in `src/warehouse/pages/` from this plan; the changes made after Step C and
Step D are recorded in `design/critique/warehouse/` and `design/WEB_GUIDELINES_REVIEW_WAREHOUSE.md`.
