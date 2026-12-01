// The Next step card (MASTER 19.4): the first card of the Overview, with the worker's one next step in the order of
// the round and the page's one main button. For a delivery it shows where to go: the recipient and the address.

import { useState } from "react";
import { Slip, SlipHeader, SlipBody, StatusBadge, ButtonLink, Button, TextLink, AllClear } from "../../shared/components/ui";
import { ProgressCount } from "../../shared/components/ProgressCount";
import { formatAge, formatClock, formatTime } from "../../shared/lib/format";
import { now } from "../../shared/lib/clock";
import type { Workspace } from "../api/types";
import { collectedOn, listLook, listName, nextStepOf, taskWord } from "../lib/words";
import { DeliveringTo } from "./DeliveringTo";
import { ReportReturnDialog, StartDeliveryDialog } from "./Dialogs";

export function NextStepCard({ workspace }: { workspace: Workspace }) {
  const step = nextStepOf(workspace);
  const [open, setOpen] = useState<"start" | "return" | null>(null);

  let body;
  switch (step.kind) {
    case "record":
    case "start":
    case "return": {
      const task = step.task;
      const line =
        step.kind === "record"
          ? step.since
            ? `On the way since ${formatClock(step.since)}, ${formatAge(step.since, now())}.`
            : "On the way."
          : step.kind === "start"
            ? "Collected and with you. Start the delivery when you set off for this address."
            : "The delivery failed. Report the return and bring the package to the warehouse.";
      body = (
        <>
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
            <p className="text-body font-semibold">
              Order <span className="whitespace-nowrap">{task.orderReference}</span>
            </p>
            <StatusBadge word={taskWord(task)} />
          </div>
          <p className="mt-1 text-body tabular text-ink-muted">{line}</p>
          <DeliveringTo task={task} items={false} className="mt-4" />
          <div className="mt-5 flex flex-col gap-3">
            {step.kind === "record" && (
              <ButtonLink level="main" to={`/delivery/deliveries/${task.orderReference}/outcome`} className="w-full">
                Record outcome
              </ButtonLink>
            )}
            {step.kind === "start" && (
              <Button level="main" className="w-full" onClick={() => setOpen("start")}>
                Start delivery
              </Button>
            )}
            {step.kind === "return" && (
              <Button level="main" className="w-full" onClick={() => setOpen("return")}>
                Report return
              </Button>
            )}
            <TextLink to={`/delivery/deliveries/${task.orderReference}`} className="self-start">
              Open order {task.orderReference}
            </TextLink>
          </div>
          {open === "start" && <StartDeliveryDialog task={task} onClose={() => setOpen(null)} />}
          {open === "return" && <ReportReturnDialog task={task} onClose={() => setOpen(null)} />}
        </>
      );
      break;
    }
    case "collect": {
      const list = step.list;
      body = (
        <>
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
            <p className="text-body font-semibold">{listName(list.id)}</p>
            <StatusBadge look={listLook(list.status)} />
          </div>
          <ProgressCount id="nextStepProgress" className="mt-3" compact done={collectedOn(list)} total={list.packages.length} words="packages collected" left="Scan the next package as it goes into your vehicle." complete="Every package is collected" />
          <ButtonLink level="main" to={`/delivery/pickup/${list.id}`} className="mt-5 w-full">
            Collect packages
          </ButtonLink>
        </>
      );
      break;
    }
    case "close": {
      const list = step.list;
      body = (
        <>
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
            <p className="text-body font-semibold">{listName(list.id)}</p>
            <StatusBadge look={listLook(list.status)} />
          </div>
          <p className="mt-1 text-body tabular text-ink-muted">
            {collectedOn(list)} of {list.packages.length} collected. Nothing is left to scan on this list.
          </p>
          <ButtonLink level="main" to={`/delivery/pickup/${list.id}`} className="mt-5 w-full">
            Close {listName(list.id).toLowerCase()}
          </ButtonLink>
        </>
      );
      break;
    }
    case "claim": {
      const list = step.list;
      const count = list.packages.length;
      body = (
        <>
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
            <p className="text-body font-semibold">{listName(list.id)}</p>
            <StatusBadge look={listLook(list.status)} />
          </div>
          <p className="mt-1 text-body tabular text-ink-muted">
            Assigned to you, made {formatTime(list.createdAt)}. {count === 1 ? "1 package" : `${count} packages`} to collect.
          </p>
          <p className="mt-3">Scan the QR on this list at the warehouse to claim it.</p>
          <ButtonLink level="main" to="/delivery/pickup?claim=1" className="mt-5 w-full">
            Claim {listName(list.id).toLowerCase()}
          </ButtonLink>
        </>
      );
      break;
    }
    default:
      body = <AllClear title="All clear">Nothing waits for you: no list to claim and no package to deliver. New lists appear on Pickup.</AllClear>;
  }

  return (
    <Slip labelledBy="nextStepTitle">
      <SlipHeader title="Next step" titleID="nextStepTitle" />
      <SlipBody>{body}</SlipBody>
    </Slip>
  );
}
