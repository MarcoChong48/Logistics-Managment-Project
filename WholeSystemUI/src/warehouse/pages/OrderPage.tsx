// Order (detail page, MASTER 11.3): the warehouse view of one order at status level, without client or delivery
// details: the journey with a "Now:" line, the items with picked and ordered units, the order's milestones, the
// order QR, and the step the order needs (start or continue picking, packing and pickup).

import { useState } from "react";
import { useParams } from "react-router";
import { QrCode } from "lucide-react";
import { DataTable, type Column } from "../../shared/components/DataTable";
import { Journey, type JourneyStop } from "../../shared/components/Journey";
import { QRWindow } from "../../shared/components/QRLabel";
import { Timeline, groupByDay } from "../../shared/components/Timeline";
import { BackLink, Button, ButtonLink, CellSub, PageHeader, Slip, SlipBody, SlipHeader, StatusBadge } from "../../shared/components/ui";
import { useLoad } from "../../shared/lib/useLoad";
import { statusLook } from "../../shared/lib/status";
import { readOrder } from "../api/warehouse";
import type { OrderView, TaskLine } from "../api/types";
import { itemsWord, totals, unitsWord } from "../lib/words";
import { LoadFailed, PageLoading, Refused } from "../components/PageStates";

/** The step of the journey each status is at (placed 0 … delivered 6). An Admin can set an order back, so the status decides, not the times. */
const RANK: Record<string, number> = { READY_FOR_PICKING: 1, PICKING: 2, PICKING_FAILED: 2, READY_FOR_PICKUP: 3, READY_FOR_REDELIVERY: 3, SHIPPED: 4, OUT_FOR_DELIVERY: 5, DELIVERY_FAILED: 5, AWAITING_WAREHOUSE: 5, RETURN_DAMAGED: 5, DELIVERED: 6 };
const PROBLEMS = ["PICKING_FAILED", "DELIVERY_FAILED", "AWAITING_WAREHOUSE", "RETURN_DAMAGED"];

const NOW: Record<string, string> = {
  READY_FOR_PICKING: "Ready for picking. Nobody started it yet.",
  PICKING: "Picking is going on.",
  PICKING_FAILED: "Picking was cancelled. An Admin refunds and cancels the order.",
  READY_FOR_PICKUP: "Packed. The package waits for its Delivery Worker.",
  READY_FOR_REDELIVERY: "Back in the warehouse. The package waits for its Delivery Worker.",
  SHIPPED: "Collected by a Delivery Worker.",
  OUT_FOR_DELIVERY: "Out for delivery.",
  DELIVERY_FAILED: "The delivery failed. The package comes back to the warehouse.",
  AWAITING_WAREHOUSE: "A Delivery Worker brings the package back. The warehouse checks it next.",
  RETURN_DAMAGED: "The returned package counts as damaged. An Admin refunds and cancels the order.",
  DELIVERED: "Delivered.",
  CANCELLED: "Cancelled.",
};

function stopsOf(o: OrderView): { stops: JourneyStop[]; now: string } {
  const time = (kind: string) => o.timelineRowList.filter((r) => r.kind === kind).at(-1)?.time ?? null;
  const rank = RANK[o.orderStatus] ?? 0;
  const cancelled = o.orderStatus === "CANCELLED";
  const problem = PROBLEMS.includes(o.orderStatus);
  const labels: Array<[string, string, number | null]> = [
    ["placed", "Placed", o.createdTime],
    ["paid", "Ready for picking", time("READY_FOR_PICKING")],
    ["picking", "Picking", time("PICKING_STARTED")],
    ["packed", "Packed", time("PACKED")],
    ["shipped", "Picked up", time("COLLECTED")],
    ["out", "Out for delivery", null],
    ["delivered", "Delivered", time("DELIVERED")],
  ];
  // The step the order is at: 0 placed … 6 delivered.
  const at = cancelled ? labels.filter(([, , t]) => t !== null).length - 1 : rank;
  const stops: JourneyStop[] = labels.map(([key, label, t], index) => {
    let state: JourneyStop["state"] = index < at ? "done" : index === at ? "current" : "upcoming";
    if (o.orderStatus === "DELIVERED" && index === 6) state = "done";
    if (problem && index === at) state = "problem";
    if (cancelled && index === at) state = "ended";
    return { key, label, state, time: state === "upcoming" ? null : t, note: index === at && (cancelled || problem) ? statusLook(o.orderStatus).label : null };
  });
  return { stops, now: NOW[o.orderStatus] ?? "" };
}

