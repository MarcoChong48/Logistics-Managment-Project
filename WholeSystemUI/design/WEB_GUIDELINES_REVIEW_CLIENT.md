# Step D: Web Interface Guidelines review of the Client pages and the shared pages

Done 2026-11-23 with the `web-design-guidelines` skill. Rules fetched the same day from
`https://raw.githubusercontent.com/vercel-labs/web-interface-guidelines/main/command.md` (16 sections, about 100
rules). Files reviewed: `src/App.tsx`, `src/client/ClientFrame.tsx`, `src/client/pages/*.tsx`,
`src/client/components/*.tsx`, `src/shared/components/*.tsx`, `src/shared/pages/*.tsx`, `src/shared/index.css`.
The parts copied from AdminWebApp were reviewed there already (`AdminWebApp/design-system/lms-admin/WEB_GUIDELINES_REVIEW.md`);
they were checked again here in their new use.

Severity: **high** (a task or a person is blocked), **medium** (a rule is broken in a way people meet), **low**
(polish). Every high and medium finding is fixed; low findings are fixed where cheap or kept with a reason.

## Findings

```text
## src/client/components/CheckoutBox.tsx
CheckoutBox.tsx:101 - medium - state changes (checking, ended, not available) not in a live region → wrapped in aria-live="polite" (fixed)

## src/client/components/TotalBar.tsx + src/shared/index.css
TotalBar.tsx:9 - medium - fixed bar can cover the focused field at the bottom of the screen → html:has(.lms-total-bar) { scroll-padding-bottom: 88px } below 1024 px (fixed)

## src/client/pages/PlaceOrderPage.tsx
PlaceOrderPage.tsx:89 - medium - leaving a filled-in order lost it without a warning (only a lost answer was guarded) → beforeunload + "Leave this order?" also while products are chosen (fixed)
PlaceOrderPage.tsx:189 - low - straight apostrophe "page's" → ’ (fixed)
PlaceOrderPage.tsx:406 - medium - number values on row cards broke inside ("HKD 80." / "00") at 1024 px → whitespace-nowrap on card numbers, two values to a line (fixed in Step C polish, DataTable.tsx)

## src/client/pages/AccountPage.tsx
AccountPage.tsx:36 - medium - unsaved delivery details lost on reload without a warning → beforeunload while the fields differ from the saved values (fixed)

## src/client/components/ChoiceCard.tsx
ChoiceCard.tsx:105 - low - jump target heading without scroll-margin-top under the sticky top bar → scroll-mt-20 (fixed)
ChoiceCard.tsx:105 - pass - outline-none on a tabIndex={-1} jump target (MASTER 15: only jump targets have no ring)

## src/shared/components/NoticeList.tsx
NoticeList.tsx:21 - low - "Show more" can grow the list past 50 rows → content-visibility: auto with an intrinsic size (fixed)

## src/client/pages/TestToolsPage.tsx
TestToolsPage.tsx:87,100,113,129,142,168 - low - straight apostrophes "order's" → ’ (fixed)
TestToolsPage.tsx:321 - pass - outline-none on the stage headings (jump targets)

## src/shared/components/Journey.tsx
Journey.tsx:111 - medium - "Pay for this order" link 20 px tall on touch → TextLink with the 40 px touch hit area (fixed in Step C)

## src/client/pages/OverviewPage.tsx
✓ pass

## src/client/pages/OrdersPage.tsx
✓ pass (filter and page in the address; row buttons named with their row)

## src/client/pages/OrderPage.tsx
✓ pass (destructive "Cancel order" opens a confirm window; deep link ?step=choose)

## src/client/pages/PayPage.tsx, NotificationsPage.tsx, ClientNotFoundPage.tsx, src/client/ClientFrame.tsx, src/App.tsx
✓ pass

## src/client/components/DeliveryDetailsFields.tsx, TestPaymentWindow.tsx, PageStates.tsx
✓ pass (type="tel" + inputMode="tel" on the phone, names, autocomplete="off", loading text ends with …)

## src/shared/components/QuantityField.tsx, Summary.tsx, ProblemList.tsx, ResultCard.tsx, Frame.tsx, DataTable.tsx, Pager.tsx
✓ pass (sr-only label named with its row, inputMode="numeric", tabular figures, problem links move focus)

## src/shared/pages/LoginPage.tsx, WelcomePage.tsx, ChangePasswordPage.tsx, AuthLayout.tsx, NotFoundPage.tsx
✓ pass (autocomplete="username" / "current-password" / "new-password", Show / Hide with words, spellCheck off on usernames)

## src/shared/index.css
✓ pass (prefers-reduced-motion, touch-action: manipulation, tap highlight set, overscroll-behavior: contain in windows, color-scheme light, scroll-padding-top under the sticky bar)
```

