// The input rules of the Client endpoints, written once so the pages check what the backend checks.
// Sources: ClientDeliveryDefaults.java and ClientOrderService.java (limits 120, 40 and 1,000 characters,
// 7 to 15 digits in a phone number, a letter in a name, a letter or digit in an address), and the current
// pages create-order.js and account-settings.js (the same messages, in the words of MASTER 13.4).

export const LIMITS = { recipientName: 120, contactPhone: 40, deliveryAddress: 1000 } as const;
export type DeliveryField = keyof typeof LIMITS;

export const FIELD_LABEL: Record<DeliveryField, string> = {
  recipientName: "Recipient name",
  contactPhone: "Contact phone",
  deliveryAddress: "Full delivery address",
};

const phoneFormat = /^\+?[0-9]+(?:[ -][0-9]+)*$/;
// Java String.strip() for the white space the server allows (control characters are refused first).
const outerSpace = /^[\s\u1680\u2000-\u200A\u205F\u3000]+|[\s\u1680\u2000-\u200A\u205F\u3000]+$/gu;
const invalidText = /[\p{Cc}\p{Cs}\u2028\u2029]/u;

/** Trims a value the way the server does. */
export function cleanText(field: DeliveryField, raw: string): string {
  const normalized = field === "deliveryAddress" ? raw.replaceAll("\r\n", "\n") : raw;
  return normalized.replace(outerSpace, "");
}

/**
 * The problem of one delivery field, or null when it is fine. `required` is true on the order form
 * (Create Order needs all three) and false on the saved details (an empty value clears it).
 */
export function deliveryFieldProblem(field: DeliveryField, raw: string, required: boolean): string | null {
  const label = FIELD_LABEL[field];
  const multiline = field === "deliveryAddress";
  const normalized = multiline ? raw.replaceAll("\r\n", "\n") : raw;
  if (invalidText.test(multiline ? normalized.replaceAll("\n", "") : normalized)) return `${label} has characters that cannot be saved. Type it again without them.`;
  const value = cleanText(field, raw);
  if (!value) return required ? `Type the ${label.toLowerCase()}.` : null;
  if (Array.from(value).length > LIMITS[field]) return `Use at most ${LIMITS[field].toLocaleString("en")} characters.`;
  if (field === "recipientName" && !/\p{L}/u.test(value)) return "Type a name with at least one letter.";
  if (field === "recipientName" && value.includes("\n")) return "Type the name on one line.";
  if (field === "contactPhone") {
    const digits = value.replace(/[^0-9]/g, "").length;
    if (digits < 7 || digits > 15 || !phoneFormat.test(value)) return "Type 7 to 15 digits. A + at the start and spaces or hyphens between groups are fine.";
  }
  if (multiline && !/[\p{L}\p{Nd}]/u.test(value)) return "Type an address with at least one letter or digit.";
  return null;
}

/** A whole number from 1 to the limit, or null. */
export function quantityOf(text: string): number | null {
  if (!/^\d+$/.test(text.trim())) return null;
  const quantity = Number(text.trim());
  return Number.isSafeInteger(quantity) && quantity >= 1 && quantity <= 2147483647 ? quantity : null;
}

/** The server refuses an order total above this (CLIENT_ORDER_TOTAL_TOO_LARGE). */
export const MAX_ORDER_TOTAL = 9_999_999_999.99;

/** One key per intended order: the entire key must match [A-Za-z0-9._~-]{1,128} (CLIENT_README). */
export function newIdempotencyKey(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
