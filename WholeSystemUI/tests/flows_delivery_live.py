"""Exercise Delivery through Spring on the local Changes Preview.

Use disposable fixtures: at least two packages awaiting collection and two
startable packages for the first driver, and at least one awaiting collection for
the second driver. Supply preview credentials through LMS_DELIVERY_PREVIEW_*.
This test changes only preview fixture state and can capture both page sizes in the
same run. Use --visual-only to capture existing state without changing deliveries.
"""

import argparse
import json
import os
from pathlib import Path
import re
from tempfile import TemporaryDirectory
from urllib.parse import quote, urljoin, urlsplit

from playwright.sync_api import expect, sync_playwright

from delivery_live_visual import scan_pages
from flows_delivery import PNG, dialog, draw_signature
from roles import LIVE_LOGIN, ROLES


PREFIX = "LMS_DELIVERY_PREVIEW_"
DEFAULT_URL = os.environ.get("LMS_PREVIEW_URL", "http://127.0.0.1:18097").rstrip("/") + "/delivery/redesign/index.html"
WORKSPACE = "/api/delivery/workspace"
SESSION = "/api/shared/session"
OVERVIEW = ROLES["delivery-live"]["start"]
NOTE = "Preview gate closed, call 5550 0000 1234"
PACKAGE_SCAN = "Package ID or QR"
COLLECT = "/api/delivery/packages/collect"


def accept_json(page, base, path):
    response = page.request.get(urljoin(base, path))
    assert response.ok, f"GET {path} returned {response.status}"
    return response.json()


def credentials(role):
    defaults = {"DRIVER": "demo_driver", "OTHER_DRIVER": "demo_driver_2", "ADMIN": "admin_local",
                "WAREHOUSE": "demo_picker", "CLIENT": "demo_client"}
    username = os.environ.get(f"{PREFIX}{role}_USERNAME", defaults[role])
    password = os.environ.get(f"{PREFIX}{role}_PASSWORD")
    assert password, f"Set {PREFIX}{role}_PASSWORD for this disposable account"
    return username, password


def log_in(page, base, role, address=LIVE_LOGIN):
    username, password = credentials(role)
    page.goto(urljoin(base, address))
    expect(page.locator("#sharedLoginUserUsernameInput")).to_be_visible()
    page.locator("#sharedLoginUserUsernameInput").fill(username)
    page.locator("#sharedLoginUserPasswordInput").fill(password)
    page.locator("form button[type=submit]").click()
    page.wait_for_function("location.pathname !== '/shared/shared-login.html'")
    session = accept_json(page, base, SESSION)
    assert session["sharedViewSessionIsLoggedIn"] and session["username"] == username
    assert not session["mustChangePassword"], f"Complete first-login password change for {username}"
    assert session["sharedViewSessionTestModeIsEnabled"], "Only run this against the isolated test preview"
    assert any(cookie["name"] == "LMS_CHANGES_PREVIEW_SESSION" for cookie in page.context.cookies()), (
        "The session cookie does not identify the Changes Preview"
    )
    return session


def go(page, base, route, heading=None):
    page.goto(f"{base}#{route}")
    if heading:
        expect(page.get_by_role("heading", level=1, name=heading)).to_be_visible()
    else:
        expect(page.get_by_role("heading", level=1).first).to_be_visible()
    page.wait_for_load_state("networkidle")


def task(workspace, reference):
    return next((item for item in workspace["tasks"] if item["orderReference"] == reference), None)


def route_for(reference):
    return f"/delivery/deliveries/{quote(reference)}"


def scan_code(page, label, code, answer=None):
    field = page.get_by_label(label, exact=True)
    field.fill(code)
    field.press("Enter")
    if answer:
        expect(page.locator("main")).to_contain_text(answer)


def select_package(workspace, override=None):
    choices = [item for item in workspace["toCollect"] if override is None or item["id"] == override]
    assert choices, "Need an assigned package awaiting collection"
    return choices[0]


