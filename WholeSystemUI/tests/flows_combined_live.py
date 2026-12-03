"""Follow one real order through the four redesigned roles on the local combined preview."""

import json
import re
import secrets
import subprocess
from contextlib import ExitStack
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

from flows_delivery_live import WORKSPACE, deliver, dialog, go, pickup_list, scan_code, start, task
from flows_warehouse_live import scan


ROOT = Path(__file__).resolve().parents[2]
OUTPUT = ROOT / "WholeSystemUI/test-output/combined-live"
ORIGIN = "http://127.0.0.1:18096"
SESSION = "/api/shared/session"
COOKIE = "LMS_COMBINED_PREVIEW_SESSION"
ACCOUNTS = {
    "admin_local": "ADMIN",
    "combined_client": "CLIENT",
    "combined_picker": "WAREHOUSE_WORKER",
    "combined_driver": "DELIVERY_WORKER",
}
STARTS = {
    "admin_local": "/admin/redesign/index.html#/admin/dashboard",
    "combined_client": "/client/redesign/index.html#/client/overview",
    "combined_picker": "/warehouse/redesign/index.html#/warehouse/overview",
    "combined_driver": "/delivery/redesign/index.html#/delivery/overview",
}


def asset(role):
    return f"{ORIGIN}/{role}/redesign/index.html"


def answer(response):
    assert response.ok, f"{response.url}: HTTP {response.status}"
    return response.json()


def get(api, path):
    return answer(api.get(ORIGIN + path))


def post(api, path, body):
    session = get(api, SESSION)
    return api.post(ORIGIN + path, data=body, headers={
        session["sharedViewSessionSecurityTokenHeaderName"]: session["sharedViewSessionSecurityToken"],
    })


def login(api, username, password):
    return post(api, "/api/shared/login", {
        "sharedLoginUserUsername": username,
        "sharedLoginUserPassword": password,
    })


def replace_password(api, username, temporary, password):
    assert answer(login(api, username, temporary))["mustChangePassword"]
    answer(post(api, "/api/shared/change-password", {
        "sharedChangePasswordCurrentPassword": temporary,
        "sharedChangePasswordNewPassword": password,
        "sharedChangePasswordConfirmPassword": password,
    }))


def provision(playwright):
    saved = OUTPUT / ".fixture-passwords.json"
    passwords = (json.loads(saved.read_text(encoding="utf-8")) if saved.exists() else
                 {username: "Combined7!" + secrets.token_hex(12) for username in ACCOUNTS})
    saved.write_text(json.dumps(passwords, indent=2) + "\n", encoding="utf-8")

    with ExitStack() as requests:
        admin = playwright.request.new_context()
        requests.callback(admin.dispose)
        assert get(admin, SESSION)["sharedViewSessionTestModeIsEnabled"]
        if not login(admin, "admin_local", passwords["admin_local"]).ok:
            for line in (ROOT / ".env").read_text(encoding="utf-8").splitlines():
                key, _, value = line.partition("=")
                if key.strip() == "LMS_BOOTSTRAP_ADMIN_TEMPORARY_PASSWORD":
                    replace_password(admin, "admin_local", value.strip().strip("'\""), passwords["admin_local"])
                    answer(login(admin, "admin_local", passwords["admin_local"]))
                    break
            else:
                raise AssertionError("The combined preview .env is missing the Admin bootstrap password")
        assert get(admin, SESSION)["role"] == "ADMIN"
        assert any(cookie["name"] == COOKIE for cookie in admin.storage_state()["cookies"])

        for username, role in ACCOUNTS.items():
            if role == "ADMIN":
                continue
            user = playwright.request.new_context()
            requests.callback(user.dispose)
            if not login(user, username, passwords[username]).ok:
                account = answer(post(admin, "/api/admin/users", {
                    "adminCreateUserUsername": username, "adminCreateUserRole": role,
                }))
                replace_password(user, username, account["adminCreateUserTemporaryPassword"], passwords[username])

        suffix = secrets.token_hex(4).upper()
        sku, name = f"COMBINED-{suffix}", f"Combined Preview Mug {suffix}"
        answer(post(admin, "/api/admin/products", {
            "adminCreateProductSKU": sku, "adminCreateProductName": name,
            "adminCreateProductCurrentPrice": "40.00", "adminCreateProductLowStockThreshold": "1",
            "adminCreateProductListingStatus": "ACTIVE",
        }))
        answer(post(admin, "/api/admin/temporary-test/product-stock", {
            "adminTemporarySetProductStockSKU": sku, "adminTemporarySetProductStockPhysicalStock": 5,
            "adminTemporarySetProductStockReservedStock": 0,
        }))
    return passwords, sku, name


