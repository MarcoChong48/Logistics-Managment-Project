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
    shot("s04-test-payment-page")
    dialog.get_by_role("button", name="Use a declined test card").click()
    page.wait_for_timeout(1100)
    shot("s05-card-declined")
    dialog.get_by_role("button", name="Leave the payment page").click()
    shot("s06-items-held")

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

    log_in(page, "client_0453")
    go(page, "#/client/orders/ORD-10222", 900)
    page.get_by_role("button", name="Change delivery details").click()
    shot("s14-change-delivery-details-window")
    dialog.get_by_label("Contact phone").fill("12")
    dialog.get_by_role("button", name="Save delivery details").click()
    page.wait_for_timeout(500)
    shot("s15-change-delivery-details-error")
    dialog.get_by_role("button", name="Cancel", exact=True).click()
    page.get_by_role("button", name="Request redelivery").click()
    shot("s16-request-redelivery-window")
    dialog.get_by_role("button", name="Cancel", exact=True).click()
    page.get_by_role("button", name="Request cancellation").click()
    shot("s17-request-cancellation-window")
    dialog.get_by_role("button", name="Close", exact=True).click()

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
    card = page.locator("section").filter(has=page.locator("h3:text-is('Lose the answer of the next picking change')")).last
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
    page.get_by_role("button", name="Report shortage").click()
    shot("s07-report-shortage-window")
    dialog.get_by_role("button", name="Cancel", exact=True).click()
    scan("SKU-1009")
    page.get_by_role("button", name="Confirm packing").click()
    shot("s08-confirm-packing-window")
    dialog.get_by_role("button", name="Confirm packing").click()
    page.wait_for_timeout(900)
    shot("s09-packed-toast")
    page.get_by_role("button", name="Show package QR").click()
    page.wait_for_timeout(600)
    shot("s10-package-qr-window")
    dialog.get_by_role("button", name="Close").click()

    go(page, "#/warehouse/tasks/ORD-10244", 1100)
    page.get_by_role("button", name="Resolve after restock").click()
    shot("s11-resolve-after-restock-window")
    dialog.get_by_role("button", name="Cancel", exact=True).click()

    go(page, "#/warehouse/pickup-lists", 1000)
    page.get_by_role("button", name="Choose all").click()
    page.wait_for_timeout(200)
    shot("s12-pickup-packages-chosen")
    page.get_by_role("button", name="Release package PKG-10238 for a new list").click()
    shot("s13-release-window")
    dialog.get_by_role("button", name="Cancel", exact=True).click()

    go(page, "#/warehouse/returns/26", 1000)
    page.get_by_label("Package code", exact=True).fill("PKG-10252")
    page.get_by_label("Package code", exact=True).press("Enter")
    for field in page.locator("input[id^=received-]").all():
        field.fill("1")
    page.locator("input[id^=damaged-]").first.fill("1")
    page.get_by_role("button", name="Confirm receipt").click()
    page.wait_for_timeout(500)
    shot("s14-receive-return-problems")

    go(page, "#/warehouse/stock?q=SKU-1018", 1000)
    page.get_by_role("button", name="Actions for SKU-1018").click()
    page.get_by_role("button", name="Record restock", exact=True).click()
    dialog.get_by_label("Units received").fill("6")
    shot("s15-restock-window")
    dialog.get_by_role("button", name="Cancel", exact=True).click()
    page.get_by_role("button", name="Actions for SKU-1018").click()
    page.get_by_role("button", name="Record count", exact=True).click()
    dialog.get_by_label("Counted units").fill("0")
    shot("s16-count-window-shortfall")
    dialog.get_by_role("button", name="Cancel", exact=True).click()

    go(page, "#/warehouse/notifications", 900)
    page.get_by_role("button", name="Mark all as read").click()
    page.wait_for_timeout(600)
    shot("s17-notifications-marked-toast")
    go(page, "#/warehouse/history?q=ORD-99999", 900)
    shot("s18-history-filtered-to-nothing")


