"""Run TC-W01 to TC-W08 against the local Changes Preview with disposable fixtures."""

import argparse
import json
import os
from pathlib import Path
import re
import secrets
import subprocess
from urllib.parse import quote
from uuid import UUID

from playwright.sync_api import expect, sync_playwright

from flows_warehouse import dialog


ORIGIN = os.environ.get("LMS_PREVIEW_URL", "http://127.0.0.1:18097").rstrip("/")
WAREHOUSE = ORIGIN + "/warehouse/redesign/index.html#"
SESSION = "/api/shared/session"
LOGIN = "/shared/shared-login.html"
ORDER_API = "/api/warehouse/orders/"
ADMIN_TOOLS = "/api/admin/temporary-test/"
COOKIE = "LMS_CHANGES_PREVIEW_SESSION"
ROOT = Path(__file__).resolve().parents[2]
ACCOUNTS = {
    "admin_local": "ADMIN",
    "demo_picker": "WAREHOUSE_WORKER",
    "demo_driver": "DELIVERY_WORKER",
    "demo_driver_2": "DELIVERY_WORKER",
}


def get(client, path):
    response = client.get(ORIGIN + path)
    assert response.ok, f"GET {path}: {response.status}"
    return response.json()


def post(client, path, body=None, *, check=True):
    session = get(client, SESSION)
    header = session["sharedViewSessionSecurityTokenHeaderName"]
    token = session["sharedViewSessionSecurityToken"]
    response = client.post(ORIGIN + path, headers={header: token}, data=body)
    if not check:
        return response
    assert response.ok, f"POST {path}: {response.status} {response.json().get('code', '')}"
    return response.json()


def api_login(client, username, password, *, check=True):
    return post(client, "/api/shared/login", {
        "sharedLoginUserUsername": username,
        "sharedLoginUserPassword": password,
    }, check=check)


def replace_password(client, username, temporary, password):
    login = api_login(client, username, temporary)
    assert login["mustChangePassword"]
    assert any(cookie["name"] == COOKIE for cookie in client.storage_state()["cookies"])
    post(client, "/api/shared/change-password", {
        "sharedChangePasswordCurrentPassword": temporary,
        "sharedChangePasswordNewPassword": password,
        "sharedChangePasswordConfirmPassword": password,
    })


def provision(playwright, saved_passwords):
    """Use the same Admin Users and shared first-login APIs as the preview pages."""
    settings = dict(line.split("=", 1) for line in (ROOT / ".env").read_text(encoding="utf-8").splitlines()
                    if "=" in line and not line.startswith("#"))
    if saved_passwords.exists():
        passwords = json.loads(saved_passwords.read_text(encoding="utf-8"))
    else:
        passwords = {name: "WhPreview7!" + secrets.token_hex(12) for name in ACCOUNTS}
        saved_passwords.write_text(json.dumps(passwords), encoding="utf-8")
    admin = playwright.request.new_context()
    username = settings["LMS_BOOTSTRAP_ADMIN_USERNAME"]
    password = settings["LMS_CHANGES_PREVIEW_ADMIN_PASSWORD"]
    if not api_login(admin, username, password, check=False).ok:
        replace_password(admin, username, settings["LMS_BOOTSTRAP_ADMIN_TEMPORARY_PASSWORD"], password)
        api_login(admin, username, password)
    assert any(cookie["name"] == COOKIE for cookie in admin.storage_state()["cookies"])
    assert get(admin, SESSION)["sharedViewSessionTestModeIsEnabled"]
    for username, role in ACCOUNTS.items():
        if role == "ADMIN":
            continue
        user = playwright.request.new_context()
        if not api_login(user, username, passwords[username], check=False).ok:
            account = post(admin, "/api/admin/users", {
                "adminCreateUserUsername": username,
                "adminCreateUserRole": role,
            })
            replace_password(user, username, account["adminCreateUserTemporaryPassword"], passwords[username])
        user.dispose()
    return admin, passwords


def fixture_reference(message):
    return re.search(r"\bTEST-\d+\b", message).group()


