import { isOrderReference } from "./orderReference";

const STORAGE_KEY = "lms-client-pending-checkout";
export const PENDING_CHECKOUT_MAX_AGE = 35 * 60_000;

interface PendingCheckout {
  orderReference: string;
  username: string;
  savedAt: number;
}

function storedCheckout(): Partial<PendingCheckout> | null {
  const raw = window.sessionStorage.getItem(STORAGE_KEY);
  if (raw === null) return null;
  const entry: unknown = JSON.parse(raw);
  if (typeof entry !== "object" || entry === null) throw new Error("Invalid pending checkout.");
  return entry as Partial<PendingCheckout>;
}

export function clearPendingCheckout(expected?: PendingCheckout): void {
  try {
    if (expected) {
      const current = storedCheckout();
      if (current?.orderReference !== expected.orderReference || current.username !== expected.username
          || current.savedAt !== expected.savedAt) return;
    }
    window.sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Checkout still works when the browser blocks tab storage.
  }
}

export function savePendingCheckout(orderReference: string, username: string): void {
  if (!isOrderReference(orderReference)) return;
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ orderReference, username, savedAt: Date.now() }));
  } catch {
    // The return page can still lead to My orders.
  }
}

export function readPendingCheckout(username: string): PendingCheckout | null {
  try {
    const entry = storedCheckout();
    if (entry === null) return null;
    const { orderReference, savedAt } = entry;
    if (entry.username === username && isOrderReference(orderReference)
        && typeof savedAt === "number" && Number.isFinite(savedAt)) {
      const age = Date.now() - savedAt;
      if (age >= 0 && age < PENDING_CHECKOUT_MAX_AGE) return { orderReference, username, savedAt };
    }
  } catch {
    // An unreadable entry is treated as absent.
  }
  clearPendingCheckout();
  return null;
}
