// Checks the shared fulfilment rules of the sample world (src/sample/fulfilment.ts) without a browser:
//
//     node tests/fulfilment_rules.mjs            # 5,000 random steps
//     node tests/fulfilment_rules.mjs 500 3      # 500 steps with the random seed 3
//
// Each step is the normal work of one role or an Admin's status change. After each one the order must fit its status
// (the table of BACKEND_CHANGES_FOR_CODEX.md 5.9 and check_order of STATUS_CHANGE_MODEL.sql), and no unit of stock may
// appear or get lost.

import { createServer } from "vite";

const STEPS = Number(process.argv[2] ?? 5000);
let seed = Number(process.argv[3] ?? 7);
const random = (n) => (seed = (seed * 48271) % 2147483647) % n;

// Its own cache folder: with the shared one this test replaces the libraries of a running dev server.
const server = await createServer({ cacheDir: "node_modules/.vite-rules", server: { middlewareMode: true, hmr: false, ws: false }, appType: "custom", logLevel: "error", optimizeDeps: { noDiscovery: true } });
globalThis.window ??= { setTimeout, sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} } };
const { db } = await server.ssrLoadModule("/src/sample/store.ts");
const rules = await server.ssrLoadModule("/src/sample/fulfilment.ts");
const { ORDER_STATUSES } = await server.ssrLoadModule("/src/shared/lib/status.ts");

const orders = ["ORD-10100", "ORD-10241", "ORD-10245", "ORD-10251", "ORD-10252", "ORD-10254", "ORD-10260", "ORD-10261"].map((ref) => db.orders.find((o) => o.orderReference === ref));
const itemsOf = (o) => rules.itemsOf(db, o);
const packageOf = (o) => db.packages.find((p) => p.orderID === o.orderID);
const taskOf = (o) => db.pickingTasks.filter((t) => t.orderID === o.orderID && t.taskStatus !== "CANCELLED").at(-1);
const openReturn = (o) => db.warehouse.returns.find((r) => r.orderID === o.orderID && r.status === "AWAITING_WAREHOUSE");
const PAID_AT_WAREHOUSE = ["READY_FOR_PICKING", "PICKING", "PICKING_FAILED", "READY_FOR_PICKUP", "READY_FOR_REDELIVERY", "RETURN_DAMAGED"];
const ROAD = ["SHIPPED", "OUT_FOR_DELIVERY", "DELIVERY_FAILED", "AWAITING_WAREHOUSE"];

// ----- the normal work of the roles: each answers the name of the step, or null when the order is not ready for it

