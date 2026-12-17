import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// version.json: the commit this build is (VITE_APP_VERSION, set by
// frontend.yml). Browser tests wait until a deploy serves it before testing.
function versionFile(): Plugin {
  return {
    name: "version-file",
    generateBundle() {
      const version = process.env.VITE_APP_VERSION ?? "dev";
      this.emitFile({ type: "asset", fileName: "version.json", source: `${JSON.stringify({ version })}\n` });
    },
  };
}

export default defineConfig({
  plugins: [react(), versionFile()],
  resolve: {
    // able:begin backend,observability
    // One copy of the OpenTelemetry API in the bundle. The backend's newer
    // @opentelemetry/api is hoisted to the root node_modules, and Faro's
    // tracing packages would otherwise mix it with their own. OTel's global
    // registry refuses a newer API reading an older one's registration, so
    // fetch() would silently stop sending `traceparent` to the backend.
    dedupe: ["@opentelemetry/api"],
    // able:end
    // able:begin backend
    alias: {
      "@myapp/shared": path.resolve(__dirname, "../shared/src/index.ts"),
    },
    // able:end
  },
  // able:begin observability
  // Source maps are written but not linked from the bundle. CI turns them
  // into the telemetry proxy's indexes and deletes them before deploying
  // (observability/fingerprint/build-index.mjs).
  build: {
    sourcemap: "hidden",
    // Vite 8's minifier (Oxc) inlines small functions into their callers,
    // which drops their frames from a stack trace, and with them part of an
    // error's fingerprint. Mangling and whitespace only, which inlines
    // nothing, as Vite 5's esbuild didn't. The fingerprint's
    // build-index.test.js builds with the same setting.
    rolldownOptions: { output: { minify: { compress: false, mangle: true } } },
  },
  // able:end
  // able:begin backend
  server: {
    proxy: {
      "/api": {
        target: "http://localhost:8080",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, ""),
      },
    },
  },
  // able:end
});
