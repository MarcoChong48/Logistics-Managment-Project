# Design plan: the changed Client pages (Step B, change round of 2026-12-03)

Written with the `frontend-design` skill, inside the LMS design system
(`GrandProject/AdminWebApp/design-system/lms-admin/MASTER.md`). No token, font, size, colour, radius, shadow or motion is
new. Every new part, word and rule is in MASTER Section 19.2, under "Changes of 2026-12-03". The first plan of these pages,
`DESIGN_PLAN_CLIENT.md`, stays valid for everything that this file does not change.

**Brief:** calm, warm and motivating, with every number and every small text highly readable. A phone comes first.

## 1. Subject, audience, job

- **Subject:** a parcel of mugs and notebooks on its way home, and the money that was paid for it. This round is about the moments when
  the way is interrupted: a card is declined, somebody closes the payment page, nobody opens the door, a box comes back crushed.
- **Audience:** the person who waits. They look at a phone for ten seconds, between other things, with two questions: is my money safe,
  and does my parcel still come?
- **Jobs that are new:** try out a payment without money; find a payment again that was left open; see that a parcel rides back and gets
  another delivery, and correct where it goes; understand an order that will be refunded, or that starts again.

## 2. Tokens (from MASTER, named for this plan)

| Name in this plan | Token | Hex | Role on the changed pages |
|---|---|---|---|
| Linen desk | `paper` | `#F3F2ED` | Page background |
| Slip | `surface` | `#FFFFFF` | Cards and windows |
| Warm ink | `ink` | `#24201C` | Amounts, times, addresses |
| Teal | `teal` | `#0F6E66` | The one main button (Pay, Continue the payment), the part of the route that is done |
| Apricot tint | `apricot-tint` | `#FCEBD8` | The client's own step: pay |
| Information tint | `teal-tint` | `#E2F0EC` | "Test payment. No real money moves.", money that comes back |

**Type:** Atkinson Hyperlegible Next. An amount that somebody is about to pay is 26/32 bold and tabular. Nothing else is larger than its place
in MASTER Section 5. **Alignment:** left, always.

## 3. Principles

1. **Answer the two questions first.** Every interrupted order says in one sentence what happens to the parcel and what happens to the
   money, before any list or history. On a phone this sentence stands above the route.
2. **The route tells the truth.** It follows the order's status. A parcel that goes out again shows "Attempt 2" at its next stop, so the second
   delivery looks like what it is: one more try, not a new start. This is the one bold thing of the round.
3. **One card for where it goes.** The delivery details move to the top of the page while the client can change them, with the one button that
   changes them. No choice, no request, no waiting for an answer.
4. **An open payment waits for its owner.** Whoever leaves the payment, reloads or comes back an hour later finds the time that is left and one
   button. Nobody has to start over or wonder about paying twice.
5. **A test says that it is a test.** The same sentence at the same place, in the window where somebody is about to press Pay.
6. **Calm motion.** Nothing new moves.

## 4. Pages

### 4.1 Pay for order (`#/client/orders/:reference/pay`)

Job: pay once, safely, also after an interruption.

```
390 px                                      The test payment window
Back to order ORD-10260                     ┌──────────────────────────────────────────┐
Pay for order ORD-10260                     │ Pay for order ORD-10260                  │
HKD 118.00, pay by 2026-11-13 08:30         │ ⓘ Test payment. No real money moves.     │
┌ Payment ───────────────────────────┐      │ ┌──────────────────────────────────────┐ │
│ Your payment is still open.        │      │ │ Amount                               │ │
│ ◷ Held for you until 09:44         │      │ │ HKD 118.00                           │ │
│   29 min left                      │      │ │ Your items are held until 09:44      │ │
│ [     Continue the payment       ] │      │ └──────────────────────────────────────┘ │
│ ⓘ A payment counts only when …     │      │ ⚠ The test card was declined. …          │
└────────────────────────────────────┘      ├──────────────────────────────────────────┤
┌ What you pay for 2 ────────────────┐      │ [Leave without paying]                   │
│ 1 × Fineliner set …     HKD 96.00  │      │ [Use a declined test card]               │
│ Total                  HKD 118.00  │      │ [Pay with a test card]   (main)          │
└────────────────────────────────────┘      └──────────────────────────────────────────┘
```

| What happened | What the page says |
|---|---|
| Not started | "When you start, your items are held for you for 30 minutes." and "Pay HKD 118.00" |
| Left, reloaded, or opened again | "Your payment is still open.", the time left, "Continue the payment" |
| Declined | In the window: the server's words. The time left stays in sight |
| Closed | The window closes. The server's words, and "Start the payment again" |
| Refunded, because the order changed meanwhile | A message at the top of the page: the payment is refunded in full, and what the order is now |
| Paid | "Order ORD-10260 is paid" with its tick, and the way to the order |
| Paid before, refunded, to pay again | "Your earlier payment of HKD 64.50 is refunded in full. You do not pay twice." |

### 4.2 Order (`#/client/orders/:reference`)

Job: know what happens to the parcel and to the money.

