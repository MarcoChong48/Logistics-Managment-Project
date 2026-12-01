# Design plan: LMS Delivery Worker pages (Step B)

Written 2026-11-23 with the `frontend-design` skill, inside the LMS design system
(`GrandProject/AdminWebApp/design-system/lms-admin/MASTER.md` v2.0). No token, font, colour, radius, shadow or
motion is new; every new part, word and rule is in MASTER Section 19.4 (Delivery Worker).

Brief: calm, warm and motivating; every number and every small text highly readable.

## 1. Subject, audience, job

- **Subject:** the last mile of a homeware and stationery shop (the LMS sample world: linen notebooks, gel pens,
  stoneware mugs, candle jars). A Delivery Worker is given a pickup list, claims it by scanning its QR at the
  warehouse, scans each package into the van, drives the round, and at each door records the outcome with a
  signature or a photo, or the reason it failed; failed packages go back to the warehouse.
- **Audience:** a driver or rider with a phone (390 px) in one hand and a package in the other, outdoors, often in
  bright light, glancing at the screen between the van and a door (MASTER 9.3). Sometimes a desktop at the depot.
- **Primary job of the role:** know the next stop and do the one step it needs in two taps: collect, start,
  record, return. Never lose a scan or a proof, and never see more of a client than the delivery in hand.

## 2. Token system (taken from MASTER, named for this plan)

| Name in this plan | Token | Hex | Role on the Delivery pages |
|---|---|---|---|
| Linen desk | `paper` | `#F3F2ED` | Page background |
| Slip | `surface` | `#FFFFFF` | Cards, the capture boxes' pictures, windows |
| Warm ink | `ink` | `#24201C` | Every address, count, code and title |
| Teal | `teal` | `#0F6E66` | The one main button of a page (Record outcome, Confirm delivered, Close list), links, focus |
| Road violet | `road` family | `#EDE7FA` / `#4C3394` | Shipped, Out for delivery, Claimed, Collected, On the way back |
| Apricot | `apricot-fill` / `apricot-tint` | `#B5651D` / `#FCEBD8` | Today's progress, collection progress, menu counters |

Type: Atkinson Hyperlegible Next for everything; Atkinson Hyperlegible Mono only inside the scan box field and
for raw list codes (`PL-…`) on the Test tools. Hierarchy by size and weight (MASTER 5.1). The address of the next
stop is set at `text-card-title` (17/24, 650) because it is read at arm's length in daylight; the phone number is
a 44 px link. Every count and time is tabular.

Alignment: everything starts at the left edge. Counts align right in queue lines. Only empty states, All clear and
QR labels are centred.

## 3. Principles of the Delivery pages

1. **The next stop is the hero.** The memorable element is the Next step card on the Overview: the order, its
   badge, the recipient's name and the full address in large warm ink, and one teal button for the step it needs.
   It is the one bold thing; everything else is quiet slips on linen.
2. **One scan, one answer.** The scan boxes of the Warehouse pages are reused unchanged: a list code to claim, a
   package code to collect, a camera button under each for a phone without a scanner. Each answer names the package
   and the new count ("1 of 1 collected").
3. **Proof is a picture, not a form.** Signature and photo are two capture boxes that fill with what was captured;
   the record button says why it waits ("Add a signature or a photo first.").
4. **Every change is deliberate.** Start, delivered, failed, return and close list each ask once in a window that
   names the order and says what changes. None is red: they finish normal work.
5. **Privacy by custody.** An address and a phone number appear only on a delivery that is the worker's to handle,
   and leave the pages the moment it is delivered or reassigned.
6. **Calm motion.** Only state changes move (bars fill, windows open, toasts). No entrance effects.

## 4. Pages (phone first; wireframes at 390 px)

### 4.1 Overview (start page, `#/delivery/overview`)

Job: the next step, what waits, today's progress. Main button: the step of the Next step card.

```
Overview                                     Last loaded 09:14 [Refresh]
4 deliveries with you, 1 list to claim.
┌ Next step ─────────────────────────────────┐
│ Order ORD-10230          (Out for delivery) │
│ Ivy Moreau                                  │
│ Flat 4C, Lantern Court                      │
│ 120 Copperleaf Road                         │
│ On the way since 08:00, 1 hour 14 minutes   │
│ [ Record outcome            ] (teal, full)  │
│ Open order ORD-10230                        │
└─────────────────────────────────────────────┘
┌ Work to do ────────────────────────────────┐
│ Pickup         1 list to claim         1 Open│
│ My deliveries  with you, to finish     4 Open│
│ Returns        to bring back           0 Open│
│ Also check: Reviews 2 · Unread notices 1 ... │
└─────────────────────────────────────────────┘
┌ Today (apricot band) ───────────────────────┐
│ 0 delivered   0 of 4 finished, 4 still to go │
│ ▓░░░░░░░  4 packages collected today         │
└─────────────────────────────────────────────┘
┌ With you now (4) ──────── ┐  ┌ Reviews (2) ─┐
```

