"""Screenshots of every page of one role, made with Playwright, plus a layout check (from AdminWebApp).

Usage (the dev server must run on http://127.0.0.1:5174, start it with `npm run dev`):

    python tests/screenshots.py client 1440 900 test-output/client/screenshots/1440
    python tests/screenshots.py client 390 844 test-output/client/screenshots/390
    python tests/screenshots.py client 390 844 test-output/client/screenshots/390 "02-overview,09-place-an-order"

Below 768 px the browser behaves like a phone (touch, coarse pointer). The page list of each role is in
tests/roles.py. For every page it reports layout problems:
  sidewaysScroll  pixels the page scrolls sideways (must be 0)
  spill           elements that stick out of their card or out of the window (outside scroll boxes)
  clipped         text cut off by its own box (overflow hidden, content wider than the box)
  smallTargets    on phones: buttons, fields and stand-alone links lower or narrower than 40 px
  wrappedButtons  buttons and button links whose words wrap (taller than 56 px)
and the console errors of the whole run. The script exits with 1 when a problem or an error is found.
"""

import json
import pathlib
import sys
from urllib.parse import unquote, urlsplit

from playwright.sync_api import sync_playwright

from roles import BASE, LIVE_LOGIN, ROLES, go, log_in

LAYOUT_CHECK = """(phone) => {
  const vw = document.documentElement.clientWidth;
  const inScrollBox = (el) => { for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) { const o = getComputedStyle(p).overflowX; if (o === 'auto' || o === 'scroll') return true; } return false; };
  const shown = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
  const label = (el) => (el.getAttribute('aria-label') || el.textContent || el.tagName).trim().replace(/\\s+/g, ' ').slice(0, 50);
  const out = { spill: [], clipped: [], smallTargets: [], wrappedButtons: [] };
  for (const el of document.querySelectorAll('main *, header *, body > div *')) {
    if (!shown(el) || el.closest('.sr-only, [aria-hidden=true], dialog:not([open])')) continue;
    if (inScrollBox(el)) continue;
    const r = el.getBoundingClientRect();
    const card = el.parentElement?.closest('section, article, [data-slip], .rounded-card');
    if (r.right > vw + 1 || r.left < -1) out.spill.push(`${label(el)} (window ${Math.round(r.left)}..${Math.round(r.right)})`);
    else if (card && card !== el) { const c = card.getBoundingClientRect(); if (r.right > c.right + 1 || r.left < c.left - 1) out.spill.push(`${label(el)} (card ${Math.round(r.left - c.left)}..${Math.round(r.right - c.right)})`); }
    const cs = getComputedStyle(el);
    if ((cs.overflowX === 'hidden' || cs.overflowX === 'clip' || cs.textOverflow === 'ellipsis') && el.scrollWidth > el.clientWidth + 1
        && !['INPUT', 'SELECT', 'TEXTAREA', 'svg'].includes(el.tagName) && el.getAttribute('role') !== 'progressbar' && el.children.length < 6)
      out.clipped.push(`${label(el)} (${el.scrollWidth} in ${el.clientWidth})`);
    if (el.matches('button, a.rounded-control') && r.height > 56) out.wrappedButtons.push(`${label(el)} (${Math.round(r.width)}x${Math.round(r.height)})`);
    if (phone && el.matches('button, select, input:not([type=checkbox]):not([type=radio]), textarea, a[href]')) {
      const display = cs.display;
      const inlineText = el.tagName === 'A' && display === 'inline';
      if (!inlineText && (r.height < 39.5 || r.width < 39.5)) out.smallTargets.push(`${label(el)} (${Math.round(r.width)}x${Math.round(r.height)})`);
    }
  }
  for (const k of Object.keys(out)) out[k] = [...new Set(out[k])].slice(0, 15);
  return out;
}"""


def main():
    role, width, height, out = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), pathlib.Path(sys.argv[4])
    only = set(sys.argv[5].split(",")) if len(sys.argv) > 5 else None
    phone = width < 768
    out.mkdir(parents=True, exist_ok=True)
    live = role if role in ("client-live", "warehouse-live") else False
    report = []
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        context = browser.new_context(viewport={"width": width, "height": height}, device_scale_factor=1, reduced_motion="reduce", is_mobile=phone, has_touch=phone)
        page = context.new_page()
        errors = []
        current_route = ""

        def record_console(message):
            if message.type != "error":
                return
            path = unquote(urlsplit(message.location["url"]).path)
            if (role == "warehouse-live" and current_route.startswith("#/warehouse/tasks/")
                    and path == "/api/warehouse/orders/" + unquote(current_route.rsplit("/", 1)[1]) + "/picking-task"
                    and "403" in message.text and name == "09-picking-task-refused"):
                return
            errors.append(message.text)

        page.on("console", record_console)
        page.on("pageerror", lambda e: errors.append(str(e)))
        if not live:
            page.goto(BASE + "#/login")
            page.wait_for_load_state("networkidle")
            page.wait_for_selector("#sharedLoginUserUsernameInput")
        current = None
        for name, route, account in ROLES[role]["pages"]:
            if only and name not in only:
                continue
            current_route = route
            if account is None:
                if current is not None:
                    if live and route == LIVE_LOGIN:
                        page.context.clear_cookies()
                        current = None
                    else:
                        go(page, "#/")
            elif account != current:
                log_in(page, account, live=live)
                current = account
            go(page, route, 900, live=live)
            page.wait_for_selector("h1", state="visible")
            page.evaluate("document.fonts.ready")
            page.mouse.move(width // 2, 8)
            # Rows that the browser draws only when they scroll into view (content-visibility) would stay empty in a full-page picture.
            page.add_style_tag(content="* { content-visibility: visible !important; }")
            page.wait_for_timeout(200)
            overflow = page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
            page.screenshot(path=str(out / f"{name}.png"), full_page=True)
            report.append({"page": name, "sidewaysScroll": overflow, **page.evaluate(LAYOUT_CHECK, phone)})
        browser.close()
    problems = [r for r in report if r["sidewaysScroll"] or r["spill"] or r["clipped"] or r["smallTargets"] or r["wrappedButtons"]]
    print(json.dumps({"role": role, "width": width, "phone": phone, "pages": [r["page"] for r in report], "problems": problems, "consoleErrors": errors}, indent=1))
    sys.exit(1 if problems or errors else 0)


if __name__ == "__main__":
    main()