def browser_login(page, username, password):
    page.goto(ORIGIN + "/shared/shared-login.html")
    page.locator("#sharedLoginUserUsernameInput").fill(username)
    page.locator("#sharedLoginUserPasswordInput").fill(password)
    page.locator("form button[type=submit]").click()
    page.wait_for_url(ORIGIN + STARTS[username])
    session = get(page.request, SESSION)
    assert session["username"] == username and session["role"] == ACCOUNTS[username]
    assert session["sharedViewSessionTestModeIsEnabled"] and not session["mustChangePassword"]
    assert any(cookie["name"] == COOKIE for cookie in page.context.cookies())


def place_and_checkout(page, product):
    go(page, asset("client"), "/client/place-order", "Place an order")
    page.get_by_label("Search products").fill(product)
    page.get_by_role("button", name="Search", exact=True).click()
    page.get_by_label("Quantity of " + product).fill("2")
    page.get_by_label("Recipient name").fill("Combined Preview Recipient")
    page.get_by_label("Contact phone").fill("55501234")
    page.get_by_label("Full delivery address").fill("Flat 2, Lantern House, 8 Cedar Lane")
    with page.expect_response(lambda response: response.url == ORIGIN + "/api/client/orders" and
                              response.request.method == "POST") as created:
        page.get_by_role("button", name="Place order", exact=True).click()
    order = answer(created.value)
    reference = order["orderReference"]
    assert re.fullmatch(r"ORD-[a-f0-9-]{36}", reference)
    assert order["orderStatus"] == "AWAITING_PAYMENT"
    expect(page.get_by_role("heading", name=f"Order {reference} is placed")).to_be_visible()
    page.get_by_role("link", name=re.compile(r"^Pay ")).click()
    page.get_by_role("button", name=re.compile(r"^Pay ")).click()
    expect(page.get_by_text("Online payment is not switched on yet", exact=False)).to_be_visible()
    expect(page.get_by_text("Held for you until", exact=False)).to_be_visible()
    return reference