## Rules kept different on purpose (design system wins)

| Guideline | Why the pages differ | Source |
|---|---|---|
| Title Case for headings and buttons | Every LMS page uses sentence case | MASTER 5, 13.1 |
| Dates, times and money through `Intl.*` | One fixed format on every page: `2026-11-12 09:14`, `HKD 1,234.50`, the browser's own time without a zone | MASTER 13.5 (`src/shared/lib/format.ts`), brief 3.6 |
| Placeholders end with "…" and show a pattern | Example placeholders read "e.g. Mei Lam" (no ellipsis); only search boxes end with "…" ("Search products…") | MASTER 12.5 |
| Submit stays enabled until the request starts | A blocked main button stays a Tab stop with its reason ("Refresh the product list first."); confirm buttons wait for a reason or a tick (requirement line) | MASTER 12.3, 12.10 |
| `&` for "and" where space is short | Words are written out | MASTER 13.1 |
| `translate="no"` on identifiers | Kept on the wordmark, usernames and SKUs; order references in running text are plain text (they are read out as such) | MASTER 15 |
| Virtualize lists over 50 items | Lists are paged at 20 (orders, products); the notice list uses `content-visibility` instead | MASTER 12.7 |

## Copy check

The words were checked against MASTER 13 (which follows the taste skill's copy rules): buttons are a verb and
the thing ("Pay for order", "Choose next step", "Request redelivery", "Show more notifications"), no "OK",
"Submit", "Continue" or "Learn more"; no exclamation marks; no "we" or "I"; staff words (Admin, Delivery Worker,
picking task, shortage case, version) are out of the client copy except on Test tools, whose tools act as those
roles; ellipses are the single character; quotes and apostrophes are curly in copy.

## Result

- 0 high findings; 6 medium findings, all fixed; 4 low findings, all fixed.
- After the fixes: `tests/flows_client.py` 68 of 68 at 1440 x 900 and 390 x 844; `npm run build` passes.

# Review of the changes of 2026-12-03 (done 2026-12-04)

Rules fetched again on 2026-12-04 from the same address. Reviewed: the new and changed files of `src/client/` and the shared parts that
changed with them (`Journey`, `NoticeList`, `keepCodes`, `LoginPage`). The pages were also checked with order references as long as those of
the live system (40 characters), at 360, 390, 1024 and 1440 px. **0 high, 4 medium, 8 low.** Every medium finding is fixed.

```text
src/client/components/DeliveryDetailsCard.tsx - medium - a reload lost a typed address without a word → the browser asks first (lib/useUnsavedWarning.ts, also in Account settings)
src/client/components/TestPaymentWindow.tsx - medium - the keyboard started again at the top when the window closed → back on the checkout button, or at the result
src/shared/components/NoticeList.tsx - medium - the visible words "Mark as read" were not one piece of the button's name → "Mark as read: “Delivery failed” of order ORD-10245"
src/shared/lib/keepCodes.tsx - medium - a live order reference could not break inside a link and made a phone page too wide → it may break anywhere
src/client/components/DeliveryDetailsCard.tsx - low - the fields could be changed while they were being saved → blocked, as in Account settings
src/shared/lib/keepCodes.tsx - low - a browser's translation could change order references and SKUs → translate="no"
src/client/pages/PayPage.tsx - low - "(22 hours left)" broke in two on a narrow phone → fixed
src/client/pages/OrdersPage.tsx - low - a status sentence left one word on its last line → fixed
src/shared/components/Journey.tsx - low - on a phone the Now line is seen before the steps and read out after them → kept: both orders make sense
src/client/components/DeliveryDetailsCard.tsx - low - "Cancel" and Escape drop what was typed → kept: as in every window of the system
src/client/components/CheckoutBox.tsx - low - the minutes that are left are not read out each time → kept: "until 09:44" is, and a speaking clock disturbs
all pages - low - headings in sentence case, the fixed date and money formats, examples without an ellipsis → kept: MASTER 13.1, 13.5 and 12.5
```
