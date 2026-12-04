import fs from "node:fs";
import path from "node:path";

const rootPanel = `import "./uxp-guard.js";
import "./panel.css";
import { initUXP } from "./api/uxp";

const panel = document.getElementById("app");
if (panel) {
  panel.innerHTML = \`
    <main class="panel">
      <sp-heading>Plugin panel</sp-heading>
      <sp-body>Enter a value to try the panel.</sp-body>
      <sp-textfield id="panel-input" placeholder="Value"></sp-textfield>
      <sp-button id="panel-action" variant="cta">Apply</sp-button>
      <sp-body id="panel-status" role="status">Ready</sp-body>
    </main>
  \`;
  const input = panel.querySelector("#panel-input");
  const status = panel.querySelector("#panel-status");
  panel.querySelector("#panel-action")?.addEventListener("click", () => {
    const value = input && ("value" in input ? input.value : input.getAttribute("value"));
    if (status) status.textContent = value ? "Applied" : "Enter a value";
  });
}
initUXP();
`;

const panelCss = `html, body, #app {
  width: 100%;
  margin: 0;
  color: var(--uxp-host-text-color);
  background: var(--uxp-host-background-color);
}
.panel { display: flex; flex-direction: column; padding: 12px; }
.panel sp-textfield, .panel sp-button { margin-top: 8px; }
`;

const webviewHost = `import "./uxp-guard.js";
import "./panel.css";
import { initUXP } from "./api/uxp";
import { webviewInitHost } from "./webview-setup-host";

initUXP();
webviewInitHost({ multi: true }).catch(console.error);
`;

const webviewPanel = `import "./app.css";
import * as webviewAPI from "./webview-api";
import { initWebview } from "./webview-setup";

const panel = document.getElementById("app");
if (panel) panel.innerHTML = "<main><h1>Plugin panel</h1><p>The panel is ready.</p></main>";
initWebview(webviewAPI);
`;

function replaceEntry(project, entry, template) {
  const file = path.join(project, "index.html");
  const html = fs.readFileSync(file, "utf8");
  if (html.includes(`src="/src/${entry}"`)) return false;
  const script = /(?:<!--[ \t]*)?<script\b[^>]*src=["']\/?src\/(?:index(?:-webview)?-react|index(?:-webview)?)\.tsx["'][^>]*><\/script>(?:[ \t]*-->)?/i;
  if (!script.test(html)) throw new Error(`The pinned Bolt entry in ${file} could not be found.`);
  const configFile = path.join(project, "vite.config.ts");
  const vite = fs.readFileSync(configFile, "utf8").split(/\r?\n/)
    .filter((line) => !line.includes("@vitejs/plugin-react") && !/^\s*react\(\),?/.test(line)).join("\n");
  const packageFile = path.join(project, "package.json");
  const pkg = JSON.parse(fs.readFileSync(packageFile, "utf8"));
  for (const dependencies of [pkg.dependencies, pkg.devDependencies]) {
    for (const name of ["react", "react-dom", "@types/react", "@types/react-dom", "@vitejs/plugin-react"]) {
      if (dependencies) delete dependencies[name];
    }
  }
  fs.writeFileSync(path.join(project, "src", entry), template);
  fs.writeFileSync(configFile, vite);
  fs.writeFileSync(packageFile, `${JSON.stringify(pkg, null, 2)}\n`);
  const tsconfig = path.join(project, "tsconfig.json");
  const ts = JSON.parse(fs.readFileSync(tsconfig, "utf8"));
  if (ts.compilerOptions?.jsx) {
    delete ts.compilerOptions.jsx;
    fs.writeFileSync(tsconfig, `${JSON.stringify(ts, null, 2)}\n`);
  }
  fs.writeFileSync(file, html.replace(script, `<script type="module" src="/src/${entry}"></script>`));
  return true;
}

/** Keep Bolt's build and packaging while removing the React starter UI and dependencies. */
export function prepareFrameworkFree(project, { framework, runtime }) {
  const typed = framework === "native-ts";
  const entry = typed ? "panel.ts" : "panel.js";
  const webview = runtime === "webview";
  const changed = replaceEntry(project, entry, webview ? webviewHost : rootPanel);
  if (changed) {
    fs.writeFileSync(path.join(project, "src", "panel.css"), webview
      ? `${panelCss}\nhtml, body, #app, .webview-ui { height: 100%; }\n.webview-ui { width: 100%; }\n` : panelCss);
    for (const name of ["main.tsx", "index-react.tsx", "index.tsx"]) fs.rmSync(path.join(project, "src", name), { force: true });
  }
  if (webview) {
    const folder = path.join(project, "webview-ui");
    if (replaceEntry(folder, entry, webviewPanel)) {
      for (const name of ["main-webview.tsx", "index-webview-react.tsx", "index-webview.tsx"]) {
        fs.rmSync(path.join(folder, "src", name), { force: true });
      }
    }
  }
  return changed ? [`Prepared the framework-free ${typed ? "TypeScript" : "JavaScript"} panel in src/${entry}.`] : [];
}
