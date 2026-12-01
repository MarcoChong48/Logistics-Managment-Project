"""End-to-end checks of the Warehouse Worker pages of the WholeSystemUI app (Playwright, Chromium).

Run with the dev server on http://127.0.0.1:5174:

    python tests/flows_warehouse.py            # desktop, 1440 x 900
    python tests/flows_warehouse.py 390 844    # phone (also 768 1024 and 1024 768)

Every function of the current Warehouse pages is exercised (MASTER 17.6): log in and the shared pages, the frame
and its counters, Available orders, My orders and the current task, the picking task (scan box, unknown and wrong
codes, the first scan that claims an order, the scan queue, reversing picks, the lost-answer retry, confirm
packing, package and order QR, the pickup list of one order), Notifications (one and all as read, new orders),
All orders history and the order page, the Scan log; then the agreed functions the stand-in adds (shortage
report and resolve, pickup lists of several packages and collection problems, returns, stock) and the test
tools. It also checks that the Client sees what the Warehouse did. Prints PASS or FAIL per check; exits with 1
when a check fails.
"""

import re
import sys

from playwright.sync_api import Page, sync_playwright

from roles import BASE, PASSWORD, go, log_in, log_out

results: list[tuple[str, bool, str]] = []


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


def counter(page: Page, href: str) -> str:
    return page.locator(f"nav[aria-label='Warehouse pages'] a[href='#{href}']").first.get_attribute("aria-label") or ""


def dialog(page: Page):
    return page.locator("dialog[open].lms-dialog")


def answer(page: Page) -> str:
    return norm(page.locator("main [aria-live=polite][aria-atomic=true]").first.inner_text())


def progress(page: Page) -> tuple[int, int]:
    text = page.locator("#taskProgress").inner_text()
    m = re.search(r"(\d+) of (\d+)", text)
    return (int(m.group(1)), int(m.group(2))) if m else (-1, -1)


def scan(page: Page, code: str, wait: int = 700) -> str:
    field = page.get_by_label("Product code", exact=True)
    field.fill(code)
    field.press("Enter")
    page.wait_for_timeout(wait)
    return answer(page)


def item_skus(page: Page) -> list[str]:
    section = page.locator("section[aria-labelledby=itemsTitle]")
    return sorted(set(re.findall(r"SKU-\d{4}", section.inner_text())))


def pick_all(page: Page) -> None:
    """Scans every item of the open task until every unit is picked."""
    for sku in item_skus(page):
        for _ in range(12):
            text = scan(page, sku, 500)
            if "already picked" in text or "All units picked" in text:
                break


def count_all(page: Page) -> None:
    """Types the expected units into every "Received" field of Receive return (read from its "Up to N" help)."""
    for field in page.locator("input[id^=received-]").all():
        help_id = field.get_attribute("id") + "-help"
        m = re.search(r"Up to (\d+)", page.locator(f"[id='{help_id}']").inner_text())
        field.fill(m.group(1) if m else "1")


def run_tool(page: Page, tool_title: str, values: dict[str, str] | None = None) -> str:
    go(page, "#/warehouse/test-tools", 800)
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


