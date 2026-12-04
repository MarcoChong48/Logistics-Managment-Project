// A package in a list (MASTER 19.4): the number on its box, which leads to its page, with its order in small text under it.

import type { ReactNode } from "react";
import { CellMain, CellSub, TextLink } from "../../shared/components/ui";
import { OrderCode } from "./OrderCode";

/** `note` follows the order ("4 items"); `flag` stands beside the number. */
export function PackageLink({ id, orderReference, isTable, note, flag }: { id: string; orderReference: string; isTable: boolean; note?: string | false; flag?: ReactNode }) {
  return (
    <>
      <CellMain>
        <TextLink to={`/delivery/deliveries/${orderReference}`} aria-label={`Package ${id}`} className="text-section-title font-bold tabular">
          {isTable ? id : `Package ${id}`}
        </TextLink>
        {flag}
      </CellMain>
      <CellSub className="font-normal">
        <span>
          Order <OrderCode reference={note ? `${orderReference},` : orderReference} /> {note && <span className="whitespace-nowrap">{note}</span>}
        </span>
      </CellSub>
    </>
  );
}
