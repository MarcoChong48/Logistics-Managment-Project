// The Delivery test tools of the stand-in (test mode only, page "Test tools"): they do what a Warehouse Worker or an Admin would do,
// so every Delivery page state can be seen without their pages. They change the shared sample world with the same rules as the pages
// of those roles (src/sample/fulfilment.ts). On the live backend none of them exists for a Delivery session.

import { db, nextID } from "../../sample/store";
import type { DeliveryPackage, Order, OrderStatus } from "../../sample/types";
import { activeDrivers } from "../../sample/deliveryWorld";
import { changeDeliveryWorker, checkReturn, packageOf, packOrder, setOrderStatus, waitsForCollection } from "../../sample/fulfilment";
import { request } from "../../shared/auth";
import { now } from "../../shared/lib/clock";
import { fail, ok, type ActionResult } from "../../shared/lib/result";
import { ORDER_STATUSES, statusLook } from "../../shared/lib/status";
import { deliveryRules as r } from "./delivery";

const WAREHOUSE = "wh_picker_02";
const ADMIN = "admin_main";

/** Runs a tool in test mode, as the Delivery Worker who is logged in. */
function tool(work: (me: string) => ActionResult, delay = 380): Promise<ActionResult> {
  return request(() => {
    const session = db.session;
    if (!session || session.role !== "DELIVERY_WORKER") return fail("Log in as a Delivery Worker to use the test tools.", { status: 401 });
    if (!db.testModeIsEnabled) return fail("Test tools work only in test mode.", { status: 403 });
    return work(session.username);
  }, delay);
}

type Options = Array<{ value: string; label: string }>;

const byReference = (reference: string): Order | null => db.orders.find((o) => o.orderReference === reference) ?? null;
const word = (status: string) => statusLook(status).label;
const oldestFirst = (a: Order, b: Order) => a.createdTime - b.createdTime;
const waitingPackages = () => db.orders.filter(waitsForCollection).sort(oldestFirst).map((o) => ({ o, pkg: packageOf(db, o)! }));

// ----- options of the tool fields ------------------------------------------------------------------------------------

/** The labels of the packages the worker still has to collect. */
export function myLabels(): Array<{ packageID: string; packageCode: string; orderReference: string }> {
  return waitingPackages()
    .filter(({ pkg }) => pkg.assignedTo === db.session?.username)
    .map(({ o, pkg }) => ({ packageID: String(pkg.packageID), packageCode: pkg.packageCode, orderReference: o.orderReference }));
}

export function ordersToPack(): Options {
  return db.orders
    .filter((o) => o.orderStatus === "READY_FOR_PICKING")
    .sort(oldestFirst)
    .map((o) => ({ value: o.orderReference, label: `${o.orderReference}, paid` }));
}

export const packagesToMove = (): Options => waitingPackages().map(({ pkg }) => ({ value: String(pkg.packageID), label: `Package ${pkg.packageID}, ${pkg.assignedTo ?? "nobody"}` }));

export const deliveryWorkers = (): Options => activeDrivers(db).map((name) => ({ value: name, label: name === db.session?.username ? `${name} (you)` : name }));

/** The orders whose package the worker has or collects, and the ones they delivered last. */
export function myOrders(): Options {
  const name = db.session?.username;
  const delivered = db.attempts.filter((a) => a.workerUsername === name && a.outcome === "DELIVERED").sort((a, b) => b.startedTime - a.startedTime).slice(0, 4).map((a) => a.orderID);
  const mine = db.orders.filter((o) => {
    const pkg = packageOf(db, o);
    return pkg?.location === "DELIVERY" ? pkg.heldBy === name : waitsForCollection(o) && pkg?.assignedTo === name;
  });
  return [...mine.sort(oldestFirst), ...db.orders.filter((o) => delivered.includes(o.orderID))].map((o) => ({ value: o.orderReference, label: `${o.orderReference}, ${word(o.orderStatus)}` }));
}

export const statuses = (): Options => ORDER_STATUSES.map((s) => ({ value: s, label: word(s) }));

const packageIDOf = (orderID: number) => db.packages.find((p) => p.orderID === orderID)?.packageID;

export function myWaitingReturns(): Options {
  return db.warehouse.returns
    .filter((x) => x.reportedBy === db.session?.username && x.status === "AWAITING_WAREHOUSE")
    .map((x) => ({ value: String(x.returnID), label: `Package ${x.packageID} of ${r.orderOfID(x.orderID).orderReference}` }));
}

export function myEndedAttempts(): Options {
  const name = db.session?.username;
  const kept = new Set(db.delivery.retained.map((x) => x.attemptID));
  return db.attempts
    .filter((a) => a.workerUsername === name && a.endedTime !== null && a.outcome !== null && !kept.has(a.attemptID))
    .sort((a, b) => (a.endedTime ?? 0) - (b.endedTime ?? 0))
    .slice(0, 30)
    .map((a) => ({ value: String(a.attemptID), label: `Attempt ${a.attemptID}, order ${r.orderOfID(a.orderID).orderReference}, ${word(a.outcome!).toLowerCase()}` }));
}

// ----- the tools -----------------------------------------------------------------------------------------------------

