"""The changed Admin pages end to end on the live preview (port 18097), against the real backend.

    python tests/flows_live.py 1440 900
    python tests/flows_live.py 390 844

The preview must run (`scripts/Start-ChangesPreview.ps1`). Every run makes its own sample data with the Admin test tools and leaves it there. A cancelled
picking and a paid client order come from test accounts that do their own role's steps. The script prints each check and exits with 1 when one fails.
"""

import re
import sys
import traceback
from contextlib import ExitStack

from playwright.sync_api import expect, sync_playwright

import live

WIDTH, HEIGHT = int(sys.argv[1]), int(sys.argv[2])
PHONE = WIDTH < 768
REASON = "Checked with the client."
done, failed = 0, []


def check(name, ok, note=""):
    global done
    done += 1
    if not ok:
        failed.append(name)
    print(("  ok    " if ok else "  FAIL  ") + name + (f"  [{note}]" if note and not ok else ""))


def section(title, work):
    print(title)
    try:
        work()
    except Exception as error:
        check(f"{title}: {type(error).__name__}", False, str(error).split("\n")[0][:300])
        traceback.print_exc(limit=3)
        # A window left open would stop every later check.
        if page.locator("dialog[open]:modal").count():
            page.reload()


def settled():
    """The pages load their data without a new document, so wait until no answer has come for a moment."""
    count = -1
    while count != requests["done"] or requests["open"] > 0:
        count = requests["done"]
        page.wait_for_timeout(250)


def seen(thing):
    """True as soon as it shows: a locator, or a text anywhere on the page."""
    target = page.get_by_text(thing) if isinstance(thing, (str, re.Pattern)) else thing
    try:
        target.first.wait_for(timeout=6000)
        return True
    except Exception:
        return False


def go(route, title=None):
    page.goto(f"{live.BASE}/admin/redesign/index.html#/admin/{route}")
    settled()
    if title:
        page.get_by_role("heading", level=1, name=title).wait_for()


def order(reference):
    return live.order_id(api, reference)


def open_order(reference):
    go(f"orders/{order(reference)}", re.compile(reference))


def badge():
    return page.locator("h1 + *, h1").first.inner_text()


def window():
    return page.locator("dialog[open]:modal")


def toasts_have(text):
    """The toasts shown since the last window, also when one left meanwhile."""
    texts = " ".join(page.evaluate("window.seenToasts || []"))
    return bool(text.search(texts)) if isinstance(text, re.Pattern) else text in texts


def main_text():
    return page.locator("main").inner_text()


def set_status(reference, status, confirm, worker=None, reason=REASON):
    """The whole window: choose, read what changes, give the reason, confirm. Answers the sentences and what the order is then."""
    open_order(reference)
    page.get_by_role("button", name="Change status", exact=True).click()
    window().get_by_label("New status").select_option(status)
    window().locator("section li").first.wait_for()
    if worker is not None:
        window().get_by_label(re.compile("^(Delivery|Warehouse) Worker$")).select_option(index=worker)
        settled()
    expect(window().locator("section")).to_have_attribute("aria-busy", "false")
    effects = window().locator("section li").all_inner_texts()
    button = window().get_by_role("button", name=confirm, exact=True)
    blocked_before = button.is_disabled()
    window().get_by_label("Reason").fill(reason)
    expect(button).to_be_enabled()
    button.click()
    expect(window()).to_have_count(0)
    settled()
    return effects, api.get(f"/api/admin/orders/{order(reference)}"), blocked_before


def dashboard():
    go("dashboard", "Dashboard")
    text = main_text()
    for line in ("Picking failed", "Waiting for a Delivery Worker", "Return damaged", "Refunds not finished", "Packages on their way back"):
        check(f"Dashboard names “{line}”", line in text)
    counters = api.get("/api/admin/dashboard")
    wanted = counters["adminViewDashboardPickingFailedCount"]
    row = page.get_by_role("listitem").filter(has=page.get_by_role("link", name="Open orders whose picking failed"))
    check("Dashboard counts the failed pickings", str(wanted) in row.inner_text().split("\n"))
    route = page.get_by_role("link", name=re.compile(r"^(Awaiting Warehouse|Return damaged|Picking failed): \d+ orders?$"))
    visible = sum(route.nth(i).is_visible() for i in range(route.count()))
    check("The route has the three new statuses", visible == 3, str(visible))
    page.get_by_role("link", name="Open orders whose picking failed").click()
    page.get_by_role("heading", level=1, name="Warehouse cases").wait_for()
    check("“Open” leads to Warehouse cases", seen(page.get_by_role("heading", name="Picking failed")))


