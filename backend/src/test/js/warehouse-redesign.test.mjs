import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { browser, startBrowser, until } from "./client-browser-harness.mjs";
import { createWarehouseFixture, deliveryWorker, message, packageID, reference, sku, taskPath, token } from "./warehouse-browser-fixture.mjs";

const staged = new URL("../../../../WholeSystemUI/.spring-preview/", import.meta.url);
const entry = "/warehouse/redesign/index.html";
const task = `${entry}#/warehouse/tasks/${reference}`;
const ready = `${entry}#/warehouse/ready-for-pickup`;
const skip = !browser ? "Chrome or Edge is required" : !existsSync(new URL(`.${entry}`, staged))
  ? "Run npm run build:preview:warehouse --prefix WholeSystemUI first" : false;
const fixture = createWarehouseFixture();
let harness;

const evaluate = expression => harness.evaluate(expression);
const wait = (expression, label) => until(() => evaluate(expression), label);
const open = path => harness.command("Page.navigate", { url: harness.origin + path });
const containsText = text => `document.body?.innerText.includes(${JSON.stringify(text)})`;
const show = text => wait(containsText(text), text);
const scanField = 'input[name="scanned-code"]';
const findButton = (label, group = "body") =>
  `Array.from(document.querySelectorAll(${JSON.stringify(`${group} button`)})).find(button => button.textContent.trim() === ${JSON.stringify(label)})`;
const buttonIsReady = (label, group) =>
  `(() => {
    const button = ${findButton(label, group)};
    return Boolean(button && !button.disabled && button.getAttribute("aria-disabled") !== "true");
  })()`;

async function press(label, group) {
  await wait(buttonIsReady(label, group), `${label} is ready`);
  await evaluate(`(${findButton(label, group)}).click()`);
}

async function setField(selector, value) {
  await evaluate(`{
    const field = document.querySelector(${JSON.stringify(selector)});
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value").set.call(field, ${JSON.stringify(value)});
    field.dispatchEvent(new Event("input", { bubbles: true }));
  }`);
}

async function scan(value) {
  await wait(`document.querySelector(${JSON.stringify(scanField)})?.readOnly === false`, "scanning is ready");
  await setField(scanField, value);
  await evaluate(`document.querySelector(${JSON.stringify(scanField)}).form.requestSubmit()`);
}

async function reset(overrides = {}) {
  await harness.command("Page.navigate", { url: "about:blank" });
  return fixture.reset(overrides);
}

before(async () => {
  if (skip) return;
  fixture.reset();
  harness = await startBrowser(fixture.respond, undefined, [fileURLToPath(staged)]);
});
after(async () => { await harness?.close(); });

test("the preview checks the shared role and session before loading Warehouse data", { skip }, async () => {
  for (const [options, expected] of [
    [{ loggedIn: false }, "/shared/shared-login.html"],
    [{ forced: true }, "/shared/shared-change-password.html"],
    [{ role: "CLIENT" }, "/shared/shared-welcome.html?sharedShowWelcomeNotice=ACCESS_DENIED"],
    [{ revoked: true }, "/shared/shared-login.html"],
  ]) {
    const { reads } = await reset(options);
    await open(`${entry}#/warehouse/available`);
    await wait(`(location.pathname + location.search).startsWith(${JSON.stringify(expected)})`, expected);
    assert.deepEqual(reads, []);
  }
});

