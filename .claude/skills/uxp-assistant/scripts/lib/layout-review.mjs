import { createHash } from "node:crypto";
import { addShot, mutate, readMerged } from "../runtime/lib/session.mjs";

export async function measurePanel(frame) {
  return frame.locator("html").evaluate((root) => {
    const viewport = { width: root.clientWidth, height: root.clientHeight };
    const findings = [];
    const interactive = "button,input:not([type=hidden]),select,textarea,a[href],[role=button],[role=tab],[role=checkbox],sp-button,sp-action-button,sp-picker,sp-textfield,sp-textarea,sp-checkbox,sp-switch,sp-slider";
    const dialog = [...document.querySelectorAll('dialog[open],[role="dialog"][aria-modal="true"],[aria-modal="true"]')]
      .reverse().find(isVisible);
    const selector = (element) => {
      if (element.id) return "#" + CSS.escape(element.id);
      const parent = element.parentElement;
      const same = parent ? [...parent.children].filter((child) => child.localName === element.localName) : [];
      const part = element.localName + (same.length > 1 ? ":nth-of-type(" + (same.indexOf(element) + 1) + ")" : "");
      return parent && parent !== document.body ? selector(parent) + " > " + part : part;
    };
    const label = (element) => (element.getAttribute("aria-label") || element.getAttribute("label") ||
      element.getAttribute("alt") || element.innerText || element.getAttribute("placeholder") || selector(element))
      .trim().replace(/\s+/g, " ").slice(0, 65);
    const add = (code, element, message, rect = element.getBoundingClientRect()) => {
      if (findings.length === 12) return;
      findings.push({ code, selector: selector(element), message, rect: { x: rect.left, y: rect.top, width: rect.width, height: rect.height } });
    };

    function isVisible(element) {
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      return rect.width > 1 && rect.height > 1 && style.display !== "none" && style.visibility === "visible"
        && Number(style.opacity) !== 0 && !element.closest("[hidden],[inert],[aria-hidden=true]");
    }

    const scrolling = document.scrollingElement || root;
    const extra = scrolling.scrollWidth - viewport.width;
    if (!dialog && extra > 4) {
      const candidates = [...document.body.querySelectorAll("*")].filter((element) =>
        element instanceof HTMLElement && isVisible(element) && element.getBoundingClientRect().right > viewport.width + 4 &&
        !element.parentElement?.closest("svg") && ![...parents(element)].some((parent) =>
          parent !== scrolling && ["auto", "scroll", "hidden", "clip"].includes(getComputedStyle(parent).overflowX)));
      const edge = candidates.at(-1) || document.body;
      add("horizontal-overflow", edge, `Panel content extends ${Math.round(extra)} px past its right edge and requires sideways scrolling.`);
    }

    const scope = dialog || document.body;
    if (dialog) {
      const box = dialog.getBoundingClientRect();
      const style = getComputedStyle(dialog);
      const exceedsWidth = box.width - viewport.width > 4 && !["auto", "scroll"].includes(style.overflowX);
      const exceedsHeight = box.height - viewport.height > 4 && !["auto", "scroll"].includes(style.overflowY);
      if (exceedsWidth || exceedsHeight) add("oversize-dialog", dialog, `“${label(dialog)}” is larger than the panel and its outer container does not scroll.`);
    }
    for (const image of scope?.querySelectorAll("img[src]") || []) {
      if (isVisible(image) && image.complete && image.naturalWidth === 0) add("broken-image", image, `Image “${label(image)}” failed to load.`);
    }
    for (const text of scope?.querySelectorAll("label,sp-heading,sp-detail,sp-body,button,[role=button]") || []) {
      if (!isVisible(text) || !(text.innerText || text.textContent || "").trim()) continue;
      const style = getComputedStyle(text);
      const cutsX = ["hidden", "clip"].includes(style.overflowX) && text.scrollWidth > text.clientWidth + 4;
      const cutsY = ["hidden", "clip"].includes(style.overflowY) && text.scrollHeight > text.clientHeight + 4;
      if ((cutsX || cutsY) && style.textOverflow !== "ellipsis") add("clipped-text", text, `The text “${label(text)}” extends beyond its container and is cut off.`);
    }

    for (const control of scope?.querySelectorAll(interactive) || []) {
      if (!isVisible(control) || control.parentElement?.closest(interactive)) continue;
      const rect = control.getBoundingClientRect();
      if (rect.bottom < 0 || rect.top > viewport.height || rect.right < 0 || rect.left > viewport.width) continue;
      const name = label(control);
      let clipped = false;
      for (const parent of parents(control)) {
        const style = getComputedStyle(parent);
        const bounds = parent.getBoundingClientRect();
        const left = bounds.left + parent.clientLeft, top = bounds.top + parent.clientTop;
        const cutsX = ["hidden", "clip"].includes(style.overflowX)
          && (rect.left < left - 4 || rect.right > left + parent.clientWidth + 4);
        const cutsY = ["hidden", "clip"].includes(style.overflowY)
          && (rect.top < top - 4 || rect.bottom > top + parent.clientHeight + 4);
        if (cutsX || cutsY) {
          add("clipped-control", control, `“${name}” is clipped by ${selector(parent)}.`);
          clipped = true;
          break;
        }
      }
      if (clipped || control.matches("[disabled],[aria-disabled=true]") || getComputedStyle(control).pointerEvents === "none") continue;
      const points = [0.25, 0.5, 0.75]
        .map((fraction) => [rect.left + rect.width * fraction, rect.top + rect.height / 2])
        .filter(([x, y]) => x > 0 && x < viewport.width && y > 0 && y < viewport.height);
      const covers = points.map(([x, y]) => document.elementFromPoint(x, y)).filter(Boolean);
      const targets = covers.filter((top) => top === control || control.contains(top) || top.contains(control));
      if (covers.length >= 2 && !targets.length && covers.every((top) => top === covers[0] || covers[0].contains(top))) {
        const cover = covers[0];
        if (isVisible(cover) && ![...parents(control)].some((parent) => {
          const style = getComputedStyle(parent);
          return ["auto", "scroll"].includes(style.overflowX) || ["auto", "scroll"].includes(style.overflowY);
        })) add("covered-control", control, `“${name}” is covered by ${selector(cover)} at multiple points.`);
      }
    }

    function* parents(element) {
      for (let parent = element.parentElement; parent; parent = parent.parentElement) yield parent;
    }
    return findings;
  });
}

