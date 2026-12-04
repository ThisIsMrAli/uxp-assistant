import fs from "node:fs";
import path from "node:path";
import { resolvePlan } from "./flow.mjs";
import { hostLabel } from "./intent.mjs";
import { pluginManifest, previewPending } from "./preview.mjs";
import { emptySession, mutate, readMerged, setStep } from "../runtime/lib/session.mjs";

const askId = "adobe-automation";
export const adobeStep = {
  id: "adobe-check", label: "Optional Adobe app test", optional: true,
  hint: "With your approval, the assistant can use UXP Developer Tools and the target Adobe app.",
  command: "node scripts/skill.mjs adobe-check",
  say: "Check whether native app controls and the target app are available. Run adobe-check --capability available --agent <chat app> to offer the optional test, or adobe-check --capability unavailable to proceed to manual feedback. Follow the permission handoff in SKILL.md."
};

export function pendingAdobeCheck(session) {
  const choice = session.asks.find((ask) => ask.id === askId);
  return choice && session.steps.some((step) => step.id === adobeStep.id && !["done", "skipped"].includes(step.status));
}

export async function runAdobeCheck(out, { capability, agent, result, evidence, ask } = {}) {
  const session = readMerged(out);
  const check = session.steps.find((step) => step.id === "check");
  if (check?.status !== "done" || previewPending(session)) throw new Error("Complete check and the browser preview step before Adobe app testing.");
  if (session.previewComments.some((comment) => !comment.reply)) throw new Error("Address queued preview comments before Adobe app testing.");
  const consent = session.asks.find((item) => item.id === askId);
  const host = hostLabel(resolvePlan(out).host);
  const manifest = session.previewCapture?.checkedAt === check.endedAt
    ? session.previewCapture.manifest || pluginManifest(session.addon.path)
    : pluginManifest(session.addon.path);
  const buildKey = Date.parse(check.endedAt).toString(36);
  const permissions = [
    { id: `clarify-adobe-udt-${buildKey}`, app: "UXP Developer Tools", task: "add and load the checked local plugin build" },
    { id: `clarify-adobe-host-${buildKey}`, app: host, task: "open the plugin panel and run a smoke test with disposable data" }
  ];
  const answerFor = (id) => session.asks.find((item) => item.id === id)?.answer;
  const approved = permissions.every(({ id }) => answerFor(id) === "approve");
  async function publish(definition) {
    const file = path.join(out, `${definition.id}-ask.json`);
    fs.writeFileSync(file, `${JSON.stringify(definition, null, 2)}\n`);
    return { ok: true, ...await ask(file, definition.id) };
  }
  const record = (status, detail) => {
    mutate(out, (draft) => {
      draft.hostCheck = { status, evidence: detail, checkedAt: check.endedAt };
    });
    setStep(out, adobeStep.id, status === "verified" ? "done" : status === "failed" ? "running" : "skipped", detail);
    return { ok: true, result: status, evidence: detail, hostExecuted: status === "verified" };
  };
  if (result) {
    if (consent?.answer !== "automatic") throw new Error("The developer must opt in before you record an automated Adobe test.");
    if (!["verified", "blocked", "failed"].includes(result) || typeof evidence !== "string" || !evidence.trim()) {
      throw new Error("Pass --result verified, blocked, or failed and describe the observed result with --evidence.");
    }
    if (result !== "blocked" && !approved) throw new Error("Both app consent cards must be approved for this build.");
    if (result === "verified" && !fs.existsSync(manifest)) throw new Error("The tested plugin manifest is no longer available.");
    const saved = record(result, evidence.trim().slice(0, 4000));
    return result === "failed" ? { ...saved, next: "Record the observed issue, fix the plugin, run check and browser review again, then retry the optional host test or record the blocker." } : saved;
  }
  if (!session.steps.some((step) => step.id === adobeStep.id)) {
    mutate(out, (draft) => {
      const index = draft.steps.findIndex((step) => step.id === "try");
      draft.steps.splice(index, 0, emptySession([adobeStep]).steps[0]);
      draft.askSteps[askId] = adobeStep.id;
    });
  }
  if (consent?.answer === "manual") return record("declined", "Automatic Adobe testing declined. Manual host feedback is available.");
  if (consent?.status === "pending") return { ok: true };
  if (capability === "unavailable") return record("unavailable", "Native app controls or the target Adobe app are unavailable. Manual host feedback is available.");
  if (consent?.answer === "automatic") {
    if (session.hostCheck?.checkedAt === check.endedAt && ["verified", "blocked"].includes(session.hostCheck.status)) {
      return { ok: true, result: session.hostCheck.status, evidence: session.hostCheck.evidence, hostExecuted: session.hostCheck.status === "verified" };
    }
    for (const { id, app, task } of permissions) {
      const answer = answerFor(id);
      if (answer === "decline") return record("declined", `Permission to use ${app} was declined. Manual host feedback is available.`);
      if (answer === "approve") continue;
      if (session.asks.some((item) => item.id === id && item.status === "pending")) return { ok: true };
      setStep(out, adobeStep.id, "waiting", `Waiting for consent to use ${app}`);
      return publish({
        id, title: `Allow ${app} for this test?`,
        prompt: `May the assistant use ${app} to ${task}?`,
        options: [
          { id: "approve", label: `Allow ${app}` },
          { id: "decline", label: "Continue without automation" }
        ]
      });
    }
    setStep(out, adobeStep.id, "running", "Both app consent cards approved", { doing: "Preparing the Adobe smoke test" });
    return {
      ok: true, consent: true, host, manifest,
      next: `Both app consent cards are approved. Load ${manifest} in UXP Developer Tools, open the panel in ${host}, and run a safe smoke test. Use a disposable document for edits. If a native tool or OS displays its own permission prompt, let the developer handle that prompt where it appears. Do not open an additional chat question. If access is blocked, record --result blocked. See references/adobe-check.md.`
    };
  }
  if (capability !== "available" || typeof agent !== "string" || !agent.trim()) {
    return { ok: false, next: "Use adobe-check --capability available --agent <chat app> when both native apps can be controlled, or --capability unavailable to continue with manual Adobe feedback." };
  }
  if (!fs.existsSync(manifest)) return record("unavailable", "The built plugin manifest is unavailable. Continue with manual host feedback.");
  const chat = agent.trim().slice(0, 80);
  const definition = {
    id: askId,
    title: "Run an optional Adobe app test?",
    prompt: `${chat} can try loading this build in ${host} using UXP Developer Tools. If you opt in, review the two app consent cards in this session. You can decline either request and continue with manual feedback.`,
    options: [
      { id: "automatic", label: "Test in the Adobe app", detail: "Review separate consent cards for each app.", awaitResult: true, then: "Run adobe-check again to start the separate app permission requests. This choice only opts in to the workflow." },
      { id: "manual", label: "Continue without automation", detail: "Keep the browser results and continue to manual Adobe app feedback.", awaitResult: true, then: "Run adobe-check again to record the choice and continue." }
    ]
  };
  return publish(definition);
}
