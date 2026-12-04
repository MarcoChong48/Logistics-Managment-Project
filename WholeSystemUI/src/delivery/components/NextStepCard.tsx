// The Next step card (MASTER 19.4): the first card of the Overview, with the worker's one next step in the order of the round and the page's
// one main button. The number on the box leads, because the next step starts with finding it: on the shelf or in the van.

import { useState, type ReactNode } from "react";
import { AllClear, Button, ButtonLink, Slip, SlipBody, SlipHeader, StatusBadge, TextLink } from "../../shared/components/ui";
import { formatAge, formatClock, plural } from "../../shared/lib/format";
import { now } from "../../shared/lib/clock";
import type { Workspace } from "../api/types";
import { useWaitingChange } from "../lib/usePendingChange";
import { isMoved, nextStepOf, onTheWayBack, packageNames, type NextStep } from "../lib/words";
import { DeliveringTo } from "./DeliveringTo";
import { HandBackDialog, StartDeliveryDialog } from "./Dialogs";
import type { Over } from "./OrderChanged";
import { PackageNumbers } from "./PackageNumbers";

function stepWords(step: Extract<NextStep, { task: unknown }>): string {
  if (step.kind === "record") return step.since ? `On the way since ${formatClock(step.since)}, ${formatAge(step.since, now())}.` : "On the way.";
  if (step.kind === "start") return "Collected. Start the delivery when you set off for this address.";
  return isMoved(step.task) ? "An Admin moved this delivery to another worker, so the package goes back." : "The delivery failed, so the package goes back.";
}

export function NextStepCard({ workspace, onOver }: { workspace: Workspace; onOver: (over: Over) => void }) {
  const step = nextStepOf(workspace);
  const [open, setOpen] = useState(false);
  const { pending } = useWaitingChange();
  const back = onTheWayBack(workspace).map((r) => r.packageId);
  const toCollect = workspace.toCollect.map((p) => p.id);

  let body: ReactNode;
  switch (step.kind) {
    case "record":
    case "start":
    case "handBack": {
      const { task } = step;
      const dialog = { task, onClose: () => setOpen(false), onOver: (message: string) => onOver({ reference: task.orderReference, message }) };
      body = (
        <>
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
            <p className="text-[28px] font-bold leading-8 tabular">Package {task.id}</p>
            <StatusBadge word={task.status} />
          </div>
          <p className="mt-1 tabular text-ink-muted">{stepWords(step)}</p>
          {!isMoved(task) && <DeliveringTo task={task} items={false} className="mt-4" />}
          <div className="mt-5 flex flex-col gap-3">
            {step.kind === "record" ? (
              <ButtonLink level="main" to={`/delivery/deliveries/${task.orderReference}/outcome`} className="w-full">
                Record outcome
              </ButtonLink>
            ) : (
              <Button level="main" className="w-full" onClick={() => setOpen(true)} blocked={Boolean(pending)}>
                {step.kind === "start" ? "Start delivery" : "Hand back to the warehouse"}
              </Button>
            )}
            <TextLink to={`/delivery/deliveries/${task.orderReference}`} className="self-start">
              Open package {task.id}
            </TextLink>
          </div>
          {open && (step.kind === "start" ? <StartDeliveryDialog {...dialog} /> : <HandBackDialog {...dialog} />)}
        </>
      );
      break;
    }
    case "collect":
      body = (
        <>
          <p className="text-card-title font-[650]">Collect {plural(toCollect.length, "package")} at the warehouse</p>
          <PackageNumbers ids={toCollect} className="mt-2" />
          {back.length > 0 && (
            <p className="mt-3">
              Take {packageNames(back)} with you. The Warehouse checks {back.length === 1 ? "it" : "them"} there.
            </p>
          )}
          <ButtonLink level="main" to="/delivery/collect" className="mt-5 w-full">
            Collect packages
          </ButtonLink>
        </>
      );
      break;
    case "bring":
      body = (
        <>
          <p className="text-card-title font-[650]">Bring {plural(back.length, "package")} to the warehouse</p>
          <PackageNumbers ids={back} className="mt-2" />
          <p className="mt-3">You stay responsible until the Warehouse has checked {back.length === 1 ? "it" : "them"}.</p>
          <ButtonLink level="main" to="/delivery/returns" className="mt-5 w-full">
            Open returns
          </ButtonLink>
        </>
      );
      break;
    default:
      body = <AllClear title="All clear">Nothing waits for you. A new package appears here as soon as it is packed.</AllClear>;
  }

  return (
    <Slip labelledBy="nextStepTitle">
      <SlipHeader title="Next step" titleID="nextStepTitle" />
      <SlipBody>{body}</SlipBody>
    </Slip>
  );
}