def fixtures(admin):
    orders = post(admin, ADMIN_TOOLS + "sample-order-set")["message"]
    assigned = {"adminTemporaryCreatePickingOrderWorkerUsername": "demo_picker"}
    task = fixture_reference(post(admin, ADMIN_TOOLS + "picking-order", assigned)["message"])
    shortage = fixture_reference(post(admin, ADMIN_TOOLS + "picking-order", assigned)["message"])
    post(admin, ADMIN_TOOLS + "shortage-report", {
        "adminTemporaryCreateShortageReportOrderReference": shortage,
        "adminTemporaryCreateShortageReportMissingQuantity": 1,
    })
    foreign_message = post(admin, ADMIN_TOOLS + "worker-with-active-work")["message"]
    foreign = re.search(r"Picking orders: (TEST-\d+), (TEST-\d+)", foreign_message)
    extra_reassignment = fixture_reference(post(admin, ADMIN_TOOLS + "picking-order", {})["message"])
    available = re.search(r"(TEST-\d+) \(Ready for picking\)", orders).group(1)
    return {"task": task, "shortage": shortage, "refused": foreign[1], "reassignment": foreign[2],
            "extraReassignment": extra_reassignment, "available": available}


def browser_login(page, username, passwords, address=LOGIN):
    page.goto(ORIGIN + address)
    page.locator("#sharedLoginUserUsernameInput").fill(username)
    page.locator("#sharedLoginUserPasswordInput").fill(passwords[username])
    page.locator("form button[type=submit]").click()
    page.wait_for_function("location.pathname !== '/shared/shared-login.html'")
    assert get(page.request, SESSION)["username"] == username
    assert any(cookie["name"] == COOKIE for cookie in page.context.cookies())


def visit(page, route):
    page.goto(WAREHOUSE + route)
    page.wait_for_load_state("networkidle")
    expect(page.locator("main h1")).to_be_visible()


def task_url(reference):
    return "/warehouse/tasks/" + quote(reference, safe="")


def task(page, reference):
    return get(page.request, ORDER_API + reference + "/picking-task")


def picked(task_answer):
    return sum(line["pickedQuantity"] for line in task_answer["lineList"])


def scan(page, code, feedback=None):
    edit = page.get_by_label("Product code", exact=True)
    edit.fill(code)
    edit.press("Enter")
    if feedback:
        expect(page.locator("main [aria-live=polite][aria-atomic=true]").first).to_contain_text(feedback)


def db_row(query):
    stack = [
        "docker", "compose", "-p", os.environ.get("LMS_CHANGES_TEST_PROJECT", "lms-changes-preview"),
        "-f", "compose.yaml", "-f", "deploy/compose/compose.delivery-integration.yaml", "-f", "deploy/compose/compose.changes-preview.yaml",
    ]
    result = subprocess.run(
        [*stack, "exec", "-T", "db", "psql", "-XAt", "-v", "ON_ERROR_STOP=1",
         "-U", "lms", "-d", "lms_changes_preview", "-c", query],
        check=True, capture_output=True, text=True, cwd=ROOT,
    )
    return result.stdout.strip()


def order_scan_count(reference, result, predicate="TRUE"):
    assert re.fullmatch(r"TEST-\d+", reference)
    assert result in {"ACCEPTED", "REVERSED"}
    return int(db_row(f"""
        SELECT COUNT(*) FROM picking_scan_history scan
        JOIN picking_task task USING (picking_task_id)
        JOIN customer_order orders USING (order_id)
        WHERE orders.order_reference = '{reference}' AND scan.result = '{result}' AND ({predicate})
    """))


def check_landing(page, passwords, reference):
    old = "/warehouse/warehouse-available-orders.html"
    browser_login(page, "demo_picker", passwords, old)
    page.wait_for_url(WAREHOUSE + "/warehouse/overview")
    expect(page.get_by_role("heading", name="Overview", exact=True)).to_be_visible()
    summary = get(page.request, "/api/warehouse/summary")
    work = get(page.request, "/api/warehouse/work")
    for route, name, count, words in (
        ("tasks", "My orders", summary["myTaskCount"], "in progress"),
        ("available", "Available orders", summary["availableOrderCount"], "ready for picking"),
        ("ready-for-pickup", "Ready for pickup", work["readyForPickup"], "waiting"),
        ("returns", "Returns", work["returnsToCheck"], "to check"),
    ):
        link = page.locator(f"nav[aria-label='Warehouse pages'] a[href='#/warehouse/{route}']").first
        expect(link).to_have_accessible_name(f"{name}, {count} {words}" if count else name)
    activity = get(page.request, "/api/warehouse/activity")
    packed_today = sum(row["kind"] == "PACKED" for row in activity["activityRowList"])
    expect(page.get_by_text(re.compile(rf"\b{packed_today} packed today, \d+ still open\b")).first).to_be_visible()
    for legacy, route in [
        (old, "/warehouse/available"),
        ("/warehouse/warehouse-my-orders.html", "/warehouse/tasks"),
        (f"/warehouse/warehouse-picking-task.html?order={reference}", task_url(reference)),
        ("/warehouse/warehouse-notifications.html", "/warehouse/notifications"),
        (f"/warehouse/warehouse-order-history.html?order={reference}", f"/warehouse/history?q={reference}"),
        ("/warehouse/warehouse-scan-log.html", "/warehouse/scan-log"),
    ]:
        page.goto(ORIGIN + legacy)
        page.wait_for_url(WAREHOUSE + route)


