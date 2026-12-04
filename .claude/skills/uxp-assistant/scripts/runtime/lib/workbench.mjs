import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { appendAnswerLine, mutate, now, readMerged, saveFeedbackImages, withSessionLock } from "./session.mjs";

export const commentKinds = {
  fix: "Bug fix",
  polish: "Polish",
  redesign: "Redesign",
  feature: "Feature request"
};
export const PREVIEW_COMMENT_IMAGES = 3;
const identifier = /^[a-f0-9]{32}$/;
const commentId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;

export function workbenchOpen(session) {
  if (session?.mode !== "dashboard" || !session.steps.some((step) => step.id === "implement")) return false;
  const plan = session.asks.find((ask) => ask.id === "plan" && ask.status === "answered");
  return (plan?.answer === "build" || (plan?.answer === "change" && session.asks.some((ask) => ask.id === "tweak" && ask.status === "answered")))
    && session.steps.find((step) => step.id === "done")?.status !== "done";
}

export function acceptsComments(session) {
  return workbenchOpen(session) && !session.asks.some((ask) => ask.id === "feedback" && ask.status === "pending");
}

export function previewDocument(out, id) {
  return typeof id === "string" && identifier.test(id) ? path.join(out, "live-preview", `${id}.html`) : null;
}

export function publishLivePreview(out, html, { draft, panel, label, width, height, narrowWidth, narrowHeight }, revisionId) {
  const id = crypto.randomBytes(16).toString("hex");
  const file = previewDocument(out, id);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, html, { mode: 0o600, flag: "wx" });
  return mutate(out, (session) => {
    const published = { id, panel, label, width, height, narrowWidth, narrowHeight };
    if (revisionId) {
      if (session.livePreview?.id !== revisionId) throw new Error("Another preview revision was published.");
      session.livePreview.panels.push(published);
    } else {
      session.livePreview = {
        ...published, revision: (session.livePreview?.revision || 0) + 1, at: now(),
        draft: Boolean(draft), panels: [published]
      };
    }
  }).livePreview;
}

export function postComment(out, body) {
  const { kind, id, preview, revision, theme, size, panel, width, height } = body || {};
  const text = typeof body?.text === "string" ? body.text.trim() : "";
  const images = body?.images === undefined ? [] : body.images;
  if (!Object.hasOwn(commentKinds, kind) || typeof id !== "string" || !commentId.test(id) ||
      !Array.isArray(images) || images.length > PREVIEW_COMMENT_IMAGES || (!text && !images.length) || text.length > 4000) {
    return { status: 400, error: "Choose a feedback type and send a comment, up to three screenshots, or both." };
  }
  if (preview) {
    const file = previewDocument(out, preview);
    if (!file || !fs.existsSync(file) || !Number.isSafeInteger(revision) || revision < 1
        || !["dark", "light"].includes(theme) || !["preferred", "narrow", "custom"].includes(size)
        || (size === "custom" && ![width, height].every((dimension) => Number.isSafeInteger(dimension) && dimension > 0))) {
      return { status: 400, error: "That preview reference is unavailable. Refresh the dashboard and try again." };
    }
  }
  return withSessionLock(out, () => {
    const session = readMerged(out);
    if (!acceptsComments(session)) return { status: 409, error: "Use the Adobe app feedback card when it is open. Live comments are available during the build." };
    if (session.previewComments.some((comment) => comment.id === id)) return { status: 200, id };
    if (session.previewComments.length >= 250) return { status: 409, error: "This session has reached its comment limit. Send further feedback in chat." };
    let attachments;
    try {
      attachments = saveFeedbackImages(out, { nonce: id.replaceAll("-", "") }, images.map((item) => {
        if (typeof item?.data !== "string") throw new Error("A screenshot is missing image data.");
        return Buffer.from(item.data.replace(/^data:[^,]*,/, ""), "base64");
      }));
    } catch (error) {
      return { status: 400, error: error.message };
    }
    appendAnswerLine(out, {
      type: "preview-comment", id, sessionStartedAt: session.startedAt, at: now(), kind, text,
      ...(attachments.length ? { images: attachments } : {}),
      ...(preview ? { preview, revision, theme, size, panel: typeof panel === "string" ? panel.slice(0, 160) : "" } : {}),
      ...(preview && size === "custom" ? { width, height } : {})
    });
    return { status: 201, id };
  });
}

export function replyToComment(out, id, reply) {
  const text = typeof reply === "string" ? reply.trim() : "";
  if (!text || text.length > 4000) throw new Error("Pass --reply with a short result or a scope decision.");
  const comment = readMerged(out)?.previewComments.find((item) => item.id === id);
  if (!comment) throw new Error("No preview comment matches that id. Run session comments.");
  mutate(out, (session) => {
    (session.previewReplies ||= {})[id] = { text, at: now() };
  });
  return { ...comment, reply: { text } };
}

export function recordCoverage(out, { id, label, status, evidence }) {
  if (typeof id !== "string" || !/^[a-z0-9][a-z0-9-]{0,79}$/.test(id)) throw new Error("Use a lowercase hyphenated coverage id.");
  if (!["pending", "checking", "passed", "issue", "host"].includes(status)) {
    throw new Error("Use --status pending, checking, passed, issue, or host.");
  }
  const description = typeof label === "string" ? label.trim() : "";
  const detail = typeof evidence === "string" ? evidence.trim() : "";
  if (description.length > 160 || detail.length > 1200) throw new Error("Keep the label under 160 characters and the evidence under 1,200.");
  if (["passed", "issue", "host"].includes(status) && !detail) throw new Error("Pass --evidence with what you observed or what Adobe app behavior needs testing.");
  return mutate(out, (session) => {
    const coverage = (session.previewCoverage ||= []);
    const index = coverage.findIndex((item) => item.id === id);
    if (index < 0 && !description) throw new Error("Pass --label when adding a review item.");
    const check = session.steps.find((step) => step.id === "check");
    const capture = session.previewCapture;
    const item = {
      id, label: description || coverage[index].label, status, evidence: detail,
      checkedAt: check?.status === "done" && capture?.checkedAt === check.endedAt ? check.endedAt : null,
      at: now()
    };
    if (index >= 0) coverage[index] = item;
    else coverage.push(item);
  }).previewCoverage.find((item) => item.id === id);
}

export function pendingCoverage(session, checkedAt) {
  return (session.previewCoverage || []).filter((item) =>
    !["passed", "host"].includes(item.status) || item.checkedAt !== checkedAt);
}
