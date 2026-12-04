// An Admin changed an order while the worker had its page open, so the last action was refused (MASTER 19.3, "Changed by an Admin").
// A detail page also gets the way to where the work is now. On a list and on the Overview the new state stands right below.

import { ChangedByAdmin } from "../../shared/components/ChangedByAdmin";
import type { Workspace } from "../api/types";
import { onTheWayBack } from "../lib/words";

export interface Over {
  reference: string;
  message: string;
}

export function OrderChanged({ over, workspace, link = false }: { over: Over; workspace: Workspace; link?: boolean }) {
  const has = (rows: Array<{ orderReference: string }>) => rows.some((r) => r.orderReference === over.reference);
  const place = has(onTheWayBack(workspace)) ? { to: "/delivery/returns", label: "Open returns" } : has(workspace.toCollect) ? { to: "/delivery/collect", label: "Open collect" } : { to: "/delivery/deliveries", label: "Open my deliveries" };
  return <ChangedByAdmin message={over.message} {...(link ? place : {})} />;
}
