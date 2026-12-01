// Codes never break inside (MASTER 11.8 and 12.4): in a running sentence, an order reference, SKU, package or
// list code is wrapped so the line breaks before or after it, never at its hyphen.

import type { ReactNode } from "react";

const CODE = /((?:SKU|ORD|PKG|TEST)-[A-Za-z0-9-]*[A-Za-z0-9])/g;

export function keepCodes(text: string): ReactNode {
  const parts = text.split(CODE);
  if (parts.length === 1) return text;
  return parts.map((part, index) =>
    index % 2 === 1 ? (
      <span key={index} className="whitespace-nowrap">
        {part}
      </span>
    ) : (
      part
    ),
  );
}
