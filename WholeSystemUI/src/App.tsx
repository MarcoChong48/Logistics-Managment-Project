// The routes of the one app (REDESIGN_BRIEF.md Section 3.1): the shared pages (#/login, #/welcome,
// #/change-password) and one frame per role (#/client/..., #/warehouse/..., #/delivery/...).
// Every page loads on demand, so a role never loads another role's pages.

import { flushSync } from "react-dom";
import { Suspense, lazy, useEffect, useState, type ReactNode } from "react";
import { HashRouter, Navigate, Route, Routes, useLocation } from "react-router";
import { ToastProvider, useToast } from "./shared/components/Toast";
import { Button } from "./shared/components/ui";
import { DELIVERY_LIVE, LIVE_LOGIN_PAGE, LIVE_PASSWORD_PAGE, LIVE_WELCOME_PAGE, LMS_LIVE, WAREHOUSE_LIVE } from "./shared/liveMode";
import { ACCESS_DENIED_PAGE, cancelLiveSessionCheck, hideLiveClient, leaveLiveClient, listenForLiveSessionChanges, refreshLiveSession, useLiveSessionState } from "./shared/liveSession";
import { db, useDbVersion } from "./sample/store";
import type { Role } from "./sample/types";
import { startPageOf } from "./shared/roles";
import { LoginPage } from "./shared/pages/LoginPage";
import { ChangePasswordPage } from "./shared/pages/ChangePasswordPage";
import { WelcomePage } from "./shared/pages/WelcomePage";

const ClientFrame = lazy(() => import("./client/ClientFrame").then((m) => ({ default: m.ClientFrame })));
const ClientOverviewPage = lazy(() => import("./client/pages/OverviewPage").then((m) => ({ default: m.OverviewPage })));
const ClientOrdersPage = lazy(() => import("./client/pages/OrdersPage").then((m) => ({ default: m.OrdersPage })));
const ClientOrderPage = lazy(() => import("./client/pages/OrderPage").then((m) => ({ default: m.OrderPage })));
const ClientPayPage = lazy(() => import("./client/pages/PayPage").then((m) => ({ default: m.PayPage })));
const ClientPaymentReturnPage = lazy(() => import("./client/pages/PaymentReturnPage").then((m) => ({ default: m.PaymentReturnPage })));
const ClientPlaceOrderPage = lazy(() => import("./client/pages/PlaceOrderPage").then((m) => ({ default: m.PlaceOrderPage })));
const ClientNotificationsPage = lazy(() => import("./client/pages/NotificationsPage").then((m) => ({ default: m.NotificationsPage })));
const ClientAccountPage = lazy(() => import("./client/pages/AccountPage").then((m) => ({ default: m.AccountPage })));
const ClientTestToolsPage = lazy(() => import("./client/pages/TestToolsPage").then((m) => ({ default: m.TestToolsPage })));
const ClientNotFoundPage = lazy(() => import("./client/pages/ClientNotFoundPage").then((m) => ({ default: m.ClientNotFoundPage })));

