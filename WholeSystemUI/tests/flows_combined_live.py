"""Browser acceptance for the seven Changes Preview paths.

Run from the preview checkout with the preview running:
python WholeSystemUI/tests/flows_combined_live.py [path-number ...]
"""

import json
import re
import secrets
import sys
import traceback
from contextlib import ExitStack
from pathlib import Path

from playwright.sync_api import TimeoutError as PlaywrightTimeout, expect, sync_playwright

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "frontend/tests"))
import live

ORIGIN = live.BASE
OUTPUT = ROOT / "WholeSystemUI/test-output/changes-live"
REASON = "Changes Preview acceptance check."
ASSIGNED = "adminViewOrderPackageAssignedWorkerUsername"

PATHS = {
    1: "Order, test payment, picking, packing, collection and delivery",
    2: "Failed delivery, hand-back, updated details and successful redelivery",
    3: "Damaged return, cancellation and confirmed refund",
    4: "Picking cancellation with damaged units before and after packing",
    5: "Restock, count below reserved stock and record breakage",
    6: "Warehouse packing history through open and terminal statuses",
    7: "Admin status overrides, reopening and delivery-worker reassignment",
}


def get(page, path):
    result = page.request.get(ORIGIN + path)
    assert result.ok, f"{path}: HTTP {result.status}"
    return result.json()


def go(page, role, route, heading=None):
    url = f"{ORIGIN}/{role}/redesign/index.html#/{role}/{route}"
    if page.url == url:
        page.reload()
    else:
        page.goto(url)
    if heading:
        expect(page.get_by_role("heading", name=heading, level=1)).to_be_visible()


def dialog(page):
    return page.get_by_role("dialog")


def button(page, label):
    return page.get_by_role("button", name=label, exact=True)


def confirm(page, label):
    button(page, label).click()
    button(dialog(page), label).click()
    expect(dialog(page)).to_have_count(0)


def scan(page, label, code):
    field = page.get_by_label(label, exact=True)
    field.fill(str(code))
    field.press("Enter")


def browser_sign_in(page, username, password, role):
    page.goto(ORIGIN + "/shared/shared-login.html")
    page.get_by_label("Username").fill(username)
    page.locator("input[type=password]").first.fill(password)
    button(page, "Log in").click()
    start = "dashboard" if role == "admin" else "overview"
    page.wait_for_url(f"{ORIGIN}/{role}/redesign/index.html#/{role}/{start}")
    assert get(page, "/api/shared/session")["username"] == username
    assert any(cookie["name"] == "LMS_CHANGES_PREVIEW_SESSION" for cookie in page.context.cookies())


