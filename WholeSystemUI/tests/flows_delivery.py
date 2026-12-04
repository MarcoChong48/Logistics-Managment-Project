"""End-to-end checks of the Delivery Worker pages of the WholeSystemUI app (Playwright, Chromium).

Run with the dev server on http://127.0.0.1:5174:

    python tests/flows_delivery.py            # desktop, 1440 x 900
    python tests/flows_delivery.py 390 844    # phone (also 768 1024 and 1024 768)

Every function of the Delivery pages is exercised (MASTER 17.6 and the Delivery checklist of CHANGE_PLAN.md Part 6): log in and the shared
pages, the frame and its counters, the Overview and its next step, Collect (package ID, package QR, the refusals, the camera with a real
QR code, the lost-answer retry), My deliveries (search, filters, saved filters on the device, start delivery), Record outcome (signature
and photo proof, refused files, delivered, failed with its reason and note), Returns (hand back, Awaiting Warehouse, the results of the
Warehouse, the package of a cancelled order), an Admin who changes an order behind an open page, a delivery an Admin moved to another
worker, the order page and its privacy rule, Attempt history, Notifications and reviews, Decisions and integrations, and the test tools.
It also checks what the Client and the Warehouse see of the Delivery Worker's work. Prints PASS or FAIL per check; exits with 1 when a
check fails.
"""

import base64
import pathlib
import re
import sys
import tempfile

from playwright.sync_api import Page, sync_playwright

from roles import BASE, PASSWORD, go, log_in, log_out

results: list[tuple[str, bool, str]] = []

# A 2 x 2 PNG, the stand-in for a photo taken at the door.
PNG = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==")


def check(name: str, condition: bool, detail: str = "") -> None:
    results.append((name, bool(condition), detail))
    print(("PASS " if condition else "FAIL ") + name + (f"  ({detail})" if detail and not condition else ""))


def norm(text: str) -> str:
    return text.replace("\u00a0", " ")


def main_text(page: Page) -> str:
    return norm(page.locator("main").inner_text())


def toast_text(page: Page) -> str:
    page.wait_for_timeout(500)
    return norm(" ".join(page.locator("[role=status]").all_inner_texts()))


def dialog(page: Page):
    return page.locator("dialog[open].lms-dialog")


def counter(page: Page, href: str) -> str:
    return page.locator(f"nav[aria-label='Delivery pages'] a[href='#{href}']").first.get_attribute("aria-label") or ""


def card(page: Page, title_id: str):
    """The card with this title ID."""
    return page.locator(f"section[aria-labelledby={title_id}]")


def scan(page: Page, code: str, wait: int = 1000) -> str:
    """Types one code on Collect and answers the whole page: the answer to the last package stands under the count."""
    field = page.get_by_label("Package ID or QR", exact=True)
    field.fill(code)
    field.press("Enter")
    page.wait_for_timeout(wait)
    return main_text(page)


def in_sight(page: Page, text: str) -> bool:
    """True when this text stands on the screen, clear of the header and of the bar at the thumb."""
    return page.evaluate(
        """(text) => {
          const found = [...document.querySelectorAll('main p, main span, main div')].filter((el) => el.children.length === 0 && el.textContent.includes(text)).at(-1);
          if (!found) return false;
          const r = found.getBoundingClientRect();
          const bar = document.querySelector('.lms-action-bar');
          const bottom = bar && !bar.contains(found) ? bar.getBoundingClientRect().top : innerHeight;
          return r.top >= 56 && r.bottom <= bottom + 1;
        }""",
        text,
    )


def run_tool(page: Page, tool_title: str, values: dict[str, str] | None = None) -> str:
    go(page, "#/delivery/test-tools", 900)
    tool = page.locator("section").filter(has=page.locator(f"h3:text-is('{tool_title}')")).last
    for label, value in (values or {}).items():
        field = tool.get_by_label(label, exact=True)
        options = field.locator("option").all_inner_texts()
        match = next((o for o in options if value in o), None)
        if match:
            field.select_option(label=match)
    tool.locator("button[type=submit]").click()
    page.wait_for_timeout(1000)
    return norm(tool.inner_text())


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


