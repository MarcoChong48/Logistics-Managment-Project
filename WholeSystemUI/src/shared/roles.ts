// The roles of this app and the start page of each (REDESIGN_BRIEF.md Section 3.1). A role whose pages are
// not built in this app yet has no start page: its accounts land on the welcome page, as in the real
// system (SharedStartPageRule, PO-10). The Warehouse and Delivery chats set their start pages here.

import type { Role, Session } from "../sample/types";

export interface RoleHome {
  /** "LMS Client", "LMS Warehouse", "LMS Delivery". */
  wordmark: string;
  /** The first page of the role's own frame, or null while its pages are not built here. */
  start: string | null;
}

export const ROLE_HOME: Record<Role, RoleHome> = {
  CLIENT: { wordmark: "LMS Client", start: "/client/overview" },
  WAREHOUSE_WORKER: { wordmark: "LMS Warehouse", start: "/warehouse/overview" },
  DELIVERY_WORKER: { wordmark: "LMS Delivery", start: "/delivery/overview" },
  // The Admin pages live in GrandProject/AdminWebApp (and, on the live backend, under /admin/).
  ADMIN: { wordmark: "LMS Admin", start: null },
};

/** Where a person goes after log in, or when they open the app's front door. */
export function startPageOf(session: Session | null): string {
  if (!session) return "/login";
  if (session.mustChangePassword) return "/change-password";
  return ROLE_HOME[session.role].start ?? "/welcome";
}
