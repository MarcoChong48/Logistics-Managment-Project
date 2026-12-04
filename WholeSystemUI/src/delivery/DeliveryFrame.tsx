// The frame of the Delivery pages (MASTER 10 and 19.4): wordmark "LMS Delivery", the menu "Delivery pages", the
// counters of "Work to do" counted from the workspace, and the Today block counted from the worker's own attempts.

import { useMemo } from "react";
import { Bell, FlaskConical, History, Home, PackageCheck, Plug, Truck, Undo2 } from "lucide-react";
import { RoleFrame, type MenuGroup } from "../shared/components/Frame";
import { MenuToday } from "../shared/components/QueuePanel";
import { db } from "../sample/store";
import { DELIVERY_LIVE } from "../shared/liveMode";
import { startOfToday } from "../shared/lib/clock";
import { useDeliveryWorkspace } from "./lib/useDeliveryWorkspace";
import { countsOf } from "./lib/words";
import "./live.css";

const ICON = "size-[18px] shrink-0";

export function DeliveryFrame() {
  const workspace = useDeliveryWorkspace();
  const showTestTools = !DELIVERY_LIVE && db.testModeIsEnabled;
  const counts = workspace.data ? countsOf(workspace.data, startOfToday()) : null;
  const toCollect = counts?.toCollect ?? 0;
  const deliveries = counts?.deliveries ?? 0;
  const returns = counts?.returns ?? 0;

  const groups = useMemo<MenuGroup[]>(
    () => [
      { label: null, entries: [{ to: "/delivery/overview", label: "Overview", icon: <Home aria-hidden="true" className={ICON} /> }] },
      {
        label: "Work to do",
        entries: [
          { to: "/delivery/collect", label: "Collect", icon: <PackageCheck aria-hidden="true" className={ICON} />, counter: toCollect, counterLabel: `Collect, ${toCollect} waiting` },
          { to: "/delivery/deliveries", label: "My deliveries", icon: <Truck aria-hidden="true" className={ICON} />, counter: deliveries, counterLabel: `My deliveries, ${deliveries} to do` },
          { to: "/delivery/returns", label: "Returns", icon: <Undo2 aria-hidden="true" className={ICON} />, counter: returns, counterLabel: `Returns, ${returns} to bring back` },
        ],
      },
      {
        label: "Look up",
        entries: [
          { to: "/delivery/history", label: "Attempt history", icon: <History aria-hidden="true" className={ICON} /> },
          { to: "/delivery/notifications", label: "Notifications", icon: <Bell aria-hidden="true" className={ICON} /> },
          { to: "/delivery/integrations", label: "Decisions and integrations", icon: <Plug aria-hidden="true" className={ICON} /> },
        ],
      },
      ...(showTestTools ? [{ label: "Testing", entries: [{ to: "/delivery/test-tools", label: "Test tools", icon: <FlaskConical aria-hidden="true" className={ICON} /> }] }] : []),
    ],
    [toCollect, deliveries, returns, showTestTools],
  );

  const delivered = counts?.deliveredToday ?? 0;
  const left = counts?.stillToGo ?? 0;
  const finished = delivered + (counts?.failedToday ?? 0);
  const today = (
    <MenuToday
      text={finished + left === 0 ? "Nothing to deliver yet today" : `${delivered} delivered today, ${left} still to go`}
      value={finished}
      max={finished + left}
    />
  );

  return <RoleFrame wordmark="LMS Delivery" navLabel="Delivery pages" groups={groups} foot={today} />;
}
