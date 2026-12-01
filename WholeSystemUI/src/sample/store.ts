// The one in-memory sample world of the Client, Warehouse Worker and Delivery Worker pages (REDESIGN_BRIEF.md
// Section 3.4). Pages never change it directly: they call the stand-in API of their role (src/client/api/ and
// later src/warehouse/api/, src/delivery/api/), which changes it and then calls commit(), so every page of
// every role shows the new state. Reloading the browser builds the sample world again.
//
// The base world is the AdminWebApp sample world (seed.ts, copied unchanged), so every order has the same
// reference, items, amounts and state as on the Admin pages. clientWorld.ts adds what the Client pages need;
// warehouseWorld.ts adds what the Warehouse pages need (pickup list rows, return receipts, stock changes,
// worker notifications, picking commands), without changing what the Client pages show; deliveryWorld.ts adds
// what the Delivery pages need (list assignments, proofs, worker notifications, saved Delivery changes), without
// changing what the Client and Warehouse pages show.

import { useSyncExternalStore } from "react";
import type {
  AuditLogRow,
  ClientInstruction,
  ClientNotification,
  ClientProfile,
  DeliveryAttempt,
  DeliveryPackage,
  LogCleanupRun,
  Order,
  OrderDeliveryDetail,
  OrderEvent,
  OrderIdempotency,
  OrderItem,
  Payment,
  PickingAssignment,
  PickingScanRow,
  PickingTask,
  Product,
  Refund,
  SecurityLogRow,
  Session,
  ShortageCase,
  User,
} from "./types";
import { createSampleWorld } from "./seed";
import { extendForClient } from "./clientWorld";
import { extendForWarehouse, type WarehouseRows } from "./warehouseWorld";
import { extendForDelivery, type DeliveryRows } from "./deliveryWorld";

export interface PickupList {
  pickupListID: number;
  /** The Delivery Worker who claimed the list (null while it is open). */
  claimedBy: string | null;
  /** OPEN was added for the Warehouse pages (a list nobody claimed yet). */
  status: "OPEN" | "CLAIMED" | "CLOSED";
}

/** Switches of the stand-in that the Test tools set, so a tester can see the rare answers of the backend. */
export interface StandInSwitches {
  /** The next Create Order request is saved, but its answer is lost (the browser stops waiting). */
  loseNextOrderAnswer: boolean;
  /** Warehouse: the next picking change (scan, reversal, packing, pickup list) is saved, but its answer is lost. */
  loseNextPickingAnswer?: boolean;
}

export interface Database {
  users: User[];
  products: Product[];
  orders: Order[];
  orderItems: OrderItem[];
  payments: Payment[];
  refunds: Refund[];
  pickingTasks: PickingTask[];
  pickingAssignments: PickingAssignment[];
  packages: DeliveryPackage[];
  attempts: DeliveryAttempt[];
  instructions: ClientInstruction[];
  shortageCases: ShortageCase[];
  events: OrderEvent[];
  auditLog: AuditLogRow[];
  securityLog: SecurityLogRow[];
  pickingScans: PickingScanRow[];
  pickupLists: PickupList[];
  logCleanup: LogCleanupRun | null;
  session: Session | null;
  /** Why the last session ended (a login notice such as LOGGED_OUT), so every page that sends the person
   * to the login page shows the same notice. */
  exitNotice: string | null;
  testModeIsEnabled: boolean;
  nextID: Record<string, number>;
  // ----- added for the Client pages
  deliveryDetails: OrderDeliveryDetail[];
  notifications: ClientNotification[];
  clientProfiles: ClientProfile[];
  orderIdempotency: OrderIdempotency[];
  switches: StandInSwitches;
  // ----- added for the Warehouse pages (warehouseWorld.ts)
  warehouse: WarehouseRows;
  // ----- added for the Delivery pages (deliveryWorld.ts)
  delivery: DeliveryRows;
}

export const db: Database = extendForDelivery(extendForWarehouse(extendForClient(createSampleWorld())));

let version = 0;
const listeners = new Set<() => void>();

/** Tells every page that the data changed. */
export function commit(): void {
  version += 1;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Re-renders the component after every change; use the number as a memo dependency. */
export function useDbVersion(): number {
  return useSyncExternalStore(subscribe, () => version, () => version);
}

/** The next free number of a kind of row, for example nextID("refund"). */
export function nextID(kind: string): number {
  const value = db.nextID[kind] ?? 1;
  db.nextID[kind] = value + 1;
  return value;
}

/** Waits like a network request would, so busy states can be seen. */
export function respond<T>(value: T, delayMs = 260): Promise<T> {
  return new Promise((resolve) => window.setTimeout(() => resolve(value), delayMs));
}
