# Design plan: the changed Delivery Worker pages (Step B, change round of 2026-12-03)

Written with the `frontend-design` skill, inside the LMS design system
(`GrandProject/AdminWebApp/design-system/lms-admin/MASTER.md`). No token, font, size, colour, radius, shadow or motion is
new. Every new part, word and rule is in MASTER Section 19.4, under "Changes of 2026-12-03". The first plan of these pages,
`DESIGN_PLAN_DELIVERY.md`, stays valid for everything that this file does not change.

**Brief:** calm, warm and motivating, with every number and every small text highly readable. A phone on the move comes first.

## 1. Subject, audience, job

- **Subject:** the pickup shelf of a homeware and stationery shop, and a van. Every box carries a label with one large number.
  A driver looks for that number on the shelf in the morning, and again in the van at each door. Some boxes ride back.
- **Audience:** Delivery Workers with a phone in one hand and a box under the other arm, between a dim warehouse and a bright
  street.
- **Jobs that are new:** find and collect the packages that are yours, without a list on paper; take a package back and know
  that you answer for it until the Warehouse has checked it; understand at once when an Admin changed an order.

## 2. Tokens (from MASTER, named for this plan)

| Name in this plan | Token | Hex | Role on the changed pages |
|---|---|---|---|
| Linen desk | `paper` | `#F3F2ED` | Page background |
| Slip | `surface` | `#FFFFFF` | Cards, and the bar at the thumb |
| Warm ink | `ink` | `#24201C` | The package IDs, everywhere |
| Teal | `teal` | `#0F6E66` | The one main button (Scan with camera, Start delivery, Hand back to the warehouse) |
| Apricot | `apricot-fill` | `#B5651D` | "1 of 3 packages collected", today's progress, the menu counters |
| Done green | `done-fg` | `#1C5F35` | The tick of a collected package |

**Type:** Atkinson Hyperlegible Next. A package ID that somebody looks for with their eyes is 28/32 bold and tabular, the compact
size of the progress count. Everything else keeps the sizes of MASTER Section 5. **Alignment:** left, always. Only empty states
are centred.

## 3. Principles

1. **The number on the box leads.** Wherever a hand has to find a box (Collect, the next step, My deliveries, Returns, the camera
   window), the package ID is the largest thing of its row. Where the driver only reads (history, notices), the order leads.
   This is the one bold thing of the round.
2. **First what to look for, then the scanner.** On a phone the numbers stand at the top and "Scan with camera" stands at the
   thumb. The camera window keeps the numbers that are still missing in sight, so nobody closes it to look them up.
3. **A list that ticks itself off.** A collected package keeps its place and gets its tick. Nothing jumps while somebody counts
   boxes.
4. **One trip, one card.** Who drives to the warehouse to collect also takes back what has to go back. The next step says both.
5. **Say who is responsible.** A package that rides back says "You stay responsible until the Warehouse checks it." A finished
   one says what the Warehouse found.
6. **Calm motion.** Nothing new moves. The camera answers with a short vibration, because the eyes are on the box.

## 4. Pages

### 4.1 Collect (`#/delivery/collect`, in place of Pickup and Pickup list)

Job: take every package that is yours from the shelf.

```
390 px                                      1280 px and more
Collect                                     Collect                                             [Refresh]
2 packages wait for you at the warehouse.   2 packages wait for you at the warehouse.
[Refresh]                                   ┌ Scan ─────────────────────┐ ┌ Your packages 3 ─────────────────────┐
┌ Your packages 3 ───────────────────┐      │ 1 of 3 packages collected │ │ Package ID  Waiting since      Items │
│ 1 of 3 packages collected          │      │ ▓▓▓▓▓▓░░░░░░░░░░░░        │ │ 221         2026-11-11 15:20     5   │
│ ▓▓▓▓▓▓▓▓▓░░░░░░░░░░░░░░░░░░        │      │ 2 still to collect        │ │ order ORD-10234  [Redelivery]        │
├────────────────────────────────────┤      │                           │ │ 224         2026-11-12 07:50     3   │
│ 221                 [Redelivery]   │      │ Package ID or QR          │ │ order ORD-10238                      │
│ Order ORD-10234, 5 items           │      │ [ e.g. 221   ][Check code]│ │ 229         ✓ Collected 07:35    4   │
│ Waiting since 2026-11-11 15:20     │      │ [Scan with camera]        │ │ order ORD-10243                      │
├────────────────────────────────────┤      └───────────────────────────┘ └──────────────────────────────────────┘
│ 224                                │
│ Order ORD-10238, 3 items           │      Camera window (a phone)
├────────────────────────────────────┤      ┌────────────────────────────┐
│ 229                    ✓ Collected │      │ Scan the package labels    │
│ Order ORD-10243, 4 items           │      │ [ picture with the guide ] │
└────────────────────────────────────┘      │ ✓ Package 221 is collected.│
┌ Type a package ID ─────────────────┐      │ 2 of 3 packages collected  │
│ [ e.g. 221          ] [Check code] │      │ Still to collect: 224      │
└────────────────────────────────────┘      │ [Done scanning]            │
┌──────── Scan with camera ──────────┐      └────────────────────────────┘
```

Main button: "Scan with camera" on a phone, in the bar that Record outcome already has. With a mouse the field leads, because a
hardware scanner types into it. Once nothing is left to collect, the main button is "Open my deliveries".

### 4.2 Overview (`#/delivery/overview`)

