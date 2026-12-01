import { cp, mkdir, readdir, unlink, writeFile } from "node:fs/promises";

const dist = new URL("../dist/", import.meta.url);
const client = new URL("../.spring-preview/client/", import.meta.url);
const redesign = new URL("redesign/", client);
const entry = "/client/redesign/index.html";
const routeByFile = {
  "create-order.html": "/client/place-order",
  "my-orders-tracking.html": "/client/orders",
  "order-details.html": "/client/orders",
  "notifications.html": "/client/notifications",
  "account-settings.html": "/client/account",
  "payment-return.html": "/client/payment-return",
};

function forwardingPage(route) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>LMS Client Portal</title>
  <script src="/client/client-legacy-entry.js" defer></script>
</head>
<body>
  <a href="${entry}#${route}">Open Client Portal</a>
</body>
</html>
`;
}

const forwardingScript = `(() => {
  const routes = ${JSON.stringify(routeByFile, null, 2)};
  const name = location.pathname.split("/").at(-1);
  let route = routes[name];
  if (name === "order-details.html") {
    const reference = new URLSearchParams(location.search).get("reference");
    if (reference && reference.trim().length > 0 && reference.length <= 60
        && reference !== "." && reference !== ".." && !${String(/[/\\%\u0000-\u001f\u007f\p{Cs}]/u)}.test(reference)) {
      route += "/" + encodeURIComponent(reference);
    }
  }
  if (route) location.replace("${entry}#" + route);
})();
`;

await mkdir(client, { recursive: true });
await cp(dist, redesign, { recursive: true });

const sourceAssets = new Set(await readdir(new URL("assets/", dist)));
const stagedAssets = new URL("assets/", redesign);
const stagedFiles = await readdir(stagedAssets, { withFileTypes: true });
await Promise.all(stagedFiles
  .filter((file) => file.isFile() && !sourceAssets.has(file.name))
  .map((file) => unlink(new URL(encodeURIComponent(file.name), stagedAssets))));

await Promise.all([
  writeFile(new URL("client-legacy-entry.js", client), forwardingScript),
  ...Object.entries(routeByFile).map(([file, route]) => {
    const folder = file === "payment-return.html" ? redesign : client;
    return writeFile(new URL(file, folder), forwardingPage(route));
  }),
]);

console.log("Staged the React Client pages for the Spring preview.");
