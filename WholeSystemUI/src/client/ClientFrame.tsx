// The frame of the Client pages (MASTER 10 and 19.2): wordmark "LMS Client", the menu "Client pages", and the
// counters of the group "Orders" (orders that need the client, unread notifications).

import { useMemo } from "react";
import { Bell, FlaskConical, Home, ListOrdered, PackagePlus, UserRound } from "lucide-react";
import { RoleFrame, type MenuGroup } from "../shared/components/Frame";
import { db } from "../sample/store";
import { LMS_LIVE } from "../shared/liveMode";
import { useLoad } from "../shared/lib/useLoad";
import { readAllClientOrders, readClientUnreadCount } from "./api/client";

const ICON = "size-[18px] shrink-0";

export function ClientFrame() {
  const orders = useLoad(readAllClientOrders, []);
  const unread = useLoad(readClientUnreadCount, []);
  const needYou = (orders.data ?? []).filter((o) => o.clientStep !== null).length;
  const unreadCount = unread.data ?? 0;
  const showTestTools = !LMS_LIVE && db.testModeIsEnabled;

  const groups = useMemo<MenuGroup[]>(
    () => [
      { label: null, entries: [{ to: "/client/overview", label: "Overview", icon: <Home aria-hidden="true" className={ICON} /> }] },
      {
        label: "Orders",
        entries: [
          { to: "/client/orders", label: "My orders", icon: <ListOrdered aria-hidden="true" className={ICON} />, counter: needYou, counterLabel: `My orders, ${needYou} ${needYou === 1 ? "needs" : "need"} you` },
          { to: "/client/place-order", label: "Place an order", icon: <PackagePlus aria-hidden="true" className={ICON} /> },
          { to: "/client/notifications", label: "Notifications", icon: <Bell aria-hidden="true" className={ICON} />, counter: unreadCount, counterLabel: `Notifications, ${unreadCount} unread` },
        ],
      },
      { label: "Account", entries: [{ to: "/client/account", label: "Account settings", icon: <UserRound aria-hidden="true" className={ICON} /> }] },
      ...(showTestTools ? [{ label: "Testing", entries: [{ to: "/client/test-tools", label: "Test tools", icon: <FlaskConical aria-hidden="true" className={ICON} /> }] }] : []),
    ],
    [needYou, unreadCount, showTestTools],
  );

  return <RoleFrame wordmark="LMS Client" navLabel="Client pages" groups={groups} />;
}