const WarehouseFrame = lazy(() => import("./warehouse/WarehouseFrame").then((m) => ({ default: m.WarehouseFrame })));
const WarehouseOverviewPage = lazy(() => import("./warehouse/pages/OverviewPage").then((m) => ({ default: m.OverviewPage })));
const WarehouseMyOrdersPage = lazy(() => import("./warehouse/pages/MyOrdersPage").then((m) => ({ default: m.MyOrdersPage })));
const WarehouseAvailablePage = lazy(() => import("./warehouse/pages/AvailableOrdersPage").then((m) => ({ default: m.AvailableOrdersPage })));
const WarehousePickingTaskPage = lazy(() => import("./warehouse/pages/PickingTaskPage").then((m) => ({ default: m.PickingTaskPage })));
const WarehouseReadyForPickupPage = lazy(() => import("./warehouse/pages/ReadyForPickupPage").then((m) => ({ default: m.ReadyForPickupPage })));
const WarehousePackingPage = lazy(() => import("./warehouse/pages/PackingPage").then((m) => ({ default: m.PackingPage })));
const WarehouseReturnsPage = lazy(() => import("./warehouse/pages/ReturnsPage").then((m) => ({ default: m.ReturnsPage })));
const WarehouseCheckReturnPage = lazy(() => import("./warehouse/pages/CheckReturnPage").then((m) => ({ default: m.CheckReturnPage })));
const WarehouseNotificationsPage = lazy(() => import("./warehouse/pages/NotificationsPage").then((m) => ({ default: m.NotificationsPage })));
const WarehouseStockPage = lazy(() => import("./warehouse/pages/StockPage").then((m) => ({ default: m.StockPage })));
const WarehouseProductStockPage = lazy(() => import("./warehouse/pages/ProductStockPage").then((m) => ({ default: m.ProductStockPage })));
const WarehouseHistoryPage = lazy(() => import("./warehouse/pages/HistoryPage").then((m) => ({ default: m.HistoryPage })));
const WarehouseOrderPage = lazy(() => import("./warehouse/pages/OrderPage").then((m) => ({ default: m.OrderPage })));
const WarehouseScanLogPage = lazy(() => import("./warehouse/pages/ScanLogPage").then((m) => ({ default: m.ScanLogPage })));
const WarehouseTestToolsPage = lazy(() => import("./warehouse/pages/TestToolsPage").then((m) => ({ default: m.TestToolsPage })));
const WarehouseNotFoundPage = lazy(() => import("./warehouse/pages/WarehouseNotFoundPage").then((m) => ({ default: m.WarehouseNotFoundPage })));

const DeliveryFrame = lazy(() => import("./delivery/DeliveryFrame").then((m) => ({ default: m.DeliveryFrame })));
const DeliveryOverviewPage = lazy(() => import("./delivery/pages/OverviewPage").then((m) => ({ default: m.OverviewPage })));
const DeliveryCollectPage = lazy(() => import("./delivery/pages/CollectPage").then((m) => ({ default: m.CollectPage })));
const DeliveryDeliveriesPage = lazy(() => import("./delivery/pages/DeliveriesPage").then((m) => ({ default: m.DeliveriesPage })));
const DeliveryDeliveryPage = lazy(() => import("./delivery/pages/DeliveryPage").then((m) => ({ default: m.DeliveryPage })));
const DeliveryRecordOutcomePage = lazy(() => import("./delivery/pages/RecordOutcomePage").then((m) => ({ default: m.RecordOutcomePage })));
const DeliveryReturnsPage = lazy(() => import("./delivery/pages/ReturnsPage").then((m) => ({ default: m.ReturnsPage })));
const DeliveryHistoryPage = lazy(() => import("./delivery/pages/HistoryPage").then((m) => ({ default: m.HistoryPage })));
const DeliveryNotificationsPage = lazy(() => import("./delivery/pages/NotificationsPage").then((m) => ({ default: m.NotificationsPage })));
const DeliveryIntegrationsPage = lazy(() => import("./delivery/pages/IntegrationsPage").then((m) => ({ default: m.IntegrationsPage })));
const DeliveryTestToolsPage = lazy(() => import("./delivery/pages/TestToolsPage").then((m) => ({ default: m.TestToolsPage })));
const DeliveryNotFoundPage = lazy(() => import("./delivery/pages/DeliveryNotFoundPage").then((m) => ({ default: m.DeliveryNotFoundPage })));

