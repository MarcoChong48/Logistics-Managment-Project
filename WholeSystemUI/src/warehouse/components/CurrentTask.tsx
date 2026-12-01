// The card "Current picking task" (My orders, Scan log, Overview): the worker's next task with its progress
// count, the next item and "Continue picking" as the page's one main link. With no task in progress it points
// to the available orders.

import { ArrowRight } from "lucide-react";
import { ButtonLink, Flag, Slip, SlipBody, SlipHeader, TextLink } from "../../shared/components/ui";
import { ProgressCount } from "../../shared/components/ProgressCount";
import { AllClear } from "../../shared/components/ui";
import { unitsWord } from "../lib/words";
import { keepCodes } from "../lib/keepCodes";
import type { OrderRow } from "../api/types";

/** The task to continue: the first one whose packing is not blocked by a shortage case, else the first. */
export function currentTaskOf(rows: OrderRow[]): OrderRow | null {
  return rows.find((r) => !r.hasOpenShortage) ?? rows[0] ?? null;
}

export function CurrentTaskCard({ task, availableCount, main = true }: { task: OrderRow | null; availableCount: number; main?: boolean }) {
  return (
    <Slip labelledBy="currentTaskTitle">
      <SlipHeader title="Current picking task" titleID="currentTaskTitle" />
      {task ? (
        <SlipBody className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <TextLink to={`/warehouse/tasks/${encodeURIComponent(task.orderReference)}`} className="text-card-title">
              {task.orderReference}
            </TextLink>
            {task.hasOpenShortage && <Flag family="waiting">Open shortage case</Flag>}
          </div>
          <ProgressCount
            id={`currentTaskProgress-${task.orderReference}`}
            done={task.unitsPicked}
            total={task.unitsOrdered}
            words="units picked"
            left={`${unitsWord(task.unitsOrdered - task.unitsPicked)} still to pick`}
            complete="All units picked: confirm packing next"
            compact
          />
          {task.remainingItemText && (
            <p className="text-body">
              <span className="text-ink-muted">Next item: </span>
              <span className="font-semibold">{keepCodes(task.remainingItemText)}</span>
            </p>
          )}
          <div>
            <ButtonLink level={main ? "main" : "secondary"} to={`/warehouse/tasks/${encodeURIComponent(task.orderReference)}`} icon={<ArrowRight aria-hidden="true" className="size-4" />} className="max-sm:w-full">
              Continue picking {task.orderReference}
            </ButtonLink>
          </div>
        </SlipBody>
      ) : (
        <AllClear
          title="No picking task in progress"
          action={
            availableCount > 0 ? (
              <ButtonLink level={main ? "main" : "secondary"} to="/warehouse/available">
                Open available orders
              </ButtonLink>
            ) : undefined
          }
        >
          {availableCount > 0 ? `${availableCount === 1 ? "1 order waits" : `${availableCount} orders wait`} for picking. The first accepted scan makes an order yours.` : "No order waits for picking either."}
        </AllClear>
      )}
    </Slip>
  );
}
