import { afterEach, describe, expect, it } from "vitest";
import { SECRET_PATHS, scrub, scrubText } from "./privacy";

afterEach(() => {
  SECRET_PATHS.length = 0;
});

describe("scrub", () => {
  it("redacts an OAuth return's code and state, and a token", () => {
    expect(scrubText("https://app.example/?code=abc&state=def")).toBe(
      "https://app.example/?code=:redacted&state=:redacted",
    );
    expect(scrubText("/reset?x=1&token=t0k#top")).toBe("/reset?x=1&token=:redacted#top");
  });

  it("redacts other tokens, a query string on its own, and a fragment", () => {
    expect(scrubText("/login?invitation_token=inv")).toBe("/login?invitation_token=:redacted");
    expect(scrubText("code=abc&x=1")).toBe("code=:redacted&x=1");
    expect(scrubText("/#access_token=abc&x=1")).toBe("/#access_token=:redacted&x=1");
  });

  it("leaves other query values alone", () => {
    expect(scrubText("/tasks?day=2026-12-21&encode=1")).toBe("/tasks?day=2026-12-21&encode=1");
  });

  it("redacts the segment after a registered secret path", () => {
    SECRET_PATHS.push("/invite/");
    expect(scrubText("https://app.example/invite/s3cret?code=x")).toBe(
      "https://app.example/invite/:redacted?code=:redacted",
    );
    expect(scrubText("/invites/s3cret")).toBe("/invites/s3cret");
  });

  it("walks nested objects and arrays, and keeps other objects as they are", () => {
    SECRET_PATHS.push("/invite/");
    const when = new Date(0);
    const event = {
      properties: { $current_url: "/invite/abc?state=s", count: 3 },
      snapshots: [{ type: 4, data: { href: "/invite/abc" } }],
      timestamp: when,
    };
    const out = scrub(event);
    expect(out.properties.$current_url).toBe("/invite/:redacted?state=:redacted");
    expect(out.snapshots[0].data.href).toBe("/invite/:redacted");
    expect(out.properties.count).toBe(3);
    expect(out.timestamp).toBe(when);
    expect(JSON.stringify(out)).not.toMatch(/abc/);
  });
});
