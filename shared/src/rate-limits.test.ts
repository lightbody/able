import { describe, expect, it } from "vitest";
import { limitFor, LIMITS, type RouteLimit } from "./rate-limits.js";

const routes: RouteLimit[] = [
  { method: "POST", path: "/live/:view", limit: "standard" },
  { method: "POST", path: "/export", limit: "costly" },
  { method: "GET", path: "/report/:id", limit: "costly" },
];
const name = (method: string, path: string) => limitFor(method, path, routes).name;

describe("limitFor", () => {
  it("goes by the method when a route isn't listed", () => {
    for (const method of ["GET", "HEAD", "OPTIONS"]) expect(name(method, "/notes")).toBe("standard");
    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) expect(name(method, "/notes")).toBe("write");
  });

  it("finds a listed route by a request's path or by the route's own pattern", () => {
    expect(name("POST", "/live/notes")).toBe("standard");
    expect(name("POST", "/live/:view")).toBe("standard");
    expect(name("HEAD", "/report/7")).toBe("costly");
    expect(name("GET", "/export")).toBe("standard");
  });

  it("matches whole paths only", () => {
    for (const path of ["/live", "/live/", "/live/a/b", "/x/live/a"]) expect(name("POST", path)).toBe("write");
  });

  it("counts each costly route apart, and the others together", () => {
    const counter = (method: string, path: string) => limitFor(method, path, routes).counter;
    expect(counter("GET", "/report/1")).toBe(counter("HEAD", "/report/2"));
    expect(counter("GET", "/report/1")).not.toBe(counter("POST", "/export"));
    expect(counter("POST", "/a")).toBe(counter("DELETE", "/b"));
    expect(counter("POST", "/a")).not.toBe(counter("GET", "/a"));
  });

  it("gives the limit's number", () => {
    expect(limitFor("POST", "/export", routes).max).toBe(LIMITS.costly.max);
  });
});