export async function showMarks(frame, findings) {
  await frame.locator("html").evaluate((root, items) => {
    const layer = document.createElement("div");
    layer.dataset.uxpReviewMarks = "";
    layer.setAttribute("popover", "manual");
    layer.style.cssText = "all:initial;position:fixed;inset:0;width:100vw;height:100vh;margin:0;padding:0;border:0;background:none;pointer-events:none;z-index:2147483647;overflow:hidden";
    items.forEach(({ rect }, index) => {
      const box = document.createElement("span");
      const left = Math.min(Math.max(2, rect.x), root.clientWidth - 13);
      const top = Math.min(Math.max(2, rect.y), root.clientHeight - 13);
      const width = Math.max(10, Math.min(rect.width + rect.x - left, root.clientWidth - left - 2));
      const height = Math.max(10, Math.min(rect.height + rect.y - top, root.clientHeight - top - 2));
      box.style.cssText = `position:absolute;left:${left}px;top:${top}px;width:${width}px;height:${height}px;border:2px solid #fa294b;box-sizing:border-box;`;
      const number = document.createElement("b");
      number.textContent = String(index + 1);
      number.style.cssText = "display:block;width:18px;height:18px;background:#d70029;color:white;text-align:center;font:700 12px/18px system-ui";
      box.append(number);
      layer.append(box);
    });
    root.append(layer);
    layer.showPopover();
  }, findings);
}

export async function hideMarks(frame) {
  await frame.locator("html").evaluate(() => document.querySelector("[data-uxp-review-marks]")?.remove());
}

export function syncLayoutReview(out, scans) {
  const prior = readMerged(out)?.previewMeasured || [];
  const seen = new Map(scans.map((scan) => [scan.scope, scan]));
  const current = new Map();
  for (const scan of scans) {
    if (!scan.findings.length) continue;
    const shot = addShot(out, { file: scan.capture, label: scan.screen, kind: "review", auto: true }).shot.file;
    scan.findings.forEach((finding, index) => {
      const key = [scan.panel, scan.state, finding.code, finding.selector].join("\0");
      const id = `ui-${createHash("sha256").update(key).digest("hex").slice(0, 14)}`;
      const item = current.get(id) || { id, panel: scan.panel, screen: scan.state, code: finding.code, selector: finding.selector, status: "open", occurrences: [] };
      item.occurrences.push({ scope: scan.scope, screen: scan.screen, message: finding.message, shot, number: index + 1 });
      current.set(id, item);
    });
  }
  const verificationShots = new Map();
  const combined = prior.map((item) => {
    const matched = current.get(item.id);
    current.delete(item.id);
    if (item.status === "fixed" && !matched) return item;
    const occurrences = [...(matched?.occurrences || []), ...item.occurrences.filter((hit) => !seen.has(hit.scope))];
    if (occurrences.length) return { ...item, status: item.status === "deferred" ? "deferred" : "open", occurrences, verification: null };
    const verification = seen.get(item.occurrences[0].scope);
    let evidence = null;
    if (verification?.cleanCapture) {
      if (!verificationShots.has(verification.scope)) {
        verificationShots.set(verification.scope, addShot(out, { file: verification.cleanCapture, label: verification.screen, kind: "review", auto: true }).shot.file);
      }
      evidence = { screen: verification.screen, shot: verificationShots.get(verification.scope) };
    }
    return { ...item, status: "fixed", verification: evidence };
  }).concat([...current.values()]);
  return mutate(out, (session) => { session.previewMeasured = combined; }).previewMeasured;
}
