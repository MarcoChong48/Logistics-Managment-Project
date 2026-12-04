# LMS design system: "Evergreen and apricot on a linen desk"

> **This file is the design system of every web page of the Logistics Management System (LMS):** the Admin
> pages, built first in `GrandProject/AdminWebApp/`, and the pages of the Client, the Warehouse Worker and the
> Delivery Worker, plus the shared pages (log in, welcome, change password). A person who works in two roles
> must find the same frame, parts, words and colours in both. Start with Section 0.

**Version:** 2.0, 2026-11-23. Versions 1.x described the Admin web app only (history in Section 20).
**Reference build:** `GrandProject/AdminWebApp/` (React 19, Tailwind CSS 4, Vite). Every rule in this file is
used there, so any rule can be seen working by running that app (`npm install`, `npm run dev`; the sample
accounts are in its `README.md`). Appendices A to C hold the code of the look, so this file also works alone.
**Feel (the brief):** calm, warm and motivating; every number and every small text highly readable. Calm comes
from a linen desk, an evergreen frame, generous spacing and very little motion. Warmth comes from warm
neutrals, warm ink and apricot signals. Motivation comes from progress counted from real data: what waits for
the person, what they finished today, and a clear "All clear" when a queue is empty.

---

## Contents

0. How to use this file
1. Principles
2. Decision guide
3. Colour
4. Status words, badges and flags
5. Typography
6. Spacing, sizes and radius
7. Elevation
8. Motion
9. Layout, breakpoints and devices
10. The frame
11. Page kinds
12. Parts
13. Words
14. Privacy and roles
15. Accessibility
16. Anti-patterns
17. Engineering
18. Checklists
19. Additions by system
20. History
- Appendix A. Tokens (`tokens.css`)
- Appendix B. Base styles (`src/index.css`)
- Appendix C. Class recipes of the parts

---

## 0. How to use this file

### 0.1 What is fixed and what each system decides

| Fixed for every system (never changed for one system) | Decided by each system, inside these rules |
|---|---|
| Colour tokens and the seven status families | Which pages exist, from the system's backend context and its current pages |
| Fonts, type scale, spacing, radius, shadows, motion | The entries and groups of its side menu |
| The frame: side menu, top bar, drawer, skip link | Which parts each page uses (Section 2 decides most cases) |
| Every part of Section 12 and how it behaves | New status words for new stored values (Section 4.3), added to Section 4 |
| The words of Section 13 and the status words of Section 4 | The main device of its role (Section 9.3) |
| Breakpoints and how tables turn into cards | What its role may see (from its backend context, Section 14) |
| Accessibility, privacy and test rules | Its sample data, inside the rules of Section 17.4 |

### 0.2 Quick start for a new system

1. Read the system's backend context and its current pages. List every function, test tools included: a
   redesign keeps all of them.
2. Start from the reference build: copy `design-system/lms-admin/tokens.css`, `src/index.css`,
   `src/components/`, `src/lib/` and the scripts in `tests/` from `GrandProject/AdminWebApp/`. Without that
   folder, rebuild the same base from Appendices A to C. Never change a token value for one system.
3. Build the frame of the role (Section 10): the wordmark, the menu groups, counters only on pages where work
   waits for the person.
4. Give every job its own page and choose its kind (Section 11).
5. Look up every design choice in the decision guide (Section 2) and use what it says.
6. Write the words with Section 13 and the status words with Section 4.
7. Fill every page with realistic sample data (Section 17.4).
8. Check with the tests and the checklists (Sections 17.5 and 18).
9. Write every new part, status word or rule into Section 19 of the master copy, with the date and the reason.

### 0.3 One master copy

The master copy is `GrandProject/AdminWebApp/design-system/lms-admin/MASTER.md`. A system that adds something
writes it into its entry in Section 19, so every system reads one file. Changing an existing rule or token
changes every system: record it in Section 20 and bring every built system up to date, or do not make the
change. A chat that has only an attached copy of this file writes its additions into its Section 19 entry and
hands that entry back to be merged into the master copy.

### 0.4 What decides what

1. The role's backend context and the agreed plans decide which data, actions and rules exist.
2. This file decides how they look, read and behave.
3. Where this file has no answer, Section 2.2 ("When nothing fits") says what to do.

---

## 1. Principles

1. **The next action is the most visible thing on the page.** Work that waits for the person comes first;
   facts sit beside the decision or action they inform.
2. **Calm by default, colour only with meaning.** Large areas are linen and white. Colour marks an action
   (teal), a state (the seven status families), a warning about loss (red), or progress and "your turn"
   (apricot).
3. **Readable numbers and small text.** One highly legible font with tabular figures. No text under 12 px;
   help text and sub-lines are at least 13 px.
4. **Every button has words.** An icon may stand next to the words, never alone.
5. **Honest and deliberate.** A blocked action says why. An action that ends something needs a confirm
   window, and a decision that ends something needs a reason. Nothing reports a success that did not
   happen, and every progress count comes from real data.
6. **Privacy by role.** A page shows only what its role needs (Section 14).
7. **One LMS.** The same thing has the same name, badge, place and part on every page of every role.
8. **Works everywhere.** Phone (390 px) to wide desktop (1440 px and more); keyboard first; screen readers;
   reduced motion; fonts bundled, nothing loaded from an outside address.

---

## 2. Decision guide

### 2.1 Common decisions

**Pages**

| You need | Use | Not | See |
|---|---|---|---|
| A new job for the role | Its own page with its own menu entry | Tabs or sections that hold different jobs on one page | 11 |
| One thing in detail (an order, a task) | A detail page opened from its list, with "Back to …" above the title; its list stays the current menu entry | A menu entry for the detail page | 11.3 |
| The first page after log in | A start page: what waits for the person first, then today's progress, then what to keep an eye on | Decorative charts, greetings, slogans | 11.5 |
| Creating or changing one thing with up to about six fields | A form window opened by a worded button | A separate page | 12.10 |
| Entering something with many fields or groups (an order, a delivery outcome) | A form page: one card per group of fields, a summary card beside it, one main button at the end | A long window that scrolls | 11.4 |
| "Are you sure?" before something ends | A confirm window that names the thing and lists what changes | The browser's own `confirm()` | 12.10 |
| A page before log in, or one that stands alone | A page without the frame (brand panel and form) | The full frame | 11.7 |
| Tools that make test data | A "Test tools" page in the menu group "Testing", only in test mode | Test buttons on work pages | 11.6 |

**Actions**

| You need | Use | Not | See |
|---|---|---|---|
| The one action the page exists for | The main button (teal): at most one per page and one per window; a page that is only read has none | Two teal buttons | 12.3 |
| Any other action | A secondary button | | 12.3 |
| "Clear", "Show all" and other text-like actions | A quiet button | A link that looks like a button | 12.3 |
| One to three decisions on each row of a work list | Small buttons in the row, named with their row ("Reject request for order ORD-10227") | An Actions menu | 12.7 |
| Several or rarely used actions on each row of a long list | One "Actions" menu per row; dangerous lines last, in red, after a divider | A row of many buttons | 12.8 |
| An action in a row that ends something or switches it off | A danger (outline) button that opens a confirm window, whose confirm button is danger (filled) | A red button that acts at once | 12.3, 12.10 |
| An action the rules do not allow yet | A blocked button: it looks switched off, stays reachable, and a line under it says why and links to where it is fixed | Hiding the button; a switched-off button without a reason | 12.3 |
| A decision that needs a reason | A reason field (at least 5 characters); the confirm button stays off until it is ready, and a line says what is missing | Checking only after the click | 12.10 |
| Going to another page | A link (`TextLink`, `ButtonLink`) | A button that changes the address | 12.4 |
| Downloading the rows of a list | "Download CSV" in the page header (list pages) or in the card header (work pages); it downloads the rows the filters show | A download hidden in a menu | 12.3 |

**Lists and tables**

| You need | Use | Not | See |
|---|---|---|---|
| A long list people search | A list page: search and filters with labels, a list table, a pager of 20 rows; filters, tab and page live in the address | Endless scrolling; filters that vanish on reload | 11.2, 12.7 |
| Cases someone must decide or act on | A work page: rows that wait for the reader first, a segmented filter with counts, a decided row that keeps its place and shows its outcome | Sorting by date alone | 11.1, 12.7 |
| Rows on a phone | Cards: below 768 px for list tables, below 1280 px for work tables | A table that scrolls sideways on a phone | 9, 12.7 |
| A list with nothing in it | An empty state (icon, one sentence, "Clear filters"), or "All clear" for an empty work queue | An empty table head | 12.12 |
| A few counts on a start page | A queue panel, number lines or the route | Charts | 12.11 |

**States**

| You need | Use | Not | See |
|---|---|---|---|
| The state of a thing | A status badge with plain words and its family | Coloured text; a badge without words | 4, 12.6 |
| One more fact about a thing ("Low stock") | A flag | A second badge | 4.4, 12.6 |
| The normal, in-use state ("Active") | Muted text | A green badge on every row | 4.2 |
| A case that waits for the reader's own decision | The Turn family (apricot), a counter on the menu entry, "need you" links on the start page | Red | 4.3, 10.1 |
| Something that waits for somebody else or for time | The Waiting family | | 4.3 |
| Something that went wrong or is blocked | The Problem family; red error text | | 4.3 |
| How far one thing has come through fixed steps | Progress steps (the journey) with a "Now:" line | A row of badges | 12.11 |
| A count that grows ("3 of 5 picked") | A progress bar with its words beside it | A bar without words | 12.11 |
| An empty value | A muted "-" (screen readers hear "None") | "N/A", "null", an empty cell | 13.6 |

**Input**

| You need | Use | Not | See |
|---|---|---|---|
| A field | The label above, the input, a help line, an error line; the placeholder only shows an example | A placeholder as the label | 12.5 |
| Choosing one of up to about five filters of a list | A segmented filter with counts | A select | 12.7 |
| Choosing one of many options | A select | A long column of radio buttons | 12.5 |
| Yes or no | A tick box with words | A switch | 12.5 |
| A scanned or typed code (SKU, package code) | The scan box | A plain text field | 12.14 |
| Photo or signature proof | The capture box | A plain file field | 12.15 |
| A quantity on each row | A number field in the row | A select of numbers | 12.16 |
| A password | The password field with "Show", the rules checked while typing, a strength scale that only advises | A strength meter that blocks | 12.5 |
| A secret shown once (a temporary password) | A secret box with "Copy" | A toast | 12.5 |

**Feedback**

| You need | Use | Not | See |
|---|---|---|---|
| A decision or action on a page worked | A toast that names the thing and the result; the row shows its new state | A toast that only says "Done" | 12.9 |
| An answer while a window stays open | A message inside the window (`MessagePlace`); focus moves to the first field to fix | A toast behind the window | 12.9, 12.10 |
| A fixed rule the reader should know | A note (information icon, muted words) | A warning colour | 12.9 |
| Work that runs | The button shows a spinner and "Saving…" and keeps its width | A full-page spinner | 12.3 |
| A page that loads | "Loading the page…" | A blank page | 17.3 |
| A session that will end | The "Session ending soon" window two minutes before | A silent log-out | 10.3 |

**Words**

| You need | Use | Not | See |
|---|---|---|---|
| A button | A verb and the thing, 1 to 5 words ("Approve redelivery") | OK, Yes, Submit, Continue, Learn more, Click here | 13.2 |
| A stored word on a page | Its plain words from Section 4 | The stored word (`READY_FOR_PICKUP`) | 4.2 |
| A new stored word | Split at the underscores, first letter capital ("Ready for pickup"); its family from Section 4.3; written into Section 4 | A new colour | 4.3 |
| A time | `2026-11-12 09:14` | "2 hours ago" alone (an age may stand beside the time) | 13.5 |
| Money | `HKD 1,234.50` | `$1234.5` | 13.5 |

### 2.2 When nothing fits

1. Use an existing part with other content.
2. Combine existing parts (a card with a fact list and a progress bar).
3. Make a new part from the tokens only: no new colour, font, size, radius, shadow or motion. It has words on
   every control, the focus ring, 40 px targets (44 px on touch screens), a phone layout and reduced motion.
4. Write it into Section 19 (what it is, when to use it, why, where it is used), so the next system reuses it.

### 2.3 Questions to answer for every page

- What is the one job of this page, and which is its main button, if any?
- What waits for the reader here, and does it come first?
- Which actions are dangerous (they end something for good or switch it off)?
- List page or work page? Table or cards at this width?
- Badge, flag or plain text for each value?
- What does a phone show first, and what does the person do there?
- What does the page say when it is empty, loading, refused or blocked?

---

## 3. Colour

All pairs below were measured (WCAG 2 contrast ratio). Text needs 4.5:1; meaningful graphics and control
edges need 3:1. The code of every token is in Appendix A.

### 3.1 Neutrals (warm paper)

| Token | Hex | Use | Measured |
|---|---|---|---|
| `paper` (linen) | `#F3F2ED` | Page background | ink 14.43, muted 6.32, subtle 5.09, teal 5.44 |
| `surface` | `#FFFFFF` | Cards, tables, windows, inputs | ink 16.17, muted 7.09, subtle 5.71 |
| `sunken` | `#F1EFE9` | Table header row, inset blocks, heads of parts | ink 14.07, muted 6.16, subtle 4.96 |
| `sand` | `#E8E5DB` | Switched-off buttons, quiet fills (never behind an input) | ink 12.83, muted 5.62 |
| `track` | `#ECE8DF` | Progress bar track | apricot fill 3.55, teal 4.99 |
| `hover` | `#F7F6F1` | Row and menu-line hover | ink 14.95, muted 6.55 |
| `line` | `#E2DED3` | Hairlines between rows and around cards (decorative) | - |
| `line-strong` | `#CDC7B8` | Dividers on sunken areas, the route line (decorative) | - |
| `field-line` | `#8C8278` | Edges of inputs, selects, tick boxes, secondary buttons | 3.76 on surface, 3.36 on paper, 3.27 on sunken |
| `ink` | `#24201C` | Main text (warm near-black) | see above |
| `ink-muted` | `#5F574F` | Secondary text, column titles, help text | 7.09 on surface |
| `ink-subtle` | `#6E655C` | Placeholders and examples in inputs | 5.71 on surface |

### 3.2 Brand and action colours

