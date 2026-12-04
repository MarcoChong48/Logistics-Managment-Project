// The frame of every page after log in (MASTER Section 10), shared by the Client, Warehouse and Delivery roles:
// the evergreen side menu (fixed from 1024 px, a drawer below), the top bar with the session timer, an
// optional block at the foot of the menu, and the window "Session ending soon". Copied from
// AdminWebApp/src/components/Frame.tsx; the role passes its wordmark, menu groups and counters.

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router";
import { Clock, LogOut, Menu, X } from "lucide-react";
import { db } from "../../sample/store";
import { extendSession, logout } from "../auth";
import { IDLE_TIMEOUT_MINUTES, restartSessionTimer, useSessionDeadline } from "../session";
import { changePasswordLink, LMS_LIVE } from "../liveMode";
import { extendLiveClientSession, logoutLiveClient, useClientSession } from "../liveSession";
import { useToast } from "./Toast";
import { Button, Flag } from "./ui";
import { Dialog } from "./Dialog";
import { cn } from "../lib/cn";
import { useDesktopFrame } from "../lib/useMediaQuery";

export interface MenuEntry {
  to: string;
  label: string;
  icon: ReactNode;
  /** Only on the entries of the role's "Work to do" group (MASTER 10.1). */
  counter?: number;
  /** How a screen reader hears the counter, for example "My orders, 2 need you". */
  counterLabel?: string;
}

export interface MenuGroup {
  label: string | null;
  entries: MenuEntry[];
}

/** The small route mark beside the name: three stops on a line, the last one apricot. */
export function RouteMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={className}>
      <rect width="32" height="32" rx="9" fill="#21504a" />
      <path d="M7.5 20h17" stroke="#a9c2bb" strokeWidth="2" strokeLinecap="round" />
      <circle cx="7.5" cy="20" r="3" fill="#f3ece0" />
      <circle cx="16" cy="20" r="3" fill="#f3ece0" />
      <circle cx="24.5" cy="20" r="3.6" fill="#f0b47a" />
      <path d="M16 10.5v5.5" stroke="#f0b47a" strokeWidth="2" strokeLinecap="round" />
      <circle cx="16" cy="9.5" r="2.4" fill="#f3ece0" />
    </svg>
  );
}