def main() -> None:
    width = int(sys.argv[1]) if len(sys.argv) > 1 else 1440
    height = int(sys.argv[2]) if len(sys.argv) > 2 else 900
    with sync_playwright() as p:
        browser = p.chromium.launch()
        context = browser.new_context(viewport={"width": width, "height": height}, reduced_motion="reduce", is_mobile=width < 768, has_touch=width < 768)
        page = context.new_page()
        errors: list[str] = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        page.goto(BASE + "#/login")
        page.wait_for_selector("#sharedLoginUserUsernameInput")

        # ----- log in, the shared pages and the frame
        check("login: Warehouse sample accounts listed in test mode", all(t in page.content() for t in ["wh_picker_02", "wh_picker_04", "wh_picker_03"]))
        page.fill("#sharedLoginUserUsernameInput", "wh_picker_01")
        page.fill("#sharedLoginUserPasswordInput", PASSWORD)
        page.click("form button[type=submit]")
        page.wait_for_timeout(700)
        check("login: a locked worker is refused with the minutes left", "locked" in page.locator("#sharedLoginUserMessage").inner_text())
        page.fill("#sharedLoginUserUsernameInput", "wh_picker_03")
        page.fill("#sharedLoginUserPasswordInput", "Kd7p-Wm3x-Qh9t")
        page.click("form button[type=submit]")
        page.wait_for_timeout(900)
        check("login: a temporary password leads to Change password first", "/change-password" in page.url, page.url)
        log_out(page)
        log_in(page, "wh_picker_02")
        check("login: a Warehouse Worker lands on the Overview", "/warehouse/overview" in page.url, page.url)
        check("frame: wordmark LMS Warehouse and the menu Warehouse pages", page.locator("text=LMS Warehouse").first.count() > 0 and page.locator("nav[aria-label='Warehouse pages']").count() > 0)
        check("frame: My orders counter 3 in progress", "3 in progress" in counter(page, "/warehouse/tasks"), counter(page, "/warehouse/tasks"))
        check("frame: Available orders counter 6 ready", "6 ready for picking" in counter(page, "/warehouse/available"), counter(page, "/warehouse/available"))
        check("frame: Pickup lists counter 2 waiting", "2 waiting" in counter(page, "/warehouse/pickup-lists"), counter(page, "/warehouse/pickup-lists"))
        check("frame: Returns counter 1 to receive", "1 to receive" in counter(page, "/warehouse/returns"), counter(page, "/warehouse/returns"))
        check("frame: Notifications counter 1 unread", "1 unread" in counter(page, "/warehouse/notifications"), counter(page, "/warehouse/notifications"))
        if width >= 1024:
            check("frame: Today block counts packed and open work", "packed today" in page.locator("#frameTodayText").inner_text())
        go(page, "#/client/overview")
        check("roles: a Warehouse Worker sent to a Client page sees the welcome refusal", "not allowed to open that page" in page.content())
        go(page, "#/warehouse/nowhere")
        check("not found: a Warehouse address that leads nowhere", "Page not found" in main_text(page))

        # ----- Overview
        go(page, "#/warehouse/overview", 900)
        text = main_text(page)
        check("overview: count line names the work", "3 orders in progress, 6 ready for picking" in text, text[:160])
        check("overview: the current task is the one main step", page.get_by_role("link", name="Continue picking ORD-10261").count() > 0)
        check("overview: Work to do and Today and Low stock", all(t in text for t in ["Work to do", "Today", "Low stock", "orders packed"]))

        # ----- Available orders and My orders
        go(page, "#/warehouse/available", 900)
        text = main_text(page)
        check("available: 6 orders ready for picking, oldest first", "6 orders ready for picking" in text and text.find("ORD-10251") < text.find("ORD-10262"), text[:120])
        check("available: each row has Start picking named with its order", page.get_by_role("link", name="Start picking order ORD-10251").count() > 0)
        go(page, "#/warehouse/tasks", 900)
        text = main_text(page)
        check("my orders: current task, rows in progress, packed today", all(t in text for t in ["Current picking task", "In progress", "Packed today", "ORD-10244", "ORD-10256", "ORD-10261"]))
        check("my orders: a task blocked by a shortage case carries its flag", "Open shortage case" in text)

        # ----- Picking task of an available order: refusals, the first scan, the queue, all units
        go(page, "#/warehouse/tasks/ORD-10251", 1100)
        text = main_text(page)
        check("task: not started, the first accepted scan makes it yours", "Ready for picking" in text and "makes this order yours" in text)
        check("task: Confirm packing blocked until the first scan", "Scan the first unit to start picking." in text)
        if width >= 768:
            focused = page.evaluate("document.activeElement && document.activeElement.labels && document.activeElement.labels[0] ? document.activeElement.labels[0].textContent : ''")
            check("scan box: focus is in the field when the page opens", "Product code" in focused, focused)
        reply = scan(page, "5550 0000 1234")
        check("scan box: a text that is not a code is shown as [unknown code]", "[unknown code] is not a product code" in reply and "5550 0000 1234" not in main_text(page), reply)
        reply = scan(page, "SKU-9999")
        check("scan box: a product that is not in the order is refused", "SKU-9999 is not in this order" in reply, reply)
        check("scan box: refused scans do not start picking", "Ready for picking" in main_text(page))
        first = item_skus(page)[0]
        reply = scan(page, first)
        check("scan box: an accepted scan names the product and the progress", f"Picked 1 unit of {first}" in reply, reply)
        check("scan box: the field empties and keeps focus", page.get_by_label("Product code", exact=True).input_value() == "" and page.evaluate("document.activeElement && document.activeElement.name") == "scanned-code")
        page.wait_for_timeout(300)
        check("task: the first accepted scan made the order yours", "Picking" in page.locator("h1").inner_text() and "Yours since" in main_text(page))
        check("frame: counters follow (4 in progress, 5 ready)", "4 in progress" in counter(page, "/warehouse/tasks") and "5 ready" in counter(page, "/warehouse/available"))
        check("scan box: Last scans lists the scans with their result", "Last scans" in main_text(page) and "Accepted" in main_text(page) and "Rejected" in main_text(page))
        pick_all(page)
        done, total = progress(page)
        check("task: every unit picked, the count says so", done == total and total > 0, f"{done} of {total}")
        check("scan box: the last scan says confirm packing next, never packs", "confirm packing next" in main_text(page) and "Ready for pickup" not in page.locator("h1").inner_text())
        reply = scan(page, first)
        check("scan box: an extra unit is refused", "already picked" in reply, reply)

        # ----- reverse picks
        page.get_by_role("button", name=re.compile(f"^Reverse pick of {first}")).click()
        page.wait_for_timeout(300)
        d = dialog(page)
        check("reverse: window names the product", f"Reverse picks of {first}" in d.inner_text())
        d.get_by_label("Reason").fill("ab")
        blocked = d.get_by_role("button", name=re.compile("^Reverse")).get_attribute("aria-disabled") == "true"
        check("reverse: blocked until a reason of 5 characters", blocked and "at least 5 characters" in d.inner_text())
        d.get_by_label("Reason").fill("wrong colour picked")
        d.get_by_role("button", name=re.compile("^Reverse")).click()
        page.wait_for_timeout(700)
        check("reverse: toast names the product and the new count", "pick reversed" in toast_text(page) or "picks reversed" in toast_text(page), toast_text(page))
        done2, _ = progress(page)
        check("reverse: the picked count went down", done2 < done, f"{done2} vs {done}")
        check("task: Confirm packing blocked again with the units left", "still to pick" in main_text(page))
        pick_all(page)

        # ----- confirm packing, package label, pickup list of one order, QR windows
        page.get_by_role("button", name="Confirm packing").click()
        page.wait_for_timeout(300)
        d = dialog(page)
        check("packing: confirm window asks and lists what changes", "Confirm packing of order ORD-10251?" in d.inner_text() and "Locked" in d.inner_text())
        d.get_by_role("button", name="Confirm packing").click()
        page.wait_for_timeout(900)
        check("packing: toast confirms packing", "Packing confirmed for order ORD-10251" in toast_text(page), toast_text(page))
        text = main_text(page)
        check("packing: order Ready for pickup, package label PKG-10251", "Ready for pickup" in page.locator("h1").inner_text() and "PKG-10251" in text)
        check("packing: the contents are locked and the scan box is gone", "contents are locked" in text and page.get_by_label("Product code", exact=True).count() == 0)
        page.get_by_role("button", name="Show package QR").click()
        page.wait_for_timeout(600)
        d = dialog(page)
        check("QR: package QR window with the code and Print label", d.locator("[role=img]").count() == 1 and "PKG-10251" in d.inner_text() and d.get_by_role("button", name="Print label").count() == 1)
        d.get_by_role("button", name="Close").click()
        page.get_by_role("button", name="Create pickup list").click()
        page.wait_for_timeout(800)
        check("pickup list: one order's list is made", "Pickup list 7" in toast_text(page), toast_text(page))
        check("pickup list: the task shows the list and its QR", "pickup list 7" in main_text(page) and page.get_by_role("button", name="Show list QR").count() == 1)
        page.get_by_role("button", name="Show list QR").click()
        page.wait_for_timeout(500)
        check("QR: the list QR holds a PL- code", "PL-" in dialog(page).inner_text())
        dialog(page).get_by_role("button", name="Close").click()
        page.get_by_role("button", name="Show order QR").click()
        page.wait_for_timeout(500)
        check("QR: the order QR holds the order reference", "ORD-10251" in dialog(page).inner_text())
        dialog(page).get_by_role("button", name="Close").click()

        # ----- the Client sees what the Warehouse did
        log_in(page, "client_0472")
        go(page, "#/client/orders/ORD-10251", 1100)
        check("client: the order the Warehouse packed shows Ready for pickup", "Ready for pickup" in main_text(page), main_text(page)[:200])
        log_in(page, "wh_picker_02")

        # ----- the lost answer and its retry, the scan queue
        tool = run_tool(page, "Lose the answer of the next picking change")
        check("test tools: lose the next answer", "will be lost" in tool, tool)
        go(page, "#/warehouse/tasks/ORD-10261", 1100)
        before, _ = progress(page)
        reply = scan(page, "SKU-1001", 900)
        check("lost answer: the page says the result is not known", "answer did not arrive" in reply, reply)
        check("lost answer: Confirm packing says retry first", "Retry the last change first." in main_text(page))
        page.get_by_role("button", name="Retry the same scan").click()
        page.wait_for_timeout(900)
        after, _ = progress(page)
        check("lost answer: the retry gets the saved answer, counted once", after == before + 1 and "Picked 1 unit of SKU-1001" in answer(page), f"{before} -> {after}: {answer(page)}")
        field = page.get_by_label("Product code", exact=True)
        field.fill("SKU-1002")
        field.press("Enter")
        field.fill("SKU-1009")
        field.press("Enter")
        page.wait_for_timeout(1500)
        queued, _ = progress(page)
        check("scan box: two codes sent at once are both checked in turn", queued == after + 2, f"{after} -> {queued}")

        # ----- report a shortage, the Admin decides, resolve after restock
        go(page, "#/warehouse/tasks/ORD-10256", 1100)
        page.get_by_role("button", name=re.compile("^Reverse pick of SKU-1002")).click()
        page.wait_for_timeout(300)
        dialog(page).get_by_label("Units to put back").fill("1")
        dialog(page).get_by_label("Reason").fill("one pack is cracked")
        dialog(page).get_by_role("button", name=re.compile("^Reverse")).click()
        page.wait_for_timeout(800)
        page.get_by_role("button", name="Report shortage").click()
        page.wait_for_timeout(300)
        d = dialog(page)
        reply = d.inner_text()
        d.get_by_label("Units that cannot be picked").fill("1")
        d.get_by_role("button", name="Report shortage").click()
        page.wait_for_timeout(800)
        refusal = norm(dialog(page).inner_text()) if dialog(page).count() else ""
        check("shortage: a second case for the same product is refused", "already waits for a decision" in refusal, refusal[-160:])
        if dialog(page).count():
            dialog(page).get_by_role("button", name="Cancel").click()
        go(page, "#/warehouse/tasks/ORD-10261", 1100)
        check("shortage: blocked with its reason when every unit is picked", "Reverse a damaged unit first" in main_text(page))
        page.get_by_role("button", name=re.compile("^Reverse pick of SKU-1009")).click()
        page.wait_for_timeout(300)
        dialog(page).get_by_label("Units to put back").fill("1")
        dialog(page).get_by_label("Reason").fill("the box is crushed")
        dialog(page).get_by_role("button", name=re.compile("^Reverse")).click()
        page.wait_for_timeout(800)
        page.get_by_role("button", name="Report shortage").click()
        page.wait_for_timeout(300)
        d = dialog(page)
        d.get_by_label("What is wrong").select_option(label="Damaged")
        d.get_by_label("Note").fill("the last box on the shelf is crushed")
        d.get_by_role("button", name="Report shortage").click()
        page.wait_for_timeout(900)
        toast = toast_text(page)
        case_match = re.search(r"Shortage case (\d+)", toast)
        check("shortage: reported, an Admin decides next", bool(case_match) and "An Admin decides next" in toast, toast)
        check("shortage: the task shows the case and packing waits", "Open" in main_text(page) and ("Packing waits for the Admin" in main_text(page) or "still to pick" in main_text(page)))
        case_id = case_match.group(1) if case_match else ""
        tool = run_tool(page, "Decide a shortage case as an Admin", {"Shortage case": f"~Case {case_id},", "Decision": "Wait for restock"})
        check("test tools: the Admin waits for restock", "now waits for restock" in tool, tool)
        check("notifications: the reporter got a notice", "2 unread" in counter(page, "/warehouse/notifications"), counter(page, "/warehouse/notifications"))
        go(page, "#/warehouse/tasks/ORD-10261", 1100)
        page.get_by_role("button", name="Resolve after restock").first.click()
        page.wait_for_timeout(300)
        dialog(page).get_by_role("button", name="Resolve after restock").click()
        page.wait_for_timeout(900)
        check("shortage: resolved after restock", "is resolved" in toast_text(page), toast_text(page))
        pick_all(page)
        check("task: after the case, packing is possible again", "Every line matches" in main_text(page), main_text(page)[-300:])

        # ----- refused task, then reassigned to me
        go(page, "#/warehouse/tasks/ORD-10255", 1100)
        check("task: another worker's task is refused with a way to the order", "not open for picking" in main_text(page) or "another worker" in main_text(page))
        go(page, "#/warehouse/tasks/ORD-10248", 1100)
        check("task: a task another worker is picking is refused", "being picked by another worker" in main_text(page))
        tool = run_tool(page, "Reassign a picking task to me as an Admin", {"Picking task": "~ORD-10248"})
        check("test tools: a task is reassigned to me", "is now yours" in tool, tool)
        go(page, "#/warehouse/tasks/ORD-10248", 1100)
        check("task: reassigned task says from whom and to check the progress", "reassigned to you from wh_picker_05" in main_text(page) and "Reassigned" in main_text(page))

        # ----- notifications
        go(page, "#/warehouse/notifications", 900)
        text = main_text(page)
        check("notifications: Admin notices with titles and New flags", "Task assigned to you" in text and "Shortage case decided" in text and "New" in text)
        check("notifications: new orders of 7 days with their step", "New orders" in text and page.get_by_role("link", name=re.compile("^(Start picking|Open order) order ORD-")).count() > 0)
        page.get_by_role("button", name=re.compile("^Mark notice")).first.click()
        page.wait_for_timeout(700)
        check("notifications: mark one as read", "2 unread" in counter(page, "/warehouse/notifications"), counter(page, "/warehouse/notifications"))
        page.get_by_role("button", name="Mark all as read").click()
        page.wait_for_timeout(800)
        check("notifications: mark all as read", counter(page, "/warehouse/notifications") == "" and "marked as read" in toast_text(page))

        # ----- pickup lists: release a collection problem, lists of several packages, claim and collect
        go(page, "#/warehouse/pickup-lists", 1000)
        text = main_text(page)
        check("pickup lists: ready packages, collection problems and lists", all(t in text for t in ["Ready for a list", "Collection problems", "PKG-10238", "Vehicle full", "Lists"]))
        check("pickup lists: Create list blocked until a package is chosen", "Choose at least one package." in text)
        page.get_by_role("button", name="Release package PKG-10238 for a new list").click()
        page.wait_for_timeout(300)
        dialog(page).get_by_role("button", name="Release for a new list").click()
        page.wait_for_timeout(900)
        check("pickup lists: a collection problem is released", "is released" in toast_text(page), toast_text(page))
        page.get_by_role("button", name="Choose all").click()
        page.wait_for_timeout(200)
        button = page.get_by_role("button", name=re.compile(r"^Create list of \d+ packages"))
        check("pickup lists: choose all names the count on the button", button.count() == 1)
        button.click()
        page.wait_for_timeout(900)
        toast = toast_text(page)
        list_match = re.search(r"Pickup list (\d+) with (\d+) packages", toast)
        check("pickup lists: a list of several packages is made", bool(list_match), toast)
        list_id = list_match.group(1) if list_match else "8"
        go(page, f"#/warehouse/pickup-lists/{list_id}", 1000)
        text = main_text(page)
        check("pickup list: page with its QR, facts and packages", "List QR" in text and "PL-" in text and "Not claimed yet" in text and page.get_by_role("button", name="Print label").count() == 1)
        tool = run_tool(page, "Claim a pickup list as a Delivery Worker", {"Pickup list": f"Pickup list {list_id}", "Delivery Worker": "dl_driver_03"})
        check("test tools: a Delivery Worker claims the list", "is claimed by dl_driver_03" in tool, tool)
        tool = run_tool(page, "Collect a package as a Delivery Worker", {"Package": f"~on pickup list {list_id}", "Outcome": "Collected"})
        check("test tools: a package is collected and its order shipped", "is now Shipped" in tool, tool)
        tool = run_tool(page, "Collect a package as a Delivery Worker", {"Package": f"~on pickup list {list_id}", "Outcome": "=CANNOT_COLLECT:GOODS_DAMAGED"})
        check("test tools: a package cannot be collected", "could not collect" in tool, tool)
        go(page, f"#/warehouse/pickup-lists/{list_id}", 1000)
        text = main_text(page)
        check("pickup list: outcomes Collected and Cannot collect with the reason", "Collected" in text and "Cannot collect" in text and "Goods damaged or missing" in text)
        go(page, "#/warehouse/pickup-lists", 1000)
        page.get_by_role("button", name=re.compile("^Report shortage for package")).first.click()
        page.wait_for_timeout(900)
        dialog(page).get_by_role("button", name="Report shortage").click()
        page.wait_for_timeout(900)
        check("pickup lists: goods damaged at collection follow the shortage process", "An Admin decides next" in toast_text(page), toast_text(page))
        page.get_by_role("button", name=re.compile("^Claimed")).click()
        page.wait_for_timeout(300)
        check("pickup lists: the list filter lives in the address", "show=claimed" in page.url)

        # ----- returns
        go(page, "#/warehouse/returns", 900)
        text = main_text(page)
        check("returns: a package on the way back with Receive return", "PKG-10252" in text and "On the way back" in text and page.get_by_role("link", name="Receive return of package PKG-10252").count() == 1)
        page.get_by_role("link", name="Receive return of package PKG-10252").click()
        page.wait_for_timeout(1000)
        check("receive: Confirm receipt blocked until the package code matches", "Scan or type the package code first." in main_text(page))
        page.get_by_label("Package code", exact=True).fill("PKG-10001")
        page.get_by_label("Package code", exact=True).press("Enter")
        page.wait_for_timeout(400)
        check("receive: a wrong package code is refused", "is not package PKG-10252" in main_text(page))
        page.get_by_label("Package code", exact=True).fill("PKG-10252")
        page.get_by_label("Package code", exact=True).press("Enter")
        page.wait_for_timeout(400)
        check("receive: the right code matches", "matches this return" in main_text(page))
        check("receive: Confirm receipt blocked until every line is counted", "Count the units of" in main_text(page) and "Count every line" in main_text(page))
        count_all(page)
        damaged = page.locator("input[id^=damaged-]").first
        damaged.fill("1")
        page.get_by_role("button", name="Confirm receipt").click()
        page.wait_for_timeout(500)
        check("receive: a discrepancy needs a note (problem list)", "describe what does not match" in main_text(page))
        page.get_by_label("Note").fill("one oven mitt is torn")
        page.get_by_role("button", name="Confirm receipt").click()
        page.wait_for_timeout(400)
        check("receive: a discrepancy asks to confirm and lists what changes", "with a discrepancy?" in dialog(page).inner_text() and "shortage case" in dialog(page).inner_text().lower())
        dialog(page).get_by_role("button", name="Confirm receipt").click()
        page.wait_for_timeout(1200)
        check("receive: received with a discrepancy, a shortage case for an Admin", "back in the warehouse" in toast_text(page) and "Shortage case" in toast_text(page), toast_text(page))
        text = main_text(page)
        check("returns: nothing left to receive; the received list shows the flag", "All clear" in text and "Discrepancy" in text)
        tool = run_tool(page, "Report a return as a Delivery Worker", {"Order": "~out for delivery"})
        check("test tools: a failed delivery is brought back", "reported the return" in tool, tool)
        go(page, "#/warehouse/returns", 900)
        page.get_by_role("link", name=re.compile("^Receive return of package")).first.click()
        page.wait_for_timeout(1000)
        code = re.search(r"Receive return of (PKG-\d+)", page.locator("h1").inner_text())
        page.get_by_label("Package code", exact=True).fill(code.group(1) if code else "")
        page.get_by_label("Package code", exact=True).press("Enter")
        page.wait_for_timeout(400)
        count_all(page)
        page.get_by_role("button", name="Confirm receipt").click()
        page.wait_for_timeout(1200)
        check("receive: an intact return goes back on the shelf", "all units intact" in toast_text(page), toast_text(page))

        # ----- stock
        go(page, "#/warehouse/stock", 1000)
        text = main_text(page)
        check("stock: products with physical, reserved and available", "128 products" in text and "Available" in text)
        page.get_by_role("button", name=re.compile("^Low stock")).click()
        page.wait_for_timeout(300)
        check("stock: the low stock filter lives in the address", "show=low" in page.url and "Low stock" in main_text(page))
        page.get_by_label("Product", exact=True).fill("SKU-1018")
        page.wait_for_timeout(300)
        page.get_by_role("button", name=re.compile("^All")).click()
        page.wait_for_timeout(300)
        page.get_by_role("button", name="Actions for SKU-1018").click()
        page.get_by_role("button", name="Record restock", exact=True).click()
        page.wait_for_timeout(300)
        dialog(page).get_by_label("Units received").fill("6")
        dialog(page).get_by_role("button", name="Record restock").click()
        page.wait_for_timeout(800)
        check("stock: a restock adds to the physical stock", "Restock recorded for SKU-1018: 6 units added" in toast_text(page), toast_text(page))
        page.get_by_role("button", name="Actions for SKU-1018").click()
        page.get_by_role("button", name="Record count", exact=True).click()
        page.wait_for_timeout(300)
        d = dialog(page)
        d.get_by_label("Counted units").fill("0")
        check("stock: a count under the reserved units warns of a shortfall", "fewer than are reserved" in d.inner_text() or "physical stock becomes 0" in d.inner_text().lower())
        d.get_by_label("Counted units").fill("40")
        check("stock: Record count blocked until a reason", d.get_by_role("button", name="Record count").get_attribute("aria-disabled") == "true")
        d.get_by_label("Reason").fill("weekly count of aisle 2")
        d.get_by_role("button", name="Record count").click()
        page.wait_for_timeout(800)
        check("stock: a count replaces the physical stock", "physical stock is now 40" in toast_text(page), toast_text(page))
        check("stock: the row shows the last change", "Count" in main_text(page) and "wh_picker_02" in main_text(page))

        # ----- all orders history and the order page
        go(page, "#/warehouse/history", 1000)
        check("history: newest first, with the count", "from the warehouse stage onward" in main_text(page))
        page.get_by_label("Order reference").fill("ORD-10238")
        page.wait_for_timeout(300)
        check("history: search by order reference (address keeps it)", "q=ORD-10238" in page.url and "1 order of" in main_text(page), main_text(page)[:120])
        page.get_by_label("Order reference").fill("")
        page.get_by_label("Status", exact=True).select_option(label="Picking")
        page.wait_for_timeout(300)
        check("history: status filter of the statuses present", "status=PICKING" in page.url)
        go(page, "#/warehouse/history/ORD-10238", 1000)
        text = main_text(page)
        check("order: journey with Now, items, activity", all(t in text for t in ["Where the order is", "Items", "Order activity", "Packing confirmed"]))
        check("order: no client details on Warehouse pages", "Flat" not in text and "5550" not in text)
        page.get_by_role("button", name="Show order QR").click()
        page.wait_for_timeout(400)
        check("order: Show order QR", "ORD-10238" in dialog(page).inner_text())
        dialog(page).get_by_role("button", name="Close").click()

        # ----- scan log
        go(page, "#/warehouse/scan-log", 1000)
        text = main_text(page)
        check("scan log: current task, activity today and scan errors", all(t in text for t in ["Current picking task", "Activity today", "Scan errors", "Picked 1 unit of"]))
        check("scan log: unknown and private scans are hidden", "5550 0000 1234" not in text and "[unknown code]" in text)

        # ----- change password, my orders with no task, log out
        go(page, "#/change-password", 800)
        check("change password: the shared page opens for this role", "Change your password" in page.locator("h1").inner_text())
        page.get_by_role("link", name="Cancel").first.click() if page.get_by_role("link", name="Cancel").count() else page.get_by_role("button", name="Cancel").first.click()
        page.wait_for_timeout(700)
        check("change password: Cancel returns to the Warehouse start page", "/warehouse/overview" in page.url, page.url)
        log_in(page, "wh_picker_04")
        go(page, "#/warehouse/tasks", 900)
        check("my orders: a worker with no task sees All clear and the way to available orders", "No picking task in progress" in main_text(page) and page.get_by_role("link", name="Open available orders").count() > 0)
        log_out(page)
        check("log out: back on the log in page", "/login" in page.url)

        check("no console errors", not errors, "; ".join(errors[:3]))
        browser.close()
    failed = [r for r in results if not r[1]]
    print(f"\n{len(results) - len(failed)} of {len(results)} checks pass at {width} x {height}.")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