const TITLES: Array<[RegExp, string]> = [
  [/^\/login/, "Log in - LMS"],
  [/^\/change-password/, "Change password - LMS"],
  [/^\/welcome/, "Welcome - LMS"],
  [/^\/client\/payment-return/, "Checking payment - LMS Client"],
  [/^\/client\/overview/, "Overview - LMS Client"],
  [/^\/client\/orders\/([^/]+)\/pay$/, "Pay for order $1 - LMS Client"],
  [/^\/client\/orders\/([^/]+)$/, "Order $1 - LMS Client"],
  [/^\/client\/orders/, "My orders - LMS Client"],
  [/^\/client\/place-order/, "Place an order - LMS Client"],
  [/^\/client\/notifications/, "Notifications - LMS Client"],
  [/^\/client\/account/, "Account settings - LMS Client"],
  [/^\/client\/test-tools/, "Test tools - LMS Client"],
  [/^\/warehouse\/overview/, "Overview - LMS Warehouse"],
  [/^\/warehouse\/tasks\/([^/]+)$/, "Picking task $1 - LMS Warehouse"],
  [/^\/warehouse\/tasks/, "My orders - LMS Warehouse"],
  [/^\/warehouse\/available/, "Available orders - LMS Warehouse"],
  [/^\/warehouse\/ready-for-pickup\/([^/]+)$/, "Packing and pickup of $1 - LMS Warehouse"],
  [/^\/warehouse\/ready-for-pickup/, "Ready for pickup - LMS Warehouse"],
  [/^\/warehouse\/returns\/([^/]+)$/, "Check return - LMS Warehouse"],
  [/^\/warehouse\/returns/, "Returns - LMS Warehouse"],
  [/^\/warehouse\/notifications/, "Notifications - LMS Warehouse"],
  [/^\/warehouse\/stock\/([^/]+)$/, "Stock of $1 - LMS Warehouse"],
  [/^\/warehouse\/stock/, "Stock - LMS Warehouse"],
  [/^\/warehouse\/history\/([^/]+)\/packing$/, "Packing and pickup of $1 - LMS Warehouse"],
  [/^\/warehouse\/history\/([^/]+)$/, "Order $1 - LMS Warehouse"],
  [/^\/warehouse\/history/, "All orders history - LMS Warehouse"],
  [/^\/warehouse\/scan-log/, "Scan log - LMS Warehouse"],
  [/^\/warehouse\/test-tools/, "Test tools - LMS Warehouse"],
  [/^\/delivery\/overview/, "Overview - LMS Delivery"],
  [/^\/delivery\/collect/, "Collect - LMS Delivery"],
  [/^\/delivery\/deliveries\/([^/]+)\/outcome$/, "Record outcome of order $1 - LMS Delivery"],
  [/^\/delivery\/deliveries\/([^/]+)$/, "Order $1 - LMS Delivery"],
  [/^\/delivery\/deliveries/, "My deliveries - LMS Delivery"],
  [/^\/delivery\/returns/, "Returns - LMS Delivery"],
  [/^\/delivery\/history/, "Attempt history - LMS Delivery"],
  [/^\/delivery\/notifications/, "Notifications - LMS Delivery"],
  [/^\/delivery\/integrations/, "Decisions and integrations - LMS Delivery"],
  [/^\/delivery\/test-tools/, "Test tools - LMS Delivery"],
];

/** Sets the browser tab title of each page and moves the keyboard to the top of a new page. */
function PageTitle() {
  const location = useLocation();
  useEffect(() => {
    const match = TITLES.map(([pattern, title]) => ({ found: pattern.exec(location.pathname), title })).find((m) => m.found);
    if (!match) document.title = location.pathname.startsWith("/client") ? "Page not found - LMS Client" : location.pathname.startsWith("/warehouse") ? "Page not found - LMS Warehouse" : location.pathname.startsWith("/delivery") ? "Page not found - LMS Delivery" : "LMS";
    else {
      const reference = match.found?.[1] ?? "";
      try {
        const decoded = decodeURIComponent(reference);
        const deliveryReference = /^(?:ORD|TEST)-[A-Z0-9-]{1,64}$/i.test(decoded);
        document.title = DELIVERY_LIVE && reference && !deliveryReference
          ? "LMS Delivery"
          : match.title.replace("$1", decoded);
      } catch {
        document.title = DELIVERY_LIVE ? "LMS Delivery" : "Order - LMS Client";
      }
    }
    window.scrollTo(0, 0);
  }, [location.pathname]);
  return null;
}

/** A role's pages need a session of that role whose own password is chosen (the current pages' shell). */
function RequireRole({ role, children }: { role: Role; children: ReactNode }) {
  useDbVersion();
  const session = db.session;
  if (!session) return <Navigate to={db.exitNotice ? `/login?notice=${db.exitNotice}` : "/login"} replace />;
  if (session.mustChangePassword) return <Navigate to="/change-password" replace />;
  if (session.role !== role) return <Navigate to="/welcome?notice=NOT_ALLOWED" replace />;
  return <>{children}</>;
}

const liveRoleHeading = {
  CLIENT: "Could not open the Client portal",
  DELIVERY_WORKER: "Could not open the Delivery workspace",
  WAREHOUSE_WORKER: "Could not open the Warehouse workspace",
};

