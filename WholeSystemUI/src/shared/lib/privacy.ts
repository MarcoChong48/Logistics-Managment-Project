// Copied from AdminWebApp/src/api/privacy.ts (MASTER 14) for the Warehouse and Delivery pages of this app: notes,
// scan reasons and log values pass through hidePrivateValue before a page shows them.

// Privacy by omission (Admin plan, adminHidePrivateValue). An Admin never sees a client's address,
// phone number or recipient name. Log values and free notes pass through hidePrivateValue first.

const PRIVATE_KEY = /phone|address|recipient|email|proof/i;

function maskKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(maskKeys);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, inner] of Object.entries(value as Record<string, unknown>)) {
      out[key] = PRIVATE_KEY.test(key) ? "[hidden]" : maskKeys(inner);
    }
    return out;
  }
  return value;
}

/**
 * Rule 1: in JSON text, the value of every private key becomes "[hidden]".
 * Rule 2: in any text, a run of 8 or more digits (one space or hyphen may stand between two digits,
 * a "+" may stand in front) becomes "[hidden number]". Dates such as 2026-11-10 stay as they are.
 */
export function hidePrivateValue(text: string | null): string | null {
  if (text === null) return null;
  let out = text;
  const trimmed = out.trim();
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      out = JSON.stringify(maskKeys(JSON.parse(trimmed)));
    } catch {
      // Not JSON: rule 2 still applies.
    }
  }
  const dates: string[] = [];
  out = out.replace(/\d{4}-\d{2}-\d{2}/g, (match) => {
    dates.push(match);
    return `\u0000${dates.length - 1}\u0000`;
  });
  out = out.replace(/\+?\d(?:[ -]?\d){7,}/g, "[hidden number]");
  out = out.replace(/\u0000(\d+)\u0000/g, (_, index: string) => dates[Number(index)]);
  return out;
}

/**
 * How a scanned text is shown (MASTER 12.14): a product, package, order or list code as it is, anything else as
 * "[unknown code]", so a phone number or a tracking number a scanner picked up never appears on a page.
 */
export function displayCode(text: string): string {
  const code = text.trim();
  if (/^(SKU|TEST|PKG|ORD)-[A-Z0-9][A-Z0-9-]{0,60}$/.test(code)) return code;
  if (/^PL-[0-9a-f-]{8,40}$/i.test(code)) return code;
  return "[unknown code]";
}

/** True when a scanned text has the form of a product code (SKU-1001, TEST-SKU-0001). */
export function looksLikeProductCode(text: string): boolean {
  return /^(SKU|TEST)-[A-Z0-9][A-Z0-9-]{0,40}$/.test(text.trim());
}
