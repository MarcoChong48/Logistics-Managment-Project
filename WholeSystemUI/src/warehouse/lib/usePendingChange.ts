// A picking change whose answer did not arrive (MASTER 19.3, "Answer not known"). The page keeps it with its
// request ID until a retry gets the saved answer, so a scan is never counted twice. It lives in memory for the
// whole visit (the current pages keep it in sessionStorage; the live adapter does the same, migration Part 5).

import { useCallback, useState } from "react";
import { db } from "../../sample/store";

export type PendingChange =
  | { kind: "scan"; code: string; requestId: string }
  | { kind: "reverse"; orderItemID: number; sku: string; quantity: number; reason: string; requestId: string }
  | { kind: "pack"; requestId: string }
  | { kind: "list"; requestId: string };

const store = new Map<string, PendingChange>();

export const RETRY_WORDS: Record<PendingChange["kind"], string> = {
  scan: "Retry the same scan",
  reverse: "Retry the reversal",
  pack: "Retry packing",
  list: "Retry the pickup list",
};

export function usePendingChange(reference: string): [PendingChange | null, (change: PendingChange | null) => void] {
  const key = `${db.session?.username ?? ""}:${reference}`;
  const [pending, setState] = useState<PendingChange | null>(() => store.get(key) ?? null);
  const set = useCallback(
    (change: PendingChange | null) => {
      if (change) store.set(key, change);
      else store.delete(key);
      setState(change);
    },
    [key],
  );
  return [pending, set];
}