def settle_synthetic_checkout(reference):
    """Advance only this smoke order after its real checkout established the stock holds."""
    command = ["docker", "compose", "-p", "lms-combined-redesign-preview", "-f", "compose.yaml",
               "-f", "compose.delivery-integration.yaml", "-f", "compose.combined-preview.yaml", "exec", "-T", "db",
               "psql", "-Xq", "-v", "ON_ERROR_STOP=1", "-v", f"reference={reference}",
               "-U", "lms", "-d", "lms_combined_preview"]
    sql = r"""
BEGIN;
SELECT set_config('lms_fixture.order_ref', :'reference', true) AS fixture_reference
\gset
DO $fixture$
DECLARE
    fixture_order customer_order%ROWTYPE;
    fixture_payment payment%ROWTYPE;
BEGIN
    IF current_database() <> 'lms_combined_preview' THEN
        RAISE EXCEPTION 'Run this fixture only against the combined preview database.';
    END IF;
    SELECT orders.* INTO STRICT fixture_order
    FROM customer_order orders JOIN app_user client ON client.user_id = orders.client_user_id
    WHERE orders.order_reference = current_setting('lms_fixture.order_ref')
      AND client.username = 'combined_client' AND orders.order_status = 'AWAITING_PAYMENT'
      AND orders.payment_deadline > statement_timestamp()
    FOR UPDATE OF orders;
    SELECT * INTO STRICT fixture_payment
    FROM payment WHERE order_id = fixture_order.order_id FOR UPDATE;
    IF fixture_payment.payment_status <> 'PENDING'
       OR fixture_payment.provider_reference IS NOT NULL
       OR fixture_payment.amount <= 0
       OR fixture_payment.amount <> fixture_order.total_amount
       OR NOT EXISTS (SELECT 1 FROM order_item WHERE order_id = fixture_order.order_id)
       OR EXISTS (
           SELECT 1 FROM order_item item WHERE item.order_id = fixture_order.order_id
           AND item.quantity <> (
               SELECT COALESCE(sum(reservation.quantity), 0) FROM stock_reservation reservation
               WHERE reservation.order_item_id = item.order_item_id AND reservation.status = 'HELD'
                 AND reservation.payment_id = fixture_payment.payment_id
                 AND reservation.released_at IS NULL AND reservation.consumed_at IS NULL
           )
       ) THEN
        RAISE EXCEPTION 'Expected a pending synthetic payment with complete checkout holds.';
    END IF;
    UPDATE payment SET payment_status = 'ACCEPTED', accepted_at = statement_timestamp(),
        ended_at = statement_timestamp(), provider_reference = 'combined-preview-' || fixture_order.order_reference
    WHERE payment_id = fixture_payment.payment_id;
    UPDATE customer_order SET order_status = 'READY_FOR_PICKING' WHERE order_id = fixture_order.order_id;
END;
$fixture$;
COMMIT;
"""
    subprocess.run(command, cwd=ROOT, input=sql, text=True, check=True)


def check_admin_order(page, reference, status):
    go(page, asset("admin"), f"/admin/orders?q={reference}", "Orders")
    link = page.get_by_role("link", name=reference, exact=True).filter(visible=True)
    expect(link).to_be_visible()
    expect(link.locator("xpath=ancestor::tr")).to_contain_text(status)
    link.click()
    page.wait_for_url(re.compile(r"#/admin/orders/\d+"))
    expect(page.locator("main h1")).to_contain_text(reference)


def pack(page, reference, sku):
    go(page, asset("warehouse"), "/warehouse/available", "Available orders")
    page.get_by_role("link", name=f"Start picking order {reference}").click()
    route = f"/api/warehouse/orders/{reference}"
    task = get(page.request, route + "/picking-task")
    assert task["orderStatus"] == "READY_FOR_PICKING"
    assert [(line["sku"], line["orderedQuantity"]) for line in task["lineList"]] == [(sku, 2)]
    for _ in range(2):
        with page.expect_response(lambda response: response.url.endswith("/picking-task/scans")) as scanned:
            scan(page, sku)
        assert answer(scanned.value)["result"] == "ACCEPTED"
    button = page.get_by_role("button", name="Confirm packing", exact=True)
    expect(button).to_be_enabled()
    button.click()
    dialog(page).get_by_role("button", name="Confirm packing", exact=True).click()
    expect(page.locator("main")).to_contain_text("The contents are locked")
    package = get(page.request, route + "/package")["packageQrCode"]
    assert package == f"{reference}-PACKAGE"
    page.get_by_role("button", name="Create pickup list").click()
    expect(page.get_by_role("button", name="Show list QR")).to_be_visible()
    pickup = get(page.request, route + "/pickup-list")
    return str(pickup["pickupListId"]), pickup["listQrCode"], package


