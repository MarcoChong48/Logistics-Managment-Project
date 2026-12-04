"""Checks the live build of the Client pages against answers in the wire format of the backend, without a backend.

    npm run build:preview:client
    python tests/wire_client.py            # 1440 x 900, also 390 844

The browser gets the staged build (.spring-preview/client/) and the answers of BACKEND_CHANGES_FOR_CODEX.md Parts 6.4 and 7 from this
script: the test payment (C1, C2: started, declined, left open and found again after a reload, closed, lost, paid, refunded), Stripe's own
page, no provider, the tracking of all 13 statuses (C3), the new notices (C4) and the delivery details (C5). Every order reference has 40
characters, as on the live system. The live check against the real backend is another step (flows on port 18097).
"""

import json
import mimetypes
import pathlib
import re
import sys
import uuid
from datetime import datetime, timedelta, timezone
from urllib.parse import unquote, urlsplit

from playwright.sync_api import Page, Route, sync_playwright

from flows_client import check, dialog, main_text, results, toast_text
from screenshots import LAYOUT_CHECK

STAGED = pathlib.Path(__file__).parent.parent / ".spring-preview" / "client"
ORIGIN = "http://lms.test"
APP = ORIGIN + "/client/redesign/index.html"
STRIPE = "https://checkout.stripe.com/c/pay/cs_test_lms"
TOKEN = {"name": "X-CSRF-TOKEN", "value": "token-of-this-session"}
STATUSES = ["AWAITING_PAYMENT", "READY_FOR_PICKING", "PICKING", "PICKING_FAILED", "READY_FOR_PICKUP", "SHIPPED", "OUT_FOR_DELIVERY",
            "DELIVERY_FAILED", "AWAITING_WAREHOUSE", "READY_FOR_REDELIVERY", "RETURN_DAMAGED", "DELIVERED", "CANCELLED"]
CAN_CHANGE = ["DELIVERY_FAILED", "AWAITING_WAREHOUSE", "READY_FOR_REDELIVERY"]
NOTICES = {  # ClientNotificationType
    "READY_FOR_REDELIVERY": "Your order will be delivered again.",
    "CLIENT_ORDER_CANCELLED": "Your order was cancelled. Your refund is being processed.",
    "CLIENT_PAYMENT_REFUNDED": "Your payment is being refunded in full. You can pay for the order again.",
}


def at(minutes: float = 0) -> str:
    return (datetime.now(timezone.utc) + timedelta(minutes=minutes)).strftime("%Y-%m-%dT%H:%M:%S.%fZ")


class Refusal(Exception):
    def __init__(self, status: int, code: str, message: str):
        self.status, self.body = status, {"code": code, "message": message}