def check_first_scan(page, reference):
    visit(page, "/warehouse/available")
    page.get_by_role("link", name=f"Start picking order {reference}").click()
    initial = task(page, reference)
    assert initial["orderStatus"] == "READY_FOR_PICKING" and not initial["isMine"]
    private = "Synthetic street 5550 0000 1234"
    sku = initial["lineList"][0]["sku"]
    scan(page, private, "[unknown code]")
    scan(page, "TEST-NOT-IN-THIS-ORDER", "is not in this order")
    assert task(page, reference)["orderStatus"] == "READY_FOR_PICKING"
    scan(page, sku.lower(), "Picked 1 unit of")
    expect(page.locator("#taskProgress")).to_contain_text("1 of")
    assert task(page, reference)["isMine"]
    visit(page, "/warehouse/scan-log")
    expect(page.locator("main")).not_to_contain_text("Synthetic street")
    expect(page.locator("main")).not_to_contain_text("5550 0000 1234")
    expect(page.locator("main")).to_contain_text("[unknown code]")


def check_replay(page, reference):
    visit(page, task_url(reference))
    initial = task(page, reference)
    sku = next(line["sku"] for line in initial["lineList"] if line["pickedQuantity"] < line["orderedQuantity"])
    initial_rows = order_scan_count(reference, "ACCEPTED")
    requests = []
    url = "**/picking-task/scans"

    def lose_answer(route):
        requests.append(route.request.post_data_json)
        saved = route.fetch()
        assert saved.ok and saved.json()["result"] == "ACCEPTED"
        route.abort()

    page.route(url, lose_answer, times=1)
    scan(page, sku, "The answer did not arrive")
    expect(page.locator("main")).to_contain_text("Retry the last change first")
    page.reload()
    retry = page.get_by_role("button", name="Retry the same scan")
    expect(retry).to_be_visible()
    with page.expect_request(lambda request: request.url.endswith("/picking-task/scans")) as replay:
        retry.click()
    assert replay.value.post_data_json == requests[0]
    expect(page.get_by_label("Product code", exact=True)).to_be_enabled()
    assert picked(task(page, reference)) == picked(initial) + 1
    assert order_scan_count(reference, "ACCEPTED") == initial_rows + 1
    request_id = UUID(requests[0]["requestId"])
    assert db_row(f"SELECT COUNT(*) FROM warehouse_picking_command WHERE request_id = '{request_id}'") == "1"
    return str(request_id)


def check_reversal(page, reference):
    initial = task(page, reference)
    sku = next(line["sku"] for line in initial["lineList"] if line["pickedQuantity"] > 0)
    page.get_by_role("button", name=re.compile("^Reverse pick of " + re.escape(sku))).click()
    modal = dialog(page)
    reason = modal.get_by_label("Reason", exact=True)
    button = modal.get_by_role("button", name="Reverse 1 pick")
    reason.fill("bad")
    expect(button).to_be_disabled()
    reason.fill("Wrong item confirmed during preview")
    button.click()
    expect(modal).to_have_count(0)
    assert picked(task(page, reference)) == picked(initial) - 1
    assert order_scan_count(reference, "REVERSED",
                            "scan.original_scan_id IS NOT NULL AND scan.reason = 'Wrong item confirmed during preview'") == 1


