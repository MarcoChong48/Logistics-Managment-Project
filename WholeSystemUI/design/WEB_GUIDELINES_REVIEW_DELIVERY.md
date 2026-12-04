# Step D: Web Interface Guidelines review of the Delivery Worker pages

Done 2026-12-01 with the `web-design-guidelines` skill, after the Step C fixes and polish. Rules fetched the same day
from `https://raw.githubusercontent.com/vercel-labs/web-interface-guidelines/main/command.md` (accessibility, focus
states, forms, animation, typography, content handling, images, performance, navigation and state, touch and
interaction, safe areas and layout, dark mode and theming, locale and i18n, hydration safety, hover and interactive
states, content and copy, plus the anti-pattern list). Files reviewed: `src/delivery/DeliveryFrame.tsx`,
`src/delivery/pages/*.tsx`, `src/delivery/components/*.tsx`, `src/delivery/lib/*.ts`, `src/delivery/api/*.ts`
(user-facing messages), and the shared parts added or changed for this role: `src/shared/components/CaptureBox.tsx`,
`CameraScanWindow.tsx`, `NoticeList.tsx`, `Journey.tsx`, `DataTable.tsx`, `Frame.tsx` (drawer header),
`src/shared/lib/keepCodes.tsx`. The base styles (`src/shared/index.css`) already set `touch-action: manipulation`,
`-webkit-tap-highlight-color`, `:focus-visible` rings, `text-wrap: balance/pretty`, `color-scheme: light`,
`overscroll-behavior: contain` in windows and reduced motion.

Severity: **high** (a task or a person is blocked), **medium** (a rule is broken in a way people meet), **low**
(polish). Every high and medium finding is fixed; low findings are fixed where cheap or kept with a reason.

## Findings

```text
## src/delivery/pages/DeliveriesPage.tsx
DeliveriesPage.tsx:93 - medium - the search box wrote any typed text (a recipient's name) to the address (navigation-state rule against MASTER 14 privacy) → the search stays in the page; only an order or package code goes into ?q= (fixed in Step C, checked in flows_delivery.py)
DeliveriesPage.tsx:188 - medium - "Report return" was named "Report the return of order …": the visible words were not inside the accessible name → "Report return of order …" (fixed)
DeliveriesPage.tsx:93 - low - a name search is not deep-linkable (URL-state rule) on purpose: privacy wins (kept)

## src/delivery/pages/ReturnsPage.tsx
ReturnsPage.tsx:88 - medium - same name mismatch as above → "Report return of order …" (fixed)

## src/delivery/pages/PickupListPage.tsx
PickupListPage.tsx:137 - medium - "Report problem" named "Report a problem with package …" → "Report problem with package …" (fixed)
PickupListPage.tsx:186 - low - focus on open (autoFocus rule): with a mouse only, and only while packages wait (a handheld scanner types into the field); never on a touch screen (kept)

## src/delivery/pages/PickupPage.tsx
PickupPage.tsx:50 - medium - "Open list" / "Collect packages" named "Open pickup list N" → "Open list: pickup list N", "Collect packages: pickup list N" (fixed)

## src/delivery/pages/RecordOutcomePage.tsx
RecordOutcomePage.tsx:214 - medium - "Use this photo" named "Use the photo saved at …" → "Use this photo, saved at …" (fixed)
RecordOutcomePage.tsx:55 - medium - a chosen reason and a typed note of the Failed tab were lost on reload or closing the tab without a warning → beforeunload while they are not recorded (fixed)
RecordOutcomePage.tsx:55 - low - in-app navigation (menu, back link) does not ask first; the proof is saved on capture and the reason takes seconds to choose again (kept, as on the Warehouse's Receive return)
RecordOutcomePage.tsx:213 - low - the "Earlier captures" disclosure is not kept in the address (URL-state rule): it opens on demand and shows nothing new (kept)
RecordOutcomePage.tsx:258 - low - the outcome bar uses env(safe-area-inset-bottom); index.html has no viewport-fit=cover, so the value is 0 and the browser keeps the bar above its own toolbar (kept: changing the shared viewport would move every role's frame)

## src/delivery/pages/OverviewPage.tsx
OverviewPage.tsx:187 - medium - review links read "Open the list" for every stale list (link purpose unclear) → "Open pickup list N" / "Open order ORD-…" (fixed, also on Notifications)
OverviewPage.tsx:121 - low - the delivered band is plain page content, not a live region; it is the first content after the title of the page the person lands on (kept)

## src/delivery/pages/TestToolsPage.tsx
TestToolsPage.tsx:57 - low - straight apostrophes in copy (list's, order's, client's, phone's) → ’ (fixed, 7 places)

## src/delivery/components/ProofWindow.tsx
ProofWindow.tsx:22 - medium - img without width and height (layout shift; anti-pattern list) → width 640, height 480, h-auto (fixed)

## src/shared/components/CaptureBox.tsx
CaptureBox.tsx:69 - medium - img without width and height → width 400, height 300, h-auto (fixed)
CaptureBox.tsx:91 - medium - "Remove from this delivery" named "Remove the photo from this delivery" → "Remove from this delivery: the photo" (fixed in Step C polish)
CaptureBox.tsx:212 - low - the drawing area is a gesture (gesture rule): the photo is always the other way, and the window says so (kept; signing is drawing by nature)

## src/shared/components/CameraScanWindow.tsx
CameraScanWindow.tsx:150 - low - the live camera picture has no captions or controls (media rule): it is a viewfinder, not media; it is named "Camera picture" and stops when the window closes (kept)

## src/delivery/components/Dialogs.tsx
Dialogs.tsx:120 - low - the reason of Report return is lost if the window is closed (unsaved-changes rule): one short line, the tap reasons fill it again (kept)
Dialogs.tsx:1 - low - "This pickup already has a return report." (a refusal shown in the window) names no next step; it can only happen when a return was already reported for this pickup, which the pages block before sending (kept)

## Every page
all - low - dates and times use the fixed "2026-11-12 09:14" format instead of Intl.DateTimeFormat: MASTER 13.5 rule, the same on every LMS page (kept)
all - low - Title Case for headings and buttons: MASTER 5 and 13 use sentence case on every LMS page (kept)
all - low - placeholders of the scan boxes show an example ("e.g. PKG-10255") without an ellipsis: MASTER 12.5 keeps "…" for search boxes (kept)
all - low - order and package codes in running text carry no translate="no" (the codes in scan fields and the wordmark do): the same on the Client and Warehouse pages (kept)

## src/delivery/lib/*.ts, src/delivery/api/*.ts, DeliveryFrame.tsx, NextStepCard.tsx, DeliveringTo.tsx, ClaimBox.tsx, LostAnswer.tsx, PageStates.tsx, DeliveryPage.tsx, HistoryPage.tsx, NotificationsPage.tsx, IntegrationsPage.tsx, DeliveryNotFoundPage.tsx
✓ pass
```

