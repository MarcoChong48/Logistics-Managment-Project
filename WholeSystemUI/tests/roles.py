"""The pages of each role of the WholeSystemUI app, for screenshots.py, states.py and a11y_scan.py.

Each page is (name, hash address, sample account). The account None means the page is opened without logging
in. The Warehouse and Delivery chats add their role here; the shared helpers below work for every role.
"""

import os
from urllib.parse import quote, urljoin

BASE = os.environ.get("LMS_UI_BASE", "http://127.0.0.1:5174/")
PASSWORD = "Linen7Route"
LIVE_BASE = os.environ.get("LMS_UI_BASE", "http://127.0.0.1:18093/client/redesign/index.html")
LIVE_LOGIN = "/shared/shared-login.html"
LIVE_CLIENT_A = os.environ.get("LMS_M10E_TEST_A_USERNAME", "m10e-fixture-a")
LIVE_CLIENT_B = os.environ.get("LMS_M10E_TEST_B_USERNAME", "m10e-fixture-b")
LIVE_PASSWORDS = {
    LIVE_CLIENT_A: os.environ.get("LMS_M10E_TEST_A_PASSWORD", PASSWORD),
    LIVE_CLIENT_B: os.environ.get("LMS_M10E_TEST_B_PASSWORD", PASSWORD),
}
WAREHOUSE_LIVE_USER = os.environ.get("LMS_WAREHOUSE_PREVIEW_PICKER_USERNAME", "demo_picker")


def warehouse_order_pages():
    paths = [
        ("05-picking-task", "tasks", "TASK"),
        ("06-picking-task-shortage", "tasks", "SHORTAGE"),
        ("07-picking-task-available", "tasks", "AVAILABLE"),
        ("08-picking-task-packed", "tasks", "PACKED"),
        ("09-picking-task-refused", "tasks", "REFUSED"),
        ("17-order", "history", "PACKED"),
    ]
    for name, page, key in paths:
        reference = os.environ.get(f"LMS_WAREHOUSE_PREVIEW_{key}_ORDER")
        if reference:
            yield name, f"#/warehouse/{page}/{quote(reference, safe='')}", WAREHOUSE_LIVE_USER

