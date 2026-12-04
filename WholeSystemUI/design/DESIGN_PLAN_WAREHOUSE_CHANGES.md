# Design plan: the changed Warehouse pages (Step B, change round of 2026-12-03)

Written with the `frontend-design` skill, inside the LMS design system
(`GrandProject/AdminWebApp/design-system/lms-admin/MASTER.md`). No token, font, size, colour, radius, shadow or motion is
new. Every new part, word and rule is in MASTER Section 19.3, under "Changes of 2026-12-03". The first plan of these pages,
`DESIGN_PLAN_WAREHOUSE.md`, stays valid for everything that this file does not change.

**Brief:** calm, warm and motivating, with every number and every small text highly readable.

## 1. Subject, audience, job

- **Subject:** the packing table and the pickup shelf of a homeware and stationery shop. A packed box gets a label with a
  number. A Delivery Worker finds that number on the shelf and takes the box. Some boxes come back, sometimes with a chipped
  mug inside.
- **Audience:** Warehouse Workers who stand, hold goods in one hand and read a 768 to 1024 px screen from arm's length.
- **Jobs that are new:** label a box and know who collects it; stop an order when items are broken or missing; count what is
  good and what is broken in a returned box; keep the stock numbers true.

## 2. Tokens (from MASTER, named for this plan)

| Name in this plan | Token | Hex | Role on the changed pages |
|---|---|---|---|
| Linen desk | `paper` | `#F3F2ED` | Page background |
| Slip | `surface` | `#FFFFFF` | Cards, and the package label itself |
| Warm ink | `ink` | `#24201C` | Package IDs, stock numbers, the edge of the label |
| Teal | `teal` | `#0F6E66` | The one main button (Print label, Confirm check), links, focus |
| Apricot | `apricot-fill` | `#B5651D` | Picking progress and the menu counters, as before |
| Red | `danger` | `#B42318` | Only Cancel picking: outline on the page, filled in its window |

**Type:** Atkinson Hyperlegible Next. The package ID and the three stock numbers use `text-big-number` (34/40, bold,
tabular). The QR text alone is in the mono font. **Alignment:** everything starts at the left edge; numbers stand right in
their column; only the label and the empty states are centred.

## 3. Principles

1. **The number on the box is the hero.** After packing, the page shows the label as it will be printed: the QR, the word
   "Package ID" and the number, large. That is the one bold thing of this round. It is what the packer sticks on the box and
   what the Delivery Worker reads from the shelf.
2. **Stock is a sum, so it is written as a sum.** "14 physical, minus 4 reserved, is 10 available". No chart, no gauge.
3. **Count what you see; the page does the arithmetic.** A returned box is counted as good and broken. Missing is worked out.
4. **Stopping is possible everywhere and easy nowhere.** Cancel picking has its own quiet card at the end, away from the main
   button, and asks for a reason before anything happens.
5. **Say who acts next.** Every end state names the next person: "dl_driver_01 collects it", "An Admin refunds and cancels the
   order".
6. **Calm motion.** Nothing new moves.

## 4. Pages

### 4.1 Picking task (`#/warehouse/tasks/ORD-…`)

**Being picked:** as before. The side card loses Report shortage and the pickup list. It holds "Show order QR" and, under a
line, "Cancel picking" with one sentence on when to use it. An open shortage case that an Admin still has keeps its notice.

**Packed:**

```
390 px (one column)                     1280 px and more
┌ Package label ───────────────┐        ┌ Package label ───────────────────────┐ ┌ Next order ──────────┐
│  ┌────────────────────────┐  │        │ ┌───────────────┐  Collected by      │ │ Continue picking     │
│  │         [ QR ]         │  │        │ │    [ QR ]     │  dl_driver_01      │ │ ORD-10261            │
│  │       Package ID       │  │        │ │  Package ID   │  since 09:31       │ └──────────────────────┘
│  │          238           │  │        │ │     238       │                    │ ┌ If items are broken ─┐
│  │   Order ORD-10251      │  │        │ │ Order ORD-…   │  [Print label]     │ │ or missing           │
│  │      PKG-10251         │  │        │ │ PKG-10251     │  [Show order QR]   │ │ [Cancel picking]     │
│  └────────────────────────┘  │        │ └───────────────┘                    │ └──────────────────────┘
│  Delivery Worker             │        ├ Packing and pickup ──────────────────┤
│  dl_driver_01, since 09:31   │        │ 09:31 Packed by you                  │
│  [Print label]               │        │ 09:31 Assigned to dl_driver_01       │
├ Next order ──────────────────┤        ├ Items 3 ─────────────────────────────┤
├ Packing and pickup ──────────┤        │ SKU-1117  Linen napkins …   2 packed │
├ Items 3 ─────────────────────┤        └──────────────────────────────────────┘
├ Cancel picking ──────────────┤
└──────────────────────────────┘
```

Main button: "Print label", while the package waits at the warehouse. Later there is none: the page is only read.

**Picking failed:** the first card says who cancelled, when, why, and which units are broken or missing, and that an Admin
refunds and cancels the order. The package and the items follow.

**Windows:** "Cancel picking of order ORD-10251?" (wide, red confirm button, "Close"): reason, one quantity field per item,
note, what changes.

### 4.2 Packing and pickup (opened from All orders history or Ready for pickup)

The packed view of 4.1, with the way back to the list it came from. It works for every Warehouse Worker from Ready for
pickup until the order is Delivered or Cancelled. Cancel picking shows only where the server allows it.

### 4.3 Ready for pickup (list page, `#/warehouse/ready-for-pickup`)

Job: see which boxes must still stand on the pickup shelf, and who takes them. No action.