From 1280 px the Next step card and Today stand in the right column, the queue and the lists on the left (the
Warehouse Overview's layout).

### 4.2 Pickup (work page, `#/delivery/pickup`)

Job: claim an assigned list by its QR; see every list and its progress. No main button (the scan is the action).

```
Pickup                                              [Refresh]
1 list to claim, 0 packages to collect.
┌ Claim a pickup list ───────────────────────┐
│ List code                                   │
│ [▢ e.g. PL-3f2a…                ]           │
│ [ Check code                    ]           │
│ Scan the QR on the list at the warehouse.   │
│ [ Scan with camera ]                        │
│ (answer)                                    │
│ ⓘ Claiming changes no order and no stock.   │
└─────────────────────────────────────────────┘
┌ Your pickup lists (2) ─────────────────────┐
│ Pickup list 6                     (Open)    │
│ Assigned to you 08:32, 1 package            │
│ Scan its QR at the warehouse to claim it.   │
│ [Open pickup list 6]                        │
│ ─────────────────────────────────────────── │
│ Pickup list 1      (Claimed) [No scan 30 min]│
│ 4 of 4 collected  ▓▓▓▓▓▓▓▓                   │
│ [Open pickup list 1]                        │
└─────────────────────────────────────────────┘
```

### 4.3 Pickup list (detail page with the scan box, `#/delivery/pickup/{n}`)

Job: scan each package into the van; record what cannot be collected; close the list. Main button: "Close list"
once every package is collected or recorded (secondary before).

```
← Back to pickup
Pickup list 1  (Claimed)
Made by wh_picker_02 at 07:05, claimed 07:15
┌ Collect packages ──────────────────────────┐
│ 2 of 4  packages collected                  │
│ ▓▓▓▓░░░░  2 still to collect                │
│ Package code [▢              ][Check code]  │
│ [ Scan with camera ]                        │
│ (Collected PKG-10247 for ORD-10247. 3 of 4) │
│ [ Close list ]                              │
└─────────────────────────────────────────────┘
┌ Packages (4) ──────────────────────────────┐
│ PKG-10230                    (Collected)    │
│ Order ORD-10230 · 2 items                   │
│ ─────────────────────────────────────────── │
│ PKG-10241                      (Pending)    │
│ Order ORD-10241                             │
│ [Report problem]                            │
└─────────────────────────────────────────────┘
Last scans (this visit)
```

### 4.4 My deliveries (work page, `#/delivery/deliveries`)

Job: every package with the worker, the step of each. Rows that wait first (on the way, then to start, then
failed). Cards below 1280 px; a work table from 1280 px.

```
My deliveries
4 with you: 3 out for delivery, 1 to start.
┌───────────────────────────────────────────┐
│ [Search order, package or recipient…]      │
│ (All 5)(To start 2)(Out for delivery 3)    │
│ (Failed 0)(On the way back 0)              │
│ [Save this filter]  Saved: ORD-10247 ×     │
│ ───────────────────────────────────────── │
│ ORD-10230                (Out for delivery)│
│ PKG-10230 · on the way since 08:00         │
│ Delivering to                              │
│ Ivy Moreau, Flat 4C, Lantern Court …       │
│ Call 5550 4417                             │
│ Items  2 × Gel pens 0.5 mm, black          │
│ [Record outcome]  [Open]                   │
│ ───────────────────────────────────────── │
│ ORD-10240  (Shipped) [Reassigned]          │
│ An Admin moved this delivery to dl_driver_03│
│ ───────────────────────────────────────── │
```

### 4.5 Delivery (detail page, `#/delivery/deliveries/ORD-…`)

Job: one delivery: its next step, where it is, the details while it is the worker's, its attempts and return.

```
← Back to my deliveries
Order ORD-10247  (Out for delivery)
Package PKG-10247, attempt 1
┌ Next step band (apricot tint) ─────────────┐
│ Record the outcome at the door.            │
│ [ Record outcome ]   [ Report return ]     │
└─────────────────────────────────────────────┘
Journey: Collected ─ On the way ─ Delivered     Now: …
┌ Delivering to ─────────────────────────────┐
│ Mei Lam / address lines / [Call 5550 …]    │
│ Items                                      │
└─────────────────────────────────────────────┘
┌ Latest return ┐  ┌ Delivery attempts (timeline) ┐
```

### 4.6 Record outcome (form page, `#/delivery/deliveries/ORD-…/outcome`)

Job: record what happened at the door. Tabs "Delivered" and "Failed" (MASTER 11.9), the tab in the address.
Main button at the end of the chosen tab.

```
← Back to order ORD-10247
Record outcome
Order ORD-10247, out for delivery since 08:30
┌ Delivering to (compact) ───────────────────┐
[ Delivered ][ Failed ]
┌ Proof ─────────────────────────────────────┐
│ Recipient signature                        │
│ ┌ sunken box 160 px ─────────────────────┐ │
│ │ No signature yet                       │ │
│ │ [Add signature]                        │ │
│ └────────────────────────────────────────┘ │
│ Delivery photo                             │
│ ┌ No photo yet  [Take photo] Choose a file┐ │
│ Saved proof of this attempt (ticks)        │
│ ⓘ Proof stays private …                    │
│ Add a signature or a photo first.          │
│ [ Confirm delivered ] (blocked)            │
└─────────────────────────────────────────────┘
Failed tab: Reason (select) · Note (required for Other) · [Record failed attempt]
```

### 4.7 Returns (work page, `#/delivery/returns`)

Job: report the return of a package (after a failed attempt, or before any); follow the returns already reported.

```
Returns
1 package to bring back.
┌ Packages you can return (2) ───────────────┐
│ ORD-10222 (Delivery failed)  [Report return]│
│ ORD-10246 (Shipped)          [Report return]│
└─────────────────────────────────────────────┘
┌ Return records (8) ────────────────────────┐
│ ORD-10222  (Received) (Waiting for client) │
│ Reported 2026-11-08 11:40, received 16:40  │
│ “Client not home”      [Reminder due]      │
└─────────────────────────────────────────────┘
```

### 4.8 Attempt history (list page, `#/delivery/history`)

Search (order, package or attempt), Outcome and Proof filters in the address, 20 a page; rows as cards below
768 px; retained summaries after.

### 4.9 Notifications (list page, `#/delivery/notifications`)

Count line "34 notices, 1 unread"; "Unread only" tick box in the address; the notice list (no "Mark as read": the
Delivery backend has no such request, migration Part 4); the card "Reviews" with the review queue.

### 4.10 Decisions and integrations (reference page, `#/delivery/integrations`)

Team integrations (name, detail, badge), Plan B decisions (U-01 to U-16 as a list table, cards on phones),
Private proof storage (last retention check, error), Delivery settings (fact list).

### 4.11 Test tools (tools page, `#/delivery/test-tools`, test mode only)

Stages: Pickup (show my list and package codes with QR labels, make a pickup list for me as the Warehouse, let 30
minutes pass on a claimed list), Deliveries (lose the answer of my next change), Returns and follow-up (receive a
return as the Warehouse, record the client's choice, decide as an Admin, let days pass on a return), Records (run
the proof retention check, retain an old attempt).

## 5. Review against the brief

| First idea | Why it was generic | What it became |
|---|---|---|
| A start page of four stat tiles (lists, in transit, delivered, returns) with big numbers | The default "big number, small label" dashboard; it says how much, not what to do next | The Next step card with the recipient and address, the queue panel of MASTER 11.5, and the Today band |
| A bottom tab bar for phones | Common for delivery apps, but a second frame for one role breaks "one LMS" (MASTER 16) | The shared drawer frame; the one main action is always in the first screen instead |
| A map of the round | Decorative here: the sample addresses are made up and place names are not allowed (brief 3.6) | The address in large type and a "Call" link |
| One long outcome form with signature, photo, reason and note together | Mixes two outcomes; a failed attempt would show proof boxes it never needs | Two tabs, each with its own main button and its own rule |
| Red buttons for "Record failed attempt" and "Close list" | Red means loss (MASTER 3.3); these finish normal work | Main and secondary buttons with a confirm window that names the order |
| Status chips coloured per delivery state on whole cards | Status colour as a card background (MASTER 16) | Badges and flags only; cards stay white |

The one memorable element stays the next stop; the rest follows MASTER so a person who also picks in the
warehouse finds the same frame, scan box, counts and words.
