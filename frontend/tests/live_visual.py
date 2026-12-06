"""Screenshots, the layout check and the accessibility scan of the Admin pages on the live preview (port 18097).

    python tests/live_visual.py 1440 900
    python tests/live_visual.py 390 844
    python tests/live_visual.py 390 844 order-cancelled,notifications    (only these)

The preview must run (`scripts/Start-ChangesPreview.ps1`) and hold one sample order per status; the script makes a set with the Admin test tool when
one is missing. The pictures go to `test-output/live/<width>/`. The checks are those of `screenshots.py` (sideways scroll, spill, cut-off text,
small touch targets) and `a11y_scan.py` (names, labels, headings, icons). It exits with 1 when a page has a problem.
"""

import json
import pathlib
import sys

from playwright.sync_api import sync_playwright

import live
from a11y_scan import SCAN
from screenshots import LAYOUT_CHECK
from live import BASE

STATUSES = ["AWAITING_PAYMENT", "READY_FOR_PICKING", "PICKING", "PICKING_FAILED", "READY_FOR_PICKUP", "SHIPPED", "OUT_FOR_DELIVERY",
            "DELIVERY_FAILED", "AWAITING_WAREHOUSE", "READY_FOR_REDELIVERY", "RETURN_DAMAGED", "DELIVERED", "CANCELLED"]


def newest(api, status):
    rows = api.get("/api/admin/orders", adminSearchOrderOrderStatus=status)["adminSearchOrderRowList"]
    return rows[0]["orderID"] if rows else None


def pages(api):
    orders = {status: newest(api, status) for status in STATUSES}
    if None in orders.values():
        api.tool("sample-order-set")
        orders = {status: newest(api, status) for status in STATUSES}
    recorded = next((row["orderID"] for status in STATUSES for row in api.get("/api/admin/orders", adminSearchOrderOrderStatus=status)["adminSearchOrderRowList"]
                     if any(p["adminViewOrderPaymentRecordedByUsername"] for p in api.get(f"/api/admin/orders/{row['orderID']}")["adminViewOrderPaymentList"])), None)
    result = [
        ("dashboard", "dashboard", None), ("warehouse-cases", "warehouse-cases", None), ("delivery-cases", "delivery-cases", None),
        ("delivery-cases-damaged", "delivery-cases?show=RETURN_DAMAGED", None), ("refunds", "refunds", None), ("notifications", "notifications", None),
        ("users", "users", None), ("products", "products", None), ("orders", "orders", None), ("logs", "logs?action=ORDER_STATUS_CHANGED", None),
        ("test-tools", "test-tools", None),
    ]
    result += [(f"order-{status.lower().replace('_', '-')}", f"orders/{orders[status]}", None) for status in STATUSES]
    if recorded:
        result.append(("order-recorded-payment", f"orders/{recorded}", None))
    result += [
        ("window-status", f"orders/{orders['SHIPPED']}", choose_status("CANCELLED")),
        ("window-status-worker", f"orders/{orders['READY_FOR_PICKING']}", choose_status("SHIPPED")),
        ("window-status-empty", f"orders/{orders['DELIVERED']}", press("Change status")),
        ("window-cancel-failed", f"orders/{orders['PICKING_FAILED']}", press("Refund and cancel")),
        ("window-worker", f"orders/{orders['READY_FOR_REDELIVERY']}", press("Change Delivery Worker")),
    ]
    driver = next(w["username"] for w in api.get("/api/admin/held-packages/worker-workload")["adminViewDeliveryWorkerWorkloadRowList"] if w["adminViewDeliveryWorkerWorkloadWaitingPackageCount"])
    result += [("window-user", f"users?q={driver}", user_action(driver, "View")), ("window-user-ban", f"users?q={driver}", user_action(driver, "Ban"))]
    return result


def press(name):
    def run(page):
        page.get_by_role("button", name=name, exact=True).first.click()
        page.wait_for_timeout(700)
    return run


def user_action(username, action):
    def run(page):
        page.get_by_role("button", name=f"Actions for {username}").click()
        page.get_by_role("button", name=action, exact=True).click()
        page.wait_for_timeout(700)
    return run


def choose_status(status):
    def run(page):
        page.get_by_role("button", name="Change status", exact=True).click()
        page.get_by_label("New status").select_option(status)
        page.locator("dialog[open] section li").first.wait_for()
        page.wait_for_timeout(300)
    return run


def main():
    width, height = int(sys.argv[1]), int(sys.argv[2])
    only = set(sys.argv[3].split(",")) if len(sys.argv) > 3 else None
    phone = width < 768
    out = pathlib.Path(__file__).resolve().parents[1] / "test-output" / "live" / str(width)
    out.mkdir(parents=True, exist_ok=True)
    todo = [entry for entry in pages(live.admin()) if not only or entry[0] in only]
    problems, errors = {}, []
    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_context(viewport={"width": width, "height": height}, reduced_motion="reduce", is_mobile=phone, has_touch=phone).new_page()
        live.log_in(page)
        page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        page.on("pageerror", lambda e: errors.append(str(e)))
        for name, route, act in todo:
            # The frame's own address, so that the hash change opens the page anew also after a window.
            page.goto(f"{BASE}/admin/redesign/index.html#/admin/{route}")
            page.reload()
            page.wait_for_selector("h1", state="visible")
            page.wait_for_load_state("networkidle")
            page.wait_for_timeout(300)
            if act:
                act(page)
            page.mouse.move(width // 2, 8)
            layout = page.evaluate(LAYOUT_CHECK, phone)
            layout["sidewaysScroll"] = page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
            scan = page.evaluate(SCAN)
            found = {k: v for k, v in {**layout, **scan}.items() if (k == "h1" and v != 1) or (k != "h1" and v)}
            if found:
                problems[name] = found
            page.screenshot(path=str(out / f"{name}.png"), full_page=not act)
        browser.close()
    print(json.dumps({"width": width, "pages": len(todo), "problems": problems, "consoleErrors": errors}, indent=1, ensure_ascii=False))
    sys.exit(1 if problems or errors else 0)


if __name__ == "__main__":
    main()