let time = db.orders.at(-1).createdTime + 600000;
const work = [
  function pay(o) {
    if (o.orderStatus !== "AWAITING_PAYMENT") return null;
    db.payments.push({ paymentID: db.nextID.payment++, orderID: o.orderID, amount: o.totalAmount, paymentStatus: "ACCEPTED", createdTime: time, endedTime: time });
    for (const i of itemsOf(o)) db.products.find((p) => p.productID === i.productID).reservedStock += i.quantity;
    o.orderStatus = "READY_FOR_PICKING";
  },
  function pack(o) {
    if (o.orderStatus !== "READY_FOR_PICKING" && o.orderStatus !== "PICKING") return null;
    let task = taskOf(o);
    if (!task) db.pickingTasks.push((task = { pickingTaskID: db.nextID.pickingTask++, orderID: o.orderID, taskStatus: "IN_PROGRESS", startedTime: time, packedTime: null }));
    for (const a of db.pickingAssignments) if (a.pickingTaskID === task.pickingTaskID) a.endedTime ??= time;
    Object.assign(task, { taskStatus: "PACKED", packedTime: time });
    itemsOf(o).forEach((i) => (i.pickedQuantity = i.quantity));
    rules.packOrder(db, o, time);
  },
  function cancelPicking(o) {
    if (!["READY_FOR_PICKING", "PICKING", "READY_FOR_PICKUP", "READY_FOR_REDELIVERY"].includes(o.orderStatus)) return null;
    rules.cancelPicking(db, o, { reason: ["ITEMS_DAMAGED", "ITEMS_MISSING", "OTHER"][random(3)], note: null, units: itemsOf(o).map((i) => ({ orderItemID: i.orderItemID, units: random(i.quantity + 1) })) }, "wh_picker_02", time);
  },
  function collect(o) {
    if (!rules.waitsForCollection(o)) return null;
    rules.collectPackage(db, packageOf(o), packageOf(o).assignedTo, time);
  },
  function startDelivery(o) {
    if (o.orderStatus !== "SHIPPED") return null;
    db.attempts.push({ attemptID: db.nextID.attempt++, orderID: o.orderID, workerUsername: packageOf(o).heldBy, startedTime: time, endedTime: null, outcome: null, reason: null, note: null });
    o.orderStatus = "OUT_FOR_DELIVERY";
  },
  function endDelivery(o) {
    if (o.orderStatus !== "OUT_FOR_DELIVERY") return null;
    const outcome = random(2) ? "FAILED" : "DELIVERED";
    Object.assign(db.attempts.find((a) => a.orderID === o.orderID && a.endedTime === null), { endedTime: time, outcome });
    if (outcome === "DELIVERED") packageOf(o).heldBy = null;
    o.orderStatus = outcome === "FAILED" ? "DELIVERY_FAILED" : "DELIVERED";
  },
  function handBack(o) {
    if (o.orderStatus !== "SHIPPED" && o.orderStatus !== "DELIVERY_FAILED") return null;
    rules.handBack(db, o, packageOf(o).heldBy, "Nobody was home.", time);
  },
  function checkReturn(o) {
    if (!openReturn(o)) return null;
    const lines = itemsOf(o).map((i) => {
      const good = random(2) ? i.quantity : random(i.quantity + 1);
      const broken = random(i.quantity - good + 1);
      return { orderItemID: i.orderItemID, good, broken, missing: i.quantity - good - broken };
    });
    rules.checkReturn(db, openReturn(o), lines, null, "wh_picker_02", time);
  },
];

function adminChange(o) {
  const status = ORDER_STATUSES.filter((s) => s !== o.orderStatus)[random(12)];
  const worker = status === "PICKING" ? ["wh_picker_02", "wh_picker_04"][random(2)] : ROAD.includes(status) ? ["dl_driver_01", "dl_driver_03", "dl_driver_04"][random(3)] : null;
  rules.setOrderStatus(db, o, status, worker, "admin_main", "test reason", time);
  return `Admin sets ${status}`;
}

// ----- what must be true

