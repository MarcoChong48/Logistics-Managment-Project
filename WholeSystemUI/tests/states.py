"""Screenshots of the states between pages of one role: errors, windows, messages, the drawer and the total bar
(from AdminWebApp/tests/states.py).

Usage (the dev server must run on http://127.0.0.1:5174):

    python tests/states.py client 1440 900 test-output/client/states/1440
    python tests/states.py client 390 844 test-output/client/states/390
    python tests/states.py warehouse 1440 900 test-output/warehouse/states/1440
    python tests/states.py delivery 390 844 test-output/delivery/states/390

Each state is saved as one screenshot of the window, the way a person sees it. Exits with 1 on console errors.
"""

import base64
import json
import pathlib
import re
import sys

from playwright.sync_api import sync_playwright

from roles import BASE, PASSWORD, go, log_in

# A 2 x 2 PNG, the stand-in for a photo taken at the door (Delivery states).
PNG = "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg=="


def client_states(page, width, shot):
    page.fill("#sharedLoginUserUsernameInput", "client_0461")
    page.fill("#sharedLoginUserPasswordInput", "not-the-password")
    page.click("form button[type=submit]")
    page.wait_for_timeout(600)
    shot("s01-login-error")
    page.fill("#sharedLoginUserPasswordInput", PASSWORD)
    page.click("form button[type=submit]")
    page.wait_for_function("location.hash.includes('/client/overview')")
    page.wait_for_timeout(600)
    if width < 1024:
        page.get_by_role("button", name="Menu", exact=True).click()
        page.wait_for_timeout(300)
        shot("s02-phone-drawer")
        page.get_by_role("button", name="Close menu").click()
        page.wait_for_timeout(200)

    dialog = page.locator("dialog[open].lms-dialog")
    go(page, "#/client/orders/ORD-10260", 900)
    page.get_by_role("button", name="Cancel order").click()
    shot("s03-cancel-order-window")
    dialog.get_by_role("button", name="Close").click()

    go(page, "#/client/orders/ORD-10260/pay", 900)
    page.get_by_role("button", name=re.compile(r"^Pay HKD")).click()
    page.wait_for_timeout(800)
    shot("s04-test-payment-window")
    dialog.get_by_role("button", name="Use a declined test card").click()
    page.wait_for_timeout(1100)
    shot("s05-card-declined")
    dialog.get_by_role("button", name="Leave without paying").click()
    shot("s06-payment-left-open")

    go(page, "#/client/place-order", 1000)
    page.get_by_label("Quantity of Stoneware mug, 350 ml, oat").fill("99")
    page.get_by_label("Recipient name").fill("")
    page.get_by_role("button", name="Place order").click()
    page.wait_for_timeout(500)
    page.locator("#orderSummary").scroll_into_view_if_needed()
    shot("s07-place-order-problems")
    page.get_by_label("Quantity of Stoneware mug, 350 ml, oat").fill("2")
    page.get_by_label("Recipient name").fill("Ivy Moreau")
    if width < 1024:
        page.evaluate("window.scrollTo(0, 300)")
        shot("s08-total-bar")
    page.get_by_role("button", name="Place order").click()
    page.wait_for_timeout(1400)
    shot("s09-order-placed")

    go(page, "#/client/test-tools", 800)
    card = page.locator("section").filter(has=page.locator("h3:text-is('Lose the answer of the next order')")).last
    card.locator("button[type=submit]").click()
    page.wait_for_timeout(500)
    shot("s10-test-tool-result")
    go(page, "#/client/place-order", 1000)
    page.get_by_label("Quantity of Stoneware mug, 350 ml, moss").fill("1")
    page.get_by_role("button", name="Place order").click()
    page.wait_for_timeout(3200)
    page.locator("#orderSummary").scroll_into_view_if_needed()
    shot("s11-answer-lost-retry")
    page.locator("nav[aria-label='Client pages'] a[href='#/client/orders']").first.dispatch_event("click")
    page.wait_for_timeout(400)
    shot("s12-leave-this-order")
    dialog.get_by_role("button", name="Stay on this page").click()
    page.get_by_role("button", name="Retry the same order").click()
    page.wait_for_timeout(1400)

    go(page, "#/client/notifications", 900)
    page.get_by_role("button", name="Mark all as read").click()
    page.wait_for_timeout(300)
    shot("s13-toast-all-read")

    log_in(page, "client_0479")
    go(page, "#/client/orders/ORD-10245", 900)
    page.get_by_role("button", name="Change delivery details").click()
    shot("s14-change-delivery-details-window")
    dialog.get_by_label("Contact phone").fill("12")
    dialog.get_by_role("button", name="Save delivery details").click()
    page.wait_for_timeout(500)
    shot("s15-change-delivery-details-error")
    dialog.get_by_label("Contact phone").fill("5550 4321")
    dialog.get_by_role("button", name="Save delivery details").click()
    page.wait_for_timeout(900)
    shot("s16-delivery-details-saved")

    log_in(page, "client_0453")
    go(page, "#/client/test-tools", 800)
    card = page.locator("section").filter(has=page.locator("h3:text-is('Set an order to any status as an Admin')")).last
    for label, value in [("Order", "ORD-10222"), ("New status", "Cancelled"), ("When", "While I pay")]:
        field = card.get_by_label(label, exact=True)
        field.select_option(label=next(o for o in field.locator("option").all_inner_texts() if value in o))
    card.locator("button[type=submit]").click()
    page.wait_for_timeout(600)
    go(page, "#/client/orders/ORD-10222/pay", 900)
    page.get_by_role("button", name=re.compile(r"^Pay HKD")).click()
    dialog.get_by_role("button", name="Pay with a test card").click()
    page.wait_for_timeout(1600)
    shot("s17-payment-refunded")

    go(page, "#/client/account", 900)
    page.get_by_label("Contact phone").fill("12")
    page.get_by_role("button", name="Save delivery details").click()
    page.wait_for_timeout(500)
    shot("s18-account-field-error")


