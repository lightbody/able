import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { tooManyRequests } from "../worker/rate-limit";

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
afterEach(async () => void (await vi.runAllTimersAsync()));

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

it("waits as long as the Worker asks, over a minute", async () => {
  fetched.mockResolvedValueOnce(tooManyRequests("standard")).mockResolvedValueOnce(new Response("ok"));
  const res = apiFetch("/notes");
  await vi.advanceTimersByTimeAsync(65_000);
  expect(fetched).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(3_000);
  expect((await res).status).toBe(200);
});

it("asks for its headers again before each try, since a token can expire in between", async () => {
  fetched.mockResolvedValueOnce(refused("20")).mockResolvedValueOnce(new Response("ok"));
  let token = 0;
  const res = apiFetch("/notes", { headers: async () => ({ Authorization: `Bearer ${++token}` }) });
  await vi.runAllTimersAsync();
  await res;
  expect(fetched.mock.calls.map(([, init]) => init?.headers)).toEqual([
    { Authorization: "Bearer 1" },
    { Authorization: "Bearer 2" },
  ]);
});

it("tries again sooner when it's asked to, but still shows the whole wait", async () => {
  fetched.mockResolvedValueOnce(tooManyRequests("standard")).mockResolvedValueOnce(new Response("ok"));
  const res = apiFetch("/notes", { retryWithin: 10 });
  await vi.advanceTimersByTimeAsync(9_000);
  expect(fetched).toHaveBeenCalledTimes(1);
  expect(notice()).toContain("Try again in 65 seconds.");
  await vi.advanceTimersByTimeAsync(4_000);
  expect((await res).status).toBe(200);
});

it("isn't kept showing by refused early tries", async () => {
  fetched.mockImplementation(async () => tooManyRequests("standard"));
  // Each time it gives up, the caller soon asks again.
  for (let call = 0; call < 2; call++) {
    const res = expect(apiFetch("/notes", { retryWithin: 5 })).rejects.toThrow(RateLimitedError);
    await vi.advanceTimersByTimeAsync(22_000);
    await res;
  }
  expect(fetched).toHaveBeenCalledTimes(8);
  expect(notice()).toContain("Try again in 65 seconds.");
  await vi.advanceTimersByTimeAsync(22_000);
  expect(notice()).not.toContain("Try again");
});

it("keeps showing the wait that ends last", async () => {
  fetched.mockResolvedValueOnce(refused("65"));
  await expect(apiFetch("/notes", { method: "POST" })).rejects.toThrow(RateLimitedError);

  fetched.mockResolvedValueOnce(refused("3")).mockResolvedValueOnce(new Response("ok"));
  await Promise.all([apiFetch("/notes"), vi.advanceTimersByTimeAsync(6_000)]);
  expect(notice()).toContain("Try again in 65 seconds.");

  fetched.mockResolvedValueOnce(refused("80"));
  await expect(apiFetch("/notes", { method: "POST" })).rejects.toThrow(RateLimitedError);
  expect(notice()).toContain("Try again in 80 seconds.");
  await vi.advanceTimersByTimeAsync(80_000);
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