class Backend:
    """One client with one order in each status, and what the endpoints C1 to C5 do to them."""

    def __init__(self) -> None:
        self.provider: str | None = "TEST"
        self.answer: str | None = None  # what happens to the next PAY: CLOSED, LOST or CHANGED
        self.sent: list[tuple[str, dict]] = []
        self.missing_token: list[str] = []
        self.orders = {status: self.order(status) for status in STATUSES}
        self.next_checkout = 9007199254740993  # a Java long that JavaScript numbers would round

    def order(self, status: str) -> dict:
        paid = {"status": "ACCEPTED", "createdAt": at(-300), "acceptedAt": at(-298), "refunds": []}
        order = {"orderReference": f"ORD-{uuid.uuid4()}", "orderStatus": status, "createdAt": at(-301), "deadline": at(1139),
                 "payments": [] if status == "AWAITING_PAYMENT" else [paid],
                 "details": {"version": 1, "recipientName": "Mei Lam", "phone": "5550 1234", "address": "Flat 4B, Cedar Point\n12 Lark Rise"}}
        if status == "CANCELLED":
            paid["refunds"].append({"status": "REQUESTED", "amountHkd": 118.0, "requestedAt": at(-10), "completedAt": None})
        return order

    def find(self, reference: str) -> dict:
        for order in self.orders.values():
            if order["orderReference"] == reference:
                return order
        raise Refusal(404, "CLIENT_ORDER_NOT_FOUND", "Order was not found.")

    def header(self, order: dict) -> dict:
        waiting = order["orderStatus"] == "AWAITING_PAYMENT"
        return {"orderReference": order["orderReference"], "createdAt": order["createdAt"], "orderStatus": order["orderStatus"],
                "totalAmountHkd": 118.0, "paymentDeadline": order["deadline"] if waiting else None}

    def tracking(self, order: dict) -> dict:
        status = order["orderStatus"]
        event = lambda kind, minutes, attempt=None, cycle=None: {"type": kind, "occurredAt": at(minutes), "attemptNumber": attempt, "cycleNumber": cycle}
        events, attempts = [event("ORDER_PLACED", -301)], []
        if status not in ("AWAITING_PAYMENT", "READY_FOR_PICKING"):
            events.append(event("PICKING_STARTED", -280))
        if status == "PICKING_FAILED":
            events.append(event("PICKING_FAILED", -270))
        if status in STATUSES[4:]:
            events += [event("PACKING_CONFIRMED", -260), event("PACKAGE_CREATED", -260)]
        if status in STATUSES[5:]:
            events.append(event("PACKAGE_PICKED_UP", -200, cycle=1))
        if status in STATUSES[6:]:
            outcome = "IN_PROGRESS" if status == "OUT_FOR_DELIVERY" else "DELIVERED" if status == "DELIVERED" else "UNKNOWN" if status == "CANCELLED" else "FAILED"
            ended = None if outcome == "IN_PROGRESS" else at(-160)
            attempts.append({"attemptNumber": 1, "cycleNumber": 1, "deliveryAddressVersion": 1, "startedAt": at(-190), "endedAt": ended, "outcome": outcome,
                             "failureReason": "The address could not be located." if outcome == "FAILED" else None})
            events.append(event("DELIVERY_ATTEMPT_STARTED", -190, 1, 1))
            if ended:
                events.append(event({"DELIVERED": "DELIVERY_COMPLETED", "FAILED": "DELIVERY_FAILED"}.get(outcome, "DELIVERY_ATTEMPT_ENDED"), -160, 1, 1))
        if status in ("AWAITING_WAREHOUSE", "READY_FOR_REDELIVERY", "RETURN_DAMAGED"):
            events.append(event("PACKAGE_RETURN_STARTED", -150))
        if status in ("READY_FOR_REDELIVERY", "RETURN_DAMAGED"):
            events.append(event("PACKAGE_RETURNED_TO_WAREHOUSE", -60))
        return {"orderReference": order["orderReference"], "orderStatus": status, "statusLabel": status, "currentStatusSince": None, "historyComplete": False,
                "progression": events, "deliveryAttempts": attempts, "paymentAttempts": self.payments(order), "canChangeDeliveryDetails": status in CAN_CHANGE}

    @staticmethod
    def payments(order: dict) -> list[dict]:
        return [{k: p[k] for k in ("status", "createdAt", "acceptedAt", "refunds")} for p in order["payments"]]

    def checkout(self, order: dict) -> dict:  # C2
        if order["orderStatus"] != "AWAITING_PAYMENT":
            raise Refusal(409, "CLIENT_ORDER_CHECKOUT_NOT_AVAILABLE", "The order is no longer eligible for checkout.")
        payment = next((p for p in order["payments"] if p["status"] == "PENDING"), None)
        if payment is None:
            payment = {"id": self.next_checkout, "status": "PENDING", "createdAt": at(), "acceptedAt": None, "refunds": []}
            self.next_checkout += 2
            order["payments"].append(payment)
        answer = {"checkoutId": payment["id"], "orderReference": order["orderReference"], "amountHkd": 118.0, "checkoutExpiresAt": at(30),
                  "providerCheckoutAvailable": self.provider is not None}
        if self.provider:
            answer["checkoutProvider"] = self.provider
        if self.provider == "STRIPE":
            answer["checkoutUrl"] = STRIPE
        return answer

    def test_payment(self, checkout_id: str, body: dict) -> dict:  # C1
        order = next((o for o in self.orders.values() if any(str(p.get("id")) == checkout_id for p in o["payments"])), None)
        if order is None:
            raise Refusal(404, "CLIENT_TEST_PAYMENT_NOT_FOUND", "This payment page could not be found.")
        payment = next(p for p in order["payments"] if str(p.get("id")) == checkout_id)
        if body["outcome"] == "DECLINE":
            raise Refusal(402, "CLIENT_TEST_PAYMENT_DECLINED", "The test card was declined. Your items stay held. Try another card.")
        if self.answer == "CLOSED":
            self.answer = None
            payment["status"] = "ENDED_UNPAID"
            raise Refusal(409, "CLIENT_TEST_PAYMENT_CLOSED", "This payment page is closed. Start the payment again.")
        if self.answer == "CHANGED":
            order["orderStatus"] = "CANCELLED"
            payment.update(status="REFUND_REQUIRED", refunds=[{"status": "REQUESTED", "amountHkd": 118.0, "requestedAt": at(), "completedAt": None}])
        elif payment["status"] == "PENDING":
            order["orderStatus"] = "READY_FOR_PICKING"
            payment.update(status="ACCEPTED", acceptedAt=at())
        if self.answer == "LOST":
            self.answer = None
            raise ConnectionError
        return {"orderReference": order["orderReference"], "accepted": payment["status"] == "ACCEPTED"}

    def change_details(self, order: dict, body: dict) -> dict:  # C5
        if order["orderStatus"] not in CAN_CHANGE:
            raise Refusal(409, "CLIENT_ORDER_DETAILS_LOCKED", "The delivery details of this order can no longer be changed.")
        order["details"] = {"version": order["details"]["version"] + 1, "recipientName": body["recipientName"], "phone": body["contactPhone"], "address": body["deliveryAddress"]}
        return order["details"]

    def respond(self, method: str, path: str, body: dict) -> object:
        if path == "/api/shared/session":
            return {"sharedViewSessionIsLoggedIn": True, "username": "client_live", "userID": 451, "role": "CLIENT", "mustChangePassword": False,
                    "sharedViewSessionIdleTimeoutSeconds": 900, "sharedViewSessionTestModeIsEnabled": True,
                    "sharedViewSessionSecurityToken": TOKEN["value"], "sharedViewSessionSecurityTokenHeaderName": TOKEN["name"]}
        if path == "/api/client/account":
            return {"userId": "451", "username": "client_live", "createdAt": at(-90000), "deliveryDefaults": {"recipientName": None, "contactPhone": None, "deliveryAddress": None}}
        if path == "/api/client/notifications/unread-count":
            return {"unreadCount": len(NOTICES)}
        if path == "/api/client/notifications":
            reference = self.orders["READY_FOR_REDELIVERY"]["orderReference"]
            return {"notifications": [{"notificationId": str(90 - i), "type": kind, "message": text, "orderReference": reference, "createdAt": at(-i), "isRead": False}
                                      for i, (kind, text) in enumerate(NOTICES.items())], "nextCursor": None}
        if path.startswith("/api/client/test-payments/"):
            return self.test_payment(path.rsplit("/", 1)[1], body)
        if path == "/api/client/orders":
            return {"orders": [{**self.header(o), "itemSummary": {"productCount": 1, "totalQuantity": 2}} for o in self.orders.values()], "nextCursor": None}
        match = re.fullmatch(r"/api/client/orders/([^/]+)(/\w[\w-]*)?", path)
        if match is None:
            raise Refusal(404, "NOT_FOUND", f"No fake answer for {method} {path}.")
        order = self.find(match[1])
        if match[2] == "/tracking":
            return self.tracking(order)
        if match[2] == "/checkout":
            return self.checkout(order)
        if match[2] == "/delivery-details":
            return self.change_details(order, body)
        return {**self.header(order), "items": [{"sku": "SKU-1029", "name": "Fineliner set, 12 colours", "labelSource": "CURRENT_CATALOGUE", "quantity": 2, "unitPriceHkd": 59.0}],
                "deliveryDetails": order["details"], "paymentAttempts": self.payments(order), "canCancel": order["orderStatus"] in STATUSES[:2]}

    def handle(self, route: Route) -> None:
        request = route.request
        path = unquote(urlsplit(request.url).path)
        if request.url.startswith(STRIPE):
            return route.fulfill(content_type="text/html", body="<h1>Stripe's own page</h1>")
        if not path.startswith("/api/"):
            file = STAGED / path.removeprefix("/client/")
            if not file.is_file():
                return route.fulfill(status=404, body="")
            return route.fulfill(body=file.read_bytes(), content_type=mimetypes.guess_type(file.name)[0] or "application/octet-stream")
        body = json.loads(request.post_data or "{}")
        if request.method != "GET":
            self.sent.append((path, body))
            if request.headers.get(TOKEN["name"].lower()) != TOKEN["value"]:
                self.missing_token.append(path)
        try:
            answer, status = self.respond(request.method, path, body), 200
        except Refusal as refusal:
            answer, status = refusal.body, refusal.status
        except ConnectionError:
            return route.abort()
        return route.fulfill(status=status, content_type="application/json", body=json.dumps(answer))


