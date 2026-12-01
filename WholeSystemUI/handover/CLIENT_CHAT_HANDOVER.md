# Client redesign chat: hand-over for the check and for the Warehouse and Delivery chats (2026-11-23)

Status: Client finished, waiting for check (`GrandProject/WholeSystemUI/REDESIGN_BRIEF.md` Section 7).

## What exists in GrandProject/WholeSystemUI

- One Vite app (React 19, TS, Tailwind 4, HashRouter), dev server 127.0.0.1:5174, preview 4174.
- Shared pages: `src/shared/pages/` (Login lists sample accounts of the three roles in test mode; Welcome links
  each role to its start page or says its pages are not built here).
- `src/shared/roles.ts`: `ROLE_HOME` — set `start` for WAREHOUSE_WORKER / DELIVERY_WORKER when your pages exist.
- `src/App.tsx`: `/warehouse/*` and `/delivery/*` route to `NotBuiltYet` — replace with your role's frame and
  lazy pages, as `/client` does (`RequireRole`, `React.lazy`).
- Frame for every role: `src/shared/components/Frame.tsx` (`RoleFrame`: wordmark, navLabel, groups with
  counters, optional `foot` for the Today block). See `src/client/ClientFrame.tsx` for use.
- Shared parts added: `QuantityField`, `Summary`, `NoticeList`, `ProblemList`, `ResultCard`, `Journey`,
  `BackLink` (in ui.tsx); `DataTable` has `cardColumns={2}` for narrow columns.
- Data hook: `src/shared/lib/useLoad.ts` (redirects on 401 / password change / access denied; `{ live: false }`
  for lists loaded once).
- Shared auth: `src/shared/auth.ts` (login, logout, extendSession, changePassword, `request()` helper).

## Sample world (`src/sample/`)

- `seed.ts` is the AdminWebApp seed, rows unchanged (same 265 orders and references). `clientWorld.ts` adds
  delivery details, saved details, notifications, checkout windows with its own RNG. Extend in a new file
  (e.g. `warehouseWorld.ts`) called from `store.ts` after `extendForClient`, without changing what Client pages show.
- Event texts used by the Client tracking (keep them when your pages change orders):
  "Package event: Picked up.", "Package event: Return received.", "Picking started.", "Packing confirmed.",
  attempts in `db.attempts` (outcome null while on the way), package `returnedTime`, `addNotice()` in
  `src/client/api/client.ts` for SHIPPED / DELIVERY_FAILED / DELIVERED notices.
- Client test tools (`src/client/api/testTools.ts`) already move orders through picking, pickup, delivery,
  failure and return with picker `wh_picker_02` and driver `dl_driver_01`.
- Payment deadlines follow the 24-hour rule (the Admin seed used 60 minutes) — a recorded, deliberate difference.

## Checks

`tests/roles.py` (add your role's pages and accounts), `tests/screenshots.py <role> ...`, `tests/states.py <role> ...`
(add a `<role>_states` function), `tests/a11y_scan.py <role> ...`, `tests/flows_client.py` (write `flows_<role>.py`).
Last results: flows 68/68 at 1440, 1024, 768, 390; screenshots 21 pages x 4 widths clean; a11y clean; build passes.

## Records

MASTER.md Section 19.2 (Client) and 19.5 (Shared pages) are written; 12.16–12.18 markers replaced.
Design records in `WholeSystemUI/design/`; migration file `WholeSystemUI/migration/CLIENT_MIGRATION_FOR_CODEX.md`.
