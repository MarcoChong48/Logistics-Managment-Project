# Design plan: LMS Client pages (Step B)

Written 2026-11-23 with the `frontend-design` skill, inside the LMS design system
(`GrandProject/AdminWebApp/design-system/lms-admin/MASTER.md` v2.0). No token, font, colour, radius, shadow
or motion is new; every new part is in MASTER Section 19.2 (Client) and 19.5 (Shared pages).

Brief: calm, warm and motivating; every number and every small text highly readable.

## 1. Subject, audience, job

- **Subject:** a homeware and stationery shop's own ordering and delivery service (the LMS sample world:
  stoneware mugs, gel pens, notebooks, candles). The Client pages are where a customer places an order,
  pays for it, and follows the one package until it is at the door.
- **Audience:** customers, mostly on a phone (MASTER 9.3), some on a laptop. Not staff: everyday words, never
  internal names (shortage case, picking task, held package, instruction).
- **Primary job of the whole role:** know what needs you (pay, or choose after a failed delivery), do it
  in one tap, and see your order move.

## 2. Token system (taken from MASTER, named for this plan)

| Name in this plan | Token | Hex | Role on the Client pages |
|---|---|---|---|
| Linen desk | `paper` | `#F3F2ED` | Page background |
| Slip | `surface` | `#FFFFFF` | Cards, tables, windows, the total bar |
| Warm ink | `ink` | `#24201C` | Every number, every title, body text |
| Teal | `teal` | `#0F6E66` | The one main button per page, links, the progress bars of orders |
| Evergreen | `evergreen` | `#173A36` | The frame (menu, brand panel) |
| Apricot | `apricot-fill` / `turn` | `#B5651D` / `#FCEBD8` + `#8A4310` | "Needs you", the current stop of the journey, the last two minutes of a hold |

Type: Atkinson Hyperlegible Next for everything, Atkinson Hyperlegible Mono only for typed codes (none on
the Client pages except the test card number). Hierarchy by size and weight (MASTER 5.1). Every money value,
time, count and quantity uses tabular figures; amounts are right-aligned in every table and summary.

Alignment: everything starts at the left edge of the work area (max 1400 px). Amounts align right inside
their card. Nothing is centred except the empty states and the pages without the frame.

## 3. Principles of the Client pages

1. **What needs you, first and in words.** Every page that can hold a client's step puts it at the top:
   "Pay HKD 125.00 by 2026-11-13 08:30, 23 hours left". Apricot only marks the client's own turn.
2. **The route is the one bold element.** Each order's journey (seven stops, MASTER 12.11) is the memorable
   thing: large on the Order page, a slim progress line per order on the Overview. Everything around it is
   quiet slips on linen.
3. **Money is never vague.** The amount, the deadline and the state of payment and refund are always
   written out; "requested" is never shown as "refunded"; a payment is accepted only when the provider says
   so.
4. **Phones first, nothing lost on desktop.** One column on phones; from 1024 px the summary or the facts
   stand beside the form or the journey.
5. **Calm motion.** Only state changes move (window, toast, progress fill). No entrance effects.

## 4. Pages

### 4.1 Overview (start page, `#/client/overview`)

Job: show what needs the client, and how every open order is moving. No main button (a page that is read);
"Place an order" is a secondary button link in the header.

```
┌ Overview ─────────────────────────────────────── [+ Place an order] [Refresh] ┐
│ 1 order needs you. Last loaded 09:14                                          │
├───────────────────────────────────────┬───────────────────────────────────────┤
│ Needs you                          1  │ On the way                         3  │
│ ▣ Pay for order ORD-10262             │ ORD-10260 [Out for delivery] Step 6/7 │
│   HKD 125.00, pay by 11-13 08:30      │ ████████████████████░░░  (teal)       │
│   23 hours left              [Pay]    │ ORD-10255 [Shipped]           Step 5/7│
│ (All clear: "Nothing needs you.")     │ ...                                   │
├───────────────────────────────────────┴───────────────────────────────────────┤
│ Latest notifications (3 rows of the notice list)        [Open notifications] │
├───────────────────────────────────────────────────────────────────────────────┤
│ Your orders: number lines  In progress 3 · Delivered 9 · Cancelled 1 (links) │
└───────────────────────────────────────────────────────────────────────────────┘
```

