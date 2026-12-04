# LMS changes preview

The four workspaces share the `lms_changes_preview` database, the private delivery proof volume, and the `LMS_CHANGES_PREVIEW_SESSION` cookie. The preview runs in the `lms-changes-preview` Compose project at [http://127.0.0.1:18097/](http://127.0.0.1:18097/). Test payments are enabled and Stripe is disabled.

## Start and stop

Use Docker Desktop in Linux container mode, PowerShell, and Node.js with npm. On a fresh checkout, copy `.env.example` to `.env` and set a strong `LMS_BOOTSTRAP_ADMIN_TEMPORARY_PASSWORD`. Sign in as `admin_local` and complete the first-login password change. Use the current Admin password if you retain the database.

```powershell
.\Start-ChangesPreview.ps1
```

The script builds both React bundles, applies the database migrations, and waits for Spring and PostgreSQL. Use the merged role adapters for browser acceptance. The pages in the backend checkout still call the old pickup-list and approval routes.

Stop the preview while retaining its database and proofs.

```powershell
docker compose -f compose.yaml -f compose.delivery-integration.yaml -f compose.changes-preview.yaml stop
```

## Backend changes

- Warehouse stock counts, restock, broken-item records, packing history, picking cancellation, and return checks.
- Package assignment at packing and redelivery, with collection by package ID or QR text.
- Admin order-status changes and package visibility, a test checkout provider, and delivery-detail updates before redelivery.

## Verification

- Migration 09 passed twice on a fresh PostgreSQL 17.12 database. The standard schema had 35 tables, and the Stripe test schema had 37.
- Migration 09 passed twice on a populated PostgreSQL 17.12 database. The check covered a reported return, a delivered package, a cancelled packed order, legacy ready-time backfills, and preservation of pickup-list history. The second run left the package records unchanged.
- The base, combined, and changes Compose configurations resolved, and the PowerShell start script parsed.
- Two Admin fixture tests passed on PostgreSQL 17 without and with the optional Stripe tables. The SQL model checked the thirteen sample orders and all four failed-delivery fixture stages. The tests also checked the waiting and held packages and retention of the signed-in Admin during test-data cleanup.
- An isolated backend preview on port 18098 started with a healthy 35-table database. The migration service finished successfully. The preview project and volumes were removed after the check.
- The ordered Docker suite passed 168 rule checks and 176 HTTP flow checks. Six checks retain their existing manual verification skips. The final Admin Delivery HTTP rerun passed all five checks, including the stock movement links and stage timestamps.
- The PostgreSQL 17.12 non-flow suite passed 401 tests, including the rule checks and the payment-provider configuration tests.
- The Admin status-change API passed all 156 status pairs against the SQL model. The tests also verified preview rollback, multiple accepted payments, and Admin inbox ownership.
- Both full fulfillment HTTP checks passed with simulated Stripe provider evidence. They covered delivery with proof, reopening and delivering the same package again, and the race between cancellation and the first scan.
