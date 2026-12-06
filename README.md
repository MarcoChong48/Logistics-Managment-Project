# Logistics Management System

A local coursework application for tracking an order from checkout to proof of delivery. Client, Warehouse Worker, Delivery Worker and Admin accounts use the same Spring Boot API and PostgreSQL database. For a demonstration of all four roles, start **Changes Preview**. Running the base `compose.yaml` alone does not start the same interface.

## Install and run

Use Docker Desktop with Linux containers (or Docker Engine with a recent Compose v2 plugin supporting `!override` and `--wait`), Node.js 24 with npm, and PowerShell. Java 21 and PostgreSQL 17 run in containers; you do not need to install them separately. Run the commands from the **project root**, the folder containing this README and `compose.yaml`.

1. Start Docker. Check that `docker compose version`, `docker info`, `node --version` and `npm --version` work in your terminal.
2. On the first run only, copy the settings template:

   ```powershell
   Copy-Item .env.example .env
   ```

   Open `.env` in a text editor. Keep the default username `admin_local` and set `LMS_BOOTSTRAP_ADMIN_TEMPORARY_PASSWORD` to a new local password. Use at least 8 characters, including uppercase and lowercase English letters and a digit, and at most 72 UTF-8 bytes. Do not commit this file.

3. Build and start the demo:

   ```powershell
   ./scripts/Start-ChangesPreview.ps1
   ```

   The script installs dependencies from both npm lockfiles, builds the four workspaces, and starts the database, migration service and backend. The first run needs internet access to download packages and container images. On macOS or Linux, start PowerShell with `pwsh` before following these commands.

4. Open [the local sign-in page](http://127.0.0.1:18097/). Sign in as `admin_local` with the temporary password, choose a new password when prompted, then sign in again. If you reuse an existing database, use your current password instead.

## Walk through one order

| Role | What to do in the demo |
| --- | --- |
| Admin | In **Users**, create Client, Warehouse Worker and Delivery Worker accounts. Prepare a stocked product or use **Test tools** for sample data. |
| Client | Place an order for that product and pay using the test checkout. Note the order reference. No real payment is taken. |
| Warehouse Worker | Open the picking work for the order, record the picked items, then pack it. Note the package ID for collection. |
| Delivery Worker | Collect the assigned package using its ID or QR label and record delivery with proof. |
| Client or Admin | Reopen the same order and check its final status and history. |

Use separate browser profiles if you want to keep different roles signed in at the same time. The preview uses local test data and a simulated payment provider; it is not a production deployment.

## Check and stop the demo

In PowerShell, use the same three Compose files as the launcher. Keep the root `compose.yaml` first so relative build and mount paths resolve correctly.

```powershell
$stack = @('compose', '-f', 'compose.yaml', '-f', 'deploy/compose/compose.delivery-integration.yaml', '-f', 'deploy/compose/compose.changes-preview.yaml')
docker @stack ps -a
docker @stack logs --tail 80 backend delivery-migrate
```

Check the [health endpoint](http://127.0.0.1:18097/api/shared/health) if the sign-in page does not load. The migration service is a one-off job: exit code 0 is normal. If port 18097 is in use, set `LMS_CHANGES_PREVIEW_PORT` to an available port in `.env`, rerun the launcher and open the address it prints.

```powershell
docker @stack stop
```

This keeps the database and delivery proofs. Run the launcher again to resume. Do not use `down -v` unless you intend to delete the demo data.

## Where to find things

| Path | Contents |
| --- | --- |
| [backend/](backend/) | Java 21 / Spring Boot application, role APIs, shared login, Maven wrapper and backend tests |
| [frontend/](frontend/) | Admin and shared sign-in UI (React and TypeScript) |
| [WholeSystemUI/src/](WholeSystemUI/src/) | [Client](WholeSystemUI/src/client/), [Warehouse](WholeSystemUI/src/warehouse/) and [Delivery](WholeSystemUI/src/delivery/) React workspaces |
| [database/](database/) | Schema, ordered SQL changes and sample data |
| [preview-fixtures/](preview-fixtures/) | Additional delivery package fixture for preview checks |
| [scripts/](scripts/) · [deploy/compose/](deploy/compose/) | PowerShell launchers and Compose overrides; the base file stays at the root |
| [docs/previews/](docs/previews/) · [docs/roles/](docs/roles/) | Preview guides and role-specific setup. Use the [Changes Preview guide](docs/previews/CHANGES_PREVIEW.md) for this demo; the other guides cover earlier or role-specific configurations. |
| [Team guide](docs/team/TEAM_GUIDE.md) · [integration handoff](docs/integration/README.md) | Development conventions, integration notes and handover |
| [Manual Admin cases](docs/testing/testcase.md) · [third-party notices](docs/notices/) | Earlier role-specific checks and dependency notices |

## Optional: run a cross-role acceptance check

Use a **disposable Changes Preview database**: the tests create real records in the local demo. Complete the first Admin password change, then add `LMS_CHANGES_PREVIEW_ADMIN_PASSWORD` with the current demo Admin password to your local `.env`. Leave `LMS_BOOTSTRAP_ADMIN_USERNAME` set to the matching username. For non-default ports, also set the shell variable `$env:LMS_PREVIEW_URL` to the preview's base URL.

```powershell
python -m pip install playwright
python -m playwright install chromium
python WholeSystemUI/tests/flows_combined_live.py 1
```

Path 1 checks payment, picking, packing, collection and signed delivery. Omit `1` to run all seven paths. Read the resulting `WholeSystemUI/test-output/changes-live/acceptance-report.json` for the outcome of your run; the results in the preview guide are historical.