ROLES = {
    "client-live": {
        "start": "/client/overview",
        "nav": "Client pages",
        "pages": [
            ("01-login", LIVE_LOGIN, None),
            ("02-overview", "#/client/overview", LIVE_CLIENT_A),
            ("03-my-orders", "#/client/orders", LIVE_CLIENT_A),
            ("04-my-orders-need-you", "#/client/orders?show=needs", LIVE_CLIENT_A),
            ("05-order-awaiting-payment", "#/client/orders/ORD-CPREVIEW-AWAITING", LIVE_CLIENT_A),
            ("06-order-paid", "#/client/orders/ORD-CPREVIEW-PAID", LIVE_CLIENT_A),
            ("07-order-delivery-failed", "#/client/orders/ORD-M10E-FAILED", LIVE_CLIENT_A),
            ("08-pay-for-order", "#/client/orders/ORD-CPREVIEW-AWAITING/pay", LIVE_CLIENT_A),
            ("09-place-an-order", "#/client/place-order", LIVE_CLIENT_A),
            ("10-notifications", "#/client/notifications", LIVE_CLIENT_A),
            ("11-account-settings", "#/client/account", LIVE_CLIENT_A),
            ("12-test-tools-unavailable", "#/client/test-tools", LIVE_CLIENT_A),
            ("13-not-found", "#/client/nowhere", LIVE_CLIENT_A),
            ("14-welcome-refused", "/shared/shared-welcome.html?sharedShowWelcomeNotice=ACCESS_DENIED", LIVE_CLIENT_A),
            ("15-change-password", "/shared/shared-change-password.html", LIVE_CLIENT_A),
            ("16-order-other-client", "#/client/orders/ORD-M10E-OTHER", LIVE_CLIENT_B),
        ],
    },
    "client": {
        "start": "/client/overview",
        "nav": "Client pages",
        "pages": [
            ("01-login", "#/login", None),
            ("02-overview", "#/client/overview", "client_0461"),
            ("03-my-orders", "#/client/orders", "client_0461"),
            ("04-my-orders-need-you", "#/client/orders?show=needs", "client_0461"),
            ("05-order-awaiting-payment", "#/client/orders/ORD-10260", "client_0461"),
            ("06-order-out-for-delivery", "#/client/orders/ORD-10247", "client_0461"),
            ("07-order-cancelled-refund", "#/client/orders/ORD-10225", "client_0461"),
            ("08-pay-for-order", "#/client/orders/ORD-10260/pay", "client_0461"),
            ("09-place-an-order", "#/client/place-order", "client_0461"),
            ("10-notifications", "#/client/notifications", "client_0461"),
            ("11-account-settings", "#/client/account", "client_0461"),
            ("12-test-tools", "#/client/test-tools", "client_0461"),
            ("13-not-found", "#/client/nowhere", "client_0461"),
            ("14-welcome-refused", "#/welcome?notice=NOT_ALLOWED", "client_0461"),
            ("15-change-password", "#/change-password", "client_0461"),
            ("16-order-delivery-failed", "#/client/orders/ORD-10246", "client_0466"),
            ("17-account-nothing-saved", "#/client/account", "client_0466"),
            ("18-order-awaiting-warehouse", "#/client/orders/ORD-10245", "client_0479"),
            ("19-overview-interrupted-order", "#/client/overview", "client_0479"),
            ("20-my-orders-interrupted-order", "#/client/orders", "client_0479"),
            ("21-order-ready-for-redelivery", "#/client/orders/ORD-10234", "client_0462"),
            ("22-order-delivered-at-the-second-attempt", "#/client/orders/ORD-10233", "client_0462"),
            ("23-notifications-redelivery", "#/client/notifications", "client_0462"),
            ("24-order-pay-again", "#/client/orders/ORD-10222", "client_0453"),
            ("25-pay-again", "#/client/orders/ORD-10222/pay", "client_0453"),
            ("26-order-payment-left-open", "#/client/orders/ORD-10263", "client_0473"),
            ("27-pay-payment-left-open", "#/client/orders/ORD-10263/pay", "client_0473"),
            ("28-order-picking-failed", "#/client/orders/ORD-10254", "client_0456"),
            ("29-order-return-damaged", "#/client/orders/ORD-10229", "client_0459"),
            ("30-order-cancelled-after-two-attempts", "#/client/orders/ORD-10206", "client_0450"),
        ],
    },
    "warehouse": {
        "start": "/warehouse/overview",
        "nav": "Warehouse pages",
        "pages": [
            ("01-login", "#/login", None),
            ("02-overview", "#/warehouse/overview", "wh_picker_02"),
            ("03-my-orders", "#/warehouse/tasks", "wh_picker_02"),
            ("04-available-orders", "#/warehouse/available", "wh_picker_02"),
            ("05-picking-task", "#/warehouse/tasks/ORD-10261", "wh_picker_02"),
            ("06-picking-task-shortage-case", "#/warehouse/tasks/ORD-10244", "wh_picker_02"),
            ("07-picking-task-not-started", "#/warehouse/tasks/ORD-10251", "wh_picker_02"),
            ("08-packed", "#/warehouse/tasks/ORD-10238", "wh_picker_02"),
            ("09-picking-task-refused", "#/warehouse/tasks/ORD-10248", "wh_picker_02"),
            ("10-ready-for-pickup", "#/warehouse/ready-for-pickup", "wh_picker_02"),
            ("11-packing-redelivery", "#/warehouse/ready-for-pickup/ORD-10234", "wh_picker_02"),
            ("12-packing-return-damaged", "#/warehouse/history/ORD-10229/packing", "wh_picker_02"),
            ("13-picking-failed", "#/warehouse/tasks/ORD-10254", "wh_picker_02"),
            ("14-returns", "#/warehouse/returns", "wh_picker_02"),
            ("15-check-return", "#/warehouse/returns/26", "wh_picker_02"),
            ("16-return-checked", "#/warehouse/returns/25", "wh_picker_02"),
            ("17-notifications", "#/warehouse/notifications", "wh_picker_02"),
            ("18-stock", "#/warehouse/stock", "wh_picker_02"),
            ("19-stock-shortfall", "#/warehouse/stock?show=shortfall", "wh_picker_02"),
            ("20-product-stock", "#/warehouse/stock/SKU-1018", "wh_picker_02"),
            ("21-product-stock-shortfall", "#/warehouse/stock/SKU-1005", "wh_picker_02"),
            ("22-history", "#/warehouse/history", "wh_picker_02"),
            ("23-order", "#/warehouse/history/ORD-10245", "wh_picker_02"),
            ("24-scan-log", "#/warehouse/scan-log", "wh_picker_02"),
            ("25-test-tools", "#/warehouse/test-tools", "wh_picker_02"),
            ("26-not-found", "#/warehouse/nowhere", "wh_picker_02"),
            ("27-welcome-refused", "#/welcome?notice=NOT_ALLOWED", "wh_picker_02"),
            ("28-change-password", "#/change-password", "wh_picker_02"),
            ("29-my-orders-none", "#/warehouse/tasks", "wh_picker_04"),
            ("30-overview-no-task", "#/warehouse/overview", "wh_picker_04"),
        ],
    },
    "warehouse-live": {
        "start": "/warehouse/overview",
        "nav": "Warehouse pages",
        "pages": [
            ("01-login", LIVE_LOGIN, None),
            ("02-overview", "#/warehouse/overview", WAREHOUSE_LIVE_USER),
            ("03-my-orders", "#/warehouse/tasks", WAREHOUSE_LIVE_USER),
            ("04-available-orders", "#/warehouse/available", WAREHOUSE_LIVE_USER),
            *warehouse_order_pages(),
            ("10-ready-for-pickup", "#/warehouse/ready-for-pickup", WAREHOUSE_LIVE_USER),
            ("12-returns", "#/warehouse/returns", WAREHOUSE_LIVE_USER),
            ("14-notifications", "#/warehouse/notifications", WAREHOUSE_LIVE_USER),
            ("15-stock", "#/warehouse/stock", WAREHOUSE_LIVE_USER),
            ("16-history", "#/warehouse/history", WAREHOUSE_LIVE_USER),
            ("18-scan-log", "#/warehouse/scan-log", WAREHOUSE_LIVE_USER),
            ("19-test-tools-unavailable", "#/warehouse/test-tools", WAREHOUSE_LIVE_USER),
            ("20-not-found", "#/warehouse/nowhere", WAREHOUSE_LIVE_USER),
        ],
    },
    "delivery": {
        "start": "/delivery/overview",
        "nav": "Delivery pages",
        "pages": [
            ("01-login", "#/login", None),
            ("02-overview", "#/delivery/overview", "dl_driver_01"),
            ("03-collect", "#/delivery/collect", "dl_driver_04"),
            ("04-collect-with-a-moved-delivery", "#/delivery/collect", "dl_driver_01"),
            ("05-collect-nothing-left", "#/delivery/collect", "dl_driver_03"),
            ("06-my-deliveries", "#/delivery/deliveries", "dl_driver_01"),
            ("07-my-deliveries-to-start", "#/delivery/deliveries?show=start", "dl_driver_01"),
            ("08-delivery-on-the-way", "#/delivery/deliveries/ORD-10247", "dl_driver_01"),
            ("09-delivery-to-start", "#/delivery/deliveries/ORD-10249", "dl_driver_01"),
            ("10-delivery-reassigned", "#/delivery/deliveries/ORD-10240", "dl_driver_01"),
            ("11-delivery-to-collect", "#/delivery/deliveries/ORD-10255", "dl_driver_01"),
            ("12-delivery-return-damaged", "#/delivery/deliveries/ORD-10229", "dl_driver_01"),
            ("13-record-outcome-delivered", "#/delivery/deliveries/ORD-10247/outcome", "dl_driver_01"),
            ("14-record-outcome-failed", "#/delivery/deliveries/ORD-10247/outcome?outcome=failed", "dl_driver_01"),
            ("15-returns", "#/delivery/returns", "dl_driver_01"),
            ("16-attempt-history", "#/delivery/history", "dl_driver_01"),
            ("17-notifications", "#/delivery/notifications", "dl_driver_01"),
            ("18-decisions-and-integrations", "#/delivery/integrations", "dl_driver_01"),
            ("19-test-tools", "#/delivery/test-tools", "dl_driver_01"),
            ("20-not-found", "#/delivery/nowhere", "dl_driver_01"),
            ("21-welcome-refused", "#/welcome?notice=NOT_ALLOWED", "dl_driver_01"),
            ("22-change-password", "#/change-password", "dl_driver_01"),
            ("23-my-deliveries-one-goes-back", "#/delivery/deliveries", "dl_driver_04"),
            ("24-returns-to-bring", "#/delivery/returns", "dl_driver_04"),
            ("25-delivery-awaiting-warehouse", "#/delivery/deliveries/ORD-10245", "dl_driver_04"),
            ("26-notifications-to-collect", "#/delivery/notifications", "dl_driver_04"),
        ],
    },
    "delivery-live": {
        "start": "/delivery/overview",
        "nav": "Delivery pages",
        "pages": [
            ("01-login", LIVE_LOGIN, None),
            ("02-overview", "#/delivery/overview", "driver"),
            ("03-collect", "#/delivery/collect", "driver"),
            ("05-my-deliveries", "#/delivery/deliveries", "driver"),
            ("08-returns", "#/delivery/returns", "driver"),
            ("09-attempt-history", "#/delivery/history", "driver"),
            ("10-notifications", "#/delivery/notifications", "driver"),
            ("11-decisions-and-integrations", "#/delivery/integrations", "driver"),
            ("12-test-tools-unavailable", "#/delivery/test-tools", "driver"),
            ("13-not-found", "#/delivery/nowhere", "driver"),
        ],
    },
}