def verify_forwarding(page, base):
    for old, new in (("overview", "overview"), ("pickup", "collect"), ("deliveries", "deliveries"),
                     ("returns", "returns"), ("history", "history"), ("notifications", "notifications"),
                     ("integrations", "integrations")):
        page.goto(urljoin(base, f"/delivery/index.html#{old}"))
        page.wait_for_url(f"**/delivery/redesign/index.html#/delivery/{new}")


def verify_collection_refusals(page, base, foreign):
    go(page, base, "/delivery/collect", "Collect")
    scan_code(page, PACKAGE_SCAN, "not-a-code", "No package has this code.")
    scan_code(page, PACKAGE_SCAN, foreign["qrCode"], "This package is assigned to another Delivery Worker.")
    expect(page.locator("main")).not_to_contain_text(foreign["orderReference"])
    page.get_by_role("button", name="Scan with camera").first.click()
    expect(dialog(page)).to_contain_text("Scan the package labels")
    expect(dialog(page)).to_contain_text("cannot be used here")
    dialog(page).get_by_role("button", name="Type the code instead").click()
    expect(page.get_by_label(PACKAGE_SCAN, exact=True)).to_be_focused()


def collect_with_retry(page, base, parcel):
    endpoint = f"**{COLLECT}"
    saved = {}

    def discard_committed_answer(intercept):
        saved["request"] = intercept.request.post_data_json
        # Send the actual request to Spring, then drop the outgoing browser response.
        response = intercept.fetch(max_redirects=0)
        saved["status"] = response.status
        intercept.abort()

    page.route(endpoint, discard_committed_answer, times=1)
    scan_code(page, PACKAGE_SCAN, parcel["id"])
    expect(page.get_by_role("button", name="Retry the same scan")).to_be_visible()
    expect(page.get_by_label(PACKAGE_SCAN, exact=True)).to_be_disabled()
    assert saved["status"] == 200, f"Collection must commit before dropping the response: {saved['status']}"
    assert saved["request"]["code"] == parcel["id"]
    with page.expect_request(lambda request: request.method == "POST" and request.url.endswith(COLLECT)) as retry:
        page.get_by_role("button", name="Retry the same scan").click()
    assert retry.value.post_data_json == saved["request"], "Retry changed the command UUID or body"
    expect(page.locator("main")).to_contain_text(f"Package {parcel['id']} is collected.")
    ws = accept_json(page, base, WORKSPACE)
    selected = task(ws, parcel["orderReference"])
    assert selected and selected["status"] == "SHIPPED"
    assert all(item["id"] != parcel["id"] for item in ws["toCollect"])
    scan_code(page, PACKAGE_SCAN, parcel["qrCode"], "You already collected this package.")
    return selected


def start(page, base, item):
    reference = item["orderReference"]
    go(page, base, "/delivery/deliveries", "My deliveries")
    page.get_by_role("button", name=f"Start delivery of package {item['id']}", exact=True).click()
    dialog(page).get_by_role("button", name="Start delivery", exact=True).click()
    expect(dialog(page)).to_have_count(0)
    started = task(accept_json(page, base, WORKSPACE), reference)
    assert started and started["status"] == "OUT_FOR_DELIVERY"
    return started


