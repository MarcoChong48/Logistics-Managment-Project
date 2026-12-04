// Packing and pickup of one order (detail page, MASTER 19.3), opened from Ready for pickup or from All orders history, where it is read
// only. Any Warehouse Worker may open it until the order is delivered or cancelled. An order that is not packed yet opens its picking task.

import { useState } from "react";
import { Navigate, useParams } from "react-router";
import { ChangedByAdmin } from "../../shared/components/ChangedByAdmin";
import { BackLink, PageHeader, StatusBadge } from "../../shared/components/ui";
import { useLoad } from "../../shared/lib/useLoad";
import { readPickingTask } from "../api/warehouse";
import { LoadFailed, PageLoading, Refused } from "../components/PageStates";
import { PackedOrder } from "../components/PackedOrder";
import { itemsWord, totals, unitsWord } from "../lib/words";

const LISTS = {
  ready: { to: "/warehouse/ready-for-pickup", label: "Back to ready for pickup", open: "Open ready for pickup" },
  history: { to: "/warehouse/history", label: "Back to all orders history", open: "Open all orders history" },
};

export function PackingPage({ from }: { from: keyof typeof LISTS }) {
  const { reference = "" } = useParams();
  const loaded = useLoad(() => readPickingTask(reference), [reference]);
  const [over, setOver] = useState<string | null>(null);
  const list = LISTS[from];
  const back = <BackLink to={list.to}>{list.label}</BackLink>;
  const name = `Order ${reference}`;

  if (loaded.status === "loading") return <PageLoading title={name} back={back} />;
  if (loaded.status === "error" || !loaded.data) {
    if (loaded.code === 403 || loaded.code === 404 || loaded.code === 409)
      return <Refused title={name} back={back} message={loaded.message} sentence="Packing and pickup can be read until an order is delivered or cancelled." action={{ to: list.to, label: list.open }} />;
    return <LoadFailed title={name} back={back} message={loaded.message} onRetry={loaded.reload} />;
  }
  const task = loaded.data;
  if (!task.packing && !task.pickingFailure) return <Navigate to={`/warehouse/tasks/${encodeURIComponent(reference)}`} replace />;

  return (
    <>
      <PageHeader
        back={back}
        title={
          <>
            <span className="[overflow-wrap:anywhere]">{name}</span>
            <StatusBadge word={task.orderStatus} />
          </>
        }
        count={`Packing and pickup of ${unitsWord(totals(task.lineList).ordered)} in ${itemsWord(task.lineList.length)}.`}
      />
      {over && <ChangedByAdmin message={over} to={list.to} label={list.open} />}
      <PackedOrder
        task={from === "history" ? { ...task, canCancelPicking: false } : task}
        onOver={(message) => {
          setOver(message);
          loaded.reload();
        }}
      />
    </>
  );
}
