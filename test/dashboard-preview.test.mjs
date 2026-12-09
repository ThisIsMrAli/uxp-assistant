import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { test } from "node:test";
import { run } from "../.claude/skills/uxp-assistant/scripts/skill.mjs";
import { createDashboardServer } from "../.claude/skills/uxp-assistant/scripts/runtime/lib/server.mjs";
import { assetsDir } from "../.claude/skills/uxp-assistant/scripts/runtime/lib/paths.mjs";
import { setStep } from "../.claude/skills/uxp-assistant/scripts/runtime/lib/session.mjs";

const checkout = process.env.UXP_PLAYGROUND_TEST_DIR;
function writeFixture(plugin, webview) {
  fs.mkdirSync(path.join(plugin, "ui/assets"), { recursive: true });
  const write = (name, content) => fs.writeFileSync(path.join(plugin, name), content);
  write("manifest.json", JSON.stringify({
    id: "example.dashboard-preview", name: "Dashboard test", version: "1.0.0", manifestVersion: 5,
    main: "index.html", host: { app: "PS", minVersion: "25.0.0" },
    entrypoints: [{ type: "panel", id: "main", label: "Dashboard test" }],
    ...(webview ? { requiredPermissions: { webview: { allowLocalRendering: "yes", enableMessageBridge: "localOnly" } } } : {})
  }));
  if (!webview) {
    write("index.html", '<sp-button id="apply">Apply changes</sp-button><output>Ready</output><script src="index.js"></script>');
    write("index.js", 'document.querySelector("#apply").addEventListener("click", () => { document.querySelector("output").textContent = "Changes applied"; });');
    return;
  }
  write("index.html", '<webview style="display:block;width:100%;height:200px" src="plugin:/ui/index.html"></webview><output id="host"></output><script src="index.js"></script>');
  write("index.js", 'const view = document.querySelector("webview"); window.addEventListener("message", (event) => { if (event.source === view) { document.querySelector("#host").textContent = event.data; view.postMessage("Host acknowledged"); } });');
  write("ui/index.html", '<link rel="stylesheet" href="/assets/main.css"><button id="send" disabled>Send to host</button><output id="child"></output><script type="module" src="/assets/main.js"></script>');
  write("ui/assets/main.css", "#child {color: rgb(0, 128, 0)}");
  write("ui/assets/main.js", `window.addEventListener("message", ({ data }) => { document.querySelector("#child").textContent = data; });
const { label } = await import("./chunk.js");
const data = await fetch(new URL("../data.json", import.meta.url)).then((response) => response.json());
const send = document.querySelector("#send");
send.addEventListener("click", () => window.uxpHost.postMessage(label + data.name));
send.disabled = false;`);
  write("ui/assets/chunk.js", 'export const label = "Loaded ";');
  write("ui/data.json", '{"name":"project data"}');
}

async function verifyNative(frame) {
  // Playground renders the Spectrum control as a shadow button.
  await frame.locator("#apply").locator("button").click();
  await frame.getByText("Changes applied", { exact: true }).waitFor();
  return frame;
}

async function verifyWebView(frame) {
  const child = frame.frameLocator("webview iframe");
  await child.getByRole("button", { name: "Send to host" }).click();
  await frame.getByText("Loaded project data", { exact: true }).waitFor();
  const result = child.getByText("Host acknowledged", { exact: true });
  await result.waitFor();
  if (await result.evaluate((element) => getComputedStyle(element).color) !== "rgb(0, 128, 0)") {
    throw new Error("The bundled WebView stylesheet did not load.");
  }
  return child;
}

for (const [label, webview, verify] of [
  ["native UXP", false, verifyNative],
  ["bundled WebView", true, verifyWebView]
]) {
  test(`${label} renders and responds in captures and the live dashboard`, { skip: !checkout }, async (t) => {
    const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "uxp-dashboard-preview-"));
    t.after(() => fs.rmSync(scratch, { recursive: true, force: true }));
    const out = path.join(scratch, "session");
    const plugin = path.join(scratch, "plugin");
    writeFixture(plugin, webview);
    const walk = path.join(scratch, "walk.mjs");
    fs.writeFileSync(walk, `const verify = ${verify.toString()};
  export default async ({ frame, capture }) => {
    const surface = await verify(frame);
    await capture("completed", { surface });
  };`);
    const cli = (...args) => run([...args, "--out", out]);
    await cli("start", "--yes", "--project", plugin, "--goal", "Create a Photoshop WebView panel for testing local resources");
    await cli("session", "mode", "--set", "dashboard");
    setStep(out, "check", "done", "Fixture build ready");
    const capture = await cli("preview", "--playground", checkout, "--walk", walk);
    assert.equal(capture.ok, true, JSON.stringify(capture.diagnostics));
    assert.equal(JSON.parse(fs.readFileSync(capture.report)).layout.filter(({ state }) => state === "completed").length, 4);

    const dashboard = createDashboardServer({ out, assets: assetsDir });
    const { url } = await dashboard.listen();
    t.after(() => dashboard.close());
    const { chromium } = createRequire(path.join(path.resolve(checkout), "package.json"))("playwright");
    const browser = await chromium.launch({ channel: process.env.UXP_PLAYGROUND_TEST_CHANNEL || undefined });
    t.after(() => browser.close());
    const page = await browser.newPage();
    page.setDefaultTimeout(5000);
    await page.goto(url);
    await verify(page.frameLocator('iframe[title="Interactive plugin preview"][data-ready="true"]'));
  });
}
