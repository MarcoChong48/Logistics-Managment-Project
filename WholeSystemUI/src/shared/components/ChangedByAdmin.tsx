// An Admin changed the order behind an open page, so the action was refused (MASTER 19.3, "Changed by an Admin"): the server's
// words and the way back to the list. On the list itself there is no link. The keyboard goes to the message.

import { useEffect, useRef } from "react";
import { ButtonLink, InlineMessage } from "./ui";

export function ChangedByAdmin({ message, to, label }: { message: string; to?: string; label?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => ref.current?.focus(), [message]);
  return (
    <div ref={ref} tabIndex={-1} className="mb-5 rounded-control lg:mb-6">
      <InlineMessage kind="information">
        <p>{message}</p>
        {to && (
          <ButtonLink level="main" to={to} className="mt-2.5">
            {label}
          </ButtonLink>
        )}
      </InlineMessage>
    </div>
  );
}

/** The refusals that mean "this is over": the page shows them at its top and loads its data again. */
export const isOver = (code: string | undefined) => code === "WAREHOUSE_ORDER_CHANGED" || code === "WAREHOUSE_RETURN_CHECKED" || code === "WAREHOUSE_CANCEL_NOT_ALLOWED" || code === "DELIVERY_ORDER_CHANGED";
