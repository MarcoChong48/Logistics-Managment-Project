export const prefix = "/api/warehouse";
export const reference = "ORD-WH-370123456789012345678901234567890";
export const sku = "SKU-WH-37";
export const base = "/orders/" + reference;
export const taskPath = base + "/picking-task";
export const token = "warehouse-fixture-csrf";
export const message = '<img src=x onerror="window.warehouseInjected=true">';
export const packageID = "9007199254740993";
export const packageCode = reference + "-PACKAGE";
export const deliveryWorker = "delivery-fixture";

const time = "2026-11-23T01:00:00Z";
const username = "warehouse-fixture";
const notice = {
  notificationID: 18, type: "WORKER_PICKING_TASK_ASSIGNED", isRead: false, message,
  orderReference: reference, orderStatus: "PICKING", createdTime: time,
};

export function createWarehouseFixture() {
  let state, reads, writes;

  function reset(overrides = {}) {
    reads = [];
    writes = [];
    state = {
      loggedIn: true, role: "WAREHOUSE_WORKER", forced: false, picked: 0, packed: false,
      assignedDeliveryWorker: deliveryWorker, notices: [{ ...notice }, { ...notice, notificationID: 19 }],
      commandResults: new Map(), scanErrors: [], ...overrides,
    };
    return { state, reads, writes };
  }

  function order() {
    return {
      orderReference: reference, orderStatus: state.packed ? "READY_FOR_PICKUP" : state.picked || state.assigned
        ? "PICKING" : "READY_FOR_PICKING", createdTime: time, unitsOrdered: 2, unitsPicked: state.picked,
      isMine: Boolean(state.assigned || state.picked) && !state.packed, remainingItemText: sku,
    };
  }

  function task() {
    return {
      orderReference: reference, orderStatus: order().orderStatus,
      taskStatus: state.packed ? "PACKED" : state.picked || state.assigned ? "IN_PROGRESS" : "PENDING",
      assignedUsername: state.picked || state.assigned ? username : null, isMine: order().isMine,
      canScan: !state.packed, canConfirmPacking: state.picked === 2 && !state.packed && !state.hasOpenShortage,
      startTime: state.picked ? time : null, confirmPackingTime: state.packed ? time : null,
      hasOpenShortage: Boolean(state.hasOpenShortage),
      canCancelPicking: !state.hasOpenShortage,
      pickingFailure: null,
      packing: state.packed ? {
        ...readyPackage(), packedBy: username, packedTime: time, isRedelivery: false,
        waitsForCollection: true, heldBy: null, eventList: [], returnCheck: null,
      } : null,
      lineList: [{ orderItemID: 42, sku, productName: "Fixture product", orderedQuantity: 2, pickedQuantity: order().unitsPicked }],
    };
  }

  function readyPackage() {
    return {
      packageID, packageCode, orderReference: reference, orderStatus: order().orderStatus,
      readyTime: time, assignedTime: state.assignedDeliveryWorker ? time : null,
      assignedDeliveryWorker: state.assignedDeliveryWorker, units: 2,
    };
  }

  async function respond(request, response) {
    const path = new URL(request.url, "http://localhost").pathname;
    const json = (status, data) => response.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(data));
    if (path === "/api/shared/session") {
      if (state.revoked) return json(401, { code: "SHARED_SESSION_ENDED" });
      return json(200, { sharedViewSessionIsLoggedIn: state.loggedIn, username, userID: 48,
        role: state.role, mustChangePassword: state.forced, sharedViewSessionIdleTimeoutSeconds: 900,
        sharedViewSessionTestModeIsEnabled: true,
        sharedViewSessionSecurityToken: token, sharedViewSessionSecurityTokenHeaderName: "X-CSRF-TOKEN" });
    }
    if (!path.startsWith(prefix + "/")) return;
    const endpoint = path.slice(prefix.length);
    if (request.method === "GET") {
      reads.push(endpoint);
      const current = order();
      const orders = state.empty ? [] : [current];
      const available = orders.filter(item => item.orderStatus === "READY_FOR_PICKING");
      const mine = orders.filter(item => item.isMine);
      if (endpoint === "/summary") return json(200, { availableOrderCount: available.length, myTaskCount: mine.length,
        unreadAdminNotificationCount: state.notices.filter(item => !item.isRead).length, newOrderReferenceList: [] });
      if (endpoint === "/work") return json(200, { readyForPickup: Number(state.packed), returnsToCheck: 0,
        shortfall: 0, lowStock: 0, openShortages: Number(Boolean(state.hasOpenShortage)), shortfallProducts: [] });
      if (endpoint === "/ready-packages" && state.readyReadFailed) return json(503, { message: "Ready packages unavailable." });
      if (endpoint === "/ready-packages") return json(200, {
        packageRowList: state.packed ? [readyPackage()] : [], isLimited: false,
      });
      if (endpoint === "/orders/available" && state.queueFailed) return json(503, { message: "Queue unavailable." });
      if (endpoint === "/orders/available") return json(200, { orderRowList: available, isLimited: false });
      if (endpoint === "/orders") return json(200, { orderRowList: orders, isLimited: false });
      if (endpoint === "/orders/mine") return json(200, { orderRowList: mine, isLimited: false });
      if (endpoint === "/notifications") return json(200, { adminRowList: state.notices,
        newOrderRowList: orders.map(item => ({ ...item, readyTime: time })) });
      if (endpoint === "/activity") return json(200, { activityRowList: state.packed ? [
        { time, orderReference: reference, kind: "PACKED", text: "Packing confirmed." },
      ] : [], scanErrorRowList: [
        { time, orderReference: reference, kind: "REJECTED", text: "Wrong product." }, ...state.scanErrors,
      ] });
      if (endpoint === taskPath) return state.otherWorker ? json(403, {
        code: "WAREHOUSE_TASK_NOT_YOURS", message: "This order is being picked by another worker.",
      }) : json(200, task());
      if (endpoint === base) return json(200, { ...current, lineList: task().lineList, canViewPacking: state.packed,
        timelineRowList: [{ time, orderReference: reference, kind: "CREATED", text: "Order created." }] });
      return json(404, { code: "NOT_FOUND" });
    }

    let text = "";
    for await (const chunk of request) text += chunk;
    const body = text ? JSON.parse(text) : null;
    const csrf = request.headers["x-csrf-token"];
    writes.push({ endpoint, body, csrf });
    if (csrf !== token) return json(403, { code: "SHARED_SECURITY_TOKEN_INVALID" });
    if (endpoint === "/notifications/read-all") {
      const markedCount = state.notices.filter(item => !item.isRead).length;
      for (const item of state.notices) item.isRead = true;
      return json(200, { markedCount });
    }
    if (endpoint === "/notifications/18/read") {
      state.notices[0].isRead = true;
      return json(200, {});
    }
    if (body?.requestId && state.commandResults.has(body.requestId)) {
      return json(200, state.commandResults.get(body.requestId));
    }
    let result;
    if (endpoint === taskPath + "/scans") {
      if (body.scannedIdentifier === sku && state.picked < 2) {
        state.picked++;
        state.assigned = true;
        result = { result: "ACCEPTED", message: "Picked one unit.", task: task() };
      } else {
        state.scanErrors.push({ time, orderReference: reference, kind: "REJECTED",
          text: `Wrong product. ${body.scannedIdentifier} is not on this order. No unit was added.` });
        result = { result: "REJECTED", message: "Check the product SKU.", task: task() };
      }
    } else if (endpoint === taskPath + "/items/42/picked-quantity") {
      state.picked = body.pickedQuantity;
      result = { result: "REVERSED", message: "Pick reversed.", task: task() };
    } else if (endpoint === taskPath + "/confirm-packing") {
      state.packed = true;
      result = { result: "PACKED", message: "Packing confirmed.", task: task() };
    } else {
      return json(404, { code: "NOT_FOUND" });
    }
    if (body?.requestId) state.commandResults.set(body.requestId, result);
    if (endpoint.endsWith("/scans") && state.dropScanResponse) {
      state.dropScanResponse = false;
      response.writeHead(200, { "Content-Type": "application/json", "Content-Length": "150" });
      return response.write("{", () => response.destroy());
    }
    return json(200, result);
  }

  return { reset, respond };
}