def delivery_states(page, width, shot):
    dialog = page.locator("dialog[open].lms-dialog")

    def scan(label, code):
        field = page.get_by_label(label, exact=True)
        field.fill(code)
        field.press("Enter")
        page.wait_for_timeout(900)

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
    log_in(page, "dl_driver_01")
    if width < 1024:
        page.get_by_role("button", name="Menu", exact=True).click()
        page.wait_for_timeout(300)
        shot("s02-phone-drawer")
        page.get_by_role("button", name="Close menu").click()
        page.wait_for_timeout(200)

    go(page, "#/delivery/test-tools", 900)
    page.get_by_role("button", name="Show the codes").click()
    page.wait_for_timeout(500)
    codes_card = page.locator("section").filter(has=page.locator("h3:text-is('Show the codes on my pickup lists')")).last
    codes_card.scroll_into_view_if_needed()
    shot("s03-test-tools-list-codes")
    code = re.search(r"Pickup list 6[\s\S]*?List code\s+(PL-[0-9a-f-]+)", codes_card.inner_text()).group(1)
    go(page, "#/delivery/pickup", 900)
    scan("List code", "TRACK 7781 2290")
    shot("s04-claim-unknown-code")
    scan("List code", code)
    shot("s05-claim-accepted")
    page.get_by_role("button", name="Scan with camera").click()
    page.wait_for_timeout(1500)
    shot("s06-camera-window-no-camera")
    dialog.get_by_role("button", name="Type the code instead").click()

    go(page, "#/delivery/pickup/6", 1000)
    scan("Package code", "PKG-10247")
    scan("Package code", "PKG-10255")
    shot("s07-package-collected")
    page.get_by_role("button", name="Close list").click()
    shot("s08-close-list-window")
    dialog.get_by_role("button", name="Cancel", exact=True).click()

    card = tool("Make a pickup list for me as the Warehouse", {"Package or order": "paid: pack it first"})
    shot("s09-test-tool-result")
    text = card.inner_text()
    new_code = re.search(r"PL-[0-9a-f-]+", text).group(0)
    new_id = re.search(r"Pickup list (\d+)", text).group(1)
    go(page, "#/delivery/pickup", 900)
    scan("List code", new_code)
    go(page, f"#/delivery/pickup/{new_id}", 1000)
    package = re.search(r"PKG-\d+", page.locator("main").inner_text()).group(0)
    page.get_by_role("button", name=f"Report problem with package {package}").click()
    dialog.get_by_label("Reason").select_option(value="OTHER")
    shot("s10-cannot-collect-window")
    dialog.get_by_role("button", name="Cancel", exact=True).click()
    tool("Lose the answer of my next change")
    go(page, f"#/delivery/pickup/{new_id}", 1000)
    scan("Package code", package)
    shot("s11-answer-lost-retry")
    page.get_by_role("button", name="Retry the same scan").click()
    page.wait_for_timeout(1000)

    go(page, "#/delivery/deliveries", 1000)
    page.get_by_role("button", name="Start delivery of order ORD-10255").click()
    shot("s12-start-delivery-window")
    dialog.get_by_role("button", name="Start delivery").click()
    page.wait_for_timeout(1000)
    go(page, "#/delivery/deliveries/ORD-10255/outcome", 1000)
    page.locator("input[data-capture=camera]").set_input_files({"name": "door.png", "mimeType": "image/png", "buffer": base64.b64decode(PNG)})
    page.wait_for_timeout(1200)
    page.get_by_role("button", name="Add signature").click()
    box = dialog.locator("canvas").bounding_box()
    page.mouse.move(box["x"] + 30, box["y"] + 120)
    page.mouse.down()
    for i in range(1, 12):
        page.mouse.move(box["x"] + 30 + i * 22, box["y"] + 120 - 40 * ((-1) ** i), steps=2)
    page.mouse.up()
    shot("s13-signature-window")
    dialog.get_by_role("button", name="Save signature").click()
    page.wait_for_timeout(1200)
    shot("s14-proof-captured")
    page.get_by_role("button", name="Confirm delivered").click()
    shot("s15-confirm-delivered-window")
    dialog.get_by_role("button", name="Confirm delivered").click()
    page.wait_for_timeout(1200)
    shot("s16-delivered-row-and-toast")

    go(page, "#/delivery/deliveries/ORD-10250/outcome?outcome=failed", 1000)
    page.get_by_label("Reason").select_option(value="OTHER")
    shot("s17-failed-needs-note")
    page.get_by_label("Note (required for Other)").fill("dog at the gate")
    page.get_by_role("button", name="Record failed attempt").click()
    shot("s18-record-failed-window")
    dialog.get_by_role("button", name="Record failed attempt").click()
    page.wait_for_timeout(1200)
    page.get_by_role("button", name="Report return").first.click()
    shot("s19-report-return-window")
    dialog.get_by_role("button", name="Cancel", exact=True).click()

    go(page, "#/delivery/history?q=ORD-99999", 900)
    shot("s20-history-filtered-to-nothing")
    go(page, "#/delivery/notifications?show=unread", 900)
    shot("s21-notifications-unread-only")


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
