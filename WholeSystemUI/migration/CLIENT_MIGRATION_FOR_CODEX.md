# Client migration for Codex: the new Client pages on the live backend

Written 2026-11-23 by the Client redesign chat. Part 8 (answers to Codex's first review) and the lines it
corrects were added 2026-12-01. It follows the pattern of the Admin migration
(`GrandProject/AdminMigrationPreview/`, branch `admin-react-preview`: `docs/previews/ADMIN_UI_PREVIEW.md`,
`frontend/scripts/stage-spring-preview.mjs`, `deploy/compose/compose.preview.yaml`, `frontend/src/api/http.ts`, the `live*.ts`
adapters, `docs/testing/testcase.md`). Every endpoint below names the file it was read from. Paths starting with
`Integration/` are inside `GrandProject/Integration/` (a copy of `integration/lms-20261122`);
`.../client/` means `Integration/backend/src/main/java/com/lms/backend/client/`.

---

## 1. Prompt for Codex (paste as it is)

> You are migrating the **Client** pages of the LMS (Logistics Management System) to the live Spring Boot
> backend, the way the Admin pages were migrated on branch `admin-react-preview`
> (`GrandProject/AdminMigrationPreview/`).
>
> The new Client pages are the `#/client/...` routes of the React app in `GrandProject/WholeSystemUI/`
> (React 19, TypeScript, Tailwind 4, Vite, `HashRouter`). They run today on a stand-in API with a sample world:
> every page reads and acts only through `src/client/api/client.ts` (and the shared `src/shared/auth.ts`), and
> each function there is named after the endpoint it stands for, with the same request and answer fields.
> Your job: add live adapters so these functions call the real endpoints, stage the built app for Spring to serve
> on the same origin, and set up a side-by-side preview on its own port and database. Do not redesign pages and do
> not change the backend's rules.
>
> Read first, in this order: `GrandProject/WholeSystemUI/migration/CLIENT_MIGRATION_FOR_CODEX.md` (this file),
> `GrandProject/WholeSystemUI/README.md` (Client section), `GrandProject/WholeSystemUI/REDESIGN_BRIEF.md`,
> `GrandProject/AdminMigrationPreview/ADMIN_UI_PREVIEW.md` and its `frontend/src/api/http.ts`,
> `GrandProject/Integration/CLIENT_README.md`, the Client controllers in
> `GrandProject/Integration/backend/src/main/java/com/lms/backend/client/`, and the current pages in
> `GrandProject/Integration/backend/src/main/resources/static/client/` (especially `client-api.js`,
> `client-shell.js` and `create-order.js`, whose checks the adapters must keep).
>
> Your first reply is a read-only review: do not change any file yet. Confirm the page map (Part 3) and the
> function map (Part 4) against the code, list anything that does not match, and ask **at most three** focused
> questions about what this file leaves open (the gaps marked GAP in Part 4 are the likely ones). Then wait for
> the answers.

---

## 2. Decisions already made

1. **Same origin, real APIs.** The React app talks to the real Spring Boot APIs with `fetch`; Spring serves the
   built app on the same origin. Spring keeps sessions, the CSRF token, password changes, the idle timeout and
   the role checks. The pages never store a password or a token beyond what `http.ts` holds in memory.
2. **Reuse the Admin migration's HTTP layer.** Copy `AdminMigrationPreview/frontend/src/api/http.ts` (CSRF
   header from `GET /api/shared/session`, one retry on `SHARED_SECURITY_TOKEN_INVALID`, `ApiError` with
   status, code and field) into `WholeSystemUI/src/shared/api/http.ts`, and add the optional `Idempotency-Key`
   header (Part 5). Every live adapter returns the stand-in's shape: `ActionResult<T>`
   (`src/shared/lib/result.ts`) with `ok`, `message`, `data`, `code`, `status`, `field`.
3. **One switch between stand-in and live.** Add `src/client/api/live.ts` with one live function per function of
   `client.ts`, and pick the set at build time (for example `import.meta.env.VITE_LMS_LIVE === "1"`), as the Admin
   preview's production build used its `live*.ts` adapters. The stand-in stays for `npm run dev` and the checks.
4. **Shared pages.** Log in, welcome and change password already use the new design from the Admin migration
   (`/shared/shared-login.html` etc. are the React shared pages there). The Client migration does **not**
   replace them; only their routing to the Client's new entry changes: `SharedStartPageRule` sends `CLIENT` to
   the new Client start page (Part 3), and the welcome page's Client link points there.
5. **Where the Client app is served.** Build `WholeSystemUI` with `--base /client/redesign/` and stage it at
   `/client/redesign/` (entry `/client/redesign/index.html#/client/overview`). Everything under `/client/**` is
   `hasRole(CLIENT)` in `SharedSecurityConfiguration.java` (lines 72 to 73), so the static Client pages keep the
   backend's role check. The Warehouse and Delivery migrations later stage the same app under
   `/warehouse/redesign/` and `/delivery/redesign/` for the same reason.
