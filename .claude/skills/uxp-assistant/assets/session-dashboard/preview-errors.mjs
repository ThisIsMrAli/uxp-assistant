const extensionURL = /\b(?:chrome|moz|safari-web)-extension:\/\//i;

export function isBrowserExtensionError({ message, source, stack }) {
  if (extensionURL.test(source || "")) return true;
  const frames = typeof stack === "string" ? stack.split("\n").filter((line) => /^\s*at\s|@.*:\d+/.test(line)) : [];
  if (extensionURL.test(frames[0] || "")) return true;

  // Some injected MetaMask scripts expose only this rejection or an inpage.js stack.
  // Preserve a same-worded rejection when the event identifies plugin code.
  return message === "Unhandled promise rejection: Failed to connect to MetaMask"
    && !source
    && (!frames.length || /(?:^|[\s(/@])inpage\.js(?::\d+){1,2}\)?$/.test(frames[0]));
}
