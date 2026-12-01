// Notifications (list page, MASTER 11.2, 12.18 and 19.4): the notices to the worker (newest first, 20 a page, an
// "Unread only" filter in the address), and the reviews of the worker's lists, deliveries and returns. The Delivery
// backend has no request that marks a notice as read, so there is no "Mark as read" (migration Part 4).

import { useEffect } from "react";
import { useLocation } from "react-router";
import { Bell, RefreshCw } from "lucide-react";
import { AllClear, Button, EmptyState, Flag, Note, PageHeader, Slip, SlipHeader, SlipStrip, TextLink, TimeText } from "../../shared/components/ui";
import { NoticeList } from "../../shared/components/NoticeList";
import { Pager } from "../../shared/components/Pager";
import { CheckboxField } from "../../shared/components/form";
import { useLoad } from "../../shared/lib/useLoad";
import { useListParams } from "../../shared/lib/useListParams";
import { plural } from "../../shared/lib/format";
import { readWorkspace } from "../api/delivery";
import { LoadFailed, PageLoading } from "../components/PageStates";
import { reviewLine } from "../lib/words";
import { keepCodes } from "../../shared/lib/keepCodes";

const PAGE = 20;
const TITLES: Record<string, string> = { DELIVERED: "Delivered", DELIVERY_FAILED: "Delivery failed", SHIPPED: "Shipped", GENERAL: "Notice" };

export function NotificationsPage() {
  const workspace = useLoad(readWorkspace, []);
  const { values, set } = useListParams({ show: "all", page: "1" });
  const location = useLocation();

  // "Reviews" on the Overview leads to the reviews card.
  useEffect(() => {
    if (location.hash !== "#reviews" || workspace.status !== "ready") return;
    document.getElementById("reviews")?.scrollIntoView({ block: "start" });
  }, [location.hash, workspace.status]);

  if (workspace.status === "loading") return <PageLoading title="Notifications" />;
  if (workspace.status === "error" || !workspace.data) return <LoadFailed title="Notifications" message={workspace.message} onRetry={workspace.reload} />;

  const ws = workspace.data;
  const unread = ws.notifications.filter((n) => !n.read).length;
  const shown = ws.notifications.filter((n) => values.show !== "unread" || !n.read);
  const pageCount = Math.max(1, Math.ceil(shown.length / PAGE));
  const page = Math.min(pageCount, Math.max(1, Number(values.page) || 1));
  const reviews = ws.reviewQueue.map((r) => ({ r, line: reviewLine(r, ws) }));

  return (
    <>
      <PageHeader
        title="Notifications"
        count={`${plural(ws.notifications.length, "notice")}, ${unread} unread. ${plural(reviews.length, "review")}.`}
        actions={
          <Button small icon={<RefreshCw aria-hidden="true" className="size-4" />} onClick={workspace.reload}>
            Refresh
          </Button>
        }
      />
      <div className="grid items-start gap-5 lg:gap-6 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <Slip labelledBy="noticesTitle">
          <SlipHeader
            title="Notices"
            titleID="noticesTitle"
            count={shown.length}
            controls={<CheckboxField label="Unread only" checked={values.show === "unread"} onChange={(on) => set({ show: on ? "unread" : "all" })} />}
          />
          <SlipStrip>
            <Note>The Delivery system does not mark notices as read yet, so a new notice keeps its flag.</Note>
          </SlipStrip>
          {shown.length === 0 ? (
            values.show === "unread" ? (
              <EmptyState icon={<Bell aria-hidden="true" className="size-7" />} title="No unread notice." action={<Button onClick={() => set({ show: "all" })}>Show all notices</Button>} />
            ) : (
              <EmptyState icon={<Bell aria-hidden="true" className="size-7" />} title="No notice yet.">Notices about your deliveries appear here.</EmptyState>
            )
          ) : (
            <NoticeList
              label="Notices"
              rows={shown.slice((page - 1) * PAGE, page * PAGE).map((n) => {
                const order = /ORD-[A-Z0-9-]*[A-Z0-9]/.exec(n.message)?.[0] ?? null;
                return { id: n.id, title: TITLES[n.type] ?? "Notice", text: keepCodes(n.message), time: n.createdAt, isRead: n.read, link: order ? { to: `/delivery/deliveries/${order}`, label: `Open order ${order}` } : null };
              })}
            />
          )}
          {pageCount > 1 && <Pager page={page} pageCount={pageCount} onPage={(n) => set({ page: String(n) })} label="Pages of notices" />}
        </Slip>

        <Slip labelledBy="reviewsTitle" id="reviews" className="scroll-mt-20">
          <SlipHeader title="Reviews" titleID="reviewsTitle" count={reviews.length} />
          {reviews.length === 0 ? (
            <AllClear title="All clear">No list, delivery or return of yours waits for a review.</AllClear>
          ) : (
            <ul className="divide-y divide-line">
              {reviews.map(({ r, line }) => (
                <li key={r.id} className="px-4 py-3.5 md:px-5">
                  <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
                    <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="font-semibold">{line.title}</span>
                      <Flag family={line.flag.family}>{line.flag.label}</Flag>
                    </p>
                    <TimeText time={r.createdAt} className="text-small text-ink-muted" />
                  </div>
                  <p className="mt-0.5 text-ink-muted">{line.text}</p>
                  <TextLink to={line.to} className="mt-2 inline-block">
                    {line.linkLabel}
                  </TextLink>
                </li>
              ))}
            </ul>
          )}
        </Slip>
      </div>
    </>
  );
}