def check_pack_and_handoff(playwright, browser, page, reference, passwords, admin):
    initial = task(page, reference)
    for line in initial["lineList"]:
        for _ in range(line["orderedQuantity"] - line["pickedQuantity"]):
            with page.expect_response(lambda response: response.url.endswith("/picking-task/scans")) as scan_response:
                scan(page, line["sku"])
            assert scan_response.value.json()["result"] == "ACCEPTED"
    assert task(page, reference)["orderStatus"] == "PICKING"
    page.get_by_role("button", name="Confirm packing", exact=True).click()
    modal = dialog(page)
    expect(modal).to_be_visible()
    modal.get_by_role("button", name="Confirm packing", exact=True).click()
    label = page.locator("section[aria-labelledby=packageTitle]")
    expect(label).to_be_visible()
    current = task(page, reference)["packing"]
    package_id = int(current["packageID"])
    package = current["packageCode"]
    assert get(page.request, ORDER_API + reference + "/package")["packageQrCode"] == package
    expect(label).to_contain_text(str(package_id))
    expect(label).to_contain_text(package)
    expect(label.get_by_role("button", name="Print label")).to_be_visible()
    assignment = db_row(f"""SELECT user_id || '|' || username FROM delivery_package
        JOIN app_user ON user_id = assigned_delivery_user_id WHERE package_id = {package_id}""")
    worker_id, worker = assignment.split("|")
    expect(label).to_contain_text(f"{worker} collects the package.")
    driver_passwords = passwords
    if worker not in passwords:
        # Reused preview volumes can still have generated Delivery Worker fixtures.
        assert worker == f"test_delivery_{worker_id}" and worker_id.isdecimal()
        reset = post(admin, f"/api/admin/users/{worker_id}/reset-password", {
            "adminResetPasswordIdentityIsConfirmed": True,
            "adminResetPasswordIdentityCheckMethod": "Generated test worker in the isolated Changes Preview",
        })
        password = "WhPreview7!" + secrets.token_hex(12)
        client = playwright.request.new_context()
        replace_password(client, worker, reset["adminResetPasswordTemporaryPassword"], password)
        client.dispose()
        driver_passwords = {worker: password}
    with browser.new_context() as context:
        driver = context.new_page()
        browser_login(driver, worker, driver_passwords)
        driver.goto(ORIGIN + "/delivery/redesign/index.html#/delivery/collect")
        expect(driver.get_by_role("link", name=re.compile(rf" in package {package_id}$"))).to_be_visible()
        field = driver.get_by_label("Package ID or QR", exact=True)
        field.fill(str(package_id))
        with driver.expect_response(lambda response: response.url.endswith("/api/delivery/packages/collect")) as collection:
            field.press("Enter")
        assert collection.value.ok and int(collection.value.json()["packageId"]) == package_id
    assert db_row(f"""SELECT username FROM delivery_package JOIN app_user ON user_id = current_handler_user_id
        WHERE package_id = {package_id} AND custody_status = 'DELIVERY'""") == worker
    return {"package": package, "packageId": package_id, "driver": worker}


def check_shortage(page, cases):
    visit(page, task_url(cases["refused"]))
    expect(page.locator("main")).to_contain_text("is being picked by another worker")
    expect(page.locator(f"main a[href='#/warehouse/history/{cases['refused']}']")).to_be_visible()
    visit(page, task_url(cases["shortage"]))
    expect(page.locator("main")).to_contain_text("A shortage case of this order waits for an Admin.")
    expect(page.get_by_role("button", name="Confirm packing")).to_have_attribute("aria-disabled", "true")
    assert not task(page, cases["shortage"])["canConfirmPacking"]


def check_notifications_and_history(page, admin, cases):
    picker_id = db_row("SELECT user_id FROM app_user WHERE username = 'demo_picker'")
    for reference in (cases["reassignment"], cases["extraReassignment"]):
        assert re.fullmatch(r"TEST-\d+", reference)
        task_id = db_row(f"""SELECT picking_task_id FROM picking_task
            JOIN customer_order USING (order_id) WHERE order_reference = '{reference}'""")
        post(admin, f"/api/admin/picking-tasks/{int(task_id)}/reassign", {
            "adminReassignPickingTaskNewWorkerUserID": int(picker_id),
            "adminReassignPickingTaskReason": "Warehouse preview reassignment check",
        })
    visit(page, "/warehouse/notifications")
    expect(page.locator("main")).to_contain_text("Task assigned to you")
    expect(page.locator("main")).to_contain_text("New")
    notice = page.get_by_role("button", name=re.compile("^Mark as read")).first
    with page.expect_response(lambda response: response.url.endswith("/read")) as marked:
        notice.click()
    assert marked.value.ok
    mark_all = page.get_by_role("button", name="Mark all as read")
    with page.expect_response(lambda response: response.url.endswith("/read-all")) as marked:
        mark_all.click()
    assert marked.value.ok
    assert get(page.request, "/api/warehouse/summary")["unreadAdminNotificationCount"] == 0
    notifications = page.locator("nav[aria-label='Warehouse pages'] a[href='#/warehouse/notifications']").first
    expect(notifications).to_have_accessible_name("Notifications")
    visit(page, "/warehouse/history")
    page.locator("#historyQuery").fill(cases["packed"])
    page.locator("#historyStatus").select_option("SHIPPED")
    page.wait_for_url(re.compile(r"q=.*status=SHIPPED"))
    page.get_by_role("link", name=f"Open order {cases['packed']}").click()
    expect(page.get_by_role("heading", name="Where the order is", exact=True)).to_be_visible()
    expect(page.get_by_role("heading", name="Items", exact=True)).to_be_visible()
    expect(page.get_by_role("heading", name="Order activity", exact=True)).to_be_visible()
    page.get_by_role("button", name="Show order QR").click()
    expect(dialog(page)).to_contain_text(cases["packed"])
    dialog(page).get_by_role("button", name="Close", exact=True).click()
    expect(page.locator("main")).not_to_contain_text("Recipient")
    page.get_by_role("link", name="View packing and pickup").click()
    expect(page.get_by_text(f"Collected by {cases['driver']}", exact=False).first).to_be_visible()