class Preview:
    def __init__(self, browser, contexts):
        self.api = live.admin()
        self.run_id = secrets.token_hex(4)
        self.pages = []
        self.errors = []
        self.references = {}
        self.admin = self.sign_in(browser, contexts, live.admin_name(), live.admin_password(), "admin")
        self.client, _ = self.new_user(browser, contexts, "CLIENT", "client", "client", phone=True)
        self.warehouse, _ = self.new_user(browser, contexts, "WAREHOUSE_WORKER", "warehouse", "picker")
        self.reader, _ = self.new_user(browser, contexts, "WAREHOUSE_WORKER", "warehouse", "reader", phone=True)
        self.drivers = {}
        for key in ("driver_a", "driver_b"):
            page, name = self.new_user(browser, contexts, "DELIVERY_WORKER", "delivery", key, phone=True)
            self.drivers[name] = page

    def sign_in(self, browser, contexts, username, password, role, phone=False):
        width, height = (390, 844) if phone else (1440, 900)
        context = contexts.enter_context(browser.new_context(viewport={"width": width, "height": height},
                                                             is_mobile=phone, has_touch=phone, reduced_motion="reduce"))
        page = context.new_page()
        page.set_default_timeout(8000)
        page.on("pageerror", lambda error: self.errors.append(f"{role}: {error}"))
        browser_sign_in(page, username, password, role)
        self.pages.append((username, page))
        return page

    def new_user(self, browser, contexts, role, ui_role, suffix, phone=False):
        username = f"changes_{suffix}_{self.run_id}"
        result = self.api.post("/api/admin/users", {
            "adminCreateUserUsername": username, "adminCreateUserRole": role,
        })
        temporary = result["adminCreateUserTemporaryPassword"]
        password = "Lm7-" + secrets.token_urlsafe(16)
        live.Api().log_in(username, temporary).change_password(temporary, password)
        return self.sign_in(browser, contexts, username, password, ui_role, phone), username

    def product(self, suffix, units=10):
        sku, name = f"CHG-{self.run_id}-{suffix}".upper(), f"Changes Preview sample {self.run_id} {suffix}"
        self.api.post("/api/admin/products", {
            "adminCreateProductSKU": sku, "adminCreateProductName": name,
            "adminCreateProductCurrentPrice": "40.00", "adminCreateProductLowStockThreshold": "1",
            "adminCreateProductListingStatus": "ACTIVE",
        })
        self.api.tool("product-stock", {
            "adminTemporarySetProductStockSKU": sku, "adminTemporarySetProductStockPhysicalStock": units,
            "adminTemporarySetProductStockReservedStock": 0,
        })
        return sku, name

    def place(self, product):
        page = self.client
        go(page, "client", "place-order", "Place an order")
        page.get_by_label("Search products").fill(product)
        button(page, "Search").click()
        page.get_by_label("Quantity of " + product).fill("2")
        page.get_by_label("Recipient name").fill("Test Recipient")
        page.get_by_label("Contact phone").fill("55501234")
        page.get_by_label("Full delivery address").fill("Test delivery address 1")
        with page.expect_response(lambda r: r.url == ORIGIN + "/api/client/orders" and r.request.method == "POST") as response:
            button(page, "Place order").click()
        assert response.value.ok, response.value.text()
        order = response.value.json()
        ref = order["orderReference"]
        assert re.fullmatch(r"ORD-[a-f0-9-]{36}", ref)
        assert order["orderStatus"] == "AWAITING_PAYMENT"
        self.references[ref] = product
        expect(page.get_by_role("heading", name=f"Order {ref} is placed")).to_be_visible()
        self.fit(page, ref)
        self.pay(ref)
        return ref

    def pay(self, ref):
        go(self.client, "client", f"orders/{ref}/pay")
        self.client.get_by_role("button", name=re.compile(r"^Pay ")).click()
        expect(dialog(self.client).get_by_text("No real money moves.", exact=False)).to_be_visible()
        button(dialog(self.client), "Pay with a test card").click()
        expect(self.client.get_by_role("heading", name=f"Order {ref} is paid")).to_be_visible()
        assert get(self.client, f"/api/client/orders/{ref}")["orderStatus"] == "READY_FOR_PICKING"

    def admin_order(self, ref, status):
        go(self.admin, "admin", f"orders?q={ref}", "Orders")
        self.admin.get_by_role("link", name=ref, exact=True).filter(visible=True).click()
        expect(self.admin.get_by_role("heading", name=re.compile(ref), level=1)).to_contain_text(status)
        return self.order(ref)

    def order(self, ref):
        return self.api.get(f"/api/admin/orders/{live.order_id(self.api, ref)}")

    def stock(self, sku, physical, reserved):
        rows = get(self.warehouse, "/api/warehouse/stock")["productRowList"]
        row = next(row for row in rows if row["sku"] == sku)
        assert (row["physicalStock"], row["reservedStock"]) == (physical, reserved), row
        return row

    def stock_page(self, sku):
        go(self.warehouse, "warehouse", f"stock/{sku}")
        expect(self.warehouse.get_by_role("heading", name="Stock history")).to_be_visible()
        return self.warehouse

    def picking(self, ref, sku, count=2):
        page = self.warehouse
        go(page, "warehouse", "available", "Available orders")
        link = page.get_by_role("link", name=f"Start picking order {ref}")
        try:
            link.click(timeout=2500)
        except PlaywrightTimeout:
            # The queue shows the oldest orders first, so an existing preview can have more pages.
            go(page, "warehouse", f"tasks/{ref}")
        for _ in range(count):
            with page.expect_response(lambda r: r.url.endswith("/picking-task/scans")) as response:
                scan(page, "Product code", sku)
            assert response.value.ok and response.value.json()["result"] == "ACCEPTED", response.value.text()
        return page

    def pack(self, ref, sku):
        page = self.picking(ref, sku)
        confirm(page, "Confirm packing")
        expect(page.get_by_text("Package ID", exact=True)).to_be_visible()
        package = self.admin_order(ref, "Ready for pickup")["adminViewOrderPackage"]
        order_page = self.admin.locator("main")
        expect(order_page.get_by_text("Package ID", exact=True)).to_be_visible()
        delivery = order_page.get_by_role("region", name="Delivery", exact=True)
        package_id = delivery.locator("dt", has_text=re.compile(r"^Package ID$")).locator("xpath=following-sibling::dd[1]")
        expect(package_id).to_have_text(str(package["packageID"]))
        worker = delivery.locator("dt", has_text=re.compile(r"^Assigned Delivery Worker$")).locator("xpath=following-sibling::dd[1]")
        expect(worker).to_contain_text(package[ASSIGNED])
        return package

    def change_worker(self, ref, status, username):
        self.admin_order(ref, status)
        button(self.admin, "Change Delivery Worker").click()
        picker = dialog(self.admin).get_by_label("Delivery Worker")
        option = picker.locator("option").filter(has_text=re.compile(rf"^{re.escape(username)} \("))
        option.wait_for(state="attached")
        picker.select_option(value=option.get_attribute("value"))
        dialog(self.admin).get_by_label("Reason").fill(REASON)
        button(dialog(self.admin), "Change Delivery Worker").click()
        expect(dialog(self.admin)).to_have_count(0)
        updated = self.order(ref)["adminViewOrderPackage"]
        assert updated[ASSIGNED] == username, updated
        return updated

    def use_driver(self, ref, package, status):
        username = package[ASSIGNED]
        if username not in self.drivers:
            username = next(iter(self.drivers))
            self.change_worker(ref, status, username)
        return self.drivers[username], username

    def collect(self, ref, package, status="Ready for pickup"):
        page, username = self.use_driver(ref, package, status)
        package_id = package["packageID"]
        go(page, "delivery", "collect", "Collect")
        cards = page.locator("section[aria-labelledby=packagesTitle]")
        expect(cards.get_by_role("link", name=re.compile(rf" in package {package_id}$"))).to_be_visible()
        self.fit(page, ref)
        with page.expect_response(lambda r: r.request.method == "POST" and r.url.endswith("/packages/collect")) as response:
            scan(page, "Package ID or QR", package_id)
        assert response.value.ok, response.value.text()
        self.delivery_detail(page, ref)
        expect(button(page, "Start delivery")).to_be_visible()
        return page, username

    def delivery_detail(self, page, ref):
        go(page, "delivery", f"deliveries/{ref}")
        expect(page.locator("main").get_by_text(ref, exact=False).filter(visible=True).first).to_be_visible()

    def start(self, page):
        confirm(page, "Start delivery")
        page.get_by_role("link", name="Record outcome", exact=True).click()
        expect(page.get_by_role("heading", name="Record outcome", level=1)).to_be_visible()

    def deliver(self, page):
        button(page, "Add signature").click()
        canvas = dialog(page).locator("canvas")
        expect(canvas).to_be_visible()
        bounds = canvas.bounding_box()
        assert bounds
        x, y = bounds["x"] + 12, bounds["y"] + bounds["height"] / 2
        page.mouse.move(x, y)
        page.mouse.down()
        page.mouse.move(x + 20, y - 12, steps=8)
        page.mouse.move(x + 55, y + 12, steps=8)
        page.mouse.up()
        button(dialog(page), "Save signature").click()
        expect(page.get_by_role("img", name=re.compile("^Recipient signature saved"))).to_be_visible()
        confirm(page, "Confirm delivered")

    def fail(self, page):
        page.get_by_role("tab", name="Failed", exact=True).click()
        page.get_by_label("Reason").select_option(value="OTHER")
        page.get_by_label("Note (required for Other)").fill("Test recipient was unavailable.")
        confirm(page, "Record failed attempt")

    def hand_back(self, page, ref):
        self.delivery_detail(page, ref)
        button(page, "Hand back to the warehouse").click()
        dialog(page).get_by_label("Reason").fill("Return for the preview check.")
        button(dialog(page), "Hand back to the warehouse").click()
        expect(dialog(page)).to_have_count(0)

    def check_return(self, package, sku, good, broken=0):
        page = self.warehouse
        package_id = package["packageID"]
        go(page, "warehouse", "returns", "Returns")
        page.get_by_role("link", name=f"Check return of package {package_id}").click()
        scan(page, "Package ID or QR", package_id)
        expect(page.get_by_text(f"This is package {package_id}. Count what is in it.")).to_be_visible()
        page.get_by_label(f"Quantity of good units of {sku}").fill(str(good))
        if broken:
            page.get_by_label(f"Quantity of broken units of {sku}").fill(str(broken))
            confirm(page, "Confirm check")
        else:
            button(page, "Confirm check").click()
        expect(page.get_by_role("heading", name="Returns", level=1)).to_be_visible()

    def packing_view(self, ref, status, allowed=True):
        page = self.reader
        go(page, "warehouse", f"history/{ref}")
        expect(page.get_by_role("heading", name=re.compile(ref), level=1)).to_contain_text(status)
        link = page.get_by_role("link", name="View packing and pickup", exact=True)
        if allowed:
            link.click()
            expect(page.get_by_role("heading", name=re.compile(ref), level=1)).to_contain_text(status)
            expect(page.get_by_text("Back to all orders history", exact=True)).to_be_visible()
        else:
            expect(link).to_have_count(0)
            go(page, "warehouse", f"history/{ref}/packing")
            expect(page.get_by_text("Packing and pickup can be read until an order is delivered or cancelled.")).to_be_visible()

    def fit(self, page, ref):
        expect(page.locator("main").get_by_text(ref, exact=False).filter(visible=True).first).to_be_visible()
        assert page.evaluate("document.documentElement.scrollWidth") <= page.viewport_size["width"], page.url

    def cancel_picking(self, ref, sku):
        page = self.warehouse
        button(page, "Cancel picking").click()
        dialog(page).get_by_label("Reason").select_option(value="ITEMS_DAMAGED")
        dialog(page).get_by_label(f"Quantity of broken or missing units of {sku}").fill("1")
        button(dialog(page), "Cancel picking").click()
        expect(page.get_by_role("heading", name=re.compile(ref), level=1)).to_contain_text("Picking failed")

    def set_status(self, ref, before, target, label, refund=False):
        self.admin_order(ref, before)
        if refund:
            button(self.admin, "Refund and cancel").click()
        else:
            button(self.admin, "Change status").click()
            dialog(self.admin).get_by_label("New status").select_option(value=target)
        expect(dialog(self.admin).locator("section li").first).to_be_visible()
        dialog(self.admin).get_by_label("Reason").fill(REASON)
        button(dialog(self.admin), label).click()
        expect(dialog(self.admin)).to_have_count(0)
        order = self.order(ref)
        assert order["orderStatus"] == target, order["orderStatus"]
        timeline = self.admin.get_by_role("region", name="Timeline", exact=True)
        after = "Cancelled" if target == "CANCELLED" else label.removeprefix("Set to ")
        event = timeline.get_by_role("listitem").filter(has_text=f"Status changed from {before} to {after}.")
        expect(event).to_contain_text(REASON)
        return order

    def refund(self, ref, before):
        order = self.set_status(ref, before, "CANCELLED", "Refund and cancel", refund=True)
        refunds = order["adminViewOrderRefundList"]
        assert len(refunds) == 1, refunds
        return refunds[0]["refundID"]

    def refund_page(self, refund_id):
        page = 1
        while True:
            refunds = self.api.get("/api/admin/refunds", adminSearchRefundIsUnresolvedOnly="true",
                                   adminSearchRefundPageNumber=page)
            if any(row["refundID"] == refund_id for row in refunds["adminSearchRefundRowList"]):
                return page
            assert page < refunds["adminSearchRefundTotalPageCount"], f"Refund {refund_id} missing from unresolved refunds"
            page += 1

    def confirm_refund(self, ref, refund_id):
        page = self.admin
        go(page, "admin", "test-tools", re.compile(r"^Test tools"))
        card = page.get_by_role("region", name="Set provider answer")
        card.get_by_label("Refund number").fill(str(refund_id))
        card.get_by_label("Outcome").select_option(value="REFUNDED")
        with page.expect_response(lambda r: r.url.endswith("/provider-answer")) as response:
            button(card, "Set provider answer").click()
        assert response.value.ok, response.value.text()
        go(page, "admin", f"refunds?page={self.refund_page(refund_id)}", "Refunds")
        with page.expect_response(lambda r: r.url.endswith(f"/refunds/{refund_id}/check")) as checked:
            page.get_by_role("button", name=f"Check provider status for order {ref}").click()
        assert checked.value.ok and checked.value.json()["refundStatus"] == "REFUNDED"
        row = page.get_by_role("row").filter(has=page.get_by_role("link", name=ref, exact=True))
        expect(row.get_by_text("Refunded", exact=True)).to_be_visible()
        assert self.order(ref)["adminViewOrderRefundList"][0]["refundStatus"] == "REFUNDED"

    def path_1(self):
        sku, product = self.product("order")
        ref = self.place(product)
        self.stock(sku, 10, 2)
        package = self.pack(ref, sku)
        driver, _ = self.collect(ref, package)
        self.stock(sku, 8, 0)
        self.start(driver)
        self.deliver(driver)
        self.stock(sku, 8, 0)
        self.client_status(ref, "Delivered")
        order = self.admin_order(ref, "Delivered")
        expect(self.admin.get_by_role("heading", name="Delivery attempts")).to_be_visible()
        assert any(attempt["outcome"] == "DELIVERED" and attempt["adminViewOrderDeliveryAttemptSignatureProofCount"] == 1
                   for attempt in order["adminViewOrderDeliveryAttemptList"])

    def client_status(self, ref, label):
        go(self.client, "client", f"orders/{ref}")
        expect(self.client.locator("main").get_by_text(label, exact=True).filter(visible=True).first).to_be_visible()
        self.fit(self.client, ref)

    def path_2(self):
        sku, product = self.product("redelivery")
        ref = self.place(product)
        package = self.pack(ref, sku)
        driver, original = self.collect(ref, package)
        self.start(driver)
        self.fail(driver)
        self.hand_back(driver, ref)
        self.admin_order(ref, "Awaiting Warehouse")
        go(self.client, "client", f"orders/{ref}")
        button(self.client, "Change delivery details").click()
        dialog(self.client).get_by_label("Full delivery address").fill("Test delivery address 2")
        button(dialog(self.client), "Save delivery details").click()
        expect(self.client.get_by_text("Test delivery address 2", exact=True)).to_be_visible()
        self.check_return(package, sku, good=2)
        self.stock(sku, 10, 2)
        after = self.admin_order(ref, "Ready for redelivery")["adminViewOrderPackage"]
        assert after[ASSIGNED] and after[ASSIGNED] != original, after
        go(self.client, "client", "notifications", "Notifications")
        notice = self.client.get_by_role("listitem").filter(has=self.client.get_by_role("link", name=f"Open order {ref}"))
        expect(notice.get_by_text("Your order will be delivered again.", exact=False)).to_be_visible()
        if after[ASSIGNED] not in self.drivers:
            alternate = next(name for name in self.drivers if name != original)
            after = self.change_worker(ref, "Ready for redelivery", alternate)
        next_driver, assigned = self.collect(ref, after, "Ready for redelivery")
        assert assigned != original
        expect(next_driver.get_by_text("Test delivery address 2", exact=True)).to_be_visible()
        self.start(next_driver)
        self.deliver(next_driver)
        self.client_status(ref, "Delivered")
        self.stock(sku, 8, 0)

    def path_3(self):
        sku, product = self.product("damaged")
        ref = self.place(product)
        package = self.pack(ref, sku)
        driver, _ = self.collect(ref, package)
        self.start(driver)
        self.fail(driver)
        self.hand_back(driver, ref)
        self.check_return(package, sku, good=1, broken=1)
        self.admin_order(ref, "Return damaged")
        go(self.admin, "admin", "notifications", "Notifications")
        expect(self.admin.get_by_role("listitem").filter(has_text=ref).filter(has_text=re.compile("damaged", re.I)).first).to_be_visible()
        refund_id = self.refund(ref, "Return damaged")
        self.stock(sku, 9, 0)
        stock = self.stock_page(sku)
        expect(stock.get_by_role("row").filter(has_text=ref).filter(has_text="Broken items, 1 unit")).to_be_visible()
        expect(stock.get_by_role("row").filter(has_text=ref).filter(has_text="Put back, 1 unit")).to_be_visible()
        self.confirm_refund(ref, refund_id)
        self.client_status(ref, "Cancelled")

    def path_4(self):
        for packed in (False, True):
            sku, product = self.product("cancel-packed" if packed else "cancel-picking")
            ref = self.place(product)
            if packed:
                self.pack(ref, sku)
                go(self.warehouse, "warehouse", f"ready-for-pickup/{ref}")
            else:
                self.picking(ref, sku, count=1)
            self.cancel_picking(ref, sku)
            self.stock(sku, 9, 1)
            self.refund(ref, "Picking failed")
            self.stock(sku, 9, 0)
            self.client_status(ref, "Cancelled")

    def path_5(self):
        sku, product = self.product("stock", units=2)
        ref = self.place(product)
        self.stock(sku, 2, 2)
        page = self.stock_page(sku)
        button(page, "Record restock").click()
        dialog(page).get_by_label("Units received").fill("3")
        button(dialog(page), "Record restock").click()
        expect(dialog(page)).to_have_count(0)
        self.stock(sku, 5, 2)
        button(page, "Record count").click()
        dialog(page).get_by_label("Counted units").fill("1")
        dialog(page).get_by_label("Reason").fill("Verified the units on the shelf.")
        button(dialog(page), "Record count").click()
        expect(dialog(page)).to_have_count(0)
        self.stock(sku, 1, 2)
        expect(page.get_by_text("Shortfall", exact=False).first).to_be_visible()
        button(page, "Record broken items").click()
        dialog(page).get_by_label("Broken units").fill("1")
        dialog(page).get_by_label("Reason").select_option(value="BROKEN")
        button(dialog(page), "Record broken items").click()
        expect(dialog(page)).to_have_count(0)
        self.stock(sku, 0, 2)
        for label in ("Restock, 3 units", "Count, 1 unit", "Broken items, 1 unit"):
            expect(page.get_by_role("cell", name=re.compile(rf"^{re.escape(label)}"))).to_be_visible()
        assert self.order(ref)["orderStatus"] == "READY_FOR_PICKING"

    def path_6(self):
        sku, product = self.product("packing")
        ref = self.place(product)
        package = self.pack(ref, sku)
        self.packing_view(ref, "Ready for pickup")
        driver, original = self.collect(ref, package)
        self.packing_view(ref, "Shipped")
        self.start(driver)
        self.packing_view(ref, "Out for delivery")
        self.fail(driver)
        self.packing_view(ref, "Delivery failed")
        self.hand_back(driver, ref)
        self.packing_view(ref, "Awaiting Warehouse")
        self.check_return(package, sku, good=2)
        self.packing_view(ref, "Ready for redelivery")
        after = self.order(ref)["adminViewOrderPackage"]
        alternate = next(name for name in self.drivers if name != original)
        if after[ASSIGNED] not in self.drivers:
            after = self.change_worker(ref, "Ready for redelivery", alternate)
        next_driver, _ = self.collect(ref, after, "Ready for redelivery")
        self.start(next_driver)
        self.deliver(next_driver)
        self.packing_view(ref, "Delivered", allowed=False)

        sku, product = self.product("packing-damaged")
        ref = self.place(product)
        package = self.pack(ref, sku)
        driver, _ = self.collect(ref, package)
        self.start(driver)
        self.fail(driver)
        self.hand_back(driver, ref)
        self.check_return(package, sku, good=1, broken=1)
        self.packing_view(ref, "Return damaged")
        self.refund(ref, "Return damaged")
        self.packing_view(ref, "Cancelled", allowed=False)

        sku, product = self.product("packing-failed")
        ref = self.place(product)
        self.pack(ref, sku)
        go(self.warehouse, "warehouse", f"ready-for-pickup/{ref}")
        self.cancel_picking(ref, sku)
        self.packing_view(ref, "Picking failed")

    def ban(self, username):
        page = self.admin
        go(page, "admin", f"users?q={username}", "Users")
        button(page, f"Actions for {username}").click()
        button(page, "Ban").click()
        dialog(page).get_by_label("Reason").fill(REASON)
        button(dialog(page), "Ban user").click()
        expect(dialog(page)).to_have_count(0)
        expect(page.get_by_text("Banned", exact=True).filter(visible=True).first).to_be_visible()

    def path_7(self):
        sku, product = self.product("overrides")
        ref = self.place(product)
        package = self.pack(ref, sku)
        driver, _ = self.collect(ref, package)
        self.set_status(ref, "Shipped", "OUT_FOR_DELIVERY", "Set to Out for delivery")
        self.delivery_detail(driver, ref)
        driver.get_by_role("link", name="Record outcome", exact=True).click()
        self.deliver(driver)
        self.client_status(ref, "Delivered")
        self.set_status(ref, "Delivered", "READY_FOR_PICKING", "Set to Ready for picking")
        self.stock(sku, 10, 2)
        package = self.pack(ref, sku)
        driver, _ = self.collect(ref, package)
        self.start(driver)
        self.deliver(driver)
        self.client_status(ref, "Delivered")
        self.stock(sku, 8, 0)

        sku, product = self.product("reopen-payment")
        ref = self.place(product)
        cancelled = self.set_status(ref, "Ready for picking", "CANCELLED", "Refund and cancel")
        self.confirm_refund(ref, cancelled["adminViewOrderRefundList"][0]["refundID"])
        self.set_status(ref, "Cancelled", "AWAITING_PAYMENT", "Set to Awaiting payment")
        self.pay(ref)
        self.stock(sku, 10, 2)

        sku, product = self.product("cancel-held")
        ref = self.place(product)
        package = self.pack(ref, sku)
        driver, _ = self.collect(ref, package)
        cancelled = self.set_status(ref, "Shipped", "CANCELLED", "Refund and cancel")
        assert len(cancelled["adminViewOrderRefundList"]) == 1
        go(driver, "delivery", "returns", "Returns")
        driver.get_by_role("link", name=f"Package {package['packageID']}", exact=True).click()
        expect(driver.get_by_role("heading", name=f"Bring package {package['packageID']} to the warehouse")).to_be_visible()
        go(self.client, "client", "notifications", "Notifications")
        notice = self.client.get_by_role("listitem").filter(has=self.client.get_by_role("link", name=f"Open order {ref}"))
        expect(notice.get_by_text("Your order was cancelled. Your refund is being processed.")).to_be_visible()
        self.check_return(package, sku, good=2)
        self.client_status(ref, "Cancelled")
        self.stock(sku, 10, 0)
        self.admin_order(ref, "Cancelled")
        expect(self.admin.get_by_text("Return checked: all items good.", exact=False)).to_be_visible()

        sku, product = self.product("ban-worker")
        refs = [self.place(product) for _ in range(2)]
        packages = [self.pack(ref, sku) for ref in refs]
        already_assigned = packages[0][ASSIGNED]
        first = next(name for name in self.drivers if name != already_assigned)
        second = next(name for name in self.drivers if name != first)
        for ref, package in zip(refs, packages, strict=True):
            if package[ASSIGNED] != first:
                self.change_worker(ref, "Ready for pickup", first)
        self.ban(first)
        reassigned = [self.order(ref)["adminViewOrderPackage"] for ref in refs]
        assert all(package[ASSIGNED] and package[ASSIGNED] != first for package in reassigned), reassigned
        ref, package = refs[0], reassigned[0]
        if package[ASSIGNED] != second:
            package = self.change_worker(ref, "Ready for pickup", second)
        driver, _ = self.collect(ref, package)
        self.start(driver)
        self.deliver(driver)
        self.client_status(ref, "Delivered")