function problemsOf(o) {
  const s = o.orderStatus;
  const pkg = packageOf(o);
  const task = taskOf(o);
  const counts = db.payments.filter((p) => p.orderID === o.orderID && p.paymentStatus === "ACCEPTED" && !db.refunds.some((r) => r.paymentID === p.paymentID)).length;
  const assignments = db.pickingAssignments.filter((a) => a.endedTime === null && db.pickingTasks.some((t) => t.pickingTaskID === a.pickingTaskID && t.orderID === o.orderID)).length;
  const trips = db.attempts.filter((a) => a.orderID === o.orderID && a.endedTime === null).length;
  const returns = db.warehouse.returns.filter((r) => r.orderID === o.orderID && r.status === "AWAITING_WAREHOUSE").length;
  const comesBack = s === "CANCELLED" && pkg?.location === "DELIVERY" && pkg.heldBy !== null;
  const packed = [...ROAD, "READY_FOR_PICKUP", "READY_FOR_REDELIVERY", "RETURN_DAMAGED", "DELIVERED"].includes(s);
  const checks = {
    payment: counts > 0 === !["AWAITING_PAYMENT", "CANCELLED"].includes(s),
    "open picking assignments": assignments === (s === "PICKING" ? 1 : 0),
    "attempts in progress": trips === (s === "OUT_FOR_DELIVERY" ? 1 : 0),
    "open returns": returns === (s === "AWAITING_WAREHOUSE" || comesBack ? 1 : 0),
    "picking task": packed ? task.taskStatus === "PACKED" && task.packedTime && itemsOf(o).every((i) => i.pickedQuantity === i.quantity) : s === "PICKING_FAILED" ? task.taskStatus === "FAILED" && task.failure : s === "READY_FOR_PICKING" ? !task && itemsOf(o).every((i) => i.pickedQuantity === 0) : true,
    package: ROAD.includes(s) ? pkg.location === "DELIVERY" && pkg.heldBy && !pkg.emptied
      : rules.waitsForCollection(o) ? pkg.location === "WAREHOUSE" && pkg.readySince && pkg.assignedTo && !pkg.emptied
      : s === "RETURN_DAMAGED" ? pkg.location === "WAREHOUSE" && !pkg.emptied && !pkg.assignedTo
      : s === "PICKING_FAILED" ? !pkg || (pkg.location === "WAREHOUSE" && !pkg.assignedTo)
      : s === "DELIVERED" ? pkg.location === "DELIVERY" && !pkg.heldBy
      : s === "CANCELLED" ? !pkg || pkg.emptied || pkg.location === "DELIVERY"
      : !pkg || (pkg.emptied && pkg.location === "WAREHOUSE"),
    "lost units": ["PICKING_FAILED", "RETURN_DAMAGED", "CANCELLED", "AWAITING_PAYMENT"].includes(s) || itemsOf(o).every((i) => !i.lostQuantity),
  };
  return Object.keys(checks).filter((name) => !checks[name]);
}

/** Reserved minus the units held for the orders, and physical plus the units on the road plus the broken ones, never change. */
function stockSums() {
  const sums = new Map(db.products.map((p) => [p.productID, [p.reservedStock, p.physicalStock]]));
  for (const o of orders)
    for (const i of itemsOf(o)) {
      const sum = sums.get(i.productID);
      if (PAID_AT_WAREHOUSE.includes(o.orderStatus)) sum[0] -= i.quantity - (i.lostQuantity ?? 0);
      if (packageOf(o)?.location === "DELIVERY") sum[1] += i.quantity;
    }
  for (const p of db.payments.filter((x) => x.paymentStatus === "PENDING")) for (const h of p.holds ?? []) if (!h.released) sums.get(h.productID)[0] -= h.quantity;
  for (const m of db.warehouse.stockMoves.slice(firstMove)) if (m.kind === "BROKEN") sums.get(m.productID)[1] += m.units;
  return JSON.stringify([...sums]);
}

// Enough stock everywhere, so that the floor of 0 never hides a wrong number.
for (const p of db.products) {
  p.physicalStock += 1000000;
  p.reservedStock += 1000000;
}
const firstMove = db.warehouse.stockMoves.length;
const start = stockSums();
const found = new Map();
let steps = 0;
for (const o of orders) for (const name of problemsOf(o)) found.set(`${name}: ${o.orderReference} at the start (${o.orderStatus})`, 1);
while (steps < STEPS) {
  const o = orders[random(orders.length)];
  const from = o.orderStatus;
  time += 60000;
  const step = random(work.length + 2);
  const name = step < work.length ? (work[step](o) === null ? null : work[step].name) : adminChange(o);
  if (name === null) continue;
  steps += 1;
  const problems = problemsOf(o);
  if (stockSums() !== start) problems.push("stock");
  for (const p of problems) found.set(`${p}: ${from}, ${name}, ${o.orderStatus}`, (found.get(`${p}: ${from}, ${name}, ${o.orderStatus}`) ?? 0) + 1);
  if (problems.includes("stock")) break;
}
console.log(`${steps} steps, ${found.size} kinds of problems`);
for (const [text, count] of [...found].slice(0, 25)) console.log(`  ${text} (${count} times)`);
await server.close();
process.exit(found.size > 0 ? 1 : 0);
