# LMS combined React preview

Admin, Client, Warehouse and Delivery run at [127.0.0.1:18096](http://127.0.0.1:18096/) with the redesigned shared sign-in. Spring serves both React bundles and the existing APIs. All four roles use one PostgreSQL database and see the same orders. The `lms-combined-redesign-preview` Compose project has its own `lms_combined_preview` database, `LMS_COMBINED_PREVIEW_SESSION` cookie and private delivery proof volume.

## Start and stop

Use Docker Desktop in Linux container mode, PowerShell, and Node.js with npm. On a fresh checkout, copy `.env.example` to `.env` and set a strong local value for `LMS_BOOTSTRAP_ADMIN_TEMPORARY_PASSWORD`. The default Admin username is `admin_local`. Complete the password change during first sign-in. Use the current Admin password when reusing the database.

Run from the checkout root:

```powershell
.\scripts\Start-CombinedPreview.ps1
```

The script installs the locked frontend dependencies, builds and stages the four workspaces, and waits for Spring and PostgreSQL. To stop the preview and retain its database and proofs, run:

```powershell
docker compose -f compose.yaml -f deploy/compose/compose.delivery-integration.yaml -f deploy/compose/compose.combined-preview.yaml stop
```

## Role entry points

Shared sign-in sends each account to its own workspace. Create local accounts from **Admin → Users**. Use separate browser profiles to work in multiple roles at the same time.

| Role | Start page |
| --- | --- |
| Admin | [Dashboard](http://127.0.0.1:18096/admin/redesign/index.html#/admin/dashboard) |
| Client | [Overview](http://127.0.0.1:18096/client/redesign/index.html#/client/overview) |
| Warehouse Worker | [Overview](http://127.0.0.1:18096/warehouse/redesign/index.html#/warehouse/overview) |
| Delivery Worker | [Overview](http://127.0.0.1:18096/delivery/redesign/index.html#/delivery/overview) |

## Migration record

The `combined-react-preview` branch starts at the cumulative Warehouse migration `c627034`. It already includes Delivery `4388eae`, Client `56c5fdb`, and Admin/shared `8dab11a` (the cherry-pick of `6083187`) over integration `896a42a`. This preview activates all workspaces together. The shared and Admin HTML entry points resolve their favicon from the same staged asset directory.

## Verification on 3 December 2026

- The startup script built all four workspaces and the backend from the clean checkout. Spring reported a healthy database with 33 tables.
- All four role landing pages and one legacy bookmark per role passed at 390 × 844 and 1440 × 900. The checks covered the staged favicons, browser exceptions, and horizontal overflow. Anonymous requests for each workspace redirected to shared sign-in. Delivery was denied access to Admin.
- Client placed `ORD-304e4d81-5712-4973-848b-5c94b4e2a8bf`. Admin found it awaiting payment. After synthetic settlement, Warehouse picked and packed it into pickup list 2. Delivery collected the package and confirmed delivery with proof. Client and Admin both showed the same reference as **Delivered**. The browser reported no exceptions.
- The existing Client and Warehouse browser fixture suites passed 78 checks with four optional live cases skipped. The combined browser run exercised the live Spring endpoints for the cross-role fulfillment path.

To repeat the combined browser run, install Python Playwright and its Chromium browser, then run from the checkout root:

```powershell
python WholeSystemUI/tests/flows_combined_live.py
```

The runner uses `admin_local` and provisions `combined_client`, `combined_picker`, and `combined_driver` on the combined preview. Each run creates a stocked product and a synthetic order. The local acceptance report and test account passwords are in the ignored `WholeSystemUI/test-output/combined-live/` directory. For a manual demo, Admin Test tools can also create paid fixtures.

The verification above used synthetic settlement. The combined Compose configuration now enables the backend test payment provider with Stripe disabled. Use the changes preview with the updated role adapters to verify the new checkout and fulfillment flow. Production cutover is pending team sign-off and the open items in the role previews. [Changes preview](CHANGES_PREVIEW.md) · [Client](CLIENT_UI_PREVIEW.md#cutover) · [Warehouse](WAREHOUSE_UI_PREVIEW.md#sign-off) · [Delivery](DELIVERY_UI_PREVIEW.md#cutover) · [Admin](ADMIN_UI_PREVIEW.md#review)