export function OrderPage() {
  const { reference: raw = "" } = useParams();
  const reference = decodeURIComponent(raw);
  const loaded = useLoad(() => readOrder(reference), [reference]);
  const [qr, setQr] = useState(false);
  const back = <BackLink to="/warehouse/history">Back to all orders history</BackLink>;

  if (loaded.status === "loading") return <PageLoading title={`Order ${reference}`} back={back} />;
  if (loaded.code === 404) return <Refused title={`Order ${reference}`} back={back} message={loaded.message} sentence="Only orders from the warehouse stage onward are listed. Check the reference." action={{ to: "/warehouse/history", label: "Open all orders history" }} />;
  if (loaded.status === "error" || !loaded.data) return <LoadFailed title={`Order ${reference}`} back={back} message={loaded.message} onRetry={loaded.reload} />;

  const o = loaded.data;
  const { ordered, picked } = totals(o.lineList);
  const { stops, now } = stopsOf(o);
  const ref = encodeURIComponent(o.orderReference);
  const step =
    o.orderStatus === "READY_FOR_PICKING"
      ? { to: `/warehouse/tasks/${ref}`, label: "Start picking" }
      : o.orderStatus === "PICKING"
        ? { to: `/warehouse/tasks/${ref}`, label: "Continue picking" }
        : o.canViewPacking
          ? { to: `/warehouse/history/${ref}/packing`, label: "View packing and pickup" }
          : null;

  const columns: Column<TaskLine>[] = [
    {
      key: "product",
      title: "Product",
      mobile: "title",
      cell: (l) => (
        <>
          <span className="font-semibold">{l.sku}</span>
          <CellSub className="font-normal">
            <span className="text-ink">{l.productName}</span>
          </CellSub>
        </>
      ),
    },
    { key: "ordered", title: "Ordered", numeric: true, cell: (l) => l.orderedQuantity },
    { key: "picked", title: "Picked", numeric: true, cell: (l) => `${l.pickedQuantity} of ${l.orderedQuantity}` },
  ];

  return (
    <>
      <PageHeader
        back={back}
        title={
          <>
            <span className="[overflow-wrap:anywhere]">Order {o.orderReference}</span>
            <StatusBadge word={o.orderStatus} />
          </>
        }
        count={`${unitsWord(ordered)} in ${itemsWord(o.lineList.length)}, ${picked} picked.`}
        actions={
          <>
            <Button icon={<QrCode aria-hidden="true" className="size-4" />} onClick={() => setQr(true)}>
              Show order QR
            </Button>
            {step && (
              <ButtonLink level="main" to={step.to}>
                {step.label}
              </ButtonLink>
            )}
          </>
        }
      />
      <div className="grid gap-5 lg:gap-6">
        <Slip labelledBy="orderJourneyTitle">
          <SlipHeader title="Where the order is" titleID="orderJourneyTitle" />
          <SlipBody className="flex flex-col gap-4">
            <Journey stops={stops} now={now} />
          </SlipBody>
        </Slip>
        <div className="grid items-start gap-5 lg:grid-cols-2 lg:gap-6">
          <Slip labelledBy="orderItemsTitle">
            <SlipHeader title="Items" titleID="orderItemsTitle" count={o.lineList.length} />
            <DataTable columns={columns} rows={o.lineList} rowKey={(l) => l.orderItemID} label="Items of this order" />
          </Slip>
          <Slip labelledBy="orderActivityTitle">
            <SlipHeader title="Order activity" titleID="orderActivityTitle" />
            <SlipBody>
              <Timeline days={groupByDay(o.timelineRowList)} />
            </SlipBody>
          </Slip>
        </div>
      </div>
      {qr && <QRWindow heading={`Order QR of ${o.orderReference}`} payload={o.orderReference} title={`Order ${o.orderReference}`} caption={unitsWord(ordered)} note="The QR code holds exactly the order reference." onClose={() => setQr(false)} />}
    </>
  );
}
