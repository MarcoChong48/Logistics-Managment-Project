# LMS changes preview

The four workspaces share the `lms_changes_preview` database, the private delivery proof volume, and the `LMS_CHANGES_PREVIEW_SESSION` cookie. The preview runs in the `lms-changes-preview` Compose project at [http://127.0.0.1:18097/](http://127.0.0.1:18097/). Test payments are enabled and Stripe is disabled.

## Start and stop

Use Docker Desktop in Linux container mode, PowerShell, and Node.js with npm. On a fresh checkout, copy `.env.example` to `.env` and set a strong `LMS_BOOTSTRAP_ADMIN_TEMPORARY_PASSWORD`. Sign in as `admin_local` and complete the first-login password change. Use the current Admin password if you retain the database.

```powershell
.\scripts\Start-ChangesPreview.ps1
```

The script builds the Admin and three role bundles, applies the database migrations, and waits for Spring and PostgreSQL. Sign in from the preview home to open the React workspace for the account's role.

Stop the preview while retaining its database and proofs.

```powershell
docker compose -f compose.yaml -f deploy/compose/compose.delivery-integration.yaml -f deploy/compose/compose.changes-preview.yaml stop
```

## Backend changes

- Warehouse stock counts, restock, broken-item records, packing history, picking cancellation, and return checks.
- Package assignment at packing and redelivery, with collection by package ID or QR text.
- Admin order-status changes and package visibility, a test checkout provider, and delivery-detail updates before redelivery.

## Verification

### Live browser checks

Use Python with Playwright and its Chromium browser installed. The test creates sample accounts, products, and orders in Changes Preview. It pays through the Client's test card window and follows package IDs after packing.

```powershell
python WholeSystemUI/tests/flows_combined_live.py
```

Add path numbers from 1 to 7 to rerun individual paths. The full run writes `WholeSystemUI/test-output/changes-live/acceptance-report.json`, including the result for each path and the order references used in the run.

On 5 December 2026, all seven paths passed in Chromium against the running Changes Preview backend.

| Path | Result |
| --- | --- |
| Order, test-card payment, picking, packing, collection by package ID, and delivery with signature | Passed |
| Failed delivery, hand-back, updated address, intact return, and delivery by another worker | Passed |
| Damaged return, stock history, cancellation, and provider-confirmed refund | Passed |
| Picking cancellation with damaged units during picking and after packing | Passed |
| Restock, count below reserved units, and record breakage | Passed |
| Packing history visible to another Warehouse Worker and closed in Delivered and Cancelled | Passed |
| Admin status overrides and reopenings, cancelled held-package return, and reassignment after a worker ban | Passed |

All four workspaces displayed a live 40-character order reference and a single-line Log out at 320, 360, 375 and 390 px in Chromium phone emulation. The Warehouse and Delivery live suites each passed eight cases. The Delivery run checked 13 pages at 390 and 1440 px and read two package QR labels using Chromium's simulated camera. The Warehouse browser regression tests passed 14 of 14. The package fixture query was verified against PostgreSQL with both two and three assigned packages.

The Admin test suite briefly disables Delivery Workers to verify the waiting-package behavior. Run it against a disposable Changes Preview database with `LMS_PREVIEW_URL` pointing to the test instance.

The Admin suite passed 75 of 75 checks at 1440 px and 77 of 77 at 390 px. A focused replay held the live notifications response until after the old immediate assertion had run. The corrected check waits for the unread badge and verifies that opening its order marks the notice as read.

```powershell
python frontend/tests/flows_live.py 1440 900
python frontend/tests/flows_live.py 390 844
```

The team rule changes are listed in Part 2 of `GrandProject/WholeSystemUI/changes/CHANGE_PLAN.md`. The team reference and the Admin plan are maintained separately.

### Backend checks before the browser handoff

- Migration 09 passed twice on a fresh PostgreSQL 17.12 database. The standard schema had 35 tables, and the Stripe test schema had 37.
- Migration 09 passed twice on a populated PostgreSQL 17.12 database. The check covered a reported return, a delivered package, a cancelled packed order, legacy ready-time backfills, and preservation of pickup-list history. The second run left the package records unchanged.
- The base, combined, and changes Compose configurations resolved, and the PowerShell start script parsed.
- Two Admin fixture tests passed on PostgreSQL 17 without and with the optional Stripe tables. The SQL model checked the thirteen sample orders and all four failed-delivery fixture stages. The tests also checked the waiting and held packages and retention of the signed-in Admin during test-data cleanup.
- An isolated backend preview on port 18098 started with a healthy 35-table database. The migration service finished successfully. The preview project and volumes were removed after the check.
- The ordered Docker suite passed 168 rule checks and 176 HTTP flow checks. Six checks retain their existing manual verification skips. The final Admin Delivery HTTP rerun passed all five checks, including the stock movement links and stage timestamps.
- The PostgreSQL 17.12 non-flow suite passed 401 tests, including the rule checks and the payment-provider configuration tests.
- The Admin status-change API passed all 156 status pairs against the SQL model. The tests also verified preview rollback, multiple accepted payments, and Admin inbox ownership.
- Both full fulfillment HTTP checks passed with simulated Stripe provider evidence. They covered delivery with proof, reopening and delivering the same package again, and the race between cancellation and the first scan.
