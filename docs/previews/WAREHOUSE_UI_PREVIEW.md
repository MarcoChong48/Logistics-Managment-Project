# LMS Warehouse React preview

The `warehouse-react-preview` branch starts from Delivery preview commit `4388eae`. Spring serves the Warehouse React routes and APIs on the same origin at [127.0.0.1:18094](http://127.0.0.1:18094/). The stack uses the `lms_warehouse_preview` PostgreSQL database, separate Compose volumes and the `LMS_WAREHOUSE_PREVIEW_SESSION` cookie. Stripe is disabled. The inherited Client, Delivery, Admin and shared pages are available on this stack.

## Start or stop

Use Docker Desktop in Linux container mode. On a fresh checkout, copy `.env.example` to `.env` and set a local `LMS_BOOTSTRAP_ADMIN_TEMPORARY_PASSWORD`. The default bootstrap username is `admin_local`. Complete the first-login password change, or use the current password when reusing the preview database.

```powershell
npm ci --prefix WholeSystemUI
npm ci --prefix frontend
npm run build:preview:client --prefix WholeSystemUI
npm run build:preview:delivery --prefix WholeSystemUI
npm run build:preview:warehouse --prefix WholeSystemUI
npm run build:preview --prefix frontend
$stack = @('compose','-p','lms-warehouse-redesign-preview','-f','compose.yaml','-f','deploy/compose/compose.delivery-integration.yaml','-f','deploy/compose/compose.warehouse-preview.yaml')
docker @stack up -d --build backend
Invoke-RestMethod http://127.0.0.1:18094/api/shared/health
```

A fresh database applies migration 08 at initialization. The Delivery migration service applies migration 07 before Spring starts. `docker @stack stop` stops the preview and retains the database and proof volumes.

Warehouse sign-in and the shared Welcome link point to the React Overview with `LMS_WAREHOUSE_PREVIEW_ENABLED=true`. A signed-out legacy bookmark goes through shared sign-in to Overview. Reopen the bookmark while signed in to reach its Warehouse page. The staging script supplies the six forwarding pages for the preview.

## Fixtures and repeatable checks

The live flow runner in this branch targets [Changes Preview](CHANGES_PREVIEW.md) on port 18097. It uses `LMS_BOOTSTRAP_ADMIN_USERNAME` and `LMS_CHANGES_PREVIEW_ADMIN_PASSWORD` in the checkout's ignored `.env` to create test orders, and provisions disposable `demo_picker`, `demo_driver`, and `demo_driver_2` accounts. It saves their generated passwords in ignored local output. On a reused database, the assigned driver can be a generated fixture from a previous run. The runner verifies that fixture account and uses the Admin temporary-password flow for it.

Run with Python Playwright and its Chromium browser installed. The flow runner changes test orders on Changes Preview. The following visual commands belong to the historical Warehouse preview on port 18094 and require its own fixtures.

```powershell
Set-Location WholeSystemUI
python tests/flows_warehouse_live.py
```

For the historical preview, use the fixture references and credentials saved from its own run.

```powershell
$out = 'test-output/warehouse-live'
$cases = Get-Content "$out/references.json" -Raw | ConvertFrom-Json
$credentials = Get-Content "$out/.fixture-passwords.json" -Raw | ConvertFrom-Json
$env:LMS_WAREHOUSE_PREVIEW_PICKER_PASSWORD = $credentials.demo_picker
$env:LMS_WAREHOUSE_PREVIEW_TASK_ORDER = $cases.task
$env:LMS_WAREHOUSE_PREVIEW_SHORTAGE_ORDER = $cases.shortage
$env:LMS_WAREHOUSE_PREVIEW_AVAILABLE_ORDER = $cases.availableVisual
$env:LMS_WAREHOUSE_PREVIEW_PACKED_ORDER = $cases.packed
$env:LMS_WAREHOUSE_PREVIEW_REFUSED_ORDER = $cases.refused
python tests/a11y_scan.py warehouse-live 390 844
python tests/a11y_scan.py warehouse-live 1440 900
python tests/screenshots.py warehouse-live 390 844 "$out/screenshots/390"
python tests/screenshots.py warehouse-live 1440 900 "$out/screenshots/1440"
```

From the clone root, run `node --test backend/src/test/js/warehouse-ui.test.mjs backend/src/test/js/warehouse-redesign.test.mjs` after staging to run both Warehouse browser fixture suites.

## Verification on 3 December 2026

| Case | Preview result |
| --- | --- |
| TC-W01 | Shared sign-in landed on Warehouse Overview. The menu and Today counts matched Spring. All six legacy addresses forwarded when reopened after sign-in. |
| TC-W02 | On `TEST-0068`, unknown text and a foreign SKU were refused. The first accepted scan claimed the order. The private text stayed out of the scan feedback and log. |
| TC-W03 | Spring committed the next scan on `TEST-0068`. The browser dropped the reply, reloaded, and replayed the original payload and UUID. The database recorded one new accepted scan and one saved command. |
| TC-W04 | A three-character reason blocked reversal. A valid reason reduced the picked quantity and the reversal row linked to the original scan. |
| TC-W05 | Packing on `TEST-0068` required confirmation after the last scan. Spring returned `TEST-0068-PACKAGE`. The task showed the package QR and pickup-list QR. `test_delivery_19`, the assigned fixture driver, claimed list 40 in Delivery on the same database. An earlier run also verified claim as `demo_driver`. |
| TC-W06 | `TEST-0079` was refused as another worker’s task. On `TEST-0078`, the generic shortage notice appeared, Report shortage and Confirm packing were blocked, and Resolve after restock was absent. |
| TC-W07 | Admin reassigned `TEST-0080` and `TEST-0083`. The new assignment notices could be read individually and together. The history filter, order journey, items, activity and order QR were verified with `TEST-0068`. |
| TC-W08 | Keyboard input queued behind a pending scan and retained focus at 1024 × 768 (`TEST-0084`), 768 × 1024 (`TEST-0085`), and 390 × 844 (`TEST-0086`). Progress updated without horizontal page overflow. |

All 20 live pages and states passed the accessibility and layout checks at 390 × 844 and 1440 × 900. The live reports, screenshots and order references are in the ignored `WholeSystemUI/test-output/warehouse-live/` directory. Scanner checks used browser keyboard input.

| Stand-in regression | 390 × 844 | 1440 × 900 |
| --- | ---: | ---: |
| Warehouse | 111/111 | 113/113 |
| Client | 76/76 | 76/76 |
| Delivery | 98/98 | 97/97 |

The standard and role preview builds passed. The Warehouse browser fixtures passed 14/14 and the shared routing tests passed 6/6. The browser fixtures also verified that a pending scan saved by the legacy page keeps its original text and request ID.

## Sign-off

The standard Spring build keeps its legacy Warehouse entry and the Warehouse preview flag defaults to false. Team sign-off and agreement on the Warehouse API gaps are still required for cutover. [Migration handoff](../../WholeSystemUI/migration/WAREHOUSE_MIGRATION_FOR_CODEX.md#75-sign-off-before-the-switch)
