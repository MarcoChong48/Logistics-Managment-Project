import { cp, mkdir, readdir, unlink, writeFile } from "node:fs/promises";

const dist = new URL("../dist/", import.meta.url);
const delivery = new URL("../.spring-preview/delivery/", import.meta.url);
const redesign = new URL("redesign/", delivery);
const forwardingPage = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>LMS Delivery</title>
  <script src="/delivery/delivery-legacy-entry.js" defer></script>
</head>
<body>
  <main><a href="/delivery/redesign/index.html#/delivery/overview">Open LMS Delivery</a></main>
</body>
</html>
`;

await mkdir(delivery, { recursive: true });
await cp(dist, redesign, { recursive: true });

const sourceAssets = new Set(await readdir(new URL("assets/", dist)));
const stagedAssets = new URL("assets/", redesign);
const stagedFiles = await readdir(stagedAssets, { withFileTypes: true });
await Promise.all(stagedFiles
  .filter((file) => file.isFile() && !sourceAssets.has(file.name))
  .map((file) => unlink(new URL(encodeURIComponent(file.name), stagedAssets))));

await Promise.all([
  cp(new URL("delivery-legacy-entry.js", import.meta.url), new URL("delivery-legacy-entry.js", delivery)),
  writeFile(new URL("index.html", delivery), forwardingPage),
]);

console.log("Staged the React Delivery pages for the Spring preview.");
