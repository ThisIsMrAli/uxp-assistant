---
name: uxp-assistant
description: >-
  Builds a UXP plugin for an Adobe app (Premiere Pro, Photoshop, InDesign,
  Media Encoder, Illustrator, After Effects) from one sentence, or adds a feature
  to an existing plugin. It saves Adobe's current UXP and host API docs on this
  computer, reads the app, name, framework, and permissions from the request,
  asks on the dashboard for anything the sentence did not say, then one confirm card the person must accept, then scaffolds, writes, builds, packages, and checks the
  plugin against the saved docs. UXP Playground shows an interactive draft on the
  dashboard while the assistant builds, checks UI surfaces, and responds to
  feedback. The developer then tries it in the Adobe app and
  sends bugs as words and screenshots; it fixes them and asks again until they say
  there are none. It runs to the end without stopping. Use when
  the user says UXP Assistant, or asks for a UXP plugin, a Premiere Pro,
  Photoshop, or InDesign panel or plugin, an Adobe UXP feature, or a .ccx.
license: MIT
compatibility: Requires Node.js 20 or newer (22.18 or newer to run the generated TypeScript tests) and the network once for Adobe's docs and the pinned scaffold tool. The dashboard needs a browser on the same computer and keeps pending inputs on the dashboard across restarts. Native app testing is optional and requires user approval.
---

# UXP Assistant

Turn one request into a built UXP plugin. The skill saves the docs, plans, scaffolds, checks, and packages. You write the plugin.

The skill root is the directory that contains this file. Run `node scripts/skill.mjs` from there. Sessions are written outside the skill and outside the plugin, in `~/.uxp-assistant/sessions/`. Every `next` line already carries `--out`.

## The one rule: do not stop

A session ends at `session done`. Until then you are in the middle of a task.

- Every command prints a `next` line. Do what it says.
- Never end your turn with a message while the session is open. A message with no command after it ends your turn.
- Ask every question `next` names, including the planning questions and the confirm card. In dashboard mode you publish the card and wait. You never answer it. You never pick the Adobe app, the name, native or WebView, Spectrum, or Build it. A sentence in chat is not a click on the dashboard: the person still confirms the spec. `--yes` is only when nobody is there, and it cannot invent a plugin from an empty request.
- Between `ask` and `wait` (dashboard mode), write nothing to the user.
- Long commands (`docs`, `build`, `check`) take up to a minute. Wait for them. Do not report on them.
- If you lose your place, or the user types "continue", run `node scripts/skill.mjs session next`.

## Start

```bash
node scripts/skill.mjs start --goal "<the developer's request, word for word>" --empty "<the workspace folder>" --mode dashboard
```

Use `--project "<folder>"` instead of `--empty` when the developer already has a plugin. Pass the folder they are working in, not the skill's folder. Pass `--goal ""` when they only invoked the skill and did not describe a plugin. Do not pass the skill name, a file path, or an Adobe app they did not name. Do not pass `--host`, `--name`, or `--runtime` unless their sentence said so. The command prints the first question and a `next` line.

- Add `--mode chat` when the developer already said no dashboard, or when you are not on their computer.
- Add `--yes` when the developer said not to ask, or when nobody is there to answer (a background or cloud run). It picks chat, assumes native UXP, Spectrum, and a host-matching look, answers the plan card with "Build it", skips the try step, and goes straight to the docs. It still asks for the Adobe app when the request names none. Say those were assumptions.

## The flow

Each command's `next` line names the command that follows it. Do what it says.

| Step | What it does | Questions |
| --- | --- | --- |
| mode | Dashboard (a page on this computer) or chat | one |
| planning | What the sentence did not say. No sentence at all asks for the job, the name, and the screen, then the Adobe app, native or WebView, Spectrum or plain HTML, and the look | those, one at a time, on the dashboard |
| plan | The spec, read back. Build it, change something, or stop. A full sentence in chat still stops here until they confirm | one (a text answer only if they change something) |
| docs | `docs` saves every page Adobe lists for the app, plus the host's TypeScript types, in about ten seconds | none |
| build | `build` creates the project, narrows its permissions, installs, builds the empty starter, writes `BRIEF.md` | none |
| implement | Write the first usable flow, publish a live draft, and keep building while the developer can comment | optional comments |
| check | `check` builds, packages the `.ccx`, type checks your files, runs the tests, and reads your code against the saved docs | none |
| preview | Check every relevant screen and state on the built plugin. Show issues, fixes, and evidence in the dashboard | optional comments |
| optional Adobe test | When native controls are available, offer to load the plugin and run a safe smoke test with separate permissions for both apps | opt in or continue |
| try | `feedback` shows how to load it. The developer uses it in the Adobe app and sends what is wrong (words, screenshots), or says there are no more bugs. You fix and ask again | one card, repeated until they say no more bugs |
| done | `session done --summary "..."` | none |