def deliver(page, base, started):
    reference = started["orderReference"]
    go(page, base, route_for(reference) + "/outcome", "Record outcome")
    confirm = page.get_by_role("button", name="Confirm delivered", exact=True)
    expect(confirm).to_have_attribute("aria-disabled", "true")
    expect(page.get_by_text("Add a signature or a photo first.")).to_be_visible()
    page.get_by_role("button", name="Add signature").click()
    expect(dialog(page).get_by_role("button", name="Save signature")).to_be_disabled()
    draw_signature(page)
    dialog(page).get_by_role("button", name="Save signature").click()
    expect(page.get_by_role("img", name=re.compile("^Recipient signature saved at"))).to_be_visible()
    page.locator("input[data-capture=camera]").set_input_files(
        {"name": "preview-door.png", "mimeType": "image/png", "buffer": PNG}
    )
    expect(page.get_by_role("img", name=re.compile("^Delivery photo saved at"))).to_be_visible()
    ws = accept_json(page, base, WORKSPACE)
    attempt = next(item for item in ws["attempts"] if item["id"] == started["activeAttemptId"])
    signature = next(item for item in attempt["proofs"] if item["type"] == "SIGNATURE")
    active_url = signature["url"]
    proof_response = page.request.get(urljoin(base, active_url))
    assert proof_response.ok and "no-store" in proof_response.headers.get("cache-control", "")
    assert proof_response.headers.get("x-content-type-options") == "nosniff"

    page.get_by_role("button", name="Remove from this delivery: the photo").click()
    expect(page.get_by_text("Earlier captures (1)")).to_be_visible()
    confirm.click()
    expect(dialog(page)).to_contain_text("Proof: the signature.")
    with page.expect_request(lambda request: request.method == "POST" and request.url.endswith("/outcome")) as outcome:
        dialog(page).get_by_role("button", name="Confirm delivered").click()
    assert outcome.value.post_data_json["proofIds"] == [signature["id"]]
    page.wait_for_url(f"**#{OVERVIEW}?done={reference}")
    expect(page.get_by_text(f"Package {started['id']} is delivered.", exact=False)).to_be_visible()
    ws = accept_json(page, base, WORKSPACE)
    assert task(ws, reference) is None, "The delivered package is still in the active workspace"
    finished = next(item for item in ws["attempts"] if item["id"] == attempt["id"])
    assert finished["outcome"] == "DELIVERED" and all(not item["url"] for item in finished["proofs"])
    assert not page.request.get(urljoin(base, active_url)).ok, "The ended attempt still exposes its proof"
    go(page, base, route_for(reference))
    expect(page.get_by_text("Delivery details are shown only while a delivery is yours to handle.")).to_be_visible()
    expect(page.locator('main a[href^="tel:"]')).to_have_count(0)
    for field in ("recipientName", "address", "phone"):
        if started[field]:
            expect(page.locator("main")).not_to_contain_text(started[field])


def fail_and_return(page, base, item):
    started = start(page, base, item)
    reference = item["orderReference"]
    go(page, base, route_for(reference) + "/outcome?outcome=failed", "Record outcome")
    page.get_by_label("Reason").select_option(value="OTHER")
    button = page.get_by_role("button", name="Record failed attempt", exact=True)
    expect(button).to_have_attribute("aria-disabled", "true")
    page.get_by_label("Note (required for Other)").fill(NOTE)
    button.click()
    expect(dialog(page)).to_contain_text("The delivery could not be completed.")
    dialog(page).get_by_role("button", name="Record failed attempt").click()
    page.wait_for_url(f"**#{route_for(reference)}")
    expect(page.locator("main")).to_contain_text("[hidden number]")
    expect(page.locator("main")).not_to_contain_text("5550 0000 1234")
    ws = accept_json(page, base, WORKSPACE)
    failure = next(entry for entry in ws["attempts"] if entry["id"] == started["activeAttemptId"])
    assert failure["outcome"] == "FAILED" and failure["reason"] == "OTHER" and failure["note"] == NOTE

    page.get_by_role("button", name="Hand back to the warehouse", exact=True).first.click()
    expect(dialog(page).locator("textarea")).to_have_value(re.compile("after the failed delivery"))
    dialog(page).get_by_role("button", name="Hand back to the warehouse").click()
    expect(dialog(page)).to_have_count(0)
    go(page, base, "/delivery/returns", "Returns")
    returns = page.get_by_role("list", name="Packages that go back to the warehouse")
    row = returns.get_by_role("listitem").filter(has_text=reference)
    expect(row).to_contain_text("Awaiting Warehouse")
    ws = accept_json(page, base, WORKSPACE)
    assert any(entry["orderReference"] == reference and entry["status"] == "AWAITING_WAREHOUSE"
               for entry in ws["returns"])


