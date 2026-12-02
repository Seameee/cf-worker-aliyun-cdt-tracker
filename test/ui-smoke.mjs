// Build-time sanity check for the embedded dashboard: extracts the inline
// <script> from renderAppHtml(), verifies every $("#id") reference exists in the
// markup, and reports size. Combined with `node --check` on the extracted file
// this catches template-literal breakage before deployment.
import { renderAppHtml } from "../src/ui.js";
import fs from "node:fs";

const html = renderAppHtml();
const script = html.match(/<script>([\s\S]*)<\/script>/);
if (!script) {
  console.error("FAIL: 未找到内嵌 <script>");
  process.exit(1);
}
fs.writeFileSync("/tmp/embedded-dashboard.js", script[1]);

const body = script[1];
const ids = [...body.matchAll(/\$\("([A-Za-z0-9_]+)"\)/g)].map((m) => m[1]);
const missing = [...new Set(ids)].filter((id) => !html.includes(`id="${id}"`));

console.log("html bytes:", html.length);
console.log("script bytes:", body.length);
console.log("backticks in script:", (body.match(/`/g) || []).length);
console.log("unique element ids referenced:", new Set(ids).size);
console.log("missing ids:", missing.length ? missing : "none");
if (missing.length) process.exit(1);