| Token | Hex | Use | Measured |
|---|---|---|---|
| `teal` | `#0F6E66` | Main button, links, current tab, chosen state, focus ring | white on it 6.10; on surface 6.10; on paper 5.51 |
| `teal-hover` | `#0B5B54` | Hover of teal buttons and links | white on it 7.96 |
| `teal-press` | `#094A45` | Pressed teal button | - |
| `teal-tint` | `#E2F0EC` | Chosen filter, information message background | teal-hover text on it 6.79 |
| `evergreen` | `#173A36` | Side menu and brand panel (the frame) | cream 10.55, white 12.39 |
| `evergreen-hover` | `#21504A` | Side menu hover | cream 7.74 |
| `evergreen-active` | `#2A5E57` | Current side menu entry | cream 6.30, apricot bar 4.06 |
| `cream` | `#F3ECE0` | Text on the side menu | 10.55 |
| `menu-label` | `#A9C2BB` | Group labels in the side menu | 6.56 |
| `apricot` | `#F0B47A` | Focus ring and current-entry bar in the side menu; counters | 6.79 on evergreen |
| `apricot-fill` | `#B5651D` | Meaningful progress fills | 4.34 on surface, 3.55 on track, 3.72 on apricot-tint |
| `apricot-tint` | `#FCEBD8` | Warm highlight backgrounds (today's progress, "need you" links) | - |
| `terracotta` | `#8A4310` | Text on `apricot-tint` | 6.23 |
| `danger` | `#B42318` | Dangerous buttons and menu lines, error text | white on it 6.57; on surface 6.57 |
| `danger-hover` | `#931B12` | Hover of danger buttons | white on it 8.73 |
| `danger-tint` | `#FCE9E6` | Error message background, danger line hover | danger on it 5.62 |

### 3.3 Rules for colour

- Teal means "you can press this" or "you are here". It is never a status.
- Red means "this ends something or switches something off" (buttons) or "this went wrong" (error text). A
  filled red button only appears as the confirm button of a dangerous window.
- Apricot means progress and things that wait for you (counters, today's progress, the Turn family, the
  "3 need you" links). It never marks an error.
- The status families appear only inside badges, flags, status dots, the route and messages. Never as the
  background of a card or a page.
- **No role gets its own colour.** The role shows in the wordmark and the menu, never in an accent colour.
- No dark mode: every LMS page is light (`color-scheme: light`).

---

## 4. Status words, badges and flags

A status is never shown by colour alone: it is always a badge or a flag with its words. The same stored word
always has the same words on every page of every role.

### 4.1 The seven families

| Family | Meaning | Background | Text | Dot | Text on background |
|---|---|---|---|---|---|
| Turn (apricot) | A case that waits for the reader's own decision (Section 4.3) | `#FCEBD8` | `#8A4310` | `#B5651D` | 6.23 |
| Waiting (amber) | Waits for somebody else or for time | `#FBEFD7` | `#774700` | `#C98516` | 6.86 |
| Warehouse (blue) | Work is going on; the thing is in the warehouse | `#E3EDFA` | `#1C4C8A` | `#3A78D0` | 7.25 |
| Road (violet) | With a Delivery Worker, on the way | `#EDE7FA` | `#4C3394` | `#7656D2` | 7.88 |
| Done (green) | Finished well, or in normal use | `#E0F1E5` | `#1C5F35` | `#3A9659` | 6.53 |
| Problem (red) | Failed or blocked | `#FBE4DF` | `#972A1D` | `#D2493B` | 6.48 |
| Closed (stone) | Ended, switched off, unknown, or a neutral fact | `#EEEAE4` | `#544D46` | `#968C82` | 6.94 |

### 4.2 Status words

The words on the badge are the stored word split at the underscores, with a capital first letter, except where
the table says otherwise. Families marked "Turn (Admin)" are Turn on the pages of the role that decides the
case and Waiting on every other role's pages (Section 4.3).

| Kind of thing | Stored word | Words on the badge | Family |
|---|---|---|---|
| Order status | `AWAITING_PAYMENT` | Awaiting payment | Waiting |
| Order status | `READY_FOR_PICKING` | Ready for picking | Warehouse |
| Order status | `PICKING` | Picking | Warehouse |
| Order status | `READY_FOR_PICKUP` | Ready for pickup | Warehouse |
| Order status | `SHIPPED` | Shipped | Road |
| Order status | `OUT_FOR_DELIVERY` | Out for delivery | Road |
| Order status | `DELIVERY_FAILED` | Delivery failed | Problem |
| Order status | `READY_FOR_REDELIVERY` | Ready for redelivery | Warehouse |
| Order status | `DELIVERED` | Delivered | Done |
| Order status | `CANCELLED` | Cancelled | Closed |
| Account status | `ACTIVE` | Active (muted text in lists, Section 4.5) | Done |
| Account status | (a 15-minute lock is running) | Locked, 12 min left | Waiting |
| Account status | `LOCKED` (an old stored value) | Locked (old status) | Waiting |
| Account status | `BANNED` | Banned | Problem |
| Account status | `INACTIVE` | Deactivated | Closed |
| Product listing | `ACTIVE` | Active (muted text in lists) | Done |
| Product listing | `INACTIVE` | Inactive | Closed |
| Payment | `PENDING` | Pending | Waiting |
| Payment | `ACCEPTED` | Accepted | Done |
| Refund | `REQUESTED` | Requested | Waiting |
| Refund | `PENDING` | Pending | Waiting |
| Refund | `REFUNDED` | Refunded | Done |
| Refund | `FAILED` | Failed | Problem |
| Payment provider's answer | `UNKNOWN` | Unknown | Closed |
| Shortage case | `OPEN` | Open | Turn (Admin) |
| Shortage case | `WAITING_RESTOCK` | Waiting restock | Waiting |
| Shortage case | `RESOLVED` | Resolved | Done |
| Picking task | `IN_PROGRESS` | In progress | Warehouse |
| Picking task | `PACKED` | Packed | Done |
| Where a package is | `WAREHOUSE` | Warehouse | Warehouse |
| Where a package is | `DELIVERY` | Delivery | Road |
| Scan result | `ACCEPTED` | Accepted | Done |
| Scan result | `REJECTED` | Rejected | Problem |
| Scan result | `REVERSED` | Reversed | Closed |
| Client request | `PENDING` | Pending | Waiting |
| Client request | `APPROVED` | Approved | Done |
| Client request | `REJECTED` | Rejected | Problem |
| Client request | `WITHDRAWN` | Withdrawn | Closed |
| Log result | `SUCCESS` | Success | Done |
| Log result | `FAILURE` | Failure | Problem |
| Failed delivery (built by the page) | not returned yet | Waiting for return | Waiting |
| Failed delivery (built by the page) | a client request waits for a decision | Needs decision | Turn (Admin) |
| Failed delivery (built by the page) | returned, no client request | Waiting for client | Waiting |
| System health | the database answers | Connected | Done |
| System health | the database does not answer | Not connected | Problem |

A word used for several kinds of thing has one family everywhere: `PENDING` is always Waiting, `IN_PROGRESS`
always Warehouse, `ACCEPTED` and `DELIVERED` always Done, `FAILED` and `REJECTED` always Problem, `CANCELLED`
always Closed. An unknown word is Closed. Role names ("Client", "Warehouse Worker", "Delivery Worker",
"Admin") are plain text, never badges.

### 4.3 Choosing the family of a new word

Go down this list and take the first family that fits:

1. **Turn**: a case that stops the normal flow until the reader of this page chooses between outcomes (a
   shortage case, a client request after a failed delivery). Turn is the one family that depends on the
   reader: on the pages of the role that decides, the case is Turn; on every other role's pages the same
   word is Waiting. Normal work in the flow is never Turn: an order that is ready for picking stays
   Warehouse on the Warehouse Worker's pages too, and the person's next step shows as the row's button and
   the menu counter, not as a colour.
2. **Waiting**: waits for somebody else or for time.
3. **Problem**: failed, refused or blocked.
4. **Warehouse**: work is going on inside the warehouse.
5. **Road**: with a Delivery Worker, on the way.
6. **Done**: finished well, or the normal in-use state.
7. **Closed**: ended, switched off, unknown, or a neutral fact.

Write every new word into the table of Section 4.2 (through the system's entry in Section 19).

### 4.4 Flags

A flag is one more fact about a thing, never its state.

| Flag | Family | Meaning |
|---|---|---|
| Low stock | Waiting | The available stock of a product is below its low-stock level |
| Shortfall 2 | Problem | More units are reserved than exist; the number is the difference |
| Open case | Turn (Admin) | An order has a case that waits for a decision |
| Open shortage case | Turn (Admin) | An order has a shortage case that is not closed |
| Review | Turn (Admin) | A delivery failed at least twice |
| Reminder due | Waiting | A returned package has waited 3 days for the client's answer |
| Final review | Turn (Admin) | A returned package has waited 7 days for the client's answer |
| Worker not active | Problem | The worker's account is banned or deactivated |
| Temporary password | Closed | The temporary password of the account has not been used yet |
| Super admin | Closed | The account is the super admin; no other Admin can change it |
| Test mode | Waiting | The system runs in test mode (in the top bar and on Test tools) |
| New | Closed | A notice that was not read yet (notice list, Section 12.18) |

### 4.5 Badge, flag or plain text

- The state of the thing is a badge; one more fact is a flag; everything else is plain text.
- The normal, in-use state of a list ("Active" accounts and products) is muted text: badges are kept for the
  states the reader should notice (locked, banned, deactivated, inactive).
- A badge and a flag never look alike: a badge is a pale pill with a dot; a flag is a white tag with a thin
  edge of its family's dot colour and no dot.
- At most one badge per value; a second status of the same row (payment, refund) is a sub-line with plain
  words ("Refund 12, order cancelled"), not a second pill, unless it is the column's own value.

---

## 5. Typography

| Role | Font | Why |
|---|---|---|
| Everything: titles, UI, body, tables, numbers | **Atkinson Hyperlegible Next** (variable 200-800, bundled with `@fontsource-variable/atkinson-hyperlegible-next`) | Built for legibility: 0 and O, 1, l and I are clearly different; large x-height; tabular figures (`tnum`), which every table and number turns on. Hierarchy comes from size and weight. |
| Raw values and codes typed by machines (log old and new values, temporary password, scanned codes) | **Atkinson Hyperlegible Mono** (variable, `@fontsource-variable/atkinson-hyperlegible-mono`) | Same family, monospaced, clear zero. Never used for labels. |

Fonts are installed from npm and bundled into the build. Nothing loads from an outside address.

### 5.1 Type scale

| Use | Token | Size / line height | Weight |
|---|---|---|---|
| Page title (h1) | `text-page-title` | 24/32 on phones, 28/36 from 768 px, tracking -0.01 em | 700 |
| Section title (h2, for example "Stage 6") | `text-section-title` | 20/28 | 650 |
| Card title (h2 or h3) | `text-card-title` | 17/24 | 650 |
| Title of a part inside a card | `text-part-title` | 15/22 | 650 |
| Body, table cells, inputs | `text-body` | 15/22 (inputs 16 px on phones, so browsers do not zoom) | 400 |
| First cell of a row (the thing's name) | `text-body` | 15/22 | 650 |
| Buttons | `text-body`, small buttons `text-label` | 15/22 and 14/20 | 600 |
| Field label | `text-label` | 14/20 | 600 |
| Column title, sub-line, help text, notes | `text-small` | 13/18 | 400 (column title 600) |
| Status badge | `text-small` | 13/18 | 600 |
| Flag, counter, menu group label | `text-flag` | 12.5/16 | 650 |
| Big number | `text-big-number` | 34/40 (28/32 in the queue panel) | 700 |
| Raw values | `font-mono` | 13/20 | 400 |

The pages without the frame use the page title as well; `text-greeting` (32/40) is defined but not used.

Rules: sentence case everywhere ("Download CSV", "Last login"); only LMS, ID, QR, SKU, IP, HKD, CSV and data
such as `ORD-10229` keep capitals. Tables, counters, pagers and every money value use tabular figures. Numbers
in tables are right-aligned. Reading text stays under 75 characters a line. Headings use `text-wrap: balance`,
paragraphs `text-wrap: pretty`.

---

## 6. Spacing, sizes and radius

- **Base unit 4 px.** Steps used: 4, 8, 12, 16, 20, 24, 32, 40, 48.
- **Page padding:** 16 px (phone), 24 px (from 640 px), 32 px (from 1024 px). Blocks of a page stand 20 px
  apart (24 px from 1024 px).
- **Card:** padding 16 px (phone), 20 px (from 768 px). Card header 14 px above and below.
- **Table:** cells 12 px left and right (the first and last 16 px, 20 px from 768 px), 12 px above and below
  (column titles 10 px); a row of one line is about 47 px high.
- **Controls:** buttons, inputs and selects 40 px high (44 px on touch screens); small buttons 34 px (40 px on
  touch). Every touch target is at least 40 px, with 8 px between targets. On touch screens a text link gets a
  40 px tall hit area without moving the line.
- **Frame:** side menu 256 px wide from 1024 px; top bar 60 px high (56 px on phones).
- **Windows:** 520 px wide (wide windows 640 px), full width minus 16 px on phones, scrolling inside.
- **Radius:** `chip` 8 px (flags, small boxes), `control` 10 px (buttons, inputs, menu lines), `card` 14 px
  (cards, menus, toasts), `window` 18 px (windows), full (badges, counters, avatars, segmented filters).

---

## 7. Elevation

Warm, soft and rare. Cards are flat: a 1 px `line` hairline and no shadow. Only things that float have a
shadow.

| Token | Value | Use |
|---|---|---|
| (none) | 1 px `line` border, no shadow | Cards, tables, panels |
| `shadow-raised` | `0 10px 28px -8px rgb(36 32 28 / 0.20), 0 2px 6px rgb(36 32 28 / 0.06)` | Actions menus, toasts, the skip link |
| `shadow-window` | `0 28px 56px -16px rgb(36 32 28 / 0.32), 0 4px 12px rgb(36 32 28 / 0.08)` | Windows |
| Backdrop | `rgb(23 32 30 / 0.45)` | Behind a window or the drawer |
| Pinned table column | 1 px line and a soft 8 px shadow on its inner side | The first and the Actions column of a table that scrolls sideways |

---

## 8. Motion

Only state changes move. Nothing loops or bounces, nothing moves because the page scrolled, and nothing slides
in when a page opens.

| What | Motion | Time and easing |
|---|---|---|
| Hover on buttons, links, rows, menu lines | Colour change | 120 ms ease-out |
| Button press | Moves 1 px down | at once |
| Window opens | Fades in, grows from 97 % to 100 %; backdrop fades | 180 ms `cubic-bezier(0.2, 0.7, 0.2, 1)` (`ease-calm`) |
| Actions menu opens | Fades in and moves 4 px down | 140 ms ease-out |
| Toast appears | Fades in and moves 8 px down; leaves after 6 s, waits while the pointer rests on it, leaves 3 s after the pointer moves away | 200 ms |
| Tab change | The teal underline slides to the new tab (`transform` only) | 160 ms |
| Progress bar fills | The fill is uncovered with `clip-path`, keeping its rounded end | 400 ms ease-out |
| Side menu drawer (phones, tablets) | Slides in from the left | 200 ms |
| A decided row | Its background fades from pale green to white | 2.4 s ease-out |
| Busy button | A small spinner turns | 0.8 s, only while the request runs |

With `prefers-reduced-motion: reduce` every duration becomes 0.01 ms. Scroll reveals, counting-up numbers and
parallax are not used: in a working tool, content must be there at once.

---

## 9. Layout, breakpoints and devices

### 9.1 Breakpoints

| Width | Frame | List tables | Work tables |
|---|---|---|---|
| under 768 px (phones) | Top bar with "Menu"; the side menu is a drawer over the page | Cards: one row is one card, each value with its column title above it, two values side by side | Cards, as for list tables |
| 768 to 1023 px (tablets) | Same as phones | Real tables; a wide one scrolls sideways inside its card with the first and the Actions column pinned | Cards, four values to a line, decision buttons in one row |
| 1024 to 1279 px | Fixed side menu (256 px) and top bar | As on tablets | Cards (the work area is 704 to 960 px wide, too narrow for facts and decision buttons side by side) |
| 1280 px and more | Same | Real tables that fit without scrolling | Real tables that wrap instead of scrolling |

### 9.2 Layout rules

- The work area is at most 1400 px wide and starts at the left. The page never scrolls sideways.
- The page header puts its buttons beside the title from 768 px and below it on phones (full width).
- Two cards side by side only from 1024 px; below that they stack in reading order (the decision first).
- Tiles or number lines stand three side by side only from 1280 px; below that they are full-width lines.
- A card header keeps its controls on the right when they fit and starts them at the left edge when they wrap.
  A quiet text button in a header is pulled out by its own padding (`-mx-2`), so its words line up with the
  card's edge.
- A list table has a minimum width that fits the work area at 1280 px (940 px is the widest used).

### 9.3 Devices by role

Plan every page for the main device of its role first, then check every width. These are the team's working
assumptions; the role's owner confirms them.

| Role | Main device | What follows |
|---|---|---|
| Admin | Desktop or laptop (1280 px and more), sometimes a phone | Real tables from 1280 px; cards below; the dashboard puts the work queue first |
| Client | Phone first, also desktop | One column on phones; the summary of an order stands under the form on phones and beside it from 1024 px; the one main action (pay, choose redelivery) is visible without searching |
| Warehouse Worker | Tablet or handheld scanner (768 to 1024 px), also desktop | Touch targets 44 px; the scan box at the top of a task page; work rows as cards below 1280 px |
| Delivery Worker | Phone (390 px), on the move | Every list is cards; actions at the bottom of each card; capture boxes full width; nothing depends on hover |

---

## 10. The frame

Every page after log in sits in the same frame. Reference: `src/components/Frame.tsx`.

### 10.1 Side menu

- Evergreen background, cream words. At the top the **wordmark**: the route mark (three stops on a line, the
  last one apricot) and the system name. The names are "LMS Admin", "LMS Client", "LMS Warehouse" and
  "LMS Delivery". The wordmark carries `translate="no"`.
- Entries: a Lucide icon (18 px) and words. The start page comes first, without a group label. The other
  entries stand in groups named by the kind of work (Admin: "Work to do", "Manage", "Look up", "Testing").
  The first group, "Work to do", holds the pages where work waits for the person. The group "Testing" with
  "Test tools" comes last and only in test mode.
- Current entry: `evergreen-active` background, a 3 px apricot bar on its left edge, bold words,
  `aria-current="page"`. A detail page keeps its list's entry current.
- **Counters** only on the entries of "Work to do": an apricot pill with ink numbers, "99+" above 99, none at
  0, and an `aria-label` such as "Delivery cases, 3 waiting".
- **Today block** at the foot of the menu: a truthful count of the person's work today with a progress bar
  (Admin: "2 decided, 8 still open"). A role shows it only when the count comes from real data.
- From 1024 px the menu is fixed and 256 px wide; below 1024 px it is a drawer (a `<dialog>`) opened by the
  "Menu" button, closed by "Close menu", Escape or choosing a page. The drawer's foot holds "Logged in as",
  the username, "Change password" and "Log out".

### 10.2 Top bar

Linen background, a hairline below. From left to right: "Menu" (below 1024 px), the flag "Test mode" (only in
test mode), a spacer, the session timer ("Session ends in 14 min"; only the last two minutes count seconds,
"1:45", on an apricot pill), the user chip (initials and username), the link "Change password" and the small
button "Log out". On phones the bar keeps "Menu", "Test mode", the timer as "14 min" and "Log out"; the rest
moves into the drawer.

### 10.3 Session ending

Where a role has a timed session, two minutes before it ends a window "Session ending soon" says when it
ends, with "Stay logged in" (main) and "Log out". When the time runs out the person lands on the log in page
with a notice that says why. Each request the person makes starts the timer again.

### 10.4 Skip link and landmarks

"Skip to main content" is the first focus stop; it slides in on focus and leads to `main`. The frame uses the
landmarks `nav` (named, for example "Admin pages"), `header` and `main`.

---

## 11. Page kinds

Every page is one of these kinds and starts with the page header (Section 12.1).

### 11.1 Work page

Cases or tasks the reader must decide or act on (Admin: Warehouse cases, Delivery cases, Refunds).

- Page header: the title and a count line that says what waits ("3 need a decision").
- One card per kind of case: a card header with the title, the count and at most one control (a filter or
  "Download CSV"); under it a segmented filter with counts; an optional strip with a fixed rule (a note); then
  the work table (cards below 1280 px).
- Rows that wait for the reader come first. Each row shows the facts that the decision needs and its buttons.
- After a decision the row keeps its place for this visit, shows its outcome badge and a line such as
  "Waiting restock, by admin_main, 2026-11-12 09:16", and a toast names the result.
- A blocked decision keeps its button (blocked) with the reason and a link to where it is fixed; the page it
  leads to highlights that row and offers a way back ("Back to delivery cases").
- An empty queue shows "All clear" and one sentence of what that means.

### 11.2 List page

A long list people search (Admin: Users, Products, Orders, Logs).

- Page header: the title, a count line ("42 accounts", or "12 orders of 265" while filtered), the actions of
  the page ("Download CSV", and the main button that creates a new thing, "Create user").
- One card: the filter bar (a search box and labelled filters, "Clear" while a filter is on), an optional
  strip with a note, the list table, the pager.
- Each row is a link to its detail page or has one "Actions" menu. Filters, tabs and the page number live in
  the address, so a reload or a shared link keeps them.

### 11.3 Detail page

One thing, opened from a list (Admin: the order page).

- "Back to …" above the title; the title names the thing ("Order ORD-10229") with its state badge beside it;
  a count line with its key facts ("Client client_0459, HKD 80.00").
- First the journey or progress steps with a "Now:" line that says where the thing is and, when something
  waits, links to where it is decided.
- Then cards: a fact card first, then the parts of the thing as cards with small tables, a timeline last.
  Two short cards may stand side by side from 1024 px.

### 11.4 Form page

Entering something that needs more room than a window (for example placing an order, recording a delivery
outcome, a stock count). Not used by the Admin pages yet.

- One card per group of fields. A summary card stands beside the form from 1024 px and under it on phones.
- One main button at the end of the last card (or in the summary card), named with the action ("Place
  order").
- Errors stay next to their fields; after a refused save, focus moves to the first field to fix.
- Prefer one page of cards to steps. When steps cannot be avoided, the count line says "Step 2 of 3: Delivery
  details".

### 11.5 Start page

The first page of a role (Admin: Dashboard).

- Page header: the title and one count line ("8 cases wait for a decision", or "Nothing waits for a decision.
  All clear."), "Last loaded 09:14" and "Refresh".
- First the work queue panel ("Work to do"): one line per queue with what it holds, its count and "Open" to
  the filtered work page; "Also check" lines under it.
- Beside it from 1024 px: today's progress ("2 decided"), then reference blocks (system health).
- Then the route of the role's things (Section 12.11) and "keep an eye on" lists (low stock). Every number is a
  link to its list. Nothing decorative.

### 11.6 Tools page

Test tools (Admin: Test tools). Only in test mode, in the menu group "Testing".

- Page header with the flag "Test mode" and one line on what the tools do.
- A stage list (sticky beside the tools from 1280 px, a select "Go to a stage" below that) and one section per
  stage.
- One card per tool: title, one sentence, "How to use" (a disclosure with Creates, Before, See it on, Next),
  the fields, one button named with the tool, and the result as a message inside the card naming what was
  made. A tool that removes data is a danger card with a typed confirmation ("Type REMOVE to confirm").

### 11.7 Page without the frame

Log in, welcome, change password, and other pages that stand alone (reference: `src/pages/AuthLayout.tsx`).

- From 1024 px an evergreen brand panel (wordmark, "Logistics Management System", a drawn delivery round)
  stands beside the form; on phones the panel is a band above it.
- The form is one column, at most 420 px wide. A message place sits above the form and is always in the page
  (it starts empty), so its messages are read out.
- A page shared by all roles shows "LMS" and "Logistics Management System" without a role name; a role's own
  app may show its wordmark.

### 11.8 States every page needs

| State | What the page shows |
|---|---|
| Loading | "Loading the page…" where the content will be |
| Empty | An empty state or "All clear" (Section 12.12) |
| Filtered to nothing | "No … match these filters." and "Clear filters" |
| Refused | The message of the refusal inside the window or above the form; focus on the field to fix |
| Blocked | The blocked button and its reason line |
| Not found | "Page not found": "This address does not lead to an … page." and a way back |
| Not allowed | The welcome page with "You are not allowed to open that page." |
| Long content | Long names wrap; codes and dates never break inside; nothing is cut off with "..." |

### 11.9 Hints for the pages of the other roles

From the team's general design note (`lms_redesign_prototype/DESIGN_NOTES_GENERAL.md`, Section 8.2), mapped to
these page kinds. They are hints, not decisions: each role's owner decides its pages from its backend context.

| Role | Page (hint) | Kind | Parts |
|---|---|---|---|
| Client | Place an order | Form page | Card "Products" with a list table and a quantity field per row; card "Delivery details"; a summary card with the total, a note on the payment and the main button |
| Client | My orders | Work page | Work table: Order, Status (order badge; payment and refund as sub-lines), Actions; orders that wait for the client first |
| Client | Order (detail) | Detail page | Progress steps, the facts, the items with the summary; "Cancel order" as a danger button that opens a confirm window whose dismiss button is "Close" |
| Client | Notifications | List page | One card with the notice list |
| Client | Payment | Form window or page | Summary of the amount, messages for success and failure, a note when it is a test payment |
| Warehouse Worker | Picking queue | Work page | Work table: Order, Items, Status, Actions ("Start picking", "Continue picking") |
| Warehouse Worker | Picking task | Detail page | Fact list, a progress bar with its words ("3 of 5 picked"), the scan box, a work table of the items with picked and ordered quantities; the main button finishes the task, another button reports a problem |
| Warehouse Worker | Stock count | Form page | One card of fields and one main button |
| Warehouse Worker | Packing | Confirm window | Names the order and what happens next |
| Delivery Worker | Pickup | Work page | The scan box, then the packages with the buttons that record each result |
| Delivery Worker | My deliveries | Work page | Order, Delivery details (this role may see them for its own deliveries), State, Actions |
| Delivery Worker | Record outcome | Form page | Tabs "Delivered" and "Failed"; "Delivered": two capture boxes (signature, photo); "Failed": a reason select and a text field; one main button that opens a confirm window |
| Delivery Worker | Delivery (detail) | Detail page | The attempts as a list table or a timeline |
| Every role | Start page | Start page | What waits for the person first, every count a link |

---

## 12. Parts

Each part is a React component of the reference build (file in brackets). The class recipes are in
Appendix C.

### 12.1 Page header (`ui.tsx`: `PageHeader`)

The title (h1), at most one count line under it, an optional extra line (a note), and the page's buttons on
the right (below on phones, full width). A detail page has its back link above the title ("Back to orders").

### 12.2 Card (`ui.tsx`: `Slip`, `SlipHeader`, `SlipStrip`, `SlipBody`, `Part`)

- White, 14 px radius, 1 px `line` edge, no shadow: a slip of paper on the linen desk.
- Optional **header**: the title (h2, `text-card-title`), a count pill, controls on the right.
- Optional **strip** under the header: a sunken band for a note or a fixed rule.
- A **part** inside a card is a framed block with a sunken head holding its title and count ("Delivery
  attempts 1"). Cards are never nested inside cards; parts are the one inner frame.
- A card is never clickable as a whole; its links and buttons are.

### 12.3 Buttons (`ui.tsx`: `Button`, `buttonClass`)

| Level | Look | Use |
|---|---|---|
| Main | Teal fill, white words | At most one per page and one per window |
| Secondary | White fill, `field-line` edge, ink words | Every other action |
| Quiet | No fill, teal words | "Clear", "Show all", text-like actions |
| Danger (outline) | White fill, `field-line` edge, red words; red edge and `danger-tint` fill on hover | Row actions that end something and open a window ("Cancel and refund"); quiet, so a table of them does not shout |
| Danger (filled) | Red fill, white words | Only the confirm button of a dangerous window ("Ban user") |

- Sizes: normal 40 px (44 px on touch); small 34 px (40 px on touch) for buttons in rows and card headers.
- An icon (16 px) may stand before or after the words, never alone.
- States: hover darker, pressed 1 px down, focus ring; switched off: sand fill, muted words, the "not
  allowed" pointer.
- **Busy:** keeps its width, shows a spinner and words that end with an ellipsis ("Saving…").
- **Blocked:** an action the rules do not allow yet ("Approve redelivery" while the order has an open
  shortage case) looks switched off but stays a Tab stop with `aria-disabled="true"`; the line under it says
  why ("Decide the open shortage case first.") and links to where that is decided.
- "Download CSV" (with a download icon) downloads the rows the filters show.

### 12.4 Links (`ui.tsx`: `TextLink`, `ButtonLink`)

- A text link is teal, semibold, underlined with a pale teal line 3 px under the words, darker on hover; it
  never breaks inside ("ORD-10229").
- A link that looks like a button (`ButtonLink`) uses the button levels; "Open" on the start page is one.
- Every move to another page is a real link, so opening it in a new tab works.

### 12.5 Fields (`form.tsx`)

- `TextField`, `TextAreaField`, `SelectField` and `CheckboxField`: the label above (14/600), then the input,
  a help line (13, muted) and an error line (13, red, with an alert icon). "(optional)" follows the label of
  an optional field.
- The placeholder only shows an example ("e.g. test_client_4"), never the label. A search box with a
  magnifier icon is the one exception: its placeholder says what it searches and ends with an ellipsis
  ("Search username…").
- Selects fill their field and show a chevron. Tick boxes are 20 px, and the whole line of words is the hit
  area.
- Every field has a `name`; fields that are not for signing in have `autocomplete="off"`; usernames, codes and
  searches have `spellCheck={false}`.
- Errors set `aria-invalid="true"` and are linked with `aria-describedby`. After a refused save, focus moves to
  the first invalid field (`useFocusFirstInvalid`).
- **Reason field** (`ReasonField`): "Reason", help "At least 5 characters.".
- **Filter bar:** every filter has its label above it (From, To, Actor, Action, Target, Target ID); "Clear"
  appears while a filter is on.
- **Password field** (`PasswordInput`): a "Show"/"Hide" button with words, the rules ticked while typing, and a
  strength scale that only advises (amber or green, never red).
- **Secret box:** a value shown once (a temporary password) in the mono font with "Copy"; "Copied." appears
  inside the window.

### 12.6 Badge, flag and count pill (`ui.tsx`: `StatusBadge`, `Flag`, `CountPill`)

- **Badge:** a pale pill of its family with a 7 px dot and its words (13/600), 24 px high.
- **Flag:** a white tag, 8 px radius, a 1 px edge of its family's dot colour, its family's text, no dot
  (12.5/650), 20 px high.
- **Count pill:** a sunken pill with a muted tabular number beside a card or part title.

### 12.7 Tables and cards (`DataTable.tsx`, `Pager.tsx`, `SegmentedFilter.tsx`)

- **List table:** a sunken header row with 13/600 muted column titles, rows split by hairlines, a hover
  tint, the first cell bold. Numbers right-aligned and tabular. A table that is wider than its card scrolls
  inside it with the first column and the Actions column pinned, and the scroll box is a named region that
  the keyboard can scroll.
- **Work table:** each row shows the facts and the decision buttons of that row. A cell holds a main line and
  sub-lines (`CellMain`, `CellSub`). Rows that wait for a decision come first. A row reached from a link on
  another page is highlighted with a pale apricot tint and scrolled into view.
- **Cards (phones and narrow screens):** one card per row: the title value at the top, the status badge at its
  right, the other values as label and value, two to a line (four from 768 px; a wide value takes two),
  buttons at the bottom in a wrapping row. Columns choose how they appear on a card: `title`, `aside`,
  `field`, `wide`, `actions` or `hidden`. List tables turn into cards below 768 px, work tables below 1280 px
  (`cardsUntil="xl"`).
- **Segmented filter:** pill buttons with counts ("Needs decision 3", "All 6"), `aria-pressed`; the chosen one
  teal tint. Up to about five filters.
- **Pager:** "Page 1 of 3", "Previous", page numbers (the current one teal), "Next"; 20 rows a page.
- **Empty table:** Section 12.12.
- **Totals** of a table (the items of an order) are a last row with "Total" and the amount, bold.

### 12.8 Actions menu (`ActionsMenu.tsx`)

One small "Actions" button with a chevron per row of a long list. It opens a menu of worded lines: normal
lines first, a divider, then dangerous lines in red. The button is named after its row ("Actions for
client_0450"). Arrow keys move between lines; Escape, a click outside and scrolling the button out of view
close it; focus returns to the button. The menu flips above its button when there is no room below and never
leaves the window. A row with nothing to change shows a muted line instead ("Your own account").

### 12.9 Messages (`Toast.tsx`; `ui.tsx`: `InlineMessage`, `MessagePlace`, `Note`)

- **Toast** after a decision on a page: top right on desktop, top centre under the top bar on phones; an icon
  (success, error or information) and words that name the thing and the result; it leaves after 6 s and waits
  while the pointer rests on it; `role="status"` in a polite live region. Never shown while a window is open.
- **Inline message:** a tinted box of its kind with an icon, inside a card or a window.
- **Message place:** an always-present live region that holds the message of a form or window, so a screen
  reader reads it when it appears.
- **Note:** muted words with an information icon, for fixed rules ("Stock is changed only by Warehouse.").

### 12.10 Windows (`Dialog.tsx`, `ConfirmDialog.tsx`)

- The native `<dialog>` opened with `showModal()`: focus moves inside, Tab stays inside, Escape closes, focus
  returns to the opener. A click on the backdrop does nothing. 520 px wide (640 px for wide windows).
- The title names the action and the thing, and a confirm window's title asks it ("Wait for restock for order
  ORD-10229?"). The body says what happens. The footer has the dismiss button on the left of the confirm
  button; on phones the buttons stack full width with the confirm button on top.
- The dismiss button says "Cancel", or "Close" when the confirm button itself starts with "Cancel" ("Cancel
  and refund").
- A window with a reason field or a needed tick box keeps its confirm button switched off until the reason has
  5 characters and the box is ticked; until then a muted line above the buttons says what is still missing
  ("Tick the box and type a reason of at least 5 characters to continue."), linked to the button.
- A refusal is shown inside the window, which stays open. A success closes the window and shows a toast.
- A window that changes money or ends an order lists the facts the decision changes (Admin: Payment, Refund
  and Outcome, and which client request it withdraws; `CancelFacts.tsx`).

### 12.11 Start-page and progress parts (`Route.tsx`, `ui.tsx`: `ProgressBar`)

- **Queue panel** ("Work to do"): one line per work queue with an icon tile (from 640 px), its name, a plain
  line on what it holds, its count (big, tabular) and "Open"; "Nothing waits here." at 0; "Also check" lines
  below.
- **Route** (the signature of this design): the order statuses as stops on a line. A stop is a 16 px ring in
  its family's dot colour, its words and its count; "Delivered" ends the line with a 20 px ring and a muted
  count (finished work, not work to do). A stop where things wait for the reader carries an apricot "3 need
  you →" link to where they are decided. Failed deliveries branch off under "Out for delivery" on a thin red
  rule. Vertical on phones. Used on start pages and detail pages only.
- **Journey (progress steps)** of one thing: the steps in order, joined by a line that is teal where the thing
  has passed and dashed where it has not; a done step is a teal circle with a white tick, the current step an
  apricot ring with an apricot dot, a problem step a pale red circle with a red cross, an ended step (cancelled)
  a stone circle with a cross, a step not reached yet an empty grey ring; the time of each step under it; the state is also written for screen readers ("done", "now", "problem",
  "not reached yet"). A "Now:" line under the steps says where the thing is and links to where it is decided.
- **Today's progress:** an apricot-tint band with "2 decided" and a bar "2 of 10 cases decided, 8 still open".
- **Progress bar:** `apricot-fill` (or teal) on the `track`, 8 px high, always with its words beside it, which
  the bar names with `aria-labelledby`.
- **Number lines** (low stock): the name and its fact on the left, the count big on the right, each line a
  link to the filtered list.

### 12.12 Empty and loading states (`ui.tsx`: `EmptyState`, `AllClear`)

- **Empty state:** a muted icon, one sentence ("No users match these filters."), and "Clear filters".
- **All clear:** a pale green circle with a green tick, "All clear", and one sentence of what that means ("No shortage case
  waits for a decision."), with a quiet button to see the rest ("Show resolved cases").
- **Loading:** "Loading the page…" where the page will be.

### 12.13 Other parts

- **Tabs** (`Tabs.tsx`): only for views of the same list (the three logs); a teal underline under the chosen
  tab; arrow keys, Home and End move between tabs; the tab lives in the address.
- **Fact list** (`ui.tsx`: `FactList`): label (13, muted) above its value (15, medium), in 1 to 3 columns.
- **Time** (`ui.tsx`: `TimeText`): `2026-11-12 09:14` in a `<time>` element, never broken.
- **Empty value** (`ui.tsx`: `Empty`): a muted "-" that screen readers read as "None".
- **Timeline** (`Timeline.tsx`): grouped by day (a date chip), then time, text and who did it.
- **How to use** (`HowToUse.tsx`): a disclosure with worded lines.
- **QR label** (`QRLabel.tsx`): the QR code of a SKU with the SKU and the name under it, "Print label".

### 12.14 Scan box (`WholeSystemUI/src/shared/components/ScanBox.tsx`)

The place where a code is scanned or typed.

- A field labelled with what is scanned ("Scanned code", "Package code"), 48 px high, the code in the mono
  font, `autocomplete="off"`, `spellCheck={false}`, and a secondary button "Check code" beside it (below it on
  phones). Enter checks the code as well.
- Focus moves into the field when the page opens only on a page whose one job is scanning; after each scan the
  field empties and keeps focus, so a hardware scanner can send the next code.
- The answer appears under it in a message place: accepted, as a success message that names the thing and
  the progress ("SKU-1002 Gel pens 0.5 mm, black: 2 of 3 picked"); refused, as an error that names why and
  what to do next ("SKU-1009 is not in this order. Put it back and scan the next item.").
- Under it "Last scans" (up to five): time, code and the result badge (Accepted, Rejected, Reversed).
- Codes that are not known are shown as "[unknown code]", never as the raw scanned text.

### 12.15 Capture box (`WholeSystemUI/src/shared/components/CaptureBox.tsx`)

The place where photo or signature proof appears.

- A sunken box, at least 160 px high, 1 px `field-line` edge, 10 px radius, with a muted line ("No photo yet")
  and a secondary button "Take photo" (on phones it opens the camera: a file input with `accept="image/*"` and
  `capture="environment"` behind the button) or "Add signature" (a window with a drawing area, "Clear" and
  "Save signature").
- After capture the picture fills the box (whole, not cropped) with "Take again" and "Remove".
- The rule "signature or photo" decides the record button: blocked, with the reason "Add a signature or a
  photo first.". Drawing needs a pointer, so the photo is always offered as the other way.

### 12.16 Quantity field in a row (`WholeSystemUI/src/shared/components/QuantityField.tsx`)

A number field 96 px wide (full width on cards), the number right-aligned and tabular, `inputMode="numeric"`,
16 px text on phones, its limit as a help line ("Up to 3"). An error stands under its row.

### 12.17 Summary (`WholeSystemUI/src/shared/components/Summary.tsx`)

Lines of a name and an amount (an order before payment): names left, amounts right-aligned and tabular, the
total last, bold, above a `line-strong` rule ("Total HKD 285.00"). Money as in Section 13.5.

### 12.18 Notice list (`WholeSystemUI/src/shared/components/NoticeList.tsx`)

Messages to the person who is logged in, inside one card: each notice is a row with its title (bold), the flag
"New" while unread, one line of text (muted) and its time on the right. The row is a link to the thing it is
about. A quiet "Mark all as read" sits in the card header.

---

## 13. Words

Rules of voice and copy for every page. They also follow the copy rules of the taste skill for app pages:
buttons are a verb and what the person gets, headings name things, labels say what goes in, errors name the
fix.

### 13.1 Voice

- Plain English, short sentences, sentence case, active voice.
- Speak to the reader as "you" ("Your own account"); never "we" or "I".
- Staff pages use the LMS words of the glossary (Section 13.7). Client pages use everyday words for the same
  things and never internal names (shortage case, held package, instruction, picking task, audit log).
- Encouraging, never cheesy: "All clear", "2 decided". No exclamation marks, no jokes, no slang.

### 13.2 Buttons and links

- A verb and the thing, 1 to 5 words: "Approve redelivery", "Download CSV", "Wait for restock".
- The same action has the same words everywhere ("Record request" on every page that records a request).
- Verbs in use: Approve, Reject, Record, Send, Reassign, Wait for, Cancel and refund, Cancel order, Retry,
  Check, Create, Add, Edit, Save, Import, Download, Print, Copy, Open, Show, Clear, Log in, Log out, Change
  password, Stay logged in.
- "Cancel" and "Close" only dismiss a window.
- Never: OK, Yes, No, Submit, Continue, Learn more, Read more, Click here, Discover, Explore, More.
- A link names where it goes ("Decide shortage case 9", "Back to orders", "Open all orders").

### 13.3 Headings and titles

- A page title is the words of its menu entry. A detail page names the thing ("Order ORD-10229").
- A card title names what it holds ("Failed deliveries", "Held packages"), 1 to 6 words.
- No questions as headings; the one question is a confirm window's title ("Approve cancellation of order
  ORD-10227?").
- No colons, no figures of speech, no capitalised invented names.

### 13.4 Labels, help, errors and success

- A label says what goes in, as a noun ("Username", "Missing quantity"); a short question only when the field
  asks how something was done ("How was the person checked?").
- Help says the rule: "At least 5 characters.", "From 1 to the number ordered.".
- An error names the field's problem and what to type: "Type a number from 1 to 5.", "Use 4 to 30
  characters: letters, digits and underscore." Never only "Invalid".
- A refusal names what happened and the next step: "This case was already handled. Please refresh the page."
- A success names the thing and the result in the words of its button: "The shortage case of order
  ORD-10229 now waits for restock.", "Order ORD-10225 was cancelled. A full refund was requested."
- A blocked action says what to do first: "Decide the open shortage case first."
- A requirement line says what is still missing: "Type a reason of at least 5 characters to continue."

### 13.5 Formats

| Value | Format | Note |
|---|---|---|
| Money | `HKD 1,234.50` | A no-break space after HKD; always two decimals; tabular |
| Time | `2026-11-12 09:14` | The browser's own time, no zone label; never broken inside |
| Date | `2026-11-12` | Date chips of a timeline |
| Clock | `09:14` | "Last loaded 09:14" |
| Age | "2 days 3 hours", "5 hours" | Beside its time ("since 2026-11-10 06:10") |
| Count | "3 of 5", "1 failure", "2 failures" | Singular and plural spelled out; numerals, never words |
| Minutes | "15 min", "Locked, 12 min left" | A no-break space before "min" |
| Order | `ORD-10229`; test orders `TEST-0007` | Capitals as stored |
| Product | `SKU-1001` | Capitals as stored |
| Package | `PKG-10229` | Capitals as stored |
| Username | `admin_main` | As typed; never capitalised |
| Quotes and apostrophes | “box was crushed”, client’s | Curly in copy; raw values keep their own characters |
| Running work | "Saving…", "Loading the page…" | One ellipsis character |
| File size | "1 MB" | A no-break space |

### 13.6 Empty values and empty states

- An empty value is a muted "-" (screen readers hear "None").
- An empty card says what is missing in one sentence: "No refund.", "Nothing waits here.", "Not run yet".
- A filtered list with no rows: "No … match these filters." with "Clear filters".
- An empty work queue: "All clear" and one sentence.

### 13.7 Glossary

Use these words, with these meanings, on every page.

| Word | Meaning | Who sees it |
|---|---|---|
| Order | What a client buys: products and quantities, one package, one total with delivery included | Everyone |
| Order reference | The name of an order (`ORD-10229`) | Everyone |
| Item | One product line of an order, with its quantity | Everyone |
| Product, SKU | A thing the retailer sells; SKU is its code | Everyone |
| Physical, reserved, available stock | Units on the shelves; units held for orders; physical minus reserved, never below 0 | Staff |
| Low stock | Available stock below the product's low-stock level | Staff |
| Shortfall | More units reserved than exist | Staff |
| Picking task | The work of picking one order's items | Warehouse Worker, Admin |
| Shortage case | Missing or damaged stock found while picking, waiting for the Admin's decision | Warehouse Worker, Admin |
| Wait for restock / Cancel and refund | The two decisions of a shortage case | Admin |
| Package, package code | The one package of an order and its code (`PKG-10229`) | Staff |
| Pickup list | The packages that one Delivery Worker collects | Warehouse Worker, Delivery Worker, Admin |
| Held package | A package that a Delivery Worker holds | Delivery Worker, Admin |
| Delivery attempt | One try to deliver a package, with its outcome | Staff; the client sees the outcome |
| Failed delivery | A delivery attempt that did not reach the client | Everyone |
| Return | A failed package going back to the warehouse | Staff; the client sees "back at the warehouse" |
| Client request | The client's choice after a failed delivery: redelivery or cancellation | Everyone |
| Redelivery | Delivering the package again after a return | Everyone |
| Refund | Money going back to the client's payment | Everyone |
| Payment provider | The outside service that takes the payment | Admin |
| Test mode, test data | The system state that shows Test tools; data made by them (`test_` usernames, `TEST-` references) | Staff |
| Super admin | The first Admin, which no other Admin can change | Admin |
| Temporary password | A password an Admin gives, which must be changed at the next log in | Everyone |
| Session | The time a person stays logged in without a request | Everyone |

### 13.8 Words never used

Metaphors and "where X meets Y"; slogans; questions as headings; exclamation marks; capitals for labels (only
the codes of Section 5); invented capitalised concepts; filler and hype (seamless, effortless, cutting-edge,
unlock, elevate, supercharge, reimagine, next-generation, game-changing, powerful, robust); virtue words about
the system (honest, calm, quiet, simply, actually); "Oops" and apologies in place of a reason.

---

## 14. Privacy and roles

- Each page shows only what its role needs. The role's backend context decides who may see what; the page
  never shows more.
- Admin pages never show a client's address, phone number, recipient name or delivery proof. Where a person
  might look for them, a note says so: "Address, phone number, recipient name and delivery proof are not shown
  to Admin."
- A Delivery Worker's pages may show the delivery details of that worker's own deliveries (team general
  design note).
- A client's pages show that client's own orders only.
- Values that look private in logs and notes are hidden: a run of 8 or more digits becomes "[hidden number]",
  private fields become "[hidden]" (`src/api/privacy.ts`).
- Private data never goes into the address (URL), page titles, CSV names or console output.
- Sample data uses invented people and test markers only (Section 17.4).

---

## 15. Accessibility

- Text 4.5:1, control edges and meaningful graphics 3:1 (every token pair is measured in Section 3).
- Visible focus on every control: 2 px teal outline, 2 px away (apricot inside the side menu). Never removed
  from a control; only `main` and jump targets (`tabIndex={-1}`) have no ring.
- The skip link first; landmarks `nav`, `header`, `main`; one h1 per page; headings one level at a time.
- Every button and link has a name; row buttons and Actions buttons are named with their row ("Reject request
  for order ORD-10227", "Actions for wh_picker_01").
- Every field has a visible label, a `name` and its help and error linked; after a refused save focus moves to
  the first invalid field.
- Windows trap focus and return it; Escape closes windows and menus; tabs use `role="tablist"` with arrow keys.
- Toasts and form messages sit in polite live regions that are always in the page.
- A table that scrolls sideways is a named region that the keyboard can scroll; on cards every value keeps its
  column title.
- `prefers-reduced-motion` turns motion off. Zoom to 200 % keeps everything usable.
- Touch targets at least 40 px (44 px for controls on touch screens), 8 px apart; nothing depends on hover.
- A state is never shown by colour alone: badges have words, progress steps have hidden words.
- Gestures always have another way: a signature can be replaced by a photo, a drag by a button.
- `translate="no"` on the wordmark and raw values; `lang="en"` on the page.

---

## 16. Anti-patterns

- A second design system, palette, font, radius scale or button style for one role.
- A colour for a role; colour as decoration; status colours as card or page backgrounds.
- Emoji or drawn icons in place of the Lucide icons (18 px in the menu, 16 px in buttons, 24 to 28 px in empty
  states, the library's own stroke).
- Icon-only buttons; placeholder-only labels; text cut off with "...".
- Tabs or long pages that hold different jobs; a detail page in the side menu.
- Red for anything that is not loss or error; a filled red button outside a confirm window.
- Scroll reveals, counting-up numbers, parallax, looping or bouncing motion.
- Grey text under 4.5:1; text under 12 px.
- Layout shift on hover (no scaling cards); cards that are clickable as a whole and also hold buttons; cards
  inside cards.
- A coloured stripe on the left of cards, rows or messages.
- A table that scrolls sideways on a phone; a decision button scrolled out of view.
- A success message for something that did not happen; progress that is not counted from data.
- Dark mode (every LMS page is light).

---

## 17. Engineering

### 17.1 Stack

React 19.3, TypeScript 7 (`tsc --noEmit` in the build), Vite 8 with `@vitejs/plugin-react`, Tailwind CSS 4.3
(`@tailwindcss/vite`, tokens in `@theme`), `react-router` 8 with a `HashRouter` (the build works from any
static folder), `lucide-react` icons, the two Atkinson Hyperlegible fonts from `@fontsource-variable`, and
`qrcode` (loaded only where a QR label is shown). Python with Playwright runs the checks.

### 17.2 Files of the reference build to reuse

| Path in `GrandProject/AdminWebApp/` | What it holds |
|---|---|
| `design-system/lms-admin/tokens.css` | The tokens (Appendix A) |
| `src/index.css` | Base styles: type, focus ring, windows, motion, scroll boxes, print, reduced motion (Appendix B) |
| `src/components/ui.tsx` | Buttons, links, badges, flags, cards, messages, facts, times, progress, page header, empty states |
| `src/components/form.tsx` | Fields, selects, tick boxes, reason field, password input |
| `src/components/DataTable.tsx`, `Pager.tsx`, `SegmentedFilter.tsx` | Tables, cards, pager, filters |
| `src/components/Dialog.tsx`, `ConfirmDialog.tsx` | Windows |
| `src/components/Toast.tsx` | Toasts |
| `src/components/ActionsMenu.tsx`, `Tabs.tsx`, `Timeline.tsx`, `HowToUse.tsx`, `QRLabel.tsx`, `Route.tsx` | The other parts |
| `src/components/Frame.tsx`, `src/pages/AuthLayout.tsx` | The frame and the pages without the frame (change the menu entries, the wordmark and the session parts for the role) |
| `src/lib/format.ts`, `status.ts`, `csv.ts`, `useListParams.ts`, `useMediaQuery.ts`, `useFocusFirstInvalid.ts`, `cn.ts` | Formats, status words, CSV, list state in the address, breakpoints, focus after a refusal, class joining |
| `src/api/` | The stand-in API with sample data (a pattern to follow, not to copy) |
| `tests/flows.py`, `screenshots.py`, `states.py`, `a11y_scan.py` | The checks (Section 17.5) |

### 17.3 Patterns

- **Pages never change data directly.** They read through `queries.ts` and act through `actions.ts`; every
  action answers `{ ok, message, data?, field? }`, like the real endpoint, and `field` names the field a
  refusal belongs to. To connect the real backend, replace the bodies of these functions with `fetch` calls.
- **List state in the address:** `useListParams` keeps filters, tabs and the page in the hash address.
- **Breakpoint hooks:** `useWideTables` (768 px), `useDesktopFrame` (1024 px), `useWideWorkTables` (1280 px).
- **Status words** come only from `status.ts`; **formats** only from `format.ts`.
- **Pages load on demand** (`React.lazy`) with "Loading the page…" while they load; each page sets its title
  ("Delivery cases - LMS Admin").
- **Classes** are joined with `cn()`, a plain join: two classes for the same property do not override each
  other by order. A state that must win uses a variant (`aria-disabled:bg-sand`, `disabled:`), as the
  blocked button does.
- Screen-reader-only text inside a scroll box needs the box positioned (`.lms-scroll-x` is), or it pushes the
  page sideways.

### 17.4 Sample data

- Every screen is filled with realistic data from a seeded generator, so every reload shows the same world;
  a sample clock (2026-11-12 09:14 in the Admin build) moves on in real time.
- Realistic amounts: the Admin build has 42 accounts, 128 products and 265 orders, with every status of the
  route present; numbers that appear on two pages agree.
- Invented people and usernames (`client_0451`, `wh_picker_02`, `dl_driver_01`); no real person, phone number
  or address. Data made by test tools is marked (`test_` usernames, `TEST-` references and SKUs).
- Every state a page can show exists in the data at least once (blocked, refused, empty, long names).
- In test mode the log in page lists the sample accounts.

### 17.5 Checks

With the dev server running (`npm run dev`), from the app folder:

| Script | What it checks |
|---|---|
| `python tests/flows.py 1440 900` (also `390 844`, `768 1024`, `1024 768`) | Every page and decision end to end |
| `python tests/screenshots.py 1440 900 test-output/screenshots/1440` (also `390 844`) | A full-page screenshot of every page and a layout check: no sideways scroll, nothing sticking out of its card, no cut-off text, no touch target under 40 px (390 px runs as a touch phone) |
| `python tests/states.py 1440 900 test-output/states/1440` (also `390 844`) | Screenshots of errors, windows, messages, menus and the drawer |
| `python tests/a11y_scan.py 1440 900` (also `390 844`) | Names of buttons and links, labels and names of fields, heading order, one h1, icons |
| `npm run build` | Type check and production build |

A new system copies the scripts and changes their list of pages, the sample account and the selectors of its
flows.

### 17.6 Definition of done for a system

- Every function of the current pages of the role works on the new pages, test tools included.
- Every page passes the checklists of Section 18 at 390, 768, 1024 and 1440 px.
- The flows, screenshots, states and accessibility scripts pass; the build passes.
- Every addition is written into Section 19.

---

## 18. Checklists

### 18.1 Before handing over a page

- [ ] Fonts and icons are bundled; nothing loads from an outside address.
- [ ] Checked at 390, 768, 1024 and 1440 px: no sideways page scroll, nothing cut off, no decision button out
  of view.
- [ ] Every button has words; at most one main button per page and per window.
- [ ] Every status is a badge or a flag with the words and family of Section 4.
- [ ] Focus visible everywhere; windows trap and return focus; Escape closes windows and menus.
- [ ] Tables use tabular figures; money, times and counts follow Section 13.5.
- [ ] Loading, empty, refused and blocked states exist (Section 11.8).
- [ ] Reduced motion respected; nothing moves when the page opens.
- [ ] No private data beyond what the role may see.
- [ ] The accessibility scan reports no problems at 390 and 1440 px.

### 18.2 Unification check against the Admin pages

Open a page of the new system beside the Admin pages and compare:

- [ ] The frame: wordmark, menu look, group labels, counters, current entry, top bar, drawer.
- [ ] Page header, card, card header, part, strip.
- [ ] Button levels, sizes and words; blocked and busy buttons.
- [ ] Badge and flag look; the same stored word has the same words.
- [ ] Tables and cards at every width; pager; segmented filter; empty states.
- [ ] Windows: titles, "Cancel"/"Close", the reason rule, the requirement line.
- [ ] Toasts, inline messages, notes.
- [ ] Money, times, counts, codes, quotes, ellipses.
- [ ] Focus ring, touch targets, motion.
- [ ] The test mode flag and the Test tools page.

---

## 19. Additions by system

Each system writes here what it adds: new parts (with their look in tokens), new status words with their
families, new flags, new words for the glossary, and new rules. Format of an entry:

> **YYYY-MM-DD, System, Section it extends:** what was added, when to use it, why nothing existing fitted, where
> it is used (page and file).

### 19.1 Admin

The Admin pages are the reference build; everything in Sections 1 to 18 is used there.

**Changes of 2026-12-03 (status change, package assignment, cases by stage, notifications)**

The owner asked for these changes after testing the four workspaces together (`GrandProject/WholeSystemUI/changes/
CHANGE_PLAN.md`). The pages are built in `GrandProject/ChangesPreview/frontend/`. Step A used the `ui-ux-pro-max` skill only
for what this file did not cover: a window that works out what a change would do before it is made, a select whose options are
grouped or cannot be chosen, and a list of messages for an Admin. Its guidance is folded into the entries below: a result that is
worked out again keeps its place and its size; one whole message says that it is ready; the confirm button names the thing and the
result; a choice that is not possible says why where it is chosen. It had no entry for "somebody else changed this meanwhile", so
that rule follows Section 13.4. Nothing here changes a token or an existing rule. The thirteen order statuses, the package ID and
the words that all staff roles share are in the entries "all staff roles" of Section 19.3.

> **2026-12-05, Admin, Sections 10.1 and 11:** the menu group "Work to do" holds "Warehouse cases" (counter: open shortage cases and
> orders whose picking failed), "Delivery cases" (counter: damaged returns and packages that wait for a Delivery Worker), "Refunds" and
> "Notifications" (counter: unread messages). Each counter counts what its page lists first. Notifications never count as cases, so the
> Today block and the Dashboard leave them out. New page: Notifications (`#/admin/notifications`, list page, notice list of Section 12.18);
> opening the order of a notice marks it as read. File: `src/components/Frame.tsx`.

> **2026-12-05, Admin, new part "Decision band":** what waits for the Admin on one thing, as the first block of its page: an order whose
> picking failed, a damaged return, or a package without a Delivery Worker. The apricot-tint block of today's progress (Section 12.11) with a
> title that names the state, what happened (who, when, why), the broken or missing items, and the decision as one or two buttons ("Pick again",
> "Refund and cancel"). At most one per page. Why new: a message (12.9) answers something the person did, and a note states a rule; neither holds
> a decision. Files: `src/components/DecisionBand.tsx`, `StuckFacts.tsx` (the same facts in the rows of the case pages).

> **2026-12-05, Admin, new part "Change status window":** a wide window that sets an order to any status. From top to bottom: the change itself as
> two status badges with an arrow; "New status", a select in four groups (Payment, Warehouse, Delivery, Finished); the worker, where one is needed;
> "What this changes", the server's sentences with arrows, a refund in bold; the reason. The list keeps its place and its height while it is worked
> out again, and one message says when it is ready. The confirm button names the result ("Set to Ready for pickup", "Refund and cancel", "Cancel
> order") and is red when money goes back or the order is cancelled; the dismiss button always says "Close". When the order changed meanwhile, the
> window says so, loads the new state and keeps the typed reason. File: `src/components/ChangeStatusDialog.tsx`, opened from the order page,
> Warehouse cases and Delivery cases.

> **2026-12-05, Admin, Section 12.5 (select):** options can stand in named groups. An option that cannot be chosen now stays in the list, switched
> off, and says why in its own words ("Shipped: no Delivery Worker is active"). File: `src/components/form.tsx`.

> **2026-12-05, Admin, Sections 4.2 and 4.4:** flag **Needs you** (Turn) in place of "Open case" on Orders: an open shortage case, a picking that
> failed, a damaged return, or a package that waits for a Delivery Worker. Flag **Set by an Admin, no proof** (Closed): the order is Delivered without a
> photo or signature. Flag **Failed 2 times** (Problem) in place of "Review". Where a package is: `RECIPIENT` "With the client" (Done). A payment that an
> Admin recorded reads "Paid: recorded by an Admin". Gone with the client requests: "Final review" and "Reminder due".

> **2026-12-05, Admin, Section 12.11 (route):** what leaves the main line stands under it. "Picking failed" hangs under "Picking". A failed delivery travels
> back under the line from right to left, as the package does: Delivery failed, Awaiting Warehouse, Ready for redelivery; "Return damaged" hangs under
> Awaiting Warehouse, where the check happens. On phones they are indented under their stop. File: `src/components/Route.tsx`.

> **2026-12-05, Admin, Section 12.11 (journey):** the journey of an order follows its status, because an Admin can set an order back: steps after the
> current one are not reached yet, also when their times exist from before, and of several payments and attempts the newest counts. The "Now:" line names
> the worker who acts next. In the timeline an Admin's status change is bold, with its reason under it. Files: `src/lib/journey.ts`, `Timeline.tsx`.

> **2026-12-05, Admin, Section 11.3 (order page):** the package ID is the largest value of the card "Delivery" (22/28). Cards that only old orders fill
> (client requests, shortage cases, broken items) show only when they hold something.

> **2026-12-05, Admin, Section 12.4 (long references):** an order reference of the live system has 40 characters. A link of such a reference may break and
> keeps a width of 21 characters, so it takes two lines. File: `src/components/ui.tsx` (`TextLink`).

> **2026-12-05, Admin, Section 13.2:** verbs added: Change status, Set to …, Refund and cancel, Pick again, Assign Delivery Worker, Change Delivery Worker,
> Mark as read. Gone: Record request, Approve redelivery, Approve cancellation, Reject, Send reminder. The shortage case keeps "Cancel and refund", as the
> Admin plan names it.

### 19.2 Client

Built in `GrandProject/WholeSystemUI/` (pages in `src/client/pages/`, Client-only parts in
`src/client/components/`, parts that other roles can reuse in `src/shared/components/`). Step A used the
`ui-ux-pro-max` skill only for checkout, the order form, notices and the choice after a failed delivery; its
guidance (feedback after every submit, keep what was typed after a refusal, an idempotency key so a double
click makes one order, a problem list that leads to each field, a clear next step after every error, one
atomic live message per change) is folded into the entries below. Nothing here changes a token or an
existing rule.

**Frame and pages**

> **2026-11-23, Client, Sections 10.1 and 11:** the Client frame has the wordmark "LMS Client" and the menu
> "Client pages": the start page "Overview" (no group label); the group "Orders" with "My orders",
> "Place an order" and "Notifications"; the group "Account" with "Account settings"; "Testing" with
> "Test tools" (test mode only). "Orders" is the Client's "Work to do" group (Section 10.1), so its counters
> are allowed: "My orders" counts the orders that need the client (an order to pay, or a failed delivery
> that is back at the warehouse and waits for the client's choice), "Notifications" counts the unread
> notices ("Notifications, 2 unread"). A client has no daily work to count, so the frame has no Today block;
> the Overview shows the progress of each order instead. Pages: Overview (start page), My orders (work
> page), Order (detail page), Pay for order (form page), Place an order (form page), Notifications (list
> page), Account settings, Test tools. File: `src/client/ClientFrame.tsx` on `src/shared/components/Frame.tsx`.

> **2026-11-23, Client, Section 9.3:** phones first. On the order form the summary stands under the form
> below 1024 px, so a sticky **total bar** (below) keeps the total and the way to the main button in view.
> The one main action of a page (pay, choose redelivery, place order) is in the first screen of the page or
> one tap away through the total bar.

**Status words, flags and labels (Section 4)**

> **2026-11-23, Client, Section 4.2:** new stored words of the Client endpoints. Payment attempt
> `ENDED_UNPAID` "Ended unpaid" (Closed); `REFUND_REQUIRED` "Refund required" (Waiting);
> `RECONCILIATION_REQUIRED` "Being checked" (Waiting; plain words because clients never see internal names,
> Section 13.1). Refund `COMPLETED` (the Client API's word for a confirmed refund) "Refunded" (Done), the
> same words as `REFUNDED`, because it is the same fact; refund `CANCELLED` "Cancelled" (Closed). Delivery
> attempt outcome `DELIVERED` "Delivered" (Done) and `FAILED` "Failed" (Problem). Used in
> `src/shared/lib/status.ts` and on the Order page.

> **2026-11-23, Client, Section 4.2:** a delivery attempt that is still running (`IN_PROGRESS`) shows the
> plain text "On the way" without a badge, because Section 4.2 makes `IN_PROGRESS` always Warehouse and a
> blue badge would say the package is in the warehouse. See "Proposed change" below.

> **2026-11-23, Client, Section 4.4:** flag **Needs you** (Turn): an order that waits for the client's own
> step (pay before the deadline, or choose redelivery or cancellation after a failed delivery that is back at
> the warehouse). It stands beside the order badge in My orders and on the Overview. On every other role's
> pages these orders carry no flag (Section 4.3: Turn depends on the reader).

> **2026-11-23, Client, Section 4.5:** a client request after a failed delivery shows its stored words
> (Pending, Approved, Rejected, Withdrawn) inside the choice card of the Order page; in lists it is a sub-line
> of the order badge ("Redelivery requested, waiting for review"), never a second badge.

> **2026-11-23, Client, Section 13.7:** titles of notices (plain text, never badges): `PAYMENT_CONFIRMED`
> "Payment confirmed", `SHIPPED` "Shipped", `DELIVERY_FAILED` "Delivery failed", `DELIVERED` "Delivered",
> `GENERAL` "Notice". Tracking events in client words: "Order placed", "Picking started", "Packed",
> "Package ready", "Picked up for delivery", "Back at the warehouse", "Out for delivery", "Delivered",
> "Delivery failed", "Delivery attempt ended". A failed attempt shows the standard reason of the backend
> ("The recipient was unavailable."), never the Delivery Worker's note.

**Parts**

> **2026-11-23, Client, Section 12.16:** the quantity field in a row is built:
> `src/shared/components/QuantityField.tsx`. 96 px wide in a table, full width on a card, the number
> right-aligned and tabular, `inputMode="numeric"`, its limit as help ("Up to 12"), the error under its row.
> It is named with its row ("Quantity of Stoneware mug, 350 ml, oat"). Empty means "not in the order".

> **2026-11-23, Client, Section 12.17:** the summary is built: `src/shared/components/Summary.tsx`. Lines of
> a name with its quantity and the amount, a `line-strong` rule, "Total" bold with the amount, and an
> optional note under it ("The total includes delivery."). Used on Place an order, Pay for order and Order.

> **2026-11-23, Client, Section 12.18:** the notice list is built: `src/shared/components/NoticeList.tsx`.
> Each notice row: the title (bold), the flag "New" while unread, one line of text (muted), its time on the
> right, a text link to its order ("Open order ORD-10229") and, while unread, a small quiet button
> "Mark as read" named with its notice. Because the row holds a button, the row itself is not a link (a card
> is never clickable as a whole, Section 12.2); the link and the button are its two targets. "Mark all as
> read" is a quiet button in the card header. Unread rows have no tint: the flag carries the fact.

> **2026-11-23, Client, new part "Total bar":** a sticky bar at the bottom of the screen below 1024 px on
> Place an order: the item count, the total (tabular, bold) and a secondary button link "Review and place
> order" that jumps to the summary card (it is not a second main button). White surface, a `line` hairline
> above, `shadow-raised`, the page keeps 72 px free at its end so nothing hides under it. It appears only
> while the order has at least one item. Why: on a phone the summary and its main button are far below the
> product list. File: `src/client/components/TotalBar.tsx`.

> **2026-11-23, Client, new part "Checkout box":** the payment card of Pay for order. It shows one of these
> states, each with its words and at most one main button: not started ("Pay HKD 125.00"); open, with
> "Held for you until 09:44" and the minutes left (the last two minutes on an apricot pill, as the session
> timer); checking ("Checking your payment…", a spinner, no button); accepted (a done message and the link
> to the order); declined (an error message, the hold stays, "Try another card"); ended (the hold ended,
> "Start the payment again"); not available ("Online payment is not switched on yet."). A payment is shown
> as accepted only after the payment provider confirmed it; coming back from the payment page confirms
> nothing. File: `src/client/components/CheckoutBox.tsx`.

> **2026-11-23, Client, new part "Test payment page" (test mode only):** a window that stands in for the
> payment provider's own page while no provider is connected: the flag "Test mode", the amount, "Pay with
> test card" (main), "Use a declined test card" and "Leave the payment page". It is not a test button on a
> work page (Section 2.1): it replaces an outside page that the stand-in cannot open. On the live backend the
> provider's hosted page takes its place. File: `src/client/components/TestPaymentWindow.tsx`.

> **2026-11-23, Client, new part "Choice card":** on the Order page of a failed delivery, the card
> "Choose what happens next": the standard failure reason, where the package is, the delivery details this
> order will use (with "Change delivery details" for this order only), "Request redelivery" (main) and
> "Request cancellation" (danger outline), each opening a confirm window. Before the package is back the two
> buttons are blocked with the reason ("The package is not back at the warehouse yet."); while a request
> waits, the card shows it with its badge. File: `src/client/components/ChoiceCard.tsx`.

> **2026-11-23, Client, new part "Problem list":** after a refused save of a form page, the message place
> above the main button lists every problem as a link that moves focus to its field ("Quantity of Gel pens:
> type a number from 1 to 5."), and focus moves to the first field to fix (Section 11.4). Inline errors stay
> under their fields. File: `src/shared/components/ProblemList.tsx`.

> **2026-11-23, Client, new part "Result card":** the card that replaces a form after it succeeded and the
> next step matters more than the form (Place an order): a pale green circle with a tick (as All clear), the
> title naming the result ("Order ORD-10266 is placed"), a fact list, and the next step as the one main
> button ("Pay HKD 285.00"), with secondary links. File: `src/shared/components/ResultCard.tsx`.

> **2026-11-23, Client, Section 12.11:** the order progress line on the Overview: the order reference, its
> badge, "Step 5 of 7" and a teal progress bar of the seven steps of Section 12.11's journey, each line a
> link to the order. Counted from the order's real state; a failed delivery or a cancelled order is not drawn
> as progress.

**Words and rules**

> **2026-11-23, Client, Section 13.7:** glossary words of the Client pages: "Delivery details" (recipient
> name, contact phone and full delivery address of one order), "Saved delivery details" (the client's
> defaults, which fill in new orders and never change placed orders), "Payment deadline" (24 hours after the
> order was placed), "Held for you" (the items reserved while the payment page is open, 30 minutes at most),
> "Payment page" (the payment provider's page), "Needs you".

> **2026-11-23, Client, Sections 1.5 and 13.4:** honest money words. "Refund requested" is never shown as
> "Refunded"; an order cancelled while a payment is still being checked says so ("Order ORD-10261 is
> cancelled. If a payment still arrives, it is refunded in full."); an expired order says the deadline passed.
> A deadline is shown with the time left beside it ("Pay by 2026-11-13 08:30, 23 hours left").

> **2026-11-23, Client, Section 11.4:** an order submission whose answer was lost stays in the page: the form
> is locked, "Retry the same order" (main) sends the same details with the same key, and "Start a different
> order" asks first. Leaving the page through the menu opens "Leave this order?", and the browser asks before
> a reload.

> **2026-11-23, Client, Section 12.10:** a window whose confirm button holds the word "cancel" without starting
> with it ("Request cancellation") also dismisses with "Close", so the two buttons never read alike. Used in
> `src/client/components/ChoiceCard.tsx`.

> **2026-11-23, Client, Section 12.1:** the "Back to …" link above a detail page's title is the part
> `BackLink` (`src/shared/components/ui.tsx`): an arrow icon and the words in one link that keeps one line on
> touch screens (where a text link becomes a 40 px block and would push the words under the arrow).

> **2026-11-23, Client, Sections 11.8 and 12.4:** the live backend makes order references of 40 characters
> (`ORD-` and a UUID, `ClientOrderService.java`). In a page title, a result card or a "Needs you" line a
> reference may wrap at any character (`overflow-wrap: anywhere`) so it never pushes the page sideways on a
> phone; in tables and links it keeps one line, as Section 12.4 says.

> **2026-11-23, Client, Sections 9.1 and 12.7:** a table that stands in a narrow column beside a summary (the
> products of Place an order, beside the order summary from 1024 px) uses row cards until 1280 px
> (`cardsUntil="xl"`) with two values to a line (`cardColumns={2}` of `DataTable.tsx`), and a number on a card
> never breaks inside ("HKD 1,234.50" stays on one line). Why: at 1024 px the column is about 360 px wide; four
> values to a line broke prices in two.

> **2026-11-23, Client, Section 11.3 (after Step C):** on the Client's Order page the client's own step comes
> first: the band "Pay for this order" (apricot tint, `line` edge, one main button) or the choice card stands
> above the journey, so the action is in the first screen of a phone (Section 9.3). "Cancel order" is not in the
> page header but in a card "Cancel this order" at the end of the page, with one line on when cancelling is
> allowed. A link "Choose next step" adds `?step=choose`, which scrolls to the choice card and moves focus to its
> title. Until a payment is accepted, the second journey step reads "Payment", never "Paid".

> **2026-11-23, Client, Sections 11.2 and 12.7:** a list that the backend pages by cursor and without a total
> (the Client's notifications) ends with a secondary button "Show more notifications" instead of the numbered
> pager; after every change the same number of pages is read again.

**Proposed change**

> **2026-11-23, Client, Section 4.2 (proposal, not applied):** give the delivery attempt outcome
> `IN_PROGRESS` the Road family ("On the way"), as an exception to "IN_PROGRESS is always Warehouse": the
> word means "work is going on" for a picking task but "on the road" for a delivery attempt. Until the
> master copy decides, the Client pages show it as plain text.

**Changes of 2026-12-03 (test payments, the new statuses, delivery details)**

The owner asked for these changes after testing the four workspaces together (`GrandProject/WholeSystemUI/changes/
CHANGE_PLAN.md`). The pages are built in `GrandProject/ChangesPreview/WholeSystemUI/`. Step A used the `ui-ux-pro-max`
skill only for what this file did not cover: a payment that was left open, a payment that is only a test, an order whose
steps happen again, and the long order references of the live system. Its guidance is folded into the entries below: an
error names the next step and is read out; typed values stay after a refusal; the keyboard returns to the control that
opened a window; a long code may break anywhere instead of pushing the page sideways. It had no entry for an open payment,
for the mark of a test or for steps that happen again, so those follow Sections 1.5, 12.10 and 12.11. Nothing here changes
a token or an existing rule. These entries replace the earlier ones of this section about the choice card, the client's
requests after a failed delivery, "Choose next step" and the test payment page.

> **2026-12-04, Client, Sections 4.4, 10.1 and 13.7:** "Needs you" means an order to pay, and the counter of "My orders" counts only
> these. After a failed delivery nothing waits for the client, because the package goes out again by itself. The row leads to the one
> thing that the client can do, "Check delivery details", and carries no flag. A counter that nobody can clear would only nag.

> **2026-12-04, Client, Section 4.2:** the badge keeps the words of the staff pages, and the client's words stand beside it. In lists:
> "Your package goes back to the warehouse, then out again" (Delivery failed, Awaiting Warehouse), "Your package will be delivered
> again" (Ready for redelivery), "Your order will be cancelled and refunded in full" (Picking failed, Return damaged). On the order's
> page the Now line says the same in full sentences ("The warehouse could not prepare your order."). An attempt that an Admin ended
> reads `UNKNOWN` in the Client API and shows as "Stopped". No worker's name and no note of the Warehouse reaches these pages. File:
> `src/client/lib/orderView.ts`.

> **2026-12-04, Client, Section 12.11 (journey):** the journey follows the status, because an Admin can set an order back: steps after
> the current one are not reached yet, also when they happened before. A package that goes out again shows "Goes out again" and, at its
> next stop, "Attempt 2". The time at a problem step is the time of what its note says. Below 768 px, where the steps are a column, the
> Now line stands above them (`nowFirst` of `src/shared/components/Journey.tsx`): it answers the question before the list. The Now line
> of an unpaid order has no link, because the band "Pay for this order" stands right above it.

> **2026-12-04, Client, new part "Delivery details card" (in place of the choice card):** the recipient, the phone and the address of one
> order. While its package is on the way back, until it is picked up again, the card stands at the top of the Order page. It says why the
> delivery failed and that the next one uses these details, and it holds the secondary button "Change delivery details". Otherwise it
> stands beside the items. If the package was picked up meanwhile, the window closes and a message says so. File:
> `src/client/components/DeliveryDetailsCard.tsx`.

> **2026-12-04, Client, "Checkout box" (revised):** it finds a payment again that was left open, after a reload or another visit: "Your
> payment is still open.", "Your items are held for you until 09:44", the minutes left, and "Continue the payment". One button starts,
> continues and restarts a payment, and the keyboard returns to it. The band on the order's page uses the same words. Money that comes
> back is said at the top of Pay for order: "Your earlier payment of HKD 64.50 is being refunded in full." File:
> `src/client/components/CheckoutBox.tsx`.

> **2026-12-04, Client, "Test payment window" (was "Test payment page"):** it opens whenever the payment provider is the test provider, on
> the sample data and on a live system. Under its title stands "Test payment. No real money moves.", then the amount (26/32 bold) and until
> when the items are held. Three buttons: "Pay with a test card" (main), "Use a declined test card" and "Leave without paying". A declined
> card keeps the window open with the server's words. A closed payment page closes it, and the checkout box offers to start again. The
> flag "Test mode" is not used here, because a live system can have test payments without test mode. File:
> `src/client/components/TestPaymentWindow.tsx`.

> **2026-12-04, Client, Sections 1.5 and 13.4 (money words):** "What you paid is refunded in full." stands in place of an amount where the
> Client API cannot say what will be refunded, because an Admin may have recorded the payment without money. Payments and delivery attempts
> are listed newest first. The payment that counts is the newest accepted one that was not refunded.

> **2026-12-04, Client, Section 11.5 (Overview):** "On the way" is now "In progress", because some packages are on their way back. An order
> that does not move forward comes first and says what happens to it, without a progress bar. "All clear" appears only when nothing needs
> the client and no order is interrupted.

> **2026-12-04, Client, Section 13.7:** titles of the new notices: "Redelivery", "Order cancelled", "Refund requested" (never "refunded"
> before the provider confirms it). New tracking steps: "Could not be prepared", "Going back to the warehouse".

> **2026-12-04, Client, Sections 11.8 and 12.4 (long references):** an order reference of the live system has 40 characters. It may break
> anywhere, also inside a text link, which otherwise keeps one line (`keepCodes` of `src/shared/lib/keepCodes.tsx`, also in the notice
> list), and a browser's translation leaves codes alone. A button never holds a reference: "Open order".

> **2026-12-04, Client, Sections 13.2 and 15:** verbs added: Continue the payment, Check delivery details, Pay with a test card, Use a declined
> test card, Leave without paying. Gone: Choose next step, Request redelivery, Request cancellation, Withdraw request. The name that a screen
> reader says starts with the visible words of the button ("Mark as read: “Delivery failed” of order ORD-10245").

### 19.3 Warehouse Worker

Built in `GrandProject/WholeSystemUI/` (pages in `src/warehouse/pages/`, Warehouse-only parts in
`src/warehouse/components/`, parts that the Delivery pages can reuse in `src/shared/components/`). Step A used
the `ui-ux-pro-max` skill only for what this file did not cover: scanning with a handheld or hardware scanner
(a keyboard that types the code and presses Enter), picking progress per line and per task, pickup lists and
their QR labels, the restock and count windows, and the check of a returned package. Its product row
"Inventory & Stock Management" asks for a flat, functional neutral look with status colours and a scanner
accent: the first two are already this file; the accent is not used, because no role gets its own colour
(Section 3.3). Its guidance is folded into the entries below: a scan is a form that Enter sends, with an
input-method guard; the field stays enabled and focused while a scan is checked; one atomic live message per
scan; loading, then the result; one request ID per change so a double press or a lost answer records one
change; several rows chosen at once for a pickup list; every refusal names the next step; tabular numbers;
44 px targets with 8 px gaps on touch screens. Nothing here changes a token or an existing rule.

**Frame and pages**

> **2026-11-23, Warehouse Worker, Sections 10.1 and 11:** the Warehouse frame has the wordmark
> "LMS Warehouse" and the menu "Warehouse pages": the start page "Overview" (no group label); the group
> "Work to do" with "My orders" (counter: the worker's picking tasks in progress, "My orders, 2 in
> progress"), "Available orders" (counter: orders ready for picking that nobody started), "Pickup lists"
> (counter: packed packages that are on no list, plus collection problems), "Returns" (counter: returned
> packages that wait for the warehouse check) and "Notifications" (counter: unread notifications); the group
> "Manage" with "Stock"; the group "Look up" with "All orders history" and "Scan log"; "Testing" with
> "Test tools" (test mode only). The Today block at the foot of the menu counts the worker's own work:
> "2 packed today, 3 still open" (orders this worker packed today, and this worker's tasks still in progress),
> with its bar. Pages: Overview (start page), My orders (work page), Available orders (work page), Picking task
> (detail page with the scan box), Pickup lists (work page), Pickup list (detail page), Returns (work page),
> Receive return (form page), Notifications (list page), Stock (list page with two form windows), All orders
> history (list page), Order (detail page), Scan log (list page), Test tools. Addresses: `#/warehouse/overview`,
> `#/warehouse/tasks` (My orders) and `#/warehouse/tasks/ORD-…` (Picking task, so "My orders" stays the current
> entry), `#/warehouse/available`, `#/warehouse/pickup-lists` and `/…/{id}`, `#/warehouse/returns` and `/…/{id}`,
> `#/warehouse/notifications`, `#/warehouse/stock`, `#/warehouse/history` and `/…/ORD-…`, `#/warehouse/scan-log`,
> `#/warehouse/test-tools`. File: `src/warehouse/WarehouseFrame.tsx` on `src/shared/components/Frame.tsx`.

> **2026-11-23, Warehouse Worker, Section 9.3 (revised after Step C):** tablet or handheld scanner first (768 to
> 1024 px). The picking task's Scan card holds the progress count, "Next item", the scan box and the page's main
> button "Confirm packing" with its reason, so the next action stands under the answer that asks for it (all in the
> first screen at 1024 x 768); the items follow directly, unfinished lines first; "Last scans" comes after them;
> the packing card (report shortage, QR labels, package label, pickup list) stands beside them from 1280 px
> (sticky) and last below 1280 px. A case that blocks packing is an information message above the Scan card. Work tables are cards below 1280 px (four values to a line from 768 px) with the row's buttons on one
> line. Every control is 44 px high on touch screens with 8 px between targets. Below 768 px (a phone) the scan
> box does not take focus when the page opens, because the on-screen keyboard would cover the items.

**Status words, flags and labels (Section 4)**

> **2026-11-23, Warehouse Worker, Section 4.2:** new stored words of the Warehouse and pickup-list rows.
> Pickup list `OPEN` "Open" (Waiting: it waits for a Delivery Worker to claim it), `CLAIMED` "Claimed" (Road:
> one Delivery Worker owns it), `CLOSED` "Closed" (Closed). Package on a pickup list (`collection_outcome`)
> `PENDING` "Pending" (Waiting), `COLLECTED` "Collected" (Road), `CANNOT_COLLECT` "Cannot collect" (Problem),
> `RELEASED` "Released" (Closed). Returned package (`delivery_return_receipt.status`) `AWAITING_WAREHOUSE`
> "On the way back" (Road: the Delivery Worker still holds it; plain words instead of the stored ones, which
> read oddly on the Warehouse's own pages) and `RECEIVED` "Received" (Done). Used in `src/shared/lib/status.ts`.

> **2026-11-23, Warehouse Worker, Section 4.2:** a picking task that nobody started (`PENDING`) shows the plain
> text "Not started" without a badge, because `PENDING` is always Waiting and this task waits for the reader,
> not for somebody else (Section 4.3: normal work in the flow is never Turn either). The order badge beside the
> task's title carries the state ("Ready for picking", "Picking", "Ready for pickup").

> **2026-11-23, Warehouse Worker, Section 4.3:** on the Warehouse pages a shortage case is `OPEN` "Open" in the
> Waiting family (it waits for the Admin's decision) and the flag "Open shortage case" is Waiting too; the
> Admin pages keep Turn. Receiving a return is normal work of the reader, so it is not Turn: the row's button
> "Receive return" and the menu counter show it.

> **2026-11-23, Warehouse Worker, Section 4.4:** flag **Reassigned** (Closed): a picking task that an Admin moved
> to this worker; the task page also says from whom and asks the worker to check the items against the saved
> progress (PROJECT_DETAILS 8.1). Flag **Discrepancy** (Problem): a received return whose contents did not match
> (fewer units, or damaged units). Flag **Redelivery** (Closed): a package ready for a new pickup list after an
> approved redelivery (Pickup lists). Plain text, not badges: the condition of a returned unit ("Intact",
> "Damaged") and the reason a package could not be collected ("Vehicle full", "Packaging damaged", "Goods
> damaged or missing", "Other").

**Parts**

> **2026-11-23, Warehouse Worker, Section 12.14:** the scan box is built:
> `src/shared/components/ScanBox.tsx`, for the Warehouse and the Delivery pages. A form with one field labelled
> with what is scanned ("Product code", "Package code"), 48 px high, the code in the mono font, `autocomplete=
> "off"`, `spellCheck={false}`, `autoCapitalize="characters"`, `enterKeyHint="go"`, at most 160 characters (the
> scan column of the database), and the secondary button "Check code" beside it from 640 px (below it, full
> width, on phones). Enter checks the code, except while an input method is still composing. The field is never
> switched off while a code is checked: it keeps focus, empties after each scan, and a code sent while the
> previous one is still being checked waits in a queue ("1 more code waits") and is checked next, so a hardware
> scanner can send codes as fast as it likes. Focus moves into the field when the page opens only on a page
> whose one job is scanning, and not on phones (Section 9.3 entry above). The answer stands under the field in a
> message place, one message per scan: accepted as a success that names the thing and the progress
> ("SKU-1002 Gel pens 0.5 mm, black: 2 of 3 picked."), refused as an error that names why and the next step
> ("SKU-1009 is not in this order. Put it back and scan the next item."). Under it "Last scans" (up to five,
> newest first): the time, the code and the result badge (Accepted, Rejected, Reversed); a page may place it apart
> as its own card (`LastScans`, the picking task shows it under the items), and shows it only once there are scans. A scanned text that is
> not a product, package or list code is shown as "[unknown code]", in the message and in the list, never as
> the raw text. While the box cannot be used (another worker's task, packing confirmed, an answer that must be
> retried first) the field and button are blocked (sand fill, muted words) and a line under them says why. The
> "Checking… 1 more code waits" words stand beside the label, so a check never moves the help line or the answer.
> A packed task shows no scan box: its contents are locked.

> **2026-11-23, Warehouse Worker, new part "Answer not known":** when the answer to a scan or a picking change
> did not arrive (time-out, network), the scan box's message place shows an error "The answer did not arrive, so
> it is not known whether SKU-1001 was recorded." with a secondary button "Retry the same scan" (or "Retry
> the reversal", "Retry packing", "Retry the pickup list"); the retry sends the same request ID, so the backend
> answers with the saved result instead of recording the change twice. Until then every other picking control is
> blocked with the reason "Retry the last change first." File: `src/warehouse/lib/usePendingChange.ts`, used on
> the Picking task page.

> **2026-11-23, Warehouse Worker, new part "Progress count":** a big tabular count with its words and a bar:
> "3 of 5" (`text-big-number`, 28/32 on cards), "units picked" beside it, the progress bar (apricot) under it, and
> a sub-line "2 units still to pick" or "All units picked" (15/600 in ink, done colour with a tick when finished). It is the progress bar of
> Section 12.11 with its count made the most visible thing, for a person who looks up from a shelf. Counted from
> the task's real lines. Used on Picking task, My orders, the Overview and Pickup list (collected of listed).
> File: `src/shared/components/ProgressCount.tsx`.

> **2026-11-23, Warehouse Worker, Section 12.7 (pick lines, revised after Step C):** the items of a picking task are
> a work table directly under the scan box, unfinished lines first: Product (the SKU bold, the name under it, the
> flag "Open shortage case" while a case holds its units), Ordered (hidden on cards), Picked ("1 of 2", tabular),
> Still to pick ("1 to pick", or "All picked" with a tick in the done colour), Actions ("Reverse pick", named with
> its SKU). The line that the last accepted scan changed fades from pale green to white (the decided-row motion of
> Section 8); the page does not scroll to it, because the scan field must stay in view.

> **2026-11-23, Warehouse Worker, Section 12.13 (QR label and QR window):** the QR label of the Admin build is
> copied to `src/shared/components/QRLabel.tsx` and extended: it encodes exactly the stored code (an order
> reference, a package code or a pickup list code) and shows it with one line under it ("Order ORD-10240",
> "Package of order ORD-10240", "Pickup list 7, 2 packages"). The QR window (`QRWindow` in the same file) opens
> from a secondary button "Show order QR", "Show package QR" or "Show list QR", shows the label large (176 px),
> the raw code in the mono font, and "Print label" (prints only the label, `lms-print-label` of Appendix B) and
> "Close". The QR library loads only when a label opens.

> **2026-11-23, Warehouse Worker, Section 12.11 (queue panel and Today):** the queue panel, the "Also check"
> lines, the Today band of the start page and the Today block of the menu are copied from the Admin build's
> Dashboard and frame into `src/shared/components/QueuePanel.tsx` (`QueuePanel`, `QueueRow`, `AlsoCheck`,
> `TodayBand`, `MenuToday`), so the Delivery pages use the same parts.

> **2026-11-23, Warehouse Worker, Section 12.7 (choosing rows):** a work table whose rows are put together into
> one new thing (packages into a pickup list) has a tick box as its first column, named with its row ("Choose
> package PKG-10259"), and "Choose all" in the card header; the main button in the card header names the count
> ("Create list of 2 packages"; "Create list" while nothing is chosen, blocked with "Choose at least one package.").
> On cards the tick box stands at the top left of each card, beside the package code.

> **2026-11-23, Warehouse Worker, Section 11.4 (check form, revised after Step C):** the Receive return form page:
> a scan box "Package code" first, then a card "Contents" with one line per item (the expected units and two
> quantity fields, "Received", which starts empty so the worker types what is really there, and "Damaged"), a card
> "Outer packaging" (Condition: Intact, or Damaged: repack before the next pickup) and a note, and a summary card
> "What happens" beside the form from 1280 px (under it below). The one main button "Confirm receipt" stays blocked
> with "Scan or type the package code first." and then "Count the units of SKU-… first." until every line is
> counted; the summary stays neutral ("Count every line to see what happens.") until then. A note of at least 5
> characters is needed when anything does not match, and a discrepancy opens the confirm window "Confirm receipt
> of PKG-… with a discrepancy?" listing what changes. File: `src/warehouse/pages/ReceiveReturnPage.tsx`.

**Words and rules**

> **2026-11-23, Warehouse Worker, Sections 11.2 and 12.8 (Stock):** the Stock list puts Available second and bold;
> below 1280 px its rows are cards with the available count as the big number at the top right ("10 available");
> each row has one "Actions for SKU-…" menu with "Record restock" and "Record count", each opening its form window
> (a count under the reserved units shows the shortfall it makes). File: `src/warehouse/pages/StockPage.tsx`.

> **2026-11-23, Warehouse Worker, Section 12.10 (Reverse pick window):** the window asks for the action, "Units to
> put back" (from 1 to the units picked), says in its help what the picked count becomes, and needs a reason; the
> confirm button names the count ("Reverse 2 picks"). File: `src/warehouse/components/ReversePickDialog.tsx`.

> **2026-11-23, Warehouse Worker, Section 13.2:** verbs added for this role: Start picking, Continue picking,
> Reverse pick, Confirm packing, Report shortage, Resolve after restock, Create list, Release (a package for a
> new list), Receive return, Confirm receipt, Record restock, Record count, Show (a QR label). "Check code" is
> the scan box's button on every page.

> **2026-11-23, Warehouse Worker, Section 13.7:** glossary words of the Warehouse pages: "Available order" (ready
> for picking, nobody started it; the first accepted scan makes it the scanning worker's own), "Pick" (one unit
> scanned and accepted), "Reverse pick" (lowering a line's picked count before packing; each removed unit
> reverses one accepted scan, which stays in the history), "Confirm packing" (every line matches; the contents
> are locked and the package is made), "Package label" and "List QR" (the codes a Delivery Worker scans),
> "Collection problem" (a package a Delivery Worker recorded as Cannot collect), "Return receipt" (the
> warehouse's check of a returned package: units and condition), "Restock" (units received from a supplier) and
> "Count" (the units counted on the shelves, which replaces the physical stock).

> **2026-11-23, Warehouse Worker, Sections 13.4 and 1.5 (scan messages):** every scan answer names the code and
> the thing, then the progress or the next step: "Picked 1 unit of SKU-1001 Linen notebook A5. 2 of 2 picked.
> All units picked: confirm packing next.", "SKU-1001: all 2 ordered units are already picked. Put this one
> back.", "[unknown code] is not a product code. Check the label and scan again." Packing is never reported by a
> scan: the last scan says "confirm packing next", and only "Confirm packing" packs (PROJECT_DETAILS Section 8,
> point 6). A typed code that starts with `sku-` or `test-` is sent in capitals (the backend compares the stored
> SKU exactly); other codes are sent as typed.

> **2026-11-23, Warehouse Worker, Section 11.8 (after Step E):** a code inside a running sentence (a scan answer,
> a blocked reason, "Next item") keeps its hyphen on one line: the Warehouse pages wrap order references, SKUs,
> package codes and test codes in a no-wrap span (`src/warehouse/lib/keepCodes.tsx`), so a phone breaks the line
> before or after the code, never inside it ("SKU-" / "1001").

> **2026-11-23, Warehouse Worker, Section 14:** the Warehouse pages show no client name, address or phone number
> (the backend's Warehouse rows hold none). Scanned texts that are not codes are "[unknown code]"; runs of 8 or
> more digits in notes and scan reasons are "[hidden number]" (`src/shared/lib/privacy.ts`, copied from the
> Admin build).

> **2026-11-23, Warehouse Worker, Section 12.3 (not connected yet):** an agreed Warehouse function that the live
> backend does not have yet (reporting a shortage, restocks and counts, return receipt, collection problems,
> pickup lists of several packages) works in the stand-in; on the live backend its button stays, blocked, with
> the reason "This is not connected to the live system yet." (`migration/WAREHOUSE_MIGRATION_FOR_CODEX.md`
> Part 4, the GAP lines).

**Changes of 2026-12-03 (package IDs, cancel picking, return check, live stock)**

The owner asked for these changes after testing the four workspaces together (`GrandProject/WholeSystemUI/changes/
CHANGE_PLAN.md`). The pages are built in `GrandProject/ChangesPreview/WholeSystemUI/`. Step A used the `ui-ux-pro-max`
skill only for what this file did not cover: recording broken items, a stock history, counting the good and broken
units of a returned package, and a window that stops an order and asks for a reason and units. Its guidance is folded
into the entries below: a confirm window only for what cannot be undone, and it names the thing; typed values stay after
a refusal; one message per change that names the thing, never a bare number; a result that changes while somebody types
keeps its place. It had no entry for "somebody else changed this meanwhile", so that rule follows Section 13.4. Nothing
here changes a token or an existing rule. These entries replace the earlier ones of this section about pickup lists,
shortage reports, collection problems, Receive return and "not connected yet".

> **2026-12-03, Warehouse Worker, Sections 10.1 and 11:** the menu group "Work to do" holds "My orders", "Available
> orders", "Ready for pickup" (counter: packages that wait for collection), "Returns" (counter: returns that wait for
> the check), "Stock" (counter: products with a shortfall) and "Notifications". Stock moved here from "Manage", because
> counters stand only in "Work to do" and a shortfall is work that waits; "Manage" is gone. Pages that are new or
> replaced: Ready for pickup (list page, in place of Pickup lists and Pickup list), Check return (form page, in place of
> Receive return), Product stock (detail page). The picking task page also shows a packed order (packing and pickup) and
> an order whose picking was cancelled. The same view opens from three lists, and each list stays the current menu entry:
> `#/warehouse/tasks/ORD-…`, `#/warehouse/ready-for-pickup/ORD-…` and `#/warehouse/history/ORD-…/packing`.

> **2026-12-03, all staff roles, Section 4.2:** three order statuses. `PICKING_FAILED` "Picking failed" (Problem);
> `AWAITING_WAREHOUSE` "Awaiting Warehouse" (Road: the Delivery Worker still has the package and brings it back);
> `RETURN_DAMAGED` "Return damaged" (Problem). The order of the 13 statuses in filters is the route order of
> `src/shared/lib/status.ts`. A returned package that was handed back and not checked keeps the words "On the way back"
> on the Delivery pages until their own change. A return that an Admin ended without a check is `CLOSED` "Closed".

> **2026-12-03, Warehouse Worker, Section 4.2:** words shown as plain text, never badges. Stock history: "Restock",
> "Count", "Broken items", "Put back" (units of a return), "Collected". Why units are broken: "Broken", "Damaged in
> storage", "Expired", "Missing", "Other". Why picking was cancelled: "Items damaged", "Items missing", "Other".

> **2026-12-03, Warehouse Worker, Section 4.4:** flag **Waiting for a Delivery Worker** (Waiting): no Delivery Worker is
> active, so nobody collects this package yet. Flag **Order cancelled** (Closed): the package of a cancelled order comes
> back; its good units are free for other orders after the check. Flag **Redelivery**
> (Closed): on Ready for pickup, a package that was collected before.

> **2026-12-03, all staff roles, Sections 13.5 and 13.7 (package ID):** a package is named by its package ID on every
> page: "Package 236" in a sentence, the number alone under the column title "Package ID". It is tabular and bold, and it
> is the largest text of the label, because people read it from a shelf. The package code (the text of the QR) stands
> under it, smaller. A scan field for a package takes both: the QR or the typed package ID.

> **2026-12-03, Warehouse Worker, new part "Package label" (revised after Step C):** what stands on the box: the QR of the package
> code, "Package ID" with the number in `text-big-number`, the order and the package code. "Print label" under it prints the label
> alone. It is the first thing on a packed order, in the card "Package". Beside it the largest sentence says who takes the package
> ("dl_driver_01 collects the package.", "Waiting since 2026-11-12 08:30, 44 minutes."), or the flag "Waiting for a Delivery
> Worker", and under it stands what happened since packing, newest first. Below 1280 px "Next order" follows this card directly.
> Files: `src/shared/components/PackageLabel.tsx`, so the Delivery pages can show the same label, and
> `src/warehouse/components/PackedOrder.tsx`.

> **2026-12-03, Warehouse Worker, new part "Stock sum":** the three stock numbers of a product as the sum they are:
> "12 physical, minus 4 reserved, is 8 available", each number in `text-big-number` over its word, the signs between
> them muted. With a shortfall the sum turns round so that it stays true: "4 reserved, minus 2 physical, is 2 short". The
> result stands last and is the only bold word. In the stock windows a line says what the sum becomes while somebody types
> ("After this: 22 physical, minus 1 reserved, is 21 available."). It is text, not a chart. File: `src/warehouse/components/StockSum.tsx`.

> **2026-12-03, Warehouse Worker, Section 12.7 (stock history):** a list table, newest first, at most 20 rows: when and
> who, what happened with its units ("Broken items, 2 units"), the stock before and after ("12 to 10", the second number
> bold), and the reason, note or order. Broken units of a returned package change no stock: the row says "No change".
> Collections from before 2026-12-03 have no numbers: "Not recorded". File: `src/warehouse/pages/ProductStockPage.tsx`.

> **2026-12-03, Warehouse Worker, Section 11.4 (return check):** the worker scans the package or types its package ID,
> then counts two things per item: "Good" and "Broken". Both fields start empty. The missing units are worked out
> ("1 missing"), so the three numbers always add up and nobody has to calculate. The summary card "Result" keeps its place and
> size while somebody counts, and says in one live message what the check does to the order. "Confirm check" is blocked
> until every item is counted. With a broken or missing unit a confirm window lists what changes. File:
> `src/warehouse/pages/CheckReturnPage.tsx`.

> **2026-12-03, Warehouse Worker, Section 12.10 (cancel picking):** a wide danger window: the reason, then one line per
> item with a quantity field for its broken or missing units, then the note. What changes stands under the fields. The
> confirm button "Cancel picking" is red and the dismiss button says "Close". The button that opens it is a danger outline
> button in a card of its own at the end of the side column, away from "Confirm packing". File:
> `src/warehouse/components/CancelPicking.tsx`.

> **2026-12-03, Warehouse Worker and Delivery Worker, new part "Changed by an Admin":** an Admin can change an order while
> its page is open. The next action is then refused. The page shows the server's words in an information message at its
> top, "An Admin changed order ORD-10261 to Cancelled.", with the way back to the list as its main link, and it loads the
> order again, so nothing on the page can be pressed that no longer works. The keyboard goes to the message.
> File: `src/shared/components/ChangedByAdmin.tsx`.

> **2026-12-03, Warehouse Worker, Section 19.3 "Answer not known" (in a window or a form):** when the answer to a stock
> change or a return check does not arrive, the fields are locked as typed, the message says what is not known, and the
> confirm button says "Retry the same restock". It sends the same request ID, so nothing is recorded twice.
> File: `src/warehouse/lib/useOneRequest.ts`.

> **2026-12-03, Warehouse Worker, Section 13.2:** verbs added: Cancel picking, Check return, Confirm check, Record broken
> items, View packing and pickup. Gone: Report shortage, Resolve after restock, Create list, Release, Receive return,
> Confirm receipt.

> **2026-12-03, all staff roles, Section 13.7:** glossary. "Package ID" (the number on the box; one order keeps it for
> life). "Assigned" (the Delivery Worker who collects a package; chosen when it is packed). "Hand back" (the Delivery
> Worker brings a package back and stays responsible until the check). "Return check" (the Warehouse counts the units of a
> returned package). "Held" (units in the warehouse that are kept for one order). "Broken items" (units recorded as broken,
> damaged, expired or missing). "Picking failed" and "Return damaged" (an Admin refunds and cancels the order next).
> "Pickup list" is no longer used.

### 19.4 Delivery Worker

Built in `GrandProject/WholeSystemUI/` (pages in `src/delivery/pages/`, Delivery-only parts in
`src/delivery/components/`, parts that other roles can reuse in `src/shared/components/`). Step A used the
`ui-ux-pro-max` skill only for what this file did not cover: claiming a pickup list by its QR, scanning packages
with a phone camera, signature and photo proof, the reasons of a failed attempt, and returning packages. Its
product row "Logistics/Delivery" asks for a flat Swiss look with blue, an orange for tracking and a green for
delivered: the flat look, the apricot progress, the Road family and the Done family are already this file; the
blue accent is not used, because no role gets its own colour (Section 3.3). Its guidance is folded into the entries
below: a single-pointer way for every drawn gesture (WCAG 2.5.7: a photo is always offered beside a signature, and
every capture can also take a chosen file); a confirm window that names the order before every change the worker
cannot undo; refusals in live regions; loading, then the result, after every submit; a clear next step and a retry
after a lost answer; "(required for Other)" on a note that is needed only for one reason; bottom bars clear of the
phone's safe area. The skill's data has no entry for camera scanning or photo capture, so these rules come from its
general defaults: the camera starts only from a button, never when a page opens; a refused or missing camera leads
back to typing the code; the camera is released when its window closes; the back camera is asked for first.
Nothing here changes a token or an existing rule.

**Frame and pages**

> **2026-11-23, Delivery Worker, Sections 10.1 and 11:** the Delivery frame has the wordmark "LMS Delivery" and the
> menu "Delivery pages": the start page "Overview" (no group label); the group "Work to do" with "Pickup" (counter:
> lists assigned to the worker that wait for the claim, plus packages that wait for collection on the worker's
> claimed lists, "Pickup, 1 waiting"), "My deliveries" (counter: packages with the worker that wait for "Start
> delivery" or "Record outcome") and "Returns" (counter: failed deliveries to report and reported returns the worker
> still carries, "Returns, 1 to bring back"); the group "Look up" with "Attempt history", "Notifications" and
> "Decisions and integrations"; "Testing" with "Test tools" (test mode only). Notifications has no counter (it is not
> in "Work to do"); its unread count stands in its page header and on the Overview. The Today block counts the
> worker's own work: "1 delivered today, 3 still to go" (attempts this worker ended as Delivered today, and the
> packages with the worker still on the road), with its bar. Pages: Overview (start page), Pickup (work page),
> Pickup list (detail page with the scan box), My deliveries (work page), Delivery (detail page), Record outcome
> (form page), Returns (work page), Attempt history (list page), Notifications (list page), Decisions and
> integrations (reference page), Test tools. Addresses: `#/delivery/overview`, `#/delivery/pickup` and `/…/{list
> number}`, `#/delivery/deliveries`, `/…/ORD-…` and `/…/ORD-…/outcome` (so "My deliveries" stays the current entry),
> `#/delivery/returns`, `#/delivery/history`, `#/delivery/notifications`, `#/delivery/integrations`,
> `#/delivery/test-tools`. File: `src/delivery/DeliveryFrame.tsx` on `src/shared/components/Frame.tsx`.

> **2026-11-23, Delivery Worker, Section 9.3 (revised after Step C, 2026-12-01):** a phone on the move first. Every
> list is cards below 1280 px (the work-table rule of Section 9.1), each card ending with its buttons in one row; from
> 1280 px the same rows are work tables. A list card on a phone shows the stop and its next step only: the items as a
> count ("PKG-10235, 4 items"), "Call" only while the delivery is on the way, one sentence of "Now"; search and saved
> filters wait behind a quiet "Search" button below 768 px. The one main action of a page is in the first screen of a
> 390 x 844 phone: the Overview's next step, "Scan with camera" on a pickup list, the next-step band of a delivery, and
> on Record outcome the outcome bar at the bottom (below). On a touch screen (`pointer: coarse`) the camera leads every
> scan box: "Scan with camera" is the first control, full width, and the typed field follows as "Or type the code
> printed under the QR"; with a mouse the field leads (a hardware scanner types into it). Capture boxes are full width
> below 768 px and stand side by side from 768 px. Nothing depends on hover; every control is 44 px high on touch
> screens with 8 px between targets. A text field never takes focus when a page opens on a phone: "Claim pickup list
> 6" on the Overview opens the camera there.

**Status words, flags and labels (Section 4)**

> **2026-11-23, Delivery Worker, Section 4.2:** new stored words of the Delivery workspace. The follow-up of a
> received return (`followUpStatus`): `AWAITING_CLIENT_INSTRUCTION` "Waiting for client" (Waiting, the same words
> as the failed-delivery state of Section 4.2), `AWAITING_ADMIN_APPROVAL` "Waiting for Admin" (Waiting: the Admin
> decides, Section 4.3), `ON_HOLD` "On hold" (Problem: the package is blocked until the warehouse resolves it);
> `READY_FOR_REDELIVERY` and `CANCELLED` keep their order words. Integration and decision status of the
> "Decisions and integrations" page: `CONNECTED` "Connected" (Done, already in Section 4.2), `LOCAL_IMPLEMENTATION`
> "Built" (Done), `PARTIAL_PLACE_HOLDER` "Partly built" (Waiting), `PLACE_HOLDER` "Not built yet" (Closed). Used in
> `src/shared/lib/status.ts`.

> **2026-11-23, Delivery Worker, Section 4.2:** words shown as plain text, never badges: an attempt still running
> (`IN_PROGRESS`) reads "On the way", as on the Client pages (Section 19.2), because the order badge "Out for
> delivery" beside it already carries the state; the proof type (`PHOTO` "Photo", `SIGNATURE` "Signature"); the
> condition of a received return (`INTACT` "Intact", `DAMAGED` "Damaged"); the failure reasons (`CLIENT_NOT_HOME`
> "Client not home", `WRONG_ADDRESS` "Wrong address", `CLIENT_REFUSED` "Client refused", `UNABLE_TO_CONTACT` "Unable
> to contact client", `OTHER` "Other"); the collection problem reasons of Section 19.3. A pickup list `OPEN` that is
> assigned to the reader keeps its badge "Open" (Waiting) with the sub-line "Assigned to you": claiming it is
> normal work, shown by the counter and the card's words, never by Turn (Section 4.3).

> **2026-11-23, Delivery Worker, Section 4.4:** flag **No scan for 30 min** (Waiting): a claimed list with no
> collection or problem recorded for 30 minutes (the backend's `stale`; a Warehouse Worker or an Admin reviews it).
> On the Delivery pages the flags **Review** (a delivery failed at least twice), **Reminder due** and **Final
> review** (a returned package waits 3 or 7 days for the client) are Waiting, because the Admin decides
> (Section 4.3). **Reassigned** (Closed, Section 19.3) marks a delivery an Admin moved to another worker while the
> package is still with the reader; **Redelivery** (Closed, Section 19.3) marks a package on its pickup after an
> approved redelivery.

**Parts**

> **2026-11-23, Delivery Worker, Section 12.15:** the capture box is built: `src/shared/components/CaptureBox.tsx`.
> A sunken box at least 160 px high with a 1 px `field-line` edge and 10 px radius, its label above ("Recipient
> signature", "Delivery photo"), a muted line inside ("No signature yet", "No photo yet") and its buttons under the
> line: "Take photo" (a hidden file input with `accept="image/jpeg,image/png"` and `capture="environment"`, so a
> phone opens its back camera) and the quiet "Choose a file" (the same input without `capture`), or "Add signature"
> (the signature window below). While a picture is saved the box shows "Saving…" with the spinner. After capture the
> picture fills the box whole (`object-contain`, never cropped) with its saved time, and "Take again" and "Remove"
> under it. Files that are not JPEG or PNG, or larger than the backend's limit (5 MB), are refused inside the box
> with the reason. The record button follows the rule "signature or photo": blocked with "Add a signature or a photo
> first." until one is in a box. Used on Record outcome. After Step C (2026-12-01): the box is the one choice of
> proof. "Remove from this delivery" empties it (the picture stays saved with the attempt); earlier captures of the
> same attempt wait under a disclosure "Earlier captures (2)" with "Show" and "Use this photo" / "Use this signature",
> shown only when there are any.

> **2026-11-23, Delivery Worker, new part "Signature window":** a window "Add the recipient's signature" with a
> drawing area (white, `field-line` edge, 10 px radius, 200 px high, `touch-action: none`, drawn in `ink` with the
> pointer events of a finger, a pen or a mouse), the help line "Ask the recipient to sign with a finger.", "Clear"
> (quiet) and "Save signature" (main, switched off with "Draw the signature to continue." until there is ink). The
> drawing is saved as a PNG. Drawing needs a pointer, so the window says "Can’t sign here? Take a photo of the signed
> delivery note instead." (WCAG 2.5.7). After Step C the drawing area is as tall as 42 % of the screen, between 200 and
> 320 px. File: `src/shared/components/CaptureBox.tsx` (`SignatureWindow`).

> **2026-11-23, Delivery Worker, new part "Camera scan window":** a secondary button "Scan with camera" under a scan
> box opens a window "Scan the QR code" with the back camera's picture (`playsinline`, muted, 4:3, `object-cover`, a
> square guide drawn with a 2 px apricot edge), the line "Point the camera at the QR code. The code is checked as
> soon as it is read.", and "Type the code instead" (closes the window and puts focus in the scan field). The camera
> starts only when the window opens and stops when it closes. A code read by the camera is sent to the same check as
> a typed one, so the answer appears under the scan box. When the browser has no camera or the person refuses it,
> the window says so ("The camera cannot be used here. Allow the camera for this site in the browser’s settings, or
> type the code instead.") and keeps the one button. The decoder is the browser's `BarcodeDetector` where it exists,
> else ZXing (`@zxing/browser`, the library of the current Delivery pages), loaded only when the window opens. When
> the window closes, the keyboard goes back to the scan field. After Step C (2026-12-01), collecting packages uses the
> window's **continuous** mode: it stays open, checks one code at a time ("Checking the code…"), shows each answer and
> the count ("2 of 4 collected, 2 still to collect") in a live region under the picture, ignores the same code for
> 2.5 seconds, and closes with "Done scanning" (main) or "Type the code instead". A list's QR keeps the one-code mode.
> File: `src/shared/components/CameraScanWindow.tsx`.

> **2026-11-23, Delivery Worker, new part "Next step card":** the first card of the Overview: the worker's one next
> step, chosen in the order of the round (an attempt on the way first, then a collected package to start, then a
> list with packages to collect, then a claimed list with nothing left to scan, then a list to claim, then a failed
> delivery to bring back). It names the order or list, its badge, where it stands ("On the way since 08:30, 1 hour",
> 15 px), for a delivery the recipient's name and address, and the step as the page's one main button ("Record
> outcome", "Start delivery", "Collect packages", "Close pickup list 1", "Claim pickup list 6", "Report return"). With
> nothing to do it shows "All clear" and one sentence. File: `src/delivery/components/NextStepCard.tsx`.

> **2026-12-01, Delivery Worker, new part "Outcome bar" (after Step C):** on Record outcome below 768 px the chosen
> tab's main button ("Confirm delivered" or "Record failed attempt") and its blocked reason stand in a bar fixed to
> the bottom of the screen: white surface, a `line` hairline above, `shadow-raised`, 16 px sides, 12 px above and
> 12 px plus the safe area (`env(safe-area-inset-bottom)`) below; the page keeps 112 px free at its end. It is the
> same button, moved, not a second main button. From 768 px the button stands at the end of the tab. Why: at 390 px the
> button was 1,500 px down, under the recipient, two capture boxes and a note. Modelled on the Client's total bar
> (Section 19.2). File: `src/delivery/pages/RecordOutcomePage.tsx`.

> **2026-12-01, Delivery Worker, new part "Claim box" (after Step C):** the list-code scan box with its camera
> button, the claim answers and the lost-answer retry, used on Pickup and on a list that waits for its claim, so the
> driver claims a list where they stand (the claim still needs the list's QR). File:
> `src/delivery/components/ClaimBox.tsx`.

> **2026-12-01, Delivery Worker, Section 11.5 (delivered band, after Step C):** "Confirm delivered" leads to the
> Overview with a success message at its top: "Order ORD-10247 is delivered. Your first delivery today, 3 still to
> go. Your next step is below." The Next step card under it shows the next stop and the Today band the day's count.
> The delivery's details are gone from the pages, so nothing on the landing page shows them.

> **2026-11-23, Delivery Worker, new part "Delivering to":** on Record outcome and on the Delivery page, a card with
> the recipient's name (bold), the full delivery address (as saved, line breaks kept), the contact phone as a
> 44 px link "Call 5550 1234" (`tel:`), and the items of the package. It is the one place a phone number or address
> appears, and only while the delivery is the reader's to handle (Section 14 entry below). File:
> `src/delivery/components/DeliveringTo.tsx`.

> **2026-11-23, Delivery Worker, Section 12.14 (scan box on a pickup list):** the Pickup page has a scan box "List
> code" (claim a list by its QR) and each claimed list a scan box "Package code" (collect a package). The answer
> names the list or the package and the progress: "Pickup list 6 is yours. Scan each package as it goes into your
> vehicle.", "Collected PKG-10255 for order ORD-10255. 1 of 1 collected.", "PKG-10247 is not on pickup list 6. Put it
> back and scan the next package." A list code is shown as "Pickup list 6" in answers and "Last scans", never as the
> raw `PL-` code, except in the mono font of the Test tools. After Step C the answer gives the count only; once
> nothing is left, the progress count says "Every package is collected", the field is blocked with "Close the list to
> finish the pickup.", and "Close list" (its own row under a rule, full width on a phone) becomes the main button.

> **2026-11-23, Delivery Worker, Section 19.3 ("Answer not known"):** the Delivery pages reuse the pattern: every
> change (claim, collect, cannot collect, close list, start delivery, save proof, outcome, return) carries a request
> ID; when its answer is lost the page shows "The answer did not arrive, so it is not known whether … was recorded."
> with "Retry the same …", which sends the same request ID, and the other controls of that thing are blocked with
> "Retry the last change first.". File: `src/delivery/lib/usePendingChange.ts`.

**Words and rules**

> **2026-11-23, Delivery Worker, Section 13.2:** verbs added for this role: Start delivery, Record outcome, Confirm
> delivered, Record failed attempt, Report return, Report problem (a package that cannot be collected; its window's
> button is "Report problem" too, and the package's badge becomes "Cannot collect"), Close list, Take photo, Choose a
> file, Add signature, Save signature, Take again, Remove from this delivery, Use this photo, Scan with camera, Done
> scanning, Type the code instead, Call (a phone number). A list is claimed by scanning its QR: there is no
> "Claim" button, because the scan proves the worker is at the warehouse.

> **2026-11-23, Delivery Worker, Section 13.7:** glossary words of the Delivery pages: "Assigned to you" (a pickup
> list the system gave to this worker; only this worker can claim it), "Claim" (scanning a list's QR at the
> warehouse; it changes no order and no stock), "Collect" (scanning a package into the worker's custody: the order
> becomes Shipped and its units leave the stock), "With you" (every package in the worker's custody, a moved or
> returned one too), "To finish" (packages to start or on the way: the count of the Overview and the Today block),
> "Proof" (a
> signature or a photo saved with one delivery attempt), "Delivering to" (the delivery details of the attempt),
> "Follow-up" (what happens to a returned package after the warehouse received it), "Decisions and integrations"
> (the Delivery team's Plan B choices and what is connected).

> **2026-11-23, Delivery Worker, Section 14:** the delivery details (recipient name, phone, full address) appear only
> for a package that is in the reader's custody, whose delivery the reader is responsible for, and that is not
> delivered (the backend's workspace sends them only then). After "Confirm delivered", after a reassignment, and in
> the attempt history, the pages show the order and package codes only, with the note "Delivery details are shown
> only while a delivery is yours to handle." A proof picture is shown only while its attempt is on the way; later
> rows show "Photo" or "Signature" with "Saved, not shown". The worker's own notes pass through `hidePrivateValue`
> ("[hidden number]"). Nothing private goes into an address, a page title or a saved filter (only `ORD-` and `PKG-`
> codes are saved on the device). After Step C: the search of My deliveries stays in the page and is written to the
> address only when it is an order or package code, so a typed recipient name never reaches the address
> (`isCodeSearch`, `src/delivery/lib/words.ts`; checked by `tests/flows_delivery.py`).

> **2026-11-23, Delivery Worker, Sections 1.5 and 12.10 (changes the worker cannot undo):** "Start delivery",
> "Confirm delivered", "Record failed attempt", "Report return" and "Close list" each open a confirm window whose
> title names the order or list ("Confirm delivery of order ORD-10247?") and whose body lists what changes (the
> order's new state, what the client is told, who keeps the package). None of them is red: they finish normal work
> and lose nothing (Section 3.3). "Close list" is a secondary button while packages still wait on the list and
> becomes the page's main button when every package is collected or recorded.

**Changes of 2026-12-03 (collect by package ID, hand back)**

The owner asked for these changes after testing the four workspaces together (`GrandProject/WholeSystemUI/changes/
CHANGE_PLAN.md`). The pages are built in `GrandProject/ChangesPreview/WholeSystemUI/`. Step A used the `ui-ux-pro-max`
skill only for what this file did not cover: collecting several packages in a row, an answer for somebody who looks at
the box and not at the phone, and typing a number with one thumb. Its guidance is folded into the entries below: one
whole message per scan that names the thing, never a bare number; a list that changes while somebody scans keeps its
place; a short vibration only for an answer that matters; the keypad that fits the code. It had no entry for scanning with
a camera or for data that somebody else changed meanwhile, so those follow Sections 12.14 and 19.3. Nothing here changes a
token or an existing rule. These entries replace the earlier ones of this section about pickup lists.

> **2026-12-04, Delivery Worker, Sections 10.1 and 11:** the menu group "Work to do" holds "Collect" (counter: packages that wait for
> the worker at the warehouse), "My deliveries" (counter: packages to start, to record or to hand back) and "Returns" (counter:
> packages that go back and are not checked yet). Collect (`#/delivery/collect`, work page with the scan box) takes the place of
> Pickup and Pickup list, and their old addresses lead to it. File: `src/delivery/DeliveryFrame.tsx`.

> **2026-12-04, Delivery Worker, Section 13.7 (package ID):** on these pages the number on the box names a package everywhere: page
> titles, lists, windows, messages and links ("Package 236", in a table "236"). Its order stands under it in small text. Why: people
> compare the number with the label on the box, and an order reference of the live system has 40 characters. A short reference keeps
> its line, a long one may break. Files: `src/delivery/components/PackageLink.tsx` (the cell of a list), `OrderCode.tsx`.

> **2026-12-04, Delivery Worker, new part "Collect list":** the packages of one trip to the warehouse, as the numbers on their labels
> (28/32, bold): those that wait, and those that the worker collected and has not started. A scan ticks its row ("Collected"), and the
> row keeps its place, so the eye does not lose its spot on the shelf. The progress count ("1 of 3 packages collected") heads the list
> on a phone and the scan card from 768 px. A refusal says what to do with the box in the hand ("Leave it on the shelf."). After the
> last package the scan field is gone, the keyboard goes on at the result, and "Open my deliveries" is the main button. File:
> `src/delivery/pages/CollectPage.tsx`.

> **2026-12-04, Delivery Worker, Section 12.14 (scan answers):** a scan with the camera also answers with a short vibration: one when
> it is accepted, two when it is refused. The words stay the answer. On a phone the page scrolls until the answer to a typed code is in
> sight, above the bar at the thumb. A scan field whose typed code is a number opens the number keypad (`inputMode="numeric"`); a
> scanner and a desktop keyboard still send any code. File: `src/shared/components/ScanBox.tsx`.

> **2026-12-04, Delivery Worker, "Camera scan window" (revised):** it always stays open for the next code. Under the picture stand the
> answer to the last code and the numbers still to collect. "Type the code instead" puts the keyboard into the scan field; any other way
> out leaves a phone's keyboard closed. File: `src/shared/components/CameraScanWindow.tsx`.

> **2026-12-04, Delivery Worker, "Outcome bar" is now the bar at the thumb:** below 768 px it holds the main button of Collect and of
> Record outcome. While an answer is not known, its message and its retry take the place of the button, because nothing else can be done
> then. The page keeps room for the bar at its end. File: `src/delivery/components/ActionBar.tsx`.

> **2026-12-04, Delivery Worker, Section 19.3 "Answer not known":** the message and its retry stand on every page of the worker, because
> every other change waits for it, and the page scrolls to it when it appears. File: `src/delivery/components/LostAnswer.tsx`.

> **2026-12-04, Delivery Worker, "Next step card" (revised):** it leads with the number on the box ("Package 222") or with the numbers to
> collect. The order of the round: a delivery on the way; the rest of the packages, while the worker is still at the shelf; a delivery to
> start; a package to hand back; packages to collect; packages to bring to the warehouse; All clear.

> **2026-12-04, Delivery Worker, Section 11.1 (Returns):** one list "Back to the warehouse" holds every package that goes back: the ones to
> hand back first, then the ones the Warehouse has not checked yet. Each row says why, also "Bring it back: the order was cancelled." A
> collected package can be handed back before its delivery; that waits under a disclosure, because it is rare. "Finished returns" shows
> what the check led to. File: `src/delivery/pages/ReturnsPage.tsx`.

> **2026-12-04, Delivery Worker, Section 11.3 (the package page):** the next step stands first, as a band with the one main button. On a
> phone the address and "Call" come next, then the journey. A package that goes back adds its steps to the journey: "Handed back" (or
> "Order cancelled"), then "Checked" (or "Return damaged"). File: `src/delivery/pages/DeliveryPage.tsx`.

> **2026-12-04, Delivery Worker, "Changed by an Admin":** after the refusal the window closes and the page shows the message. On Record
> outcome, and when the worker has no more work on the order, its link leads to where the package is now: Returns, Collect or My
> deliveries. File: `src/delivery/components/OrderChanged.tsx`.

> **2026-12-04, Delivery Worker, Sections 4.2 and 4.4:** new word `STOPPED` "Stopped" (Closed): an Admin changed the order during an
> attempt. Gone with the pickup lists and the old follow-ups: "Claimed", "Collected", "Cannot collect", "Released", "On the way back",
> "Waiting for client", "Waiting for Admin" and "On hold", and the flags "No scan for 30 min", "Reminder due" and "Final review". A
> handed-back order reads "Awaiting Warehouse" here too.

> **2026-12-04, Delivery Worker, Sections 12.10 and 13.2:** every window lists what it changes with arrows. Verbs: Collect, Start delivery,
> Record outcome, Hand back to the warehouse (in a list row "Hand back"). Gone: Claim, Close list, Report problem, Report return.

### 19.5 Shared pages

> **2026-11-23, Shared pages, Section 11.7:** in `GrandProject/WholeSystemUI/` the log in, welcome and change
> password pages are copies of the AdminWebApp pages (same parts and words) that serve the Client, the
> Warehouse Worker and the Delivery Worker. Because they serve three roles, the brand panel shows "LMS" and
> "Logistics Management System" without a role name. Files: `src/shared/pages/AuthLayout.tsx`,
> `LoginPage.tsx`, `WelcomePage.tsx`, `ChangePasswordPage.tsx`.

> **2026-11-23, Shared pages, Section 17.4:** in test mode the log in page lists the sample accounts by role
> (Client, Warehouse Worker, Delivery Worker), each with one line on what it shows and a small button
> "Fill in client_0461". A role's start page is the first page of its own frame (`#/client/overview`,
> `#/warehouse/...`, `#/delivery/...`); a role whose pages are not built in this app yet goes to the welcome
> page, which says so in a note. An Admin account is told that the Admin pages are in the LMS Admin app.

> **2026-11-23, Shared pages, Section 10.3:** the session timer, "Session ending soon" and the log in notices
> work the same for every role; "Cancel" on Change password returns to the person's own start page.

---

## 20. History

### 20.1 Versions

| Version | Date | Change |
|---|---|---|
| 1.0 | 2026-11-22 | Step A: generated with the `ui-ux-pro-max` skill (product type "Productivity Tool", variance 3, motion 3, density 7), then adapted by hand (Section 20.2) |
| 1.1 | 2026-11-22 | Step B (`DESIGN_PLAN.md` Section 3): the cream page and the Literata titles became a linen page and one type family; cards became flat slips; the dashboard got the queue panel and the route |
| 1.2 | 2026-11-22 | Step C, `/impeccable critique`: the Turn family; normal states as quiet text; quieter danger row buttons; a calm session timer; route stops link to their decisions; work tables sort what waits first and filter with counts; blocked buttons stay reachable and say why |
| 1.3 | 2026-11-22 | Step C, `/impeccable polish`: work tables as cards below 1280 px; pinned first and Actions columns; labelled Logs filters; Logs download in the page header |
| 1.4 | 2026-11-23 | Step D, web interface guidelines (`WEB_GUIDELINES_REVIEW.md`): field names, focus on the first error, live regions in windows, typographic quotes, ellipses, no-break spaces, compositor-only motion; Step E: 40 px touch targets on touch screens |
| 2.0 | 2026-11-23 | One design system for every LMS system: decision guide, full status words and the reader rule of Turn, page kinds, the parts other roles need, words and glossary, privacy by role, engineering, unification checks, additions by system, tokens and base styles as appendices |

### 20.2 What was adapted from the generated recommendation, and why

The skill's raw output was: style "Minimalism & Swiss Style"; colours teal `#0D9488` with black words, teal
`#14B8A6`, orange `#EA580C`, a mint page `#F0FDFA` and aqua borders `#99F6E4`; fonts Varela Round and Nunito
Sans; motion "scroll reveal" with GSAP; page pattern "Product Demo + Features". A first query ("logistics
operations admin dashboard calm warm") returned a dark navy theme with neon green and Fira Code, which did not
fit "calm, warm" and was retried as the skill advises.

| Kept | Changed | Reason |
|---|---|---|
| Minimalism and Swiss structure, grid, clear hierarchy, subtle hover | - | Fits a data-dense working tool |
| Teal as the colour of focus and action | Darkened to `#0F6E66` with white words | White on `#0D9488` is only 3.74:1; black words on a teal button look like an error |
| A warm contrast colour (orange) | Became apricot for progress and counters, not for buttons | One action colour keeps the page calm; apricot carries the warm, motivating note |
| - | Mint page and aqua borders became linen `#F3F2ED` and warm hairlines `#E2DED3` | Mint reads cool and clinical; the brief asks for warm |
| A friendly type mood | Varela Round and Nunito Sans became Atkinson Hyperlegible Next (and, until Step B, Literata titles) | The brief asks for highly readable numbers and small text: Atkinson separates look-alike characters and has tabular figures |
| Subtle motion | Scroll reveal removed | Content in a working tool must be there at once |
| - | Page pattern "Product Demo + Features" not used | It is a landing-page pattern; this is an application frame |

---

## Appendix A. Tokens (`tokens.css`)

`src/index.css` imports this file after `@import "tailwindcss";`, so every token becomes Tailwind utilities
(`--color-teal` gives `bg-teal`, `text-teal`, `border-teal`; `--text-small` gives `text-small`).

```css
/*
  LMS Admin design tokens ("Evergreen and apricot on a linen desk").
  Source of truth: design-system/lms-admin/MASTER.md. Every colour pair here was measured for contrast
  (see MASTER.md Section 2). This file is imported by src/index.css, so Tailwind turns each token into
  utilities, for example --color-teal gives bg-teal, text-teal and border-teal.
*/
@theme {
  /* Fonts (bundled from npm, nothing loads from an outside address) */
  --font-sans: "Atkinson Hyperlegible Next Variable", "Atkinson Hyperlegible Next", ui-sans-serif, system-ui, sans-serif;
  --font-mono: "Atkinson Hyperlegible Mono Variable", "Atkinson Hyperlegible Mono", ui-monospace, "Cascadia Mono", monospace;

  /* Neutrals: the linen desk */
  --color-paper: #f3f2ed;
  --color-surface: #ffffff;
  --color-sunken: #f1efe9;
  --color-sand: #e8e5db;
  --color-track: #ece8df;
  --color-hover: #f7f6f1;
  --color-line: #e2ded3;
  --color-line-strong: #cdc7b8;
  --color-field-line: #8c8278;
  --color-ink: #24201c;
  --color-ink-muted: #5f574f;
  --color-ink-subtle: #6e655c;

  /* Brand and action */
  --color-teal: #0f6e66;
  --color-teal-hover: #0b5b54;
  --color-teal-press: #094a45;
  --color-teal-tint: #e2f0ec;
  --color-evergreen: #173a36;
  --color-evergreen-hover: #21504a;
  --color-evergreen-active: #2a5e57;
  --color-cream: #f3ece0;
  --color-menu-label: #a9c2bb;
  --color-apricot: #f0b47a;
  --color-apricot-fill: #b5651d;
  --color-apricot-tint: #fcebd8;
  --color-terracotta: #8a4310;
  --color-danger: #b42318;
  --color-danger-hover: #931b12;
  --color-danger-tint: #fce9e6;

  /* "Your turn": waits for a decision of the reader (apricot tint, terracotta words: 6.23 to 1) */
  --color-turn-bg: #fcebd8;
  --color-turn-fg: #8a4310;
  --color-turn-dot: #b5651d;

  /* The six status families: background, text, dot */
  --color-waiting-bg: #fbefd7;
  --color-waiting-fg: #774700;
  --color-waiting-dot: #c98516;
  --color-warehouse-bg: #e3edfa;
  --color-warehouse-fg: #1c4c8a;
  --color-warehouse-dot: #3a78d0;
  --color-road-bg: #ede7fa;
  --color-road-fg: #4c3394;
  --color-road-dot: #7656d2;
  --color-done-bg: #e0f1e5;
  --color-done-fg: #1c5f35;
  --color-done-dot: #3a9659;
  --color-problem-bg: #fbe4df;
  --color-problem-fg: #972a1d;
  --color-problem-dot: #d2493b;
  --color-closed-bg: #eeeae4;
  --color-closed-fg: #544d46;
  --color-closed-dot: #968c82;

  /* Type scale (font size and line height) */
  --text-flag: 12.5px;
  --text-flag--line-height: 16px;
  --text-small: 13px;
  --text-small--line-height: 18px;
  --text-label: 14px;
  --text-label--line-height: 20px;
  --text-body: 15px;
  --text-body--line-height: 22px;
  --text-part-title: 15px;
  --text-part-title--line-height: 22px;
  --text-card-title: 17px;
  --text-card-title--line-height: 24px;
  --text-section-title: 20px;
  --text-section-title--line-height: 28px;
  --text-page-title: 28px;
  --text-page-title--line-height: 36px;
  --text-greeting: 32px;
  --text-greeting--line-height: 40px;
  --text-big-number: 34px;
  --text-big-number--line-height: 40px;

  /* Radius */
  --radius-chip: 8px;
  --radius-control: 10px;
  --radius-card: 14px;
  --radius-window: 18px;

  /* Elevation */
  --shadow-raised: 0 10px 28px -8px rgb(36 32 28 / 0.2), 0 2px 6px rgb(36 32 28 / 0.06);
  --shadow-window: 0 28px 56px -16px rgb(36 32 28 / 0.32), 0 4px 12px rgb(36 32 28 / 0.08);

  /* Motion */
  --ease-calm: cubic-bezier(0.2, 0.7, 0.2, 1);
}
```

## Appendix B. Base styles (`src/index.css`)

The fonts are imported in `src/main.tsx`:

```ts
import "@fontsource-variable/atkinson-hyperlegible-next/wght.css";
import "@fontsource-variable/atkinson-hyperlegible-mono/wght.css";
import "./index.css";
```

```css
@import "tailwindcss";
@import "../design-system/lms-admin/tokens.css";

/*
  Base styles of the LMS Admin web app. The tokens come from design-system/lms-admin/tokens.css.
  Components use Tailwind utilities; this file holds only what utilities cannot express well:
  the base type, focus rings, the window (dialog) motion, the print label and reduced motion.
*/

@layer base {
  html {
    -webkit-text-size-adjust: 100%;
    text-size-adjust: 100%;
    scroll-padding-top: 76px;
    color-scheme: light;
    scrollbar-color: var(--color-line-strong) var(--color-paper);
    -webkit-tap-highlight-color: transparent;
    touch-action: manipulation;
  }

  input,
  textarea {
    caret-color: var(--color-teal);
  }

  body {
    margin: 0;
    background: var(--color-paper);
    color: var(--color-ink);
    font-family: var(--font-sans);
    font-size: var(--text-body);
    line-height: var(--text-body--line-height);
    font-synthesis: none;
    text-rendering: optimizeLegibility;
    -webkit-font-smoothing: antialiased;
  }

  /* Tabular figures wherever numbers are compared. */
  table,
  .tabular,
  time,
  input[type="number"] {
    font-variant-numeric: tabular-nums;
  }

  h1,
  h2,
  h3,
  h4 {
    text-wrap: balance;
  }

  p {
    text-wrap: pretty;
  }

  /* One focus ring for the whole app: 2 px teal, 2 px away from the control. */
  :focus-visible {
    outline: 2px solid var(--color-teal);
    outline-offset: 2px;
  }

  .on-evergreen :focus-visible {
    outline-color: var(--color-apricot);
  }

  main:focus {
    outline: none;
  }

  button,
  [role="button"],
  summary,
  label[for],
  select {
    cursor: pointer;
  }

  button:disabled,
  select:disabled,
  input:disabled {
    cursor: not-allowed;
  }

  ::selection {
    background: #cbe5de;
    color: var(--color-ink);
  }

  input::placeholder,
  textarea::placeholder {
    color: var(--color-ink-subtle);
    opacity: 1;
  }
}

/* Windows (native dialog): fade and grow in, backdrop fades in. */
dialog.lms-dialog {
  overscroll-behavior: contain;
  padding: 0;
  border: none;
  background: transparent;
  max-width: none;
  max-height: none;
  overflow: visible;
}

dialog.lms-dialog[open] {
  animation: lms-dialog-in 180ms var(--ease-calm);
}

dialog.lms-dialog::backdrop {
  background: rgb(23 32 30 / 0.45);
  animation: lms-fade-in 180ms var(--ease-calm);
}

@keyframes lms-dialog-in {
  from {
    opacity: 0;
    transform: scale(0.97);
  }
  to {
    opacity: 1;
    transform: scale(1);
  }
}

@keyframes lms-fade-in {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}

@keyframes lms-menu-in {
  from {
    opacity: 0;
    transform: translateY(-4px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

@keyframes lms-toast-in {
  from {
    opacity: 0;
    transform: translateY(-8px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

@keyframes lms-drawer-in {
  from {
    transform: translateX(-100%);
  }
  to {
    transform: translateX(0);
  }
}

@keyframes lms-decided {
  from {
    background-color: var(--color-done-bg);
  }
  to {
    background-color: transparent;
  }
}

@keyframes lms-spin {
  to {
    transform: rotate(360deg);
  }
}

.lms-menu-in {
  animation: lms-menu-in 140ms ease-out;
}

.lms-toast-in {
  animation: lms-toast-in 200ms var(--ease-calm);
}

.lms-drawer-in {
  animation: lms-drawer-in 200ms var(--ease-calm);
}

.lms-decided-row {
  animation: lms-decided 2.4s ease-out;
}

.lms-spin {
  animation: lms-spin 0.8s linear infinite;
}

/* Thin, visible scrollbars for wide tables (a table that scrolls must show that it scrolls). */
.lms-scroll-x {
  /* positioned, so screen-reader-only text inside a wide table stays inside the scroll box */
  position: relative;
  overflow-x: auto;
  scrollbar-width: thin;
  scrollbar-color: var(--color-line-strong) transparent;
}

.lms-scroll-x:focus-visible {
  outline-offset: -2px;
}

/* Print only the QR label (Products, "Show QR code", "Print label"). */
@media print {
  html.lms-print-label body * {
    visibility: hidden !important;
  }

  html.lms-print-label .lms-print-area,
  html.lms-print-label .lms-print-area * {
    visibility: visible !important;
  }

  html.lms-print-label .lms-print-area {
    position: fixed;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    background: white;
  }

  html.lms-print-label dialog::backdrop {
    background: white;
  }
}

/* People who switched animations off get every change at once. */
@media (prefers-reduced-motion: reduce) {
  *,
  *::before,
  *::after,
  dialog.lms-dialog::backdrop {
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
    scroll-behavior: auto !important;
  }
}
```

## Appendix C. Class recipes of the parts

Tailwind classes of the reference build. `cn()` joins classes and leaves out empty ones.

```ts
// ----- Buttons (src/components/ui.tsx)

const LEVEL: Record<ButtonLevel, string> = {
  main: "bg-teal text-white hover:bg-teal-hover active:bg-teal-press border border-transparent",
  secondary: "bg-surface text-ink border border-field-line hover:bg-hover",
  quiet: "bg-transparent text-teal hover:bg-teal-tint hover:text-teal-hover border border-transparent",
  danger: "bg-surface text-danger border border-field-line hover:border-danger hover:bg-danger-tint",
  "danger-filled": "bg-danger text-white hover:bg-danger-hover border border-transparent",
};
export function buttonClass(level: ButtonLevel = "secondary", small = false, extra?: string): string {
  return cn(
    "inline-flex items-center justify-center gap-2 rounded-control font-semibold transition-colors duration-[120ms] ease-out",
    "active:translate-y-px disabled:translate-y-0 disabled:border-transparent disabled:bg-sand disabled:text-ink-muted",
    // a blocked button (aria-disabled) looks switched off but stays a Tab stop, so its reason can be read
    "aria-disabled:cursor-not-allowed aria-disabled:border-transparent aria-disabled:bg-sand aria-disabled:text-ink-muted aria-disabled:hover:border-transparent aria-disabled:hover:bg-sand aria-disabled:active:translate-y-0",
    small ? "min-h-[34px] px-3 text-label pointer-coarse:min-h-10" : "min-h-10 px-4 text-body pointer-coarse:min-h-11",
    level === "quiet" && (small ? "px-2" : "px-3"),
    LEVEL[level],
    extra,
  );
}

// ----- Text link (src/components/ui.tsx)

export function TextLink({ className, ...rest }: LinkProps) {
  return (
    <Link
      className={cn(
        "whitespace-nowrap font-semibold text-teal underline decoration-teal/35 underline-offset-[3px] hover:text-teal-hover hover:decoration-teal-hover",
        // on touch screens the hit area grows to 40 px whatever the line height; the negative margin keeps the line in place
        "pointer-coarse:inline-block pointer-coarse:-my-[calc((40px_-_1lh)/2)] pointer-coarse:py-[calc((40px_-_1lh)/2)]",
        className,
      )}
      {...rest}
    />
  );
}

// ----- Badge, flag and count pill (src/components/ui.tsx)

const FAMILY: Record<Family, { badge: string; dot: string; flag: string }> = {
  turn: { badge: "bg-turn-bg text-turn-fg", dot: "bg-turn-dot", flag: "text-turn-fg border-turn-dot" },
  waiting: { badge: "bg-waiting-bg text-waiting-fg", dot: "bg-waiting-dot", flag: "text-waiting-fg border-waiting-dot" },
  warehouse: { badge: "bg-warehouse-bg text-warehouse-fg", dot: "bg-warehouse-dot", flag: "text-warehouse-fg border-warehouse-dot" },
  road: { badge: "bg-road-bg text-road-fg", dot: "bg-road-dot", flag: "text-road-fg border-road-dot" },
  done: { badge: "bg-done-bg text-done-fg", dot: "bg-done-dot", flag: "text-done-fg border-done-dot" },
  problem: { badge: "bg-problem-bg text-problem-fg", dot: "bg-problem-dot", flag: "text-problem-fg border-problem-dot" },
  closed: { badge: "bg-closed-bg text-closed-fg", dot: "bg-closed-dot", flag: "text-closed-fg border-closed-dot" },
};
export function StatusBadge({ word, look }: { word?: string; look?: StatusLook }) {
  const resolved = look ?? statusLook(word ?? "UNKNOWN");
  return (
    <span className={cn("inline-flex h-6 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 text-small font-semibold", FAMILY[resolved.family].badge)}>
      <span aria-hidden="true" className={cn("size-[7px] shrink-0 rounded-full", FAMILY[resolved.family].dot)} />
      {resolved.label}
    </span>
  );
}
export function Flag({ family, children }: { family: Family; children: ReactNode }) {
  return (
    <span className={cn("inline-flex h-5 shrink-0 items-center whitespace-nowrap rounded-chip border bg-surface px-1.5 text-flag font-[650]", FAMILY[family].flag)}>{children}</span>
  );
}
export function CountPill({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cn("inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-sunken px-2 text-small font-semibold tabular text-ink-muted", className)}>{children}</span>;
}

// ----- Card, card header, strip, body and part (src/components/ui.tsx)

export function Slip({ children, className, id, labelledBy, as: Tag = "section" }: { children: ReactNode; className?: string; id?: string; labelledBy?: string; as?: "section" | "div" }) {
  return (
    <Tag id={id} aria-labelledby={labelledBy} className={cn("min-w-0 rounded-card border border-line bg-surface", className)}>
      {children}
    </Tag>
  );
}
export function SlipHeader({ title, titleID, count, controls, level = 2 }: { title: ReactNode; titleID?: string; count?: ReactNode; controls?: ReactNode; level?: 2 | 3 }) {
  const Heading = level === 2 ? "h2" : "h3";
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-line px-4 py-3.5 md:px-5">
      <div className="flex min-w-0 items-center gap-2.5">
        <Heading id={titleID} className="text-card-title font-[650] text-ink">
          {title}
        </Heading>
        {count !== undefined && <CountPill>{count}</CountPill>}
      </div>
      {controls && <div className="flex flex-wrap items-center gap-2">{controls}</div>}
    </div>
  );
}
export function SlipStrip({ children }: { children: ReactNode }) {
  return <div className="border-b border-line bg-sunken px-4 py-2.5 md:px-5">{children}</div>;
}
export function SlipBody({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("px-4 py-4 md:px-5", className)}>{children}</div>;
}
export function Part({ title, count, children, id }: { title: string; count?: number; children: ReactNode; id?: string }) {
  return (
    <div id={id} className="overflow-hidden rounded-[12px] border border-line">
      <div className="flex items-center gap-2 border-b border-line bg-sunken px-3.5 py-2">
        <h3 className="text-part-title font-[650]">{title}</h3>
        {count !== undefined && <CountPill className="bg-surface">{count}</CountPill>}
      </div>
      <div>{children}</div>
    </div>
  );
}

// ----- Messages (src/components/ui.tsx)

const MESSAGE_STYLE: Record<MessageKind, { box: string; icon: ReactNode }> = {
  success: { box: "bg-done-bg text-done-fg", icon: <CheckCircle2 aria-hidden="true" className="mt-px size-[18px] shrink-0" /> },
  error: { box: "bg-danger-tint text-problem-fg", icon: <AlertTriangle aria-hidden="true" className="mt-px size-[18px] shrink-0" /> },
  information: { box: "bg-teal-tint text-teal-hover", icon: <Info aria-hidden="true" className="mt-px size-[18px] shrink-0" /> },
};
export function InlineMessage({ kind, children, className }: { kind: MessageKind; children: ReactNode; className?: string }) {
  return (
    <div className={cn("flex items-start gap-2.5 rounded-control px-3.5 py-2.5 text-body", MESSAGE_STYLE[kind].box, className)}>
      {MESSAGE_STYLE[kind].icon}
      <div className="min-w-0 font-medium">{children}</div>
    </div>
  );
}
export function Note({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <p className={cn("flex items-start gap-2 text-small text-ink-muted", className)}>
      <Info aria-hidden="true" className="mt-px size-4 shrink-0" />
      <span>{children}</span>
    </p>
  );
}

// ----- Page header and cell lines (src/components/ui.tsx)

export function PageHeader({ title, count, actions, back, extra }: { title: ReactNode; count?: ReactNode; actions?: ReactNode; back?: ReactNode; extra?: ReactNode }) {
  return (
    <div className="mb-5 lg:mb-6">
      {back && <div className="mb-3">{back}</div>}
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div className="min-w-0">
          <h1 className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[24px] font-bold leading-8 tracking-[-0.01em] md:text-page-title">{title}</h1>
          {count && <p className="mt-1 text-body text-ink-muted">{count}</p>}
          {extra}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2 max-md:[&>*]:grow md:shrink-0">{actions}</div>}
      </div>
    </div>
  );
}
export function CellMain({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("flex flex-wrap items-center gap-x-2 gap-y-1", className)}>{children}</div>;
}
export function CellSub({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("mt-1 text-small text-ink-muted [&>span]:align-middle [&>span:not(:first-child)]:ml-1.5", className)}>{children}</div>;
}

// ----- Progress bar (src/components/ui.tsx)

export function ProgressBar({ value, max, labelID, tone = "apricot", className }: { value: number; max: number; labelID: string; tone?: "apricot" | "teal"; className?: string }) {
  const percent = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0;
  return (
    <div role="progressbar" aria-labelledby={labelID} aria-valuemin={0} aria-valuemax={max} aria-valuenow={value} className={cn("h-2 w-full overflow-hidden rounded-full bg-track", className)}>
      <div
        className={cn("h-full w-full rounded-full transition-[clip-path] duration-[400ms] ease-out", tone === "apricot" ? "bg-apricot-fill" : "bg-teal")}
        style={{ clipPath: `inset(0 ${100 - percent}% 0 0 round 999px)` }}
      />
    </div>
  );
}

// ----- Fields (src/components/form.tsx)

export const inputClass =
  "w-full min-h-10 rounded-control border border-field-line bg-surface px-3 py-2 text-body text-ink max-md:text-[16px] pointer-coarse:min-h-11 " +
  "hover:border-ink-muted disabled:cursor-not-allowed disabled:bg-sunken disabled:text-ink-muted aria-[invalid=true]:border-danger aria-[invalid=true]:border-2";
// label: "text-label font-semibold text-ink"; help: "text-small text-ink-muted"; error: "flex items-start gap-1.5 text-small font-semibold text-danger" with an alert icon

// ----- Side menu (src/components/Frame.tsx), inside <aside className="on-evergreen bg-evergreen">

const menuGroupLabel = "px-3 pb-1.5 text-flag font-[650] text-menu-label";
const menuEntry = (isActive: boolean) =>
  cn(
    "relative flex min-h-10 items-center gap-3 rounded-control px-3 text-body transition-colors duration-[120ms] pointer-coarse:min-h-11",
    isActive ? "bg-evergreen-active font-semibold text-cream" : "font-medium text-cream/90 hover:bg-evergreen-hover hover:text-cream",
  );
const currentEntryBar = "absolute inset-y-2 left-0 w-[3px] rounded-full bg-apricot"; // aria-hidden, only on the current entry
const menuCounter = "inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-apricot px-1.5 text-small font-bold tabular text-ink";

// ----- Segmented filter button (src/components/SegmentedFilter.tsx)

const segment = (pressed: boolean, empty: boolean) =>
  cn(
    "inline-flex min-h-9 items-center gap-2 rounded-full border px-3 text-label font-semibold transition-colors duration-[120ms] pointer-coarse:min-h-10",
    pressed ? "border-teal bg-teal-tint text-teal-hover" : "border-line bg-surface text-ink hover:border-field-line hover:bg-hover",
    !pressed && empty && "text-ink-muted",
  );

// ----- Toasts (src/components/Toast.tsx)

const toastPlace = "pointer-events-none fixed inset-x-2 top-[64px] z-[60] flex flex-col items-stretch gap-2 sm:inset-x-auto sm:right-6 sm:top-[72px] sm:w-[400px]"; // aria-live="polite"
const toast = "lms-toast-in pointer-events-auto flex items-start gap-3 rounded-card border border-line bg-surface px-4 py-3 text-body font-medium shadow-raised"; // role="status"

// ----- Window (src/components/Dialog.tsx), inside <dialog className="lms-dialog m-auto"> opened with showModal()

const windowPanel = (wide: boolean) =>
  cn(
    "flex max-h-[calc(100dvh-24px)] w-[calc(100vw-16px)] flex-col rounded-window bg-surface text-ink shadow-window sm:max-h-[calc(100dvh-48px)]",
    wide ? "sm:w-[640px]" : "sm:w-[520px]",
  );
const windowTitleBox = "px-5 pb-2 pt-5"; // holds <h2 className="text-card-title font-[650]">
const windowBody = "flex min-h-0 flex-col gap-4 overflow-y-auto overscroll-contain px-5 pb-5 pt-2";
const windowFooter = "flex flex-col-reverse gap-2 border-t border-line px-5 py-4 sm:flex-row sm:justify-end [&>*]:max-sm:w-full";

// ----- Tables (src/components/DataTable.tsx)

const cellPad = "px-3 first:pl-4 last:pr-4 md:first:pl-5 md:last:pr-5";
const headCell = "whitespace-nowrap border-b border-line bg-sunken py-2.5 text-small font-semibold text-ink-muted"; // numbers: + text-right
const bodyCell = "border-b border-line py-3 align-top transition-colors duration-[120ms] group-last:border-b-0 group-hover:bg-hover"; // first cell: + font-semibold; numbers: + whitespace-nowrap text-right tabular
const pinnedFirst = "sticky left-0 z-[1] bg-surface shadow-[1px_0_0_var(--color-line),6px_0_8px_-6px_rgb(36_32_28/0.14)]";
const pinnedActions = "sticky right-0 z-[1] bg-surface shadow-[-1px_0_0_var(--color-line),-6px_0_8px_-6px_rgb(36_32_28/0.14)]";
// the box around a table: <div role="region" aria-label="Users table" tabIndex={overflowing ? 0 : undefined} className="lms-scroll-x">
```
