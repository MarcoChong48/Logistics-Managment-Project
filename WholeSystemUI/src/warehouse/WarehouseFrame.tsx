// The frame of the Warehouse pages (MASTER 10 and 19.3): wordmark "LMS Warehouse", the menu "Warehouse pages",
// the counters of "Work to do" (from the summary endpoint and, for the agreed functions without one, the
// stand-in's work counts) and the Today block counted from the worker's own activity.

import { useMemo } from "react";
import { Bell, Boxes, FlaskConical, History, Home, ListChecks, PackageOpen, ScanLine, Truck, Undo2 } from "lucide-react";
import { RoleFrame, type MenuGroup } from "../shared/components/Frame";
import { MenuToday } from "../shared/components/QueuePanel";
import { db } from "../sample/store";
import { useLoad } from "../shared/lib/useLoad";
import { WAREHOUSE_LIVE } from "../shared/liveMode";
import { connected, readActivity, readSummary, readWarehouseWork } from "./api/warehouse";

const ICON = "size-[18px] shrink-0";

export function WarehouseFrame() {
  const summary = useLoad(readSummary, []);
  const work = useLoad(readWarehouseWork, []);
  const activity = useLoad(readActivity, []);
  const showTestTools = !WAREHOUSE_LIVE && db.testModeIsEnabled;
  const mine = summary.data?.myTaskCount ?? 0;
  const available = summary.data?.availableOrderCount ?? 0;
  const unread = summary.data?.unreadAdminNotificationCount ?? 0;
  const lists = (work.data?.readyForList ?? 0) + (work.data?.collectionProblems ?? 0);
  const returns = work.data?.returnsToReceive ?? 0;
  const packedToday = (activity.data?.activityRowList ?? []).filter((r) => r.kind === "PACKED").length;

  const groups = useMemo<MenuGroup[]>(
    () => [
      { label: null, entries: [{ to: "/warehouse/overview", label: "Overview", icon: <Home aria-hidden="true" className={ICON} /> }] },
      {
        label: "Work to do",
        entries: [
          { to: "/warehouse/tasks", label: "My orders", icon: <ListChecks aria-hidden="true" className={ICON} />, counter: mine, counterLabel: `My orders, ${mine} in progress` },
          { to: "/warehouse/available", label: "Available orders", icon: <PackageOpen aria-hidden="true" className={ICON} />, counter: available, counterLabel: `Available orders, ${available} ready for picking` },
          { to: "/warehouse/pickup-lists", label: "Pickup lists", icon: <Truck aria-hidden="true" className={ICON} />, counter: connected.pickupListsPage ? lists : undefined, counterLabel: connected.pickupListsPage ? `Pickup lists, ${lists} waiting` : undefined },
          { to: "/warehouse/returns", label: "Returns", icon: <Undo2 aria-hidden="true" className={ICON} />, counter: connected.returns ? returns : undefined, counterLabel: connected.returns ? `Returns, ${returns} to receive` : undefined },
          { to: "/warehouse/notifications", label: "Notifications", icon: <Bell aria-hidden="true" className={ICON} />, counter: unread, counterLabel: `Notifications, ${unread} unread` },
        ],
      },
      { label: "Manage", entries: [{ to: "/warehouse/stock", label: "Stock", icon: <Boxes aria-hidden="true" className={ICON} /> }] },
      {
        label: "Look up",
        entries: [
          { to: "/warehouse/history", label: "All orders history", icon: <History aria-hidden="true" className={ICON} /> },
          { to: "/warehouse/scan-log", label: "Scan log", icon: <ScanLine aria-hidden="true" className={ICON} /> },
        ],
      },
      ...(showTestTools ? [{ label: "Testing", entries: [{ to: "/warehouse/test-tools", label: "Test tools", icon: <FlaskConical aria-hidden="true" className={ICON} /> }] }] : []),
    ],
    [mine, available, lists, returns, unread, showTestTools],
  );

  const total = packedToday + mine;
  const today = <MenuToday text={total === 0 ? "Nothing packed yet today" : `${packedToday} packed today, ${mine} still open`} value={packedToday} max={total} />;

  return <RoleFrame wordmark="LMS Warehouse" navLabel="Warehouse pages" groups={groups} foot={today} />;
}
