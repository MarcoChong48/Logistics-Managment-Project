// The session timer. The real system ends a session after 15 minutes without a request
// (sharedViewSessionIdleTimeoutSeconds) and restarts the countdown after every answered request; the
// stand-in API of every role does the same through restartSessionTimer().

import { useSyncExternalStore } from "react";

export const IDLE_TIMEOUT_MINUTES = 15;

let deadline = 0;
const listeners = new Set<() => void>();

/** Starts the countdown again (after login, every answered request, and "Stay logged in"). */
export function restartSessionTimer(idleTimeoutSeconds = IDLE_TIMEOUT_MINUTES * 60): void {
  deadline = Date.now() + idleTimeoutSeconds * 1000;
  listeners.forEach((l) => l());
}

export function stopSessionTimer(): void {
  deadline = 0;
  listeners.forEach((l) => l());
}

export function useSessionDeadline(): number {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => deadline,
    () => deadline,
  );
}