def show(page: Page, route: str) -> str:
    """Opens a page as after a fresh visit (a reload) and gives back its text."""
    page.goto(f"{APP}#/client/{route}")
    page.reload()
    page.wait_for_selector("h1", state="visible")
    page.get_by_text("Loading the page…", exact=True).wait_for(state="hidden")
    page.wait_for_timeout(200)
    return main_text(page)


def press(page: Page, name: str, in_window: bool = False) -> None:
    (dialog(page) if in_window else page).get_by_role("button", name=re.compile(f"^{name}")).click()
    page.wait_for_timeout(700)


def main() -> None:
    width = int(sys.argv[1]) if len(sys.argv) > 1 else 1440
    height = int(sys.argv[2]) if len(sys.argv) > 2 else 900
    if not (STAGED / "redesign" / "index.html").is_file():
        sys.exit("Build the live pages first: npm run build:preview:client")
    backend = Backend()
    with sync_playwright() as p:
        browser = p.chromium.launch()
        context = browser.new_context(viewport={"width": width, "height": height}, reduced_motion="reduce", is_mobile=width < 768, has_touch=width < 768)
        context.route("**/*", backend.handle)
        page = context.new_page()
        errors: list[str] = []
        page.on("pageerror", lambda e: errors.append(str(e)))

        # ----- the test payment: declined, left, found again, closed, lost, paid
        order = backend.orders["AWAITING_PAYMENT"]
        reference = order["orderReference"]
        show(page, f"orders/{reference}/pay")
        press(page, "Pay HKD")
        text = main_text(page) + dialog(page).inner_text()
        check("started: the test payment window opens without a Stripe address", "Test payment. No real money moves." in text, text[:300])
        press(page, "Use a declined test card", True)
        check("declined (402): the server's words, and the window stays", "The test card was declined. Your items stay held. Try another card." in dialog(page).inner_text())
        press(page, "Leave without paying", True)
        check("left: the payment is still open", "Your payment is still open" in main_text(page) and "held for you until" in main_text(page))
        text = show(page, f"orders/{reference}/pay")
        check("reload: the open payment is found again", "Your payment is still open" in text and page.get_by_role("button", name="Continue the payment").count() == 1, text[:300])
        press(page, "Continue the payment")
        backend.answer = "CLOSED"
        press(page, "Pay with a test card", True)
        check("closed (409): the window closes, and the client can start again", dialog(page).count() == 0 and "This payment page is closed. Start the payment again." in main_text(page), main_text(page)[:300])
        press(page, "Start the payment again")
        backend.answer = "LOST"
        press(page, "Pay with a test card", True)
        page.wait_for_timeout(700)
        check("lost answer: the page reads the order again and finds it paid", f"Order {reference} is paid" in main_text(page), main_text(page)[:300])
        paid = [(path, body) for path, body in backend.sent if "test-payments" in path]
        check("requests: the exact checkout ID and the outcome", paid[0] == ("/api/client/test-payments/9007199254740993", {"outcome": "DECLINE"}) and paid[-1] == ("/api/client/test-payments/9007199254740995", {"outcome": "PAY"}), str(paid))

        # ----- refunded, because the order changed meanwhile
        order = backend.orders["AWAITING_PAYMENT"] = backend.order("AWAITING_PAYMENT")
        show(page, f"orders/{order['orderReference']}/pay")
        press(page, "Pay HKD")
        backend.answer = "CHANGED"
        press(page, "Pay with a test card", True)
        page.wait_for_timeout(500)
        text = main_text(page)
        check("refunded (accepted: false): the page says so and never says paid", "Your payment is refunded in full." in text and "is paid" not in text, text[:300])
        backend.answer = None

        # ----- an accepted payment, Stripe's own page, and no provider
        order = backend.orders["AWAITING_PAYMENT"] = backend.order("AWAITING_PAYMENT")
        show(page, f"orders/{order['orderReference']}/pay")
        press(page, "Pay HKD")
        press(page, "Pay with a test card", True)
        page.wait_for_timeout(500)
        check("paid (accepted: true): the order is paid", f"Order {order['orderReference']} is paid" in main_text(page))
        order = backend.orders["AWAITING_PAYMENT"] = backend.order("AWAITING_PAYMENT")
        backend.provider = "STRIPE"
        show(page, f"orders/{order['orderReference']}/pay")
        press(page, "Pay HKD")
        page.wait_for_url(STRIPE + "**")
        check("Stripe: its own page opens, without a test payment window", "Stripe" in page.content())
        page.goto(ORIGIN + "/client/redesign/payment-return.html")
        page.get_by_text("Checking your payment").wait_for()
        order["orderStatus"] = "READY_FOR_PICKING"
        order["payments"][-1].update(status="ACCEPTED", acceptedAt=at())
        page.get_by_text("is paid").first.wait_for(timeout=8000)
        check("Stripe: back from its page, the order is checked until it is paid", f"Order {order['orderReference']} is paid" in main_text(page))
        order = backend.orders["AWAITING_PAYMENT"] = backend.order("AWAITING_PAYMENT")
        backend.provider = None
        show(page, f"orders/{order['orderReference']}/pay")
        press(page, "Pay HKD")
        check("no provider: online payment is not switched on", "Online payment is not switched on yet" in main_text(page) and dialog(page).count() == 0)
        backend.provider = "TEST"

        # ----- every status, with the long references of the live system
        problems = []
        pages = [f"orders/{o['orderReference']}" for o in backend.orders.values()] + ["overview", "orders", "notifications", f"orders/{order['orderReference']}/pay"]
        for route in pages:
            text = show(page, route)
            sideways = page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
            found = {k: v for k, v in page.evaluate(LAYOUT_CHECK, width < 768).items() if v}
            if "could not be loaded" in text or "is unavailable" in text or "Could not read" in text or sideways or found:
                problems.append(f"{route}: {sideways} {found} {text[:80]}")
        check("all 13 statuses and the lists: every page loads and holds the long references", not problems, "; ".join(problems))
        text = show(page, "notifications")
        check("notices: the new types have their titles", all(t in text for t in ["Redelivery", "Order cancelled", "Refund requested"]) and "Notice" not in re.findall(r"^Notice$", text, re.M), text[:400])

        # ----- the delivery details
        order = backend.orders["AWAITING_WAREHOUSE"]
        text = show(page, f"orders/{order['orderReference']}")
        check("after a failed delivery: worked out from the tracking answer", "The delivery failed. The address could not be located. The next delivery uses these details." in text, text[:300])
        press(page, "Change delivery details")
        dialog(page).get_by_label("Full delivery address").fill("Flat 9A, Kestrel Tower\n41 Kiln Street")
        press(page, "Save delivery details", True)
        check("delivery details: saved", "Kestrel Tower" in main_text(page) and "are saved" in toast_text(page))
        check("requests: the three fields of the delivery details", backend.sent[-1] == (f"/api/client/orders/{order['orderReference']}/delivery-details", {"recipientName": "Mei Lam", "contactPhone": "5550 1234", "deliveryAddress": "Flat 9A, Kestrel Tower\n41 Kiln Street"}), str(backend.sent[-1]))
        press(page, "Change delivery details")
        order["orderStatus"] = "SHIPPED"
        press(page, "Save delivery details", True)
        check("locked (409): the package was picked up meanwhile, and the page says so", "can no longer be changed" in toast_text(page) and page.get_by_role("button", name="Change delivery details").count() == 0, toast_text(page))

        check("requests: every change carries the security token", not backend.missing_token, str(backend.missing_token))
        check("no page errors", not errors, "; ".join(errors[:3]))
        browser.close()

    failed = [r for r in results if not r[1]]
    print(f"\n{len(results) - len(failed)} of {len(results)} checks pass at {width} x {height}.")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
