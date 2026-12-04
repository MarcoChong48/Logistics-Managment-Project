// One change of a window or a form (MASTER 19.3, "Answer not known"). It keeps its request ID until the answer is known, so a
// retry never records the change twice.

import { useState } from "react";
import type { ActionResult } from "../../shared/lib/result";
import { awaitsRetry } from "./usePendingChange";
import { newRequestId } from "./words";

export function useOneRequest() {
  const [requestId] = useState(newRequestId);
  const [busy, setBusy] = useState(false);
  const [lost, setLost] = useState(false);

  /** Answers null while it is not known whether the change was recorded. */
  const send = async <T>(work: (requestId: string) => Promise<ActionResult<T>>): Promise<ActionResult<T> | null> => {
    setBusy(true);
    const result = await work(requestId);
    setBusy(false);
    setLost(awaitsRetry(result));
    return awaitsRetry(result) ? null : result;
  };

  return { busy, lost, send };
}