If the request names no Adobe app, the host question comes first. Native UXP is the recommended UI. WebView is last resort. If the developer picks "Change something", the plan command reads their words (app, name, framework, permissions, folder) and the next steps use them.

An empty folder is the project. Files are written in that folder, not in a subfolder named after the plugin. A folder that already has files gets a subfolder.

## Writing the plugin

`BRIEF.md` in the session folder is your task. Read it first. It lists the plan, the saved pages worth reading for this goal, and the limits Adobe documents.

- Every host API name comes from that app's saved docs. Before you call one, run `node scripts/skill.mjs find <words>` and read the hit. Premiere is the only app with `docs/api/premierepro.d.ts`; `check` fails on a name that is not in it. Photoshop calls are checked against `node_modules/@types/photoshop`. Do not call `premierepro` from Photoshop, InDesign, Media Encoder, Illustrator, or After Effects. Photoshop document changes go through `executeAsModal`.
- `docs/` holds every page Adobe lists for the app, as markdown. `docs/INDEX.md` lists them. `docs/LIMITS.md` is what UXP cannot do. A limit that is not there is not a limit; do not invent one.
- Keep the starter's files. Write the plugin under `src/`. Put logic that needs no host (math, parsing, encoding) in its own module with a test, so it is checked without the app.
- Declare the narrowest `requiredPermissions` the code needs, in `uxp.config.ts`. `check` fails when the code uses a picker, the network, or the clipboard without it.
- Read Design and Panel UI in `BRIEF.md` before writing the screen. Design is a ui-ux-pro-max search for this goal, for every plugin. Use its interaction rules: a visible label, the error under that field, one primary action, and room for the result. Do not copy its colors, fonts, landing-page sections, or animation. A native panel expresses those rules with the Spectrum widgets section in `BRIEF.md`: the host tag for the job, including sliders, progress, radios, menus, and action buttons, not only a text field and a button. Run `find` on the tag before using it. A WebView page may use normal CSS for the same rules, and the host shell around that page stays a UXP document. Use the host colors. A canvas needs an explicit width and height in pixels.
- Start with the real panel shell and first usable flow. Publish it with `preview --draft --out <session>` in dashboard mode before completing host wiring. Refresh the draft after visible changes and fixes. Publish the plugin UI once it reflects the brief. Set `session step --id implement --status running --doing "<specific work>" --out <session>` at each milestone.
- Keep working while the user sends comments or screenshots. Open each screenshot returned by `session comments`. Run `session comments --out <session>` after publishing a draft, at implementation and review milestones, and before Adobe handoff. Reply with `session comment --id <id> --reply "<change or scope decision>" --out <session>`. Address in-scope feedback as work continues. For every missing decision, including significant scope changes, use a dashboard clarification card before implementing the affected work. Never call a chat question tool during a dashboard session. Follow the [clarification workflow](references/dashboard.md).

## Check, fix, repeat

`node scripts/skill.mjs check` prints `docs`, then `errors` and `warnings`, each with a fix line, and `next`. `docs` says when the Premiere types file was saved. Fix every error, run it again, and repeat until `ok` is true. It refuses to pass while `src/` is the starter. It also fails on Premiere document bugs the saved pages do not spell out: an import of Node `fs` or `qrcode/lib/server.js`, `height: auto` on a canvas, a `value` or `selected` prop on `sp-textfield`, `sp-textarea`, `sp-picker`, or `sp-menu-item`, CSS grid, `gap`, or `inset` in the host document, and a plain `<button>`. The WebView page may use grid and gap.

## Browser preview

Use the checked plugin build and the local UXP Playground checkout. The command looks for a sibling checkout named `uxp-playground`. Set `UXP_PLAYGROUND_DIR` or pass `--playground <checkout>` when it lives elsewhere. After changing or updating Playground, run `npm run build` in that checkout so preview uses the current renderer. Install the checkout dependencies and Chromium if needed. In dashboard mode, open the live panel and exercise its primary action as well as capturing the browser preview. For a WebView plugin, verify that the nested page loads its built resources and test the host message bridge in both views when the plugin uses it. Use `--chromium <absolute executable path>` or `UXP_PLAYGROUND_CHROMIUM` for an installed Chromium browser. The preview loads the plugin into a local headless browser session with mocked host APIs. See [references/preview.md](references/preview.md) for an interaction script example.