def write_camera_video(page: Page, path: pathlib.Path, code: str) -> None:
    """The picture of the fake camera: the QR of one package label, drawn by the app's own QR library."""
    rows = page.evaluate(
        """async (code) => {
          const source = await (await fetch('/src/shared/components/QRLabel.tsx')).text();
          const QRCode = (await import(/import\\(["']([^"']+qrcode[^"']*)["']\\)/.exec(source)[1])).default;
          const { size, data } = QRCode.create(code, { errorCorrectionLevel: 'M' }).modules;
          return Array.from({ length: size }, (_, y) => Array.from({ length: size }, (_, x) => (data[y * size + x] ? 1 : 0)));
        }""",
        code,
    )
    width, height, scale = 640, 480, 12
    left, top = (width - len(rows) * scale) // 2, (height - len(rows) * scale) // 2
    luma = bytearray([235]) * (width * height)
    for y, row in enumerate(rows):
        for x, dark in enumerate(row):
            if dark:
                for line in range(scale):
                    start = (top + y * scale + line) * width + left + x * scale
                    luma[start : start + scale] = bytes([16]) * scale
    frame = b"FRAME\n" + bytes(luma) + bytes([128]) * (width * height // 2)
    path.write_bytes(f"YUV4MPEG2 W{width} H{height} F10:1 Ip A1:1 C420mpeg2\n".encode() + frame * 4)


def main() -> None:
    width = int(sys.argv[1]) if len(sys.argv) > 1 else 1440
    height = int(sys.argv[2]) if len(sys.argv) > 2 else 900
    phone = width < 768
    video = pathlib.Path(tempfile.mkdtemp()) / "label.y4m"
    with sync_playwright() as p:
        browser = p.chromium.launch(args=["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", f"--use-file-for-fake-video-capture={video}"])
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

        log_in(page, "dl_driver_01")
        check("login: a Delivery Worker lands on the Overview", "/delivery/overview" in page.url, page.url)
        check("frame: wordmark, menu name and page title", "LMS Delivery" in page.content() and page.title() == "Overview - LMS Delivery")
        check("frame: Collect counts the packages at the warehouse", counter(page, "/delivery/collect") == "Collect, 1 waiting", counter(page, "/delivery/collect"))
        check("frame: My deliveries counts 3 on the way, 1 to start, 1 to hand back", counter(page, "/delivery/deliveries") == "My deliveries, 5 to do", counter(page, "/delivery/deliveries"))
        check("frame: Today block counts the worker's own day", "0 delivered today, 4 still to go" in page.content())
        text = main_text(page)
        check("overview: count line says what waits", "4 deliveries to finish, 1 package to collect, 1 to bring back." in text, text[:160])
        step = card(page, "nextStepTitle")
        check("overview: the next step is the oldest delivery on the way, by its package ID, with its address", all(t in step.inner_text() for t in ["Package 222", "Out for delivery", "Priya Costa"]) and step.get_by_role("link", name="Record outcome").count() == 1, step.inner_text())
        check("overview: work to do, also check, today, and the packages with me", all(t in text for t in ["Work to do", "Also check", "Today", "With you now", "1 package at the warehouse"]))
        check("overview: the moved delivery is with you but marked", "Reassigned" in text and "Package 226" in text)
        go(page, "#/warehouse/overview", 800)
        check("roles: a Delivery Worker cannot open Warehouse pages", "notice=NOT_ALLOWED" in page.url, page.url)
        page.get_by_role("link", name="Back to your start page").click()
        page.wait_for_timeout(700)
        check("welcome: back to the Delivery start page", "/delivery/overview" in page.url, page.url)
        go(page, "#/delivery/pickup/6", 900)
        check("old address: a pickup list leads to Collect", page.url.endswith("#/delivery/collect"), page.url)

        # ----- Collect: the refusals, then the package
        text = main_text(page)
        check("collect: the package that waits for me, with its order, items and since when", all(t in text for t in ["236", "ORD-10255", "2026-11-12 08:30", "1 package waits for you at the warehouse."]) and "6" in text, text[:300])
        check("collect: progress counts this trip", "2 of 3" in text and "1 still to collect" in text)
        out = scan(page, "TRACK 5550 2290 11")
        check("collect: an unknown code is refused, and its text is never shown", "No package has this code. Check the label and scan again." in out and "5550" not in out, out[:300])
        check("collect: the answer to a typed code stands in sight", in_sight(page, "No package has this code."))
        out = scan(page, "224")
        check("collect: somebody else's package is refused without a name", "This package is assigned to another Delivery Worker. Leave it on the shelf." in out and "dl_driver_04" not in out, out[:300])
        out = scan(page, "pkg-10249")
        check("collect: a package I have is refused", "You already collected this package. Scan the next one." in out, out[:300])
        out = scan(page, "217")
        check("collect: a package that waits for an Admin is refused", "This package is not ready for collection. Leave it there and tell a Warehouse Worker." in out, out[:300])
        out = scan(page, "pkg-10255")
        check("collect: the code under the QR collects the package (typed in small letters)", "Package 236 is collected." in out and "3 of 3" in out, out[:300])
        check("collect: a tick, nothing left, and the next step", "Every package is collected" in out and out.count("Collected") >= 3 and page.get_by_role("link", name="Open my deliveries").count() >= 1 and page.get_by_label("Package ID or QR", exact=True).count() == 0)
        check("collect: after the last package the keyboard goes on at the result", page.evaluate("document.activeElement !== document.body && document.activeElement.textContent.includes('Every package is collected')") and in_sight(page, "Package 236 is collected."))
        check("frame: the Collect counter is gone", counter(page, "/delivery/collect") == "", counter(page, "/delivery/collect"))

        # ----- my deliveries
        go(page, "#/delivery/deliveries", 1000)
        text = main_text(page)
        check("my deliveries: count line", "6 packages with you: 3 out for delivery, 2 to start, 1 moved by an Admin." in text, text[:160])
        check("my deliveries: delivery details of a delivery that is mine, Call on those on the way", "Ivy Moreau" in text and "Lantern Lane" in text and page.locator("a[href^='tel:']").count() == 3)
        check("my deliveries: the moved delivery shows no details", "moved this delivery to another worker" in text)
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
        page.get_by_placeholder("Search order, package or recipient…").fill("236")
        page.wait_for_timeout(300)
        check("my deliveries: the search finds a package ID", "Package 236" in main_text(page).replace("\n", " ") or "236" in main_text(page), main_text(page)[:200])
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
        page.get_by_role("button", name="Start delivery of package 236").click()
        page.wait_for_timeout(300)
        check("start: the window names the package", "Start delivery of package 236?" in dialog(page).inner_text() and "Only this package goes out for delivery." in dialog(page).inner_text())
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
        check("delivered: the Overview counts it and shows the next step", "/delivery/overview?done=ORD-10255" in page.url and "Package 236 is delivered." in main_text(page) and "Your first delivery today" in main_text(page) and "Next step" in main_text(page), page.url)
        check("frame: Today counts the delivery", "1 delivered today, 4 still to go" in page.content())
        go(page, "#/delivery/deliveries/ORD-10255", 1000)
        text = main_text(page)
        check("privacy: a delivered order shows no address, phone or proof", "Delivery details are shown only while a delivery is yours to handle." in text and "Juniper" not in text and page.locator("a[href^='tel:']").count() == 0)
        check("order page: journey and history of the attempt", "Delivered. Saved proof:" in text and "Started the delivery." in text)

        # ----- failed with Other, then handed back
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
        check("failed: the order page asks for the package back", "/delivery/deliveries/ORD-10247" in page.url and "Bring the package back" in text and "Handed back" in text, page.url)
        check("privacy: the worker's note hides a long number", "[hidden number]" in text and "5550 0000 1234" not in text)
        page.get_by_role("button", name="Hand back to the warehouse").first.click()
        page.wait_for_timeout(300)
        check("hand back: the window names the package and what changes, the reason is filled in", "Hand package 232 back to the warehouse?" in dialog(page).inner_text() and "becomes Awaiting Warehouse" in dialog(page).inner_text() and "after the failed delivery" in dialog(page).locator("textarea").input_value())
        dialog(page).get_by_role("button", name="Hand back to the warehouse").click()
        page.wait_for_timeout(1100)
        text = main_text(page)
        check("hand back: the order waits for the Warehouse, the worker stays responsible", "Package 232 is on its way back." in toast_text(page) and "Awaiting Warehouse" in text and "Bring package 232 to the warehouse" in text and "You stay responsible until the Warehouse has checked it." in text, text[:250])
        check("frame: Returns counts the packages to bring back", counter(page, "/delivery/returns") == "Returns, 1 to bring back", counter(page, "/delivery/returns"))
        go(page, "#/delivery/returns", 1000)
        going = card(page, "goingTitle").inner_text()
        check("returns: what goes back, the packages to hand back first", all(t in going for t in ["226", "Reassigned", "232", "Awaiting Warehouse", "Returning the package after the failed delivery."]) and going.index("226") < going.index("232"), going)
        check("returns: the finished ones with the result of the Warehouse", all(t in card(page, "finishedTitle").inner_text() for t in ["Return damaged", "Received"]))

        # ----- a delivery an Admin moved to another worker goes back, and then to that worker
        card(page, "goingTitle").get_by_role("button", name="Hand back to the warehouse: package 226").click()
        page.wait_for_timeout(300)
        check("moved delivery: the reason is filled in", "An Admin moved the delivery to another worker." in dialog(page).locator("textarea").input_value())
        dialog(page).get_by_role("button", name="Hand back to the warehouse").click()
        page.wait_for_timeout(1000)
        check("moved delivery: handed back", counter(page, "/delivery/returns") == "Returns, 2 to bring back", counter(page, "/delivery/returns"))

        # ----- the Warehouse and the Client see it
        log_in(page, "wh_picker_02")
        go(page, "#/warehouse/returns", 1000)
        check("warehouse: the package that was handed back waits for its check", "232" in card(page, "toCheckTitle").inner_text() and "by dl_driver_01" in card(page, "toCheckTitle").inner_text())
        log_in(page, "client_0461")
        go(page, "#/client/orders/ORD-10247", 1000)
        check("client: the failed delivery with the standard words, never the note", "The delivery could not be completed." in main_text(page) and "dog at the gate" not in main_text(page))
        log_in(page, "client_0474")
        go(page, "#/client/orders/ORD-10255", 1000)
        check("client: the delivered order", "Delivered" in main_text(page))
        log_in(page, "dl_driver_01")

        # ----- the Warehouse checks the returns: all good, and one unit broken
        out = run_tool(page, "Check a return as the Warehouse", {"Package": "Package 226", "Contents": "All good"})
        check("test tools: the Warehouse checks a return as good", "The order is now Ready for redelivery." in out, out)
        out = run_tool(page, "Check a return as the Warehouse", {"Package": "Package 232", "Contents": "One unit broken"})
        check("test tools: the Warehouse finds a broken unit", "The order is now Return damaged." in out, out)
        go(page, "#/delivery/returns", 1000)
        done = card(page, "finishedTitle").inner_text()
        check("returns: both results stand with their packages", re.search(r"226[\s\S]{0,120}Ready for redelivery", done) is not None and re.search(r"232[\s\S]{0,120}Return damaged", done) is not None and "All clear" in card(page, "goingTitle").inner_text(), done[:300])
        go(page, "#/delivery/deliveries/ORD-10247", 1000)
        check("order page: the Warehouse's result ends the journey", "The Warehouse checked the package: items are broken or missing." in main_text(page) and "Return damaged" in main_text(page))
        log_in(page, "dl_driver_03")
        go(page, "#/delivery/collect", 1000)
        check("moved delivery: the worker the Admin chose collects it now", "226" in main_text(page) and "Redelivery" in main_text(page), main_text(page)[:300])
        go(page, "#/delivery/notifications", 900)
        text = main_text(page)
        check("notifications: a package to collect leads to Collect", "Package to collect" in text and "Package 226 of order ORD-10240 is assigned to you." in text and page.get_by_role("link", name="Open collect").count() >= 1)
        check("notifications: a package that no longer waits says so", "Package 237 of order ORD-10254 is assigned to you. Collect it at the warehouse. It no longer waits for you." in text, text[:400])
        log_in(page, "dl_driver_01")

        # ----- lost answer and retry
        out = run_tool(page, "Lose the answer of my next change")
        check("test tools: lose the next answer", "will be lost" in out, out)
        go(page, "#/delivery/deliveries", 1000)
        page.get_by_role("button", name="Start delivery of package 233").click()
        dialog(page).get_by_role("button", name="Start delivery").click()
        page.wait_for_timeout(1000)
        check("lost answer: the window says it is not known", "The answer did not arrive" in dialog(page).inner_text())
        dialog(page).get_by_role("button", name="Cancel").click()
        page.wait_for_timeout(400)
        check("lost answer: the list offers the retry too", "not known whether the delivery start of package 233 was recorded" in main_text(page) and page.get_by_role("button", name="Retry starting the delivery").count() == 1)
        page.get_by_role("button", name="Retry starting the delivery").click()
        page.wait_for_timeout(1100)
        check("lost answer: the retry gets the saved answer", "is out for delivery" in toast_text(page) and "The answer did not arrive" not in main_text(page))
        go(page, "#/delivery/history?q=ORD-10249", 1000)
        check("lost answer: one attempt only", "1 of" in main_text(page), main_text(page)[:80])

        # ----- a new package: the tool, its label, and a lost scan
        out = run_tool(page, "Pack an order for me as the Warehouse")
        check("test tools: an order packed for me", "is assigned to you" in out, out)
        reference, package = re.search(r"packed order (ORD-\d+)\. Package (\d+) is assigned to you", out).groups()
        page.get_by_role("button", name="Show the labels").click()
        page.wait_for_timeout(700)
        labels = card(page, "labelsTitle")
        check("test tools: the label of the package with its QR", labels.get_by_role("img", name=re.compile("^QR code that holds PKG-")).count() == 1 and package in labels.inner_text())
        check("frame: the new package counts", counter(page, "/delivery/collect") == "Collect, 1 waiting", counter(page, "/delivery/collect"))
        run_tool(page, "Lose the answer of my next change")
        go(page, "#/delivery/collect", 1000)
        out = scan(page, package)
        check("lost answer: the scan offers Retry the same scan", page.get_by_role("button", name="Retry the same scan").count() == 1 and f"not known whether package {package} was recorded" in out, out[:300])
        check("lost answer: other scans wait, and the package still waits on the page", "Retry the last change first." in out and "1 still to collect" in out)
        check("lost answer: its retry stands in sight", in_sight(page, "The answer did not arrive"))
        page.get_by_role("button", name="Retry the same scan").click()
        page.wait_for_timeout(1300)
        check("lost answer: the retried scan collects the package once", f"Package {package} is collected." in main_text(page) and "Every package is collected" in main_text(page), main_text(page)[:300])

        # ----- an Admin changes an order behind an open page
        out = run_tool(page, "Set an order to any status as an Admin", {"Order": reference, "New status": "Cancelled", "When": "During my next action"})
        check("test tools: an Admin changes an order during my next action", "during your next action" in out, out)
        go(page, f"#/delivery/deliveries/{reference}", 1000)
        page.get_by_role("button", name="Start delivery").click()
        dialog(page).get_by_role("button", name="Start delivery").click()
        page.wait_for_timeout(1200)
        text = main_text(page)
        check("changed by an Admin: the window closes, the page says it and leads to the package's place", f"An Admin changed order {reference} to Cancelled." in text and dialog(page).count() == 0 and page.get_by_role("link", name="Open returns").count() == 1, text[:300])
        check("changed by an Admin: the order page follows", f"Bring package {package} to the warehouse" in text and "The order was cancelled." in text, text[:400])
        page.get_by_role("link", name="Open returns").click()
        page.wait_for_timeout(900)
        check("returns: bring back, the order was cancelled", "Bring it back: the order was cancelled." in card(page, "goingTitle").inner_text() and package in card(page, "goingTitle").inner_text(), card(page, "goingTitle").inner_text())
        go(page, "#/delivery/notifications", 900)
        check("notifications: bring a package back", "Bring a package back" in main_text(page) and f"Order {reference} was cancelled. Bring package {package} back to the warehouse." in main_text(page))
        out = run_tool(page, "Check a return as the Warehouse", {"Package": f"Package {package}", "Contents": "All good"})
        go(page, "#/delivery/returns", 1000)
        check("returns: the order stays cancelled after the check", re.search(rf"{package}[\s\S]{{0,120}}Cancelled", card(page, "finishedTitle").inner_text()) is not None)
        run_tool(page, "Set an order to any status as an Admin", {"Order": "ORD-10250", "New status": "Delivery failed", "When": "During my next action"})
        go(page, "#/delivery/deliveries/ORD-10250/outcome", 1000)
        page.locator("input[data-capture=camera]").set_input_files({"name": "door.png", "mimeType": "image/png", "buffer": PNG})
        page.wait_for_timeout(1300)
        check("changed by an Admin: a proof is refused, and the page says why", "An Admin changed order ORD-10250 to Delivery failed." in main_text(page) and page.get_by_role("link", name="Open my deliveries").count() == 1, main_text(page)[:300])
        run_tool(page, "Set an order to any status as an Admin", {"Order": "ORD-10235", "New status": "Picking", "When": "Now"})
        go(page, "#/delivery/notifications", 900)
        check("notifications: an Admin took a package away", "Order changed by an Admin" in main_text(page) and "An Admin changed order ORD-10235 to Picking. You have no more work on it." in main_text(page))

        # ----- records: retention, history, decisions
        run_tool(page, "Run the proof retention check", {"Result": "Stopped with an error"})
        go(page, "#/delivery/integrations", 900)
        text = main_text(page)
        check("decisions: the words without pickup lists, storage with the failed check, settings", all(t in text for t in ["Plan B decisions", "U-16", "Assigned packages and collection", "The last retention check did not finish.", "5 MB", "From 2 failed attempts", "Not built yet"]) and "list" not in text.lower() and text.count("Connected") == 3)
        out = run_tool(page, "Retain an attempt after one year")
        check("test tools: an attempt is retained", "retained summary" in out, out)
        go(page, "#/delivery/history", 1000)
        check("history: retained summaries after the attempts", "Retained summaries" in main_text(page))
        page.get_by_label("Outcome").select_option(value="STOPPED")
        page.wait_for_timeout(300)
        check("history: an attempt that an Admin ended reads Stopped", "outcome=STOPPED" in page.url and "ORD-10235" in main_text(page) and "An Admin changed the order." in main_text(page), main_text(page)[:200])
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

        # ----- dl_driver_04: the camera reads a real label, and an Admin moves the other package
        log_in(page, "dl_driver_04")
        go(page, "#/delivery/collect", 1000)
        write_camera_video(page, video, "PKG-10234")
        page.get_by_role("button", name="Scan with camera").click()
        page.wait_for_timeout(3500)
        window = dialog(page).inner_text()
        check("camera: a package label is read and collected, and the numbers still to find stay in sight", "Package 221 is collected. 2 of 3 collected." in window and "Still to collect" in window and "224" in window, window)
        page.keyboard.press("Escape")
        page.wait_for_timeout(400)
        check("camera: the window closes and a phone's keyboard stays closed", dialog(page).count() == 0 and page.evaluate("document.activeElement?.id") != "packageCode")
        page.get_by_role("button", name="Scan with camera").click()
        page.wait_for_timeout(600)
        dialog(page).get_by_role("button", name="Type the code instead").click()
        page.wait_for_timeout(400)
        check("camera: Type the code instead leads to the field", page.evaluate("document.activeElement?.id") == "packageCode")
        out = run_tool(page, "Move a package to another Delivery Worker as an Admin", {"Package": "Package 224", "New Delivery Worker": "dl_driver_03"})
        check("test tools: an Admin moves a package", "Package 224 is now assigned to dl_driver_03." in out, out)
        go(page, "#/delivery/collect", 900)
        check("collect: a package that moved is gone", "224" not in card(page, "packagesTitle").inner_text())
        go(page, "#/delivery/notifications", 900)
        check("notifications: the package moved", "Package moved" in main_text(page) and "Package 224 of order ORD-10238 was moved to another Delivery Worker." in main_text(page))
        go(page, "#/delivery/overview", 900)
        check("overview: what rides back is with you", "Package 230" in card(page, "overviewWithYouTitle").inner_text() and "Awaiting Warehouse" in card(page, "overviewWithYouTitle").inner_text())

        # ----- the next step follows the round
        for outcome in ["ORD-10242"]:
            run_tool(page, "Set an order to any status as an Admin", {"Order": outcome, "New status": "Delivered"})
        run_tool(page, "Pack an order for me as the Warehouse")
        go(page, "#/delivery/overview", 900)
        step = card(page, "nextStepTitle").inner_text()
        check("next step: somebody who is still loading collects the rest first", "Collect 1 package at the warehouse" in step and "Take package 230 with you." in step, step)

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
