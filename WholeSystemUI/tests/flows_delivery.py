"""End-to-end checks of the Delivery Worker pages of the WholeSystemUI app (Playwright, Chromium).

Run with the dev server on http://127.0.0.1:5174:

    python tests/flows_delivery.py            # desktop, 1440 x 900
    python tests/flows_delivery.py 390 844    # phone (also 768 1024 and 1024 768)

Every function of the current Delivery pages is exercised (MASTER 17.6): log in and the shared pages, the frame and
its counters, the Overview and its next step, Pickup (claim a list by its code, wrong and foreign codes, the camera
window), the pickup list (collect by scan, unknown and wrong codes, the lost-answer retry, cannot collect, close list
and its replacement list), My deliveries (search, filters, saved filters on the device, start delivery), Record
outcome (signature and photo proof, refused files, delivered, failed with its reason and note), Returns (report a
return and its records), the delivery page and its privacy rule, Attempt history (filters and proof), Notifications
and reviews, Decisions and integrations, and the test tools. It also checks what the Client and the Warehouse see of
the Delivery Worker's work. Prints PASS or FAIL per check; exits with 1 when a check fails.
"""

import base64
import re
import sys

from playwright.sync_api import Page, sync_playwright

from roles import BASE, PASSWORD, go, log_in, log_out

results: list[tuple[str, bool, str]] = []

# A 2 x 2 PNG, the stand-in for a photo taken at the door.
PNG = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==")


def check(name: str, condition: bool, detail: str = "") -> None:
    results.append((name, bool(condition), detail))
    print(("PASS " if condition else "FAIL ") + name + (f"  ({detail})" if detail and not condition else ""))


def norm(text: str) -> str:
    return text.replace(" ", " ")


def main_text(page: Page) -> str:
    return norm(page.locator("main").inner_text())


def toast_text(page: Page) -> str:
    page.wait_for_timeout(500)
    return norm(" ".join(page.locator("[role=status]").all_inner_texts()))


def dialog(page: Page):
    return page.locator("dialog[open].lms-dialog")


def counter(page: Page, href: str) -> str:
    return page.locator(f"nav[aria-label='Delivery pages'] a[href='#{href}']").first.get_attribute("aria-label") or ""


def answer(page: Page) -> str:
    return norm(page.locator("main [aria-live=polite][aria-atomic=true]").first.inner_text())


def scan(page: Page, label: str, code: str, wait: int = 900) -> str:
    field = page.get_by_label(label, exact=True)
    field.fill(code)
    field.press("Enter")
    page.wait_for_timeout(wait)
    return answer(page)


def run_tool(page: Page, tool_title: str, values: dict[str, str] | None = None) -> str:
    go(page, "#/delivery/test-tools", 900)
    card = page.locator("section").filter(has=page.locator(f"h3:text-is('{tool_title}')")).last
    for label, value in (values or {}).items():
        field = card.get_by_label(label, exact=True)
        if value.startswith("="):
            field.select_option(value=value[1:])
        elif value.startswith("~"):
            options = field.locator("option").all_inner_texts()
            match = next((o for o in options if value[1:] in o), None)
            if match:
                field.select_option(label=match)
        else:
            field.select_option(label=value)
    card.locator("button[type=submit]").click()
    page.wait_for_timeout(1000)
    return norm(card.inner_text())


def list_codes(page: Page) -> dict[str, str]:
    """The list codes of the logged-in worker's open lists, read from the codes card of the Test tools."""
    go(page, "#/delivery/test-tools", 900)
    page.get_by_role("button", name="Show the codes").click()
    page.wait_for_timeout(600)
    text = page.locator("section").filter(has=page.locator("h3:text-is('Show the codes on my pickup lists')")).last.inner_text()
    codes = {}
    for m in re.finditer(r"Pickup list (\d+)[\s\S]*?List code\s+(PL-[0-9a-f-]+)", text):
        codes[m.group(1)] = m.group(2)
    return codes


def draw_signature(page: Page) -> None:
    canvas = dialog(page).locator("canvas")
    box = canvas.bounding_box()
    x, y, w, h = box["x"], box["y"], box["width"], box["height"]
    page.mouse.move(x + w * 0.15, y + h * 0.6)
    page.mouse.down()
    for i in range(1, 12):
        page.mouse.move(x + w * (0.15 + i * 0.06), y + h * (0.6 - 0.25 * ((-1) ** i)), steps=2)
    page.mouse.up()
    page.wait_for_timeout(200)


