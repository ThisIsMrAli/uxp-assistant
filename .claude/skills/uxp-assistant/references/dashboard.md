# Dashboard

The dashboard is a page on `127.0.0.1`. Offer it only when you run on the user's own computer. If you run in a cloud agent, over SSH, or in a container, run `node scripts/skill.mjs session mode --set chat`.

## Commands

```text
node scripts/skill.mjs dashboard start [--no-open]
node scripts/skill.mjs dashboard status
node scripts/skill.mjs dashboard stop

node scripts/skill.mjs session mode    --set dashboard|chat
node scripts/skill.mjs session step    --id implement --status running|waiting|done|skipped [--doing "..."] [--progress 3/12]
node scripts/skill.mjs session ask     --id <id>
node scripts/skill.mjs session wait    --id <id> [--timeout 25]
node scripts/skill.mjs session answer  --id <id> --value <option id or text> [--text "<their words>"] [--image <file>]...
node scripts/skill.mjs session note    --text "<what is wrong>" [--id x] [--screen "<where>"] [--shot <image>]   |   --id x --status open|fixed|skipped
node scripts/skill.mjs feedback        [--changed "<what you changed>"] [--skip]
node scripts/skill.mjs session next
node scripts/skill.mjs session done    [--summary "..."]
node scripts/skill.mjs session show
```

## The wait contract

`ask` publishes a decision. `wait` blocks for up to `--timeout` seconds (default 25, at most 110) and prints one of:

- `{"status":"answered","value":"...","via":"dashboard"}`. Act on `value`. A try card also carries `text` and `images` (absolute paths), and `next` says what to do with them.
- `{"status":"pending"}`. Run the same `wait` again, immediately.
- `{"status":"server-down"}`. Run `node scripts/skill.mjs dashboard start --no-open` once. Keep the same session and pending card. If restart fails, report the blocker and retain dashboard mode unless the developer explicitly chooses chat.
- `{"status":"missing"}`. You waited on an id you never published.

Do not write to the user between `ask` and `wait`. Do not end your turn while `status` is `pending`.

## Security

- Binds to `127.0.0.1` only.
- A random token in the link. Every request needs it. Without it: 401.
- The `Host` header must be the loopback address and port. Otherwise the request is refused.
- A POST must come from the page itself. `Origin` must match.
- An answer must match a published option, or be the text of a text question. A question can be answered once.
- Screenshots: only a question published with `attach` (the try card) takes them. Up to 6 images of 5 MB each, as base64 in the JSON body. The first bytes decide the type (PNG, JPEG, WebP), never the name or the declared type. They are written as `shots/fb-<nonce>-<n>.<ext>`, so the server only ever serves what it wrote itself. Only while such a question is pending may a body exceed 64 KB; every other body over 64 KB gets 413.
- Files are served only from the session folder, and only `report.md` and images in `shots/`.
- `server.json` is mode `0600`.
- The server stops itself after 45 minutes with no request.

## Live workbench

After plan approval, the dashboard shows the current step, an interactive plugin draft, feedback, and the review checklist. The assistant publishes early with `preview --draft`, updates progress and drafts at visible milestones, and uses `session comments` and `session comment` to follow up while it works. Each comment stays associated with the preview version it described. `session coverage` and `session note --source preview` show checks, detected issues, and fixes.

Preview revisions use a random document-only URL inside the dashboard. The sandboxed frame has an opaque origin and restrictive content policy, and its URL carries no dashboard token. Comment submission uses the same token and Origin validation as other dashboard POST requests.


## Clarify a feature request

When a comment, screenshot, or other request needs a decision, write a question JSON file in the session directory. Give it a unique ID starting with `clarify-`, such as `clarify-caption-formats`. Include `title`, `prompt`, and `options` with an `id` and `label` for each choice. For free text use `"input": "text"` and `"options": []`.

Run `session ask --id <clarify-id> --definition <question.json> --out <session>`, then `session wait --id <clarify-id> --out <session>`. The card accepts the developer's answer on the dashboard. After restart, run `session next` or wait for the same ID. Read the answer, implement the selected scope, and reply to the original comment with what changed. For new questions, give each card its own ID. Native application permission prompts still use their app's permission flow.