test("the six staging redirects preserve routes and text filters", { skip }, async () => {
  await reset();
  for (const [oldPage, route] of [
    ["available-orders.html", "available"],
    ["my-orders.html", "tasks"],
    [`picking-task.html?order=${reference}`, `tasks/${reference}`],
    ["notifications.html", "notifications"],
    [`order-history.html?order=${reference}`, `history?q=${reference}`],
    ["scan-log.html", "scan-log"],
  ]) {
    await open(`/warehouse/warehouse-${oldPage}`);
    await wait(`(location.pathname + location.hash) === ${JSON.stringify(`${entry}#/warehouse/${route}`)}`, route);
  }
  await open(`${entry}#/warehouse/test-tools`);
  await show("Page not found");
});

test("a dropped scan replays after reload, reversal validates, and packing waits for confirmation", { skip }, async () => {
  const { state, writes, reads } = await reset({ dropScanResponse: true });
  await open(task);
  await scan(sku.toLowerCase());
  await show("The answer did not arrive");
  const first = writes[0].body;
  assert.equal(first.scannedIdentifier, sku);
  assert.match(first.requestId, /^[0-9a-f-]{36}$/);
  assert.equal(state.picked, 1);

  await harness.command("Page.reload");
  await show("Retry the last change first");
  const beforeRetry = reads.filter(path => path === "/summary").length;
  await press("Retry the same scan");
  await show("Picked 1 unit of");
  await until(() => reads.filter(path => path === "/summary").length > beforeRetry, "summary refreshed after retry");
  assert.deepEqual(writes[1].body, first);
  assert.equal(state.picked, 1);

  const reverse = 'button[aria-label^="Reverse pick"]';
  await wait(`Boolean(document.querySelector(${JSON.stringify(reverse)}))
    && document.querySelector(${JSON.stringify(reverse)}).getAttribute("aria-disabled") !== "true"`, "reverse pick available");
  await evaluate(`document.querySelector(${JSON.stringify(reverse)}).click()`);
  await show(`Reverse picks of ${sku}`);
  await setField("dialog[open] textarea", "bad");
  assert.equal(await evaluate(buttonIsReady("Reverse 1 pick", "dialog[open]")), false);
  await setField("dialog[open] textarea", "Wrong shelf");
  await press("Reverse 1 pick", "dialog[open]");
  await until(() => writes.find(write => write.endpoint === `${taskPath}/items/42/picked-quantity`), "reversal request");
  assert.equal(writes.at(-1).body.pickedQuantity, 0);
  assert.equal(writes.at(-1).body.reason, "Wrong shelf");

  await scan(sku);
  await show("1 of 2 picked");
  await scan(sku);
  await show("All units picked: confirm packing next");
  assert.equal(state.packed, false);
  await press("Confirm packing");
  await show(`Confirm packing of order ${reference}?`);
  assert.equal(state.packed, false);
  await press("Confirm packing", "dialog[open]");
  await show(`${deliveryWorker} collects the package.`);
  await show(packageID);
  assert.equal(writes.find(write => write.endpoint === `${taskPath}/confirm-packing`).body, null);
  assert.equal(writes.at(-1).endpoint, `${taskPath}/confirm-packing`);
  await open(ready);
  const packageLink = `a[aria-label=${JSON.stringify(`Package ${packageID} of order ${reference}`)}]`;
  const linkedPackage = `document.querySelector(${JSON.stringify(packageLink)})`;
  await wait(`Boolean(${linkedPackage})`, "the assigned package on Ready for pickup");
  await show(deliveryWorker);
  await evaluate(`${linkedPackage}.click()`);
  await wait(`location.hash.endsWith(${JSON.stringify(`/ready-for-pickup/${reference}`)})`, "the package detail route");
  await show(`${deliveryWorker} collects the package.`);
  assert.ok(reads.filter(path => path === "/summary").length > 1);
  assert.ok(reads.filter(path => path === "/activity").length > 1);
  assert.ok(writes.every(write => write.csrf === token));
});

test("a pending scan from the legacy entry keeps its original text and request ID", { skip }, async () => {
  const { writes } = await reset();
  await open(task);
  await show("Nobody has started it yet.");
  const key = `lms-warehouse-pending:${JSON.stringify(["warehouse-fixture", reference])}`;
  const body = { scannedIdentifier: ` ${sku.toLowerCase()} `, requestId: "a0f73067-aabd-41db-9984-bd6e2484d278" };
  await evaluate(`sessionStorage.setItem(${JSON.stringify(key)}, ${JSON.stringify(JSON.stringify({ kind: "scan", body }))})`);
  await harness.command("Page.reload");
  await press("Retry the same scan");
  await until(() => writes.length === 1, "legacy scan replay request");
  assert.deepEqual(writes[0].body, body);
  await wait(`sessionStorage.getItem(${JSON.stringify(key)}) === null`, "legacy scan can be cleared");
});

test("the scan log masks an unknown scanned value and notices are read with CSRF", { skip }, async () => {
  const { writes } = await reset();
  const privateScan = "12 Example Street";
  await open(task);
  await scan(privateScan);
  await show("[unknown code] is not a product code");
  assert.equal(await evaluate(containsText(privateScan)), false);
  await open(`${entry}#/warehouse/scan-log`);
  await show("[unknown code]");
  assert.equal(await evaluate(containsText(privateScan)), false);

  await open(`${entry}#/warehouse/notifications`);
  await show("Task assigned to you");
  await show(message);
  assert.equal(await evaluate('Boolean(document.querySelector("img[src=x]")) || Boolean(window.warehouseInjected)'), false);
  await press("Mark as read");
  await show("1 unread notification.");
  await press("Mark all as read");
  await show("No unread notification.");
  assert.deepEqual(writes.slice(-2).map(({ endpoint, csrf }) => [endpoint, csrf]),
    [["/notifications/18/read", token], ["/notifications/read-all", token]]);
});

test("the full order reference and package label fit a phone before a worker is assigned", { skip }, async () => {
  const { writes } = await reset({ packed: true, picked: 2, assignedDeliveryWorker: null });
  await harness.command("Emulation.setDeviceMetricsOverride", { width: 375, height: 812, deviceScaleFactor: 1, mobile: true });
  try {
    await open(task);
    await show("Waiting for a Delivery Worker");
    await show(reference);
    await show(packageID);
    await wait(`Boolean(${findButton("Print label")})`, "the print label control");
    assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), true);
    assert.deepEqual(writes, []);
  } finally {
    await harness.command("Emulation.clearDeviceMetricsOverride");
  }
});

test("a failed ready-packages read can be retried", { skip }, async () => {
  const { state, writes } = await reset({ packed: true, picked: 2, readyReadFailed: true });
  await open(ready);
  await show("Ready packages unavailable.");
  state.readyReadFailed = false;
  await press("Load again");
  await show(packageID);
  await show(deliveryWorker);
  assert.deepEqual(writes, []);
});

test("an order owned by another worker is refused and a shortage leaves only the generic notice", { skip }, async () => {
  await reset({ otherWorker: true });
  await open(task);
  await show("This order is being picked by another worker.");
  assert.equal(await evaluate(`document.querySelector(${JSON.stringify(scanField)}) === null`), true);

  const { writes } = await reset({ picked: 2, assigned: true, hasOpenShortage: true });
  await open(task);
  await show("A shortage case of this order waits for an Admin.");
  assert.equal(await evaluate(containsText("Resolve after restock")), false);
  assert.equal(await evaluate(buttonIsReady("Report shortage")), false);
  assert.equal(await evaluate(buttonIsReady("Confirm packing")), false);
  assert.deepEqual(writes, []);
});
