import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App";
import "./App.css";
import { AuthGate } from "./auth"; // able:only auth
import { BuiltWithAble } from "./BuiltWithAble";
import { initTelemetry } from "./telemetry"; // able:only observability
import { initAnalytics } from "./analytics"; // able:only analytics

// able:begin observability
// Not awaited: telemetry must never delay or break the first render.
void initTelemetry().catch((e) => console.warn("telemetry init failed", e));
// able:end
void initAnalytics().catch((e) => console.warn("analytics init failed", e)); // able:only analytics

// Each feature that wraps the whole app does it here, one line each.
let app = <App />;
app = <AuthGate>{app}</AuthGate>; // able:only auth
app = (
  <>
    {app}
    <BuiltWithAble />
  </>
);

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <BrowserRouter>{app}</BrowserRouter>
  </React.StrictMode>,
);