The same page. "Work to do" has Collect in place of Pickup. The next step names the box:

```
┌ Next step ───────────────────────────────┐   ┌ Next step ───────────────────────────────┐
│ Package 222          [Out for delivery]  │   │ Collect 2 packages at the warehouse      │
│ Order ORD-10235, on the way since 08:00  │   │ 221   224                                │
│ Priya Costa                              │   │ Take package 230 with you. The Warehouse │
│ Flat 19B, Juniper House …                │   │ checks it there.                         │
│ [Call …]                                 │   │ [        Collect packages        ]       │
│ [          Record outcome          ]     │   └──────────────────────────────────────────┘
└──────────────────────────────────────────┘
```

Order of the steps: a delivery on the way; the rest of the packages, while somebody is still loading; a delivery to start; a failed
delivery to hand back; packages to collect; packages to bring to the warehouse; "All clear".

### 4.3 My deliveries and the order page

My deliveries: the card starts with "Package 222" and its badge; under it the order and the number of items. "Report return" becomes
"Hand back". A package that rides back is no longer a delivery: one line under the list leads to Returns.

The order page adds the way back to the journey: Collected, Out for delivery, Failed, Handed back, Checked. It also opens for a
package that still waits at the warehouse, with the way to Collect.

### 4.4 Returns (`#/delivery/returns`)

Job: know which boxes go back, and that each one arrived.

```
Returns
1 package to hand back, 2 to bring to the warehouse.
┌ Hand back 1 ───────────────────────────────┐
│ 222                      [Delivery failed] │
│ Order ORD-10235. Client not home.          │
│ [       Hand back to the warehouse       ] │
│ ▸ Hand back a package you have not delivered yet (1)
├ Bring to the warehouse 2 ──────────────────┤
│ You stay responsible until the Warehouse has checked a package.
│ 230                   [Awaiting Warehouse] │
│ Order ORD-10245, handed back 08:52         │
│ 229                            [Cancelled] │
│ Bring it back: order ORD-10243 was cancelled.
├ Finished 11 ───────────────────────────────┤
│ Order  Package  Result  Handed back  Checked  Reason
```

### 4.5 Notifications, Attempt history, Decisions and integrations, Test tools

- **Notifications:** the titles of the new notices ("Package to collect", "Package moved", "Bring a package back", "Order changed by
  an Admin"). Each leads to the page where the work is. A package that no longer waits says so, which saves a walk.
- **Attempt history:** a delivery that an Admin ended reads "Stopped".
- **Decisions and integrations:** the words of the backend without lists; two settings instead of four.
- **Test tools:** pack an order for me; move a package to another Delivery Worker; the labels of my packages; lose the next answer; an
  Admin sets an order to any status; the Warehouse checks a return; the two proof tools.

### 4.6 An Admin changed the order meanwhile

The window closes and the page says it at its top, in the server's words ("An Admin changed order ORD-10249 to Cancelled."), with the way
to where the work is now.

## 5. Questions of MASTER 2.3, for the new and changed pages

| Page | One job and main button | Waits first | Dangerous | Table or cards at 768 to 1279 px | Phone first screen |
|---|---|---|---|---|---|
| Collect | Take my packages: "Scan with camera" | the longest wait | none | cards | progress, the numbers, the scan button |
| Overview | The next step | the next step | none | cards | the next step with its button |
| My deliveries | Open the next stop; none (row buttons) | on the way | none | cards | the first stop |
| Order | Its next step | the next step | none | cards | the step |
| Record outcome | "Confirm delivered" | proof | none | form | address, button at the thumb |
| Returns | Bring the boxes back: "Hand back to the warehouse" | to hand back | none | cards | the first box |
| Notifications | Read; none | newest | none | list | the first notice |

## 6. Review of the plan against the brief

I worked through the same request as a generic prompt ("a pickup screen for drivers in a delivery app"). It lands on a map, a round pulsing
scan button, three tiles with numbers, a status chip on every row, a swipe to confirm and confetti at the end. I checked this plan against
that and against the brief, and changed these parts of my first draft:

1. **The scan box stood first on the phone.** It pushed the numbers under the fold, although somebody reads them first. The numbers went up
   and the scan button went to the thumb.
2. **Two tabs, "To collect" and "Collected".** One list that ticks itself off says the same and shows the progress.
3. **A badge "Shipped" on every collected row.** The word is the order's, not the driver's. A tick with its time is what they mean.
4. **A page "Bring back" of its own for cancelled orders.** It is the same trip as every other return, so it is one more row there.
5. **A message of congratulations after the last package.** The count and "Every package is collected" are the reward. The next step is the
   help.
6. **Swipe to collect.** A scan proves that the box is in the hand. A swipe proves nothing and needs two hands.

What stays distinct: the app is sorted by the number somebody has to find with their eyes.

## 7. Applied

Built on 2026-12-04. These points differ from the plan, after the critique (`critique/delivery/CRITIQUE_2026-12-04.md`) and the check with
the long order references of the live system:

- The package ID leads on every page, also where the driver only reads. The order page is called "Package 222", and its order stands in
  small text.
- Returns is one list, "Back to the warehouse": the packages to hand back first, then the ones to bring. Handing back a package before its
  delivery waits under a disclosure.
- On a phone the progress count heads the list of Collect, and the package page shows the address before the journey.
- The bar at the thumb also holds the retry of a lost answer.
- The order page has no card "Latest return" any more. The journey and the history say the same.
