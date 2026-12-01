// The loading, failed and refused states of a Delivery page (MASTER 11.8), as on the Warehouse pages.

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

/** Something that is not the worker's, or not there: one sentence and the way back to the work. */
export function Refused({ title, back, message, sentence, action }: { title: ReactNode; back: ReactNode; message: string; sentence: string; action: { to: string; label: string } }) {
  return (
    <>
      <PageHeader title={title} back={back} />
      <Slip>
        <EmptyState
          icon={<SearchX aria-hidden="true" className="size-7" />}
          title={message}
          action={
            <ButtonLink level="main" to={action.to}>
              {action.label}
            </ButtonLink>
          }
        >
          {sentence}
        </EmptyState>
      </Slip>
    </>
  );
}
