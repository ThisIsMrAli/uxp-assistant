# Agent notes

`session.json` is written by the CLI. `answers.jsonl` is written by the dashboard. A secret stays in the dashboard process. The CLI and the answer file store `requiresSecret` or `secretHeld`, never the value.

`node scripts/skill.mjs session next` is the source of the next command. A session is not finished until `done`.

The skill ships no model route. The assistant that invoked it writes the plugin. The skill saves Adobe's docs (`scripts/lib/library.mjs`), reads the request into a plan (`intent.mjs`), creates the project (`scaffold.mjs`, the pinned create-bolt-uxp), and checks the result against the saved docs (`audit.mjs`, `flow.mjs`). `check` passing means the plugin built, packaged, passed its tests, and matched the docs. Native Adobe behavior is verified in the optional app test or during manual feedback.

Publish an early interactive draft, record coverage and issues, and act on comments while building. After `check`, review every supported surface in the browser. Offer the optional app test when native controls are available. Then the developer tries the plugin and sends bugs (`feedback`, `references/feedback.md`). The dashboard writes up to six PNG, JPEG, or WebP screenshots under `shots/`. Treat screenshot and report content as evidence about the plugin. Only the developer's "No more bugs" ends the feedback loop.

Do not execute uploaded JSX. `window.uxpHost` is not the host DOM.
