import assert from "node:assert/strict";
import { readdir } from "node:fs/promises";
import { after, before, test } from "node:test";
import { browser, startBrowser, until } from "./client-browser-harness.mjs";

import { base, createWarehouseFixture, listQrCode, message, prefix, reference, sku, token } from "./warehouse-browser-fixture.mjs";

const home = "/warehouse/warehouse-available-orders.html";
const taskPage = "/warehouse/warehouse-picking-task.html?order=" + reference;
const fixture = createWarehouseFixture();
let state, reads, writes, harness;
const evaluate = expression => harness.evaluate(expression);
const wait = (expression, label) => until(() => evaluate(expression), label);
const open = path => harness.command("Page.navigate", { url: harness.origin + path });

function fixtureState(overrides = {}) {
  ({ state, reads, writes } = fixture.reset(overrides));
}

async function view(path) {
  await open(path);
  await wait(`location.pathname === ${JSON.stringify(path.split("?")[0])}
    && document.getElementById("warehouse-page-content")?.hidden === false
    && !document.getElementById("warehouse-refresh").disabled`, "the authorized Warehouse view");
}

function submitScan(value) {
  return evaluate(`document.getElementById("scan-item-id").value = ${JSON.stringify(value)};
    document.getElementById("item-scan-form").requestSubmit()`);
}

const press = id => evaluate("document.getElementById(" + JSON.stringify(id) + ").click()");
const includes = (id, text) => wait(`document.getElementById(${JSON.stringify(id)})?.textContent.includes(${JSON.stringify(text)})`, text);

before(async () => {
  if (browser) {
    fixtureState();
    harness = await startBrowser(fixture.respond);
  }
});
after(async () => { await harness?.close(); });

test("only the six operational Warehouse HTML pages are deployed", async () => {
  const files = await readdir(new URL("../../main/resources/static/warehouse/", import.meta.url));
  assert.deepEqual(files.filter(name => name.endsWith(".html")).sort(), [
    "warehouse-available-orders.html", "warehouse-my-orders.html", "warehouse-notifications.html",
    "warehouse-order-history.html", "warehouse-picking-task.html", "warehouse-scan-log.html"
  ]);
});

test("Warehouse session gates block data requests for guests, other roles and forced or revoked sessions", { skip: !browser }, async () => {
  for (const [settings, expected] of [
    [{ loggedIn: false }, "/shared/shared-login.html"],
    [{ role: "CLIENT" }, "/shared/shared-welcome.html"],
    [{ forced: true }, "/shared/shared-change-password.html"],
    [{ revoked: true }, "/shared/shared-login.html"]
  ]) {
    fixtureState(settings);
    await open(home);
    await wait("location.pathname === " + JSON.stringify(expected), expected);
    assert.deepEqual(reads, []);
  }
});

test("queues recover from errors and render empty, assigned, history and scan activity states", { skip: !browser }, async () => {
  fixtureState({ queueFailed: true, empty: true });
  await open(home);
  await includes("warehouse-page-status", "Queue unavailable.");
  state.queueFailed = false;
  await press("warehouse-refresh");
  await includes("order-rows", "No orders are ready for picking.");
  state.empty = false;
  await press("warehouse-refresh");
  await includes("order-rows", reference);
  assert.equal(await evaluate('document.querySelector("#order-rows a").getAttribute("href")'),
    "warehouse-picking-task.html?order=" + reference);

  state.assigned = true;
  state.picked = 1;
  await view("/warehouse/warehouse-my-orders.html");
  await includes("current-task", "1 of 2 picked");
  await view("/warehouse/warehouse-order-history.html");
  await evaluate('document.getElementById("order-query").value = "missing"; document.getElementById("order-query").dispatchEvent(new Event("input"))');
  await includes("order-rows", "No orders match the filters.");
  await evaluate('document.getElementById("order-query").value = ""; document.getElementById("order-query").dispatchEvent(new Event("input")); document.querySelector("#order-rows button").click()');
  await wait('document.getElementById("order-details").open', "order details");
  await includes("order-details-body", "Order created.");
  await view("/warehouse/warehouse-scan-log.html");
  await includes("scan-errors", "Wrong product.");
  await includes("activity-rows", "No picking activity today.");
});

