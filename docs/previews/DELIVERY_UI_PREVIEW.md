# LMS Delivery React preview

The `delivery-react-preview` branch starts from Client preview commit `56c5fdb`. Spring serves the React Delivery workspace and the existing Delivery APIs on the same origin. The preview runs at [127.0.0.1:18095](http://127.0.0.1:18095/) with its own `LMS_DELIVERY_PREVIEW_SESSION` cookie, PostgreSQL database, and private proof volume. Stripe is disabled. The Admin and shared React pages, Client preview, and current Warehouse pages are available on the same stack.

## Start or stop the preview

Use Docker Desktop in Linux container mode. In this clone, copy `.env.example` to `.env` as needed and set `LMS_BOOTSTRAP_ADMIN_TEMPORARY_PASSWORD` for the isolated stack. First sign-in requires a password change. Keep the existing local password when reusing the preview database.

```powershell
npm ci --prefix WholeSystemUI
npm ci --prefix frontend
npm run build:preview:client --prefix WholeSystemUI
npm run build:preview:delivery --prefix WholeSystemUI
npm run build:preview --prefix frontend
$stack = @('compose','-p','lms-delivery-redesign-preview','-f','compose.yaml','-f','deploy/compose/compose.delivery-integration.yaml','-f','deploy/compose/compose.delivery-preview.yaml')
docker @stack up -d --build backend
Invoke-RestMethod http://127.0.0.1:18095/api/shared/health
```

The base Compose file applies migration 08 on first database initialization. The `delivery-migrate` service applies migration 07 before Spring starts. `docker @stack stop` stops the preview and retains the database and proof volumes.

Delivery sign-in and the shared Welcome link point to `/delivery/redesign/index.html#/delivery/overview` when the preview flag is enabled. Signed-in visits to `/delivery/index.html` forward inside the preview, including the two legacy package detail links. A signed-out bookmark opens shared login and then the Overview. Reopen the bookmark once signed in to reach its original view.

## Fixtures

Use the [Changes Preview guide](CHANGES_PREVIEW.md) to start the current preview. In Admin Users, create two active Delivery Workers and a Warehouse Worker and complete their first-login password changes. In Admin Test tools, create a picking order for the Warehouse Worker. Scan the remaining units and confirm packing. Repeat for each package the test needs. The system assigns packages when they are packed.

The optional fixture query prints the package IDs, package codes, and assigned Delivery Workers for two or three packed orders in Changes Preview. Supply the order references from your run. Sign in as the assigned Delivery Worker and collect by package ID or package QR.

```powershell
$changesStack = @('compose','-f','compose.yaml','-f','deploy/compose/compose.delivery-integration.yaml','-f','deploy/compose/compose.changes-preview.yaml')
Get-Content -Raw preview-fixtures/delivery-assigned-packages.sql |
  docker @changesStack exec -T db psql -X -U lms -d lms_changes_preview `
    -v preview_project=lms-changes-preview -v order_references=TEST-0003,TEST-0004
```

## Verification on 1–2 December 2026

These results record the earlier `delivery-react-preview` branch and its pickup-list rules. Its December 1 fixture run prepared lists 3, 4 and 5. Admin Test tools prepared packages for `TEST-0001` and `TEST-0002` held by `demo_driver` for the failure and reassignment cases.

| Case | Preview result |
| --- | --- |
| TC-D01 | A signed-out legacy bookmark opened shared sign-in, then the Delivery Overview. Signed-in legacy hashes forwarded, including both item links. An Admin opening Delivery was sent to Welcome with access denied. |
| TC-D02 | List 3 belonged to `demo_driver`. An unknown code and the code for list 4 were refused. Claim and repeat-claim kept the packages ready for pickup. Camera fallback focused the typed field. A Chromium fake-video feed and the bundled QR decoder also claimed list 4. |
| TC-D03 | A foreign package was refused. The browser dropped the successful collection response for `TEST-0003`. The retry reused the same UUID and body. The database recorded one pickup, two stock movements for two order items, and one client `SHIPPED` notice. Closing list 3 released `TEST-0004` after a Vehicle full report. List 6 contains only that package. Immediately before close, `demo_driver` had 2 open lists and `demo_driver_2` had 1. After close they tied at 1, so the lower-ID `demo_driver` received list 6. |
| TC-D04 | `TEST-0003` was delivered with a saved signature and photo. Only the signature was used for the outcome. The ended proof URL was refused, personal delivery details were removed, and the client saw Delivered. For list 4, the same open camera dialog accepted all three QR codes in order. A separate committed Start replay for `TEST-0006` reused its UUID and saved one attempt. |
| TC-D05 | `TEST-0001` failed with Other and a private note. Delivery history masked the phone number. The client saw the public failure message and neither the note nor its number. Return status was `AWAITING_WAREHOUSE`. |
| TC-D06 | Admin reassigned responsibility for `TEST-0002` to `demo_driver_2`. The original worker still held the package and saw the reassignment with personal details and actions removed. Each worker received their respective notice. |
| TC-D07 | History filters, ended-proof labels, unread notices, the review queue, and all 16 decisions were verified. With 21 real failed attempts on disposable orders `TEST-0020`–`TEST-0039`, page 2 survived a reload and the repeat-failure review displayed for `TEST-0020`. |
| TC-D08 | Final screens and automated checks passed on all 14 routes and states at 390 × 844 and 1440 × 900. The phone controls passed the 44 px check. The desktop My deliveries table fit its container, with no clipped or covered Now cells. |

The final stand-in, Client preview, and Delivery preview builds passed. The authenticated browser check with capabilities turned off in its workspace response confirmed that Delivery blocked writes. A separate intercepted workspace check verified exact QR casing for a lowercase UUID order and mobile layout with the full reference. The actual preview stayed on `delivery-full` throughout these checks.

| Stand-in regression | 390 × 844 | 1440 × 900 |
| --- | ---: | ---: |
| Delivery | 98/98 | 97/97 |
| Warehouse | 111/111 | 113/113 |
| Client | 76/76 | 76/76 |

Browser reports, database evidence, and screenshots are in the local `WholeSystemUI/test-output/delivery-live/` folder. Use `final-visual-2026-12-02/` for the final screenshot and layout results. Camera tests used a synthetic video feed. A physical phone camera check remains open.

## Cutover

The Client cuts over first. Merge any later Client sign-off commits into this branch and repeat the shared sign-in and regression checks. Delivery cutover requires team sign-off on Part 7.5 of the migration brief and agreement on the open claim-policy and handoff gaps. The standard Spring build retains the existing Delivery entry and static assets. [Migration brief](../../WholeSystemUI/migration/DELIVERY_MIGRATION_FOR_CODEX.md#75-sign-off-before-the-switch)
