# Design plan: the changed Admin pages (Step B, change round of 2026-12-03)

Written with the `frontend-design` skill, inside the LMS design system (`MASTER.md`). No token, font, size, colour, radius,
shadow or motion is new. Every new part, word and rule is in MASTER Section 19.1, under "Changes of 2026-12-03". The first plan of
these pages, `DESIGN_PLAN.md`, stays valid for everything that this file does not change.

**Brief:** calm, warm and motivating, with every number and every small text highly readable.

## 1. Subject, audience, job

- **Subject:** the desk of the person who keeps a homeware and stationery shop's parcels moving. Most orders never pass it. The ones
  that do are stuck: a mug is missing, a box came back broken, nobody drives today.
- **Audience:** Admins at a laptop, between other work, sometimes on a phone.
- **Jobs that are new:** put a stuck order wherever it belongs and know first what that does to the client's money, the stock and the
  workers; refund and cancel what cannot be delivered; see who has which package; read what the system reports.

## 2. Tokens (from MASTER, named for this plan)

| Name in this plan | Token | Hex | Role on the changed pages |
|---|---|---|---|
| Linen desk | `paper` | `#F3F2ED` | Page background |
| Slip | `surface` | `#FFFFFF` | Cards and windows |
| Warm ink | `ink` | `#24201C` | Package IDs, amounts, the consequences |
| Apricot | `apricot-tint`, `terracotta` | `#FCEBD8`, `#8A4310` | What waits for the Admin: the decision band, "1 needs you" |
| Teal | `teal` | `#0F6E66` | "Set to Ready for pickup", links |
| Red | `danger` | `#B42318` | Only where money goes back or an order ends |

**Type:** Atkinson Hyperlegible Next. A package ID is bold and tabular; on the order page it is the largest value of its card (22/28). **Alignment:**
left, always. Numbers of tables to the right. Only empty states are centred.

## 3. Principles

1. **The consequence is the content.** The status window is read, not filled in. What changes for the client, the stock and the workers is its
   largest block, in whole sentences from the server, with money in bold. This is the one bold thing of the round.
2. **The order shows its move.** The window opens with the two stops of the route: the badge it has, an arrow, the badge it gets.
3. **What waits stands first, once.** One apricot band on the order page says what happened and holds the one decision. Everything else on the page
   stays quiet.
4. **Each queue has one home.** A counter in the menu leads to the page that lists exactly that work.
5. **Follow the status, not the history.** An order can go backwards. The journey shows where it is now, and the timeline shows how it got there.
6. **Old cases stay quiet.** Client requests and shortage cases that an order never had take no room.

## 4. Pages

### 4.1 Order page (`#/admin/orders/5`)

Main button: none while the order simply moves on. "Change status" is a secondary button beside the title.

```
1440 px
Back to orders
Order TEST-0004 [Picking failed]                                                        [Change status]
Client test_client_6, HKD 65.00
┌ apricot ─────────────────────────────────────────────────────────────────────────────────────────────┐
│ Picking failed                                                      [Pick again] [Refund and cancel] │
│ test_warehouse_7 cancelled picking on 2026-12-05 02:41: items missing. "One unit was missing."       │
│ 1 Test mug (TEST-MUG-4), missing                                                                     │
└──────────────────────────────────────────────────────────────────────────────────────────────────────┘
┌ Journey ─────────────────────────────────────────────────────────────────────────────────────────────┐
│  ✓ Placed ─── ✓ Paid ─── ✗ Picking ┄┄ ○ Packed ┄┄ ○ Shipped ┄┄ ○ Out for delivery ┄┄ ○ Delivered     │
│ Now: Picking failed. The client is refunded when you cancel the order.                               │
└──────────────────────────────────────────────────────────────────────────────────────────────────────┘
┌ Order ───────────────┐ ┌ Items 2 ────────────────┐
┌ Payment ─────────────┐ ┌ Refund ─────────────────┐     "Paid: recorded by an Admin" under its badge
┌ Delivery ────────────────────────────────────────────────────────────────────────────────────────────┐
│ Package ID   Where it is    Assigned Delivery Worker              Held by                            │
│ 118          [Warehouse]    dl_driver_01, since 2026-12-05 09:10  -          [Change Delivery Worker]│
└──────────────────────────────────────────────────────────────────────────────────────────────────────┘
┌ Picking ─ Broken or missing items ─ Timeline ────────────────────────────────────────────────────────┐
```

