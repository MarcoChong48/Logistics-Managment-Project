# WholeSystemUI: brief for the Client, Warehouse and Delivery redesign chats

Written 2026-11-23 by the controlling chat. Every redesign chat reads this file first, after its own prompt.
These decisions are fixed; a redesign chat makes every other decision itself and records it.

## 1. What this folder is

`GrandProject/WholeSystemUI/` is one React app that holds the redesigned pages of the three LMS systems that
are not Admin: **Client**, **Warehouse Worker** and **Delivery Worker**. The Admin pages are already
redesigned in `GrandProject/AdminWebApp/` and are not touched here.

The design system of every system is the master copy
`GrandProject/AdminWebApp/design-system/lms-admin/MASTER.md` (version 2.0). Start with its Section 0. The new
pages must look, read and behave like the Admin pages (MASTER Section 18.2).

## 2. Order of work

| Order | System | Chat | Starts when |
|---|---|---|---|
| 1 | Client (and the shared pages inside this app) | Client redesign chat | Now |
| 2 | Warehouse Worker | Warehouse redesign chat | The Client chat has finished and its result is checked |
| 3 | Delivery Worker | Delivery redesign chat | The Warehouse chat has finished and its result is checked |

One chat per system, one at a time. A chat builds only its own system and never rewrites another system's
pages; it may extend the shared parts (Section 3.2) when its system needs it, keeping every earlier page
working and its checks passing.

## 3. Fixed decisions

### 3.1 One app

- One Vite app in this folder: React 19, TypeScript, Tailwind CSS 4, `react-router` with a `HashRouter`, the
  stack of MASTER Section 17.1. The Client chat creates it.
- Dev server on **127.0.0.1:5174** (`strictPort`), so the Admin app on 5173 can run beside it for the
  unification check. `npm run preview` on 4174.
- Routes per role: `#/client/...`, `#/warehouse/...`, `#/delivery/...`. Shared pages: `#/login`,
  `#/welcome`, `#/change-password`. Every page loads on demand (`React.lazy`), so a role never loads another
  role's pages.
- Each role has its own frame (MASTER Section 10) with its wordmark: "LMS Client", "LMS Warehouse",
  "LMS Delivery". The log in page sends each account to its own role's start page.

### 3.2 Layout of the code

```
src/
  shared/      parts, base styles, lib, session, the shared pages (copied from AdminWebApp, MASTER 17.2)
  client/      pages/, api/ (stand-in API of the Client), components/ (Client-only parts, if any)
  warehouse/   the same for the Warehouse Worker
  delivery/    the same for the Delivery Worker
  sample/      the one sample world shared by all three roles
tests/         flows_<role>.py, screenshots.py, states.py, a11y_scan.py (page lists per role)
design/        DESIGN_PLAN_<ROLE>.md, WEB_GUIDELINES_REVIEW_<ROLE>.md, critique notes per role
migration/     <ROLE>_MIGRATION_FOR_CODEX.md, one per system (Section 5)
```

Parts used by more than one role live in `src/shared/`. A part that the Admin build does not have is built
from the tokens only (MASTER Section 2.2) and written into MASTER Section 19.

### 3.3 Shared pages (log in, welcome, change password)

The Admin migration already moved the shared pages to the new design. In this app they are copies of the
AdminWebApp pages (same look and words), changed only so that they serve the three roles of this app: the log
in page lists the sample accounts of all three roles in test mode, the welcome page links each role to its
own pages, the change-password page works for every role. The Client chat owns them; additions go into
MASTER Section 19.5.

### 3.4 One sample world

- One seeded world in `src/sample/`, shared by the three roles, so that the same order has the same
  reference, items, amounts and states on every role's pages (an order a client paid is the one the
  Warehouse picks and the Delivery Worker brings).
- Start it from the AdminWebApp seed (`src/api/seed.ts`): the same products, SKUs, prices, usernames
  (`client_0451`, `wh_picker_02`, `dl_driver_01`) and the same sample clock (2026-11-12 09:14, moving on in
  real time), so the three systems agree with the Admin pages. MASTER Section 17.4 applies.