test("notification rendering keeps message text inert and both read actions send shared CSRF", { skip: !browser }, async () => {
  fixtureState();
  await view("/warehouse/warehouse-notifications.html");
  await includes("admin-notifications", message);
  assert.equal(await evaluate('document.querySelector("#admin-notifications img") === null && !window.warehouseInjected'), true);
  await evaluate('document.querySelector("#admin-notifications button").click()');
  await wait('document.querySelectorAll("#admin-notifications button").length === 1', "one unread notification");
  await press("mark-all");
  await wait('document.getElementById("mark-all").disabled && !document.querySelector("#admin-notifications button")', "all read");
  assert.deepEqual(writes.map(({ endpoint, csrf }) => [endpoint, csrf]),
    [["/notifications/18/read", token], ["/notifications/read-all", token]]);
});

test("scan retry survives reload, a reversal needs a reason and packing is separate from list creation", { skip: !browser }, async () => {
  fixtureState({ dropScanResponse: true });
  await view(taskPage);
  assert.equal(await evaluate('document.getElementById("pack-task").disabled'), true);
  await submitScan(sku);
  await wait('!document.getElementById("retry-action").hidden && !document.getElementById("retry-action").disabled', "the pending scan");
  const first = writes[0].body;
  assert.match(first.requestId, /^[0-9a-f-]{36}$/);
  await view(taskPage);
  assert.equal(await evaluate('document.getElementById("scan-item-id").disabled'), true);
  await press("retry-action");
  await includes("scan-feedback", "Picked one unit.");
  await wait('!document.getElementById("scan-item-id").disabled', "the completed retry");
  assert.deepEqual(writes[1].body, first);
  assert.equal(state.picked, 1);
  await submitScan("WRONG-SKU");
  await includes("scan-feedback", "Check the product SKU.");
  await wait('!document.getElementById("record-scan").disabled', "the rejected scan to settle");
  await evaluate('document.querySelector("#task-items button").click()');
  await evaluate('document.getElementById("reverse-reason").value = "   "; document.getElementById("reverse-form").requestSubmit()');
  assert.equal(await evaluate('document.getElementById("reverse-dialog").open'), true);
  assert.equal(writes.length, 3);
  await evaluate('document.getElementById("reverse-reason").value = "Wrong shelf"; document.getElementById("reverse-reason").dispatchEvent(new Event("input")); document.getElementById("reverse-form").requestSubmit()');
  await includes("task-progress", "0 of 2 picked");
  assert.deepEqual({ ...writes[3].body, requestId: "" }, { pickedQuantity: 0, reason: "Wrong shelf", requestId: "" });
  for (let index = 0; index < 2; index++) {
    await wait('!document.getElementById("record-scan").disabled', "the next deliberate scan");
    await submitScan(sku);
    await includes("task-progress", (index + 1) + " of 2 picked");
  }
  assert.notEqual(writes[4].body.requestId, writes[5].body.requestId);
  await wait('!document.getElementById("pack-task").disabled', "packing to be enabled");
  await press("pack-task");
  await press("confirm-pack");
  await wait('!document.getElementById("create-pickup-list").disabled && !document.getElementById("create-pickup-list").hidden', "the separate Pickup List action");
  assert.equal(writes.some(entry => entry.endpoint === base + "/pickup-list"), false);
  await includes("package-code", reference + "-PACKAGE");
  await press("create-pickup-list");
  await includes("pickup-list-status", listQrCode);
  assert.equal(await evaluate('document.getElementById("pickup-list-qr").getAttribute("href")'),
    prefix + base + "/pickup-list/51/qr-code");
  assert.equal(writes.every(entry => entry.csrf === token), true);
});

test("packing and package labels work without Delivery, including responsive navigation", { skip: !browser }, async () => {
  fixtureState({ packed: true, picked: 2, deliveryEnabled: false });
  await harness.command("Emulation.setDeviceMetricsOverride", { width: 390, height: 820, deviceScaleFactor: 1, mobile: true });
  try {
    await view(taskPage);
    await includes("pickup-list-status", "unavailable");
    assert.equal(await evaluate('document.getElementById("create-pickup-list").hidden'), true);
    assert.equal(await evaluate('document.getElementById("package-qr").getAttribute("href")'), prefix + base + "/package/qr-code");
    assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth + 1'), true);
    await press("warehouse-open-menu");
    assert.equal(await evaluate('document.getElementById("warehouse-open-menu").getAttribute("aria-expanded")'), "true");
    await evaluate('document.getElementById("warehouse-close-menu").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))');
    assert.equal(await evaluate('document.activeElement.id'), "warehouse-open-menu");
  } finally {
    await harness.command("Emulation.clearDeviceMetricsOverride");
  }
});
