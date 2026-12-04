// A picking change whose answer did not arrive (MASTER 19.3, "Answer not known"). The page keeps it with its
// request ID until a retry gets the saved answer. The live build keeps it across reloads in this browser tab.

import { useCallback, useRef, useState } from "react";
import { db } from "../../sample/store";
import { WAREHOUSE_LIVE } from "../../shared/liveMode";
import { readLiveSession } from "../../shared/liveSession";
import type { ActionResult } from "../../shared/lib/result";
import type { WarehouseResourceId } from "../api/types";

export type PendingChange =
  | { kind: "scan"; body: { scannedIdentifier: string; requestId: string } }
  | { kind: "reverse"; orderItemID: WarehouseResourceId; sku?: string; body: { pickedQuantity: number; reason: string; requestId: string } }
  | { kind: "pack"; body: null };

const store = new Map<string, PendingChange>();

export const RETRY_WORDS: Record<PendingChange["kind"], string> = {
  scan: "Retry the same scan",
  reverse: "Retry the reversal",
  pack: "Retry packing",
};

/** True while it is not known whether the server recorded the change. */
export function awaitsRetry(result: ActionResult<unknown>): boolean {
  if (result.ok) return false;
  if (!WAREHOUSE_LIVE) return result.status === 0;
  const status = result.status ?? 0;
  return status < 400 || status >= 500 || status === 401 || status === 403 || result.code === "SHARED_SECURITY_TOKEN_INVALID";
}

function storedChange(key: string): PendingChange | null {
  try {
    const saved = window.sessionStorage.getItem(key);
    const change = saved ? (JSON.parse(saved) as PendingChange | null) : null;
    if (!change) return null;
    if (change.kind === "pack") return change.body === null ? change : null;
    if (!change.body || typeof change.body.requestId !== "string" ||
        !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(change.body.requestId)) return null;

    if (change.kind === "scan") {
      const code = change.body.scannedIdentifier;
      return typeof code === "string" && code.trim() && code.length <= 160 ? change : null;
    }
    if (change.kind === "reverse") {
      const id = change.orderItemID;
      const { pickedQuantity, reason } = change.body;
      const validId = typeof id === "string" ? /^[1-9][0-9]*$/.test(id) : Number.isSafeInteger(id) && id > 0;
      if (validId && Number.isInteger(pickedQuantity) && pickedQuantity >= 0 && typeof reason === "string" && reason.trim()) {
        return { ...change, sku: typeof change.sku === "string" ? change.sku : undefined };
      }
    }
  } catch {
    // The tab can still retry from memory when browser storage is unavailable.
  }
  return null;
}

export function usePendingChange(reference: string) {
  const username = WAREHOUSE_LIVE ? readLiveSession()?.username : db.session?.username;
  const key = username ? `lms-warehouse-pending:${JSON.stringify([username, reference])}` : null;
  const [pending, setState] = useState<PendingChange | null>(() => key ? store.get(key) ?? (WAREHOUSE_LIVE ? storedChange(key) : null) : null);
  const pendingRef = useRef(pending);
  const savePending = useCallback((change: PendingChange | null) => {
    pendingRef.current = change;
    if (key) {
      if (change) store.set(key, change);
      else store.delete(key);

      if (WAREHOUSE_LIVE) {
        try {
          if (change) window.sessionStorage.setItem(key, JSON.stringify(change));
          else window.sessionStorage.removeItem(key);
        } catch {
          // This visit still has the pending change in memory.
        }
      }
    }
    setState(change);
  }, [key]);

  return { pending, pendingRef, savePending };
}
