// A Delivery change whose answer did not arrive (MASTER 19.3 "Answer not known", reused in 19.4). Every change
// carries a request ID; when the answer is lost the page keeps the change with its ID until a retry gets the saved
// answer, so a scan, a proof or an outcome is never recorded twice. It lives in memory for the whole visit (the
// current pages keep the key in memory too, workspace.js requestKeys), and every part that shows the same thing
// (a window and the page behind it) sees the same pending change.

import { useCallback, useSyncExternalStore } from "react";
import { db } from "../../sample/store";
import { fail, type ActionResult } from "../../shared/lib/result";
import { DELIVERY_LIVE } from "../../shared/liveMode";
import { readLiveSession, useClientSession } from "../../shared/liveSession";
import { ANSWER_LOST } from "../api/delivery";

export interface PendingChange {
  /** What may have been recorded, for the message: "package PKG-10247", "the outcome of order ORD-10247". */
  what: string;
  /** The words of the retry button: "Retry the same scan". */
  retryLabel: string;
  /** Identifies a confirmation button that can retry this exact action. */
  confirmation?: string;
  requestId: string;
  send: (requestId: string) => Promise<ActionResult<unknown>>;
  after: (result: ActionResult<unknown>) => void | Promise<void>;
}

const store = new Map<string, PendingChange>();
const inFlight = new Set<string>();
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((listener) => listener());
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const newRequestId = () => crypto.randomUUID();

export const isLost = (result: ActionResult<unknown>) => result.code === ANSWER_LOST || result.status === 0;

const workerPrefix = () => {
  const live = DELIVERY_LIVE ? readLiveSession() : null;
  return `${DELIVERY_LIVE ? live?.userID ?? live?.username ?? "" : db.session?.username ?? ""}:`;
};

/** Any change of the logged-in worker that waits for a retry (other changes stay blocked until it is retried). */
export function anyPending(): boolean {
  const prefix = workerPrefix();
  return [...store.keys()].some((key) => key.startsWith(prefix));
}

/** The pending change of one thing (a list, a package), and run/retry that keep its request ID. */
export function usePendingChange(scope: string) {
  useClientSession();
  const prefix = workerPrefix();
  const key = `${prefix}${scope}`;
  const pending = useSyncExternalStore(subscribe, () => store.get(key) ?? null, () => null);

  const remember = useCallback(
    (change: PendingChange | null) => {
      if (change) store.set(key, change);
      else store.delete(key);
      tell();
    },
    [key],
  );

  /** Sends the pending change again with the same request ID. */
  const retry = useCallback(async () => {
    const change = store.get(key);
    if (!change || prefix !== workerPrefix() || inFlight.has(prefix)) return null;
    inFlight.add(prefix);
    try {
      const result = await change.send(change.requestId);
      if (prefix === workerPrefix() && !isLost(result)) {
        remember(null);
        await change.after(result);
      }
      return result;
    } finally {
      inFlight.delete(prefix);
    }
  }, [key, prefix, remember]);

  /** A lost answer keeps the original payload and request ID for the retry button or the same confirmation. */
  const run = useCallback(
    async <T,>(change: {
      what: string;
      retryLabel: string;
      confirmation?: string;
      send: (requestId: string) => Promise<ActionResult<T>>;
      after: (result: ActionResult<T>) => void | Promise<void>;
    }) => {
      const blocked = () => fail<T>("Retry the last change first.");
      if (prefix !== workerPrefix() || inFlight.has(prefix)) return blocked();
      const pending = store.get(key);
      if (change.confirmation && pending?.confirmation === change.confirmation && pending.what === change.what) {
        return (await retry() as ActionResult<T> | null) ?? blocked();
      }
      if (anyPending()) return blocked();
      const requestId = newRequestId();
      inFlight.add(prefix);
      try {
        const result = await change.send(requestId);
        if (prefix !== workerPrefix()) return result;
        if (isLost(result)) remember({ ...(change as unknown as PendingChange), requestId });
        else await change.after(result);
        return result;
      } finally {
        inFlight.delete(prefix);
      }
    },
    [key, prefix, remember, retry],
  );

  return { pending, run, retry };
}

/** The change of this worker that waits for its retry, whatever page it was made on. */
export function useWaitingChange() {
  useClientSession();
  const prefix = workerPrefix();
  const key = useSyncExternalStore(subscribe, () => [...store.keys()].find((k) => k.startsWith(prefix)) ?? prefix, () => prefix);
  return usePendingChange(key.slice(prefix.length));
}

/** The message of a lost answer (MASTER 19.3). */
export const lostWords = (what: string) => `The answer did not arrive, so it is not known whether ${what} was recorded. Retry it: the same change is never recorded twice.`;
