// A saved proof shown large in a window (the current pages' "Proof preview"). Only a proof of an attempt that is
// still on the way has a picture (MASTER 19.4, Section 14 entry).

import { Dialog } from "../../shared/components/Dialog";
import { Button } from "../../shared/components/ui";
import { formatClock } from "../../shared/lib/format";
import type { Proof } from "../api/types";
import { proofWords } from "../lib/words";

export function ProofWindow({ proof, onClose }: { proof: Proof; onClose: () => void }) {
  const name = `${proofWords(proof.type)} saved at ${formatClock(proof.createdAt)}`;
  return (
    <Dialog
      title={name}
      onClose={onClose}
      footer={
        <Button level="main" onClick={onClose}>
          Close
        </Button>
      }
    >
      {proof.url ? <img src={proof.url} alt={name} width={640} height={480} className="h-auto max-h-[60dvh] w-full rounded-control border border-line object-contain" /> : <p className="text-ink-muted">This proof is saved, but it is not shown any more.</p>}
    </Dialog>
  );
}
