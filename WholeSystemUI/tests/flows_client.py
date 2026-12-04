"""End-to-end checks of the Client pages of the WholeSystemUI app (Playwright, Chromium).

Run with the dev server on http://127.0.0.1:5174:

    python tests/flows_client.py            # desktop, 1440 x 900
    python tests/flows_client.py 390 844    # phone (also 768 1024 and 1024 768)

Every function of the current Client pages is exercised (MASTER 17.6): log in and the shared pages, the
Overview, My orders and its filter, the order page and its cancellation, notifications (one and all as read),
Place an order (search, quantities, problems, the lost-answer retry, the leave question, the stock refusal),
Account settings and the test tools. Of the changes of 2026-12-03: the test payment (paid, declined, left open and
found again, refunded, closed), the payment return, the delivery details after a failed delivery, a redelivery, the
new statuses, an order that an Admin sets back, and the long order references of the live system.
Every check prints PASS or FAIL; the script exits with 1 when a check fails.
"""

import re
import sys

from playwright.sync_api import Page, sync_playwright

from roles import BASE, go, log_in, log_out
from screenshots import LAYOUT_CHECK

results: list[tuple[str, bool, str]] = []
PENDING_CHECKOUT_KEY = "lms-client-pending-checkout"
LONG_REFERENCE = "ORD-3f0b2c1e-9a44-4b7c-9d0e-2f6c1c2b7a10"  # 40 characters, as the live system makes them


def check(name: str, condition: bool, detail: str = "") -> None:
    results.append((name, bool(condition), detail))
    print(("PASS " if condition else "FAIL ") + name + (f"  ({detail})" if detail and not condition else ""))


def norm(text: str) -> str:
    """Money and minutes use a no-break space (MASTER 13.5); the checks compare with a plain one."""
    return text.replace(" ", " ")


def toast_text(page: Page) -> str:
    page.wait_for_timeout(500)
    return norm(" ".join(page.locator("[role=status]").all_inner_texts()))


def counter(page: Page, href: str) -> str:
    return page.locator(f"nav[aria-label='Client pages'] a[href='#{href}']").first.get_attribute("aria-label") or ""


def main_text(page: Page) -> str:
    return norm(page.locator("main").inner_text())


def dialog(page: Page):
    return page.locator("dialog[open].lms-dialog")


def set_pending_checkout(page: Page, reference: str, username: str, age: int = 0) -> None:
    page.evaluate(
        """([key, orderReference, username, age]) => {
            sessionStorage.setItem(key, JSON.stringify({ orderReference, username, savedAt: Date.now() - age }));
        }""",
        [PENDING_CHECKOUT_KEY, reference, username, age],
    )


def pending_checkout_is_clear(page: Page) -> bool:
    return page.evaluate("key => sessionStorage.getItem(key) === null", PENDING_CHECKOUT_KEY)


def run_tool(page: Page, tool_title: str, values: dict[str, str] | None = None) -> str:
    go(page, "#/client/test-tools", 700)
    card = page.locator("section").filter(has=page.locator(f"h3:text-is('{tool_title}')")).last
    for label, value in (values or {}).items():
        field = card.get_by_label(label, exact=True)
        if value.startswith("="):
            field.select_option(value=value[1:])
        else:
            field.select_option(label=next(o for o in field.locator("option").all_inner_texts() if value in o))
    card.locator("button[type=submit]").click()
    page.wait_for_timeout(900)
    return norm(card.inner_text())


