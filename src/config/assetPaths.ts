/**
 * Portable Runtime Path & Endpoint Configuration for LUDO ENGINE.
 *
 * Allows embedding the UI, assets, and multiplayer WebSocket backend under any
 * domain, subpath (e.g. "/games/ludo"), or CDN without hardcoding hostnames or
 * tying the project to any specific hosting platform.
 *
 * Defaults (zero configuration required):
 *  - Assets: served from root-relative "/assets/..." (public/assets/)
 *  - WebSocket: same-origin "ws(s)://<current-host>/ws"
 *
 * Optional Vite build-time env vars:
 *  - VITE_ASSET_BASE_URL (e.g. "https://cdn.example.com/ludo")
 *  - VITE_WS_URL         (e.g. "wss://api.example.com/ws")
 */

let runtimeAssetBaseOverride: string | null = null;
let runtimeWsUrlOverride: string | null = null;

function readViteAssetBase(): string | undefined {
  try {
    if (typeof import.meta !== 'undefined' && import.meta.env) {
      return import.meta.env.VITE_ASSET_BASE_URL;
    }
  } catch {
    // Running outside Vite (e.g. headless Node.js tests)
  }
  return undefined;
}

function readViteWsUrl(): string | undefined {
  try {
    if (typeof import.meta !== 'undefined' && import.meta.env) {
      return import.meta.env.VITE_WS_URL;
    }
  } catch {
    // Running outside Vite (e.g. headless Node.js tests)
  }
  return undefined;
}

function normalizeBase(base: string | null | undefined): string {
  if (!base) return '';
  return base.trim().replace(/\/+$/, '');
}

/** Optional programmatic override when embedding inside an external host page. */
export function configureEngineEndpoints(options: {
  assetBaseUrl?: string | null;
  wsUrl?: string | null;
}): void {
  if (options.assetBaseUrl !== undefined) {
    runtimeAssetBaseOverride = options.assetBaseUrl ? normalizeBase(options.assetBaseUrl) : null;
  }
  if (options.wsUrl !== undefined) {
    runtimeWsUrlOverride = options.wsUrl ? options.wsUrl.trim() : null;
  }
}

/**
 * Resolves a local asset path (e.g. "/assets/tokens/agaric/agaric_red.png")
 * against an optional CDN or subpath base URL. Pure & safe in Node.js and browsers.
 */
export function resolveAssetUrl(assetPath: string, explicitBase?: string): string {
  if (/^(https?:|data:|blob:)/i.test(assetPath)) return assetPath;
  const normalizedPath = assetPath.startsWith('/') ? assetPath : `/${assetPath}`;
  const base = normalizeBase(
    explicitBase !== undefined ? explicitBase : (runtimeAssetBaseOverride ?? readViteAssetBase())
  );
  return base ? `${base}${normalizedPath}` : normalizedPath;
}

/**
 * Resolves the multiplayer WebSocket endpoint. Uses an explicit override or
 * VITE_WS_URL when provided, otherwise connects cleanly to same-origin "/ws".
 */
export function resolveWebSocketUrl(explicitUrl?: string): string {
  const configured = (explicitUrl ?? runtimeWsUrlOverride ?? readViteWsUrl())?.trim();
  if (configured) return configured;
  if (typeof window === 'undefined') return 'ws://localhost:3000/ws';
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
}