def main() -> None:
    width = int(sys.argv[1]) if len(sys.argv) > 1 else 1440
    height = int(sys.argv[2]) if len(sys.argv) > 2 else 900
    phone = width < 768
    with sync_playwright() as p:
        browser = p.chromium.launch()
        context = browser.new_context(viewport={"width": width, "height": height}, reduced_motion="reduce", is_mobile=phone, has_touch=phone)
        page = context.new_page()
        errors: list[str] = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        page.goto(BASE + "#/login")
        page.wait_for_selector("#sharedLoginUserUsernameInput")

        # ----- log in, the shared pages and the frame
        check("login: Delivery sample accounts listed in test mode", all(t in page.content() for t in ["dl_driver_01", "dl_driver_03", "dl_driver_04", "dl_driver_02"]))
        page.fill("#sharedLoginUserUsernameInput", "dl_driver_02")
        page.fill("#sharedLoginUserPasswordInput", PASSWORD)
        page.click("form button[type=submit]")
        page.wait_for_timeout(700)
        check("login: a banned Delivery Worker is refused", "banned" in page.locator("#sharedLoginUserMessage").inner_text())

        # dl_driver_03's list code, for the "not yours" refusal below
        log_in(page, "dl_driver_03")
        foreign = list_codes(page).get("2", "")
        check("test tools: the codes card shows the list code of a claimed list", foreign.startswith("PL-"), foreign)

        log_in(page, "dl_driver_01")
        check("login: a Delivery Worker lands on the Overview", "/delivery/overview" in page.url, page.url)
        check("frame: wordmark, menu name and page title", "LMS Delivery" in page.content() and page.title() == "Overview - LMS Delivery")
        check("frame: Pickup counter (a list to claim)", counter(page, "/delivery/pickup") == "Pickup, 1 waiting", counter(page, "/delivery/pickup"))
        check("frame: My deliveries counter (3 on the way, 1 to start)", counter(page, "/delivery/deliveries") == "My deliveries, 4 to do", counter(page, "/delivery/deliveries"))
        check("frame: Today block counts the worker's own day", "0 delivered today, 4 still to go" in page.content())
        text = main_text(page)
        check("overview: count line says what waits", "4 deliveries to finish, 1 list to claim." in text, text[:120])
        check("overview: the next step is the oldest delivery on the way, with its address", "Next step" in text and "ORD-10235" in text and "Priya Costa" in text and page.get_by_role("link", name="Record outcome").count() > 0)
        check("overview: work to do, also check, today and the reviews", all(t in text for t in ["Work to do", "Also check", "Today", "With you now", "Reviews", "no scan for 30 minutes", "Reminder due"]))
        check("overview: the reassigned delivery is with you but marked", "Reassigned" in text and "ORD-10240" in text)
        go(page, "#/warehouse/overview", 800)
        check("roles: a Delivery Worker cannot open Warehouse pages", "notice=NOT_ALLOWED" in page.url, page.url)
        page.get_by_role("link", name="Back to your start page").click()
        page.wait_for_timeout(700)
        check("welcome: back to the Delivery start page", "/delivery/overview" in page.url, page.url)

        # ----- pickup: claim a list by its code
        codes = list_codes(page)
        own = codes.get("6", "")
        check("test tools: the codes card shows the code of the list assigned to me", own.startswith("PL-"), str(codes))
        go(page, "#/delivery/pickup", 900)
        text = main_text(page)
        check("pickup: the assigned list waits for its claim, the claimed list shows its progress", all(t in text for t in ["Pickup list 6", "Assigned to you", "Pickup list 1", "4 of 4", "No scan for 30 min"]))
        out = scan(page, "List code", "TRACK 7781 2290")
        check("pickup: an unknown code is refused", "not a pickup list" in out, out)
        out = scan(page, "List code", foreign)
        check("pickup: another worker's list is refused", "not assigned to you" in out, out)
        out = scan(page, "List code", own.upper())
        check("pickup: the assigned list is claimed by its code (typed in capitals)", "Pickup list 6 is yours" in out, out)
        check("pickup: the list's link to collect", page.get_by_role("link", name="Collect packages on pickup list 6").count() > 0)
        out = scan(page, "List code", own)
        check("pickup: claiming again says it is already yours", "already yours" in out, out)
        check("frame: Pickup counter now counts the package to collect", counter(page, "/delivery/pickup") == "Pickup, 1 waiting", counter(page, "/delivery/pickup"))
        page.get_by_role("button", name="Scan with camera").click()
        page.wait_for_timeout(1500)
        check("camera: the window opens, and without a camera it says so", "Scan the list QR" in dialog(page).inner_text() and "cannot be used here" in dialog(page).inner_text(), dialog(page).inner_text())
        dialog(page).get_by_role("button", name="Type the code instead").click()
        page.wait_for_timeout(300)
        check("camera: the window closes and the field has focus", page.evaluate("document.activeElement?.id") == "listCode")

        # ----- the pickup list: collect, refusals
        go(page, "#/delivery/pickup/6", 1000)
        check("pickup list: progress count before collecting", "0 of 1" in main_text(page))
        out = scan(page, "Package code", "PKG-10247")
        check("pickup list: a package of another list is refused", "is not on pickup list 6" in out, out)
        out = scan(page, "Package code", "5550 0000 1234")
        check("pickup list: a private number is shown as [unknown code]", "[unknown code]" in out and "5550" not in out, out)
        out = scan(page, "Package code", "pkg-10255")
        check("pickup list: the package is collected (typed in small letters)", "Collected PKG-10255 for order ORD-10255. 1 of 1 collected." in out, out)
        text = main_text(page)
        check("pickup list: Last scans with the results", "Last scans" in text and "Accepted" in text and "Rejected" in text)
        check("pickup list: nothing left to scan, Close list is the main button", "Close the list to finish the pickup." in text)
        page.get_by_role("button", name="Close list").click()
        page.wait_for_timeout(300)
        check("close list: the window lists what changes", "1 collected package stays with you" in dialog(page).inner_text())
        dialog(page).get_by_role("button", name="Close list").click()
        page.wait_for_timeout(1000)
        check("close list: the list is closed", "Pickup list 6 is closed." in toast_text(page) and "This list is closed" in main_text(page))

        # ----- my deliveries
        go(page, "#/delivery/deliveries", 1000)
        text = main_text(page)
        check("my deliveries: count line (one meaning of with you)", "6 packages with you: 3 out for delivery, 2 to start, 1 moved by an Admin." in text, text[:160])
        check("my deliveries: delivery details of a delivery that is mine, Call on those on the way", "Ivy Moreau" in text and "Lantern Lane" in text and page.locator("a[href^='tel:']").count() == 3)
        check("my deliveries: the reassigned delivery shows no details", "moved this delivery to another worker" in text)
        page.get_by_role("button", name=re.compile("^To start")).click()
        page.wait_for_timeout(400)
        check("my deliveries: the phase filter lives in the address", "show=start" in page.url and "ORD-10255" in main_text(page) and "ORD-10247" not in main_text(page))
        if page.get_by_placeholder("Search order, package or recipient…").count() == 0:
            page.get_by_role("button", name="Search", exact=True).click()
            page.wait_for_timeout(200)
        page.get_by_placeholder("Search order, package or recipient…").fill("ORD-10255")
        page.wait_for_timeout(400)
        page.get_by_role("button", name="Save this filter").click()
        page.wait_for_timeout(300)
        check("my deliveries: a filter of codes is saved on the device", page.get_by_role("button", name="Use the saved filter ORD-10255, To start").count() == 1)
        page.get_by_role("button", name="Clear filters").click()
        page.get_by_placeholder("Search order, package or recipient…").fill("Ivy")
        page.wait_for_timeout(300)
        check("privacy: a typed name never reaches the address", "Ivy" not in page.url and "Ivy Moreau" in main_text(page) and "Priya" not in main_text(page), page.url)
        page.get_by_role("button", name="Save this filter").click()
        page.wait_for_timeout(300)
        check("my deliveries: a name is never saved on the device", "Saved without the search words" in main_text(page))
        page.get_by_role("button", name="Use the saved filter ORD-10255, To start").click()
        page.wait_for_timeout(300)
        check("my deliveries: a saved filter is used again", "q=ORD-10255" in page.url)
        page.get_by_role("button", name="Clear saved").click()
        page.get_by_role("button", name="Clear filters").click()
        page.wait_for_timeout(300)

        # ----- start, proof, delivered
        page.get_by_role("button", name="Start delivery of order ORD-10255").click()
        page.wait_for_timeout(300)
        check("start: the window names the order and what changes", "Start delivery of order ORD-10255?" in dialog(page).inner_text())
        dialog(page).get_by_role("button", name="Start delivery").click()
        page.wait_for_timeout(1000)
        check("start: the order is out for delivery", "is out for delivery" in toast_text(page))
        go(page, "#/delivery/deliveries/ORD-10255/outcome", 1000)
        check("outcome: Confirm delivered waits for proof", page.get_by_role("button", name="Confirm delivered").get_attribute("aria-disabled") == "true" and "Add a signature or a photo first." in main_text(page))
        page.locator("input[data-capture=file]").set_input_files({"name": "note.txt", "mimeType": "text/plain", "buffer": b"hello"})
        page.wait_for_timeout(400)
        check("outcome: a file that is not a picture is refused in its box", "Choose a JPEG or PNG picture." in main_text(page))
        page.locator("input[data-capture=camera]").set_input_files({"name": "door.png", "mimeType": "image/png", "buffer": PNG})
        page.wait_for_timeout(1200)
        check("outcome: the photo fills its box with its time", "Photo saved." in main_text(page) and page.get_by_role("img", name=re.compile("^Delivery photo saved at")).count() == 1)
        page.get_by_role("button", name="Add signature").click()
        page.wait_for_timeout(300)
        check("signature: Save waits for ink", dialog(page).get_by_role("button", name="Save signature").is_disabled() and "Draw the signature to continue." in dialog(page).inner_text())
        draw_signature(page)
        dialog(page).get_by_role("button", name="Save signature").click()
        page.wait_for_timeout(1200)
        check("signature: the drawn signature fills its box", page.get_by_role("img", name=re.compile("^Recipient signature saved at")).count() == 1)
        check("outcome: each saved proof fills its own box", "Earlier captures" not in main_text(page))
        page.get_by_role("button", name="Remove from this delivery: the photo").click()
        page.wait_for_timeout(200)
        check("outcome: Remove takes the photo out of this delivery; it stays under Earlier captures", "No photo yet" in main_text(page) and "Earlier captures (1)" in main_text(page))
        page.get_by_role("button", name="Confirm delivered").click()
        page.wait_for_timeout(300)
        check("delivered: the window lists the proof and what changes", "Proof: the signature." in dialog(page).inner_text() and "leave your pages" in dialog(page).inner_text())
        dialog(page).get_by_role("button", name="Confirm delivered").click()
        page.wait_for_timeout(1300)
        check("delivered: the Overview counts it and shows the next step", "/delivery/overview?done=ORD-10255" in page.url and "Order ORD-10255 is delivered." in main_text(page) and "Your first delivery today" in main_text(page) and "Next step" in main_text(page), page.url)
        check("frame: Today counts the delivery", "1 delivered today, 4 still to go" in page.content())
        go(page, "#/delivery/deliveries/ORD-10255", 1000)
        text = main_text(page)
        check("privacy: a delivered order shows no address, phone or proof", "Delivery details are shown only while a delivery is yours to handle." in text and "Juniper" not in text and page.locator("a[href^='tel:']").count() == 0)
        check("delivery page: journey and history of the attempt", "Delivered. Saved proof:" in text and "Started the delivery." in text)

        # ----- failed with Other, then the return
        go(page, "#/delivery/deliveries/ORD-10247/outcome?outcome=failed", 1000)
        page.get_by_label("Reason").select_option(value="OTHER")
        check("failed: Other needs a note", "Type a note first" in main_text(page) and page.get_by_role("button", name="Record failed attempt").get_attribute("aria-disabled") == "true")
        page.get_by_label("Note (required for Other)").fill("dog at the gate, call 5550 0000 1234")
        page.get_by_role("button", name="Record failed attempt").click()
        page.wait_for_timeout(300)
        check("failed: the window says what the client is told", "The delivery could not be completed." in dialog(page).inner_text())
        dialog(page).get_by_role("button", name="Record failed attempt").click()
        page.wait_for_timeout(1300)
        text = main_text(page)
        check("failed: the order page asks for the return next", "/delivery/deliveries/ORD-10247" in page.url and "Bring the package back" in text, page.url)
        check("privacy: the worker's note hides a long number", "[hidden number]" in text and "5550 0000 1234" not in text)
        page.get_by_role("button", name="Report return").first.click()
        page.wait_for_timeout(300)
        check("return: the reason is filled in after a failed delivery", "after the failed delivery" in dialog(page).locator("textarea").input_value())
        dialog(page).get_by_role("button", name="Report return").click()
        page.wait_for_timeout(1100)
        check("return: reported, still with the worker", "is reported" in toast_text(page) and "On the way back" in main_text(page))
        check("frame: Returns counter (one to hand over)", counter(page, "/delivery/returns") == "Returns, 1 to bring back", counter(page, "/delivery/returns"))
        go(page, "#/delivery/returns", 1000)
        text = main_text(page)
        check("returns: the record waits for the warehouse; follow-ups of older returns", all(t in text for t in ["On the way back", "Waiting for client", "Waiting for Admin", "On hold", "Reminder due"]))

        # ----- the Warehouse and the Client see it
        log_in(page, "wh_picker_02")
        go(page, "#/warehouse/returns", 1000)
        check("warehouse: the reported return waits on Returns", "PKG-10247" in main_text(page))
        log_in(page, "client_0461")
        go(page, "#/client/orders/ORD-10247", 1000)
        check("client: the failed delivery with the standard words, never the note", "The delivery could not be completed." in main_text(page) and "dog at the gate" not in main_text(page))
        log_in(page, "client_0474")
        go(page, "#/client/orders/ORD-10255", 1000)
        check("client: the delivered order", "Delivered" in main_text(page))
        log_in(page, "dl_driver_01")

        # ----- lost answer and retry
        out = run_tool(page, "Lose the answer of my next change")
        check("test tools: lose the next answer", "will be lost" in out, out)
        go(page, "#/delivery/deliveries", 1000)
        page.get_by_role("button", name="Start delivery of order ORD-10249").click()
        dialog(page).get_by_role("button", name="Start delivery").click()
        page.wait_for_timeout(1000)
        check("lost answer: the window says it is not known", "The answer did not arrive" in dialog(page).inner_text())
        dialog(page).get_by_role("button", name="Start delivery").click()
        page.wait_for_timeout(1100)
        check("lost answer: the retry gets the saved answer", "is out for delivery" in toast_text(page))
        go(page, "#/delivery/history?q=ORD-10249", 1000)
        check("lost answer: one attempt only", "1 of" in main_text(page), main_text(page)[:80])

        # ----- test tools: a new list, a lost scan, receive, choice, approval, redelivery
        out = run_tool(page, "Make a pickup list for me as the Warehouse", {"Package or order": "~paid: pack it first"})
        check("test tools: a pickup list made for me", "is assigned to you" in out, out)
        new_code = re.search(r"PL-[0-9a-f-]+", out).group(0)
        new_id = re.search(r"Pickup list (\d+)", out).group(1)
        go(page, "#/delivery/pickup", 900)
        scan(page, "List code", new_code)
        go(page, f"#/delivery/pickup/{new_id}", 1000)
        package = re.search(r"PKG-\d+", main_text(page)).group(0)
        page.get_by_role("button", name=f"Report problem with package {package}").click()
        page.wait_for_timeout(300)
        check("cannot collect: the window needs a reason", dialog(page).get_by_role("button", name="Report problem").is_disabled())
        dialog(page).get_by_label("Reason").select_option(value="PACKAGING_DAMAGED")
        check("cannot collect: the window says what happens to the package", "repacks it" in dialog(page).inner_text())
        dialog(page).get_by_role("button", name="Cancel").click()
        run_tool(page, "Lose the answer of my next change")
        go(page, f"#/delivery/pickup/{new_id}", 1000)
        scan(page, "Package code", package)
        check("lost answer: the scan offers Retry the same scan", page.get_by_role("button", name="Retry the same scan").count() == 1 and "not known whether package" in main_text(page))
        check("lost answer: other changes wait", page.get_by_role("button", name="Close list").get_attribute("aria-disabled") == "true")
        page.get_by_role("button", name="Retry the same scan").click()
        page.wait_for_timeout(1200)
        check("lost answer: the retried scan collects the package once", "1 of 1" in main_text(page))

        out = run_tool(page, "Receive a return as the Warehouse", {"Return": "~ORD-10247", "Condition": "Intact"})
        check("test tools: the warehouse receives the return", "all units intact" in out, out)
        out = run_tool(page, "Record the client’s choice", {"Order": "ORD-10247", "Choice": "Redelivery"})
        check("test tools: the client's choice", "asked for redelivery" in out, out)
        out = run_tool(page, "Approve a request as an Admin", {"Order": "~ORD-10247"})
        check("test tools: an Admin approves the redelivery", "is approved" in out, out)
        go(page, "#/delivery/returns", 1000)
        check("returns: the follow-up becomes Ready for redelivery", "Ready for redelivery" in main_text(page))
        out = run_tool(page, "Make a pickup list for me as the Warehouse", {"Package or order": "~PKG-10247"})
        rid = re.search(r"Pickup list (\d+)", out).group(1)
        go(page, f"#/delivery/pickup/{rid}", 1000)
        check("pickup list: a redelivery package is flagged", "Redelivery" in main_text(page))
        out = run_tool(page, "Let days pass on a return", {"Return": "~ORD-10222", "Days": "7 days"})
        go(page, "#/delivery/returns", 1000)
        check("returns: seven days without an answer show Final review", "Final review" in main_text(page))
        run_tool(page, "Let 30 minutes pass on a claimed list", {"Pickup list": f"Pickup list {new_id}"})
        go(page, "#/delivery/pickup", 900)
        check("pickup: a list without a scan for 30 min is flagged", main_text(page).count("No scan for 30 min") >= 2)
        run_tool(page, "Run the proof retention check", {"Result": "Stopped with an error"})
        go(page, "#/delivery/integrations", 900)
        text = main_text(page)
        check("integrations: decisions, storage with the failed check, settings", all(t in text for t in ["Plan B decisions", "U-16", "The last retention check did not finish.", "5 MB", "After 30 min", "Not built yet", "Connected"]))
        out = run_tool(page, "Retain an attempt after one year")
        check("test tools: an attempt is retained", "retained summary" in out, out)
        go(page, "#/delivery/history", 1000)
        check("history: retained summaries after the attempts", "Retained summaries" in main_text(page))

        # ----- history and notifications
        page.get_by_label("Outcome").select_option(value="FAILED")
        page.wait_for_timeout(300)
        check("history: outcome filter in the address", "outcome=FAILED" in page.url and "Client not home" in main_text(page))
        page.get_by_label("Proof", exact=True).select_option(value="NONE")
        page.wait_for_timeout(300)
        page.get_by_role("button", name="Clear").first.click()
        page.wait_for_timeout(300)
        check("history: Clear empties the filters", "outcome" not in page.url)
        go(page, "#/delivery/history?q=ORD-10255", 900)
        check("history: proof of an ended attempt is saved, not shown", "Saved, not shown" in main_text(page))
        go(page, "#/delivery/notifications", 1000)
        text = main_text(page)
        check("notifications: notices, unread count and reviews", "unread" in text and "Reviews" in text and "The delivery of order ORD-10255 is completed." in text)
        page.get_by_label("Unread only").check()
        page.wait_for_timeout(300)
        check("notifications: Unread only lives in the address", "show=unread" in page.url and "is completed" in main_text(page))

        # ----- dl_driver_04: close a list with a package left for want of room
        log_in(page, "dl_driver_04")
        go(page, "#/delivery/pickup/5", 1000)
        check("pickup list: a package that could not be collected (vehicle full)", "Vehicle full" in main_text(page) and "Cannot collect" in main_text(page))
        page.get_by_role("button", name="Close list").click()
        page.wait_for_timeout(300)
        check("close list: the left package goes on a new list", "released" in dialog(page).inner_text())
        dialog(page).get_by_role("button", name="Close list").click()
        page.wait_for_timeout(1100)
        check("close list: a replacement list holds the package", "holds the packages that were left" in toast_text(page))

        # ----- not found, refused, drawer, log out
        go(page, "#/delivery/nowhere", 800)
        check("not found: a Delivery page that does not exist", "does not lead to a Delivery page" in main_text(page))
        go(page, "#/delivery/deliveries/ORD-10001", 900)
        check("refused: an order that is not the worker's", "No delivery of yours has order ORD-10001" in main_text(page))
        if width < 1024:
            page.get_by_role("button", name="Menu", exact=True).click()
            page.wait_for_timeout(300)
            check("drawer: the menu opens with its counters and Today", "Delivery pages" in (page.locator("dialog[open]").first.get_attribute("aria-label") or ""))
            page.get_by_role("button", name="Close menu").click()
        log_out(page)
        check("log out: back on the log in page", "/login" in page.url)

        check("no console errors", not errors, "; ".join(errors[:3]))
        browser.close()
    failed = [r for r in results if not r[1]]
    print(f"\n{len(results) - len(failed)} of {len(results)} checks pass at {width} x {height}.")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
