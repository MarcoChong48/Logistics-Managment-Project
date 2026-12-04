"""End-to-end checks of the Warehouse Worker pages of the WholeSystemUI app (Playwright, Chromium).

Run with the dev server on http://127.0.0.1:5174:

    python tests/flows_warehouse.py            # desktop, 1440 x 900
    python tests/flows_warehouse.py 390 844    # phone (also 768 1024 and 1024 768)

Every function of the Warehouse pages is exercised (MASTER 17.6 and the Warehouse checklist of CHANGE_PLAN.md Part 6): log in and the
shared pages, the frame and its counters, Available orders, My orders, the picking task (scan box, unknown and wrong codes, the first scan
that claims an order, the scan queue, reversing picks, the lost-answer retry, confirm packing), the package label and its Delivery Worker,
Ready for pickup, Cancel picking in each status that allows it, View packing and pickup by order status, an Admin who changes an order
behind an open page, Returns and Check return with their three results, Stock with restock, count, broken items and the stock history,
Notifications, All orders history, the order page, the Scan log and the test tools. It also checks that the Client and the Delivery Worker
see what the Warehouse did. Prints PASS or FAIL per check; exits with 1 when a check fails.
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


def card(page: Page, title_id: str):
    """The card with this title ID."""
    return page.locator(f"section[aria-labelledby={title_id}]")


def count_all(page: Page) -> None:
    """Types every unit of a returned package as good (read from the "Up to N" help of each field)."""
    for field in page.locator("input[id^=good-]").all():
        help_id = field.get_attribute("id") + "-help"
        field.fill(re.search(r"Up to (\d+)", page.locator(f"[id='{help_id}']").inner_text()).group(1))


def admin_behind(page: Page, reference: str, status: str) -> None:
    """An Admin changes the order while the page stays open: the sample world changes, but no page is told."""
    page.evaluate(
        """async ([reference, status]) => {
          const { db } = await import('/src/sample/store.ts');
          const { setOrderStatus } = await import('/src/sample/fulfilment.ts');
          const { now } = await import('/src/shared/lib/clock.ts');
          setOrderStatus(db, db.orders.find((o) => o.orderReference === reference), status, null, 'admin_main', 'test reason', now());
        }""",
        [reference, status],
    )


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
        check("frame: Available orders counter 4 ready", "4 ready for picking" in counter(page, "/warehouse/available"), counter(page, "/warehouse/available"))
        check("frame: Ready for pickup counter 3 waiting", "3 waiting" in counter(page, "/warehouse/ready-for-pickup"), counter(page, "/warehouse/ready-for-pickup"))
        check("frame: Returns counter 2 to check", "2 to check" in counter(page, "/warehouse/returns"), counter(page, "/warehouse/returns"))
        check("frame: Stock counter 1 with a shortfall", "1 with a shortfall" in counter(page, "/warehouse/stock"), counter(page, "/warehouse/stock"))
        check("frame: Notifications counter 3 unread", "3 unread" in counter(page, "/warehouse/notifications"), counter(page, "/warehouse/notifications"))
        if width >= 1024:
            check("frame: Today block counts packed and open work", "packed today" in page.locator("#frameTodayText").inner_text())
        go(page, "#/client/overview")
        check("roles: a Warehouse Worker sent to a Client page sees the welcome refusal", "not allowed to open that page" in page.content())
        go(page, "#/warehouse/nowhere")
        check("not found: a Warehouse address that leads nowhere", "Page not found" in main_text(page))

        # ----- Overview
        go(page, "#/warehouse/overview", 900)
        text = main_text(page)
        check("overview: count line names the work", "3 orders in progress, 4 ready for picking, 2 returns to check." in text, text[:160])
        check("overview: the current task is the one main step", page.get_by_role("link", name="Continue picking ORD-10261").count() > 0)
        check("overview: Work to do, Today, Shortfall and Low stock", all(t in text for t in ["Work to do", "Today", "Low stock", "orders packed", "Shortfall", "SKU-1005"]))

        # ----- Available orders and My orders
        go(page, "#/warehouse/available", 900)
        text = main_text(page)
        check("available: 4 orders ready for picking, oldest first", "4 orders ready for picking" in text and text.find("ORD-10251") < text.find("ORD-10262"), text[:120])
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
        check("frame: counters follow (4 in progress, 3 ready)", "4 in progress" in counter(page, "/warehouse/tasks") and "3 ready" in counter(page, "/warehouse/available"))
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

        # ----- confirm packing: the package label, its Delivery Worker, and who sees it
        page.get_by_role("button", name="Show order QR").click()
        page.wait_for_timeout(500)
        check("QR: the order QR holds the order reference", "ORD-10251" in dialog(page).inner_text() and dialog(page).get_by_role("button", name="Print label").count() == 1)
        dialog(page).get_by_role("button", name="Close").click()
        page.get_by_role("button", name="Confirm packing").click()
        page.wait_for_timeout(300)
        d = dialog(page)
        check("packing: confirm window asks and lists what changes", "Confirm packing of order ORD-10251?" in d.inner_text() and "Locked" in d.inner_text())
        d.get_by_role("button", name="Confirm packing").click()
        page.wait_for_timeout(900)
        toast = toast_text(page)
        packed = re.search(r"Packing confirmed for order ORD-10251\. (dl_driver_0\d) collects package (\d+)\.", toast)
        check("packing: the toast names the Delivery Worker and the package ID", bool(packed), toast)
        driver, package_id = packed.groups() if packed else ("", "")
        label = card(page, "packageTitle").inner_text()
        check("label: the package ID is on the label, with its code and order", re.search(rf"Package ID\s+{package_id}\s", label) is not None and "PKG-10251" in label and "ORD-10251" in label, label)
        check("label: the Delivery Worker who collects it, and Print label", f"{driver} collects the package." in label and "Waiting since" in label and page.get_by_role("button", name="Print label").count() == 1)
        text = main_text(page)
        check("packing: the history names who packed and who is assigned", "Packed by wh_picker_02" in text and f"Assigned to {driver}" in text)
        check("packing: the scan box is gone, the next order is one link away", page.get_by_label("Product code", exact=True).count() == 0 and "Next order" in text)
        go(page, "#/warehouse/pickup-lists/5", 900)
        check("old address: a pickup list forwards to Ready for pickup", "/warehouse/ready-for-pickup" in page.url, page.url)
        text = main_text(page)
        order = [re.search(r"Package (\d+)", link.get_attribute("aria-label")).group(1) for link in page.get_by_role("link", name=re.compile(r"^Package \d+ of order")).all()]
        check("ready for pickup: four packages with their worker, the longest wait first", "4 packages wait for collection." in text and order == ["221", "224", "236", package_id] and driver in text, str(order))
        check("frame: Ready for pickup counter follows", "4 waiting" in counter(page, "/warehouse/ready-for-pickup"), counter(page, "/warehouse/ready-for-pickup"))
        page.get_by_role("button", name=re.compile("^Ready for redelivery")).click()
        page.wait_for_timeout(300)
        check("ready for pickup: the filter lives in the address", "status=READY_FOR_REDELIVERY" in page.url and "ORD-10234" in main_text(page) and "ORD-10238" not in main_text(page))
        page.get_by_role("button", name=re.compile("^All")).click()
        page.get_by_role("link", name="Package 236 of order ORD-10255").click()
        page.wait_for_timeout(900)
        text = main_text(page)
        check("packing view: a package that another worker packed can be read", "Order ORD-10255" in text and "236" in card(page, "packageTitle").inner_text() and "Back to ready for pickup" in text)
        log_in(page, "client_0472")
        go(page, "#/client/orders/ORD-10251", 1100)
        check("client: the order the Warehouse packed shows Ready for pickup", "Ready for pickup" in main_text(page), main_text(page)[:200])
        log_in(page, driver)
        go(page, "#/delivery/collect", 1000)
        waiting = page.locator("section[aria-labelledby=packagesTitle]").inner_text()
        check("delivery: the assigned worker has the package to collect", package_id in waiting and "ORD-10251" in waiting, waiting[:200])
        log_in(page, "wh_picker_02")

        # ----- the lost answer and its retry, the scan queue
        tool = run_tool(page, "Lose the answer of the next change")
        check("test tools: lose the next answer", "will be lost" in tool, tool)
        go(page, "#/warehouse/tasks/ORD-10261", 1100)
        before, _ = progress(page)
        reply = scan(page, "SKU-1001", 900)
        check("lost answer: the page says the result is not known", "answer did not arrive" in reply, reply)
        check("lost answer: Confirm packing and Cancel picking say retry first", main_text(page).count("Retry the last change first.") >= 2)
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

        # ----- Cancel picking: before picking, while picking, after packing
        go(page, "#/warehouse/tasks/ORD-10262", 1100)
        page.get_by_role("button", name="Cancel picking").click()
        page.wait_for_timeout(300)
        d = dialog(page)
        confirm = d.get_by_role("button", name="Cancel picking")
        check("cancel picking: the window names the order and waits for a reason", "Cancel picking of order ORD-10262?" in d.inner_text() and confirm.get_attribute("aria-disabled") == "true" and "Choose a reason" in d.inner_text())
        d.get_by_label("Reason").select_option(label="Items missing")
        check("cancel picking: Items missing needs at least one unit", "Enter at least one damaged or missing unit." in d.inner_text() and confirm.get_attribute("aria-disabled") == "true")
        d.get_by_label("Quantity of broken or missing units of SKU-1031").fill("2")
        check("cancel picking: more units than ordered are refused", "Enter 0 to 1 units of SKU-1031." in d.inner_text())
        d.get_by_label("Quantity of broken or missing units of SKU-1031").fill("1")
        confirm.click()
        page.wait_for_timeout(1000)
        check("cancel picking: the toast says who acts next", "Picking of order ORD-10262 is cancelled. An Admin refunds and cancels the order." in toast_text(page), toast_text(page))
        text = main_text(page)
        check("picking failed: the reason, who and the units are read only", "Picking failed" in page.locator("h1").inner_text() and all(t in text for t in ["Items missing", "wh_picker_02", "1 unit of SKU-1031"]) and page.get_by_role("button", name="Cancel picking").count() == 0)
        check("frame: the order left Available orders", "2 ready for picking" in counter(page, "/warehouse/available"), counter(page, "/warehouse/available"))
        run_tool(page, "Lose the answer of the next change")
        go(page, "#/warehouse/tasks/ORD-10256", 1100)
        check("task: an Admin's open shortage case is named, packing waits for it", "A shortage case of this order waits for an Admin." in main_text(page))
        page.get_by_role("button", name="Cancel picking").click()
        d = dialog(page)
        d.get_by_label("Reason").select_option(label="Items damaged")
        d.get_by_label("Quantity of broken or missing units of SKU-1002").fill("1")
        d.get_by_label("Note").fill("the pack is cracked")
        d.get_by_role("button", name="Cancel picking").click()
        page.wait_for_timeout(250)
        lost = norm(dialog(page).inner_text()) if dialog(page).count() else ""
        page.wait_for_timeout(700)
        check("cancel picking: while picking, the order is Picking failed", "Picking failed" in page.locator("h1").inner_text() and "the pack is cracked" in main_text(page), lost[-120:])
        go(page, "#/warehouse/ready-for-pickup/ORD-10238", 1000)
        page.get_by_role("button", name="Cancel picking").click()
        d = dialog(page)
        d.get_by_label("Reason").select_option(label="Other")
        check("cancel picking: Other needs a note", "Write a note of at least 5 characters." in d.inner_text())
        d.get_by_label("Note").fill("the box got wet on the shelf")
        d.get_by_role("button", name="Cancel picking").click()
        page.wait_for_timeout(1000)
        text = main_text(page)
        check("cancel picking: a packed package loses its Delivery Worker", "the box got wet on the shelf" in text and "The package is at the warehouse." in card(page, "packageTitle").inner_text() and page.get_by_role("button", name="Print label").count() == 0)
        go(page, "#/warehouse/stock/SKU-1002", 1000)
        check("stock history: the broken unit names its order and note", all(t in main_text(page) for t in ["Broken items, 1 unit", "Order ORD-10256", "the pack is cracked"]), main_text(page)[:300])
        log_in(page, "client_0460")
        go(page, "#/client/orders/ORD-10262", 1000)
        check("client: Picking failed in client words, without the worker", "The warehouse could not prepare your order." in main_text(page) and "wh_picker" not in main_text(page))
        log_in(page, "wh_picker_02")

        # ----- View packing and pickup, until the order is delivered or cancelled
        for reference, status, shown in [
            ("ORD-10234", "Ready for redelivery", True), ("ORD-10241", "Shipped", True), ("ORD-10247", "Out for delivery", True), ("ORD-10246", "Delivery failed", True),
            ("ORD-10245", "Awaiting Warehouse", True), ("ORD-10229", "Return damaged", True), ("ORD-10254", "Picking failed", True), ("ORD-10258", "Picking failed", False),
            ("ORD-10001", "Delivered", False),
        ]:
            go(page, f"#/warehouse/history/{reference}", 700)
            link = page.get_by_role("link", name="View packing and pickup").count() == 1
            check(f"view packing: {reference} ({status}) {'offers' if shown else 'does not offer'} it", link == shown and status in page.locator("h1").inner_text(), page.locator("h1").inner_text())
        go(page, "#/warehouse/history/ORD-10245", 900)
        text = main_text(page)
        check("order: the timeline names the collection and the hand-back, without names", "Collected for delivery." in text and "Handed back to the warehouse." in text and "dl_driver" not in text)
        page.get_by_role("link", name="View packing and pickup").click()
        page.wait_for_timeout(900)
        text = main_text(page)
        check("packing view: collection, hand-back and who has the package, read only", all(t in text for t in ["Collected by dl_driver_04", "Handed back by dl_driver_04", "dl_driver_04 has the package.", "Back to all orders history"]) and page.get_by_role("button", name="Cancel picking").count() == 0)
        go(page, "#/warehouse/history/ORD-10255/packing", 900)
        check("packing view: read only from the history, also while picking could be cancelled", "dl_driver_01 collects the package." in main_text(page) and page.get_by_role("button", name="Cancel picking").count() == 0)
        go(page, "#/warehouse/history/ORD-10001/packing", 900)
        check("packing view: refused once the order is delivered", "not open for picking" in main_text(page) and "until an order is delivered or cancelled" in main_text(page))

        # ----- refused task, then reassigned to me
        go(page, "#/warehouse/tasks/ORD-10248", 1100)
        check("task: a task another worker is picking is refused", "being picked by another worker" in main_text(page))
        tool = run_tool(page, "Reassign a picking task to me as an Admin", {"Picking task": "~ORD-10248"})
        check("test tools: a task is reassigned to me", "is now yours" in tool, tool)
        go(page, "#/warehouse/tasks/ORD-10248", 1100)
        check("task: reassigned task says from whom and to check the progress", "reassigned to you from wh_picker_05" in main_text(page) and "Reassigned" in main_text(page))

        # ----- an Admin changes the order behind the open page
        admin_behind(page, "ORD-10248", "READY_FOR_PICKUP")
        field = page.get_by_label("Product code", exact=True)
        field.fill("SKU-1023")
        field.press("Enter")
        page.wait_for_timeout(1300)
        text = main_text(page)
        check("changed by an Admin: the next scan is refused with the server's words", "An Admin changed order ORD-10248 to Ready for pickup." in text and page.get_by_role("link", name="Open my orders").count() == 1, text[:200])
        check("changed by an Admin: the page shows what is true now", "Ready for pickup" in page.locator("h1").inner_text() and page.get_by_role("button", name="Print label").count() == 1)
        go(page, "#/warehouse/tasks/ORD-10244", 1000)
        admin_behind(page, "ORD-10244", "CANCELLED")
        page.get_by_role("button", name="Cancel picking").click()
        dialog(page).get_by_label("Reason").select_option(label="Other")
        dialog(page).get_by_label("Note").fill("no stock left")
        dialog(page).get_by_role("button", name="Cancel picking").click()
        page.wait_for_timeout(1300)
        check("changed by an Admin: a closed task says so and leads to the order", "An Admin changed order ORD-10244 to Cancelled." in main_text(page) and page.get_by_role("link", name="Open order ORD-10244").count() == 1, main_text(page)[:200])

        # ----- returns: all good, broken and missing, a cancelled order
        go(page, "#/warehouse/returns", 900)
        text = main_text(page)
        check("returns: two packages to check, with who handed them back and why", all(t in text for t in ["2 returns to check.", "235", "PKG-10252", "dl_driver_03", "The box corner was crushed"]))
        check("returns: checked ones show their result", "Return damaged" in card(page, "checkedTitle").inner_text() and "Ready for redelivery" in card(page, "checkedTitle").inner_text())
        page.get_by_role("link", name="Check return of package 235").click()
        page.wait_for_timeout(1000)
        check("check return: blocked until the package matches", "Scan the package or type its package ID first." in main_text(page))
        code = page.get_by_label("Package ID or QR", exact=True)
        code.fill("236")
        code.press("Enter")
        page.wait_for_timeout(400)
        check("check return: another package is refused", "This is not package 235." in main_text(page))
        code.fill("235")
        code.press("Enter")
        page.wait_for_timeout(400)
        check("check return: the typed package ID matches", "This is package 235." in main_text(page))
        check("check return: blocked until every item is counted", "Count the good units of SKU-1062 first." in main_text(page) and "Count every item to see the result." in main_text(page))
        count_all(page)
        check("check return: all good is Ready for redelivery", "becomes Ready for redelivery" in card(page, "returnResultTitle").inner_text())
        page.get_by_role("button", name="Confirm check").click()
        page.wait_for_timeout(1300)
        check("check return: recorded, and the page goes back to the list", "All items are good. Order ORD-10252 is ready for redelivery." in toast_text(page) and page.url.endswith("/warehouse/returns"), toast_text(page))
        go(page, "#/warehouse/ready-for-pickup/ORD-10252", 900)
        text = main_text(page)
        check("redelivery: a Delivery Worker is assigned again, with the check in its history", "Return checked by wh_picker_02: all items good" in text and re.search(r"Assigned to dl_driver_0\d", text) is not None and "Came back good" in text)
        go(page, "#/warehouse/returns", 900)
        page.get_by_role("link", name="Check return of package 230").click()
        page.wait_for_timeout(1000)
        code = page.get_by_label("Package ID or QR", exact=True)
        code.fill("pkg-10245")
        code.press("Enter")
        page.wait_for_timeout(400)
        check("check return: the package code matches in small letters too", "This is package 230." in main_text(page))
        count_all(page)
        page.get_by_label("Quantity of good units of SKU-1060").fill("0")
        page.get_by_label("Quantity of broken units of SKU-1060").fill("1")
        page.get_by_label("Quantity of good units of SKU-1075").fill("0")
        result = card(page, "returnResultTitle").inner_text()
        check("check return: the missing unit is worked out, the result says Return damaged", re.search(r"1\s+Broken\s+1\s+Missing|Broken\s+1\s+Missing\s+1|1\s*Broken\s*1\s*Missing", result) is not None and "becomes Return damaged" in result, result)
        page.get_by_label("Note").fill("one lamp has a crack")
        page.get_by_role("button", name="Confirm check").click()
        page.wait_for_timeout(400)
        check("check return: broken or missing units ask again and list what changes", "broken or missing?" in dialog(page).inner_text() and "An Admin refunds and cancels it." in dialog(page).inner_text())
        dialog(page).get_by_role("button", name="Confirm check").click()
        page.wait_for_timeout(1300)
        check("check return: Return damaged, an Admin acts next", "Items are broken or missing. An Admin refunds and cancels order ORD-10245." in toast_text(page), toast_text(page))
        text = main_text(page)
        check("returns: nothing left to check", "All clear" in text and "2 good, 1 broken, 1 missing" in text, text[:200])
        go(page, "#/warehouse/stock/SKU-1060", 900)
        check("stock history: the broken unit of a return changes no stock", "No change" in main_text(page) and "one lamp has a crack" in main_text(page))
        log_in(page, "client_0479")
        go(page, "#/client/orders/ORD-10245", 1000)
        check("client: Return damaged in client words", "Your returned package was damaged." in main_text(page))
        log_in(page, "wh_picker_02")
        tool = run_tool(page, "Set an order to any status as an Admin", {"Order": "~ORD-10241", "New status": "Cancelled"})
        check("test tools: an Admin cancels a shipped order", "set order ORD-10241 to Cancelled" in tool, tool)
        go(page, "#/warehouse/returns", 900)
        check("returns: the package of a cancelled order comes back", "Order cancelled" in main_text(page))
        page.get_by_role("link", name="Check return of package 227").click()
        page.wait_for_timeout(900)
        page.get_by_label("Package ID or QR", exact=True).fill("227")
        page.get_by_label("Package ID or QR", exact=True).press("Enter")
        count_all(page)
        check("check return: a cancelled order stays cancelled", "The order stays cancelled." in card(page, "returnResultTitle").inner_text())
        run_tool_open = page.url
        admin_behind(page, "ORD-10241", "READY_FOR_PICKING")
        page.get_by_role("button", name="Confirm check").click()
        page.wait_for_timeout(1300)
        text = main_text(page)
        check("check return: refused when an Admin changed the order meanwhile", "An Admin changed order ORD-10241 to Ready for picking." in text and "Closed by an Admin" in text and page.get_by_role("link", name="Open returns").count() == 1, f"{run_tool_open} {text[:200]}")
        tool = run_tool(page, "Hand a package back as its Delivery Worker", {"Order": "~out for delivery"})
        check("test tools: a failed delivery is handed back", "It waits on Returns." in tool, tool)
        check("frame: Returns counter follows", "1 to check" in counter(page, "/warehouse/returns"), counter(page, "/warehouse/returns"))

        # ----- collection, and nobody to deliver
        tool = run_tool(page, "Collect a package as its Delivery Worker", {"Package": "~ORD-10255"})
        check("test tools: the assigned worker collects the package", "dl_driver_01 collected package 236. Order ORD-10255 is now Shipped." in tool, tool)
        go(page, "#/warehouse/stock/SKU-1034", 900)
        check("stock history: a collection lowers the physical stock", "Collected, 1 unit" in main_text(page) and "Order ORD-10255" in main_text(page))
        run_tool(page, "Send the Delivery Workers home")
        go(page, "#/warehouse/ready-for-pickup", 900)
        check("ready for pickup: nobody is active, so the packages wait for a Delivery Worker", main_text(page).count("Waiting for a Delivery Worker") >= 3, main_text(page)[:300])
        run_tool(page, "Send the Delivery Workers home")
        go(page, "#/warehouse/ready-for-pickup", 900)
        check("ready for pickup: active workers get the packages that waited", "Waiting for a Delivery Worker" not in main_text(page) and "dl_driver_0" in main_text(page))

        # ----- stock
        go(page, "#/warehouse/stock", 1000)
        text = main_text(page)
        check("stock: products with physical, reserved and available", "128 products" in text and "Available" in text and "with a shortfall" in text)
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
        check("restock: the window says what the stock becomes", "After this:" in dialog(page).inner_text())
        dialog(page).get_by_role("button", name="Record restock").click()
        page.wait_for_timeout(800)
        check("stock: a restock adds to the physical stock", "Restock recorded: 6 units of SKU-1018. Physical stock is now" in toast_text(page), toast_text(page))
        page.get_by_role("link", name="SKU-1018").click()
        page.wait_for_timeout(900)
        text = main_text(page)
        check("product stock: the three numbers as one sum, and the history", re.search(r"\d+\s+physical\s+minus\s+\d+\s+reserved\s+is\s+\d+\s+available", text) is not None and "Restock, 6 units" in text and "Not recorded" in text, text[:300])
        page.get_by_role("button", name="Record broken items").click()
        d = dialog(page)
        d.get_by_label("Broken units").fill("2")
        d.get_by_label("Reason").select_option(label="Other")
        check("broken items: Other needs a note", "Write a note for Other." in d.inner_text())
        d.get_by_label("Reason").select_option(label="Damaged in storage")
        d.get_by_role("button", name="Record broken items").click()
        page.wait_for_timeout(800)
        check("broken items: recorded with the new physical stock", "Broken items recorded: 2 units of SKU-1018." in toast_text(page) and "Damaged in storage" in main_text(page), toast_text(page))
        run_tool(page, "Lose the answer of the next change")
        go(page, "#/warehouse/stock/SKU-1018", 900)
        page.get_by_role("button", name="Record count").click()
        d = dialog(page)
        d.get_by_label("Counted units").fill("0")
        check("count: below the reserved units the window shows the shortfall", "short." in d.inner_text() or "0 available" in d.inner_text(), d.inner_text()[-200:])
        d.get_by_label("Counted units").fill("1")
        check("count: blocked until a reason", d.get_by_role("button", name="Record count").get_attribute("aria-disabled") == "true")
        d.get_by_label("Reason").fill("weekly count of aisle 2")
        d.get_by_role("button", name="Record count").click()
        page.wait_for_timeout(800)
        check("count: a lost answer locks the window and offers the same change", "The answer did not arrive" in dialog(page).inner_text() and dialog(page).get_by_label("Counted units").is_disabled())
        dialog(page).get_by_role("button", name="Retry the same count").click()
        page.wait_for_timeout(900)
        check("count: the retry gets the saved answer", "Count recorded: physical stock of SKU-1018 is now 1." in toast_text(page), toast_text(page))
        check("count: recorded once", main_text(page).count("Count, 1 unit") == 1)

        # ----- notifications
        go(page, "#/warehouse/notifications", 900)
        text = main_text(page)
        check("notifications: returns on their way and Admin messages with New flags", all(t in text for t in ["Return on its way", "Task assigned to you", "Order changed by an Admin", "New"]))
        check("notifications: new orders of 7 days with their step", "New orders" in text and page.get_by_role("link", name=re.compile("^(Start picking|Open order) order ORD-")).count() > 0)
        unread = int(re.search(r"(\d+) unread", counter(page, "/warehouse/notifications")).group(1))
        page.get_by_role("button", name=re.compile("^Mark as read")).first.click()
        page.wait_for_timeout(700)
        check("notifications: mark one as read", f"{unread - 1} unread" in counter(page, "/warehouse/notifications"), counter(page, "/warehouse/notifications"))
        page.get_by_role("button", name="Mark all as read").click()
        page.wait_for_timeout(800)
        check("notifications: mark all as read", counter(page, "/warehouse/notifications") == "" and "marked as read" in toast_text(page))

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
        check("order: journey with Now, items, activity", all(t in text for t in ["Where the order is", "Items", "Order activity", "Packing confirmed", "Picking cancelled."]))
        check("order: no client details on Warehouse pages", "Flat" not in text and "5550" not in text)
        page.get_by_role("button", name="Show order QR").click()
        page.wait_for_timeout(400)
        check("order: Show order QR", "ORD-10238" in dialog(page).inner_text())
        dialog(page).get_by_role("button", name="Close").click()

        # ----- scan log
        go(page, "#/warehouse/scan-log", 1000)
        text = main_text(page)
        check("scan log: current task, activity today and scan errors", all(t in text for t in ["Current picking task", "Activity today", "Scan errors", "Picked 1 unit of", "Picking cancelled"]))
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
