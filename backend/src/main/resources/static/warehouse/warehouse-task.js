import { byId, button, list, orderPath, reportError, rows, statusBadge } from "./warehouse-ui.js";

function storedAction(key) {
  try {
    const action = JSON.parse(sessionStorage.getItem(key));
    if (action && ["scan", "reverse", "pack"].includes(action.kind)) return action;
  } catch {
    // A blocked or unavailable tab store still allows a retry on the current page.
  }
  return null;
}

export function pickingTask(api, updateSummary, username) {
  const reference = (sharedReadPageParameter("order") || "").trim();
  const base = orderPath(reference);
  const taskPath = base + "/picking-task";
  const key = "lms-warehouse-pending:" + JSON.stringify([username, reference]);
  const scanForm = byId("item-scan-form");
  const sku = byId("scan-item-id");
  const feedback = byId("scan-feedback");
  const reverseDialog = byId("reverse-dialog");
  const reverseQuantity = byId("reverse-quantity");
  const reverseReason = byId("reverse-reason");
  const packDialog = byId("pack-dialog");
  const retry = byId("retry-action");
  const actionLabels = { scan: "scan", reverse: "pick reversal", pack: "packing confirmation" };
  let pending = storedAction(key);
  let working = false;
  let task;
  let selectedLine;
  let refreshVersion = 0;

  function save(action) {
    pending = action;
    try {
      if (action) sessionStorage.setItem(key, JSON.stringify(action));
      else sessionStorage.removeItem(key);
    } catch {
      // The in-memory command still protects this page's retry.
    }
  }

  function controls() {
    const blocked = working || !!pending || !task;
    sku.disabled = blocked || !task.canScan;
    byId("record-scan").disabled = sku.disabled;
    byId("pack-task").disabled = blocked || !task.canConfirmPacking;
    for (const control of byId("task-items").querySelectorAll("button")) control.disabled = blocked;
    retry.hidden = !pending;
    retry.disabled = working;
    if (pending) retry.textContent = "Retry " + actionLabels[pending.kind];
  }

  function openReversal(line) {
    selectedLine = line;
    byId("reverse-item").textContent = line.sku + " · " + line.productName
      + " · " + line.pickedQuantity + " currently picked";
    reverseQuantity.max = String(line.pickedQuantity - 1);
    reverseQuantity.value = String(line.pickedQuantity - 1);
    reverseReason.value = "";
    reverseReason.setCustomValidity("");
    sharedOpenDialog(reverseDialog);
  }

  function render() {
    const lines = list(task, "lineList");
    const ordered = lines.reduce((sum, line) => sum + line.orderedQuantity, 0);
    const picked = lines.reduce((sum, line) => sum + line.pickedQuantity, 0);
    byId("warehouse-title").textContent = "Picking task · " + task.orderReference;
    byId("task-order-status").replaceChildren(statusBadge(task.orderStatus));
    byId("task-assignee").textContent = task.assignedUsername || "Unassigned";
    byId("task-remaining").textContent = String(ordered - picked);
    byId("task-progress").textContent = picked + " of " + ordered + " picked";
    byId("task-progress-bar").max = ordered || 1;
    byId("task-progress-bar").value = picked;
    byId("task-notice").textContent = task.canScan || task.taskStatus === "PACKED" ? ""
      : "This picking task is currently read only.";
    byId("pack-reason").textContent = task.taskStatus === "PACKED"
      ? "Packing confirmed. The package label is ready."
      : task.hasOpenShortage ? "Packing is blocked by an open shortage."
      : task.canConfirmPacking ? "All ordered units have been picked."
      : "Packing requires the assigned worker and all ordered units picked.";
    byId("order-qr").href = "/api/warehouse" + base + "/qr-code";
    renderPackage(task.packing);
    rows("task-items", lines, ["SKU", "Product", "Ordered", "Picked", "Actions"], "There are no items on this order.",
      line => [line.sku, line.productName, String(line.orderedQuantity), String(line.pickedQuantity),
        task.isMine && task.canScan && line.pickedQuantity > 0
          ? button("Reverse pick", () => openReversal(line), line.sku) : null]);
    controls();
  }

  function renderPackage(packing) {
    byId("package-label").hidden = !packing;
    if (!packing) return;

    byId("package-id").textContent = packing.packageID;
    byId("package-code").textContent = packing.packageCode;
    byId("package-qr").href = "/api/warehouse" + base + "/package/qr-code";
    const assignment = byId("package-assignment");
    assignment.hidden = !packing.waitsForCollection;
    assignment.textContent = packing.assignedDeliveryWorker
      ? packing.assignedDeliveryWorker + " collects the package."
      : "Waiting for a Delivery Worker.";
  }

  async function load() {
    if (!reference || reference.length > 60) throw new Error("Open a picking task from the order queue.");
    const version = ++refreshVersion;
    try {
      const data = await api(taskPath);
      if (version !== refreshVersion) return;
      list(data, "lineList");
      task = data;
      render();
    } catch (error) {
      if (version === refreshVersion) {
        task = null;
        throw error;
      }
    } finally {
      controls();
    }
  }

  async function run(action) {
    if (working) return;
    working = true;
    save(action);
    controls();
    feedback.replaceChildren();
    const path = {
      scan: taskPath + "/scans",
      reverse: taskPath + "/items/" + encodeURIComponent(action.orderItemID) + "/picked-quantity",
      pack: taskPath + "/confirm-packing"
    }[action.kind];
    try {
      const result = await api(path, "POST", action.body);
      if (typeof result?.message !== "string") {
        throw new Error("The server response could not be confirmed.");
      }
      save(null);
      const rejected = result.result === "REJECTED";
      sharedShowInlineMessage(feedback, rejected ? "ERROR" : "SUCCESS", result.message);
      if (action.kind === "scan") sku.value = "";
    } catch (error) {
      const definiteReply = error?.status >= 400 && error.status < 500
        && error.status !== 401 && error.code !== "SHARED_CSRF_INVALID" && error.status !== 403;
      if (definiteReply) save(null);
      reportError("scan-feedback", new Error(definiteReply ? error.message
        : (error?.message || "The result is unknown.") + " Retry the pending action to use the same request."));
    }
    try {
      await Promise.all([load(), updateSummary()]);
    } catch (error) {
      sharedShowMessage("ERROR", error?.message || "Refresh to load the latest task.");
    } finally {
      working = false;
      controls();
      if (pending) retry.focus();
      else if (action.kind === "scan" && !sku.disabled) sku.focus();
    }
  }

  scanForm.addEventListener("submit", event => {
    event.preventDefault();
    if (sku.disabled || !sku.value.trim()) return;
    run({ kind: "scan", body: { scannedIdentifier: sku.value, requestId: crypto.randomUUID() } });
  });
  reverseReason.addEventListener("input", () => reverseReason.setCustomValidity(""));
  byId("reverse-form").addEventListener("submit", event => {
    event.preventDefault();
    if (working || pending || !selectedLine) return;
    const reason = reverseReason.value.trim();
    if (!reason) {
      reverseReason.setCustomValidity("Enter a reason for this reversal.");
      reverseReason.reportValidity();
      return;
    }
    sharedCloseDialog(reverseDialog);
    run({ kind: "reverse", orderItemID: selectedLine.orderItemID,
      body: { pickedQuantity: reverseQuantity.valueAsNumber, reason, requestId: crypto.randomUUID() } });
  });
  byId("pack-task").addEventListener("click", () => sharedOpenDialog(packDialog));
  byId("confirm-pack").addEventListener("click", () => {
    sharedCloseDialog(packDialog);
    if (!working && !pending && task?.canConfirmPacking) run({ kind: "pack", body: null });
  });
  retry.addEventListener("click", () => { if (pending) run(pending); });
  if (pending) {
    sharedShowInlineMessage(feedback, "INFORMATION", "A previous action is awaiting confirmation. Retry to check its result.");
  }
  return { load };
}
