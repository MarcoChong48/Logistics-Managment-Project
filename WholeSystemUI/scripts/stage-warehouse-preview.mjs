import { cp, mkdir, readdir, unlink, writeFile } from "node:fs/promises";

const dist = new URL("../dist/", import.meta.url);
const warehouse = new URL("../.spring-preview/warehouse/", import.meta.url);
const redesign = new URL("redesign/", warehouse);
const entry = "/warehouse/redesign/index.html#/warehouse/";
const routes = {
  "warehouse-available-orders.html": "available",
  "warehouse-my-orders.html": "tasks",
  "warehouse-picking-task.html": "tasks",
  "warehouse-notifications.html": "notifications",
  "warehouse-order-history.html": "history",
  "warehouse-scan-log.html": "scan-log",
};

function forwardingPage(route) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>LMS Warehouse</title>
  <script src="/warehouse/warehouse-legacy-entry.js" defer></script>
</head>
<body>
  <main><a href="${entry}${route}">Open LMS Warehouse</a></main>
</body>
</html>
`;
}

const forwardingScript = `(() => {
  const routes = ${JSON.stringify(routes, null, 2)};
  const page = location.pathname.split("/").at(-1);
  if (!Object.hasOwn(routes, page)) return;

  let route = routes[page];
  const order = new URLSearchParams(location.search).get("order")?.trim();
  if (order && page === "warehouse-picking-task.html" && order.length <= 60
      && order !== "." && order !== ".." && !${String(/[/\\%\u0000-\u001f\u007f\p{Cs}]/u)}.test(order)) {
    route += "/" + encodeURIComponent(order);
  } else if (order && page === "warehouse-order-history.html") {
    route += "?" + new URLSearchParams({ q: order });
  }

  location.replace("${entry}" + route);
})();
`;

await mkdir(warehouse, { recursive: true });
await cp(dist, redesign, { recursive: true });

const sourceAssets = new Set(await readdir(new URL("assets/", dist)));
const stagedAssets = new URL("assets/", redesign);
const stagedFiles = await readdir(stagedAssets, { withFileTypes: true });
await Promise.all(stagedFiles
  .filter((file) => file.isFile() && !sourceAssets.has(file.name))
  .map((file) => unlink(new URL(encodeURIComponent(file.name), stagedAssets))));

await Promise.all([
  writeFile(new URL("warehouse-legacy-entry.js", warehouse), forwardingScript),
  ...Object.entries(routes).map(([file, route]) => writeFile(new URL(file, warehouse), forwardingPage(route))),
]);

console.log("Staged the React Warehouse pages for the Spring preview.");