def run(selected):
    OUTPUT.mkdir(parents=True, exist_ok=True)
    report_name = "acceptance-report" if set(selected) == set(PATHS) else "paths-" + "-".join(map(str, selected))
    report = {number: {"path": name, "result": "not run"} for number, name in PATHS.items()}
    with sync_playwright() as playwright, ExitStack() as contexts:
        browser = playwright.chromium.launch()
        suite = Preview(browser, contexts)
        for number in selected:
            first_error = len(suite.errors)
            try:
                getattr(suite, f"path_{number}")()
                assert not suite.errors[first_error:], suite.errors[first_error:]
                report[number]["result"] = "passed"
            except Exception:
                report[number]["result"] = "failed"
                report[number]["error"] = traceback.format_exc()
                print(report[number]["error"].split("Aria snapshot:", 1)[0], flush=True)
                for username, page in suite.pages:
                    if not page.is_closed():
                        page.screenshot(path=str(OUTPUT / f"path-{number}-{username}.png"))
            print(f"Path {number}: {report[number]['result']} ({PATHS[number]})", flush=True)
            (OUTPUT / f"{report_name}.json").write_text(
                json.dumps({"paths": report, "orders": suite.references}, indent=2) + "\n", encoding="utf-8")
    return any(row["result"] == "failed" for row in report.values())


if __name__ == "__main__":
    paths = tuple(map(int, sys.argv[1:])) or tuple(PATHS)
    if any(path not in PATHS for path in paths):
        raise SystemExit("Choose a path number from 1 to 7.")
    raise SystemExit(run(paths))
