// Overview, the start page of the Warehouse Worker (MASTER 11.5 and 19.3): the current picking task (the one
// next step), "Work to do" with one line per queue, today's own progress, and the products to keep an eye on.

import { useMemo, useState } from "react";
import { Link } from "react-router";
import { Bell, Boxes, ListChecks, PackageCheck, PackageOpen, RefreshCw, Undo2 } from "lucide-react";
import { Button, PageHeader, Slip, SlipHeader } from "../../shared/components/ui";
import { QueuePanel, TodayBand } from "../../shared/components/QueuePanel";
import { useLoad } from "../../shared/lib/useLoad";
import { useWideWorkTables } from "../../shared/lib/useMediaQuery";
import { now, startOfToday } from "../../shared/lib/clock";
import { formatClock, plural } from "../../shared/lib/format";
import { readActivity, readMyOrders, readStock, readSummary, readWarehouseWork } from "../api/warehouse";
import { CurrentTaskCard, currentTaskOf } from "../components/CurrentTask";
import { LoadFailed, PageLoading } from "../components/PageStates";
import { isLow } from "../components/StockFlags";

export function OverviewPage() {
  const [loadedAt, setLoadedAt] = useState(() => now());
  const summary = useLoad(readSummary, []);
  const work = useLoad(readWarehouseWork, []);
  const mine = useLoad(readMyOrders, []);
  const activity = useLoad(readActivity, []);
  const stock = useLoad(readStock, []);
  // From 1280 px the current task and Today stand in the right column; below it in reading order. Each renders once.
  const wide = useWideWorkTables();

  const low = useMemo(
    () =>
      (stock.data?.productRowList ?? [])
        .filter((p) => isLow(p) && p.shortfall === 0)
        .sort((a, b) => a.availableStock - b.availableStock || a.sku.localeCompare(b.sku))
        .slice(0, 5),
    [stock.data],
  );

  if (summary.status === "loading" || mine.status === "loading") return <PageLoading title="Overview" />;
  if (summary.status === "error" || !summary.data) return <LoadFailed title="Overview" message={summary.message} onRetry={summary.reload} />;

  const s = summary.data;
  const w = work.data;
  const rows = mine.data?.orderRowList ?? [];
  const current = currentTaskOf(rows);
  const today = activity.data?.activityRowList ?? [];
  const packed = today.filter((r) => r.kind === "PACKED");
  const picked = today.filter((r) => r.kind === "ACCEPTED").length - today.filter((r) => r.kind === "REVERSED").length;
  const returns = w?.returnsToCheck ?? 0;
  const short = w?.shortfallProducts ?? [];
  const waiting = s.myTaskCount + s.availableOrderCount + returns;

  const countLine =
    waiting === 0
      ? "Nothing waits for you. All clear."
      : [
          s.myTaskCount > 0 ? `${plural(s.myTaskCount, "order")} in progress` : null,
          s.availableOrderCount > 0 ? `${s.availableOrderCount} ready for picking` : null,
          returns > 0 ? `${plural(returns, "return")} to check` : null,
        ]
          .filter(Boolean)
          .join(", ") + ".";

  const todayBand = (
    <TodayBand
                id="overviewToday"
                count={packed.length}
                words={packed.length === 1 ? "order packed" : "orders packed"}
                line={
                  packed.length + s.myTaskCount === 0
                    ? "Nothing packed yet today."
                    : `${packed.length} of ${plural(packed.length + s.myTaskCount, "order")} packed, ${s.myTaskCount} still open. ${plural(Math.max(0, picked), "unit")} picked today.`
                }
                value={packed.length}
                max={packed.length + s.myTaskCount}
              >
                {packed.length > 0 && (
                  <ul className="mt-4 space-y-1.5 border-t border-[#f3d7b8] pt-3">
                    {packed
                      .slice(-4)
                      .reverse()
                      .map((row) => (
                        <li key={`${row.orderReference}-${row.time}`} className="flex gap-3 text-small">
                          <span className="w-11 shrink-0 font-semibold tabular text-terracotta">{formatClock(row.time)}</span>
                          <span className="min-w-0">Packed {row.orderReference}</span>
                        </li>
                      ))}
                  </ul>
                )}
              </TodayBand>
  );

  return (
    <>
      <PageHeader
        title="Overview"
        count={countLine}
        actions={
          <div className="flex items-center gap-3 max-md:!grow-0">
            <span className="text-small text-ink-muted">
              Last loaded <span className="tabular">{formatClock(loadedAt)}</span>
            </span>
            <Button
              small
              icon={<RefreshCw aria-hidden="true" className="size-4" />}
              onClick={() => {
                setLoadedAt(now());
                summary.reload();
                work.reload();
                mine.reload();
              }}
            >
              Refresh
            </Button>
          </div>
        }
      />

      <div className="grid items-start gap-5 lg:gap-6 xl:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
        <div className="grid content-start gap-5 lg:gap-6">
          {!wide && <CurrentTaskCard task={current} availableCount={s.availableOrderCount} />}
          <QueuePanel
            titleID="overviewWorkTitle"
            allClear={waiting === 0 ? "All clear. Nothing waits for you." : null}
            lines={[
              { icon: <ListChecks className="size-5" />, title: "My orders", line: "Your picking tasks in progress", count: s.myTaskCount, to: "/warehouse/tasks", openLabel: "Open my orders" },
              { icon: <PackageOpen className="size-5" />, title: "Available orders", line: "Paid orders that nobody started, oldest first", count: s.availableOrderCount, to: "/warehouse/available", openLabel: "Open available orders" },
              { icon: <PackageCheck className="size-5" />, title: "Ready for pickup", line: "Packed packages that wait for their Delivery Worker", count: w?.readyForPickup ?? 0, to: "/warehouse/ready-for-pickup", openLabel: "Open ready for pickup" },
              { icon: <Undo2 className="size-5" />, title: "Returns", line: "Packages that come back, to check", count: returns, to: "/warehouse/returns", openLabel: "Open returns" },
              { icon: <Boxes className="size-5" />, title: "Stock", line: "Products with fewer units than paid orders need", count: w?.shortfall ?? 0, to: "/warehouse/stock?show=shortfall", openLabel: "Open the products with a shortfall" },
              { icon: <Bell className="size-5" />, title: "Notifications", line: "Messages about your work", count: s.unreadAdminNotificationCount, to: "/warehouse/notifications", openLabel: "Open notifications" },
            ]}
            also={
              w
                ? [
                    { label: "Low stock products", count: w.lowStock, to: "/warehouse/stock?show=low" },
                    { label: "Scan errors today", count: (activity.data?.scanErrorRowList ?? []).filter((r) => r.time >= startOfToday()).length, to: "/warehouse/scan-log" },
                  ]
                : undefined
            }
          />
          {!wide && todayBand}
          {short.length > 0 && (
            <Slip labelledBy="overviewShortTitle">
              <SlipHeader title="Shortfall" titleID="overviewShortTitle" count={w?.shortfall} />
              <ul className="divide-y divide-line">
                {short.map((p) => (
                  <li key={p.productID}>
                    <Link to={`/warehouse/stock/${encodeURIComponent(p.sku)}`} className="flex min-h-14 items-center gap-4 px-4 py-3 hover:bg-hover md:px-5">
                      <span className="min-w-0 flex-1">
                        <span className="block font-semibold">{p.sku}</span>
                        <span className="block text-small text-ink-muted">{p.name}</span>
                      </span>
                      <span className="text-right">
                        <span className="block text-[28px] font-bold leading-8 tabular">{p.shortfall}</span>
                        <span className="block text-small text-ink-muted">short</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </Slip>
          )}
          {low.length > 0 && (
            <Slip labelledBy="overviewLowTitle">
              <SlipHeader title="Low stock" titleID="overviewLowTitle" count={w?.lowStock ?? low.length} />
              <ul className="divide-y divide-line">
                {low.map((p) => (
                  <li key={p.productID}>
                    <Link to={`/warehouse/stock/${encodeURIComponent(p.sku)}`} className="flex min-h-14 items-center gap-4 px-4 py-3 hover:bg-hover md:px-5">
                      <span className="min-w-0 flex-1">
                        <span className="block font-semibold">{p.sku}</span>
                        <span className="block text-small text-ink-muted">
                          {p.name}, low-stock level {p.lowStockThreshold}
                        </span>
                      </span>
                      <span className="text-right">
                        <span className="block text-[28px] font-bold leading-8 tabular">{p.availableStock}</span>
                        <span className="block text-small text-ink-muted">available</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </Slip>
          )}
        </div>

        <div className="grid content-start gap-5 lg:gap-6">
          {wide && <CurrentTaskCard task={current} availableCount={s.availableOrderCount} />}
          {wide && todayBand}
        </div>
      </div>
    </>
  );
}
