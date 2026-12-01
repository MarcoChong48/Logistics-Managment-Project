// "Page not found" inside the Warehouse frame (MASTER 11.8).

import { SearchX } from "lucide-react";
import { ButtonLink, EmptyState, PageHeader, Slip } from "../../shared/components/ui";

export function WarehouseNotFoundPage() {
  return (
    <>
      <PageHeader title="Page not found" />
      <Slip>
        <EmptyState
          icon={<SearchX aria-hidden="true" className="size-7" />}
          title="This address does not lead to a Warehouse page."
          action={
            <ButtonLink level="main" to="/warehouse/overview">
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