390 px: one column. The band's button is full width under its words; the journey stands from top to bottom.

### 4.2 Change status (window, 640 px wide)

```
┌ Change the status of order TEST-0006 ──────────────────┐
│ [Shipped]  →  [Cancelled]                              │
│ New status                                             │
│ [ Cancelled                                        v ] │   Payment · Warehouse · Delivery · Finished as groups
│ ┌ What this changes ─────────────────────────────────┐ │
│ │ → The client is refunded HKD 65.00 in full.        │ │   bold
│ │ → test_delivery_12 is asked to bring package 2 …   │ │
│ └────────────────────────────────────────────────────┘ │
│ Reason                                                 │
│ [                                                    ] │
│                          [Close]  [Refund and cancel]  │
└────────────────────────────────────────────────────────┘
```

With a worker (Picking, Shipped, Out for delivery, Delivery failed, Awaiting Warehouse) one more select stands under the status. "What this
changes" keeps its height while it is worked out again.

### 4.3 Orders

The filter has thirteen statuses in route order. The search also takes a package ID. New column "Delivery Worker": the name, or the flag "Waiting for a
Delivery Worker". Under it stands the package ID. The refund became a line under the payment, so the table still fits. The flag "Needs you" stands beside the order.

### 4.4 Dashboard

"Work to do" follows the route, so the list reads like the round: Picking failed, Shortage cases, Waiting for a Delivery Worker, Return damaged, Refunds not
finished. "Also check" gains "Packages on their way back". On the route, what leaves the main line stands under it. A failed delivery
travels back from right to left, as the package does.

```
Awaiting payment ── Ready for picking ── Picking ── Ready for pickup ── Shipped ── Out for delivery ── Delivered
                                            │                                              │
                                     Picking failed   Ready for ←── Awaiting ←────── Delivery failed
                                       1 needs you    redelivery    Warehouse
                                                                       │
                                                                 Return damaged
                                                                   1 needs you
```

### 4.5 Warehouse cases and Delivery cases

Warehouse cases starts with the orders whose picking failed, while there are any: what is missing, who said so, "Pick again" and "Refund and cancel". Shortage cases and picking
tasks stay.

Delivery cases has one list by stage: Return damaged, With the Delivery Worker, Awaiting Warehouse, Ready for redelivery, Failed twice or more, All. Only a damaged return
has a decision. Packages without a Delivery Worker stand above it while there are any, with "Assign Delivery Worker". Held packages stay, named by their package ID.

### 4.6 Notifications

One card with the notice list (MASTER 12.18), newest first, 20 a page. Title, what happened, the time, the order. "Mark all as read" in its header. Opening the order
marks its notice as read.

### 4.7 Users, Logs, Test tools

Users: "Packages to collect" in place of pickup lists, and the windows say that they move to another Delivery Worker. Logs: the new actions. Test tools: thirteen
sample orders, and a failed delivery in one of four stages.

## 5. Check against the brief

| First idea | Why it was the default | Now |
|---|---|---|
| A row of twelve status buttons in the window | It looks complete and makes the window about choosing | One select; the room goes to what the change does |
| A red alert banner for Picking failed and Return damaged | Red shouts at somebody who did nothing wrong | The apricot band: it waits for you, and it says what happened |
| A page "Exceptions" with everything that is stuck | A new page for work that two pages already hold | Each case stands on the case page of its place |
| Number tiles for the new counters | A dashboard habit | Lines in the order of the round, with the count and where it is decided |
| A sticky bar with Change status | Always in sight, on a page that is mostly read | A quiet button beside the title |

Calm: one apricot block at most, and no new motion. Warm: what happened is told in sentences with the worker's name. Motivating: "Today" counts every decided case.
Readable: package IDs and money are bold and tabular, and nothing stands under 13 px except flags.
