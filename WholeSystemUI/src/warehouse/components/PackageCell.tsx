// How a list names a package (MASTER 19.3): the package ID large, as on the box, then its package code and its order. A table column
// is titled "Package ID", so the word "Package" shows only on a card.

import type { ReactNode } from "react";
import { CellSub } from "../../shared/components/ui";

export function PackageCell({ packageID, packageCode, orderReference, children }: { packageID: ReactNode; packageCode: string; orderReference: string; children?: ReactNode }) {
  return (
    <>
      <span className="block text-section-title font-bold tabular">{packageID}</span>
      <CellSub className="font-normal">
        <span translate="no" className="whitespace-nowrap">
          {packageCode},
        </span>
        <span className="whitespace-nowrap">order {orderReference}</span>
      </CellSub>
      {children}
    </>
  );
}