function SideMenu({ navLabel, groups, foot, onNavigate }: { navLabel: string; groups: MenuGroup[]; foot?: ReactNode; onNavigate?: () => void }) {
  return (
    <>
      <nav aria-label={navLabel} className="px-3">
        {groups.map((group) => (
          <div key={group.label ?? "start"} className={group.label ? "mt-5" : ""}>
            {group.label && <p className="px-3 pb-1.5 text-flag font-[650] text-menu-label">{group.label}</p>}
            <ul className="space-y-0.5">
              {group.entries.map((entry) => {
                const count = entry.counter ?? 0;
                return (
                  <li key={entry.to}>
                    <NavLink
                      to={entry.to}
                      onClick={onNavigate}
                      aria-label={count > 0 ? (entry.counterLabel ?? `${entry.label}, ${count} waiting`) : undefined}
                      className={({ isActive }) =>
                        cn(
                          "relative flex min-h-10 items-center gap-3 rounded-control px-3 text-body transition-colors duration-[120ms] pointer-coarse:min-h-11",
                          isActive ? "bg-evergreen-active font-semibold text-cream" : "font-medium text-cream/90 hover:bg-evergreen-hover hover:text-cream",
                        )
                      }
                    >
                      {({ isActive }) => (
                        <>
                          {isActive && <span aria-hidden="true" className="absolute inset-y-2 left-0 w-[3px] rounded-full bg-apricot" />}
                          {entry.icon}
                          <span className="min-w-0 flex-1">{entry.label}</span>
                          {count > 0 && (
                            <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-apricot px-1.5 text-small font-bold tabular text-ink">{count > 99 ? "99+" : count}</span>
                          )}
                        </>
                      )}
                    </NavLink>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
      {foot}
    </>
  );
}

function Brand({ wordmark, className }: { wordmark: string; className?: string }) {
  return (
    <div className={cn("flex items-center gap-2.5", className)}>
      <RouteMark className="size-8 shrink-0" />
      <span translate="no" className="text-[17px] font-bold leading-6 text-cream">
        {wordmark}
      </span>
    </div>
  );
}

function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

/** Calm while there is time ("14 min"), exact in the last two minutes ("1:52"). */
function formatSessionLeft(ms: number): string {
  if (ms > 120_000) return `${Math.ceil(ms / 60_000)} min`;
  return formatCountdown(ms);
}

export interface RoleFrameProps {
  wordmark: string;
  /** The name of the menu landmark, for example "Client pages". */
  navLabel: string;
  groups: MenuGroup[];
  /** An optional block at the foot of the menu (the Today block of a staff role). */
  foot?: ReactNode;
}

export function RoleFrame({ wordmark, navLabel, groups, foot }: RoleFrameProps) {
  const desktop = useDesktopFrame();
  const navigate = useNavigate();
  const location = useLocation();
  const deadline = useSessionDeadline();
  const [clock, setClock] = useState(() => Date.now());
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [warning, setWarning] = useState(false);
  const warnedFor = useRef(0);
  const drawerRef = useRef<HTMLDialogElement>(null);
  const session = useClientSession();
  const username = session?.username ?? "";
  const full = (session?.idleTimeoutSeconds ?? IDLE_TIMEOUT_MINUTES * 60) * 1000;
  const logoutInProgress = useRef(false);
  const toast = useToast();

  useEffect(() => {
    if (!LMS_LIVE) restartSessionTimer();
    setDrawerOpen(false);
  }, [location.pathname, location.search]);

  useEffect(() => {
    const timer = window.setInterval(() => setClock(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, []);

  const remaining = Math.min(full, deadline ? deadline - clock : full);

  useEffect(() => {
    if (!deadline) return;
    if (remaining <= 0) {
      setWarning(false);
      if (!logoutInProgress.current) {
        logoutInProgress.current = true;
        if (LMS_LIVE) void logoutLiveClient("IDLE");
        else void logout("IDLE").then(() => navigate("/login?notice=IDLE", { replace: true }));
      }
      return;
    }
    if (remaining <= 120_000 && warnedFor.current !== deadline && !document.querySelector("dialog[open]:modal")) {
      warnedFor.current = deadline;
      setWarning(true);
    }
    if (remaining > 120_000 && warning) setWarning(false);
  }, [remaining, deadline, navigate, warning]);

  useEffect(() => {
    const drawer = drawerRef.current;
    if (!drawer) return;
    if (drawerOpen && !drawer.open) drawer.showModal();
    if (!drawerOpen && drawer.open) drawer.close();
  }, [drawerOpen]);

  const doLogout = async () => {
    if (logoutInProgress.current) return;
    logoutInProgress.current = true;
    if (LMS_LIVE) {
      const answer = await logoutLiveClient("LOGGED_OUT");
      if (!answer.ok) {
        logoutInProgress.current = false;
        setWarning(false);
        toast.show("error", answer.message);
      }
    } else {
      await logout("LOGGED_OUT");
      navigate("/login?notice=LOGGED_OUT", { replace: true });
    }
  };

  const skip = (event: React.MouseEvent) => {
    event.preventDefault();
    document.getElementById("main")?.focus();
  };

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[256px_minmax(0,1fr)]">
      <a
        href="#main"
        onClick={skip}
        className="fixed left-3 top-3 z-[80] -translate-y-24 rounded-control bg-teal px-4 py-2.5 font-semibold text-white shadow-raised focus-visible:translate-y-0"
      >
        Skip to main content
      </a>

      {desktop && (
        <aside className="on-evergreen relative z-40 bg-evergreen">
          <div className="sticky top-0 flex h-dvh flex-col overflow-y-auto overscroll-contain">
            <Brand wordmark={wordmark} className="px-6 pb-5 pt-5" />
            <SideMenu navLabel={navLabel} groups={groups} foot={foot} />
          </div>
        </aside>
      )}

      {!desktop && (
        <dialog
          ref={drawerRef}
          aria-label={navLabel}
          onCancel={(event) => {
            event.preventDefault();
            setDrawerOpen(false);
          }}
          onClose={() => setDrawerOpen(false)}
          className="on-evergreen lms-drawer-in m-0 h-dvh max-h-none w-[min(320px,88vw)] max-w-none overflow-y-auto overscroll-contain bg-evergreen p-0 text-cream backdrop:bg-[rgb(23_32_30/0.45)]"
        >
          <div className="flex min-h-full flex-col">
            <div className="flex items-center justify-between gap-2 px-4 pb-4 pt-4">
              <Brand wordmark={wordmark} className="whitespace-nowrap" />
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="inline-flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-control border border-white/25 px-2.5 text-label font-semibold text-cream hover:bg-evergreen-hover"
              >
                <X aria-hidden="true" className="size-4" />
                Close menu
              </button>
            </div>
            <SideMenu navLabel={navLabel} groups={groups} foot={foot} onNavigate={() => setDrawerOpen(false)} />
            <div className="mt-auto border-t border-white/15 px-6 py-4">
              <p className="text-small text-menu-label">Logged in as</p>
              <p className="font-semibold text-cream">{username}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Link to={changePasswordLink()} reloadDocument={LMS_LIVE} className="inline-flex min-h-11 items-center rounded-control border border-white/25 px-3 text-label font-semibold text-cream hover:bg-evergreen-hover">
                  Change password
                </Link>
                <button type="button" onClick={doLogout} className="inline-flex min-h-11 items-center gap-1.5 rounded-control bg-cream px-3 text-label font-semibold text-evergreen hover:bg-white">
                  <LogOut aria-hidden="true" className="size-4" />
                  Log out
                </button>
              </div>
            </div>
          </div>
        </dialog>
      )}

      <div className="min-w-0">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-1 border-b border-line bg-paper/95 px-2 backdrop-blur-sm min-[350px]:gap-1.5 min-[350px]:px-2.5 min-[390px]:gap-2 min-[390px]:px-3 sm:gap-3 sm:px-6 lg:h-[60px] lg:gap-4 lg:px-8">
          {!desktop && (
            <Button small onClick={() => setDrawerOpen(true)} icon={<Menu aria-hidden="true" className="size-4 shrink-0" />} aria-haspopup="dialog" className="whitespace-nowrap max-[389px]:gap-1.5 max-[389px]:px-2">
              Menu
            </Button>
          )}
          {(LMS_LIVE ? session?.testModeIsEnabled : db.testModeIsEnabled) && <Flag family="waiting">Test mode</Flag>}
          <span className="flex-1" />
          <span
            role="timer"
            aria-label={`Session ends in ${formatSessionLeft(remaining)}`}
            className={cn(
              "inline-flex shrink-0 items-center gap-1.5 rounded-full text-label tabular",
              remaining <= 120_000 ? "bg-apricot-tint px-1.5 py-1 font-semibold text-terracotta min-[390px]:px-2.5" : "text-ink-muted",
            )}
          >
            <Clock aria-hidden="true" className="hidden size-4 min-[350px]:block" />
            <span className="hidden md:inline">Session ends in</span>
            <span aria-hidden="true">{formatSessionLeft(remaining)}</span>
          </span>
          {desktop && (
            <>
              <span className="flex items-center gap-2">
                <span aria-hidden="true" className="grid size-8 place-items-center rounded-full bg-teal-tint text-small font-bold uppercase text-teal-hover">
                  {username.slice(0, 2)}
                </span>
                <span className="text-label font-semibold">{username}</span>
              </span>
              <Link to={changePasswordLink()} reloadDocument={LMS_LIVE} className="text-label font-semibold text-teal hover:text-teal-hover hover:underline">
                Change password
              </Link>
            </>
          )}
          <Button small onClick={doLogout} icon={<LogOut aria-hidden="true" className="size-4 shrink-0" />} className="whitespace-nowrap max-[389px]:gap-1.5 max-[389px]:px-2">
            Log out
          </Button>
        </header>
        <main id="main" tabIndex={-1} className="w-full max-w-[1400px] px-4 pb-16 pt-6 sm:px-6 lg:px-8 lg:pt-8">
          <Outlet />
        </main>
      </div>

      {warning && (
        <Dialog
          title="Session ending soon"
          onClose={() => setWarning(false)}
          footer={
            <>
              <Button onClick={doLogout}>Log out</Button>
              <Button
                level="main"
                onClick={async () => {
                  setWarning(false);
                  if (LMS_LIVE) {
                    const answer = await extendLiveClientSession();
                    if (!answer.ok && answer.status !== 401) toast.show("error", answer.message);
                  } else await extendSession();
                }}
              >
                Stay logged in
              </Button>
            </>
          }
        >
          <p>
            Your session ends in <strong className="tabular">{formatCountdown(remaining)}</strong> because nothing was sent for a while. Choose “Stay logged in” to keep working.
          </p>
        </Dialog>
      )}
    </div>
  );
}
