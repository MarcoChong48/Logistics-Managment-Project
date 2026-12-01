// Log in, log out, "Stay logged in" and Change password of the stand-in API, shared by every role of this app.
// Copied from AdminWebApp/src/api/actions.ts (same rules, words and security log rows); the only change is
// where a person goes after log in (shared/roles.ts). Live endpoints: POST /api/shared/login,
// /api/shared/logout, /api/shared/session/extend, /api/shared/change-password (see the migration file).

import { commit, db, nextID, respond } from "../sample/store";
import type { SecurityLogRow, User } from "../sample/types";
import { restartSessionTimer, stopSessionTimer } from "./session";
import { now } from "./lib/clock";
import { TIME } from "./lib/format";
import { fail, ok, type ActionResult } from "./lib/result";
import { startPageOf } from "./roles";

export function security(username: string, eventType: string, result: SecurityLogRow["result"], details: string | null = null, isTest = false) {
  db.securityLog.push({
    securityLogID: nextID("security"),
    time: now(),
    username,
    eventType,
    result,
    ipAddress: "203.0.113.150",
    details,
    userAgent: navigator.userAgent,
    isTest,
  });
}

/** Runs an action like a request: changes the store, restarts the session timer, answers after a short wait. */
export function request<T>(work: () => ActionResult<T>, delayMs = 280): Promise<ActionResult<T>> {
  const result = work();
  commit();
  if (db.session) restartSessionTimer();
  return respond(result, delayMs);
}

const userByName = (name: string) => db.users.find((u) => u.username.toLowerCase() === name.trim().toLowerCase()) ?? null;
export const sessionUser = (): User | null => (db.session ? (db.users.find((u) => u.userID === db.session!.userID) ?? null) : null);

function lockMinutesLeft(u: User): number | null {
  if (!u.lockUntil || u.lockUntil <= now()) return null;
  return Math.max(1, Math.ceil((u.lockUntil - now()) / TIME.MINUTE));
}

export interface LoginAnswer {
  /** The hash address of the person's next page. */
  next: string;
}

export function login(username: string, password: string): Promise<ActionResult<LoginAnswer>> {
  return request(() => {
    if (!username.trim() || !password) return fail("Type your username and your password.", { field: !username.trim() ? "username" : "password" });
    const u = userByName(username);
    if (!u) {
      security(username.trim(), "LOGIN_FAILURE", "FAILURE", "unknown username");
      return fail("The username or the password is wrong.");
    }
    if (u.accountStatus === "BANNED") {
      security(u.username, "LOGIN_FAILURE", "REJECTED", "account is banned");
      return fail("This account is banned. Please contact an Admin.");
    }
    if (u.accountStatus === "INACTIVE") {
      security(u.username, "LOGIN_FAILURE", "REJECTED", "account is deactivated");
      return fail("This account is deactivated. Please contact an Admin.");
    }
    if (u.accountStatus === "LOCKED") {
      security(u.username, "LOGIN_FAILURE", "REJECTED", "account is locked (old status)");
      return fail("This account is locked. Please contact an Admin.");
    }
    const minutes = lockMinutesLeft(u);
    if (minutes !== null) {
      security(u.username, "LOGIN_FAILURE", "REJECTED", "account is locked");
      return fail(`This account is locked after 5 wrong passwords. Try again in ${minutes} ${minutes === 1 ? "minute" : "minutes"}, or ask an Admin to unlock it.`);
    }
    const usesTemporary = u.mustChangePassword && u.temporaryPassword !== null;
    const expected = usesTemporary ? u.temporaryPassword : u.password;
    if (password !== expected) {
      u.failedLoginCount += 1;
      security(u.username, "LOGIN_FAILURE", "FAILURE", "wrong password");
      if (u.failedLoginCount >= 5) {
        u.lockUntil = now() + 15 * TIME.MINUTE;
        security(u.username, "ACCOUNT_LOCKED", "FAILURE", "5 wrong passwords");
        return fail("Too many wrong passwords. This account is locked for 15 minutes.");
      }
      return fail("The username or the password is wrong.");
    }
    if (usesTemporary && u.temporaryPasswordExpiryTime !== null && u.temporaryPasswordExpiryTime < now()) {
      security(u.username, "LOGIN_FAILURE", "REJECTED", "temporary password expired");
      return fail("This temporary password has run out. Please ask an Admin for a new one.");
    }
    u.failedLoginCount = 0;
    u.lockUntil = null;
    u.lastLoginTime = now();
    db.session = { userID: u.userID, username: u.username, role: u.role, mustChangePassword: u.mustChangePassword, loginTime: now() };
    db.exitNotice = null;
    security(u.username, "LOGIN_SUCCESS", "SUCCESS");
    restartSessionTimer();
    return ok("Logged in.", { next: startPageOf(db.session) });
  }, 420);
}

export function logout(reason: "LOGGED_OUT" | "IDLE" = "LOGGED_OUT"): Promise<ActionResult> {
  const result = (() => {
    if (db.session) security(db.session.username, reason === "IDLE" ? "SESSION_REVOKED" : "LOGOUT", "SUCCESS", reason === "IDLE" ? "idle timeout" : null);
    db.session = null;
    db.exitNotice = reason;
    stopSessionTimer();
    return ok("You are logged out.");
  })();
  commit();
  return respond(result, 120);
}

export function extendSession(): Promise<ActionResult> {
  return request(() => (db.session ? ok("Your session continues.") : fail("Your session has ended. Please log in again.")), 160);
}

export function passwordRuleProblem(password: string): string | null {
  const bytes = new TextEncoder().encode(password).length;
  if (password.length < 8) return "Use at least 8 characters.";
  if (password.length > 72) return "Use at most 72 characters.";
  if (bytes > 72) return "Use fewer characters. The password can use at most 72 bytes.";
  if (!/[A-Z]/.test(password)) return "Use at least one capital letter from A to Z.";
  if (!/[a-z]/.test(password)) return "Use at least one small letter from a to z.";
  if (!/[0-9]/.test(password)) return "Use at least one number from 0 to 9.";
  return null;
}

export function changePassword(current: string, next: string, repeat: string): Promise<ActionResult> {
  return request(() => {
    const u = sessionUser();
    if (!u || !db.session) return fail("Your session ended, so your new password was not saved. Please log in again.", { field: "session" });
    const usesTemporary = u.mustChangePassword && u.temporaryPassword !== null;
    const expected = usesTemporary ? u.temporaryPassword : u.password;
    if (current !== expected) return fail(usesTemporary ? "The temporary password is wrong." : "The current password is wrong.", { field: "current" });
    const problem = passwordRuleProblem(next);
    if (problem) return fail(problem, { field: "new" });
    if (next !== repeat) return fail("The two new passwords are not the same.", { field: "confirm" });
    if (next === current) return fail("The new password must be different from the current one.", { field: "new" });
    u.password = next;
    u.temporaryPassword = null;
    u.temporaryPasswordExpiryTime = null;
    u.mustChangePassword = false;
    security(u.username, "PASSWORD_CHANGED", "SUCCESS");
    db.session = null;
    db.exitNotice = "PASSWORD_CHANGED";
    stopSessionTimer();
    return ok("Password changed. Please log in with your new password.");
  }, 600);
}
