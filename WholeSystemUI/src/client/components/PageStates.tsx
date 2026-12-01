// The loading, failed and not-found states of a Client page (MASTER 11.8).

import type { ReactNode } from "react";
import { CloudOff, SearchX } from "lucide-react";
import { Button, ButtonLink, EmptyState, PageHeader, Slip } from "../../shared/components/ui";

export function PageLoading({ title, back }: { title: ReactNode; back?: ReactNode }) {
  return (
    <>
      <PageHeader title={title} back={back} />
      <p className="text-ink-muted" role="status">
        Loading the page…
      </p>
    </>
  );
}

export function LoadFailed({ title, message, onRetry, back }: { title: ReactNode; message: string; onRetry: () => void; back?: ReactNode }) {
  return (
    <>
      <PageHeader title={title} back={back} />
      <Slip>
        <EmptyState icon={<CloudOff aria-hidden="true" className="size-7" />} title={message || "This page could not be loaded."} action={<Button onClick={onRetry}>Load again</Button>}>
          Check your connection, then load the page again.
        </EmptyState>
      </Slip>
    </>
  );
}

export function OrderNotFound({ back }: { back: ReactNode }) {
  return (
    <>
      <PageHeader title="Order not found" back={back} />
      <Slip>
        <EmptyState
          icon={<SearchX aria-hidden="true" className="size-7" />}
          title="This order is unavailable."
          action={
            <ButtonLink level="main" to="/client/orders">
              Open my orders
            </ButtonLink>
          }
        >
          It does not exist, or it belongs to another account.
        </EmptyState>
      </Slip>
    </>
  );
}
