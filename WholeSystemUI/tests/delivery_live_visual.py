"""Capture and check the live Delivery pages using a real preview session."""

import json
from pathlib import Path
from urllib.parse import quote, urljoin

from a11y_scan import SCAN
from roles import ROLES
from screenshots import LAYOUT_CHECK


# TC-D08 uses 44 CSS pixels for buttons and stand-alone links. A link inside a
# sentence is an inline target, which the existing screenshot check also excludes.
TOUCH_TARGETS = """() => [...document.querySelectorAll('main button, main a[href], header button, header a[href]')]
  .filter((el) => !el.closest('.sr-only, [aria-hidden=true], dialog:not([open])'))
  .filter((el) => el.checkVisibility({ visibilityProperty: true }) &&
    !(el.matches('a') && getComputedStyle(el).display === 'inline'))
  .filter((el) => { const { width, height } = el.getBoundingClientRect(); return width > 0 && height > 0 && height < 43.5; })
  .map((el) => ({ control: (el.getAttribute('aria-label') || el.innerText || el.tagName).trim(),
    height: Math.round(el.getBoundingClientRect().height) }))"""


def pages_for_workspace(workspace):
    pages = list(ROLES["delivery-live"]["pages"])
    task = next((item for item in workspace["tasks"] if item["canDeliver"]), None)
    if task:
        detail = f"#/delivery/deliveries/{quote(task['orderReference'])}"
        pages.extend([
            ("06-delivery-detail", detail, "driver"),
            ("07-record-outcome", f"{detail}/outcome", "driver"),
            ("07b-failed-outcome", f"{detail}/outcome?outcome=failed", "driver"),
        ])
    return sorted(pages)


def scan_pages(browser, base, state, workspace, out):
    missing = []
    pages = pages_for_workspace(workspace)
    if not workspace["toCollect"]:
        missing.append("03-collect-with-assigned-package")
    for required in ("06-delivery-detail", "07-record-outcome"):
        if not any(name == required for name, _, _ in pages):
            missing.append(required)
    report = {"missingPages": missing, "sizes": {}}
    for width, height in ((390, 844), (1440, 900)):
        phone = width == 390
        destination = Path(out) / str(width)
        destination.mkdir(parents=True, exist_ok=True)
        live = browser.new_context(viewport={"width": width, "height": height}, storage_state=state,
                                   reduced_motion="reduce", is_mobile=phone, has_touch=phone)
        guest = browser.new_context(viewport={"width": width, "height": height},
                                    reduced_motion="reduce", is_mobile=phone, has_touch=phone)
        errors = []
        size = report["sizes"][str(width)] = {"pages": [], "problems": {}, "consoleErrors": errors}
        for name, route, account in pages:
            page = (guest if account is None else live).new_page()
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.on("console", lambda msg: errors.append(msg.text) if msg.type == "error" else None)
            page.goto(urljoin(base, route))
            page.wait_for_load_state("networkidle")
            page.locator("h1").first.wait_for()
            page.evaluate("document.fonts.ready")
            a11y = page.evaluate(SCAN)
            issues = {key: value for key, value in a11y.items() if (value != 1 if key == "h1" else value)}
            layout = page.evaluate(LAYOUT_CHECK, phone)
            sideways = page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
            touch = page.evaluate(TOUCH_TARGETS) if phone and account else []
            if not page.url.endswith(route):
                issues["unexpectedAddress"] = page.url
            if sideways > 0:
                issues["sidewaysScroll"] = sideways
            if name == "03-collect" and workspace["toCollect"]:
                field = page.get_by_label("Package ID or QR", exact=True)
                if not field.is_visible():
                    issues["missingCollectionField"] = True
            if width == 1440 and name == "05-my-deliveries":
                table = page.get_by_role("region", name="My deliveries", exact=True)
                if table.count():
                    table_overflow = table.evaluate("element => element.scrollWidth - element.clientWidth")
                    if table_overflow > 1:
                        issues["desktopTableScroll"] = table_overflow
            issues.update({key: value for key, value in layout.items() if value})
            if touch:
                issues["44pxTargets"] = touch
            if issues:
                size["problems"][name] = issues
            page.screenshot(path=str(destination / f"{name}.png"), full_page=True)
            size["pages"].append(name)
            page.close()
        guest.close()
        live.close()
    with (Path(out) / "visual-report.json").open("w", encoding="utf-8") as output:
        json.dump(report, output, indent=2, ensure_ascii=False)
    return report