```
Ready for pickup                                                            [Refresh]
3 packages wait for collection.
┌ Packages 3 ───────────────────────────────────────────────────────────────────────┐
│ (All 3) (Ready for pickup 2) (Ready for redelivery 1)                             │
│ Package ID   Order        Delivery Worker              Waiting since     Units    │
│ 224          ORD-10238    dl_driver_04                 07:50, 1 hour         3    │
│ 236          ORD-10255    Waiting for a Delivery Worker 08:30, 44 minutes    6    │
└───────────────────────────────────────────────────────────────────────────────────┘
```

On a phone each card starts with the package ID in the size of a card title.

### 4.4 Returns (work page) and Check return (form page, `#/warehouse/returns/26`)

Returns: "To check" first (package ID, order, who handed it back and why, "Check return"), then "Checked in the last 7 days"
with the result as the badge.

```
Check return of package 235
Order ORD-10252, handed back by dl_driver_03 at 09:02.
┌ Package ──────────────────────────────────────┐ ┌ Result ────────────────────────┐
│ “The box corner was crushed in the van.”      │ │ Good 3   Broken 1   Missing 0  │
│ Package ID or QR [ 235          ] [Check code]│ │ The order becomes Return       │
├ Items 3 ──────────────────────────────────────┤ │ damaged. An Admin refunds and  │
│ SKU-1062 Linen napkins        Good   Broken   │ │ cancels it.                    │
│ 2 in the package              [ 1 ]  [ 1 ]    │ │ [Confirm check]                │
│ SKU-1110 Pencil set           Good   Broken   │ └────────────────────────────────┘
│ 2 in the package, all good    [ 2 ]  [   ]    │
└───────────────────────────────────────────────┘
```

"Good" starts empty and must be counted. "Broken" may stay empty. Enter goes to the next field.

### 4.5 Stock (list page) and Product stock (detail page, `#/warehouse/stock/SKU-1018`)

The list keeps its filters and its Actions menu, which gains "Record broken items". The SKU opens the product:

```
SKU-1018  [Low stock]          [Record restock] [Record count] [Record broken items]
Soy candle, fig, 220 g
┌ Stock now ────────────────────────────────────┐
│    14      minus      4      is     10        │
│ physical           reserved       available   │
├ Stock history 8 ──────────────────────────────┤
│ 2026-11-12 07:15  Restock, 12 units   2 to 14 │
│ wh_picker_02      “Replacement candle jars …” │
└───────────────────────────────────────────────┘
```

### 4.6 Overview, menu, Order, Notifications, Scan log, Test tools

- **Overview:** "Work to do" has Ready for pickup, Returns and Stock in place of Pickup lists. Products with a shortfall are
  named in a card of their own ("SKU-1041 Desk lamp, 2 short"), above Low stock.
- **Order:** the journey knows the three new statuses. "View packing and pickup" is the main link where the server allows it.
- **Notifications:** "For you" holds the Admin's messages and the returns on their way.
- **Test tools:** a Delivery Worker collects or hands back; an Admin sets an order to any status; nobody delivers today.

## 5. Questions of MASTER 2.3, for the new pages

| Page | One job and main button | Waits first | Dangerous | Table or cards at 768 to 1279 px | Phone first screen |
|---|---|---|---|---|---|
| Picking task, packed | Label the box: "Print label" | the label | Cancel picking | cards | label with the package ID |
| Picking task, failed | Read why; none | the reason | none | cards | the reason |
| Ready for pickup | Read; none | oldest first | none | cards | package IDs |
| Returns | Check the next return; none (row links) | to check | none | cards | first return |
| Check return | "Confirm check" | the scan box | a damaged result asks again | rows | scan box |
| Stock | Find a product; none | shortfall, low stock filters | none | cards | search |
| Product stock | Keep the numbers true; none (three equal buttons) | the sum | none | table | the sum |

## 6. Review of the plan against the brief

I worked through the same request as a generic prompt ("a returns and inventory module for a warehouse app"). It lands on a
KPI row, a stock-level chart, coloured status rows and a three-step wizard for returns. I checked this plan against that and
against the brief, and changed these parts of my first draft:

1. **A KPI row on Stock** (physical, reserved, available, shortfall in four tiles) became the sum on the product page. Four
   tiles leave the reader to find out how the numbers belong together. The sum says it.
2. **A three-step wizard for the return check** became one page. The worker looks from the box to the screen and back; a step
   that hides the first counts makes them start again.
3. **Three number fields per item** (good, broken, missing) became two. Three numbers that must add up are arithmetic for
   somebody with a box in their arms.
4. **A red banner over a failed picking** became a normal card with a red badge. The work is stopped and nothing burns: an
   Admin takes over. Calm means the colour stays in the badge.
5. **A coloured chip for each Delivery Worker** on Ready for pickup went. No person gets a colour; the name is the fact.
6. **Plus and minus buttons beside the counts** went. MASTER wants words on every button, and the numeric keyboard with Enter
   is as quick.

What stays distinct: the label on the screen is the label on the box.

## 7. Applied

Built on 2026-12-04. These points differ from the plan, after the critique (`critique/warehouse/CRITIQUE_2026-12-04.md`):

- The packed view has one card "Package": the label, beside it who takes the package as the largest sentence, and the history. The plan
  had two cards.
- "Show order QR" stands on the picking task before packing and on the order's page, no longer beside the label: the print function prints
  the label alone.
- Opened from All orders history, packing and pickup is read only (plan 4.2). Cancel picking is on the task and on the view that Ready for
  pickup opens.
- Ready for pickup marks a second delivery with the flag Redelivery.
- "Next order" also says how many orders were packed today.