def live_base(role):
    if role == "warehouse-live":
        return os.environ.get("LMS_UI_BASE", "http://127.0.0.1:18094/warehouse/redesign/index.html")
    return LIVE_BASE


def go(page, hash_route, wait=600, *, live=False):
    if live:
        address = urljoin(live_base(live), hash_route)
        if page.url.split("#")[0] == address.split("#")[0]:
            page.goto(address)
            page.reload()
        else:
            page.goto(address)
        if live == "warehouse-live":
            page.wait_for_url(address)
        page.wait_for_selector("h1", state="visible")
        page.wait_for_load_state("networkidle")
        page.get_by_text("Loading the page…", exact=True).wait_for(state="hidden")
        return
    page.evaluate("(h) => { location.hash = h; }", hash_route)
    page.wait_for_timeout(wait)


def log_out(page):
    """Logs out through the frame or the welcome page, if someone is logged in."""
    go(page, "#/", 400)
    if "/login" in page.url:
        return
    page.locator("button:has-text('Log out'):visible").first.click()
    page.wait_for_function("location.hash.includes('/login')")
    page.wait_for_timeout(250)


def log_in(page, username, password=None, *, live=False):
    if live:
        if LIVE_LOGIN not in page.url:
            page.context.clear_cookies()
            page.goto(urljoin(live_base(live), LIVE_LOGIN))
        page.wait_for_selector("#sharedLoginUserUsernameInput")
        if password is None and live == "warehouse-live":
            password = os.environ.get("LMS_WAREHOUSE_PREVIEW_PICKER_PASSWORD")
            if not password:
                raise RuntimeError("Set LMS_WAREHOUSE_PREVIEW_PICKER_PASSWORD for the preview worker")
        if password is None:
            password = LIVE_PASSWORDS[username]
    else:
        log_out(page)
        go(page, "#/login", 300)
        password = password if password is not None else PASSWORD
    page.fill("#sharedLoginUserUsernameInput", username)
    page.fill("#sharedLoginUserPasswordInput", password)
    page.click("form button[type=submit]")
    if live:
        section = "warehouse" if live == "warehouse-live" else "client"
        page.wait_for_url(f"**/{section}/redesign/index.html#/{section}/overview")
        page.wait_for_load_state("networkidle")
    else:
        page.wait_for_function("!location.hash.includes('/login')")
        page.wait_for_timeout(700)