def dispatch(page, reference, pickup_id, pickup_code, package):
    base = asset("delivery")
    go(page, base, "/delivery/pickup", "Pickup")
    scan_code(page, "List code", pickup_code, f"Pickup list {pickup_id} is yours")
    page.get_by_role("link", name=f"Collect packages on pickup list {pickup_id}").click()
    page.wait_for_url(f"{base}#/delivery/pickup/{pickup_id}")
    with page.expect_response(lambda response: response.url.endswith(f"/pickup-lists/{pickup_id}/collect")) as collected:
        scan_code(page, "Package code", package)
    assert collected.value.ok
    workspace = get(page.request, WORKSPACE)
    assert pickup_list(workspace, pickup_id)["packages"][0]["collectionOutcome"] == "COLLECTED"
    page.get_by_role("button", name="Close list", exact=True).click()
    dialog(page).get_by_role("button", name="Close list", exact=True).click()
    expect(dialog(page)).to_have_count(0)
    workspace = get(page.request, WORKSPACE)
    assert pickup_list(workspace, pickup_id)["status"] == "CLOSED"
    selected = task(workspace, reference)
    assert selected and selected["status"] == "SHIPPED"
    deliver(page, base, start(page, base, selected))


def run():
    OUTPUT.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as playwright, ExitStack() as contexts:
        passwords, sku, product = provision(playwright)
        browser = playwright.chromium.launch()
        pages = {}
        errors = []
        for username in ACCOUNTS:
            width = 390 if username == "combined_driver" else 1440
            context = contexts.enter_context(browser.new_context(viewport={"width": width, "height": 900},
                                                                 reduced_motion="reduce"))
            page = context.new_page()
            page.on("pageerror", lambda error, username=username: errors.append(f"{username}: {error}"))
            browser_login(page, username, passwords[username])
            pages[username] = page
        admin, client, warehouse, driver = (pages[username] for username in ACCOUNTS)
        driver.goto(ORIGIN + "/admin/redesign/index.html")
        driver.wait_for_url(re.compile(r"/shared/shared-welcome\.html\?sharedShowWelcomeNotice=ACCESS_DENIED"))
        expect(driver.get_by_text("You are not allowed to open that page.")).to_be_visible()

        reference = place_and_checkout(client, product)
        print(f"{reference}: Client placed the order and opened checkout", flush=True)
        check_admin_order(admin, reference, "Awaiting payment")
        settle_synthetic_checkout(reference)
        client.reload()
        expect(client.get_by_role("heading", name=f"Order {reference} is paid")).to_be_visible()
        pickup_id, pickup_code, package = pack(warehouse, reference, sku)
        print(f"{reference}: Warehouse packed the order and created pickup list {pickup_id}", flush=True)
        dispatch(driver, reference, pickup_id, pickup_code, package)
        print(f"{reference}: Delivery collected the package and confirmed delivery with proof", flush=True)

        go(client, asset("client"), f"/client/orders/{reference}")
        expect(client.locator("main h1")).to_contain_text(reference)
        expect(client.locator("main").get_by_text("Delivered", exact=True).first).to_be_visible()
        assert get(client.request, f"/api/client/orders/{reference}")["orderStatus"] == "DELIVERED"
        check_admin_order(admin, reference, "Delivered")
        expect(admin.get_by_role("heading", name="Delivery attempts")).to_be_visible()
        delivery_attempts = admin.get_by_role("region", name="Delivery attempts table")
        expect(delivery_attempts.get_by_role("cell", name="Delivered", exact=True)).to_be_visible()
        admin_detail = urlsplit(admin.url).fragment
        order_id = admin_detail.rsplit("/", 1)[1]
        saved = get(admin.request, f"/api/admin/orders/{order_id}")
        assert saved["orderReference"] == reference and saved["orderStatus"] == "DELIVERED"
        assert saved["adminViewOrderPickingTask"]["taskStatus"] == "PACKED"
        assert any(attempt["outcome"] == "DELIVERED"
                   for attempt in saved["adminViewOrderDeliveryAttemptList"])
        assert not errors, errors
        report = {"order": reference, "package": package, "pickupList": pickup_id, "payment": "synthetic",
                  "clientStatus": "DELIVERED", "adminStatus": "DELIVERED", "browserErrors": errors}
        (OUTPUT / "acceptance-report.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
        print(f"{reference}: Client and Admin both show Delivered")


if __name__ == "__main__":
    run()
