"""Helpers of the Admin checks against the live preview (port 18097): the sign-in from the ignored .env file,
an API client with the session cookie and the security token, and the browser's log in.

The checks make their data with the Admin test tools only. No password is printed or written anywhere.
"""

import http.cookiejar
import json
import os
import pathlib
import re
import secrets
import urllib.error
import urllib.parse
import urllib.request
import uuid

BASE = os.environ.get("LMS_PREVIEW_URL", "http://127.0.0.1:18097")
ROOT = pathlib.Path(__file__).resolve().parents[2]


def settings():
    """The values of the preview's .env file (ignored by Git)."""
    lines = (ROOT / ".env").read_text(encoding="utf-8").splitlines()
    return dict(line.split("=", 1) for line in lines if "=" in line and not line.startswith("#"))


def admin_name():
    return settings()["LMS_BOOTSTRAP_ADMIN_USERNAME"]


def admin_password():
    return settings()["LMS_CHANGES_PREVIEW_ADMIN_PASSWORD"]


class Refused(Exception):
    def __init__(self, status, code, message):
        super().__init__(f"{status} {code}: {message}")
        self.status, self.code, self.message = status, code, message


class Api:
    """One signed-in person. `get` and `post` answer the parsed JSON, or raise Refused."""

    def __init__(self):
        self.jar = http.cookiejar.CookieJar()
        self.opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(self.jar))
        self.header = None
        self.header_extra = {}

    def _send(self, method, path, body=None):
        headers = {"Accept": "application/json", **self.header_extra}
        data = None
        if body is not None:
            data = json.dumps(body).encode()
            headers["Content-Type"] = "application/json"
        if method != "GET" and self.header:
            headers[self.header[0]] = self.header[1]
        try:
            with self.opener.open(urllib.request.Request(BASE + path, data=data, headers=headers, method=method)) as answer:
                text = answer.read().decode()
                return json.loads(text) if text else None
        except urllib.error.HTTPError as error:
            text = error.read().decode()
            try:
                detail = json.loads(text)
            except ValueError:
                detail = {}
            raise Refused(error.code, detail.get("code"), detail.get("message", text[:200])) from None

    def token(self):
        session = self._send("GET", "/api/shared/session")
        self.header = (session["sharedViewSessionSecurityTokenHeaderName"], session["sharedViewSessionSecurityToken"])
        return session

    def get(self, path, **params):
        return self._send("GET", path + ("?" + urllib.parse.urlencode(params) if params else ""))

    def post(self, path, body=None):
        return self._send("POST", path, body)

    def log_in(self, username, password):
        self.token()
        self.post("/api/shared/login", {"sharedLoginUserUsername": username, "sharedLoginUserPassword": password})
        self.token()
        return self

    def change_password(self, old, new):
        self.post("/api/shared/change-password", {"sharedChangePasswordCurrentPassword": old, "sharedChangePasswordNewPassword": new, "sharedChangePasswordConfirmPassword": new})

    def tool(self, name, body=None):
        """Run one of the Admin test tools and answer its message."""
        return self.post(f"/api/admin/temporary-test/{name}", body)["message"]


def admin():
    """The Admin, signed in. On a fresh preview this also makes the first password change."""
    api = Api()
    try:
        return api.log_in(admin_name(), admin_password())
    except Refused as refused:
        if refused.status not in (401, 403):
            raise
    api = Api().log_in(admin_name(), settings()["LMS_BOOTSTRAP_ADMIN_TEMPORARY_PASSWORD"])
    api.change_password(settings()["LMS_BOOTSTRAP_ADMIN_TEMPORARY_PASSWORD"], admin_password())
    return Api().log_in(admin_name(), admin_password())


def log_in(page, username=None, password=None):
    """Log in through the page. Ends on the Dashboard."""
    page.goto(BASE + "/shared/shared-login.html")
    page.get_by_label("Username").fill(username or admin_name())
    page.locator("input[type=password]").first.fill(password or admin_password())
    page.get_by_role("button", name=re.compile("^Log in$")).click()
    page.get_by_role("heading", name="Dashboard", level=1).wait_for()


def sample_orders(api):
    """One new sample order per status: {"Picking failed": "TEST-0004", ...}."""
    return {status: reference for reference, status in re.findall(r"(TEST-\d+) \(([^)]+)\)", api.tool("sample-order-set"))}


def order_id(api, reference):
    rows = api.get("/api/admin/orders", adminSearchOrderKeyword=reference)["adminSearchOrderRowList"]
    return next(row["orderID"] for row in rows if row["orderReference"] == reference)


def person(api, role):
    """A new test account of a role, signed in with a password of its own: (username, Api)."""
    message = api.tool("test-user", {"adminTemporaryCreateTestUserRole": role})
    username, temporary = re.search(r"Created (\S+?)\. Temporary password: (\S+?)\.?(?:\s|$)", message).groups()
    password = "Lm7-" + secrets.token_urlsafe(12)
    Api().log_in(username, temporary).change_password(temporary, password)
    return username, Api().log_in(username, password)


def picked_order(api, worker):
    """An order that this Warehouse Worker is picking."""
    return re.search(r"TEST-\d+", api.tool("picking-order", {"adminTemporaryCreatePickingOrderWorkerUsername": worker})).group()


def cancel_picking(worker_api, reference):
    """The worker's own step: one unit is missing, so the Admins are told."""
    task = worker_api.get(f"/api/warehouse/orders/{reference}/picking-task")
    worker_api.post(f"/api/warehouse/orders/{reference}/picking-task/cancel", {
        "reason": "ITEMS_MISSING", "note": "", "requestId": str(uuid.uuid4()),
        "lines": [{"orderItemID": task["lineList"][0]["orderItemID"], "units": 1}],
    })


def client_order(client_api):
    """An order that a client placed and paid with the test card. Its reference has 40 characters, as on the live system."""
    product = client_api.get("/api/client/products")[0]
    client_api.header_extra = {"Idempotency-Key": str(uuid.uuid4())}
    order = client_api.post("/api/client/orders", {
        "items": [{"productId": product["productId"], "quantity": 1}],
        "recipientName": "Test Recipient", "contactPhone": "55501234", "deliveryAddress": "Flat 1, Test House, 1 Test Street",
    })
    checkout = client_api.post(f"/api/client/orders/{order['orderReference']}/checkout")
    client_api.post(f"/api/client/test-payments/{checkout['checkoutId']}", {"outcome": "PAY"})
    return order["orderReference"]