def reassign(page, admin, base, item, replacement_worker):
    session = accept_json(admin, base, SESSION)
    header = session["sharedViewSessionSecurityTokenHeaderName"]
    token = session["sharedViewSessionSecurityToken"]
    path = f"/api/admin/held-packages/{item['id']}/reassign"
    response = admin.request.post(urljoin(base, path), headers={header: token}, data={
        "adminReassignDeliveryNewWorkerUserID": int(replacement_worker),
        "adminReassignDeliveryReason": "Delivery preview reassignment verification",
    })
    assert response.ok, f"Admin reassignment returned {response.status}"
    reloaded = task(accept_json(page, base, WORKSPACE), item["orderReference"])
    assert reloaded and all(reloaded[field] is None for field in ("recipientName", "phone", "address"))
    assert not any(reloaded[flag] for flag in ("canStart", "canDeliver", "canFail"))
    assert reloaded["canReturn"], "The worker who still holds the package must be able to hand it back"
    go(page, base, "/delivery/deliveries", "My deliveries")
    expect(page.get_by_text("An Admin moved this delivery to another worker.").first).to_be_visible()
    go(page, base, route_for(item["orderReference"]))
    expect(page.get_by_text("Reassigned", exact=True)).to_be_visible()
    expect(page.get_by_text("An Admin moved this delivery to another worker, who collects the package at the warehouse.")).to_be_visible()
    expect(page.get_by_role("button", name="Hand back to the warehouse", exact=True)).to_be_visible()
    expect(page.locator('main a[href^="tel:"]')).to_have_count(0)
    for name in ("Start delivery", "Record outcome"):
        expect(page.get_by_role("button", name=name, exact=True)).to_have_count(0)


def history_and_notices(page, base, delivered, failed):
    go(page, base, "/delivery/history", "Attempt history")
    expect(page.get_by_text("Saved, not shown").first).to_be_visible()
    page.get_by_label("Search attempt history").fill(failed)
    page.locator("#historyOutcome").select_option(value="FAILED")
    page.locator("#historyProof").select_option(label="No proof")
    assert "outcome=FAILED" in page.url and f"q={failed}" in page.url
    expect(page.get_by_text(failed, exact=True).first).to_be_visible()
    assert delivered not in page.locator("main").inner_text()
    go(page, base, "/delivery/notifications?show=unread#reviews", "Notifications")
    expect(page.get_by_label("Unread only")).to_be_checked()
    expect(page.locator("#reviews")).to_be_visible()
    expect(page.get_by_text(re.compile(r"Delivery failed:\s+Other", re.IGNORECASE)).first).to_be_visible()
    go(page, base, "/delivery/integrations")
    decisions = page.get_by_role("list", name="Plan B decisions")
    expect(decisions.get_by_role("listitem")).to_have_count(16)
    expect(decisions.get_by_text("U-16, plan B", exact=True)).to_be_visible()
    expect(page.locator("main")).to_contain_text("5 MB")


def verify_client(browser, base, delivered, failed):
    if not os.environ.get(f"{PREFIX}CLIENT_PASSWORD"):
        return "Client account credentials unavailable"
    context = browser.new_context()
    page = context.new_page()
    log_in(page, base, "CLIENT")
    for item, status in ((delivered, "DELIVERED"), (failed, "AWAITING_WAREHOUSE")):
        reference = item["orderReference"]
        saved = accept_json(page, base, f"/api/client/orders/{quote(reference)}")
        assert saved["orderStatus"] == status
        assert NOTE not in json.dumps(saved), "The Client order leaked an internal failure note"
    context.close()
    return "Client orders show delivered and failed without the internal note"