def menu():
    if PHONE:
        page.get_by_role("button", name="Menu", exact=True).click()
    c = api.get("/api/admin/menu-counters")
    count = {key.removeprefix("adminViewMenuCounter").removesuffix("Count"): value for key, value in c.items()}
    nav = page.get_by_role("navigation", name="Admin pages")
    warehouse, delivery = count["OpenShortageCase"] + count["PickingFailed"], count["ReturnDamaged"] + count["WaitingForDeliveryWorker"]
    check("Menu: Warehouse cases counts shortages and failed pickings", nav.get_by_role("link", name=f"Warehouse cases, {warehouse} waiting").count() == 1)
    check("Menu: Delivery cases counts damaged returns and waiting packages", nav.get_by_role("link", name=f"Delivery cases, {delivery} waiting").count() == 1)
    check("Menu: Notifications counts the unread ones", nav.get_by_role("link", name=f"Notifications, {count['UnreadNotification']} unread").count() == 1)
    if PHONE:
        page.get_by_role("button", name="Close menu").click()


def forwards():
    effects, now, blocked = set_status(sample["Ready for picking"], "SHIPPED", "Set to Shipped", worker=1)
    check("Forwards: the confirm button waits for a reason", blocked)
    check("Forwards: the order is Shipped", now["orderStatus"] == "SHIPPED")
    check("Forwards: the chosen Delivery Worker has the package", f"with {now['adminViewOrderPackage']['adminViewOrderPackageCurrentHandlerUsername']}" in " ".join(effects), str(effects))
    check("Forwards: the page shows the new status without a reload", "Shipped" in badge())
    check("Forwards: the toast names the result", toasts_have(f"Order {sample['Ready for picking']} is now Shipped."))
    text = main_text()
    check("Forwards: the timeline shows the change and its reason", "Status changed from Ready for picking to Shipped." in text and f"Reason: {REASON}" in text)
    check("Forwards: Package ID and Held by", "Package ID" in text and now["adminViewOrderPackage"]["adminViewOrderPackageCurrentHandlerUsername"] in text)


def backwards():
    effects, now, _ = set_status(sample["Delivered"], "READY_FOR_PICKING", "Set to Ready for picking")
    check("Backwards: the order is Ready for picking", now["orderStatus"] == "READY_FOR_PICKING")
    check("Backwards: the units are held again", any("held for this order" in e for e in effects), str(effects))
    steps = page.locator("ol li").filter(has_text="Delivered").filter(has_text="not reached yet")
    check("Backwards: the journey follows the status", steps.count() >= 1)
    check("Backwards: the package is gone from the page", "No package yet." in main_text())


def out_of_cancelled():
    effects, now, _ = set_status(sample["Cancelled"], "READY_FOR_PICKUP", "Set to Ready for pickup")
    check("Out of Cancelled: the order is Ready for pickup", now["orderStatus"] == "READY_FOR_PICKUP")
    check("Out of Cancelled: no money moves", any("recorded by an Admin" in e for e in effects), str(effects))
    check("Out of Cancelled: “Paid: recorded by an Admin”", "Paid: recorded by an Admin" in main_text())
    worker = now["adminViewOrderPackage"]["adminViewOrderPackageAssignedWorkerUsername"]
    check("Out of Cancelled: the assigned Delivery Worker shows", "Assigned Delivery Worker" in main_text() and worker in main_text())


def without_proof():
    set_status(sample["Out for delivery"], "DELIVERED", "Set to Delivered")
    check("Delivered by an Admin: “Set by an Admin, no proof”", page.get_by_text("Set by an Admin, no proof").count() == 1)