## Result

0 high, 11 medium (all fixed), 15 low (1 fixed, 14 kept with their reason). After the fixes: `npm run build` passes;
`tests/a11y_scan.py delivery` at 390 and 1440 px, `tests/flows_delivery.py` and `tests/screenshots.py delivery` are rerun in
Step E (README, Delivery section, Last results).

# Review of the changes of 2026-12-03 (done 2026-12-04)

Rules fetched again on 2026-12-04 from the same address. Reviewed: the new and changed files of `src/delivery/` and the shared parts that
changed with them (`CameraScanWindow`, `ScanBox`, `ChangedByAdmin`, `keepCodes`, `index.css`). The pages were also checked with order
references as long as those of the live system (40 characters). **0 high, 6 medium, 6 low.** Every medium finding is fixed.

```text
src/delivery/pages/HistoryPage.tsx - medium - on a phone a live order reference covered the status of its row → the package number leads, the order breaks in small text
src/delivery/components/NextStepCard.tsx - medium - a live order reference made the Overview 58 px too wide on a phone → "Open package 222"
src/delivery/components/Dialogs.tsx, pages/RecordOutcomePage.tsx, shared/lib/keepCodes.tsx - medium - a long code could not break in titles and messages → fixed
src/delivery/pages/ReturnsPage.tsx - medium - the visible words "Hand back to the warehouse" were not part of the button's name → fixed
src/delivery/components/ActionBar.tsx - medium - the taller bar with a retry could cover the focused control → more scroll padding
src/delivery/pages/CollectPage.tsx - medium - the answer to a typed code stood under the bar → fixed in Step C
src/delivery/pages/CollectPage.tsx - low - the link "1 item" was 36 px wide on a touch screen → fixed: 40 px
src/delivery/pages/CollectPage.tsx - low - the scan field takes focus when the page opens, with a mouse only → kept: a hardware scanner types into it
src/delivery/components/Dialogs.tsx - low - a typed reason is lost when the window closes → kept: one short line, already filled in after a failed delivery
src/delivery/pages/DeliveriesPage.tsx - low - a search for a name is not in the address → kept: privacy (MASTER 14)
src/shared/components/ScanBox.tsx - low - the placeholder "e.g. 221" has no ellipsis → kept: MASTER 12.5
all pages - low - headings in sentence case and the fixed date format → kept: MASTER 13.3 and 13.5
```
