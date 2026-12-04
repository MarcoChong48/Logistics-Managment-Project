// Notifications (list page, MASTER 11.2, 12.18 and 19.4): the notices to the worker (newest first, 20 a page, an
// "Unread only" filter in the address), each with the way to its work, and the deliveries an Admin reviews. The Delivery
// backend has no request that marks a notice as read, so there is no "Mark as read".

import { useEffect } from "react";
import { useLocation } from "react-router";
import { Bell, RefreshCw } from "lucide-react";
import { AllClear, Button, EmptyState, Note, PageHeader, Slip, SlipHeader, SlipStrip } from "../../shared/components/ui";
import { NoticeList } from "../../shared/components/NoticeList";
import { Pager } from "../../shared/components/Pager";
import { CheckboxField } from "../../shared/components/form";
import { useDeliveryWorkspace } from "../lib/useDeliveryWorkspace";
import { useListParams } from "../../shared/lib/useListParams";
import { plural } from "../../shared/lib/format";
import { LoadFailed, PageLoading } from "../components/PageStates";
import { ReviewRows } from "../components/ReviewRows";
import { onTheWayBack, packageIDOf } from "../lib/words";
import { keepCodes } from "../../shared/lib/keepCodes";
import type { Notice, Workspace } from "../api/types";

const PAGE = 20;
const TITLES: Record<string, string> = {
  DELIVERED: "Delivered",
  DELIVERY_FAILED: "Delivery failed",
  WORKER_PACKAGE_TO_COLLECT: "Package to collect",
  WORKER_PACKAGE_MOVED: "Package moved",
  WORKER_PACKAGE_WITH_YOU: "Package recorded with you",
  WORKER_BRING_BACK: "Bring a package back",
  WORKER_ORDER_CHANGED: "Order changed by an Admin",
  WORKER_DELIVERY_ASSIGNED: "Delivery assigned to you",
  WORKER_DELIVERY_REMOVED: "Delivery moved to another worker",
};

/** The notice in full, with the way to where its work is now. */
function rowOf(n: Notice, ws: Workspace) {
  const order = /\bORD-[A-Z0-9]+(?:-[A-Z0-9]+)*\b/i.exec(n.message)?.[0];
  const has = (rows: Array<{ orderReference: string }>) => rows.some((r) => r.orderReference === order);
  const id = order && packageIDOf(ws, order);
  const link = !id
    ? null
    : has(ws.toCollect)
      ? { to: "/delivery/collect", label: "Open collect" }
      : has(onTheWayBack(ws))
        ? { to: "/delivery/returns", label: "Open returns" }
        : { to: `/delivery/deliveries/${order}`, label: `Open package ${id}` };
  // Somebody else collects it now, or its picking was cancelled: this saves a walk to the shelf.
  const gone = n.type === "WORKER_PACKAGE_TO_COLLECT" && !link;
  return { id: n.id, title: TITLES[n.type] ?? "Notice", text: keepCodes(gone ? `${n.message} It no longer waits for you.` : n.message), time: n.createdAt, isRead: n.read, link };
}

export function NotificationsPage() {
  const workspace = useDeliveryWorkspace();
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
  const reviews = ws.reviewQueue;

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
              rows={shown.slice((page - 1) * PAGE, page * PAGE).map((n) => rowOf(n, ws))}
            />
          )}
          {pageCount > 1 && <Pager page={page} pageCount={pageCount} onPage={(n) => set({ page: String(n) })} label="Pages of notices" />}
        </Slip>

        <Slip labelledBy="reviewsTitle" id="reviews" className="scroll-mt-20">
          <SlipHeader title="Reviews" titleID="reviewsTitle" count={reviews.length} />
          {reviews.length === 0 ? (
            <AllClear title="All clear">No delivery of yours failed more than once.</AllClear>
          ) : (
            <ReviewRows reviews={reviews} workspace={ws} />
          )}
        </Slip>
      </div>
    </>
  );
}
