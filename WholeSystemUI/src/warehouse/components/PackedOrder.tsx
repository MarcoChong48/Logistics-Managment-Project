// An order after packing, or after its picking was cancelled (MASTER 19.3, design plan 4.1 and 4.2): the package label as it stands
// on the box, beside it who takes the package and what happened to it, then the items. Only Cancel picking changes something, and only while the server
// allows it. The picking task, Ready for pickup and All orders history show this same view.

import { useMemo, type ReactNode } from "react";
import { Printer } from "lucide-react";
import { DataTable, type Column } from "../../shared/components/DataTable";
import { PackageLabel } from "../../shared/components/PackageLabel";
import { printLabel } from "../../shared/components/QRLabel";
import { Timeline, groupByDay } from "../../shared/components/Timeline";
import { Button, CellSub, FactList, Flag, InlineMessage, Slip, SlipBody, SlipHeader, TimeText } from "../../shared/components/ui";
import { now } from "../../shared/lib/clock";
import { formatAge } from "../../shared/lib/format";
import { useWideTables, useWideWorkTables } from "../../shared/lib/useMediaQuery";
import type { PackingView, PickingFailure, PickingTask, TaskLine } from "../api/types";
import { FAILURE_WORDS, RETURN_RESULT_TEXT, unitsWord } from "../lib/words";
import { CancelPicking } from "./CancelPicking";

function FailureCard({ failure }: { failure: PickingFailure }) {
  return (
    <Slip labelledBy="failureTitle">
      <SlipHeader title="Why picking was cancelled" titleID="failureTitle" />
      <SlipBody className="flex flex-col gap-4">
        <FactList
          columns={3}
          facts={[
            ["Reason", FAILURE_WORDS[failure.reason]],
            ["Cancelled by", failure.failedBy],
            ["Cancelled", <TimeText key="t" time={failure.failedTime} />],
          ]}
        />
        {failure.note && <p>“{failure.note}”</p>}
        {failure.lineList.length > 0 && (
          <ul className="space-y-1.5">
            {failure.lineList.map((l) => (
              <li key={l.orderItemID}>
                <span className="font-semibold tabular">{unitsWord(l.units)}</span> of <span className="whitespace-nowrap">{l.sku}</span> {l.productName}
              </li>
            ))}
          </ul>
        )}
        <InlineMessage kind="information">An Admin refunds and cancels this order next. The good items stay held until then.</InlineMessage>
      </SlipBody>
    </Slip>
  );
}

/** Who has the package or takes it next: the first thing a packer wants to know. */
function Where({ p, task }: { p: PackingView; task: PickingTask }) {
  const decides = task.orderStatus === "PICKING_FAILED" || task.orderStatus === "RETURN_DAMAGED";
  const lead = p.heldBy ? `${p.heldBy} has the package.` : !p.waitsForCollection ? "The package is at the warehouse." : p.assignedDeliveryWorker ? `${p.assignedDeliveryWorker} collects the package.` : null;
  return (
    <div className="flex flex-col items-start gap-1">
      {lead ? <p className="text-section-title font-[650]">{lead}</p> : <Flag family="waiting">Waiting for a Delivery Worker</Flag>}
      {p.waitsForCollection && (
        <p className="text-ink-muted">
          {!lead && "Nobody who delivers is active. "}Waiting since <TimeText time={p.readyTime} />
          {p.readyTime && `, ${formatAge(p.readyTime, now())}`}.
        </p>
      )}
      {task.orderStatus === "AWAITING_WAREHOUSE" && <p className="text-ink-muted">It comes back to the warehouse for a check.</p>}
      {decides && <p className="text-ink-muted">An Admin decides next.</p>}
    </div>
  );
}