function RequireLiveRole({ role, children }: { role: keyof typeof liveRoleHeading; children: ReactNode }) {
  const state = useLiveSessionState();
  const [concealed, setConcealed] = useState(true);
  const toast = useToast();
  const identity = state.status === "ready" ? state.session?.username : undefined;

  useEffect(() => {
    const unsubscribe = listenForLiveSessionChanges();
    let visibilityTurn = 0;
    const check = () => {
      const turn = ++visibilityTurn;
      if (document.hidden) {
        cancelLiveSessionCheck();
        flushSync(() => {
          setConcealed(true);
          toast.clear();
        });
        return;
      }
      void refreshLiveSession(role).then(() => {
        if (turn === visibilityTurn && !document.hidden) setConcealed(false);
      });
    };
    const hide = () => {
      visibilityTurn += 1;
      flushSync(() => {
        hideLiveClient();
        setConcealed(true);
        toast.clear();
      });
    };
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) check();
    };

    if (!document.hidden) check();
    document.addEventListener("visibilitychange", check);
    window.addEventListener("pagehide", hide);
    window.addEventListener("pageshow", restore);
    return () => {
      visibilityTurn += 1;
      cancelLiveSessionCheck();
      unsubscribe();
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", restore);
    };
  }, [role, toast]);

  useEffect(() => {
    if (!identity) toast.clear();
  }, [identity, toast]);

  if (state.status === "error") {
    return (
      <main className="space-y-4 px-8 py-10">
        <h1 className="text-page-title font-bold">{liveRoleHeading[role]}</h1>
        <p role="alert">{state.message}</p>
        <Button level="main" onClick={async () => {
          await refreshLiveSession(role);
          if (!document.hidden) setConcealed(false);
        }}>Try again</Button>
      </main>
    );
  }
  if (state.status !== "ready" || !state.session) return loading;
  return <div key={identity} className={role === "DELIVERY_WORKER" ? "delivery-live-frame" : undefined} hidden={concealed}>{children}</div>;
}

function ClientAccess({ children }: { children: ReactNode }) {
  return LMS_LIVE ? <RequireLiveRole role="CLIENT">{children}</RequireLiveRole> : <RequireRole role="CLIENT">{children}</RequireRole>;
}

function DeliveryAccess({ children }: { children: ReactNode }) {
  return DELIVERY_LIVE
    ? <RequireLiveRole role="DELIVERY_WORKER">{children}</RequireLiveRole>
    : <RequireRole role="DELIVERY_WORKER">{children}</RequireRole>;
}

function WarehouseAccess({ children }: { children: ReactNode }) {
  return WAREHOUSE_LIVE
    ? <RequireLiveRole role="WAREHOUSE_WORKER">{children}</RequireLiveRole>
    : <RequireRole role="WAREHOUSE_WORKER">{children}</RequireRole>;
}

function LiveSharedPage({ address }: { address: string }) {
  useEffect(() => leaveLiveClient(address), [address]);
  return null;
}

function Home() {
  useDbVersion();
  const liveStart = {
    CLIENT: "/client/overview",
    DELIVERY_WORKER: "/delivery/overview",
    WAREHOUSE_WORKER: "/warehouse/overview",
  };
  const role = WAREHOUSE_LIVE ? "WAREHOUSE_WORKER" : DELIVERY_LIVE ? "DELIVERY_WORKER" : "CLIENT";
  return <Navigate to={LMS_LIVE ? liveStart[role] : startPageOf(db.session)} replace />;
}

const loading = <p className="px-8 py-10 text-ink-muted">Loading the page…</p>;