- The Client chat builds the world with the parts every role needs (accounts, products, stock, orders of every
  status with their payments, refunds and notices); the Warehouse and Delivery chats extend it (picking tasks,
  scans, pickup lists, deliveries, attempts, proofs, returns) without changing what earlier pages show.
- Reloading the browser brings back the original sample world, as in the Admin build.

### 3.5 Sources of each system

| System | Current pages (keep every function, test tools included) | Backend these pages use |
|---|---|---|
| Client | `GrandProject/Integration/backend/src/main/resources/static/client/` | `GrandProject/Integration/CLIENT_README.md`; Java in `.../java/com/lms/backend/client/` |
| Warehouse Worker | `.../static/warehouse/` | `.../java/com/lms/backend/warehouse/` (WarehouseController, WarehousePickupListController) |
| Delivery Worker | `.../static/delivery/` | `GrandProject/Integration/docs/DELIVERY_INTEGRATION_ZH_HK.md`, `docs/roles/DELIVERY_TEAM_HANDOFF_ZH_HK.md`; Java in `.../java/com/lms/backend/delivery/` |
| Shared pages | `.../static/shared/` | `.../java/com/lms/backend/shared/login/`; `GrandProject/AdminMigrationPreview/ADMIN_UI_PREVIEW.md` |
| Every system | | `GrandProject/PROJECT_DETAILS.md` (business rules, Sections 3 to 12); `GrandProject/Integration/docs/integration/README.md`; `GrandProject/Integration/TEAM_GUIDE.md` |

`GrandProject/Integration/` is a copy of the integration branch `integration/lms-20261122` (Admin Stage 9,
Client M10, Delivery v4 and the Warehouse handoff combined). Read it; never change it. A redesign chat
changes files only in `GrandProject/WholeSystemUI/` and in Section 19 (and the "not built yet" markers of
Sections 12.14 to 12.18) of the master copy of MASTER.md.

### 3.6 Words without places

Labels, help lines, sample data and records name no city, region or time zone: write "Full delivery
address", not a place name; show times in the browser's own time, as the Admin pages do; invented sample
addresses use made-up building and street names only. Existing location text in files you only read stays as
it is.

### 3.7 MASTER.md

- Never change a token value or an existing rule for one system (MASTER Section 0.3). A part marked "not
  built yet" (Sections 12.14 to 12.18) that you build gets its marker replaced with the file it lives in.
- Every new part, status word, flag, glossary word or rule goes into your system's entry in Section 19 in its
  format, with the date and the reason.
- If you find that an existing rule cannot work for your system, do not change it: write the problem and your
  proposal into your Section 19 entry under "Proposed change", and keep to the rule.

## 4. Design process and records (per chat)

The five steps of the prompt, in their order, each with its record:

| Step | Skill | Record |
|---|---|---|
| A | `ui-ux-pro-max` (only for what MASTER does not cover yet) | MASTER Section 19 entry of the system |
| B | `frontend-design` (design plan for every page, checked against the brief, then built) | `design/DESIGN_PLAN_<ROLE>.md` |
| C | `/impeccable critique`, fixes, then `/impeccable polish` | `design/critique/<ROLE>/` (score, issues, what was fixed) |
| D | `web-design-guidelines` (fix every high and medium issue) | `design/WEB_GUIDELINES_REVIEW_<ROLE>.md` |
| E | `webapp-testing` (every page at 390 and 1440 px, fix, screenshot again) | `test-output/<role>/screenshots/390` and `/1440`, and the result in the README |

Copy check: the words follow MASTER Section 13, which already follows the copy rules of the taste skill;
its `copy-lint` may be run as part of Step D.

## 5. The Codex migration file

Each chat writes `migration/<ROLE>_MIGRATION_FOR_CODEX.md` (`CLIENT_`, `WAREHOUSE_`, `DELIVERY_`). Codex
(ChatGPT) will use it to replace the current Spring-served pages of that system with the new pages, as it did
for Admin (`GrandProject/AdminMigrationPreview/`, branch `admin-react-preview`: `docs/previews/ADMIN_UI_PREVIEW.md`,
`frontend/scripts/stage-spring-preview.mjs`, `deploy/compose/compose.preview.yaml`, `frontend/src/api/http.ts` and the
`live*.ts` adapters, `docs/testing/testcase.md`). The file contains, in this order:

