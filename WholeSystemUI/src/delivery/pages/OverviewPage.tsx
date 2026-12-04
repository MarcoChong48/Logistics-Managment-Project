// Overview, the start page of the Delivery Worker (MASTER 11.5 and 19.4): the one next step first, then "Work to do"
// with one line per queue, today's own progress, the packages with the worker now, and the deliveries an Admin reviews.

import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { PackageCheck, RefreshCw, Truck, Undo2 } from "lucide-react";
import { Button, Flag, InlineMessage, PageHeader, Slip, SlipHeader, StatusBadge, TextLink } from "../../shared/components/ui";
import { QueuePanel, TodayBand } from "../../shared/components/QueuePanel";
import { useDeliveryWorkspace } from "../lib/useDeliveryWorkspace";
import { useWideWorkTables } from "../../shared/lib/useMediaQuery";
import { now, startOfToday } from "../../shared/lib/clock";
import { formatClock, plural } from "../../shared/lib/format";
import { statusLook } from "../../shared/lib/status";
import { NextStepCard } from "../components/NextStepCard";
import { LoadFailed, PageLoading } from "../components/PageStates";
import { LostAnswer } from "../components/LostAnswer";
import { OrderChanged, type Over } from "../components/OrderChanged";
import { ReviewRows } from "../components/ReviewRows";
import { countsOf, isMoved, onTheWayBack, sortTasks } from "../lib/words";