def refund_and_cancel():
    reference = sample["Picking failed"]
    open_order(reference)
    band = page.get_by_role("region", name="Picking failed")
    check("Picking failed: the band says why", "Items missing" in band.inner_text() and "missing" in band.inner_text())
    expect(page.get_by_text("Picking cancelled: Items missing.", exact=True)).to_be_visible()
    check("Sample order: the timeline records why picking was cancelled", True)
    band.get_by_role("button", name="Refund and cancel").click()
    expect(window().get_by_label("New status")).to_have_value("CANCELLED")
    window().get_by_text("The client is refunded HKD 65.00 in full.").wait_for()
    check("Refund and cancel: the window opens with Cancelled and the refund", True)
    window().get_by_label("Reason").fill("No stock left.")
    window().get_by_role("button", name="Refund and cancel", exact=True).click()
    expect(window()).to_have_count(0)
    settled()
    now = api.get(f"/api/admin/orders/{order(reference)}")
    check("Refund and cancel: cancelled, with a refund", now["orderStatus"] == "CANCELLED" and len(now["adminViewOrderRefundList"]) == 1)
    check("Refund and cancel: the toast names the refund", toasts_have(re.compile(r"is now Cancelled\. Refund \d+ was requested\.")))
    check("Refund and cancel: the band is gone", page.get_by_role("region", name="Picking failed").count() == 0)
    check("Refund and cancel: the broken items stay on the page", "Broken or missing items" in main_text())


def damaged_return():
    reference = sample["Return damaged"]
    go("delivery-cases?show=RETURN_DAMAGED", "Delivery cases")
    row = page.locator(f"#row-delivery-{order(reference)}")
    check("Delivery cases: a damaged return names its broken items", "broken" in row.inner_text())
    row.get_by_role("button", name=f"Refund and cancel: order {reference}").click()
    window().get_by_text("The client is refunded").wait_for()
    window().get_by_label("Reason").fill("The mug is broken.")
    window().get_by_role("button", name="Refund and cancel", exact=True).click()
    expect(window()).to_have_count(0)
    check("Delivery cases: the decided row keeps its place", "Cancelled" in row.inner_text())
    check("Delivery cases: the order is cancelled", api.get(f"/api/admin/orders/{order(reference)}")["orderStatus"] == "CANCELLED")
    expect(row.get_by_role("link")).to_be_focused()
    check("Delivery cases: the keyboard is back at its row", True)


def delivery_stages():
    go("delivery-cases", "Delivery cases")
    stages = page.get_by_role("group", name="Stage")
    for label, status in (("With the Delivery Worker", "Delivery failed"), ("Awaiting Warehouse", "Awaiting Warehouse"), ("Ready for redelivery", "Ready for redelivery")):
        stages.get_by_role("button", name=re.compile(f"^{label}")).click()
        settled()
        reference = sample[status]
        check(f"Delivery cases: the stage “{label}”", seen(page.locator("[id^=row-delivery]").get_by_role("link", name=reference)))
    text = main_text()
    check("Delivery cases: the request actions are gone", not any(word in text for word in ("Record request", "Approve redelivery", "Send reminder")))
    go("delivery-cases?show=NEEDS_DECISION", "Delivery cases")
    check("Delivery cases: an old address still opens the list", page.get_by_role("button", name=re.compile("^All")).get_attribute("aria-pressed") == "true")


def change_worker():
    reference = sample["Ready for redelivery"]
    before = api.get(f"/api/admin/orders/{order(reference)}")["adminViewOrderPackage"]
    open_order(reference)
    page.get_by_role("button", name="Change Delivery Worker").click()
    window().get_by_label("Delivery Worker").wait_for()
    window().get_by_label("Reason").fill("Another route today.")
    window().get_by_role("button", name="Change Delivery Worker").click()
    expect(window()).to_have_count(0)
    settled()
    after = api.get(f"/api/admin/orders/{order(reference)}")["adminViewOrderPackage"]
    name = "adminViewOrderPackageAssignedWorkerUsername"
    check("Change Delivery Worker: another worker is assigned", after[name] != before[name])
    text = main_text()
    check("Change Delivery Worker: the page and its timeline show it", f"Delivery Worker changed from {before[name]} to {after[name]}." in text)


def changed_meanwhile():
    """Another Admin changes the order while the window is open."""
    reference = sample["Awaiting payment"]
    open_order(reference)
    page.get_by_role("button", name="Change status", exact=True).click()
    window().get_by_label("New status").select_option("READY_FOR_PICKING")
    window().locator("section li").first.wait_for()
    window().get_by_label("Reason").fill(REASON)
    api.post(f"/api/admin/orders/{order(reference)}/status", {
        "adminChangeOrderStatusNewStatus": "READY_FOR_PICKUP", "adminChangeOrderStatusExpectedStatus": "AWAITING_PAYMENT",
        "adminChangeOrderStatusWorkerUserID": None, "adminChangeOrderStatusReason": "Another Admin was faster."})
    window().get_by_role("button", name="Set to Ready for picking").click()
    window().get_by_text("This order is now Ready for pickup. Check it and try again.").wait_for()
    expect(window().locator("p").first).to_contain_text("Ready for pickup")
    check("Changed meanwhile: the refusal says what the order is now", True)
    check("Changed meanwhile: the typed reason stays", window().get_by_label("Reason").input_value() == REASON)
    expect(window().get_by_role("button", name="Set to Ready for picking")).to_be_enabled()
    window().get_by_role("button", name="Set to Ready for picking").click()
    expect(window()).to_have_count(0)
    check("Changed meanwhile: the second try works", api.get(f"/api/admin/orders/{order(reference)}")["orderStatus"] == "READY_FOR_PICKING")


