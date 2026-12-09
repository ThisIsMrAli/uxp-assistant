# Browser preview

Run from the skill folder with the same `--out` used for the build. The assistant owns this review and can run it in chat, dashboard, or unattended mode.

```bash
node scripts/skill.mjs preview --out <session>
node scripts/skill.mjs preview --out <session> --walk <review.mjs>
node scripts/skill.mjs preview --out <session> --approve --reason "Checked narrow and preferred sizes in both themes. Verified the main action and its result."
```

The command uses UXP Playground's local `dist` build and the Playwright package installed in that checkout. Run `npm install` and `npm run build` in UXP Playground if those are missing. It uses Playwright's Chromium if installed, with Google Chrome as a fallback. To install Chromium, run `npx playwright install chromium` from UXP Playground. Pass `--playground <checkout>` or set `UXP_PLAYGROUND_DIR` for a checkout outside the usual sibling location.

The importer starts with `dist/manifest.json` or the project-root manifest. For a different build layout, pass `--manifest <built manifest>`. Keep all files the plugin uses inside that manifest's folder. The command stores PNGs and diagnostics in a fresh `preview-*/` folder inside the session. `preview.json` is the latest report.

## Exercise the panel

Write a local `.mjs` script for the UI in the brief and pass it with `--walk`. The script runs after the initial screenshot for each panel, size, and theme. It receives the Playwright frame locator, page, capture callback, and `view` with `panel`, `theme`, `width`, `height`, and `label`. Dispatch by panel ID when the manifest declares multiple panels. Drafts exercise the preferred dark size.

```js
export default async function review({ frame, capture }) {
  await frame.getByText("Generate", { exact: true }).click();
  await frame.getByText("Enter a value", { exact: true }).waitFor();
  await capture("empty-field-error");

  await frame.getByPlaceholder("Value").fill("Example");
  await frame.getByText("Generate", { exact: true }).click();
  await frame.getByText("Result ready", { exact: true }).waitFor();
  await capture("result");
}
```

Use stable UI labels and wait for the expected state before capturing it. If the panel contains a local WebView, use a nested frame locator. Inspect each capture with an image tool and use the report to understand runtime errors, omitted files, and mock coverage. Capture errors or missing dependencies block approval. A new `check` reopens the preview step, and approval checks that the captured build files are still current.

## Fidelity

Playground renders each manifest panel with its entrypoint selected in the mock. Verify native layout, dialogs, permissions, and real documents or sequences in the Adobe app. Preview blocks outgoing requests, so external WebViews and features that depend on a live service may require Adobe app testing. If setup or a renderer limitation prevents meaningful review, record it with `preview --skip --reason "<specific limitation and outstanding Adobe app checks>"`. Include that reason in the session summary.

## Live review loop

In dashboard mode, publish the first actual panel as soon as the shell and one flow are runnable.

```bash
node scripts/skill.mjs preview --draft --out <session>
node scripts/skill.mjs session comments --out <session>
node scripts/skill.mjs session comment --id <comment-id> --reply "Shortened the label and verified it at minimum width." --out <session>
```

A draft runs the existing build script, publishes one interactive version, and returns a capture and diagnostics. The user can switch panel, theme, and size or pause version updates. A new version arrives automatically while updates are active. Comments retain the version, theme, and size from when the user began typing. They also work before the first draft. An Adobe app feedback card takes over comment submission while it is open.

### Coverage and issues

Inventory the UI from the brief and source. Use a coverage item for each page, tab, dialog, menu, and component or flow with distinct behavior to verify. List relevant loading, empty, error, disabled, keyboard, and success states. Script the walkthrough with real actions and assertions. Capture visual states and inspect them at the supported sizes and themes.

```bash
node scripts/skill.mjs session coverage --id settings --label "Settings tab and reset dialog" --status checking --out <session>
node scripts/skill.mjs session note --id ui-reset --source preview --screen "Settings / Reset" --text "Reset dialog clips at minimum width." --out <session>
node scripts/skill.mjs session coverage --id settings --status issue --evidence "Reset confirmation was clipped at 260 px." --out <session>
```

Fix and publish another draft so the user can see the change. On the checked build, run the full browser walk, record what each surface did, and close the issues that passed retest.

```bash
node scripts/skill.mjs check --out <session>
node scripts/skill.mjs preview --walk <review.mjs> --out <session>
node scripts/skill.mjs session coverage --id settings --status passed --evidence "Opened Settings and Reset with a keyboard. Both actions fit at 260 px in light and dark." --out <session>
node scripts/skill.mjs session note --id ui-reset --status fixed --out <session>
```

Use `--status host --evidence "<surface and actual Adobe test>"` for items that need the host. Record evidence for the latest checked build after its browser capture. Approval requires a coverage inventory in dashboard mode, current results for all recorded surfaces, and no open preview issues. Run `session coverage` with no id to see the inventory. Read and address queued comments before Adobe handoff.

## Measured UI review

The audit runs on the initial render and the states captured in `--walk`. It measures sideways overflow, clipped or covered controls, and failed images. A finding lists the panel, state, viewport, and selector with a numbered red mark on the screenshot. It stays open until a capture at the same state, size, and theme confirms the fix. Marking is applied only to evidence screenshots.

Use `session findings` to get the open list and absolute screenshot paths. Fix one issue at a time in the source and recapture its state. Keep the same capture name when retesting. If you verify a Playground-only difference, record the reason and the actual host check with `session findings --id <id> --defer "<reason and what to verify>"`. Inspect layout, contrast, and usability by eye as well. Measured checks cover several common defects.

The dashboard can resize the live panel to a custom width and height. For repeatable approval evidence, use `preview --sizes 320x450,710x520`. These sizes are added to the manifest-based views. If a script is reviewing a local WebView, pass the nested frame to `capture("state", { surface: frame.frameLocator("webview iframe") })` and keep a different capture name for each state.

During implementation, users can paste, drop, or upload up to three images with each preview comment. A comment can contain text, images, or both. The CLI returns absolute attachment paths. Open the images, address what they show, reply in the workbench, and publish a new version. The manual Adobe app round remains available for host screenshots and continues until the user accepts.


## Native and WebView dashboard verification

Build UXP Playground after updating its checkout. UXP Assistant loads the local `dist` and records its location and entry digest in the preview report. Load the plugin's complete built folder, including the WebView HTML, CSS, module chunks, and local assets. Use the nested `webview iframe` in a walk to check the visible result and verify host messages in both directions.

The live dashboard permits `data:` requests for Playground's bundled resources. Remote WebViews and external service calls require native host testing.

The integration regression exercises a native Spectrum control and a bundled WebView with local CSS, a JavaScript chunk, JSON, and a round-trip host message. It verifies each interaction in both headless captures and the live dashboard. Run it from the UXP Assistant repository with a built Playground checkout and Playwright Chromium installed.

```bash
UXP_PLAYGROUND_TEST_DIR=/absolute/path/to/uxp-playground node --test test/dashboard-preview.test.mjs
```

Set `UXP_PLAYGROUND_TEST_CHANNEL=chrome` to use installed Chrome for the dashboard portion.