export function App() {
  return (
    <HashRouter>
      <ToastProvider>
        <PageTitle />
        <Suspense fallback={loading}>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/login" element={LMS_LIVE ? <LiveSharedPage address={LIVE_LOGIN_PAGE} /> : <LoginPage />} />
            <Route path="/change-password" element={LMS_LIVE ? <LiveSharedPage address={LIVE_PASSWORD_PAGE} /> : <ChangePasswordPage />} />
            <Route path="/welcome" element={LMS_LIVE ? <LiveSharedPage address={LIVE_WELCOME_PAGE} /> : <WelcomePage />} />
            {!DELIVERY_LIVE && !WAREHOUSE_LIVE && <Route
              path="/client"
              element={
                <ClientAccess>
                  <ClientFrame />
                </ClientAccess>
              }
            >
              <Route index element={<Navigate to="/client/overview" replace />} />
              <Route path="overview" element={<ClientOverviewPage />} />
              <Route path="orders" element={<ClientOrdersPage />} />
              <Route path="orders/:reference" element={<ClientOrderPage />} />
              <Route path="orders/:reference/pay" element={<ClientPayPage />} />
              <Route path="payment-return" element={<ClientPaymentReturnPage />} />
              <Route path="place-order" element={<ClientPlaceOrderPage />} />
              <Route path="notifications" element={<ClientNotificationsPage />} />
              <Route path="account" element={<ClientAccountPage />} />
              <Route path="test-tools" element={!LMS_LIVE && db.testModeIsEnabled ? <ClientTestToolsPage /> : <ClientNotFoundPage />} />
              <Route path="*" element={<ClientNotFoundPage />} />
            </Route>}
            {(!LMS_LIVE || WAREHOUSE_LIVE) && (
                <Route
                  path="/warehouse"
                  element={
                    <WarehouseAccess>
                      <WarehouseFrame />
                    </WarehouseAccess>
                  }
                >
                  <Route index element={<Navigate to="/warehouse/overview" replace />} />
                  <Route path="overview" element={<WarehouseOverviewPage />} />
                  <Route path="tasks" element={<WarehouseMyOrdersPage />} />
                  <Route path="tasks/:reference" element={<WarehousePickingTaskPage />} />
                  <Route path="available" element={<WarehouseAvailablePage />} />
                  <Route path="ready-for-pickup" element={<WarehouseReadyForPickupPage />} />
                  <Route path="ready-for-pickup/:reference" element={<WarehousePackingPage from="ready" />} />
                  <Route path="pickup-lists/*" element={<Navigate to="/warehouse/ready-for-pickup" replace />} />
                  <Route path="returns" element={<WarehouseReturnsPage />} />
                  <Route path="returns/:id" element={<WarehouseCheckReturnPage />} />
                  <Route path="notifications" element={<WarehouseNotificationsPage />} />
                  <Route path="stock" element={<WarehouseStockPage />} />
                  <Route path="stock/:sku" element={<WarehouseProductStockPage />} />
                  <Route path="history" element={<WarehouseHistoryPage />} />
                  <Route path="history/:reference" element={<WarehouseOrderPage />} />
                  <Route path="history/:reference/packing" element={<WarehousePackingPage from="history" />} />
                  <Route path="scan-log" element={<WarehouseScanLogPage />} />
                  <Route path="test-tools" element={!WAREHOUSE_LIVE && db.testModeIsEnabled ? <WarehouseTestToolsPage /> : <WarehouseNotFoundPage />} />
                  <Route path="*" element={<WarehouseNotFoundPage />} />
                </Route>
            )}
            {(!LMS_LIVE || DELIVERY_LIVE) && (
                <Route
                  path="/delivery"
                  element={
                    <DeliveryAccess>
                      <DeliveryFrame />
                    </DeliveryAccess>
                  }
                >
                  <Route index element={<Navigate to="/delivery/overview" replace />} />
                  <Route path="overview" element={<DeliveryOverviewPage />} />
                  <Route path="collect" element={<DeliveryCollectPage />} />
                  <Route path="pickup/*" element={<Navigate to="/delivery/collect" replace />} />
                  <Route path="deliveries" element={<DeliveryDeliveriesPage />} />
                  <Route path="deliveries/:reference" element={<DeliveryDeliveryPage />} />
                  <Route path="deliveries/:reference/outcome" element={<DeliveryRecordOutcomePage />} />
                  <Route path="returns" element={<DeliveryReturnsPage />} />
                  <Route path="history" element={<DeliveryHistoryPage />} />
                  <Route path="notifications" element={<DeliveryNotificationsPage />} />
                  <Route path="integrations" element={<DeliveryIntegrationsPage />} />
                  <Route path="test-tools" element={!DELIVERY_LIVE && db.testModeIsEnabled ? <DeliveryTestToolsPage /> : <DeliveryNotFoundPage />} />
                  <Route path="*" element={<DeliveryNotFoundPage />} />
                </Route>
            )}
            <Route path="*" element={LMS_LIVE ? <LiveSharedPage address={ACCESS_DENIED_PAGE} /> : <Home />} />
          </Routes>
        </Suspense>
      </ToastProvider>
    </HashRouter>
  );
}