def statuses():
    open_order(sample["Ready for pickup"])
    page.get_by_role("button", name="Change status", exact=True).click()
    window().locator("optgroup").first.wait_for(state="attached")
    groups = window().locator("optgroup").evaluate_all("(list) => list.map((g) => g.label)")
    check("The statuses stand in four groups", groups == ["Payment", "Warehouse", "Delivery", "Finished"], str(groups))
    count = window().locator("optgroup option").count()
    check("Twelve other statuses are offered", count == 12, str(count))
    window().get_by_role("button", name="Close").click()
    expect(page.locator("#changeStatus")).to_be_focused()
    check("The keyboard is back at “Change status”", True)


def orders():
    go("orders", "Orders")
    options = page.get_by_label("Order status").locator("option").all_inner_texts()
    check("Orders: thirteen statuses in the filter", len(options) == 14 and "Awaiting Warehouse" in options and "Picking failed" in options)
    package = api.get(f"/api/admin/orders/{order(sample['Shipped'])}")["adminViewOrderPackage"]
    page.get_by_role("searchbox").fill(str(package["packageID"]))
    page.get_by_role("link", name=sample["Shipped"]).wait_for()
    text = main_text()
    check("Orders: the package ID finds its order", sample["Shipped"] in text)
    check("Orders: the Delivery Worker column", "Delivery Worker" in text and package["adminViewOrderPackageCurrentHandlerUsername"] in text)
    reference = live.picked_order(api, warehouse_name)
    live.cancel_picking(warehouse_api, reference)
    go(f"orders?q={reference}", "Orders")
    check("Orders: a failed picking “Needs you”", seen("Needs you"))
    sample["Cancelled by a worker"] = reference


def notifications():
    reference = sample["Cancelled by a worker"]
    go("notifications", "Notifications")
    notice = page.get_by_role("listitem").filter(has_text=f"Picking failed for {reference}: refund and cancel.")
    unread = notice.get_by_text("New", exact=True)
    open_notice = notice.get_by_role("link", name=f"Open order {reference}")
    expect(unread).to_be_visible()
    check("Notifications: the failed picking is told", True)
    open_notice.click()
    page.get_by_role("heading", level=1, name=re.compile(reference)).wait_for()
    settled()
    text = main_text()
    check("Notifications: its order shows who cancelled picking", warehouse_name in text and "Picking cancelled: Items missing." in text)
    page.get_by_role("link", name="Back to notifications").click()
    page.get_by_role("heading", level=1, name="Notifications").wait_for()
    expect(open_notice).to_be_visible()
    expect(unread).to_have_count(0)
    check("Notifications: opening the order marked it as read", True)
    page.get_by_role("button", name="Mark all as read").click()
    expect(page.get_by_text("No unread notification.")).to_be_visible()
    check("Notifications: mark all as read", api.get("/api/admin/menu-counters")["adminViewMenuCounterUnreadNotificationCount"] == 0)