```
A delivery that failed (390 px)             Picking failed (390 px)
Order ORD-10245  [Awaiting Warehouse]       Order ORD-10254  [Picking failed]
┌ Delivery details ──────────────────┐      ┌ Journey ───────────────────────────┐
│ The last delivery failed: The      │      │ Now: The warehouse could not       │
│ recipient was unavailable. The     │      │ prepare your order. It will be     │
│ next delivery goes here.           │      │ cancelled and refunded in full.    │
│ Recipient                          │      │ ✓ Placed                           │
│ Ravi Tsang                         │      │ ✓ Paid                             │
│ Contact phone                      │      │ ✗ Picking                          │
│ 5550 8111                          │      │   Could not be prepared            │
│ Full delivery address              │      │ ○ Packed                           │
│ Flat 28F, Fernbank Block B …       │      │ …                                  │
│ [   Change delivery details     ]  │      └────────────────────────────────────┘
│ ⓘ You can change them until the    │
│   package is picked up again.      │      Ready for redelivery: the route
└────────────────────────────────────┘      ✓ Packed
┌ Journey ───────────────────────────┐      ◉ Picked up
│ Now: Your package is going back to │        Goes out again
│ the warehouse. …                   │      ○ Out for delivery
│ ✓ Placed …                         │        Attempt 2
└────────────────────────────────────┘      ○ Delivered
```

From 768 px the Now line stays under the route, as MASTER 12.11 says. From 1024 px the delivery details stand in one row with the button at
their right. Payments and delivery attempts are listed newest first.

### 4.3 My orders and the Overview

My orders: the badge, and under it the same fact in the client's words ("Goes back to the warehouse, then out again"). A row whose details can
still change leads there: "Check delivery details". The five filters stay; the new statuses are In progress, because the order is not finished.

Overview: "On the way" becomes "In progress", because some parcels are on their way back. An interrupted order says what happens to it and has
no bar. An order that moves keeps its bar ("5 of 7 steps done").

### 4.4 Notifications

"Redelivery", "Order cancelled" and "Refund requested", with the backend's approved texts. A requested refund is never called refunded.

### 4.5 Test tools

Each tool does the next step of another role with the rules that their pages use: move an order on, cancel its picking, fail its delivery, bring
its package back (all good, or one item broken), set it to any status as an Admin (now, or while the client pays), confirm a refund.

### 4.6 Log in

The sample accounts that show the new states.

## 5. Questions of MASTER 2.3, for the changed pages

| Page | One job and main button | Waits first | Dangerous | Table or cards | Phone first screen |
|---|---|---|---|---|---|
| Pay for order | Pay: "Pay HKD …", "Continue the payment" | the payment card | none | form | the time left and the button |
| Test payment window | Try a payment: "Pay with a test card" | the sentence that it is a test | none | window | all of it |
| Order | Know what happens; pay, or change the details | the client's own step | Cancel order | detail page | the step or the Now line |
| My orders | Find an order and do its step; none | orders to pay | none | work table, cards under 1280 px | filter and first rows |
| Overview | Read; none | orders to pay | none | start page | Needs you |
| Notifications | Read; none | newest | none | list | the first notice |

## 6. Review of the plan against the brief

I worked through the same request as a generic prompt ("order tracking with payment and failed delivery"). It lands on a map with a moving van, a
red banner "Delivery failed!" with an apology, a wizard "Reschedule your delivery" with a calendar, card-brand logos and a padlock on the payment
page, a round countdown, and a percentage ring for each order. I checked this plan against that and against the brief, and changed these parts of
my first draft:

1. **A red message at the top of a failed delivery.** The badge and the route already say it failed. The first thing became what comes next.
2. **"Needs you" on an order whose delivery failed.** Nothing waits for the client: the parcel goes out again by itself. A counter that nobody can
   clear is nagging. The row offers "Check delivery details" instead.
3. **A step list inside the card ("1 Back to the warehouse, 2 Checked, 3 Out again").** It drew a second route next to the route. The route got its
   "Attempt 2".
4. **A page of its own for the test payment.** It would look like a shop's real card form, with a card number to type. A window with three buttons is
   honest about what it is.
5. **A round timer for the held items.** The time of the clock ("until 09:44") and the minutes left can be read at a glance and do not hurry anyone.
6. **A headline "We could not prepare your order".** The pages never speak as "we" (MASTER 13.1). "The warehouse could not prepare your order" also
   says who.

What stays distinct: the route with its second try. A parcel that comes back is drawn as a part of its way, not as an error page.

## 7. Applied

Built on 2026-12-04. These points differ from the plan, after the critique (`critique/client/CRITIQUE_2026-12-04.md`) and the check with
answers in the wire format of the backend (`tests/wire_client.py`):

- The open payment has one name everywhere, "Continue the payment", also in the band on the order's page. The sentence about the held items
  reads "Your items are held for you until 09:44".
- Money that comes back reads "Your earlier payment of HKD 64.50 is being refunded in full." "You do not pay twice" went: the amount says it.
- The card of a failed delivery reads "The delivery failed. The recipient was unavailable. The next delivery uses these details."
- A payment that was refunded at once ends on a neutral card, never on "Order … is paid".
- "All clear" on the Overview waits until no order is interrupted.
- When the delivery details stand at the top of the order's page, the payments move to the right column, so no gap is left.
