import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.stubGlobal("window", { location: { origin: "https://app.example" } });
const { apiFetch, RateLimitedError } = await import("./api");
const { RateLimitNotice } = await import("./RateLimitNotice");

const refused = (retryAfter?: string) =>
  new Response("{}", { status: 429, headers: retryAfter ? { "Retry-After": retryAfter } : {} });
const notice = () => renderToStaticMarkup(<RateLimitNotice />);
const fetched = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", fetched.mockReset());
});
afterEach(async () => {
  await vi.runAllTimersAsync();
  vi.useRealTimers();
});

it("waits as long as it's asked to, then reads again", async () => {
  fetched.mockResolvedValueOnce(refused("20")).mockResolvedValueOnce(new Response("ok"));
  const res = apiFetch("/notes?page=2");
  await vi.advanceTimersByTimeAsync(19_000);
  expect(fetched).toHaveBeenCalledTimes(1);
  expect(notice()).toContain("Try again in 20 seconds.");

  await vi.advanceTimersByTimeAsync(4_000);
  expect(await (await res).text()).toBe("ok");
  expect(fetched.mock.calls.map(([url]) => url)).toEqual(Array(2).fill("https://app.example/api/notes?page=2"));
  expect(notice()).not.toContain("Try again");
});

it("gives up on a read after three more tries", async () => {
  fetched.mockImplementation(async () => refused("1"));
  const res = expect(apiFetch("/notes")).rejects.toThrow(RateLimitedError);
  await vi.runAllTimersAsync();
  await res;
  expect(fetched).toHaveBeenCalledTimes(4);
});

it("never sends a write again by itself", async () => {
  fetched.mockImplementation(async () => refused());
  await expect(apiFetch("/notes", { method: "post" })).rejects.toThrow(RateLimitedError);
  expect(notice()).toContain("Try again in 60 seconds.");
  await vi.runAllTimersAsync();
  expect(fetched).toHaveBeenCalledTimes(1);
});

it("stops waiting when the caller cancels", async () => {
  fetched.mockImplementation(async () => refused("20"));
  const cancel = new AbortController();
  const res = expect(apiFetch("/notes", { signal: cancel.signal })).rejects.toThrow("gone");
  await vi.advanceTimersByTimeAsync(1_000);
  cancel.abort(new Error("gone"));
  await res;
  await vi.runAllTimersAsync();
  expect(fetched).toHaveBeenCalledTimes(1);
});

// able:begin postgres
it("renews a live query again by itself", async () => {
  fetched.mockResolvedValueOnce(refused("1")).mockResolvedValueOnce(new Response("ok"));
  const res = apiFetch("/live/greetings", { method: "POST" });
  await vi.runAllTimersAsync();
  expect((await res).status).toBe(200);
});
// able:end
