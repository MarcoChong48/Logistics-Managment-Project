// A Delivery change whose answer did not arrive (MASTER 19.3 "Answer not known", reused in 19.4). Every change
// carries a request ID; when the answer is lost the page keeps the change with its ID until a retry gets the saved
// answer, so a scan, a proof or an outcome is never recorded twice. It lives in memory for the whole visit (the
// current pages keep the key in memory too, workspace.js requestKeys), and every part that shows the same thing
// (a window and the page behind it) sees the same pending change.

import { useCallback, useSyncExternalStore } from "react";
import { db } from "../../sample/store";
import type { ActionResult } from "../../shared/lib/result";
import { ANSWER_LOST } from "../api/delivery";

export interface PendingChange {
  /** What may have been recorded, for the message: "package PKG-10247", "the outcome of order ORD-10247". */
  what: string;
  /** The words of the retry button: "Retry the same scan". */
  retryLabel: string;
  requestId: string;
  send: (requestId: string) => Promise<ActionResult<unknown>>;
  after: (result: ActionResult<unknown>) => void;
}

const store = new Map<string, PendingChange>();
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((listener) => listener());
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const newRequestId = () => crypto.randomUUID();

export const isLost = (result: ActionResult<unknown>) => result.code === ANSWER_LOST || result.status === 0;

/** Any change of the logged-in worker that waits for a retry (other changes stay blocked until it is retried). */
export function anyPending(): boolean {
  const prefix = `${db.session?.username ?? ""}:`;
  return [...store.keys()].some((key) => key.startsWith(prefix));
}

/** The pending change of one thing (a list, a package), and run/retry that keep its request ID. */
export function usePendingChange(scope: string) {
  const key = `${db.session?.username ?? ""}:${scope}`;
  const pending = useSyncExternalStore(subscribe, () => store.get(key) ?? null, () => null);

  const remember = useCallback(
    (change: PendingChange | null) => {
      if (change) store.set(key, change);
      else store.delete(key);
      tell();
    },
    [key],
  );

  /** Sends a change with a new request ID (or the pending one again); a lost answer keeps it for "Retry". */
  const run = useCallback(
    async <T,>(change: { what: string; retryLabel: string; send: (requestId: string) => Promise<ActionResult<T>>; after: (result: ActionResult<T>) => void }) => {
      const kept = store.get(key);
      const requestId = kept?.requestId ?? newRequestId();
      const result = await change.send(requestId);
      if (isLost(result)) {
        remember({ ...(change as unknown as PendingChange), requestId });
      } else {
        if (kept) remember(null);
        change.after(result);
      }
      return result;
    },
    [key, remember],
  );

  /** Sends the pending change again with the same request ID. */
  const retry = useCallback(async () => {
    const change = store.get(key);
    if (!change) return null;
    const result = await change.send(change.requestId);
    if (!isLost(result)) {
      remember(null);
      change.after(result);
    }
    return result;
  }, [key, remember]);

  return { pending, run, retry };
}

/** The message of a lost answer (MASTER 19.3). */
export const lostWords = (what: string) => `The answer did not arrive, so it is not known whether ${what} was recorded. Retry it: the same change is never recorded twice.`;
