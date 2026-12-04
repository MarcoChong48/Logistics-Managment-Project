// What the changes of 2026-12-03 add to the sample world (CHANGE_PLAN.md Part 3 and 4), made with the shared rules of
// fulfilment.ts: who collects each waiting package, two packages on their way back, a damaged return, two orders whose picking
// was cancelled, four orders that an Admin set to another status, and the stock history of earlier collections. It runs last. It
// makes no new order and no new client.

import type { Database } from "./store";
import type { NotificationType, Order, OrderStatus } from "./types";
import { failureMessage, noticeMessage } from "./clientWorld";
import { assignPackage, assignWaitingPackages, cancelPicking, handBack, itemsOf, moveStock, packageOf, packOrder, setOrderStatus } from "./fulfilment";
import { parseTime } from "../shared/lib/format";

const today = (clock: string) => parseTime(`2026-11-12 ${clock}`)!;

export function extendForChanges(db: Database): Database {
  const order = (reference: string): Order => db.orders.find((o) => o.orderReference === reference)!;
  const itemOf = (o: Order, sku: string) => itemsOf(db, o).find((i) => db.products.find((p) => p.productID === i.productID)!.SKU === sku)!;

  const tellClient = (o: Order, type: NotificationType, message: string, createdTime: number) =>
    db.notifications.push({ notificationID: db.nextID.notification++, clientUserID: o.clientUserID, type, message, orderID: o.orderID, createdTime, isRead: false });

  // An order has one package row for life. The package of a cancelled order at the warehouse counts as emptied.
  for (const pkg of db.packages) if (pkg.location === "WAREHOUSE" && db.orders.find((o) => o.orderID === pkg.orderID)!.orderStatus === "CANCELLED") pkg.emptied = true;

  // Collections from before the change have no stock numbers.
  for (const e of db.events.filter((x) => x.text === "Package event: Picked up."))
    for (const i of db.orderItems.filter((x) => x.orderID === e.orderID))
      db.warehouse.stockMoves.push({ moveID: db.nextID.stockMove++, productID: i.productID, kind: "PICKUP", units: i.quantity, before: null, after: null, by: e.actor ?? "-", time: e.time, reason: null, note: null, orderID: e.orderID });

  // Two packages were assigned when they were packed this morning. The rule assigns the third one, a redelivery.
  for (const [reference, worker, clock] of [["ORD-10238", "dl_driver_04", "07:50"], ["ORD-10255", "dl_driver_01", "08:30"]]) {
    const pkg = packageOf(db, order(reference))!;
    pkg.readySince = today(clock);
    assignPackage(db, pkg, worker, today(clock));
  }
  assignWaitingPackages(db, today("08:00"));
  const redelivered = db.warehouse.returns.filter((r) => r.orderID === order("ORD-10234").orderID).at(-1);
  if (redelivered) {
    redelivered.result = "READY_FOR_REDELIVERY";
    tellClient(order("ORD-10234"), "READY_FOR_REDELIVERY", noticeMessage("READY_FOR_REDELIVERY"), redelivered.receivedTime!);
  }

  // ORD-10252: the box was damaged in the van before any delivery attempt. ORD-10245: nobody was home.
  handBack(db, order("ORD-10252"), "dl_driver_03", "The box corner was crushed in the van. Contents not checked.", today("09:02"));
  const failed = order("ORD-10245");
  const trip = db.attempts.find((a) => a.orderID === failed.orderID && a.endedTime === null)!;
  Object.assign(trip, { endedTime: today("08:49"), outcome: "FAILED", reason: "Client not home" });
  failed.orderStatus = "DELIVERY_FAILED";
  db.events.push({ eventID: db.nextID.event++, orderID: failed.orderID, time: today("08:49"), text: "Delivery attempt ended: Failed. Reason: Client not home.", actor: null });
  tellClient(failed, "DELIVERY_FAILED", failureMessage("CLIENT_NOT_HOME"), today("08:49"));
  handBack(db, failed, "dl_driver_04", "Nobody answered the door.", today("08:52"));

  // ORD-10229: the returned notebook was crushed. Its shortage case from before the change is still open.
  const damaged = order("ORD-10229");
  const item = itemsOf(db, damaged)[0];
  const check = db.warehouse.returns.filter((r) => r.orderID === damaged.orderID).at(-1)!;
  check.result = "RETURN_DAMAGED";
  item.lostQuantity = item.quantity;
  damaged.orderStatus = "RETURN_DAMAGED";
  moveStock(db, { productID: item.productID, kind: "BROKEN", units: item.quantity, physical: 0, reserved: 0, by: check.receivedBy!, time: check.receivedTime!, reason: "BROKEN", note: check.note, orderID: damaged.orderID });

  // ORD-10254: one item broke on the packing table after packing. ORD-10258: one item was not on the shelf.
  const broken = order("ORD-10254");
  const taskID = db.nextID.pickingTask++;
  db.pickingTasks.push({ pickingTaskID: taskID, orderID: broken.orderID, taskStatus: "PACKED", startedTime: today("07:52"), packedTime: today("08:06") });
  db.pickingAssignments.push({ assignmentID: db.nextID.assignment++, pickingTaskID: taskID, workerUsername: "wh_picker_04", assignedTime: today("07:52"), endedTime: today("08:06"), assignedBy: null, reason: null });
  itemsOf(db, broken).forEach((i) => (i.pickedQuantity = i.quantity));
  for (const [clock, text] of [["07:52", "Picking started."], ["08:06", "Packing confirmed."]]) db.events.push({ eventID: db.nextID.event++, orderID: broken.orderID, time: today(clock), text, actor: "wh_picker_04" });
  packOrder(db, broken, today("08:06"));
  cancelPicking(db, broken, { reason: "ITEMS_DAMAGED", note: "The box fell off the packing table.", units: [{ orderItemID: itemOf(broken, "SKU-1016").orderItemID, units: 1 }] }, "wh_picker_04", today("08:31"));
  const short = order("ORD-10258");
  cancelPicking(db, short, { reason: "ITEMS_MISSING", note: null, units: [{ orderItemID: itemOf(short, "SKU-1094").orderItemID, units: 1 }] }, "wh_picker_02", today("08:50"));

  // Four failed deliveries were back at the warehouse and waited for the client's request, which no longer exists. An Admin ended that.
  const decisions: Array<[string, OrderStatus, string, string]> = [
    ["ORD-10206", "CANCELLED", "07:20", "The address could not be found twice."],
    ["ORD-10227", "CANCELLED", "07:25", "The client ordered it by mistake."],
    ["ORD-10233", "DELIVERED", "07:30", "The client confirmed that the package arrived."],
    ["ORD-10222", "AWAITING_PAYMENT", "07:35", "The client wants to pay with another card."],
  ];
  for (const [reference, status, clock, reason] of decisions) setOrderStatus(db, order(reference), status, null, "admin_main", reason, today(clock));
  return db;
}