/** As the Warehouse: pick and pack a paid order. The workload rule would choose the Delivery Worker; the tool chooses you. */
export function packForMe(reference: string): Promise<ActionResult> {
  return tool((me) => {
    const o = byReference(reference);
    if (!o || o.orderStatus !== "READY_FOR_PICKING") return fail("Choose a paid order.", { field: "order" });
    const time = now();
    const taskID = nextID("pickingTask");
    db.pickingTasks.push({ pickingTaskID: taskID, orderID: o.orderID, taskStatus: "PACKED", startedTime: time, packedTime: time });
    db.pickingAssignments.push({ assignmentID: nextID("assignment"), pickingTaskID: taskID, workerUsername: WAREHOUSE, assignedTime: time, endedTime: time, assignedBy: null, reason: null });
    r.itemsOf(o).forEach((i) => (i.pickedQuantity = i.quantity));
    for (const text of [`Picking task assigned to ${WAREHOUSE}.`, "Picking started.", "Packing confirmed."]) r.event(o, text, null);
    const pkg = packOrder(db, o, time, me);
    return ok(`${WAREHOUSE} packed order ${o.orderReference}. Package ${pkg.packageID} is assigned to you.`);
  });
}

/** As an Admin: a waiting package gets another Delivery Worker. */
export function movePackage(packageID: string, worker: string): Promise<ActionResult> {
  return tool(() => {
    const pkg: DeliveryPackage | undefined = waitingPackages().find((x) => String(x.pkg.packageID) === packageID)?.pkg;
    if (!pkg) return fail("Choose a package that waits at the warehouse.", { field: "package" });
    if (pkg.assignedTo === worker) return fail("This package is already assigned to this worker.", { field: "worker" });
    const before = pkg.assignedTo;
    changeDeliveryWorker(db, pkg, worker, now());
    return ok(`Package ${pkg.packageID} is now assigned to ${worker}.${before ? ` ${before} and ${worker} got a notification.` : ""}`);
  });
}

/** The next Delivery change is saved, but its answer never reaches the page. */
export function loseNextAnswer(): Promise<ActionResult> {
  return tool(() => {
    db.delivery.loseNextAnswer = true;
    return ok("The answer of your next change will be lost. Scan a package or record an outcome to see the retry.");
  }, 260);
}

/** As an Admin: one of my orders to any status, at once or while I press the next button on a page that is already open. */
export function setStatus(reference: string, status: string, when: "NOW" | "NEXT_ACTION"): Promise<ActionResult> {
  return tool((me) => {
    const o = byReference(reference);
    if (!o) return fail("Choose an order.", { field: "order" });
    if (o.orderStatus === status) return fail(`Order ${reference} is already ${word(status)}.`, { field: "status" });
    const worker = status === "PICKING" ? WAREHOUSE : (packageOf(db, o)?.heldBy ?? me);
    const apply = () => setOrderStatus(db, o, status as OrderStatus, worker, ADMIN, "test: set by the Delivery test tools", now());
    if (when === "NEXT_ACTION") {
      db.delivery.beforeNextChange = apply;
      return ok(`An Admin sets order ${reference} to ${word(status)} during your next action. Open the order and press its button.`);
    }
    apply();
    return ok(`An Admin set order ${reference} to ${word(status)}.`);
  });
}

/** As the Warehouse: count a package I handed back. */
export function checkMyReturn(returnID: string, found: "GOOD" | "BROKEN"): Promise<ActionResult> {
  return tool((me) => {
    const row = db.warehouse.returns.find((x) => String(x.returnID) === returnID && x.reportedBy === me && x.status === "AWAITING_WAREHOUSE");
    if (!row) return fail("Choose a package that you handed back.", { field: "return" });
    const o = r.orderOfID(row.orderID);
    const lines = r.itemsOf(o).map((i, index) => {
      const broken = found === "BROKEN" && index === 0 ? 1 : 0;
      return { orderItemID: i.orderItemID, good: i.quantity - broken, broken, missing: 0 };
    });
    const result = checkReturn(db, row, lines, found === "BROKEN" ? "test: one unit arrived broken" : null, WAREHOUSE, now());
    return ok(`${WAREHOUSE} checked package ${row.packageID}. The order is now ${word(result)}.`);
  });
}

/** The nightly proof retention check runs now (or stops with an error). */
export function runRetentionCheck(finished: boolean): Promise<ActionResult> {
  return tool(() => {
    db.delivery.retentionCheck = { time: now(), ok: finished };
    return ok(finished ? "The retention check finished now. See it on Decisions and integrations." : "The retention check stopped with an error. Decisions and integrations shows it.");
  }, 260);
}

/** One of my ended attempts passes the 365-day retention period: only its summary is kept. */
export function retainAttempt(attemptID: string): Promise<ActionResult> {
  return tool((me) => {
    const a = db.attempts.find((x) => String(x.attemptID) === attemptID && x.workerUsername === me && x.endedTime !== null && x.outcome !== null);
    if (!a || db.delivery.retained.some((x) => x.attemptID === a.attemptID)) return fail("Choose one of your ended attempts.", { field: "attempt" });
    const packageID = packageIDOf(a.orderID);
    if (!packageID) return fail("This attempt has no package.", { field: "attempt" });
    db.delivery.retained.push({ attemptID: a.attemptID, packageID, worker: me, outcome: a.outcome!, eventTime: a.endedTime! });
    db.delivery.proofs = db.delivery.proofs.filter((p) => p.attemptID !== a.attemptID);
    return ok(`Attempt ${a.attemptID} of order ${r.orderOfID(a.orderID).orderReference} is now a retained summary. See it at the end of Attempt history.`);
  }, 260);
}
