// The shared Log in page (copied from AdminWebApp/src/pages/LoginPage.tsx). In test mode it lists the sample
// accounts of the three roles of this app (MASTER 19.5), each with what it shows and a "Fill in" button.

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Navigate, useNavigate, useSearchParams } from "react-router";
import { AuthLayout } from "./AuthLayout";
import { Button, MessagePlace, type MessageKind } from "../components/ui";
import { PasswordInput, TextField } from "../components/form";
import { login } from "../auth";
import { db } from "../../sample/store";
import { SAMPLE_PASSWORD } from "../../sample/seed";
import { startPageOf } from "../roles";

export const LOGIN_NOTICES: Record<string, string> = {
  LOGGED_OUT: "You are logged out.",
  IDLE: "You were logged out because you were inactive.",
  SESSION_ENDED: "Your session has ended. Please log in again.",
  PASSWORD_CHANGED: "Password changed. Please log in with your new password.",
  PASSWORD_NOT_CHANGED: "Your session ended, so your new password was not saved. Please log in again.",
};

interface SampleAccount {
  username: string;
  password: string;
  shows: string;
}

/** The sample accounts of the shared world, by role. The Warehouse and Delivery chats add their lines. */
const SAMPLE_ACCOUNTS: Array<{ role: string; accounts: SampleAccount[] }> = [
  {
    role: "Client",
    accounts: [
      { username: "client_0461", password: SAMPLE_PASSWORD, shows: "An order to pay, one out for delivery, delivered orders and a refund." },
      { username: "client_0473", password: SAMPLE_PASSWORD, shows: "A payment that was left open." },
      { username: "client_0453", password: SAMPLE_PASSWORD, shows: "An order that was refunded and can be paid again." },
      { username: "client_0479", password: SAMPLE_PASSWORD, shows: "A failed delivery: the package goes back to the warehouse." },
      { username: "client_0462", password: SAMPLE_PASSWORD, shows: "A package that will be delivered again." },
      { username: "client_0459", password: SAMPLE_PASSWORD, shows: "A returned package that was damaged." },
      { username: "client_0456", password: SAMPLE_PASSWORD, shows: "An order the warehouse could not prepare." },
      { username: "client_0476", password: "Rb4t-Lc8n-Vw2p", shows: "Logs in with a temporary password and must choose its own." },
    ],
  },
  {
    role: "Warehouse Worker",
    accounts: [
      { username: "wh_picker_02", password: SAMPLE_PASSWORD, shows: "Three picking tasks (one waits for restock), packages ready for pickup, two returns to check." },
      { username: "wh_picker_04", password: SAMPLE_PASSWORD, shows: "No task in progress: start one from the available orders." },
      { username: "wh_picker_03", password: "Kd7p-Wm3x-Qh9t", shows: "A temporary password: choose your own password first." },
    ],
  },
  {
    role: "Delivery Worker",
    accounts: [
      { username: "dl_driver_01", password: SAMPLE_PASSWORD, shows: "Three deliveries on the way, one to start, a package to collect, a delivery an Admin moved to another worker." },
      { username: "dl_driver_03", password: SAMPLE_PASSWORD, shows: "Two deliveries on the way, one to start, a package to bring back to the warehouse." },
      { username: "dl_driver_04", password: SAMPLE_PASSWORD, shows: "Two packages to collect (one is a redelivery), a failed delivery to bring back to the warehouse." },
      { username: "dl_driver_02", password: SAMPLE_PASSWORD, shows: "A banned account: the log in is refused." },
    ],
  },
];

export function LoginPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const notice = LOGIN_NOTICES[params.get("notice") ?? ""];
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: MessageKind; text: string } | null>(notice ? { kind: "information", text: notice } : null);
  const userRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement | null>(null);

  // A notice in the address (after a log out, an idle timeout or a password change) replaces the message.
  useEffect(() => {
    if (notice) setMessage({ kind: "information", text: notice });
  }, [notice]);

  if (db.session) return <Navigate to={startPageOf(db.session)} replace />;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setMessage(null);
    setBusy(true);
    const answer = await login(username, password);
    setBusy(false);
    if (!answer.ok) {
      setMessage({ kind: "error", text: answer.message });
      if (answer.field === "username" || !username.trim()) userRef.current?.focus();
      else passwordRef.current?.focus();
      return;
    }
    navigate(answer.data?.next ?? "/welcome", { replace: true });
  };

  return (
    <AuthLayout>
      <form onSubmit={submit} noValidate className="space-y-5">
        <div>
          <h1 className="text-page-title font-bold tracking-[-0.01em]">Log in</h1>
          <p className="mt-1 text-ink-muted">Use your username and password.</p>
        </div>
        <MessagePlace id="sharedLoginUserMessage" message={message} />
        <TextField inputRef={userRef} label="Username" value={username} onChange={setUsername} autoComplete="username" autoCapitalize="none" spellCheck={false} id="sharedLoginUserUsernameInput" />
        <div className="flex flex-col gap-1">
          <label htmlFor="sharedLoginUserPasswordInput" className="text-label font-semibold">
            Password
          </label>
          <PasswordInput id="sharedLoginUserPasswordInput" name="password" label="Password" value={password} onChange={setPassword} autoComplete="current-password" inputRef={(el) => (passwordRef.current = el)} />
        </div>
        <Button type="submit" level="main" busy={busy} busyText="Logging in…" className="w-full">
          Log in
        </Button>
      </form>
      {db.testModeIsEnabled && (
        <details className="mt-8 rounded-card border border-line bg-surface">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-card px-4 text-label font-semibold transition-colors duration-[120ms] hover:bg-hover [&::-webkit-details-marker]:hidden">
            Sample accounts in test mode
            <span className="text-small font-normal text-ink-muted">Show</span>
          </summary>
          <div className="space-y-4 border-t border-line px-4 py-4 text-small">
            <p>
              Every sample account uses the password <code className="rounded bg-sunken px-1.5 py-0.5 font-mono text-[13px]">{SAMPLE_PASSWORD}</code>, unless its line says otherwise.
            </p>
            {SAMPLE_ACCOUNTS.map((group) => (
              <section key={group.role} aria-label={`${group.role} accounts`}>
                <h2 className="text-label font-semibold">{group.role}</h2>
                <ul className="mt-1.5 divide-y divide-line rounded-control border border-line">
                  {group.accounts.map((account) => (
                    <li key={account.username} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-3 py-2.5">
                      <div className="min-w-0 flex-1 basis-48">
                        <p className="font-semibold text-ink" translate="no">
                          {account.username}
                        </p>
                        <p className="text-ink-muted">
                          {account.shows}
                          {account.password !== SAMPLE_PASSWORD && (
                            <>
                              {" "}
                              Password <code className="rounded bg-sunken px-1 py-px font-mono text-[13px]">{account.password}</code>.
                            </>
                          )}
                        </p>
                      </div>
                      <Button
                        small
                        aria-label={`Fill in ${account.username}`}
                        onClick={() => {
                          setUsername(account.username);
                          setPassword(account.password);
                          userRef.current?.focus();
                        }}
                      >
                        Fill in
                      </Button>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </details>
      )}
    </AuthLayout>
  );
}