1. **The prompt for Codex**, ready to paste. It says what to migrate (this system's pages in
   `GrandProject/WholeSystemUI/` to the live backend), which sources to read first, and that the first reply
   reviews read-only and asks at most three focused questions about what this file leaves open, then waits.
2. **Decisions already made**, the same as for Admin: connect the React app to the real Spring Boot APIs and
   let Spring serve it on the same origin (Spring keeps sessions, CSRF, password changes and role checks); the
   shared pages already use the new design from the Admin migration, so only their routing to this system's
   new entry changes; review on a side-by-side preview on its own local port and database
   (Client 18093, Warehouse 18094, Delivery 18095, Compose project `lms-<role>-redesign-preview`) before the
   current entry point is switched, and cutover only after sign-off.
3. **Page map:** every new page, the current page file(s) it replaces, and its address before and after.
4. **Function map:** every function of `src/<role>/api/` with the real endpoint it becomes (method, path,
   request fields, response fields used), from reading the controllers and the current page scripts. Mark
   every gap: a function the new pages show that has no endpoint yet, and an endpoint feature that the new
   pages do not show.
5. **Rules the live backend enforces** that the adapters must keep (CSRF header, `Idempotency-Key` where the
   current pages send it, the session timer and its reset, role checks, error shapes and the `field` of a
   refusal, upload formats, QR and scanning input).
6. **Test tools:** each test tool of the new pages and what it calls on the live backend, or that it stays
   stand-in only.
7. **Review and cutover:** the preview start and stop commands, a list of manual test cases in the format of
   `AdminMigrationPreview/testcase.md`, the scripts of `tests/` to run against the preview, and what must be
   signed off before the switch. A later system's migration builds on the earlier accepted one.

Codex is told nothing in the file that only this chat knows without its source: every endpoint comes with the
file it was read from.

## 6. Definition of done for a chat

- MASTER Section 17.6: every function of the current pages works on the new pages, test tools included;
  every page passes Section 18 at 390, 768, 1024 and 1440 px; the flows, screenshots, states and
  accessibility scripts pass; `npm run build` passes; every addition is in Section 19.
- The Steps A to E records of Section 4 exist.
- `README.md` of this folder has the system's section: how to run, the sample accounts, its pages, the
  checks and their last results.
- `migration/<ROLE>_MIGRATION_FOR_CODEX.md` exists with the seven parts of Section 5.
- The last message of the chat is a hand-over report: pages built, functions kept (with any that could not be
  kept and why), additions to MASTER Section 19, check results with counts, and anything left open.
- A hand-over note for the next chats is in `handover/<ROLE>_CHAT_HANDOVER.md` (what exists, how to extend
  the app and the sample world, the checks), as `handover/CLIENT_CHAT_HANDOVER.md` is.

## 7. Status

| System | Status |
|---|---|
| Client | Finished and checked 2026-11-23 by the controlling chat: build passes; `tests/flows_client.py` 68 of 68 at 1440 and 390 px |
| Warehouse Worker | Finished and checked 2026-11-23 by the controlling chat: build passes; `tests/flows_warehouse.py` 113 of 113 at 1440 and 111 of 111 at 390 px; `tests/flows_client.py` still 68 of 68 at both widths |
| Delivery Worker | Finished and checked 2026-12-01 by the controlling chat: build passes; `tests/flows_delivery.py` 97 of 97 at 1440 and 98 of 98 at 390 px; Warehouse 113 of 113 and 111 of 111, Client 68 of 68 at both widths still pass |

Client, Delivery, and Warehouse have all been migrated to the live Spring backend in that order. The Warehouse
preview at `c627034` includes the Admin and shared pages and both earlier migrations. The four workspaces run
together on port 18096 in the [combined preview](../docs/previews/COMBINED_UI_PREVIEW.md). Team sign-off is pending before
cutover.

