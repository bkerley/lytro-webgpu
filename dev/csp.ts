// The page's Content-Security-Policy, written into index.html by Vite.
import type { Plugin } from "vite";

/**
 * `dev` adds only what Vite's own client needs: a WebSocket for live reload,
 * injected <style> tags, and a blob: worker that waits for the server to return.
 * A build makes no requests of its own, so it may make none at all.
 */
export function contentSecurityPolicy(dev: boolean): string {
  const policy: Record<string, string> = {
    "default-src": "'self'",
    "script-src": "'self'",
    "worker-src": dev ? "'self' blob:" : "'self'",
    "style-src": dev ? "'self' 'unsafe-inline'" : "'self'",
    "img-src": "'self' blob:",
    "connect-src": dev ? "'self'" : "'none'",
    "object-src": "'none'",
    "form-action": "'none'",
    "base-uri": "'none'",
  };
  return Object.entries(policy)
    .map(([directive, sources]) => `${directive} ${sources}`)
    .join("; ");
}

export function csp(): Plugin {
  let dev = false;
  return {
    name: "csp",
    config(_, { command, isPreview }) {
      dev = command === "serve" && !isPreview; // preview serves the built page
    },
    transformIndexHtml(html) {
      // never let a page go out with the placeholder, which allows everything
      if (!html.includes("%CSP%")) throw new Error("index.html has no %CSP% placeholder");
      return html.replace("%CSP%", contentSecurityPolicy(dev));
    },
  };
}