export function OverviewPage() {
  const [loadedAt, setLoadedAt] = useState(() => now());
  const [over, setOver] = useState<Over | null>(null);
  const workspace = useDeliveryWorkspace();
  const wide = useWideWorkTables();
  const [params] = useSearchParams();
  const done = params.get("done");

  if (workspace.status === "loading") return <PageLoading title="Overview" />;
  if (workspace.status === "error" || !workspace.data) return <LoadFailed title="Overview" message={workspace.message} onRetry={workspace.reload} />;

  const ws = workspace.data;
  const c = countsOf(ws, startOfToday());
  const waiting = c.toCollect + c.deliveries + c.returns;
  const countLine =
    waiting === 0
      ? "Nothing waits for you. All clear."
      : [
          c.stillToGo > 0 ? `${plural(c.stillToGo, "delivery", "deliveries")} to finish` : null,
          c.toCollect > 0 ? `${plural(c.toCollect, "package")} to collect` : null,
          c.toHandBack + c.returns > 0 ? `${c.toHandBack + c.returns} to bring back` : null,
        ]
          .filter(Boolean)
          .join(", ") + ".";

  const finished = c.deliveredToday + c.failedToday;
  const total = finished + c.stillToGo;
  const endedToday = ws.attempts.filter((a) => a.endedAt !== null && a.endedAt >= startOfToday()).sort((a, b) => (b.endedAt ?? 0) - (a.endedAt ?? 0));
  const todayBand = (
    <TodayBand
      id="overviewToday"
      count={c.deliveredToday}
      words="delivered"
      line={total === 0 ? "Nothing to deliver yet today." : `${finished} of ${plural(total, "delivery", "deliveries")} finished today, ${c.stillToGo} still to go.${c.failedToday > 0 ? ` ${plural(c.failedToday, "failed attempt")}.` : ""}`}
      value={finished}
      max={total}
    >
      {endedToday.length > 0 && (
        <ul className="mt-4 space-y-1.5 border-t border-[#f3d7b8] pt-3">
          {endedToday.slice(0, 4).map((a) => (
            <li key={a.id} className="flex gap-3 text-small">
              <span className="w-11 shrink-0 font-semibold tabular text-terracotta">{formatClock(a.endedAt!)}</span>
              <span className="min-w-0">
                {statusLook(a.outcome).label}, package {a.packageId}
              </span>
            </li>
          ))}
        </ul>
      )}
    </TodayBand>
  );

  const withYou = [
    ...sortTasks(ws).map((t) => ({ id: t.id, to: `/delivery/deliveries/${t.orderReference}`, line: isMoved(t) ? "Moved to another worker by an Admin" : t.recipientName, moved: isMoved(t), word: t.status as string })),
    ...onTheWayBack(ws).map((r) => ({ id: r.packageId, to: "/delivery/returns", line: r.bringBack ? "The order was cancelled" : "On its way back to the warehouse", moved: false, word: r.bringBack ? "CANCELLED" : "AWAITING_WAREHOUSE" })),
  ];
  // The order just delivered on Record outcome (its row left My deliveries with its details).
  const deliveredNow = done ? (ws.attempts.find((a) => a.orderReference === done && a.outcome === "DELIVERED") ?? null) : null;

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
                workspace.reload();
              }}
            >
              Refresh
            </Button>
          </div>
        }
      />

      {over && <OrderChanged over={over} workspace={ws} />}
      <LostAnswer className="mb-5 lg:mb-6" />
      {deliveredNow && (
        <InlineMessage kind="success" className="mb-5 lg:mb-6">
          <span className="font-semibold">Package {deliveredNow.packageId} is delivered.</span>{" "}
          {c.deliveredToday === 1 ? "Your first delivery today" : `${c.deliveredToday} delivered today`}
          {c.stillToGo > 0 ? `, ${c.stillToGo} still to go. Your next step is below.` : ". Nothing else is on the way."}
        </InlineMessage>
      )}
      <div className="grid items-start gap-5 lg:gap-6 xl:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
        <div className="grid content-start gap-5 lg:gap-6">
          {!wide && <NextStepCard workspace={ws} onOver={setOver} />}
          <QueuePanel
            titleID="overviewWorkTitle"
            allClear={waiting === 0 ? "All clear. Nothing waits for you." : null}
            lines={[
              {
                icon: <PackageCheck className="size-5" />,
                title: "Collect",
                line: `${plural(c.toCollect, "package")} at the warehouse`,
                count: c.toCollect,
                to: "/delivery/collect",
                openLabel: "Open collect",
              },
              {
                icon: <Truck className="size-5" />,
                title: "My deliveries",
                line: [c.onTheWay > 0 ? `${c.onTheWay} out for delivery` : null, c.toStart > 0 ? `${c.toStart} to start` : null, c.toHandBack > 0 ? `${c.toHandBack} to hand back` : null].filter(Boolean).join(", "),
                count: c.deliveries,
                to: "/delivery/deliveries",
                openLabel: "Open my deliveries",
              },
              {
                icon: <Undo2 className="size-5" />,
                title: "Returns",
                line: `${plural(c.returns, "package")} to bring to the warehouse`,
                count: c.returns,
                to: "/delivery/returns",
                openLabel: "Open returns",
              },
            ]}
            also={[
              { label: "Reviews", count: c.reviews, to: "/delivery/notifications#reviews" },
              { label: "Unread notifications", count: c.unread, to: "/delivery/notifications?show=unread" },
              { label: "Attempts today", count: finished, to: "/delivery/history" },
              { label: "Failed today", count: c.failedToday, to: "/delivery/history?outcome=FAILED" },
            ]}
          />
          {!wide && todayBand}

          <Slip labelledBy="overviewWithYouTitle">
            <SlipHeader title="With you now" titleID="overviewWithYouTitle" count={withYou.length} controls={ws.tasks.length > 0 ? <TextLink to="/delivery/deliveries">Open my deliveries</TextLink> : undefined} />
            {withYou.length === 0 ? (
              <p className="px-4 py-5 text-ink-muted md:px-5">No package is with you. Packages you collect appear here.</p>
            ) : (
              <ul className="divide-y divide-line">
                {withYou.slice(0, 6).map((row) => (
                  <li key={row.id}>
                    <Link to={row.to} className="flex min-h-14 flex-wrap items-center justify-between gap-x-4 gap-y-1.5 px-4 py-3 hover:bg-hover md:px-5">
                      <span className="min-w-0">
                        <span className="block font-semibold tabular">Package {row.id}</span>
                        <span className="block text-small text-ink-muted">{row.line}</span>
                      </span>
                      <span className="flex items-center gap-2">
                        {row.moved && <Flag family="closed">Reassigned</Flag>}
                        <StatusBadge word={row.word} />
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Slip>

          {c.reviews > 0 && (
            <Slip labelledBy="overviewReviewsTitle">
              <SlipHeader title="Reviews" titleID="overviewReviewsTitle" count={c.reviews} controls={<TextLink to="/delivery/notifications#reviews">Open notifications</TextLink>} />
              <ReviewRows reviews={ws.reviewQueue.slice(0, 3)} workspace={ws} />
            </Slip>
          )}
        </div>

        <div className="grid content-start gap-5 lg:gap-6">
          {wide && <NextStepCard workspace={ws} onOver={setOver} />}
          {wide && todayBand}
        </div>
      </div>
    </>
  );
}