6. **Side-by-side preview first.** Review on its own local port and database: **port 18093**, Compose project
   **`lms-client-redesign-preview`**, its own session cookie (`LMS_CLIENT_PREVIEW_SESSION`), Stripe disabled,
   test fixtures loaded. The current entry points (`/client/*.html`) are switched only after sign-off (Part 7).
   The preview runs the Integration backend and schema (branch `integration/lms-20261122`) with the Admin and
   shared React build of `admin-react-preview` added on top; Part 8.1 has the steps (`admin-react-preview`
   alone has no Client backend).
7. **Old addresses keep working.** As the Admin preview did with `legacy-admin-entry.js`, the old Client page
   files become small entry pages that forward to the new route with the same meaning (Part 3). A signed-out
   visit to an old address goes to sign-in and then to the Overview, like any sign-in; the old address
   forwards when it is opened again (Part 8.2).

---

## 3. Page map

| New page (route in WholeSystemUI) | File in `src/` | Replaces (current file in `Integration/backend/src/main/resources/static/`) | Address before | Address after |
|---|---|---|---|---|
| Overview (start page) | `client/pages/OverviewPage.tsx` | none (new; clients landed on `shared/shared-welcome.html`) | `/shared/shared-welcome.html` (Client start page today, `SharedStartPageRule.java` line 33) | `/client/redesign/index.html#/client/overview` |
| My orders | `client/pages/OrdersPage.tsx` | `client/my-orders-tracking.html` + `.js` | `/client/my-orders-tracking.html` | `#/client/orders` (`?show=needs\|progress\|delivered\|cancelled\|all&page=N`) |
| Order | `client/pages/OrderPage.tsx` (+ `components/ChoiceCard.tsx`) | `client/order-details.html` + `.js` | `/client/order-details.html?reference=ORD-...` | `#/client/orders/ORD-...` (reference URL-encoded) |
| Pay for order | `client/pages/PayPage.tsx` (+ `components/CheckoutBox.tsx`) | none (new; the current pages say "Online payment is currently unavailable") | none | `#/client/orders/ORD-.../pay` |
| Place an order | `client/pages/PlaceOrderPage.tsx` | `client/create-order.html` + `.js` | `/client/create-order.html` | `#/client/place-order` |
| Notifications | `client/pages/NotificationsPage.tsx` | `client/notifications.html` + `.js` | `/client/notifications.html` | `#/client/notifications` |
| Account settings | `client/pages/AccountPage.tsx` | `client/account-settings.html` + `.js` | `/client/account-settings.html` | `#/client/account` |
| Test tools (test mode only) | `client/pages/TestToolsPage.tsx` | none (new, stand-in only; Part 6) | none | `#/client/test-tools` |
| Page not found | `client/pages/ClientNotFoundPage.tsx` | none | none | any other `#/client/...` |
| Frame (menu, top bar, session) | `client/ClientFrame.tsx` on `shared/components/Frame.tsx` | `client/client-shell.js` | (inside every page) | (inside every page) |
| Log in, Welcome, Change password | `shared/pages/*.tsx` | already migrated by the Admin preview | `/shared/shared-*.html` | unchanged |

Old files to keep as forwarding entries (a `client-legacy-entry.js` like `legacy-admin-entry.js`):
`create-order.html` → `#/client/place-order`; `my-orders-tracking.html` → `#/client/orders`;
`order-details.html?reference=X` → `#/client/orders/X` (only when `isOrderReference(X)` of `client-api.js`
holds, else `#/client/orders`); `notifications.html` → `#/client/notifications`;
`account-settings.html` → `#/client/account`. New: `redesign/payment-return.html` → `#/client/payment-return`
(the return address of the payment page, Part 8.3). Leave `client.css`, `fonts/` and the old `.js` files in the jar
until cutover is signed off.

---

## 4. Function map

Every function of `src/client/api/client.ts` (and `src/shared/auth.ts`) with the endpoint it becomes. Times in
the answers are ISO-8601 UTC strings; the adapter turns them into numbers with `Date.parse` and refuses a value
that does not parse, as `client-api.js` does (`isTime`).

### 4.1 Account and saved delivery details

| Function | Endpoint | Request | Answer fields used | Source |
|---|---|---|---|---|
| `readClientAccount()` | `GET /api/client/account` | none | `userId` (decimal string), `username`, `createdAt`, `deliveryDefaults.{recipientName, contactPhone, deliveryAddress}` (each may be null) | `.../client/account/ClientAccountController.java`, `ClientAccountResponse.java`; `docs/roles/CLIENT_README.md` "Client account settings" |
| `saveDeliveryDefaults(input)` | `PUT /api/client/account/delivery-defaults` | JSON with all three fields; `null` clears one; omitted properties are refused | the stored three values | same controller; `ClientDeliveryDefaults.java` (rules); `static/client/account-settings.js` |

Endpoint feature not shown: `GET /api/client/account/delivery-defaults` (the page reads the same values through
`GET /api/client/account`, as `account-settings.js` and `create-order.js` do).

### 4.2 Products and Create Order

