import assert from "node:assert/strict";
import { test } from "node:test";
import { isBrowserExtensionError } from "../.claude/skills/uxp-assistant/assets/session-dashboard/preview-errors.mjs";

test("preview ignores browser extension errors and stripped MetaMask rejections", () => {
  const message = "Unhandled promise rejection: Failed to connect to MetaMask";
  assert.equal(isBrowserExtensionError({ message }), true);
  assert.equal(isBrowserExtensionError({ message, stack: "Error\n    at connect (inpage.js:1:42)" }), true);
  assert.equal(isBrowserExtensionError({ message: "Another rejection", stack: "Error\n    at connect (chrome-extension://wallet/inpage.js:1:42)" }), true);
  assert.equal(isBrowserExtensionError({ message, stack: "Error\n    at connect (plugin:///panel.js:1:42)" }), false);
  assert.equal(isBrowserExtensionError({ message: "Unhandled promise rejection: Save failed" }), false);
});
