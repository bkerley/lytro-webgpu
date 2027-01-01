import { describe, expect, it } from "vitest";
import { contentSecurityPolicy } from "../dev/csp";

describe("content security policy", () => {
  it("lets a build connect to nothing and run no inline code", () => {
    const built = contentSecurityPolicy(false);
    expect(built).toContain("connect-src 'none'");
    expect(built).not.toMatch(/unsafe|\*/);
    expect(built).toContain("worker-src 'self';");
  });

  it("lets the dev server's live reload work", () => {
    expect(contentSecurityPolicy(true)).toContain("connect-src 'self'");
  });
});
