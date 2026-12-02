// Overview, the start page of the Delivery Worker (MASTER 11.5 and 19.4): the one next step first, then "Work to do"
// with one line per queue, today's own progress, the packages with the worker now, and the reviews to know about.

import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { PackageCheck, RefreshCw, Truck, Undo2 } from "lucide-react";
import { Button, Flag, InlineMessage, PageHeader, Slip, SlipHeader, StatusBadge, TextLink } from "../../shared/components/ui";
import { QueuePanel, TodayBand } from "../../shared/components/QueuePanel";
import { useDeliveryWorkspace } from "../lib/useDeliveryWorkspace";
import { useWideWorkTables } from "../../shared/lib/useMediaQuery";
import { now, startOfToday } from "../../shared/lib/clock";
import { formatClock, plural } from "../../shared/lib/format";
import { NextStepCard } from "../components/NextStepCard";
import { LoadFailed, PageLoading } from "../components/PageStates";
import { countsOf, phaseOf, reviewLine, sortTasks, taskWord } from "../lib/words";

export function OverviewPage() {
  const [loadedAt, setLoadedAt] = useState(() => now());
  const workspace = useDeliveryWorkspace();
  const wide = useWideWorkTables();
  const [params] = useSearchParams();
  const done = params.get("done");

  if (workspace.status === "loading") return <PageLoading title="Overview" />;
  if (workspace.status === "error" || !workspace.data) return <LoadFailed title="Overview" message={workspace.message} onRetry={workspace.reload} />;

  const ws = workspace.data;
  const c = countsOf(ws, startOfToday());
  const waiting = c.pickup + c.deliveries + c.returns;
  const countLine =
    waiting === 0
      ? "Nothing waits for you. All clear."
      : [
          c.stillToGo > 0 ? `${plural(c.stillToGo, "delivery", "deliveries")} to finish` : null,
          c.listsToClaim > 0 ? `${plural(c.listsToClaim, "list")} to claim` : null,
          c.packagesToCollect > 0 ? `${plural(c.packagesToCollect, "package")} to collect` : null,
          c.returns > 0 ? `${plural(c.returns, "return")} to bring back` : null,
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
                {a.outcome === "DELIVERED" ? "Delivered" : "Failed"} <span className="whitespace-nowrap">{a.orderReference}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </TodayBand>
  );

  const tasks = sortTasks(ws.tasks, ws);
  // The order just delivered on Record outcome (its row left My deliveries with its details).
  const deliveredNow = done ? (ws.attempts.find((a) => a.orderReference === done && a.outcome === "DELIVERED") ?? null) : null;
  const reviews = ws.reviewQueue.map((r) => ({ review: r, line: reviewLine(r, ws) }));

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

      {deliveredNow && (
        <InlineMessage kind="success" className="mb-5 lg:mb-6">
          <span className="font-semibold">
            Order <span className="whitespace-nowrap">{deliveredNow.orderReference}</span> is delivered.
          </span>{" "}
          {c.deliveredToday === 1 ? "Your first delivery today" : `${c.deliveredToday} delivered today`}
          {c.stillToGo > 0 ? `, ${c.stillToGo} still to go. Your next step is below.` : ". Nothing else is on the way."}
        </InlineMessage>
      )}
      <div className="grid items-start gap-5 lg:gap-6 xl:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
        <div className="grid content-start gap-5 lg:gap-6">
          {!wide && <NextStepCard workspace={ws} />}
          <QueuePanel
            titleID="overviewWorkTitle"
            allClear={waiting === 0 ? "All clear. Nothing waits for you." : null}
            lines={[
              {
                icon: <PackageCheck className="size-5" />,
                title: "Pickup",
                line: [c.listsToClaim > 0 ? `${plural(c.listsToClaim, "list")} to claim` : null, c.packagesToCollect > 0 ? `${plural(c.packagesToCollect, "package")} to collect` : null].filter(Boolean).join(", "),
                count: c.pickup,
                to: "/delivery/pickup",
                openLabel: "Open pickup",
              },
              {
                icon: <Truck className="size-5" />,
                title: "My deliveries",
                line: [c.onTheWay > 0 ? `${c.onTheWay} out for delivery` : null, c.toStart > 0 ? `${c.toStart} to start` : null].filter(Boolean).join(", "),
                count: c.deliveries,
                to: "/delivery/deliveries",
                openLabel: "Open my deliveries",
              },
              {
                icon: <Undo2 className="size-5" />,
                title: "Returns",
                line: [c.toReport > 0 ? `${plural(c.toReport, "failed delivery", "failed deliveries")} to report` : null, c.toBringBack > 0 ? `${plural(c.toBringBack, "package")} to hand over` : null].filter(Boolean).join(", "),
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
            <SlipHeader title="With you now" titleID="overviewWithYouTitle" count={tasks.length} controls={tasks.length > 0 ? <TextLink to="/delivery/deliveries">Open my deliveries</TextLink> : undefined} />
            {tasks.length === 0 ? (
              <p className="px-4 py-5 text-ink-muted md:px-5">No package is with you. Packages you collect appear here.</p>
            ) : (
              <ul className="divide-y divide-line">
                {tasks.slice(0, 5).map((task) => (
                  <li key={task.id}>
                    <Link to={`/delivery/deliveries/${task.orderReference}`} className="flex min-h-14 flex-wrap items-center justify-between gap-x-4 gap-y-1.5 px-4 py-3 hover:bg-hover md:px-5">
                      <span className="min-w-0">
                        <span className="block font-semibold">
                          Order <span className="whitespace-nowrap">{task.orderReference}</span>
                        </span>
                        <span className="block text-small text-ink-muted">{phaseOf(task, ws.capabilities.attempts) === "reassigned" ? "Moved to another worker by an Admin" : (task.recipientName ?? task.qrCode)}</span>
                      </span>
                      <span className="flex items-center gap-2">
                        {phaseOf(task, ws.capabilities.attempts) === "reassigned" && <Flag family="closed">Reassigned</Flag>}
                        <StatusBadge word={taskWord(task)} />
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Slip>

          {reviews.length > 0 && (
            <Slip labelledBy="overviewReviewsTitle">
              <SlipHeader title="Reviews" titleID="overviewReviewsTitle" count={reviews.length} controls={<TextLink to="/delivery/notifications#reviews">Open notifications</TextLink>} />
              <ul className="divide-y divide-line">
                {reviews.slice(0, 3).map(({ review, line }) => (
                  <li key={review.id} className="px-4 py-3.5 md:px-5">
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="font-semibold">{line.title}</span>
                      <Flag family={line.flag.family}>{line.flag.label}</Flag>
                    </p>
                    <p className="mt-0.5 text-small text-ink-muted">{line.text}</p>
                    <TextLink to={line.to} className="mt-1.5 inline-block">
                      {line.linkLabel}
                    </TextLink>
                  </li>
                ))}
              </ul>
            </Slip>
          )}
        </div>

        <div className="grid content-start gap-5 lg:gap-6">
          {wide && <NextStepCard workspace={ws} />}
          {wide && todayBand}
        </div>
      </div>
    </>
  );
}
