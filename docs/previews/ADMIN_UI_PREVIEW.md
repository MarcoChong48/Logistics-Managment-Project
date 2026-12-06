# LMS Admin React preview

The preview integrates the AdminWebApp redesign with the accepted Spring Boot backend at `0cc608d` on `feature/admin-system`. It includes the Admin workspace and the shared sign-in, change-password and welcome pages. Spring serves the interface and API on the same origin and continues to enforce sessions, security tokens, password changes and roles.

## Review

Start the preview using the instructions below, then open [the React preview](http://127.0.0.1:18092/) and sign in with your local preview Admin account. On a fresh checkout, use the bootstrap account you configured in `.env`. If you also have the accepted Stage 9 stack running, open [the Stage 9 site](http://127.0.0.1:8081/) for comparison. The preview has its own database volume and session cookie. Test mode is enabled for creating synthetic cases.

- Use the dashboard links and menu counts to check the open Warehouse, Delivery and Refund queues. Decide a case and confirm the dashboard reflects the saved state.
- Check filters, pagination and CSV downloads on Users, Products, Orders and Logs. Open an order from a queue and use the existing bookmarks if you have them.
- Try the shared password page and sign-out. Use a synthetic non-Admin account from Test tools to try the welcome page and verify role restrictions.
- Review the workspace on desktop and at a narrow viewport using the menu drawer and row cards.

Use the [seven manual test cases](../testing/testcase.md) to record review results. The `admin-react-preview` branch is available for team review. Cutover requires sign-off on the preview.

## Changes of December 2026

The Admin pages in `frontend/` now need the backend of the change round (`docs/previews/CHANGES_PREVIEW.md`): thirteen order statuses, package assignment and free status changes. Run them
with `scripts/Start-ChangesPreview.ps1` at [http://127.0.0.1:18097/](http://127.0.0.1:18097/). The preview on port 18092 below still serves the earlier backend, and these pages do not fit it.

- **Order page:** Change status to any status, with the worker, what it changes and the reason; Refund and cancel or Pick again for a failed picking, Refund and cancel for a damaged return; the package ID and who collects or has the package, with Change Delivery Worker.
- **Dashboard, Warehouse cases, Delivery cases:** the new counters, failed pickings, failed deliveries by stage, and packages without a Delivery Worker. The client-request actions are gone.
- **Notifications:** a new page with its counter in the menu. **Orders, Users, Logs, Test tools** follow the new rules.

Check them with the preview running. The scripts sign in with the ignored `.env` file and make their data with the test tools.

```powershell
python frontend/tests/flows_live.py 1440 900
python frontend/tests/flows_live.py 390 844
python frontend/tests/live_visual.py 390 844
```

Run `flows_live.py` against an isolated preview if anyone else is testing. The script uses the user-status tool to disable the active Delivery Workers briefly and restores their accounts after the check. Set `LMS_PREVIEW_URL` to point the script to that instance.

On 5 December 2026 the live Chromium flows passed 75 of 75 checks at 1440 px and 77 of 77 at 390 px. They covered the failed-picking notice, its read state, and the sample order's picking cancellation timeline. The phone run also checked that a 40-character order reference fits the order page and status dialog at 320, 375 and 390 px, with “Log out” on one line. The sample-order tool showed all thirteen statuses on a 390 px screen, including “Awaiting Warehouse”.

The earlier screenshots, layout check and accessibility scan of 31 pages and windows were clean at 390, 768, 1024 and 1440 px. [Design plan](../../frontend/design-system/lms-admin/DESIGN_PLAN_CHANGES.md) · [Critique](../../frontend/design-system/lms-admin/CRITIQUE_2026-12-05.md)

## Verification on 23 November 2026

- The preview builds against the accepted `0cc608d` Java and database sources. Both local instances reported a healthy database with 27 tables. The preview artifacts matched the production build, which used the live API adapters.
- Chrome loaded all nine Admin pages at 1440 and 390 px without JavaScript errors or horizontal page overflow. The 390 px drawer opened an actionable Warehouse queue card.
- Live browser checks covered first sign-in and forced password change for all four roles, non-Admin welcome and access denial, the Admin password screen, session extension and logout.
- Live checks covered Warehouse restock and Delivery redelivery decisions with counter changes, refund refusal and retry, order details and time-filtered legacy links, user creation and lifecycle changes, product creation and CSV import, QR image rendering, filtered CSV exports and the privacy check with zero findings.
- The preview uses the 23 November LMS design system v2.0 and carries forward the reference app’s touch-target and form accessibility fixes. [Design system](../../frontend/design-system/lms-admin/MASTER.md) · [Reference accessibility review](../../frontend/design-system/lms-admin/WEB_GUIDELINES_REVIEW.md)

The prototype's **Held by** filter needs an API that filters held packages by holder. The preview uses the accepted paginated held-packages list. The native QR print dialog is a manual review item.

## Start or restart the preview

From the branch root, start Docker Desktop in Linux containers mode. On a fresh checkout, copy `.env.example` to `.env` and set `LMS_BOOTSTRAP_ADMIN_TEMPORARY_PASSWORD` using the [Admin password requirements](../roles/ADMIN_README.md). The default username is `admin_local`. On first sign-in, choose a new password when prompted. For an existing preview database, sign in with its current Admin password.

```powershell
npm ci --prefix frontend
npm run build:preview --prefix frontend
docker compose -p lms-admin-redesign-preview -f compose.yaml -f deploy/compose/compose.preview.yaml up -d --build backend
```

The build stages the React HTML and assets into `frontend/.spring-preview/`. Spring reads that folder first and falls back to the packaged resources. This keeps the accepted backend, its API contracts and its default Compose setup intact. The separate override also selects port `18092` and the preview session cookie.

Stop the preview while retaining its data with:

```powershell
docker compose -p lms-admin-redesign-preview -f compose.yaml -f deploy/compose/compose.preview.yaml stop
```