function history(p: PackingView, failure: PickingFailure | null) {
  const rows = [{ time: p.packedTime, text: `Packed by ${p.packedBy ?? "an Admin"}` }];
  if (p.assignedDeliveryWorker && p.assignedTime) rows.push({ time: p.assignedTime, text: `Assigned to ${p.assignedDeliveryWorker}` });
  for (const e of p.eventList) {
    const who = e.username ? ` by ${e.username}` : "";
    if (e.kind === "COLLECTED") rows.push({ time: e.time, text: `Collected${who}` });
    else if (e.kind === "HANDED_BACK") rows.push({ time: e.time, text: `Handed back${who}${e.reason ? `: “${e.reason}”` : ""}` });
    else rows.push({ time: e.time, text: `Return checked${who}${p.returnCheck?.checkedTime === e.time ? `: ${RETURN_RESULT_TEXT[p.returnCheck.result]}` : ""}` });
  }
  if (failure) rows.push({ time: failure.failedTime, text: `Picking cancelled by ${failure.failedBy}` });
  // Newest first. Two rows of the same minute keep their order of events.
  return groupByDay(rows.sort((a, b) => a.time - b.time).reverse());
}

export function PackedOrder({ task, aside, onOver }: { task: PickingTask; aside?: ReactNode; onOver: (message: string) => void }) {
  const { packing, pickingFailure } = task;
  const wide = useWideWorkTables();
  const isTable = useWideTables();
  const checked = useMemo(() => new Map(packing?.returnCheck?.lineList.map((l) => [String(l.orderItemID), l])), [packing]);
  const word = packing ? "packed" : "ordered";
  const columns: Column<TaskLine>[] = [
    {
      key: "product",
      title: "Product",
      mobile: "title",
      cell: (l) => (
        <>
          {l.sku}
          <CellSub className="font-normal">
            <span className="text-ink">{l.productName}</span>
          </CellSub>
        </>
      ),
    },
    { key: "units", title: packing ? "Packed" : "Ordered", numeric: true, mobile: "aside", cell: (l) => (isTable ? l.orderedQuantity : <span className="whitespace-nowrap font-semibold tabular">{`${l.orderedQuantity} ${word}`}</span>) },
    ...(checked.size === 0
      ? []
      : ([
          ["good", "Came back good", "goodUnits"],
          ["broken", "Broken", "brokenUnits"],
          ["missing", "Missing", "missingUnits"],
        ] as const).map(([key, title, field]): Column<TaskLine> => ({ key, title, numeric: true, cell: (l) => checked.get(String(l.orderItemID))?.[field] ?? 0 }))),
  ];
  const cancel = task.canCancelPicking && <CancelPicking task={task} onOver={onOver} />;
  const side = Boolean(aside || cancel);

  return (
    <div className={wide && side ? "grid grid-cols-[minmax(0,1fr)_340px] items-start gap-6" : undefined}>
      <div className="grid min-w-0 gap-5 lg:gap-6">
        {pickingFailure && <FailureCard failure={pickingFailure} />}
        {packing && (
          <Slip labelledBy="packageTitle">
            <SlipHeader title="Package" titleID="packageTitle" />
            <SlipBody className="grid items-start gap-6 md:grid-cols-[272px_minmax(0,1fr)] md:gap-8">
              <div className="flex flex-col gap-3">
                <PackageLabel packageID={packing.packageID} packageCode={packing.packageCode} orderReference={task.orderReference} />
                {packing.waitsForCollection && (
                  <Button level="main" icon={<Printer aria-hidden="true" className="size-4" />} onClick={printLabel} className="w-full">
                    Print label
                  </Button>
                )}
              </div>
              <div className="flex min-w-0 flex-col gap-6">
                <Where p={packing} task={task} />
                <Timeline days={history(packing, pickingFailure)} />
                {packing.returnCheck?.note && <p>Note of the return check: “{packing.returnCheck.note}”</p>}
              </div>
            </SlipBody>
          </Slip>
        )}
        {!wide && aside}
        <Slip labelledBy="packedItemsTitle">
          <SlipHeader title="Items" titleID="packedItemsTitle" count={task.lineList.length} />
          <DataTable columns={columns} rows={task.lineList} rowKey={(l) => l.orderItemID} label="Items of this order" />
        </Slip>
        {!wide && cancel}
      </div>
      {wide && side && (
        <div className="grid min-w-0 gap-6">
          {aside}
          {cancel}
        </div>
      )}
    </div>
  );
}