def warehouse_states(page, width, shot):
    def scan(code):
        field = page.get_by_label("Product code", exact=True)
        field.fill(code)
        field.press("Enter")
        page.wait_for_timeout(700)

    dialog = page.locator("dialog[open].lms-dialog")
    page.fill("#sharedLoginUserUsernameInput", "wh_picker_01")
    page.fill("#sharedLoginUserPasswordInput", PASSWORD)
    page.click("form button[type=submit]")
    page.wait_for_timeout(600)
    shot("s01-login-locked-worker")
    log_in(page, "wh_picker_02")
    if width < 1024:
        page.get_by_role("button", name="Menu", exact=True).click()
        page.wait_for_timeout(300)
        shot("s02-phone-drawer")
        page.get_by_role("button", name="Close menu").click()
        page.wait_for_timeout(200)

    go(page, "#/warehouse/tasks/ORD-10261", 1100)
    scan("SKU-1001")
    shot("s03-scan-accepted")
    scan("5550 0000 1234")
    shot("s04-scan-unknown-code")
    go(page, "#/warehouse/test-tools", 800)
    card = page.locator("section").filter(has=page.locator("h3:text-is('Lose the answer of the next change')")).last
    card.locator("button[type=submit]").click()
    page.wait_for_timeout(700)
    go(page, "#/warehouse/tasks/ORD-10261", 1100)
    scan("SKU-1002")
    shot("s05-answer-not-known")
    page.get_by_role("button", name="Retry the same scan").click()
    page.wait_for_timeout(900)
    page.get_by_role("button", name=re.compile("^Reverse pick of SKU-1001")).click()
    dialog.get_by_label("Reason").fill("ab")
    shot("s06-reverse-pick-window")
    dialog.get_by_role("button", name="Cancel", exact=True).click()
    page.get_by_role("button", name="Cancel picking").click()
    dialog.get_by_label("Reason").select_option(label="Items damaged")
    shot("s07-cancel-picking-window")
    dialog.get_by_role("button", name="Close", exact=True).click()
    scan("SKU-1009")
    page.get_by_role("button", name="Confirm packing").click()
    shot("s08-confirm-packing-window")
    dialog.get_by_role("button", name="Confirm packing").click()
    page.wait_for_timeout(900)
    shot("s09-packed-toast")

    go(page, "#/warehouse/returns/27", 1000)
    page.get_by_label("Package ID or QR", exact=True).fill("230")
    page.get_by_label("Package ID or QR", exact=True).press("Enter")
    for field in page.locator("input[id^=good-]").all():
        field.fill("1")
    page.locator("input[id^=good-]").first.fill("0")
    page.locator("input[id^=broken-]").first.fill("1")
    shot("s10-check-return-counted")
    page.get_by_role("button", name="Confirm check").click()
    shot("s11-check-return-window")
    dialog.get_by_role("button", name="Cancel", exact=True).click()

    go(page, "#/warehouse/stock?q=SKU-1018", 1000)
    page.get_by_role("button", name="Actions for SKU-1018").click()
    shot("s12-stock-menu")
    page.get_by_role("button", name="Record restock", exact=True).click()
    dialog.get_by_label("Units received").fill("6")
    shot("s13-restock-window")
    dialog.get_by_role("button", name="Cancel", exact=True).click()
    page.get_by_role("button", name="Actions for SKU-1018").click()
    page.get_by_role("button", name="Record count", exact=True).click()
    dialog.get_by_label("Counted units").fill("1")
    shot("s14-count-window")
    dialog.get_by_role("button", name="Cancel", exact=True).click()
    page.get_by_role("button", name="Actions for SKU-1018").click()
    page.get_by_role("button", name="Record broken items", exact=True).click()
    dialog.get_by_label("Broken units").fill("2")
    dialog.get_by_label("Reason").select_option(label="Other")
    shot("s15-broken-items-window")
    dialog.get_by_role("button", name="Cancel", exact=True).click()

    go(page, "#/warehouse/notifications", 900)
    page.get_by_role("button", name="Mark all as read").click()
    page.wait_for_timeout(600)
    shot("s17-notifications-marked-toast")
    go(page, "#/warehouse/history?q=ORD-99999", 900)
    shot("s18-history-filtered-to-nothing")


