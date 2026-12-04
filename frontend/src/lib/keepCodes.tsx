// Codes never break inside (MASTER 11.8 and 12.4): in a running sentence an order reference or a SKU is wrapped, so the line breaks before or
// after it, never at its hyphen. Only the long order references of the live system may break. The same rule as in the pages of the other roles.

import type { ReactNode } from "react";

const CODE = /((?:SKU|ORD|PKG|TEST)-[A-Za-z0-9-]*[A-Za-z0-9])/g;

export function keepCodes(text: string): ReactNode {
  const parts = text.split(CODE);
  if (parts.length === 1) return text;
  return parts.map((part, index) =>
    index % 2 === 1 ? (
      <span key={index} translate="no" className={part.length > 20 ? "whitespace-normal [overflow-wrap:anywhere]" : "whitespace-nowrap"}>
        {part}
      </span>
    ) : (
      part
    ),
  );
}