## 8. Decisions taken after the chats

| Date | Point raised by a chat | Decision and reason |
|---|---|---|
| 2026-12-01 | Delivery: the live backend lets only the assigned worker claim a pickup list (U-10 Plan B), while PROJECT_DETAILS 9.1 says the first worker to claim it collects it | The pages follow the live backend, as built and recorded in `DELIVERY_MIGRATION_FOR_CODEX.md` Part 4.6. Which claim rule applies is a backend decision for the Delivery owner, not a design decision; the page only needs its refusal message changed if the rule changes |
| 2026-12-01 | Delivery: the Outcome bar's bottom safe-area inset needs `viewport-fit=cover` in `index.html` | Left unchanged: turning it on would let every other page run under a phone's notch without matching insets. Without it the bar simply sits at the bottom edge |
| 2026-12-01 | Delivery: a `whole-system-ui` entry (port 5174) was added to `SoftwareEngineering/.claude/launch.json`, outside this folder | Kept: it only lets the preview tool start this app's dev server |
| 2026-12-01 | Codex (Client review): which backend the 18093 preview uses | The Integration backend and schema (`integration/lms-20261122`) with the Admin and shared React build of `admin-react-preview` cherry-picked on top, in a new clone `GrandProject/ClientMigrationPreview/`, branch `client-react-preview`. `admin-react-preview` has no Client backend. `CLIENT_MIGRATION_FOR_CODEX.md` Part 8.1 |
| 2026-12-01 | Codex (Client review): a signed-out old bookmark | Sign-in lands on the Overview; the old address forwards when opened again. The backend turns off the saved-request cache on purpose, and every role behaves the same. Part 8.2 |
| 2026-12-01 | Codex (Client review): coming back from the hosted payment page while Stripe is off in the preview | Built now: an absolute return address without `#` (`/client/redesign/payment-return.html`), a pending order reference kept in the tab, and the Pay page checks the order every 3 s for 2 minutes. Tested by hand-written entries (TC-C09); a real Stripe Sandbox run is left for the team. Part 8.3 |
| 2026-12-01 | Codex (Delivery review): where the 18095 preview starts, with the Warehouse migration not started and the Client sign-off open | Branch `delivery-react-preview` from `client-react-preview` at `56c5fdb`, in a local clone `GrandProject/DeliveryMigrationPreview/`. The migration order is now Client, Delivery, Warehouse; the Warehouse migration later starts from `delivery-react-preview`. `DELIVERY_MIGRATION_FOR_CODEX.md` Part 8.1 |
| 2026-12-01 | Codex (Delivery review): lists with two and three packages for TC-D03 and TC-D04, and who gets the replacement list | Seeded in the preview database only: packages reach "ready" through the real pages, and the script writes only the list rows `createList` writes; the backend assigns them. The replacement list follows the workload rule and can go back to the closing worker, so TC-D03 is corrected. Whether to leave that worker out is the Delivery owner's call. Part 8.2 |
| 2026-12-02 | Codex (Warehouse review): on a live task with a shortage, show a blocked "Resolve after restock" button or not | Not shown: the generic notice, Confirm packing blocked and "Report shortage" blocked. The task answer has only `hasOpenShortage`, so the page cannot tell which case waits for restock. `WAREHOUSE_MIGRATION_FOR_CODEX.md` Part 8.1 |
| 2026-12-02 | Codex (Warehouse review): ten corrections (preview flag and routing, server values on the picking task, saved retries, Scan log masking, conflict codes, account names without hyphens, TC-W03, TC-W05, live visual scripts, Part 3 numbers) | All accepted; the file is corrected to match. The preview flag follows the Client and Delivery ones and is off by default. Work in a local clone `GrandProject/WarehouseMigrationPreview/` from `delivery-react-preview` at `4388eae`. Part 8.2 |
| 2026-12-03 | Codex (combined review): run all four redesigned workspaces together | `combined-react-preview` starts from Warehouse `c627034` and uses a separate combined Compose project with one Spring origin and PostgreSQL database. See the [combined runbook](../docs/previews/COMBINED_UI_PREVIEW.md). |
