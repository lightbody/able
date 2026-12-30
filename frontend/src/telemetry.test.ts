import { afterEach, expect, it, vi } from "vitest";
import backendPrivacy from "../../backend/src/privacy.ts?raw"; // able:only backend
import privacy from "./privacy.ts?raw"; // able:only backend
import { initTelemetry } from "./telemetry";

vi.hoisted(() => vi.stubEnv("VITE_API_URL", "https://api.example")); // able:only backend
const initializeFaro = vi.hoisted(() => vi.fn());
const getWebInstrumentations = vi.hoisted(() => vi.fn(() => []));
vi.mock("@grafana/faro-web-sdk", () => ({
  initializeFaro,
  faro: { api: { setUser() {}, resetUser() {} } },
  FetchTransport: class {
    send() {}
  },
  TransportItemType: { EXCEPTION: "exception" },
  getWebInstrumentations,
}));
vi.mock("@grafana/faro-web-tracing", () => ({ TracingInstrumentation: class {} }));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("scrubs secrets in URLs from every item Faro sends", async () => {
  vi.stubEnv("VITE_GRAFANA_FARO_URL", "https://faro.example/collect/key");
  vi.stubGlobal("location", { origin: "https://app.example" });
  await initTelemetry();
  const { beforeSend } = initializeFaro.mock.calls[0][0];
  const sent = beforeSend({
    type: "event",
    payload: { attributes: { "http.url": "https://api.example/x?token=s3cret" } },
    meta: { page: { url: "https://app.example/?code=s3cret&state=s3cret" } },
  });
  expect(sent.meta.page.url).toBe("https://app.example/?code=:redacted&state=:redacted");
  expect(JSON.stringify(sent)).not.toContain("s3cret");
});

it("leaves Faro's navigation events off", async () => {
  vi.stubEnv("VITE_GRAFANA_FARO_URL", "https://faro.example/collect/key");
  vi.stubGlobal("location", { origin: "https://app.example" });
  await initTelemetry();
  expect(getWebInstrumentations).toHaveBeenLastCalledWith({ trackNavigation: false });
});

// able:begin backend
// The backend can't import from frontend/, so it has its own copy. A secret
// path registered in only one would leak from the other.
it("uses the same privacy.ts as the backend", () => {
  expect(backendPrivacy).toBe(privacy);
});
// able:end