def check_scanner_layout(browser, passwords, admin):
    viewport_cases = []
    for width, height in [(1024, 768), (768, 1024), (390, 844)]:
        reference = fixture_reference(post(admin, ADMIN_TOOLS + "picking-order", {
            "adminTemporaryCreatePickingOrderWorkerUsername": "demo_picker",
        })["message"])
        with browser.new_context(viewport={"width": width, "height": height}, is_mobile=width < 768,
                                 has_touch=width < 768) as context:
            page = context.new_page()
            browser_login(page, "demo_picker", passwords)
            visit(page, task_url(reference))
            initial = task(page, reference)
            skus = [line["sku"] for line in initial["lineList"]
                    for _ in range(line["orderedQuantity"] - line["pickedQuantity"])]
            assert len(skus) >= 2
            request_bodies = []
            waiting = []

            def observe(route):
                request_bodies.append(route.request.post_data_json)
                if len(request_bodies) == 1:
                    waiting.append(route)
                else:
                    route.fulfill(response=route.fetch())

            page.route("**/picking-task/scans", observe)
            field = page.get_by_label("Product code", exact=True)
            scan(page, skus[0])
            expect(page.locator("main")).to_contain_text("Checking")
            scan(page, skus[1])
            expect(page.locator("main")).to_contain_text("1 more code waits")
            assert len(waiting) == 1
            waiting[0].fulfill(response=waiting[0].fetch())
            expect(page.locator("#taskProgress")).to_contain_text(f"{picked(initial) + 2} of")
            expect(field).to_be_focused()
            expect(field).to_have_value("")
            assert [row["scannedIdentifier"] for row in request_bodies] == skus[:2]
            assert page.evaluate("document.documentElement.scrollWidth === document.documentElement.clientWidth")
            expect(page.get_by_role("button", name="Confirm packing")).to_be_visible()
            viewport_cases.append({"viewport": [width, height], "order": reference})
    return viewport_cases


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=Path("test-output/warehouse-live"))
    options = parser.parse_args()
    options.output.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as playwright:
        health = playwright.request.new_context()
        assert get(health, "/api/shared/health")["sharedCheckSystemHealthTestModeIsEnabled"]
        assert db_row("SELECT current_database()") == "lms_changes_preview"
        health.dispose()
        admin, passwords = provision(playwright, options.output / ".fixture-passwords.json")
        cases = fixtures(admin)
        browser = playwright.chromium.launch()
        with browser.new_context(viewport={"width": 1440, "height": 900}) as context:
            page = context.new_page()
            check_landing(page, passwords, cases["task"])
            print("PASS TC-W01", flush=True)
            check_first_scan(page, cases["available"])
            cases["packed"] = cases["available"]
            print("PASS TC-W02", flush=True)
            cases["replayRequestId"] = check_replay(page, cases["packed"])
            print("PASS TC-W03", flush=True)
            check_reversal(page, cases["packed"])
            print("PASS TC-W04", flush=True)
            cases.update(check_pack_and_handoff(playwright, browser, page, cases["packed"], passwords, admin))
            print("PASS TC-W05", flush=True)
            check_shortage(page, cases)
            print("PASS TC-W06", flush=True)
            check_notifications_and_history(page, admin, cases)
            print("PASS TC-W07", flush=True)
            cases["scannerViewports"] = check_scanner_layout(browser, passwords, admin)
            print("PASS TC-W08", flush=True)
        browser.close()
        visual_orders = post(admin, ADMIN_TOOLS + "sample-order-set")["message"]
        cases["availableVisual"] = re.search(r"(TEST-\d+) \(Ready for picking\)", visual_orders).group(1)
        admin.dispose()
    (options.output / "references.json").write_text(json.dumps(cases, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
