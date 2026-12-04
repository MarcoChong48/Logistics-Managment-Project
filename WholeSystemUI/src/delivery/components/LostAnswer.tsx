// The message of a change whose answer did not arrive, with its retry (MASTER 19.3 "Answer not known", 19.4). It shows on every page of the
// worker, because every other change is blocked until then.

import { useEffect, useRef, useState } from "react";
import { RotateCw } from "lucide-react";
import { Button, InlineMessage } from "../../shared/components/ui";
import { cn } from "../../shared/lib/cn";
import { keepCodes } from "../../shared/lib/keepCodes";
import { lostWords, useWaitingChange } from "../lib/usePendingChange";

/** `inBar`: in the bar at the thumb, where the retry is the one thing left to do. */
export function LostAnswer({ className, inBar = false }: { className?: string; inBar?: boolean }) {
  const { pending, retry } = useWaitingChange();
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  // It appears behind a window or above the part of the page in use.
  useEffect(() => {
    if (pending) ref.current?.scrollIntoView({ block: "nearest" });
  }, [pending]);
  if (!pending) return null;
  return (
    <div ref={ref} className={className}>
      <InlineMessage kind="error">{keepCodes(lostWords(pending.what))}</InlineMessage>
      <Button
        level={inBar ? "main" : "secondary"}
        className={cn("mt-3", inBar && "w-full")}
        icon={<RotateCw aria-hidden="true" className="size-4" />}
        busy={busy}
        busyText="Retrying…"
        onClick={async () => {
          setBusy(true);
          await retry();
          setBusy(false);
        }}
      >
        {pending.retryLabel}
      </Button>
    </div>
  );
}