1. Run `node scripts/skill.mjs preview --out <session>`. It imports the built folder, captures the panel at its preferred and minimum sizes in dark and light themes, and returns PNG paths and a JSON report. With no minimum width, it also tries a narrow layout up to 260 px. Pass additional viewports with `--sizes 320x450,700x580`. For a custom build location, pass `--manifest <path to the checked manifest.json>`.
2. Inventory every reachable page, tab, menu, dialog, meaningful component state, and primary flow from the brief and source. Add review items with `session coverage` as the UI takes shape. Use `--walk <local .mjs file>` to traverse all browser-supported surfaces, exercise interactions and keyboard access, and capture key states. Open the images and read runtime diagnostics. Include relevant empty, validation, result, loading, and error states.
3. Start with `session findings`. Inspect the numbered red marks, fix each measured issue, then capture that same panel state, size, and theme to confirm it. Publish visual issues you found yourself with `session note --source preview --screen "<surface>" --id <issue> --text "<what is wrong>" --out <session>`. Fix the source and publish a draft. Rerun `check` and `preview`, retest the affected states, then verify the full inventory on the checked build. Record evidence with `session coverage` and close each issue after retesting. Record surfaces Playground cannot exercise with status `host` and the specific Adobe test to run. See [the review loop](references/preview.md).
4. Record what you verified with `preview --approve --reason "<states and layouts reviewed, plus any remaining host checks>" --out <session>`. If the browser or renderer cannot support the review after setup or retry, use `preview --skip --reason "<specific limitation and what remains to verify>" --out <session>`. A failed capture alone leaves the review open. Then follow `session next`.

## Optional Adobe app test

After browser review, follow `adobe-check`. Offer the automatic test only when you have native controls for both UXP Developer Tools and the target Adobe app. Otherwise run `adobe-check --capability unavailable --out <session>` and continue to manual feedback. For the opt-in, run `adobe-check --capability available --agent "<current chat app>" --out <session>`. Read the user's actual choice. If they opt in, rerun the command after each answer. In dashboard mode, both app consent cards appear there. Only a required native tool or OS permission prompt uses its own interface. See [Adobe app test](references/adobe-check.md) for the consent, evidence, and fallback flow.

## Try, report, fix, repeat

After browser review and the optional test decision, `next` says to run `node scripts/skill.mjs feedback`. It publishes one card with loading instructions, a box for words and screenshots, and two choices, "Something is wrong, or I want a change" and "No more bugs, finish". Wait for it like any other question.

When the answer is the first choice, `wait` prints their `text` and the file path of each screenshot in `images`. Then:

1. Read the words and open every screenshot (you can view images). Say to yourself what is wrong and what they expected.
2. The report is already note `fb1`. For more than one problem, add a note each: `node scripts/skill.mjs session note --id fb1-1 --text "..."`.
3. Fix the code. Change only what the report names. Never remove a feature to make a problem go away. A request for a change or a new feature is handled the same way.
4. Run `check` until it says ok and review the rebuilt panel in the browser. Mark each fixed note with `session note --id <id> --status fixed`, then run `node scripts/skill.mjs feedback --changed "<one line: what you changed>"`.

The card comes back with what changed. The loop ends only when the developer chooses "No more bugs". You never decide that. If their words already name what is wrong and what they expected, fix that. Put a question in `--changed` only when you cannot tell the expected result from the words or the screenshot; do not guess and do not ask in chat. In chat mode the answer arrives as their reply: record it with `session answer --id feedback --value bugs --text "<their words and what each screenshot shows>"` (`--image <file>` copies a file you have). If no person is there, `feedback --skip`. Details: [references/feedback.md](references/feedback.md).

## Finish

Run `node scripts/skill.mjs session done --summary "..."`. Then, if the dashboard is up, `node scripts/skill.mjs dashboard stop`. Your last message says what was built, where, and how to load it (`check` prints the load line). Summarize what the browser review covered or why it was skipped. Say what the developer verified in the Adobe app. For an unattended run, report that Adobe app testing remains outstanding. [references/human-checks.md](references/human-checks.md) lists what still needs a person.

## Other commands

- `node scripts/skill.mjs find <words> [--host ppro]` searches the saved docs.
- `node scripts/skill.mjs docs --skip` only after two failed `docs` runs. Say so in the summary.
- `node scripts/skill.mjs build --name "X" --id com.acme.x --host phxs --framework vue` overrides the plan before the project exists.
- `node scripts/skill.mjs session show` lists steps and answers.
- `node scripts/skill.mjs session note --text "<what is wrong>" [--id x] [--screen "<where>"] [--shot <image>]` records a problem. `--id x --status open|fixed|skipped` closes it.

References, only when you need them: [references/feedback.md](references/feedback.md), [references/dashboard.md](references/dashboard.md), [references/session.md](references/session.md), [references/human-checks.md](references/human-checks.md).