def no_delivery_worker():
    """Every Delivery Worker is switched off for a moment with the test tool, so a packed order has to wait."""
    reference = sample["Picking"]
    workers = [w["username"] for w in api.get("/api/admin/held-packages/worker-workload")["adminViewDeliveryWorkerWorkloadRowList"]]

    def switch(username, status):
        api.tool("user-status", {"adminTemporarySetUserStatusUsername": username, "adminTemporarySetUserStatusAccountStatus": status})

    with ExitStack() as restore_workers:
        for username in workers:
            switch(username, "INACTIVE")
            restore_workers.callback(switch, username, "ACTIVE")
        open_order(reference)
        page.get_by_role("button", name="Change status", exact=True).click()
        option = window().locator("option[value=SHIPPED]")
        expect(option).to_have_text("Shipped: no Delivery Worker is active")
        check("A status without an active worker cannot be chosen, and says why", option.is_disabled())
        window().get_by_role("button", name="Close").click()
        effects, _, _ = set_status(reference, "READY_FOR_PICKUP", "Set to Ready for pickup")
        check("Without a Delivery Worker the package waits", any("waits for a Delivery Worker" in e for e in effects), str(effects))
        check("The order page says so first", seen(page.get_by_role("region", name=re.compile(r"^Package \d+ waits for a Delivery Worker$"))))
        go("delivery-cases", "Delivery cases")
        check("Delivery cases leads to the Delivery Workers", seen("No Delivery Worker is active.") and page.get_by_role("link", name="Open Delivery Workers").is_visible())
    package = api.get(f"/api/admin/orders/{order(reference)}")["adminViewOrderPackage"]["packageID"]
    page.reload()
    settled()
    assign = page.get_by_role("button", name=f"Assign Delivery Worker to package {package}", exact=True)
    assign.click()
    window().get_by_label("Delivery Worker").wait_for()
    window().get_by_label("Reason").fill("Free this morning.")
    window().get_by_role("button", name="Assign Delivery Worker").click()
    expect(window()).to_have_count(0)
    settled()
    check("The Admin assigns the waiting package", api.get(f"/api/admin/orders/{order(reference)}")["adminViewOrderPackage"]["assignedDeliveryUserID"] is not None)
    expect(assign).to_have_count(0)
    check("The assigned package is gone from the waiting list", True)


def pick_again():
    reference = sample["Cancelled by a worker"]
    go("warehouse-cases", "Warehouse cases")
    row = page.locator(f"#row-failed-{order(reference)}")
    check("Warehouse cases: a failed picking says what is missing", "missing" in row.inner_text() and warehouse_name in row.inner_text())
    row.get_by_role("button", name=f"Pick again: order {reference}").click()
    expect(window().get_by_label("New status")).to_have_value("READY_FOR_PICKING")
    window().locator("section li").first.wait_for()
    window().get_by_label("Reason").fill("New stock arrived.")
    window().get_by_role("button", name="Set to Ready for picking").click()
    expect(window()).to_have_count(0)
    check("Warehouse cases: the decided row keeps its place", "Ready for picking" in row.inner_text())
    task = warehouse_api.get(f"/api/warehouse/orders/{reference}/picking-task")
    check("The Warehouse can pick the order again", task["taskStatus"] == "PENDING" and all(line["pickedQuantity"] == 0 for line in task["lineList"]), str(task["taskStatus"]))


def stopped_shortage():
    """A shortage case of an order whose picking failed: no waiting for a restock."""
    reference = live.picked_order(api, warehouse_name)
    api.tool("shortage-report", {"adminTemporaryCreateShortageReportOrderStatus": "PICKING", "adminTemporaryCreateShortageReportMissingQuantity": 1,
                                 "adminTemporaryCreateShortageReportOrderReference": reference})
    live.cancel_picking(warehouse_api, reference)
    go("warehouse-cases?caseStatus=OPEN", "Warehouse cases")
    button = page.get_by_role("button", name=f"Wait for restock for order {reference}")
    check("A shortage case of a failed picking cannot wait, and says why", button.get_attribute("aria-disabled") == "true" and seen("Decide the failed picking first."))


def users_logs_tools():
    message = api.tool("worker-with-active-work")
    driver = re.search(r"Delivery Worker: (\S+?)\.", message).group(1)
    go(f"users?q={driver}", "Users")
    page.get_by_role("button", name=f"Actions for {driver}").click()
    page.get_by_role("button", name="Ban", exact=True).click()
    window().get_by_text(re.compile(r"1 package to collect \(TEST-\d+\) moves to another Delivery Worker\.")).wait_for()
    check("Users: the window names the packages that move", True)
    window().get_by_role("button", name="Cancel").click()
    go("logs?action=ORDER_STATUS_CHANGED", "Logs")
    check("Logs: the new action is in the filter and its rows show", page.get_by_label("Action").input_value() == "ORDER_STATUS_CHANGED" and "Order status changed" in main_text())
    go("test-tools", "Test tools")
    card = page.get_by_role("region", name="Create failed delivery case")
    card.get_by_label("Failures").fill("2")
    card.get_by_label("Stage").select_option("AWAITING_WAREHOUSE")
    card.get_by_role("button", name="Create failed delivery case").click()
    made = card.get_by_text(re.compile(r"Created failed delivery case for order TEST-\d+\."))
    made.wait_for()
    reference = re.search(r"TEST-\d+", made.inner_text()).group()
    check("Test tools: a failed delivery in a chosen stage", api.get(f"/api/admin/orders/{order(reference)}")["orderStatus"] == "AWAITING_WAREHOUSE")
    go("delivery-cases?show=FLAGGED", "Delivery cases")
    check("Delivery cases: it is under “Failed twice or more”", seen(page.get_by_role("link", name=reference)))


