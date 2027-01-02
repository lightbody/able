import { expect, it } from "vitest";
import { addressKey, overLimit } from "./rate-limit.ts";

const from = (ip: string) => addressKey(new Request("https://app.example", { headers: { "CF-Connecting-IP": ip } }));

it("counts an IPv4 address, and an IPv6 /64 network, as one", () => {
  expect(from("203.0.113.1")).toBe("203.0.113.1");
  expect(from("2001:db8:1:2:aaaa::1")).toBe(from("2001:db8:1:2:bbbb:0:0:2"));
  expect(from("2001:db8::1")).toBe(from("2001:db8::ffff:2"));
  expect(from("2001:db8:1:2::1")).not.toBe(from("2001:db8:1:3::1"));
});

it("lets requests through when the limiter is missing or fails", async () => {
  expect(await overLimit(undefined, "a")).toBe(false);
  expect(await overLimit({ limit: () => Promise.reject(new Error("down")) }, "a")).toBe(false);
  expect(await overLimit({ limit: async () => ({ success: false }) }, "a")).toBe(true);
});
