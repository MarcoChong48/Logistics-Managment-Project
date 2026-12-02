import { useSyncExternalStore } from "react";
import { db, useDbVersion } from "../sample/store";
import type { Role } from "../sample/types";
import { clearPendingCheckout } from "../client/lib/pendingCheckout";
import { ApiError, requestJson, subscribeToApiResponses } from "./api/http";
import { LIVE_LOGIN_PAGE, LIVE_PASSWORD_PAGE, LIVE_WELCOME_PAGE, LMS_LIVE } from "./liveMode";
import { fail, ok, type ActionResult } from "./lib/result";
import { IDLE_TIMEOUT_MINUTES, restartSessionTimer, stopSessionTimer } from "./session";

const SESSION_ENDPOINT = "/api/shared/session";
const LOGOUT_ENDPOINT = "/api/shared/logout";
const ENDED_LOGIN_PAGE = LIVE_LOGIN_PAGE + "?sharedLoginUserNotice=SESSION_ENDED";
export const ACCESS_DENIED_PAGE = LIVE_WELCOME_PAGE + "?sharedShowWelcomeNotice=ACCESS_DENIED";

export interface ClientSession {
  username: string;
  userID: string | null;
  role: Role;
  mustChangePassword: boolean;
  idleTimeoutSeconds: number;
  testModeIsEnabled: boolean;
}

interface SessionResponse {
  sharedViewSessionIsLoggedIn: boolean;
  username: string | null;
  userID: number | string | null;
  role: Role | null;
  mustChangePassword: boolean | null;
  sharedViewSessionIdleTimeoutSeconds: number;
  sharedViewSessionTestModeIsEnabled: boolean;
}

type SessionState =
  | { status: "checking" }
  | { status: "ready"; session: ClientSession | null }
  | { status: "error"; message: string };

const roles = new Set<Role>(["CLIENT", "ADMIN", "WAREHOUSE_WORKER", "DELIVERY_WORKER"]);
const listeners = new Set<() => void>();
let state: SessionState = { status: "checking" };
let check: Promise<void> | undefined;
let checkController: AbortController | undefined;
let generation = 0;
let leaving = false;
let channel: BroadcastChannel | undefined;

