# Step D: Web Interface Guidelines review of the Warehouse Worker pages

Done 2026-11-23 with the `web-design-guidelines` skill. Rules fetched the same day from
`https://raw.githubusercontent.com/vercel-labs/web-interface-guidelines/main/command.md` (16 sections: accessibility,
focus states, forms, animation, typography, content handling, images, performance, navigation and state, touch and
interaction, safe areas and layout, dark mode and theming, locale and i18n, hydration safety, hover and interactive
states, content and copy, plus the anti-pattern list). Files reviewed: `src/warehouse/WarehouseFrame.tsx`,
`src/warehouse/pages/*.tsx`, `src/warehouse/components/*.tsx`, `src/warehouse/lib/*.ts`, `src/warehouse/api/*.ts`
(user-facing messages), and the shared parts added for this role: `src/shared/components/ScanBox.tsx`,
`ProgressCount.tsx`, `QRLabel.tsx`, `QueuePanel.tsx`, `src/shared/lib/privacy.ts`. The other shared parts were reviewed
in the Client review (`design/WEB_GUIDELINES_REVIEW_CLIENT.md`) and in AdminWebApp; they were checked again here in
their new use.

Severity: **high** (a task or a person is blocked), **medium** (a rule is broken in a way people meet), **low**
(polish). Every high and medium finding is fixed; low findings are fixed where cheap or kept with a reason.

## Findings

```text
## src/warehouse/pages/OverviewPage.tsx
OverviewPage.tsx:150 - medium - the current task card and the Today band were rendered twice (one hidden per breakpoint), so ids such as currentTaskTitle and overviewToday-line were duplicated and aria-labelledby could point at the hidden copy → each renders once, placed by a breakpoint hook (fixed)

## src/warehouse/pages/ScanLogPage.tsx
ScanLogPage.tsx:52 - medium - "Scan errors" lists every refused scan the server returns (up to 200) in one table, over the 50-row rule → 20 rows a page with a pager for both tables, the page numbers in the address (?activity=, ?errors=) (fixed)

## src/warehouse/pages/ReceiveReturnPage.tsx
ReceiveReturnPage.tsx:30 - medium - typed counts and the note were lost on reload or closing the tab without a warning → beforeunload while the check has input and is not confirmed (fixed)
ReceiveReturnPage.tsx:30 - low - in-app navigation (menu, Back to returns) does not ask first; nothing is recorded until "Confirm receipt" and the counts take seconds to type again (kept)

## src/warehouse/pages/PickingTaskPage.tsx
PickingTaskPage.tsx:222 - low - straight apostrophe "Admin's" in copy → ’ (fixed)
PickingTaskPage.tsx:223 - low - straight apostrophe "Admin's" in copy → ’ (fixed)
PickingTaskPage.tsx:330 - low - id resolveReason repeated when two cases wait for restock → one id per case (fixed)

## src/shared/components/ScanBox.tsx
ScanBox.tsx:76 - low - focus on open (autoFocus rule): justified, the page's one job is scanning (MASTER 12.14); never below 768 px (kept)
ScanBox.tsx:146 - low - placeholder "e.g. SKU-1001" does not end with "…": MASTER 12.5 keeps "…" for search boxes and shows an example in other fields (kept)

## Every page
all - low - dates and times use the fixed "2026-11-12 09:14" format instead of Intl.DateTimeFormat: MASTER 13.5 rule, the same on every LMS page (kept)
all - low - sentence case instead of Title Case for headings and buttons: MASTER 5 rule (kept)
all - low - blocked buttons stay focusable with aria-disabled and a reason line instead of staying enabled until the request starts: MASTER 12.3 rule; busy buttons show a spinner (kept)
all - low - order references in links carry no translate="no" (only codes in the scan box, QR labels and the package label do), the same as the Admin and Client pages (kept)

## src/warehouse/pages/PickupListsPage.tsx
PickupListsPage.tsx:250 - low - the "All" list table is not paged; the stand-in has 6 lists and the live endpoint is a GAP (migration Part 4.4) → page it when the endpoint exists (kept)
```

## Passed without findings

`WarehouseFrame.tsx`, `MyOrdersPage.tsx`, `AvailableOrdersPage.tsx`, `PickupListPage.tsx`, `ReturnsPage.tsx`,
`NotificationsPage.tsx`, `StockPage.tsx`, `HistoryPage.tsx`, `OrderPage.tsx`, `TestToolsPage.tsx`,
`WarehouseNotFoundPage.tsx`, `CurrentTask.tsx`, `PageStates.tsx`, `ReversePickDialog.tsx`, `ReportShortageDialog.tsx`,
`ProgressCount.tsx`, `QRLabel.tsx`, `QueuePanel.tsx`, `privacy.ts`.

What was checked there: every button and link named (row buttons with their row: "Start picking order ORD-10251",
"Reverse pick of SKU-1001 …", "Actions for SKU-1001"); icons `aria-hidden`; the QR drawing `role="img"` with its
text; fields labelled with `name`, `autocomplete="off"`, `spellCheck={false}` on codes and searches; the tick boxes
of Pickup lists inside their label (one hit target); live regions for the scan answer, the "Ready for a list" line
and the problem list; `role="alert"` on refusals; tabular numbers in every count and table; curly quotes around
notes; "…" in every busy label; filters, pages and the list filter in the address; real links for every move to a
page; confirm windows for packing, releasing a package and a receipt with a discrepancy; no `transition: all`, no
`outline-none`, no click handlers on `div`, no images; `scroll-padding-top` keeps a focused field clear of the
sticky top bar; `touch-action: manipulation` and the tap highlight are set in the base styles; `overscroll-behavior:
contain` on windows and the drawer.

## Copy check

The words follow MASTER Section 13 and its Section 19.3 entries: verbs and the thing on buttons ("Confirm packing",
"Create list of 2 packages", "Record restock"), errors that name the fix ("Put it back and scan the next item.",
"Count the units of SKU-1062 first."), counts in numerals with singular and plural spelled out, no exclamation
marks, no "we"; no city, region or time zone in labels or sample data (brief 3.6).