def long_reference():
    _, client_api = live.person(api, "CLIENT")
    reference = live.client_order(client_api)
    assert len(reference) == 40
    go(f"orders?q={reference}", "Orders")
    page.get_by_role("link", name=reference).click()
    page.get_by_role("heading", level=1, name=re.compile(reference)).wait_for()
    sizes = [(WIDTH, HEIGHT)]
    if PHONE:
        sizes.extend(size for size in [(375, 812), (320, 720)] if size[0] != WIDTH)

    for width, height in sizes:
        page.set_viewport_size({"width": width, "height": height})
        page.evaluate("document.fonts.ready")
        header = page.locator("header").first
        expect(header.get_by_text("Test mode", exact=True)).to_be_visible()
        logout_fits = header.get_by_role("button", name="Log out", exact=True).evaluate("""button => {
            const label = document.createRange();
            label.selectNodeContents(button.querySelector('span'));
            const lines = [...label.getClientRects()].filter(box => box.width > 0);
            const right = button.getBoundingClientRect().right;
            return lines.length === 1 && lines[0].right <= right && right <= document.documentElement.clientWidth;
        }""")
        page.get_by_role("button", name="Change status", exact=True).click()
        expect(window().get_by_role("heading", level=2)).to_contain_text(reference)
        window().get_by_label("New status").select_option("SHIPPED")
        expect(window().locator("section")).to_have_attribute("aria-busy", "false")
        wide = page.evaluate("""() => [document.documentElement, ...document.querySelectorAll('dialog[open] > div, dialog[open] > div > div')]
            .some(e => e.scrollWidth > e.clientWidth + 1)""")
        check(f"The 40-character reference and single-line Log out fit at {width} px", logout_fits and not wide)
        window().get_by_role("button", name="Close").click()


with sync_playwright() as p:
    api = live.admin()
    sample = live.sample_orders(api)
    warehouse_name, warehouse_api = live.person(api, "WAREHOUSE_WORKER")
    # One failed picking is told before the tour starts, so the menu has something to count.
    live.cancel_picking(warehouse_api, live.picked_order(api, warehouse_name))
    browser = p.chromium.launch()
    page = browser.new_context(viewport={"width": WIDTH, "height": HEIGHT}, is_mobile=PHONE, has_touch=PHONE).new_page()
    page.set_default_timeout(10_000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" and "409" not in m.text else None)
    requests = {"open": 0, "done": 0}

    def count(change):
        def handler(request):
            if "/api/" in request.url:
                requests["open"] += change
                requests["done"] += change < 0
        return handler

    page.on("request", count(1))
    page.on("requestfinished", count(-1))
    page.on("requestfailed", count(-1))
    page.add_init_script("""document.addEventListener('DOMContentLoaded', () => new MutationObserver((changes) => {
        for (const change of changes) for (const node of change.addedNodes)
            if (node.nodeType === 1 && node.getAttribute('role') === 'status' && node.closest('[aria-live]')) (window.seenToasts ||= []).push(node.textContent);
    }).observe(document.body, { childList: true, subtree: true }));""")
    live.log_in(page)
    for title, work in (
        ("Dashboard", dashboard), ("Menu", menu), ("Change status: forwards", forwards), ("Change status: backwards", backwards),
        ("Change status: out of Cancelled", out_of_cancelled), ("Change status: Delivered without a proof", without_proof),
        ("Refund and cancel", refund_and_cancel), ("Damaged return", damaged_return), ("Delivery cases", delivery_stages),
        ("Change Delivery Worker", change_worker), ("No Delivery Worker is active", no_delivery_worker), ("Changed meanwhile", changed_meanwhile),
        ("The choice of statuses", statuses), ("Orders", orders), ("Notifications", notifications), ("Pick again", pick_again), ("A stopped shortage case", stopped_shortage),
        ("Users, Logs, Test tools", users_logs_tools), ("A long reference", long_reference),
    ):
        section(title, work)
    check("No error in the console", not errors, "; ".join(errors)[:300])
    browser.close()

print(f"{done - len(failed)} of {done} checks passed at {WIDTH} px.")
for name in failed:
    print("FAILED:", name)
sys.exit(1 if failed else 0)