function setState(next: SessionState) {
  state = next;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function useLiveSessionState() {
  return useSyncExternalStore(subscribe, () => state);
}

export function readLiveSession(): ClientSession | null {
  return state.status === "ready" ? state.session : null;
}

export function useClientSession(): ClientSession | null {
  const liveState = useLiveSessionState();
  useDbVersion();

  if (LMS_LIVE) return liveState.status === "ready" ? liveState.session : null;
  const sample = db.session;
  return sample ? {
    username: sample.username,
    userID: String(sample.userID),
    role: sample.role,
    mustChangePassword: sample.mustChangePassword,
    idleTimeoutSeconds: IDLE_TIMEOUT_MINUTES * 60,
    testModeIsEnabled: db.testModeIsEnabled,
  } : null;
}

export function cancelLiveSessionCheck() {
  generation += 1;
  checkController?.abort();
  checkController = undefined;
  check = undefined;
}

function clearLiveSession() {
  cancelLiveSessionCheck();
  stopSessionTimer();
  setState({ status: "checking" });
}

export function hideLiveClient() {
  clearLiveSession();
}

export function leaveLiveClient(address: string) {
  if (leaving) return;
  leaving = true;
  clearLiveSession();
  window.location.replace(address);
}

export function handleLiveAccessError(result: { status?: number; code?: string }): boolean {
  if (!LMS_LIVE) return false;
  if (result.status === 401) leaveLiveClient(ENDED_LOGIN_PAGE);
  else if (result.code === "SHARED_PASSWORD_CHANGE_REQUIRED") leaveLiveClient(LIVE_PASSWORD_PAGE);
  else if (result.code === "SHARED_ACCESS_DENIED") leaveLiveClient(ACCESS_DENIED_PAGE);
  else return false;
  return true;
}

function parseSession(text: string): unknown {
  return JSON.parse(text, (key: string, value: unknown, context?: { source?: string }) =>
    key === "userID" && typeof value === "number" && !Number.isSafeInteger(value)
      ? context?.source ?? null
      : value,
  );
}

function toSession(answer: SessionResponse): ClientSession | null {
  if (answer?.sharedViewSessionIsLoggedIn === false) return null;
  if (answer?.sharedViewSessionIsLoggedIn !== true || typeof answer.username !== "string" ||
      !answer.username || !answer.role || !roles.has(answer.role) ||
      typeof answer.mustChangePassword !== "boolean" ||
      !Number.isSafeInteger(answer.sharedViewSessionIdleTimeoutSeconds) ||
      answer.sharedViewSessionIdleTimeoutSeconds <= 0 ||
      typeof answer.sharedViewSessionTestModeIsEnabled !== "boolean") {
    throw new ApiError("The server returned an unreadable session. Try again.", 0, "INVALID_RESPONSE");
  }
  const rawUserID = answer.userID;
  const userID = typeof rawUserID === "number" && Number.isSafeInteger(rawUserID)
    ? String(rawUserID)
    : typeof rawUserID === "string" && /^[1-9][0-9]*$/.test(rawUserID) ? rawUserID : null;
  return {
    username: answer.username,
    userID,
    role: answer.role,
    mustChangePassword: answer.mustChangePassword,
    idleTimeoutSeconds: answer.sharedViewSessionIdleTimeoutSeconds,
    testModeIsEnabled: answer.sharedViewSessionTestModeIsEnabled,
  };
}

export function refreshLiveSession(requiredRole: Role = "CLIENT"): Promise<void> {
  if (leaving) return Promise.resolve();
  if (check) return check;
  const started = generation;
  const expected = readLiveSession();
  checkController = new AbortController();
  check = requestJson<SessionResponse>("GET", SESSION_ENDPOINT, { parse: parseSession, signal: checkController.signal })
    .then((answer) => {
      if (generation !== started) return;
      const session = toSession(answer);
      if (!session) {
        leaveLiveClient(ENDED_LOGIN_PAGE);
      } else if (session.mustChangePassword) {
        leaveLiveClient(LIVE_PASSWORD_PAGE);
      } else if (session.role !== requiredRole) {
        leaveLiveClient(ACCESS_DENIED_PAGE);
      } else if (expected && (session.username !== expected.username || session.userID !== expected.userID)) {
        leaveLiveClient(ENDED_LOGIN_PAGE);
      } else {
        setState({ status: "ready", session });
        restartSessionTimer(session.idleTimeoutSeconds);
      }
    })
    .catch((error: unknown) => {
      if (generation !== started || (error instanceof ApiError && handleLiveAccessError(error))) return;
      setState({ status: "error", message: error instanceof ApiError ? error.message : "Could not verify your session. Try again." });
    })
    .finally(() => {
      if (generation === started) {
        check = undefined;
        checkController = undefined;
      }
    });
  return check;
}

export function listenForLiveSessionChanges() {
  const unsubscribe = subscribeToApiResponses(({ path }) => {
    const session = readLiveSession();
    if (session && path !== LOGOUT_ENDPOINT) restartSessionTimer(session.idleTimeoutSeconds);
  });
  if ("BroadcastChannel" in window) {
    channel = new BroadcastChannel("lms-client-session");
    channel.onmessage = ({ data }) => {
      if (data !== "signed-out") return;
      clearPendingCheckout();
      leaveLiveClient(ENDED_LOGIN_PAGE);
    };
  }
  return () => {
    unsubscribe();
    channel?.close();
    channel = undefined;
  };
}

export async function logoutLiveClient(reason: "IDLE" | "LOGGED_OUT"): Promise<ActionResult> {
  try {
    await requestJson("POST", LOGOUT_ENDPOINT);
  } catch (error) {
    if (reason !== "IDLE" && !(error instanceof ApiError && error.status === 401)) {
      return fail(error instanceof ApiError ? error.message : "Could not log out. Try again.");
    }
  }
  clearPendingCheckout();
  channel?.postMessage("signed-out");
  leaveLiveClient(LIVE_LOGIN_PAGE + "?sharedLoginUserNotice=" + reason);
  return ok("You are logged out.");
}

export async function extendLiveClientSession(): Promise<ActionResult> {
  try {
    await requestJson("POST", SESSION_ENDPOINT + "/extend");
    const session = readLiveSession();
    if (session) restartSessionTimer(session.idleTimeoutSeconds);
    return ok("Your session continues.");
  } catch (error) {
    if (error instanceof ApiError) {
      handleLiveAccessError(error);
      return fail(error.message, { status: error.status, code: error.code });
    }
    return fail("Could not extend your session. Try again.");
  }
}