| Function | Endpoint | Request | Answer fields used | Source |
|---|---|---|---|---|
| `readClientProducts(name)` | `GET /api/client/products?name=` | `name` (may be empty) | array of `productId`, `sku`, `name`, `currentPriceHkd`, `availableStock` (listed products only) | `.../client/product/ClientProductController.java`, `ClientProductResponse.java`; `client-api.js` `readClientProducts` |
| `createClientOrder(payload, key)` | `POST /api/client/orders` with header `Idempotency-Key: key` | `{ items: [{ productId, quantity }], recipientName, contactPhone, deliveryAddress }` | 201: `orderReference`, `orderStatus` (`AWAITING_PAYMENT`), `totalAmount`, `paymentDeadline` | `.../client/order/ClientOrderController.java`, `ClientCreateOrderRequest.java`, `ClientCreateOrderResponse.java`, `ClientOrderService.java`; `create-order.js` |

`productId`: parse the products answer with the `JSON.parse` reviver of `client-api.js` (it keeps a 64-bit ID as
its source text) and send it as a JSON number (`Number(id)` while safe, `JSON.rawJSON(id)` above
`Number.MAX_SAFE_INTEGER`), as `create-order.js` `orderPayload()` does. Refusals and what the page does
(`PlaceOrderPage.tsx` `sendOrder`):

