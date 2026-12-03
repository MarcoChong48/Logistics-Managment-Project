"""A quick check of every page of one role against the accessibility rules of the Web Interface Guidelines
(from AdminWebApp/tests/a11y_scan.py).

Usage (the dev server must run on http://127.0.0.1:5174):

    python tests/a11y_scan.py client 1440 900
    python tests/a11y_scan.py client 390 844

For each page it reports: buttons and links without a name, form fields without a label, headings that skip a
level, pages without exactly one h1, images without alt, SVG icons that a screen reader would meet without a
name, and inputs without a name attribute. The script exits with 1 when a page has a problem.
"""

import json
import sys

from playwright.sync_api import sync_playwright

from roles import BASE, LIVE_LOGIN, ROLES, go, log_in

SCAN = """() => {
  const name = (el) => {
    const aria = el.getAttribute('aria-label');
    if (aria && aria.trim()) return aria.trim();
    const by = el.getAttribute('aria-labelledby');
    if (by) return by.split(' ').map((id) => document.getElementById(id)?.textContent || '').join(' ').trim();
    if (el.labels && el.labels.length) return [...el.labels].map((l) => l.textContent).join(' ').trim();
    return (el.textContent || '').trim() || el.getAttribute('title') || el.getAttribute('placeholder') || '';
  };
  const visible = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'; };
  const out = { unnamed: [], unlabelled: [], headingSkips: [], h1: 0, imgNoAlt: [], svgExposed: [], noName: [] };
  for (const el of document.querySelectorAll('button, a[href], [role=button], [role=tab], [role=menuitem]')) {
    if (!visible(el)) continue;
    if (!name(el)) out.unnamed.push(el.outerHTML.slice(0, 120));
  }
  for (const el of document.querySelectorAll('input, select, textarea')) {
    if (el.type === 'hidden' || !visible(el)) continue;
    const hasLabel = (el.labels && el.labels.length) || el.getAttribute('aria-label') || el.getAttribute('aria-labelledby');
    if (!hasLabel) out.unlabelled.push(el.outerHTML.slice(0, 120));
    if (!el.getAttribute('name') && el.type !== 'checkbox' && el.type !== 'file') out.noName.push((el.labels?.[0]?.textContent || el.getAttribute('aria-label') || el.outerHTML.slice(0, 60)).trim());
  }
  let last = 0;
  for (const h of document.querySelectorAll('main h1, main h2, main h3, main h4, main h5, main h6, h1')) {
    if (!visible(h)) continue;
    const level = Number(h.tagName[1]);
    if (level === 1) out.h1 += 1;
    if (last && level > last + 1) out.headingSkips.push(`h${last} -> h${level}: ${h.textContent.trim().slice(0, 50)}`);
    last = level;
  }
  for (const img of document.querySelectorAll('img')) if (!img.hasAttribute('alt')) out.imgNoAlt.push(img.outerHTML.slice(0, 100));
  for (const svg of document.querySelectorAll('svg')) {
    if (!visible(svg)) continue;
    let hidden = false, p = svg;
    while (p && p !== document.body) { if (p.getAttribute && (p.getAttribute('aria-hidden') === 'true' || p.getAttribute('role') === 'img' && p.getAttribute('aria-label'))) { hidden = true; break; } p = p.parentElement; }
    if (!hidden && !svg.getAttribute('aria-label') && !svg.querySelector('title')) out.svgExposed.push(svg.outerHTML.slice(0, 90));
  }
  return out;
}"""


def main():
    role, width, height = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
    live = role if role in ("client-live", "warehouse-live") else False
    report = {}
    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page(viewport={"width": width, "height": height})
        if not live:
            page.goto(BASE + "#/login")
            page.wait_for_selector("#sharedLoginUserUsernameInput")
        current = None
        for name, route, account in ROLES[role]["pages"]:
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
            report[f"{name} {route}"] = page.evaluate(SCAN)
        browser.close()
    problems = {}
    for route, r in report.items():
        found = {k: v for k, v in r.items() if (k != "h1" and v) or (k == "h1" and v != 1)}
        if found:
            problems[route] = found
    print(json.dumps({"role": role, "width": width, "pagesChecked": len(report), "problems": problems}, indent=1))
    sys.exit(1 if problems else 0)


if __name__ == "__main__":
    main()