Phone: the same blocks stacked in that order. Every number is a link to the filtered My orders.

### 4.2 My orders (work page, `#/client/orders`)

Job: find an order and do its step. Orders that need the client come first.

- Header: title, count line ("2 need you, 14 orders"), "Refresh".
- One card "Orders" with the segmented filter (Needs you 2, In progress 3, Delivered 9, Cancelled 2, All 16)
  in the address (`?show=`), the work table (cards below 1280 px), the pager (20 a page).
- Columns: Order (reference as a link, "Placed 2026-11-12 08:30" sub-line), Items ("2 products, 3 items"),
  Total (right), Status (order badge, flag "Needs you", one sub-line: "Pay by …", "Redelivery requested,
  waiting for review", "Refund pending"), Actions ("Pay" main-style? no: secondary "Pay", "Choose", "Open").
  Row buttons are secondary (one teal button per page rule).

### 4.3 Order (detail page, `#/client/orders/:reference`)

Job: see where the order is, and act on it (pay, choose after a failed delivery, cancel).

```
Back to my orders
Order ORD-10262 [Awaiting payment]                       [Refresh] [Cancel order]
Placed 2026-11-12 08:30, HKD 125.00
┌ Journey ─────────────────────────────────────────────────────────────────────┐
│ ●───◉┄┄┄○┄┄┄○┄┄┄○┄┄┄○┄┄┄○   Placed · Paid · Picking · Packed · Picked up ·  │
│ Now: waiting for your payment. Pay by 2026-11-13 08:30.  Pay for this order  │
└──────────────────────────────────────────────────────────────────────────────┘
┌ Pay for this order (only while unpaid) ─┐   ┌ Choice card (failed delivery) ┐
│ HKD 125.00, 23 hours left   [Pay HKD…]  │   └───────────────────────────────┘
├ Items (summary) ────────────┬ Delivery details ─────────┤
├ Payment and refunds ────────┴ Delivery attempts ────────┤
└ Tracking (timeline by day) ─────────────────────────────┘
```

From 1024 px two short cards stand side by side; phones stack them in the order above. "Cancel order"
(danger outline) only while the backend allows it; its window "Cancel order ORD-10262?" lists Payment and
Refund facts, dismiss "Close".

### 4.4 Pay for order (form page, `#/client/orders/:reference/pay`)

Job: pay the order once, safely.

```
Back to order ORD-10262
Pay for order ORD-10262                                       [Test mode] flag
HKD 125.00, pay by 2026-11-13 08:30 (23 hours left)
┌ What you pay for (summary) ───┐ ┌ Payment (checkout box) ─────────────────┐
│ 1 × Fineliner set   HKD 96.00 │ │ Your items are held for 30 minutes while│
│ 1 × Glue stick      HKD 14.50 │ │ you pay.                    [Pay HKD …] │
│ Total              HKD 110.50 │ │ Payment is accepted only when the       │
│ The total includes delivery.  │ │ payment provider confirms it.           │
└───────────────────────────────┘ └─────────────────────────────────────────┘
```

Phones: the checkout box first (the action), the summary under it.

### 4.5 Place an order (form page, `#/client/place-order`)

Job: choose products and quantities, check the delivery details, place the order.

```
Place an order
Choose products, check the delivery details, then place the order.
┌ Products ───────────────────────────────┐ ┌ Order summary (sticky from 1024) ┐
│ [Search products…]  [Search] [Refresh]  │ │ 2 × Stoneware mug …  HKD 160.00   │
│ Product          Price   Available Qty  │ │ Total                HKD 160.00   │
│ Stoneware mug …  80.00   10        [ 2] │ │ The total includes delivery.      │
│ ... 20 a page, pager                    │ │ You have 24 hours to pay.         │
├ Delivery details ───────────────────────┤ │ [Problem list]                    │
│ Recipient name   Contact phone          │ │ [Place order]  (main)             │
│ Full delivery address                   │ └───────────────────────────────────┘
└─────────────────────────────────────────┘
phone: ▁▁▁ total bar: 2 items · HKD 160.00 · [Review and place order] ▁▁▁
```

After success the form is replaced by the result card: "Order ORD-10266 is placed", the facts (status,
total, payment deadline), main "Pay HKD 160.00", "Open order", quiet "Place another order".

### 4.6 Notifications (list page, `#/client/notifications`)

One card "Inbox" with the count pill of unread, quiet "Mark all as read" in the header, "Refresh" in the page
header, the notice list, "Show more notifications" while the server has more.

### 4.7 Account settings (`#/client/account`)

Two cards side by side from 1024 px: "Saved delivery details" (the form, main "Save delivery details",
secondary "Reload saved details", help "Leave a field empty and save to clear it.") and a narrow column
with "Account" (fact list: username, role, member since) and "Password" ("Change password" button link).

### 4.8 Test tools (`#/client/test-tools`, test mode only)

MASTER 11.6: header with flag "Test mode"; the stage list (sticky from 1280 px, a select below); sections
"Place an order", "Payment", "Warehouse and delivery", "After a failed delivery", "Refunds". One card per
tool with "How to use", fields, one button named with the tool, the result in the card.

### 4.9 Shared pages (Log in, Welcome, Change password)

Copies of the AdminWebApp pages: brand panel "LMS", form at most 420 px. Log in lists the sample accounts of
the three roles in test mode. Welcome links each role to its own start page.

## 5. Questions of MASTER 2.3, answered per page

| Page | One job / main button | What waits first | Dangerous | Kind, table or cards | Phone first screen | Empty, loading, refused, blocked |
|---|---|---|---|---|---|---|
| Overview | Read; none | Needs you panel | None | Start page | Needs you | All clear; "Loading the page…" |
| My orders | Act on an order; none (row buttons secondary) | Needs you rows first | None | Work table, cards < 1280 | Filter and first rows | "You have no orders yet." + Place an order; filtered: "No orders match this filter." + "Show all orders" |
| Order | Pay / Request redelivery (main) | Journey and the client's step | Cancel order, Request cancellation | Detail page | Journey, Now line, the step | Not found; blocked choice with reason; refusals in windows |
| Pay for order | Pay HKD … | Checkout box | None | Form page | Checkout box | Not payable (paid, cancelled, expired); stock gone; provider off |
| Place an order | Place order | Products | None | Form page | Products, total bar | No product matches; out of stock rows; lost answer retry; stock changed |
| Notifications | Read; none | Unread first by time | None | List page (notice list) | List | "You have no notifications yet." |
| Account settings | Save delivery details | The form | None | Form | The form | "No saved delivery details." |
| Test tools | One button per tool | Stage list | Tools that move orders | Tools page | Stage select | Result inside each card |

## 6. Review of the plan against the brief

The first draft was checked against the brief and against what a generic order portal would look like.
What changed, and why:

| First draft | Why it read as a default | Revised to |
|---|---|---|
| Overview opened with three big stat tiles (Orders, On the way, Delivered) | The "big number with a small label" hero of every dashboard; it shows totals, not what to do | The "Needs you" queue first, then one progress line per open order; totals became small number lines that link to My orders |
| Place an order as a three-step wizard (Products, Delivery, Review) | The stock checkout pattern; MASTER 11.4 prefers one page of cards | One page: products, delivery details, the summary beside it (under it on phones) plus the total bar |
| Unread notices on a tinted background | Colour as decoration (MASTER 16) | The flag "New" and the bold title; rows stay white |
| A card-brand illustration on the payment page | Decoration that promises a real payment form the app does not have | The checkout box with words only; the stand-in provider window carries the flag "Test mode" |
| Arrows "→" after links ("Open order →") | Template chrome | Plain link words; only the MASTER "need you" link keeps its arrow icon |
| A greeting "Good morning, client_0461" on the Overview | MASTER 11.5 forbids greetings and slogans | The count line says what needs the client |

What stays close to a common look on purpose: the linen page and warm ink are the fixed LMS palette
(MASTER Section 3, "the brief's own words win"); the distinct element is the route, which no other order
portal draws this way, and the evergreen frame shared with the Admin pages.

## 7. Applied

Every page of Section 4 is built in `src/client/pages/` and `src/shared/pages/` as planned; differences found
while building are recorded in the critique notes (`design/critique/client/`).