| Status, code | Page reaction |
|---|---|
| 400 `CLIENT_ORDER_INVALID`, `CLIENT_ORDER_DUPLICATE_PRODUCT`, `CLIENT_ORDER_IDEMPOTENCY_KEY_INVALID` | Shows the message; the submission is dropped (no retry). The backend gives no `field`; the page checks the same rules first (`client/api/rules.ts`), so these are rare. |
| 404 `CLIENT_ORDER_PRODUCT_NOT_FOUND`, 409 `CLIENT_ORDER_PRODUCT_INACTIVE`, 409 `CLIENT_ORDER_STOCK_UNAVAILABLE` | "What is available changed …"; the main button is blocked until "Refresh the product list". |
| 409 `CLIENT_ORDER_TOTAL_TOO_LARGE` | Shows the message; submission dropped. |
| 409 `CLIENT_ORDER_IDEMPOTENCY_KEY_CONFLICT` | Keeps the submission but blocks "Retry the same order" with its reason. |
| 403 `SHARED_SECURITY_TOKEN_INVALID` (after `http.ts`'s one retry) | Keeps the submission for a retry. |
| no answer within 30 s (adapter: `status: 0`, `code: "CLIENT_ORDER_RESPONSE_TIMEOUT"`), network error, 5xx | Keeps the submission; "Retry the same order" sends the same payload with the same key. |

### 4.3 Orders, tracking, cancellation

| Function | Endpoint | Request | Answer fields used | Source |
|---|---|---|---|---|
| `readClientOrders(cursor, limit)` | `GET /api/client/orders?limit=&cursor=` | `limit` 1 to 50, `cursor` = the previous `nextCursor`, unchanged | `orders[]` with `orderReference`, `createdAt`, `orderStatus`, `totalAmountHkd`, `paymentDeadline`, `itemSummary.{productCount,totalQuantity}`; `nextCursor` | `.../client/order/ClientOrderReadController.java`, `ClientOrderListResponse.java`, `ClientOrderReadService.java` `list`; `my-orders-tracking.js` |
| `readAllClientOrders()` | the same, `limit=50`, page after page until `nextCursor` is null | | | as above; the current page loads 20 at a time with "Load more orders" |
| `readClientOrder(ref)` | `GET /api/client/orders/{orderReference}` | reference URL-encoded (`encodeURIComponent`) | `orderReference`, `createdAt`, `orderStatus`, `paymentDeadline`, `totalAmountHkd`, `items[].{sku,name,labelSource,quantity,unitPriceHkd}`, `deliveryDetails.{version,recipientName,phone,address}` or null, `paymentAttempts[].{status,createdAt,acceptedAt,refunds[].{status,amountHkd,requestedAt,completedAt}}`, `canCancel` | `ClientOrderDetailsResponse.java`, `ClientOrderReadService.java` `details`; `order-details.js` |
| `readClientOrderTracking(ref)` | `GET /api/client/orders/{orderReference}/tracking` | | `orderStatus`, `historyComplete`, `progression[].{type,occurredAt,attemptNumber,cycleNumber}`, `deliveryAttempts[].{attemptNumber,cycleNumber,deliveryAddressVersion,startedAt,endedAt,outcome,failureReason}`, `paymentAttempts` | `ClientOrderTrackingResponse.java`, `ClientOrderReadService.java` `tracking` |
| `cancelClientOrder(ref)` | `POST /api/client/orders/{orderReference}/cancel` | none (CSRF only) | `orderReference`, `orderStatus` (`CANCELLED`); repeat on a cancelled order is 200 | `ClientOrderController.java`, `ClientOrderReleaseService.java`; `order-details.js` `submitCancellation` |

Notes for the adapters:
- `clientStep` and `stepNote` of an order row are **GAP** (the list answer has no payment, refund or request
  fields; `docs/roles/CLIENT_README.md` says a list-level badge would need a bulk summary). Live: `clientStep = "PAY"` when
  `orderStatus` is `AWAITING_PAYMENT` and `paymentDeadline` is in the future, otherwise `null`; `stepNote = null`.
  The order page shows the full payment, refund and request state.
- The cancel answer has no refund facts. The adapter builds the success message from the details read just
  before (paid: "… A full refund of HKD x is requested."; open checkout: "… If a payment still arrives, it is
  refunded in full."), as `cancelClientOrder` of the stand-in words it. 404 → "This order is unavailable.";
  409 `CLIENT_ORDER_CANCELLATION_NOT_ALLOWED` → the stand-in's message; then the page reloads the order.
- Unknown words: the backend sends `UNKNOWN` for unknown statuses and outcomes; `status.ts` shows them as a
  Closed badge with their words.
- Endpoint features not shown: `currentStatusSince` (always null, `ClientOrderReadService.java`) and
  `statusLabel` (the page uses `status.ts`); `historyComplete = false` is shown as the note "Some earlier steps
  may not be listed."

### 4.4 Checkout

| Function | Endpoint | Request | Answer fields used | Source |
|---|---|---|---|---|
| `startCheckout(ref)` | `POST /api/client/orders/{orderReference}/checkout` | none (CSRF only) | `checkoutId`, `orderReference`, `amountHkd`, `checkoutExpiresAt`, `providerCheckoutAvailable`, `checkoutUrl` (only when a Stripe session exists) | `ClientOrderController.java`, `ClientCheckoutResponse.java`, `ClientCheckoutService.java`; `docs/roles/CLIENT_README.md` "Starting checkout", "Stripe Sandbox foundation" |
| `answerTestPayment(id, outcome)` | **stand-in only**: the stand-in's provider page. Live: the provider's hosted page (`checkoutUrl`); acceptance only through the verified webhook `POST /api/webhooks/stripe` | | | `.../client/stripe/StripeSandboxWebhookController.java` |

Live behaviour of `CheckoutBox.tsx`: with `checkoutUrl`, "Open the payment page" is a link to it (the box
already does this for a URL that does not start with `stand-in:`); without it, the box shows "Online payment is
not switched on yet." with the hold timer (`providerCheckoutAvailable: false`, Stripe disabled by default).
409 answers: `CLIENT_ORDER_STOCK_UNAVAILABLE` (the box offers "Open the order to cancel it"),
`CLIENT_ORDER_CHECKOUT_NOT_AVAILABLE`, `CLIENT_STRIPE_AMOUNT_UNSUPPORTED` (show the message). Coming back from the
provider confirms nothing (`docs/roles/CLIENT_README.md`). The return address (absolute, without `#`), the pending order
reference kept in the tab and the Pay page's poll of `GET /api/client/orders/{ref}` are set out in Part 8.3
(the stand-in confirms in 1.2 s; the live Pay page needs the poll).

### 4.5 Notifications

| Function | Endpoint | Request | Answer fields used | Source |
|---|---|---|---|---|
| `readClientNotifications(cursor)` | `GET /api/client/notifications?limit=20&cursor=` | `cursor` = previous `nextCursor` (decimal string) | `notifications[].{notificationId,type,message,orderReference,createdAt,isRead}`, `nextCursor` | `.../client/notification/ClientNotificationController.java`, `ClientNotificationResponse.java`; `notifications.js` |
| `readClientUnreadCount()` | `GET /api/client/notifications/unread-count` | | `unreadCount` | same |
| `markClientNotificationRead(id)` | `POST /api/client/notifications/{notificationId}/read` | | `notificationId`, `isRead: true` (also when already read) | same |
| `markAllClientNotificationsRead()` | `POST /api/client/notifications/read-all` | | `markedRead` | same |

Keep the current page's rules (`notifications.js`): after a change, read the same number of pages again with the
server's new cursors; a repeated `nextCursor` or a page that adds nothing is "This page is unavailable. Refresh
the inbox." Messages come from the backend's approved templates (`ClientNotificationType.java`); the page shows
them as they come.

### 4.6 After a failed delivery (GAP: no Client endpoint yet)

| Function | Live today | Proposed endpoint (for the team, not for this migration) | Source |
|---|---|---|---|
| `readAfterFailure(ref)` | Build it from the tracking answer: `failedAt` and `failureReason` from the last `DELIVERY_FAILED` attempt, `attemptCount` from `deliveryAttempts`, `packageBack` when a `PACKAGE_RETURNED_TO_WAREHOUSE` event follows it; `request: null`, `canChangeDetails: false`, `canRequest: false`, `blockedReason: "Requests after a failed delivery are not switched on yet. Call the shop to record your choice."` | `GET /api/client/orders/{ref}/after-failure` with the latest client instruction (`ClientInstruction.java`) | `order-details.html` (disabled "Request redelivery" / "Request cancellation" with "Requests are currently unavailable. They require confirmed Warehouse receipt and Admin approval."); `docs/roles/CLIENT_README.md` "Verification and deployment limits" |
| `changeOrderDeliveryDetails(ref, fields)` | not available (the card hides the button when `canChangeDetails` is false) | `POST /api/client/orders/{ref}/delivery-details` → a new `OrderDeliveryDetail` version (`docs/roles/CLIENT_README.md` "Proposal for complete order history": proposed vs effective version) | `PROJECT_DETAILS.md` 4.5 |
| `requestRedelivery(ref)`, `requestCancellation(ref)` | not available (blocked buttons with the reason above) | `POST /api/client/orders/{ref}/client-instruction` `{ type: "REDELIVER" \| "CANCEL" }`, source `TRACKING_PAGE` (`SharedInstructionSource.java`); the Admin decides with the existing `/api/admin/client-instructions/{id}/approve-redelivery`, `/approve-cancellation`, `/reject` (`admin/delivery/AdminDeliveryCaseController.java`) | `PROJECT_DETAILS.md` 4.5, 10.1 |

### 4.7 Shared session (already live through the Admin preview's shared pages)

| Function (`src/shared/auth.ts`) | Endpoint | Source |
|---|---|---|
| session check (frame, `useLoad` redirects) | `GET /api/shared/session` (`sharedViewSessionIsLoggedIn`, `userID`, `username`, `role`, `mustChangePassword`, CSRF token and header name, `sharedViewSessionIdleTimeoutSeconds`, `sharedViewSessionTestModeIsEnabled`) | `shared/login/SharedLoginController.java`, `docs/roles/CLIENT_README.md` "Shared sign-in and password change" |
| `login` | `POST /api/shared/login` (`sharedLoginUserUsername`, `sharedLoginUserPassword`) → `sharedLoginUserNextPageWebAddress` | same |
| `logout` | `POST /api/shared/logout` | same |
| `extendSession` ("Stay logged in") | `POST /api/shared/session/extend` | same, line 74 |
| `changePassword` | `POST /api/shared/change-password` (`sharedChangePasswordCurrentPassword`, `…NewPassword`, `…ConfirmPassword`) | same |

`db.testModeIsEnabled` (the "Test mode" flag and the Test tools entry) becomes `sharedViewSessionTestModeIsEnabled`.

---

## 5. Rules the live backend enforces that the adapters must keep

- **CSRF.** Every POST and PUT sends the header named by `sharedViewSessionSecurityTokenHeaderName` with
  `sharedViewSessionSecurityToken` from `GET /api/shared/session`; read a fresh token after login, logout and a
  password change (`http.ts` does this). On `403 SHARED_SECURITY_TOKEN_INVALID` retry once with a new token.
- **Idempotency-Key** on `POST /api/client/orders` only: one key per intended order, the whole key matches
  `[A-Za-z0-9._~-]{1,128}` (`client/api/rules.ts` `newIdempotencyKey` makes 32 hex characters); keep the key
  and the exact payload in the page until the order is confirmed, reuse both on "Retry the same order", make a
  new key for a new order (`docs/roles/CLIENT_README.md` "Create Order retry protection"). The page already does this;
  the adapter only passes the header.
- **Timeouts.** The current pages stop waiting after 30 s for Create Order, cancellation and notification
  actions and treat the result as unknown; keep this in the adapters (`AbortController`, `status: 0`).
- **Session timer.** The idle timeout comes from `sharedViewSessionIdleTimeoutSeconds` (15 minutes today);
  every answered request restarts it (`restartSessionTimer`), "Stay logged in" calls the extend endpoint, and at
  zero the frame logs out to `/login?notice=IDLE` (on the live site `/shared/shared-login.html?sharedLoginUserNotice=IDLE`).
- **Role checks and redirects.** `/client/**` and `/api/client/**` are CLIENT only
  (`SharedSecurityConfiguration.java` 72 to 73). `useLoad` (`src/shared/lib/useLoad.ts`) and `RequireRole`
  (`src/App.tsx`) already react to `401` (log in, notice SESSION_ENDED), `SHARED_PASSWORD_CHANGE_REQUIRED`
  (change password) and `SHARED_ACCESS_DENIED` (welcome, "You are not allowed to open that page."); the live
  adapters must pass `status` and `code` through. On the live site these targets are the shared pages
  (`/shared/shared-login.html`, `/shared/shared-change-password.html`,
  `/shared/shared-welcome.html?sharedShowWelcomeNotice=ACCESS_DENIED`), as `client-shell.js` uses them.
- **Account binding.** `client-shell.js` and `create-order.js` check that `GET /api/client/account` still
  returns the signed-in username before and after a change (another tab may have switched the session cookie).
  Keep this check in the live `createClientOrder`, `cancelClientOrder` and the notification actions; on a
  mismatch answer `401 SHARED_SESSION_ENDED`.
- **Cross-tab and privacy.** Keep the current shell's behaviour: a `BroadcastChannel("lms-client-session")`
  "signed-out" message logs out the other tabs; on `visibilitychange` back to visible the session is checked
  again; on `pagehide` the private data is cleared. Private data (names, phones, addresses) never goes into the
  address, the page title or the console.
- **Error shape.** Refusals are `SharedErrorResponse { code, message }` (`shared/error/SharedErrorResponse.java`);
  there is no `field`. Client-side checks in `client/api/rules.ts` mirror `ClientDeliveryDefaults.java` and
  `ClientOrderService.java` so a refusal rarely reaches the page; when it does, the page shows its message.
- **Caching.** Client GETs answer `Cache-Control: no-store`; fetch with `cache: "no-store"`.
- **IDs and numbers.** `productId` may exceed 2^53 (keep the source text); `notificationId` and cursors are
  decimal strings; HKD amounts arrive as numbers with at most two decimals (`isHkdAmount` of `client-api.js`).
- **Uploads, QR codes and scanning:** none on the Client pages.

---

## 6. Test tools

The current Client pages have no test tools. The new Client pages add a "Test tools" page (test mode only,
`src/client/api/testTools.ts`) so every Client state can be seen without the Warehouse, Delivery and Admin
pages. None of them has a Client endpoint; on the live backend the page should be hidden (route it to Not found
when `sharedViewSessionTestModeIsEnabled` is false, as `App.tsx` does) or kept stand-in only.

| Test tool | Stand-in effect | On the live backend |
|---|---|---|
| Lose the answer of the next order | Next Create Order is saved but its answer is dropped | No endpoint. Reproduce with the browser's offline switch after pressing "Place order", then "Retry the same order" (the replay returns the same order) |
| Sell out in 15 seconds | Takes every available unit of a product | Admin test tool `POST /api/admin/temporary-test/product-stock` (`admin/temporarytest/AdminTemporaryTestToolController.java`, profile `admintest`, Admin session) |
| Let the payment deadline pass | Cancels an unpaid order as the expiry job does | No endpoint; the expiry job (`ClientOrderExpiryJob.java`) runs each minute after the 24-hour deadline. For review, set `payment_deadline` of a fixture order in the preview database |
| Test payment page (on Pay for order) | Pay with a test card / declined card | Stripe Sandbox hosted page with Stripe test cards (`docs/roles/CLIENT_README.md` "Stripe Sandbox foundation"); disabled by default |
| Move an order to its next step | Warehouse and Delivery steps | The Warehouse and Delivery pages (their migrations), or Admin test tools `sample-order-set` / `picking-order` for whole orders |
| Record a failed delivery, Bring the package back | Failed attempt, return received | Admin test tool `failed-delivery-case` (creates a new case order), later the Delivery and Warehouse pages |
| Decide my request as an Admin | Approve or reject the client's request | Admin pages (Delivery cases) once Client requests exist (GAP 4.6) |
| Confirm a refund | Provider confirms a refund | Admin test tool `provider-answer`, then Admin "Check provider status" on Refunds |

---

## 7. Review and cutover

See the [Client preview record](../../docs/previews/CLIENT_UI_PREVIEW.md) for the implemented setup and the results of TC-C01 through TC-C09.

### 7.1 Build and stage

Add to `WholeSystemUI/package.json` (keep `dev` and `build` as they are):

```json
"build:preview:client": "tsc --noEmit -p tsconfig.json && vite build --base /client/redesign/ --mode live && node scripts/stage-client-preview.mjs"
```

`scripts/stage-client-preview.mjs` (model: `AdminMigrationPreview/frontend/scripts/stage-spring-preview.mjs`)
copies `dist/` to `.spring-preview/client/redesign/`, writes the five forwarding entries of Part 3 and `payment-return.html` (Part 8.3) with
`client-legacy-entry.js`, and removes stale assets. `--mode live` sets `VITE_LMS_LIVE=1` from `.env.live`.

### 7.2 Preview start and stop

`deploy/compose/compose.client-preview.yaml` (model: `AdminMigrationPreview/compose.preview.yaml`):

```yaml
name: lms-client-redesign-preview

services:
  backend:
    ports: !override
      - "127.0.0.1:${LMS_CLIENT_PREVIEW_PORT:-18093}:8081"
    environment:
      SERVER_SERVLET_SESSION_COOKIE_NAME: LMS_CLIENT_PREVIEW_SESSION
      SPRING_WEB_RESOURCES_STATIC_LOCATIONS: file:/lms-client-preview/,file:/lms-admin-preview/,classpath:/static/
      LMS_BOOTSTRAP_ADMIN_RESET_ON_START: "false"
      LMS_CLIENT_STRIPE_ENABLED: "false"
    volumes:
      - ./WholeSystemUI/.spring-preview:/lms-client-preview:ro
      - ./frontend/.spring-preview:/lms-admin-preview:ro
```

```powershell
npm ci --prefix WholeSystemUI
npm run build:preview:client --prefix WholeSystemUI
npm run build:preview --prefix frontend
docker compose -p lms-client-redesign-preview -f compose.yaml -f deploy/compose/compose.client-preview.yaml up -d --build backend
```

Stop it (data kept):

```powershell
docker compose -p lms-client-redesign-preview -f compose.yaml -f deploy/compose/compose.client-preview.yaml stop
```

Load the Client fixtures into the preview database with `backend/src/test/js/client-portal-fixtures.sql`
(`docs/roles/CLIENT_README.md` "Client Portal verification": psql variables `fixture_a`, `fixture_b`, `fixture_role`,
`fixture_forced`, `pass_a`, `pass_b`, `pass_role`, `pass_forced`; usernames starting with `m10e-fixture-`).
They give two clients with orders, an accepted payment, failed delivery attempts and notifications.

### 7.3 Manual test cases

Run on the preview (http://127.0.0.1:18093/) with Test tools enabled for the Admin and Stripe disabled.

#### TC-C01 · Client sign-in lands on the Overview
1. In a private window open `/client/my-orders-tracking.html`. Sign in as fixture client A.
2. Check the address and the menu counters.

**Expected result.** Signing in leads to `/client/redesign/index.html#/client/overview`. Reopen the old address
while signed in to verify that it forwards to My orders. "My orders" shows how many orders need the client; "Notifications" shows
the unread count from `unread-count`.

#### TC-C02 · Place an order and survive a lost answer
1. Open Place an order. Search "mug", type a quantity, keep the filled-in delivery details, place the order.
2. Place a second order, switch the browser offline right after pressing "Place order", wait for the message,
   switch online and press "Retry the same order".

**Expected result.** The first order shows "Order ORD-… is placed" with "Pay HKD …" and a 24-hour deadline.
The retry returns the order that was saved; My orders shows it once, not twice. Leaving the page during the
retry state asks "Leave this order?".

#### TC-C03 · Stock changed while choosing
1. Open Place an order and type a quantity of a product.
2. As Admin, in another browser, use Test tools "Set product stock" to make that product unavailable.
3. Place the order.

**Expected result.** The order is refused with "What is available changed …"; "Place order" is blocked until
"Refresh the product list", after which the row shows the new stock.

#### TC-C04 · Start checkout without a payment provider
1. Open an unpaid order, choose "Pay HKD …", then "Pay HKD …" on Pay for order.

**Expected result.** The page says online payment is not switched on yet and shows "Held for you until …"; the
order stays "Awaiting payment". In the database the payment attempt is `PENDING` with `HELD` reservations.

#### TC-C05 · Cancel an unpaid and a paid order
1. Cancel the unpaid order of TC-C04 from its page. 2. Cancel a fixture order that is paid but not picked.

**Expected result.** The window lists Payment and Refund facts and its dismiss button says "Close". The unpaid
order becomes Cancelled and its held stock is released. The paid order becomes Cancelled and "Payment and
refunds" shows a refund "Requested" (never "Refunded").

#### TC-C06 · Notifications
1. Open Notifications. Mark one notice as read, then "Mark all as read". Load more if shown.

**Expected result.** The unread count and the menu counter fall to 0; each notice links to its order; the
order of notices stays newest first after every change.

#### TC-C07 · Saved delivery details
1. In Account settings, type a phone with 5 digits and save; then a valid one; then clear the recipient name
   and save; then "Reload saved details".

**Expected result.** The short phone is refused at its field; the valid save shows a toast; the empty field is
stored as cleared; a new order is filled in with the saved details while older orders keep theirs.

#### TC-C08 · Failed delivery on a phone
1. At about 390 × 844 px, open a fixture order whose delivery failed.

**Expected result.** The journey shows the failed step; "Choose what happens next" shows the standard reason
(never the Delivery Worker's note) and the blocked request buttons with "Requests after a failed delivery are not
switched on yet …" (GAP 4.6). No sideways scrolling.

#### TC-C09 · Coming back from the payment page
Stripe is off, so no payment page opens; this case writes the tab's pending entry by hand (Part 8.3).
1. Sign in as fixture client A. In the browser's developer tools run
   `sessionStorage.setItem("lms-client-pending-checkout", JSON.stringify({ orderReference: "<an order of client A awaiting payment>", username: "<client A's username>", savedAt: Date.now() }))`,
   then open `/client/redesign/payment-return.html`.
2. Do the same with the reference of a fixture order of client A that is paid.
3. Open `/client/redesign/payment-return.html` once more with no entry.

**Expected result.** Step 1 opens Pay for order of that order with "Checking your payment…"; after 2 minutes it
says the payment provider has not confirmed the payment yet and offers "Check again"; the order is still awaiting
payment. Step 2 stops checking at once, shows the order's paid state and the entry is gone. Step 3 opens My orders
with "If you paid, your order shows as paid within a few minutes." The address shows nothing but the order reference.

### 7.4 Scripts of `tests/` against the preview

- Run `python tests/a11y_scan.py client-live 1440 900` and
  `python tests/screenshots.py client-live 390 844 <folder>` with
  `LMS_UI_BASE=http://127.0.0.1:18093/client/redesign/index.html`. Run both commands at 390 and 1440 px.
  The live test role signs in through `/shared/shared-login.html` and uses the preview fixtures.
- `tests/flows_client.py` checks the stand-in end to end (it uses the stand-in's test tools); run it with
  `npm run dev` before and after the adapter work to prove the pages did not change.
- `npm run build` and `npm run build:preview:client` must pass.

### 7.5 Sign-off before the switch

1. TC-C01 to TC-C09 pass on the preview and are recorded with the order references used.
2. Every function of Part 4 works live, or shows its GAP behaviour exactly as written there.
3. The accessibility scan and the screenshot check report no problems at 390 and 1440 px on the preview.
4. The team accepts the GAP list (4.3 list sub-lines, 4.6 requests after a failed delivery) or schedules the
   endpoints, and schedules the Stripe Sandbox return check that this preview does not run (Part 8.3).
5. Then switch: `SharedStartPageRule` `CLIENT` → `/client/redesign/index.html#/client/overview`; replace the
   old Client page files with the forwarding entries; keep the old `.js` files one release for rollback.

---

## 8. Answers to Codex's first review (2026-12-01)

Codex's read-only review asked three questions. These answers are final. The lines of this file they correct
(Part 2 items 6 and 7, Part 4.4, Part 7.3 TC-C09, Part 7.5) already match them.

### 8.1 The backend and build of the 18093 preview

**Yes: the Integration backend and schema, with the Admin and shared React build from `admin-react-preview`.**
`admin-react-preview` alone cannot carry the Client: its backend (`0cc608d`) has only the `admin` and `shared`
packages and database files `01` to `03`, so none of the Part 4 endpoints exist there.

1. Make a new clone at `GrandProject/ClientMigrationPreview/` and create branch `client-react-preview` from
   `integration/lms-20261122` (`896a42a`). Leave `GrandProject/Integration/`, `GrandProject/AdminMigrationPreview/`
   and `GrandProject/WholeSystemUI/` as they are.
2. Cherry-pick `6083187` (the Admin preview commit) onto it. It changes no backend file; if `README.md`
   conflicts, keep the Integration text and add one line linking `docs/previews/ADMIN_UI_PREVIEW.md`.
3. Copy `GrandProject/WholeSystemUI/` into the branch root as `WholeSystemUI/` (without `node_modules/`,
   `dist/` and `test-output/`) so the commands of Part 7 work as written, and do the adapter work in that copy.
4. Database: the fresh volume of Compose project `lms-client-redesign-preview`, built from Integration's
   `database/01` to `08`. Never point the preview at the Admin preview's (18092) or the Integration stack's data.
5. The Admin build is served so the shared pages (log in, welcome, change password) and the Admin test tools
   of Part 6 work. On 18093, smoke-check Admin sign-in and sign-out (Admin `docs/testing/testcase.md` TC-01) and each Admin
   test tool Part 6 uses. If an Admin page breaks against the Integration Admin API, record it in the hand-over;
   do not change Admin pages in this migration.
6. Commit on the branch; push only when the owner says so.

### 8.2 A signed-out visit to an old bookmark

**Land on the Overview after sign-in; the old address forwards when it is opened again. Do not resume the
original address automatically.**

The backend made this choice: `SharedSecurityConfiguration.java` turns off the saved-request cache (line 86)
and sends a signed-out page request to `/shared/shared-login.html` with no return address, and the sign-in
answer's next page comes from `SharedStartPageRule` by role. Resuming would need a backend change or a return
address kept in the browser (with its own open-redirect check), and the Client would then behave unlike the
accepted Admin preview and the Warehouse and Delivery migrations to come. TC-C01 already expects this.
So `client-legacy-entry.js` only forwards and stores nothing for later; a signed-in visit forwards at once.

### 8.3 Coming back from the hosted payment page

**Yes: an absolute return address and a per-tab pending order reference, so the Pay page resumes checking.**

- **Return address.** The backend refuses a relative `LMS_STRIPE_RETURN_URL` (`StripeSandboxConfiguration.java`
  needs a host, and HTTPS or loopback HTTP) and sends both a finished and a cancelled payment to that one
  address (`StripeSandboxGateway.java` `setSuccessUrl(returnUrl).setCancelUrl(returnUrl)`). Use an address
  without `#`: the staging script writes one more forwarding entry, `client/redesign/payment-return.html`,
  that opens `index.html#/client/payment-return`. For a Stripe Sandbox run of this preview set
  `LMS_STRIPE_RETURN_URL=http://127.0.0.1:18093/client/redesign/payment-return.html`, with the same host the
  reviewer signs in on (`127.0.0.1`, not `localhost`), because the session cookie belongs to that host. A
  deployed site uses its own HTTPS origin with the same path.
- **Pending reference in the tab.** Just before `CheckoutBox.tsx` sends the tab to `checkoutUrl` (in the same
  tab, as it does now), save `{ orderReference, username, savedAt }` in `sessionStorage` under
  `lms-client-pending-checkout`. It holds no private details (the reference already appears in addresses). It
  counts only when the reference passes `isOrderReference`, the username matches the signed-in session, and it
  is under 35 minutes old (the 30-minute entry window plus Stripe's 31-minute session). Remove it when the order
  leaves `AWAITING_PAYMENT`, on sign-out (including the `signed-out` broadcast of Part 5) and when it is too
  old. The `pagehide` clearing of private data leaves it alone.
- **Return route.** `#/client/payment-return` reads the entry. Valid: replace the address with
  `#/client/orders/<ref>/pay` in the checking state. Missing or not valid: replace it with `#/client/orders`
  and show "If you paid, your order shows as paid within a few minutes." Never read Stripe's query parameters;
  a return proves nothing (`docs/roles/CLIENT_README.md`).
- **Checking.** The Pay page starts checking whenever a valid entry for its order exists, so a reload, or
  opening the order again after the session ended on the payment page and the client signed in again, keeps
  checking instead of offering to pay twice. It reads `GET /api/client/orders/{ref}` every 3 seconds for up to
  2 minutes with "Checking your payment… Your order moves on as soon as the payment provider confirms it."
  When the status leaves `AWAITING_PAYMENT`, stop, remove the entry and show the order's new state as the
  stand-in does. After 2 minutes, stop and show "The payment provider has not confirmed your payment yet. If you
  paid, this order moves on by itself." with "Check again" (one more 2-minute round) and the hold timer.
- **Testing with Stripe off.** Build it now. No `checkoutUrl` arrives while Stripe is off, so test the return
  path directly: in `tests/flows_client.py` on the stand-in (an order already paid, and one still awaiting
  payment) and on 18093 with TC-C09. A real Stripe Sandbox run (Stripe on, database file `05`, the Stripe CLI
  listener of `docs/roles/CLIENT_README.md`) is not part of this sign-off; list it for the team (Part 7.5 item 4).
