import { Navigate, Link, useNavigate, useSearchParams } from "react-router";
import { AuthLayout } from "./AuthLayout";
import { Button, ButtonLink, MessagePlace, Note } from "../components/ui";
import { logout } from "../auth";
import { db } from "../../sample/store";
import { roleLabel } from "../lib/status";
import { ROLE_HOME } from "../roles";

/**
 * The page a person sees when a page was refused, or when their role's pages are not built in this app yet
 * (copied from AdminWebApp/src/pages/WelcomePage.tsx). It links each role to its own start page.
 */
export function WelcomePage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const session = db.session;
  if (!session) return <Navigate to={`/login?notice=${db.exitNotice ?? "SESSION_ENDED"}`} replace />;
  if (session.mustChangePassword) return <Navigate to="/change-password" replace />;
  const refused = params.get("notice") === "NOT_ALLOWED";
  const home = ROLE_HOME[session.role];
  return (
    <AuthLayout>
      <div className="space-y-5">
        <div>
          <h1 id="sharedShowWelcomeUsernameText" className="text-page-title font-bold tracking-[-0.01em]">
            Welcome, {session.username}
          </h1>
          <p id="sharedShowWelcomeRoleText" className="mt-1 text-ink-muted">
            Role: {roleLabel(session.role)}
          </p>
        </div>
        <MessagePlace id="sharedShowWelcomeNoticeMessage" message={refused ? { kind: "error", text: "You are not allowed to open that page." } : null} />
        {home.start ? (
          <ButtonLink id="sharedShowWelcomeStartPageLink" level="main" to={home.start} className="w-full">
            Back to your start page
          </ButtonLink>
        ) : (
          <Note>
            {session.role === "ADMIN"
              ? "The Admin pages are in the LMS Admin app, not in this one."
              : `The ${roleLabel(session.role)} pages are not built in this app yet.`}
          </Note>
        )}
        <div className="flex flex-wrap items-center justify-center gap-3">
          <Link to="/change-password" className="inline-flex min-h-10 items-center rounded-control px-2 text-label font-semibold text-teal hover:bg-teal-tint hover:text-teal-hover pointer-coarse:min-h-11">
            Change password
          </Link>
          <Button
            small
            onClick={async () => {
              await logout();
              navigate("/login?notice=LOGGED_OUT", { replace: true });
            }}
          >
            Log out
          </Button>
        </div>
      </div>
    </AuthLayout>
  );
}
