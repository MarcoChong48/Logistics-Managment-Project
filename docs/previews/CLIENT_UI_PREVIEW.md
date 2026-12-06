# LMS Client React preview

The `client-react-preview` branch combines Integration at `896a42a` with the Admin and shared React preview from `6083187`, cherry-picked as `8dab11a`. The Client React app uses the Integration Spring APIs on the same origin. The preview runs at [127.0.0.1:18093](http://127.0.0.1:18093/) with its own session cookie and PostgreSQL volume.

## Start the preview

Use Docker Desktop in Linux containers mode and run these commands from the branch root. For a fresh clone, copy `.env.example` to `.env` and set `LMS_BOOTSTRAP_ADMIN_TEMPORARY_PASSWORD` to a strong local password. Log in as `admin_local` and complete its first-use password change.

~~~powershell
npm ci --prefix WholeSystemUI
npm run build:preview:client --prefix WholeSystemUI
npm ci --prefix frontend
npm run build:preview --prefix frontend
docker compose -p lms-client-redesign-preview -f compose.yaml -f deploy/compose/compose.client-preview.yaml up -d --build backend
~~~

The first start applies the schema and migrations from files 01–08 in the preview database `lms_m10e_acceptance`. It loads Client fixtures before the optional sample data and before Spring creates the Admin account. Fixture Client usernames are `m10e-fixture-a` and `m10e-fixture-b`. The local synthetic password is `Linen7Route`. To override fixture credentials for a new volume, set the `LMS_M10E_TEST_<A|B|ROLE|FORCED>_{USERNAME,PASSWORD}` values before starting it. The review run updates its fixtures, including cancellation and read status. Initial fixture states are available in a freshly initialized preview volume.

Client sign-in lands on Overview. A legacy Client bookmark leads there when it first requires sign-in. Opening the bookmark again while signed in forwards to the matching Client route. The Client redirects and start page are enabled through the preview configuration.

Use the same host for login and any future Stripe Sandbox return. This preview has Stripe disabled. Its absolute return address is `http://127.0.0.1:18093/client/redesign/payment-return.html`. The return page uses the tab's pending order reference and the current Client account. The Pay page checks the order API every three seconds for up to two minutes and then offers **Check again**. Payment is confirmed by the order API.

To stop the preview and retain its data, run:

~~~powershell
docker compose -p lms-client-redesign-preview -f compose.yaml -f deploy/compose/compose.client-preview.yaml stop
~~~

## Verification on 1 December 2026

### Client acceptance

| Case | Result |
| --- | --- |
| TC-C01 · Client sign-in | Signed-out legacy bookmark reached shared login and then Overview. Opening the bookmark while signed in reached My orders. All five legacy forwards worked, including valid and invalid order references. The menu counts matched the API. |
| TC-C02 · Place order and replay | Created `ORD-bb38b172-ecd7-4742-91af-d93fc2610e44` with Preview Mug and verified the 24-hour deadline. For `ORD-b0c201de-d5a1-45a4-aa1a-b1eaaf41f4d8`, Playwright dropped the HTTP 201 response after Spring committed the order. The leave dialog appeared. Retrying sent the same body and key, preserved product ID `9007199254740993`, and returned the same order. My orders and PostgreSQL each showed one order, with one replay record. |
| TC-C03 · Stock change | Admin set `CPREVIEW-MUG` to zero stock while the Client form was open. The Client showed the stock-change refusal and required a refresh. The refreshed row showed no available stock. Stock was restored after the test. |
| TC-C04 · Checkout with Stripe disabled | `ORD-bb38b172-ecd7-4742-91af-d93fc2610e44` displayed the payment availability message and hold timer. PostgreSQL recorded `AWAITING_PAYMENT`, `PENDING` and `HELD`. |
| TC-C05 · Cancel unpaid and paid orders | The cancellation dialogs showed the payment and refund facts and a **Close** button. The unpaid order from TC-C04 became `CANCELLED` and its reservation became `RELEASED`. Paid fixture `ORD-M10E-PAID` became `CANCELLED` with a `REQUESTED` HKD 40.00 refund. |
| TC-C06 · Notifications | The 23 linked notices retained their order across two pages and after both read actions. The API and menu counts agreed at 23, 22 and 0. A notice opened `ORD-M10E-FAILED`. |
| TC-C07 · Delivery defaults | The five-digit phone was refused at its field. A valid phone saved and the cleared recipient stayed blank after reloading. The new order form used the saved values. `ORD-M10E-FAILED` retained its versioned details. Fixture defaults were restored. |
| TC-C08 · Failed delivery | At 390 × 844, `ORD-M10E-FAILED` showed the failed step, approved reason and blocked requests with their explanation. The tracking response and screen excluded the worker note. The page fit the viewport. |
| TC-C09 · Payment return | `ORD-CPREVIEW-AWAITING` showed the checking message, made real order API requests and remained unpaid through the two-minute cutoff. **Check again** made a fresh request. `ORD-CPREVIEW-PAID` showed the confirmed payment and cleared the tab entry. An empty entry opened My orders with the payment hint. The test used Playwright's browser clock for the cutoff. |

The preview's role and session checks also passed for wrong-role access, forced password change, cross-tab sign-out, pagehide and page restore, switching accounts, session extension, and keeping an unsaved draft concealed while a same-account session is rechecked.

### Admin and shared pages

Admin sign-in and sign-out passed on port 18093, including wrong-password refusal and the first-use password change. The Admin test tools exercised stock updates, the sample order set (`TEST-0001`–`TEST-0010`), picking order (`TEST-0011`), failed delivery (`TEST-0012`), and refund cases (`TEST-0013`, `TEST-0014`). The simulated provider reply for refund 3 appeared as **Refunded** after **Check provider status**. These checks recorded zero browser JavaScript errors.

### Builds, accessibility and layout

- The Client stand-in build, Client live preview build, and Admin preview build passed.
- The existing Maven checks for the shared start page and login rules passed 12/12.
- The original stand-in passed 68/68 checks at 390 × 844 and 1440 × 900. The final stand-in passed 76/76 at both sizes, including eight payment-return checks.
- At both sizes, the live accessibility scan and the screenshot layout check each passed all 16 pages with no findings. The screenshot runs also recorded zero browser console errors.
- The order details and Pay pages also passed the 390 × 844 layout check for the backend-generated reference from TC-C02. The Pay back link wraps the full reference on narrow screens.

Run the live scans from `WholeSystemUI` with Python Playwright and Chromium installed:

~~~powershell
$env:LMS_UI_BASE = "http://127.0.0.1:18093/client/redesign/index.html"
python tests/a11y_scan.py client-live 390 844
python tests/a11y_scan.py client-live 1440 900
python tests/screenshots.py client-live 390 844 test-output/client-live/390
python tests/screenshots.py client-live 1440 900 test-output/client-live/1440
~~~

## Cutover

Team sign-off is pending. The live order list can derive the **Pay** action from status and deadline. The order details page shows payment, refund and tracking facts. Requests after a failed delivery remain blocked while the Client endpoints are pending. The team needs to agree on these two gaps and schedule a separate Stripe Sandbox return check with file 05, Sandbox credentials and the Stripe CLI listener. See the [migration handoff](../../WholeSystemUI/migration/CLIENT_MIGRATION_FOR_CODEX.md#75-sign-off-before-the-switch).
