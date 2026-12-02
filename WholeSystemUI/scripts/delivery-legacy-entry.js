const entry = "/delivery/redesign/index.html#/delivery/";
const simpleViews = new Set(["overview", "pickup", "deliveries", "returns", "history", "notifications", "integrations"]);
const itemViews = new Set(["delivery-detail", "record-outcome"]);

async function forwardLegacyDelivery() {
  const [view, rawId, ...extra] = location.hash.slice(1).split("/");
  if (simpleViews.has(view)) {
    location.replace(entry + view);
    return;
  }
  if (!itemViews.has(view)) {
    location.replace(entry + "overview");
    return;
  }

  let route = "deliveries";
  try {
    const id = decodeURIComponent(rawId ?? "");
    if (/^[1-9]\d*$/.test(id) && extra.length === 0) {
      const response = await fetch("/api/delivery/workspace", {
        cache: "no-store",
        credentials: "same-origin",
        signal: AbortSignal.timeout(30_000),
      });
      const workspace = await response.json();
      if (response.status === 401) {
        location.replace("/shared/shared-login.html");
        return;
      }
      if (workspace.code === "SHARED_PASSWORD_CHANGE_REQUIRED") {
        location.replace("/shared/shared-change-password.html");
        return;
      }
      if (response.status === 403) {
        location.replace("/shared/shared-welcome.html?sharedShowWelcomeNotice=ACCESS_DENIED");
        return;
      }
      if (response.ok) {
        const task = workspace.tasks?.find((item) => item.id === id);
        const attempt = workspace.attempts?.find((item) => item.packageId === id);
        const reference = task?.orderReference ?? attempt?.orderReference;
        if (typeof reference === "string" && /^[A-Za-z0-9][A-Za-z0-9_-]{0,159}$/.test(reference)) {
          route += `/${encodeURIComponent(reference)}`;
          if (view === "record-outcome") route += "/outcome";
        }
      }
    }
  } catch {
    // The deliveries page reloads the workspace when the old address cannot be resolved.
  }
  location.replace(entry + route);
}

void forwardLegacyDelivery();
