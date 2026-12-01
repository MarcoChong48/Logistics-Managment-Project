// "Page not found" inside the Delivery frame (MASTER 11.8).

import { SearchX } from "lucide-react";
import { ButtonLink, EmptyState, PageHeader, Slip } from "../../shared/components/ui";

export function DeliveryNotFoundPage() {
  return (
    <>
      <PageHeader title="Page not found" />
      <Slip>
        <EmptyState
          icon={<SearchX aria-hidden="true" className="size-7" />}
          title="This address does not lead to a Delivery page."
          action={
            <ButtonLink level="main" to="/delivery/overview">
              Open the overview
            </ButtonLink>
          }
        >
          Check the address, or go back to your overview.
        </EmptyState>
      </Slip>
    </>
  );
}