def qr_camera_file(path, codes):
    import qrcode

    width, height, fps = 640, 480, 6
    blank = bytes([235]) * (width * height)
    neutral = bytes([128]) * (width * height // 2)
    with path.open("wb") as video:
        video.write(f"YUV4MPEG2 W{width} H{height} F{fps}:1 Ip A1:1 C420jpeg\n".encode())
        for code in codes:
            matrix = qrcode.QRCode(border=4)
            matrix.add_data(code)
            cells = matrix.get_matrix()
            scale = 350 // len(cells)
            edge = len(cells) * scale
            start_x, start_y = (width - edge) // 2, (height - edge) // 2
            luma = bytearray(blank)
            for row, values in enumerate(cells):
                pixels = bytes(16 if dark else 235 for dark in values)
                line = bytes(value for value in pixels for _ in range(scale))
                for line_repeat in range(scale):
                    offset = (start_y + row * scale + line_repeat) * width + start_x
                    luma[offset:offset + edge] = line
            # Leave time for camera startup and several decoder passes on each label.
            for frame, repetitions in ((blank, 2 * fps), (luma, 4 * fps)):
                packet = b"FRAME\n" + bytes(frame) + neutral
                for _ in range(repetitions):
                    video.write(packet)


def camera_collect(playwright, base, state, parcels):
    with TemporaryDirectory(prefix="lms-delivery-fake-camera-") as directory:
        feed = Path(directory) / "collect.y4m"
        qr_camera_file(feed, [parcel["qrCode"] for parcel in parcels])
        browser = playwright.chromium.launch(args=["--use-fake-ui-for-media-stream",
            "--use-fake-device-for-media-stream", f"--use-file-for-fake-video-capture={feed}"])
        try:
            context = browser.new_context(storage_state=state, viewport={"width": 390, "height": 844},
                                          is_mobile=True, has_touch=True, permissions=["camera"])
            # Exercise the bundled decoder even when Chromium provides a native one.
            context.add_init_script("Object.defineProperty(window, 'BarcodeDetector', { value: undefined })")
            page = context.new_page()
            go(page, base, "/delivery/collect", "Collect")
            page.get_by_role("button", name="Scan with camera").click()
            scanner = dialog(page)
            expect(scanner.get_by_label("Camera picture")).to_be_visible()
            remaining = scanner.get_by_role("list", name="Package IDs")
            expect(remaining).to_be_visible()
            for parcel in parcels:
                expect(remaining.get_by_text(parcel["id"], exact=True)).to_have_count(0, timeout=30000)
            scanner.get_by_role("button", name="Done scanning").click()
            ws = accept_json(page, base, WORKSPACE)
            assert all(task(ws, parcel["orderReference"])["status"] == "SHIPPED" for parcel in parcels)
        finally:
            browser.close()


def browser_flow(playwright, browser, base, out, report, visual_only, visual_role, with_camera):
    phone = browser.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True,
                                reduced_motion="reduce")
    page = phone.new_page()
    log_in(page, base, visual_role if visual_only else "DRIVER",
           LIVE_LOGIN if visual_only else "/delivery/index.html#deliveries")
    page.wait_for_url(f"**/delivery/redesign/index.html#{OVERVIEW}")
    ws = accept_json(page, base, WORKSPACE)
    assert all(ws["capabilities"].values()), "The preview needs the delivery-full profile"
    if visual_only:
        report["TC-D08"] = scan_pages(browser, base, phone.storage_state(), ws, out)
        return

    other = browser.new_page()
    log_in(other, base, "OTHER_DRIVER")
    other_ws = accept_json(other, base, WORKSPACE)
    admin = browser.new_page()
    log_in(admin, base, "ADMIN")
    admin.goto(f"{base}#{OVERVIEW}")
    admin.wait_for_url(re.compile(r"/shared/shared-welcome\.html\?sharedShowWelcomeNotice=ACCESS_DENIED(?:#.*)?$"))
    expect(admin.get_by_text("You are not allowed to open that page.")).to_be_visible()
    verify_forwarding(page, base)
    assert len(ws["toCollect"]) >= 2, "Need two packages assigned to the first driver"
    own = select_package(ws, os.environ.get(f"{PREFIX}PACKAGE_ID"))
    foreign = select_package(other_ws, os.environ.get(f"{PREFIX}FOREIGN_PACKAGE_ID"))
    report["TC-D01"] = {"overviewAfterLogin": True, "signedInLegacyHashes": True, "foreignRoleDenied": True}
    verify_collection_refusals(page, base, foreign)
    report["TC-D02"] = {"package": own["id"], "foreignPackage": foreign["id"], "cameraFallback": True}
    collected = collect_with_retry(page, base, own)
    reference = collected["orderReference"]
    report["TC-D03"] = {"collected": reference, "committedResponseDropped": True, "duplicateQrRefused": True}

    started = start(page, base, collected)
    page.goto(urljoin(base, f"/delivery/index.html#delivery-detail/{started['id']}"))
    page.wait_for_url(f"**#{route_for(reference)}")
    page.goto(urljoin(base, f"/delivery/index.html#record-outcome/{started['id']}"))
    page.wait_for_url(f"**#{route_for(reference)}/outcome*")
    report["TC-D01"]["legacyItemHashes"] = True
    report["TC-D08"] = scan_pages(browser, base, phone.storage_state(), accept_json(page, base, WORKSPACE), out)
    deliver(page, base, started)
    report["TC-D04"] = {"order": reference, "photoAndSignature": True, "closedProofDenied": True}

    spare = [item for item in accept_json(page, base, WORKSPACE)["tasks"] if item["canStart"]]
    failed_ref = os.environ.get(f"{PREFIX}FAIL_ORDER")
    reassign_ref = os.environ.get(f"{PREFIX}REASSIGN_ORDER")
    failed = next((item for item in spare if not failed_ref or item["orderReference"] == failed_ref), None)
    assert failed, "Need a second collected package to record a failure and return"
    fail_and_return(page, base, failed)
    report["TC-D05"] = {"order": failed["orderReference"], "returnStatus": "AWAITING_WAREHOUSE",
                        "clientCheck": verify_client(browser, base, collected, failed)}
    moved = next((item for item in spare if item != failed and (not reassign_ref or item["orderReference"] == reassign_ref)), None)
    assert moved, "Need a spare collected package to exercise reassignment"
    reassign(page, admin, base, moved, other_ws["user"]["id"])
    report["TC-D06"] = {"order": moved["orderReference"], "privateDetailsRemoved": True, "actionsRemoved": True}
    history_and_notices(page, base, reference, failed["orderReference"])
    report["TC-D07"] = {"filters": True, "endedProofHidden": True, "reasonAndReviews": True, "decisions": True}
    if with_camera:
        parcels = other_ws["toCollect"][:2]
        assert len(parcels) == 2, "The continuous camera test needs two packages assigned to the second driver"
        camera_collect(playwright, base, other.context.storage_state(), parcels)
        report["TC-D02"]["fakeCameraPackages"] = [parcel["id"] for parcel in parcels]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, default=Path("test-output/delivery-live"))
    parser.add_argument("--visual-only", action="store_true")
    parser.add_argument("--visual-role", default="DRIVER", choices=("DRIVER", "OTHER_DRIVER"),
                        help="Preview worker whose assigned packages and active delivery will be captured in visual-only mode")
    parser.add_argument("--with-camera", action="store_true",
                        help="Decode preview QR labels from Chromium's fake media camera (requires Python qrcode)")
    args = parser.parse_args()
    base = os.environ.get("LMS_UI_BASE", DEFAULT_URL)
    address = urlsplit(base)
    assert address.hostname in ("localhost", "127.0.0.1", "::1") and address.path == "/delivery/redesign/index.html", (
        "Expected a loopback Delivery preview asset path"
    )
    args.out.mkdir(parents=True, exist_ok=True)
    report = {}
    try:
        with sync_playwright() as playwright:
            browser = playwright.chromium.launch()
            browser_flow(playwright, browser, base, args.out, report, args.visual_only, args.visual_role, args.with_camera)
            browser.close()
    except Exception as error:
        report["failure"] = str(error)
        raise
    finally:
        with (args.out / "acceptance-report.json").open("w", encoding="utf-8") as output:
            json.dump(report, output, indent=2, ensure_ascii=False)
    visual = report["TC-D08"]
    if visual["missingPages"] or any(result["problems"] or result["consoleErrors"] for result in visual["sizes"].values()):
        raise SystemExit(f"Layout or accessibility problems were recorded in {args.out / 'visual-report.json'}")
    print(f"Delivery preview checks passed. Results in {args.out}")


if __name__ == "__main__":
    main()
