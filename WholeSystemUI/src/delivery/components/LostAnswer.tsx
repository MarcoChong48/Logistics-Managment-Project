// The message of a change whose answer did not arrive, with its retry (MASTER 19.3 "Answer not known", 19.4).

import { useState } from "react";
import { RotateCw } from "lucide-react";
import { Button, InlineMessage } from "../../shared/components/ui";
import { keepCodes } from "../../shared/lib/keepCodes";
import { lostWords, type PendingChange } from "../lib/usePendingChange";

export function LostAnswer({ pending, onRetry, className }: { pending: PendingChange; onRetry: () => Promise<unknown>; className?: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <div className={className}>
      <InlineMessage kind="error">{keepCodes(lostWords(pending.what))}</InlineMessage>
      <Button
        className="mt-3"
        icon={<RotateCw aria-hidden="true" className="size-4" />}
        busy={busy}
        busyText="Retrying…"
        onClick={async () => {
          setBusy(true);
          await onRetry();
          setBusy(false);
        }}
      >
        {pending.retryLabel}
      </Button>
    </div>
  );
}
