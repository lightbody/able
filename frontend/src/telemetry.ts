// Real-user monitoring with Grafana Faro (Grafana Cloud Frontend
// Observability): page loads, Web Vitals, JS errors, console errors, and
// fetch() traces.
// able:begin backend
// Their `traceparent` header joins each API call to the backend's own trace
// in Tempo.
// able:end
//
// Off unless VITE_GRAFANA_FARO_URL is set at build time (frontend.yml passes
// deploy.env's GRAFANA_FARO_URL). The collector URL is public by design: it
// only accepts data for this one app, and it ships in the bundle. Faro is
// loaded as a separate chunk so an unconfigured build doesn't pay for it.
//
// Exceptions go to the telemetry proxy on our own origin
// (functions/telemetry/collect.ts) instead: it maps their minified stacks
// back to the source and adds each one's fingerprint before forwarding them
// to the same collector. Everything else goes to the collector directly.
//
// Every item carries the page's URL, so secrets in URLs are scrubbed from
// all of them (privacy.ts) before either transport sees them.

import { BASE } from "./api"; // able:only backend
import { scrub } from "./privacy";

// able:begin auth
type Faro = typeof import("@grafana/faro-web-sdk").faro;

let faro: Faro | undefined;
let pendingUserId: string | null | undefined;
// able:end

// able:begin backend
function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
// able:end

type TransportItem = import("@grafana/faro-web-sdk").TransportItem;
type Transport = import("@grafana/faro-web-sdk").Transport;

/** A transport that sends only the items `keep` picks. */
function onlyItems<T extends Transport>(transport: T, keep: (item: TransportItem) => boolean): T {
  const send = transport.send.bind(transport);
  transport.send = (items) => {
    const kept = (Array.isArray(items) ? items : [items]).filter(keep);
    return kept.length > 0 ? send(kept) : undefined;
  };
  return transport;
}

export async function initTelemetry(): Promise<void> {
  const url = import.meta.env.VITE_GRAFANA_FARO_URL;
  if (!url) return;

  const [sdk, { TracingInstrumentation }] = await Promise.all([
    import("@grafana/faro-web-sdk"),
    import("@grafana/faro-web-tracing"),
  ]);
  const namespace = import.meta.env.VITE_OTEL_SERVICE_NAMESPACE || "myapp";
  const isException = (item: TransportItem) => item.type === sdk.TransportItemType.EXCEPTION;

  sdk.initializeFaro({
    transports: [
      onlyItems(new sdk.FetchTransport({ url }), (item) => !isException(item)),
      onlyItems(new sdk.FetchTransport({ url: new URL("/telemetry/collect", location.origin).href }), isException),
    ],
    beforeSend: (item) => scrub(item),
    app: {
      name: `${namespace}-frontend`,
      namespace,
      version: import.meta.env.VITE_APP_VERSION,
      environment: import.meta.env.VITE_DEPLOY_ENVIRONMENT,
    },
    instrumentations: [
      // Faro 2.16 and later also send a "faro.navigation" event, with both
      // URLs, for each page change unless told not to.
      ...sdk.getWebInstrumentations({ trackNavigation: false }),
      new TracingInstrumentation({
        instrumentationOptions: {
          // able:begin backend
          // Cross-origin, so only calls to our own backend get a traceparent
          // header (never another service). The backend's CORS reflects
          // requested headers, so the preflight allows it.
          propagateTraceHeaderCorsUrls: [new RegExp(`^${escapeRegExp(BASE)}`)],
          // able:end
        },
      }),
    ],
  });

  // able:begin auth
  faro = sdk.faro;
  if (pendingUserId !== undefined) setTelemetryUser(pendingUserId);
  // able:end
}

// able:begin auth
/**
 * Tags the session with the signed-in WorkOS user id (the same `user.id` the
 * backend puts on its spans), or clears it on sign-out. Only the opaque id:
 * no email or name leaves the browser.
 */
export function setTelemetryUser(userId: string | null): void {
  if (!faro) {
    pendingUserId = userId;
    return;
  }
  if (userId) faro.api.setUser({ id: userId });
  else faro.api.resetUser();
}
// able:end