def delivery_states(page, width, shot):
    dialog = page.locator("dialog[open].lms-dialog")

    def scan(code):
        field = page.get_by_label("Package ID or QR", exact=True)
        field.fill(code)
        field.press("Enter")
        page.wait_for_timeout(1000)

    def tool(title, values=None):
        go(page, "#/delivery/test-tools", 900)
        card = page.locator("section").filter(has=page.locator(f"h3:text-is('{title}')")).last
        for label, value in (values or {}).items():
            field = card.get_by_label(label, exact=True)
            options = field.locator("option").all_inner_texts()
            field.select_option(label=next(o for o in options if value in o))
        card.locator("button[type=submit]").click()
        page.wait_for_timeout(1000)
        return card

    page.fill("#sharedLoginUserUsernameInput", "dl_driver_02")
    page.fill("#sharedLoginUserPasswordInput", PASSWORD)
    page.click("form button[type=submit]")
    page.wait_for_timeout(600)
    shot("s01-login-banned-worker")
    log_in(page, "dl_driver_04")
    if width < 1024:
        page.get_by_role("button", name="Menu", exact=True).click()
        page.wait_for_timeout(300)
        shot("s02-phone-drawer")
        page.get_by_role("button", name="Close menu").click()
        page.wait_for_timeout(200)

    go(page, "#/delivery/collect", 900)
    scan("TRACK 7781 2290")
    shot("s03-collect-unknown-code")
    scan("236")
    shot("s04-collect-package-of-another-worker")
    scan("221")
    shot("s05-collect-package-collected")
    page.get_by_role("button", name="Scan with camera").click()
    page.wait_for_timeout(1500)
    shot("s06-camera-window-no-camera")
    dialog.get_by_role("button", name="Type the code instead").click()
    page.wait_for_timeout(300)
    tool("Lose the answer of my next change")
    go(page, "#/delivery/collect", 900)
    scan("224")
    shot("s07-collect-answer-lost-retry")
    page.get_by_role("button", name="Retry the same scan").click()
    page.wait_for_timeout(1200)
    shot("s08-collect-every-package-collected")

    tool("Pack an order for me as the Warehouse")
    shot("s09-test-tool-result")
    page.get_by_role("button", name="Show the labels").click()
    page.wait_for_timeout(700)
    page.locator("section[aria-labelledby=labelsTitle]").scroll_into_view_if_needed()
    shot("s10-test-tools-labels")

    go(page, "#/delivery/deliveries", 1000)
    page.get_by_role("button", name="Start delivery of package 224").click()
    shot("s11-start-delivery-window")
    dialog.get_by_role("button", name="Start delivery").click()
    page.wait_for_timeout(1000)
    go(page, "#/delivery/deliveries/ORD-10238/outcome", 1000)
    page.locator("input[data-capture=camera]").set_input_files({"name": "door.png", "mimeType": "image/png", "buffer": base64.b64decode(PNG)})
    page.wait_for_timeout(1200)
    page.get_by_role("button", name="Add signature").click()
    box = dialog.locator("canvas").bounding_box()
    page.mouse.move(box["x"] + 30, box["y"] + 120)
    page.mouse.down()
    for i in range(1, 12):
        page.mouse.move(box["x"] + 30 + i * 22, box["y"] + 120 - 40 * ((-1) ** i), steps=2)
    page.mouse.up()
    shot("s12-signature-window")
    dialog.get_by_role("button", name="Save signature").click()
    page.wait_for_timeout(1200)
    shot("s13-proof-captured")
    page.get_by_role("button", name="Confirm delivered").click()
    shot("s14-confirm-delivered-window")
    dialog.get_by_role("button", name="Confirm delivered").click()
    page.wait_for_timeout(1200)
    shot("s15-delivered-on-the-overview")

    go(page, "#/delivery/deliveries/ORD-10242/outcome?outcome=failed", 1000)
    page.get_by_label("Reason").select_option(value="OTHER")
    shot("s16-failed-needs-note")
    page.get_by_label("Note (required for Other)").fill("dog at the gate")
    page.get_by_role("button", name="Record failed attempt").click()
    shot("s17-record-failed-window")
    dialog.get_by_role("button", name="Record failed attempt").click()
    page.wait_for_timeout(1200)
    shot("s18-delivery-failed-hand-back")
    page.get_by_role("button", name="Hand back to the warehouse").first.click()
    shot("s19-hand-back-window")
    dialog.get_by_role("button", name="Hand back to the warehouse").click()
    page.wait_for_timeout(1200)
    shot("s20-handed-back-awaiting-warehouse")

    tool("Set an order to any status as an Admin", {"Order": "ORD-10243", "New status": "Cancelled", "When": "During my next action"})
    go(page, "#/delivery/deliveries/ORD-10243", 1000)
    page.get_by_role("button", name="Start delivery").click()
    dialog.get_by_role("button", name="Start delivery").click()
    page.wait_for_timeout(1200)
    shot("s21-changed-by-an-admin")
    go(page, "#/delivery/returns", 1000)
    shot("s22-returns-bring-back-cancelled")
    go(page, "#/delivery/notifications", 900)
    shot("s23-notifications-bring-back")
    go(page, "#/delivery/overview", 1000)
    shot("s24-overview-packages-to-bring")

    go(page, "#/delivery/history?q=ORD-99999", 900)
    shot("s25-history-filtered-to-nothing")
    go(page, "#/delivery/notifications?show=unread", 900)
    shot("s26-notifications-unread-only")


def main():
    role, width, height, out = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), pathlib.Path(sys.argv[4])
    out.mkdir(parents=True, exist_ok=True)
    shots = []
    with sync_playwright() as p:
        browser = p.chromium.launch()
        phone = width < 768
        context = browser.new_context(viewport={"width": width, "height": height}, device_scale_factor=1, reduced_motion="reduce", is_mobile=phone, has_touch=phone)
        page = context.new_page()
        errors = []
        page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        page.on("pageerror", lambda e: errors.append(str(e)))

        def shot(name):
            page.wait_for_timeout(300)
            page.screenshot(path=str(out / f"{name}.png"))
            shots.append(name)

        page.goto(BASE + "#/login")
        page.wait_for_selector("#sharedLoginUserUsernameInput")
        {"client": client_states, "warehouse": warehouse_states, "delivery": delivery_states}[role](page, width, shot)
        browser.close()
    print(json.dumps({"role": role, "width": width, "shots": shots, "consoleErrors": errors}, indent=1))
    sys.exit(1 if errors else 0)


if __name__ == "__main__":
    main()
