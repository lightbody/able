// The backend, on the page's own origin: the Worker sends /api on to it
// (worker/api.ts), as Vite does in Development.
export const BASE = `${window.location.origin}/api`;