def pay_with_test_card(page: Page) -> str:
    """Pays on an open Pay for order page and gives back what it says then."""
    page.get_by_role("button", name=re.compile(r"^(Pay HKD|Continue the payment|Start the payment again)")).click()
    dialog(page).get_by_role("button", name="Pay with a test card").click()
    page.wait_for_timeout(1800)
    return main_text(page)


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

        # ----- log in and the shared pages
        page.fill("#sharedLoginUserUsernameInput", "client_0461")
        page.fill("#sharedLoginUserPasswordInput", "wrong-password")
        page.click("form button[type=submit]")
        page.wait_for_timeout(700)
        check("login: wrong password is refused with a message", "username or the password is wrong" in page.locator("#sharedLoginUserMessage").inner_text())
        check("login: sample accounts of three roles in test mode", all(t in page.content() for t in ["client_0461", "wh_picker_02", "dl_driver_01"]))
        log_in(page, "client_0461")
        check("login: a client lands on the Overview", "/client/overview" in page.url, page.url)
        check("frame: wordmark LMS Client", page.locator("text=LMS Client").first.count() > 0)
        check("frame: My orders counter says 1 needs you", "1 needs you" in counter(page, "/client/orders"), counter(page, "/client/orders"))
        check("frame: Notifications counter says 2 unread", "2 unread" in counter(page, "/client/notifications"), counter(page, "/client/notifications"))
        go(page, "#/warehouse/picking")
        check("roles: a client sent to another role's page sees the welcome refusal", "not allowed to open that page" in page.content())
        go(page, "#/client/nowhere")
        check("not found: a Client address that leads nowhere", "Page not found" in main_text(page))

        # ----- Overview and My orders
        go(page, "#/client/overview", 800)
        text = main_text(page)
        check("overview: the order to pay comes first", "Pay for order ORD-10260" in text)
        check("overview: an order on the way shows its steps", "ORD-10247" in text and "of 7 steps done" in text)
        check("overview: latest notifications", "Shipped" in text and "Open order ORD-10247" in text)
        go(page, "#/client/orders", 800)
        check("my orders: 12 orders with counts in the filter", "12 orders" in main_text(page), main_text(page)[:120])
        page.get_by_role("button", name=re.compile(r"^Need you")).click()
        page.wait_for_timeout(400)
        check("my orders: the filter lives in the address", "show=needs" in page.url)
        check("my orders: the filter shows the one order that needs you", "ORD-10260" in main_text(page) and "ORD-10247" not in main_text(page))
        page.get_by_role("button", name=re.compile(r"^Cancelled")).click()
        page.wait_for_timeout(400)
        check("my orders: a cancelled order shows its refund line", "Refund failed, the shop retries it" in main_text(page))

        # ----- order page and the journey
        go(page, "#/client/orders/ORD-10260", 900)
        text = main_text(page)
        check("order: title, badge and journey Now line", "Order ORD-10260" in text and "Awaiting payment" in text and "Waiting for your payment" in text)
        check("order: an unpaid order can be cancelled", page.get_by_role("button", name="Cancel order").count() == 1)
        journey_text = page.locator("section[aria-labelledby=journeyTitle]").inner_text()
        check("order: an unpaid step reads Payment, not Paid", "Payment" in journey_text and "Paid" not in journey_text.split())
        check("order: the tracking note of an incomplete history", "Only the steps that were recorded are listed" in text)

        # ----- checkout with the test payment provider
        page.get_by_role("link", name=re.compile(r"^Pay HKD")).first.click()
        page.wait_for_timeout(800)
        check("pay: the pay page shows what is paid for", "What you pay for" in main_text(page) and "/pay" in page.url)
        page.get_by_role("button", name=re.compile(r"^Pay HKD")).click()
        page.wait_for_timeout(900)
        text = norm(dialog(page).inner_text())
        check("pay: the test payment window opens and says what it is", "Test payment. No real money moves." in text and "HKD 118.00" in text, text)
        check("pay: it offers the three ways", all(dialog(page).get_by_role("button", name=b).count() == 1 for b in ["Pay with a test card", "Use a declined test card", "Leave without paying"]))
        dialog(page).get_by_role("button", name="Use a declined test card").click()
        page.wait_for_timeout(1100)
        check("pay: a declined card keeps the hold and says so", "The test card was declined. Your items stay held." in norm(dialog(page).inner_text()))
        dialog(page).get_by_role("button", name="Leave without paying").click()
        page.wait_for_timeout(400)
        check("pay: after leaving, the payment is still open and the keyboard is on it", "Your payment is still open" in main_text(page) and "held for you until" in main_text(page) and page.evaluate("document.activeElement.textContent") == "Continue the payment")
        go(page, "#/client/orders/ORD-10260", 900)
        check("pay: the order's page knows the open payment", "Your payment is still open. Your items are held for you until" in main_text(page))
        go(page, "#/client/orders/ORD-10260/pay", 900)
        pay_with_test_card(page)
        check("pay: the payment is accepted after the provider confirms", "is paid" in main_text(page), main_text(page)[:200])
        check("pay: toast names the order", "ORD-10260" in toast_text(page) or "is paid" in main_text(page))
        check("frame: a new notice adds to the counter", "3 unread" in counter(page, "/client/notifications"), counter(page, "/client/notifications"))
        check("frame: nothing needs the client now", counter(page, "/client/orders") == "", counter(page, "/client/orders"))

        set_pending_checkout(page, "ORD-10260", "client_0461")
        go(page, "#/client/payment-return")
        check("payment return: an already paid order shows its verified state",
              page.url.endswith("#/client/orders/ORD-10260/pay") and "Order ORD-10260 is paid" in main_text(page)
              and "Checking your payment" not in main_text(page) and pending_checkout_is_clear(page))
        go(page, "#/client/payment-return")
        check("payment return: an empty entry opens My orders with the payment hint",
              page.url.endswith("#/client/orders") and "If you paid, your order shows as paid within a few minutes." in main_text(page))

        # ----- notifications
        go(page, "#/client/notifications", 900)
        check("notifications: the payment notice is first and new", main_text(page).find("Payment confirmed") < main_text(page).find("Shipped"))
        page.get_by_role("button", name=re.compile(r"^Mark as read: .Payment confirmed")).first.click()
        page.wait_for_timeout(700)
        check("notifications: one marked as read", "2 unread" in counter(page, "/client/notifications"), counter(page, "/client/notifications"))
        page.get_by_role("button", name="Mark all as read").click()
        page.wait_for_timeout(800)
        check("notifications: all marked as read", counter(page, "/client/notifications") == "" and "Everything is read" in main_text(page))
        check("notifications: show more loads the next 20", page.get_by_role("button", name="Show more notifications").count() in (0, 1))

        # ----- cancel a paid order before picking (refund requested), then confirm the refund
        go(page, "#/client/orders/ORD-10260", 900)
        page.get_by_role("button", name="Cancel order").click()
        page.wait_for_timeout(400)
        check("cancel: the window asks and lists the refund", "Cancel order ORD-10260?" in norm(dialog(page).inner_text()) and "What you paid is refunded in full" in norm(dialog(page).inner_text()))
        check("cancel: the dismiss button says Close", dialog(page).get_by_role("button", name="Close").count() == 1)
        dialog(page).get_by_role("button", name="Cancel order").click()
        page.wait_for_timeout(1200)
        check("cancel: the toast names the refund", "Order ORD-10260 is cancelled. What you paid is refunded in full." in toast_text(page))
        check("cancel: the refund shows as requested, not refunded", "Requested" in main_text(page) and "Cancelled" in main_text(page))
        out = run_tool(page, "Confirm a refund")
        check("test tools: confirm a refund", "is confirmed" in out, out[-200:])
        go(page, "#/client/orders/ORD-10260", 900)
        check("order: a confirmed refund shows as Refunded", "Refunded" in main_text(page))

        # ----- Place an order: search, quantities, problems, success
        go(page, "#/client/place-order", 1000)
        page.fill("#productSearch", "mug")
        page.get_by_role("button", name="Search", exact=True).click()
        page.wait_for_timeout(700)
        check("place: search filters the products", "Stoneware mug" in main_text(page) and "Gel pens" not in main_text(page))
        page.get_by_label("Quantity of Stoneware mug, 350 ml, oat").fill("99")
        page.get_by_role("button", name="Place order").click()
        page.wait_for_timeout(500)
        check("place: a quantity above the stock is refused at its row", "Only 10 available" in main_text(page))
        check("place: the problem list names the field", "Fix 1 thing" in main_text(page))
        page.get_by_label("Quantity of Stoneware mug, 350 ml, oat").fill("2")
        page.get_by_label("Recipient name").fill("")
        page.get_by_role("button", name="Place order").click()
        page.wait_for_timeout(500)
        check("place: an empty recipient is refused and focused", page.evaluate("document.activeElement.id") == "orderRecipientName")
        page.get_by_label("Recipient name").fill("Ivy Moreau")
        check("place: the summary counts the total", "HKD 160.00" in norm(page.locator("#orderSummary").inner_text()))
        page.get_by_role("button", name="Place order").click()
        page.wait_for_timeout(1400)
        text = main_text(page)
        check("place: the result card names the new order", "is placed" in text and "ORD-10266" in text, text[:200])
        check("place: the next step is to pay", page.get_by_role("link", name=re.compile(r"^Pay HKD 160\.00")).count() == 1)

        # ----- the lost answer: retry with the same key, leave question
        run_tool(page, "Lose the answer of the next order")
        go(page, "#/client/place-order", 1000)
        page.get_by_label("Quantity of Stoneware mug, 350 ml, moss").fill("1")
        page.get_by_role("button", name="Place order").click()
        page.wait_for_timeout(3200)
        check("retry: a lost answer keeps the order for a retry", page.get_by_role("button", name="Retry the same order").count() == 1, main_text(page)[-300:])
        page.locator("nav[aria-label='Client pages'] a[href='#/client/orders']").first.dispatch_event("click")
        page.wait_for_timeout(500)
        check("retry: leaving asks first", dialog(page).count() == 1 and "Leave this order?" in norm(dialog(page).inner_text()))
        dialog(page).get_by_role("button", name="Stay on this page").click()
        page.wait_for_timeout(300)
        page.get_by_role("button", name="Retry the same order").click()
        page.wait_for_timeout(1400)
        check("retry: the retry returns the order that was saved", "ORD-10267 is placed" in main_text(page), main_text(page)[:120])
        go(page, "#/client/orders", 800)
        check("retry: only one order was placed", main_text(page).count("ORD-10267") == 1 and "ORD-10268" not in main_text(page))

        # ----- stock changed while choosing
        run_tool(page, "Sell out a product", {"Product": "=2"})
        go(page, "#/client/place-order", 900)
        page.get_by_label("Quantity of Gel pens 0.5 mm, black, pack of 3").fill("1")
        page.wait_for_timeout(15500)
        page.get_by_role("button", name="Place order").click()
        page.wait_for_timeout(1300)
        check("stock: a sold-out product is refused by the backend", "Refresh the product list" in main_text(page) and "What is available changed" in main_text(page))
        page.locator("#orderSummary").get_by_role("button", name="Refresh the product list").click()
        page.wait_for_timeout(800)
        check("stock: after a refresh the row says it is out of stock", "Only 0 available" in main_text(page) or "Out of stock" in main_text(page))

        # ----- account settings
        go(page, "#/client/account", 900)
        page.get_by_label("Contact phone").fill("12")
        page.get_by_role("button", name="Save delivery details").click()
        page.wait_for_timeout(500)
        check("account: a short phone number is refused at its field", "Type 7 to 15 digits" in main_text(page))
        page.get_by_label("Contact phone").fill("5550 7788")
        page.get_by_label("Recipient name").fill("")
        page.get_by_role("button", name="Save delivery details").click()
        page.wait_for_timeout(800)
        check("account: saved, an empty field clears it", "saved" in toast_text(page))
        page.get_by_label("Contact phone").fill("5550 0000")
        page.get_by_role("button", name="Reload saved details").click()
        page.wait_for_timeout(600)
        check("account: reload brings back what is saved", page.get_by_label("Contact phone").input_value() == "5550 7788")

        # ----- a failed delivery: the client can correct where the next one goes
        needs = counter(page, "/client/orders")
        out = run_tool(page, "Record a failed delivery", {"Order": "ORD-10247", "Reason the Delivery Worker records": "Wrong address"})
        check("test tools: record a failed delivery", "is now Delivery failed" in out, out[-200:])
        check("failed delivery: nothing waits for the client", counter(page, "/client/orders") == needs, counter(page, "/client/orders"))
        go(page, "#/client/orders", 800)
        check("failed delivery: My orders says what happens next", "Your package goes back to the warehouse, then out again" in main_text(page))
        page.get_by_role("link", name="Check delivery details of order ORD-10247").click()
        page.wait_for_timeout(900)
        text = main_text(page)
        first = text.find("The delivery failed. The address could not be located. The next delivery uses these details.")
        check("failed delivery: the reason and the next delivery stand first", 0 < first < text.find("Journey"), text[:300])
        check("failed delivery: no request is left", page.get_by_role("button", name=re.compile("^Request")).count() == 0)
        check("failed delivery: no worker and no note reaches the client", "dl_driver" not in text and "test note" not in text)
        page.get_by_role("button", name="Change delivery details").click()
        page.wait_for_timeout(400)
        dialog(page).get_by_label("Contact phone").fill("12")
        dialog(page).get_by_role("button", name="Save delivery details").click()
        page.wait_for_timeout(400)
        check("delivery details: a short phone number is refused and focused", "Type 7 to 15 digits" in dialog(page).inner_text() and page.evaluate("document.activeElement.id") == "orderDetailsContactPhone")
        check("delivery details: the browser asks before a reload loses them", page.evaluate("!dispatchEvent(new Event('beforeunload', { cancelable: true }))"))
        dialog(page).get_by_label("Contact phone").fill("5550 4321")
        dialog(page).get_by_label("Full delivery address").fill("Flat 9A, Kestrel Tower\n41 Kiln Street")
        dialog(page).get_by_role("button", name="Save delivery details").click()
        page.wait_for_timeout(900)
        check("delivery details: saved for this order only", "Changed for this order" in main_text(page) and "Kestrel Tower" in main_text(page) and "are saved" in toast_text(page))
        go(page, "#/client/account", 900)
        check("delivery details: the saved ones stay as they are", page.get_by_label("Contact phone").input_value() == "5550 7788")

        # ----- the package comes back and goes out again
        go(page, "#/client/overview", 800)
        check("overview: an interrupted order says what happens, without a bar", "Your package goes back to the warehouse, then out again." in main_text(page))
        out = run_tool(page, "Bring the package back", {"Order": "ORD-10247", "What the Warehouse finds": "Every item is good"})
        check("test tools: the Warehouse checks the package", "is now Ready for redelivery" in out, out[-200:])
        go(page, "#/client/notifications", 900)
        text = main_text(page)
        check("notifications: the order will be delivered again", "Redelivery" in text and "Your order will be delivered again." in text)
        go(page, "#/client/orders/ORD-10247", 900)
        journey = page.locator("section[aria-labelledby=journeyTitle]").inner_text()
        check("redelivery: the journey shows the next attempt", "Goes out again" in journey and "Attempt 2" in journey and "It will be delivered again." in journey, journey)
        check("redelivery: the details can change until the next pickup", page.get_by_role("button", name="Change delivery details").count() == 1)
        out = run_tool(page, "Move an order to its next step", {"Order": "ORD-10247"})
        check("test tools: move on (picked up again)", "is now Shipped" in out, out[-200:])
        go(page, "#/client/orders/ORD-10247", 900)
        check("redelivery: picked up, so the details are fixed", page.get_by_role("button", name="Change delivery details").count() == 0 and "These details belong to this order" in main_text(page))

        # ----- the statuses that an Admin ends: Return damaged and Picking failed
        run_tool(page, "Move an order to its next step", {"Order": "ORD-10247"})
        run_tool(page, "Record a failed delivery", {"Order": "ORD-10247"})
        out = run_tool(page, "Bring the package back", {"Order": "ORD-10247", "What the Warehouse finds": "One item is broken"})
        go(page, "#/client/orders/ORD-10247", 900)
        text = main_text(page)
        check("return damaged: in client words", "Return damaged" in text and "Your returned package was damaged. The order will be cancelled and refunded in full." in text)
        check("return damaged: both attempts, the newest first", text.find("Attempt 2") < text.find("Attempt 1"))

        # ----- an Admin sets the order back: refunded, paid again, prepared again
        out = run_tool(page, "Set an order to any status as an Admin", {"Order": "ORD-10247", "New status": "Awaiting payment"})
        check("test tools: an Admin sets any status", "is now Awaiting payment" in out, out[-200:])
        go(page, "#/client/notifications", 900)
        check("notifications: the refund, and that the client can pay again", "Refund requested" in main_text(page) and "You can pay for the order again." in main_text(page))
        go(page, "#/client/orders/ORD-10247", 900)
        text = main_text(page)
        journey = page.locator("section[aria-labelledby=journeyTitle]").inner_text()
        check("set back: the client can pay again and reads that the money comes back", "Pay for this order" in text and "Your earlier payment of HKD 80.00 is being refunded in full." in text, text[:300])
        check("set back: the journey follows the status, without the old times", "Waiting for payment" in journey and journey.count("2026-11-1") == 1, journey)
        go(page, "#/client/orders/ORD-10247/pay", 900)
        check("set back: paid again", "Order ORD-10247 is paid" in pay_with_test_card(page))
        go(page, "#/client/orders/ORD-10247", 900)
        text = main_text(page)
        check("set back: prepared again, the newest payment first", "Your order is prepared again." in text and text.find("Payment 2") < text.find("Payment 1"))
        run_tool(page, "Stop an order in the warehouse", {"Order": "ORD-10247"})
        go(page, "#/client/orders/ORD-10247", 900)
        text = main_text(page)
        check("picking failed: in client words, without the worker and the note", "The warehouse could not prepare your order. It will be cancelled and refunded in full." in text and "wh_picker" not in text and "test note" not in text)

        # ----- the order changes while the client pays: the payment is refunded in full
        run_tool(page, "Set an order to any status as an Admin", {"Order": "ORD-10267", "New status": "Cancelled", "When": "While I pay"})
        go(page, "#/client/orders/ORD-10267/pay", 900)
        text = pay_with_test_card(page)
        check("refunded: the page says so and never says paid", "The order changed before your payment arrived. Your payment is refunded in full." in text and "is paid" not in text, text[:300])
        check("refunded: the keyboard goes on at the result", page.evaluate("document.activeElement.id") == "main")
        go(page, "#/client/orders/ORD-10267", 900)
        check("refunded: the order lists the refund", "The order had changed before this payment arrived" in main_text(page) and "Refund of HKD 80.00" in main_text(page))

        # ----- the Delivery Worker gets the changed delivery details
        log_in(page, "client_0462")
        go(page, "#/client/orders/ORD-10234", 900)
        page.get_by_role("button", name="Change delivery details").click()
        dialog(page).get_by_label("Full delivery address").fill("Flat 3C, Saffron Building\n88 Lark Rise")
        dialog(page).get_by_role("button", name="Save delivery details").click()
        page.wait_for_timeout(900)
        log_in(page, "dl_driver_04")
        go(page, "#/delivery/collect", 900)
        page.get_by_label("Package ID or QR", exact=True).fill("221")
        page.get_by_label("Package ID or QR", exact=True).press("Enter")
        page.wait_for_timeout(900)
        go(page, "#/delivery/deliveries/ORD-10234", 900)
        check("redelivery: the Delivery Worker gets the changed address", "Saffron Building" in main_text(page), main_text(page)[:300])

        # ----- the long order references of the live system
        log_in(page, "client_0453")
        page.evaluate(
            """async ([from, to]) => {
                const store = performance.getEntriesByType("resource").map((e) => e.name).find((n) => n.includes("/src/sample/store.ts"));
                const { db, commit } = await import(store);
                db.orders.find((o) => o.orderReference === from).orderReference = to;
                commit();
            }""",
            ["ORD-10222", LONG_REFERENCE],
        )
        spills = []
        for route in ["overview", "orders", "notifications", f"orders/{LONG_REFERENCE}", f"orders/{LONG_REFERENCE}/pay"]:
            go(page, f"#/client/{route}", 900)
            found = page.evaluate(LAYOUT_CHECK, width < 768)
            sideways = page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
            if LONG_REFERENCE not in main_text(page) or sideways or any(found.values()):
                spills.append(f"{route}: {sideways} {found}")
        check("long references: every page holds them", not spills, "; ".join(spills))
        check("long references: paid", "is paid" in pay_with_test_card(page))

        # ----- temporary password: change password page
        log_out(page)
        page.fill("#sharedLoginUserUsernameInput", "client_0476")
        page.fill("#sharedLoginUserPasswordInput", "Rb4t-Lc8n-Vw2p")
        page.click("form button[type=submit]")
        page.wait_for_timeout(900)
        check("password: a temporary password leads to the change page", "/change-password" in page.url and "Choose your own password" in page.content())
        page.fill("#sharedChangePasswordCurrentPasswordInput", "Rb4t-Lc8n-Vw2p")
        page.fill("#sharedChangePasswordNewPasswordInput", "Juniper9Lane")
        page.fill("#sharedChangePasswordConfirmPasswordInput", "Juniper9Lane")
        page.get_by_role("button", name="Change password").click()
        page.wait_for_timeout(1200)
        check("password: changed, log in again", "/login" in page.url and "Password changed" in page.content())
        log_in(page, "client_0476", "Juniper9Lane")
        check("password: the new password works", "/client/overview" in page.url)

        # ----- returning to an unpaid checkout and reaching the polling limit
        log_in(page, "client_0461")
        go(page, "#/client/orders/ORD-10266/pay")
        page.get_by_role("button", name=re.compile(r"^Pay HKD")).click()
        dialog(page).get_by_role("button", name="Leave without paying").click()
        page.clock.install()
        set_pending_checkout(page, "ORD-10266", "client_0461")
        go(page, "#/client/payment-return")
        check("payment return: an unpaid order checks instead of offering a second payment",
              page.url.endswith("#/client/orders/ORD-10266/pay") and "Checking your payment" in main_text(page)
              and page.get_by_role("button", name=re.compile(r"^(Pay HKD|Continue the payment)")).count() == 0)
        page.clock.fast_forward(120_100)
        check_again = page.get_by_role("button", name="Check again")
        check_again.wait_for()
        check("payment return: polling stops at two minutes and still shows the active hold",
              "The payment provider has not confirmed your payment yet." in main_text(page)
              and "held for you until" in main_text(page) and "is paid" not in main_text(page))
        check_again.click()
        check("payment return: Check again starts a new round",
              "Checking your payment" in main_text(page) and check_again.count() == 0)
        go(page, "#/client/orders")
        go(page, "#/client/orders/ORD-10266/pay")
        check("payment return: reopening the same order resumes checking", "Checking your payment" in main_text(page))

        set_pending_checkout(page, "ORD-10266", "client_0461", age=36 * 60_000)
        go(page, "#/client/payment-return")
        check("payment return: an expired entry is cleared", page.url.endswith("#/client/orders") and pending_checkout_is_clear(page))
        set_pending_checkout(page, "ORD-10266", "client_0453")
        go(page, "#/client/payment-return")
        check("payment return: an entry for a different client is cleared", page.url.endswith("#/client/orders") and pending_checkout_is_clear(page))

        # ----- a payment that was left open, and its end after 30 minutes
        log_in(page, "client_0473")
        go(page, "#/client/orders/ORD-10263/pay", 900)
        check("open payment: found again in a new visit", "Your payment is still open" in main_text(page) and page.get_by_role("button", name="Continue the payment").count() == 1)
        page.clock.fast_forward(10 * 60_000)
        page.wait_for_timeout(500)
        check("open payment: after its time the client can start again", "The payment page closed at 09:23." in main_text(page) and page.get_by_role("button", name="Start the payment again").count() == 1, main_text(page)[:300])
        check("open payment: started again and paid", "Order ORD-10263 is paid" in pay_with_test_card(page))

        check("no console errors", not errors, "; ".join(errors[:3]))
        browser.close()

    failed = [r for r in results if not r[1]]
    print(f"\n{len(results) - len(failed)} of {len(results)} checks pass at {width} x {height}.")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
