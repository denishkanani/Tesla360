/**
 * Production-safe perception backend endpoint resolver.
 *
 * Prevents deployed HTTPS apps from probing http://localhost:8000 (the visitor's own device)
 * and automatically upgrades WebSocket connections to wss:// when served over HTTPS.
 */

export interface ResolvedPerceptionEndpoints {
  configured: boolean;
  apiBaseUrl: string | null;
  healthUrl: string | null;
  wsUrl: string | null;
  mode: 'configured_remote' | 'local_dev_default' | 'browser_only_unconfigured';
  reason: string;
}

const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]', '0.0.0.0']);

function stripTrailingSlashes(url: string): string {
  return url.replace(/\/+$/, '');
}

function isLocalHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return LOCAL_HOSTNAMES.has(lower) || lower.endsWith('.local');
}

export function deriveWebSocketUrl(apiBaseUrl: string, pageProtocol?: string): string | null {
  try {
    const parsed = new URL(apiBaseUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    const useSecure = parsed.protocol === 'https:' || pageProtocol === 'https:';
    const wsProtocol = useSecure ? 'wss:' : 'ws:';
    const basePath = stripTrailingSlashes(parsed.pathname);
    return `${wsProtocol}//${parsed.host}${basePath}/ws/perception`;
  } catch {
    return null;
  }
}

export function resolvePerceptionEndpoints(params: {
  envApiUrl?: string | null;
  envWsUrl?: string | null;
  pageProtocol?: string;
  pageHostname?: string;
}): ResolvedPerceptionEndpoints {
  const pageProtocol =
    params.pageProtocol ?? (typeof window !== 'undefined' ? window.location.protocol : 'http:');
  const pageHostname =
    params.pageHostname ?? (typeof window !== 'undefined' ? window.location.hostname : 'localhost');

  const rawApi = (params.envApiUrl ?? '').trim();
  const rawWs = (params.envWsUrl ?? '').trim();

  if (rawApi) {
    try {
      const parsedApi = new URL(rawApi);
      if (parsedApi.protocol !== 'http:' && parsedApi.protocol !== 'https:') {
        return {
          configured: false,
          apiBaseUrl: null,
          healthUrl: null,
          wsUrl: null,
          mode: 'browser_only_unconfigured',
          reason: 'Invalid VITE_PERCEPTION_API_URL protocol (must be http or https).',
        };
      }

      // Ignore example/placeholder URLs from .env.example so browsers never emit invalid TLS/DNS errors
      const lowerHost = parsedApi.hostname.toLowerCase();
      if (
        lowerHost.includes('your-python-backend') ||
        lowerHost.endsWith('.example.com') ||
        lowerHost === 'example.com' ||
        lowerHost.includes('placeholder')
      ) {
        return {
          configured: false,
          apiBaseUrl: null,
          healthUrl: null,
          wsUrl: null,
          mode: 'browser_only_unconfigured',
          reason:
            'Optical CV backend URL not configured (placeholder detected); running deterministic browser pixel CV.',
        };
      }

      // Guard against accidentally deploying a localhost URL onto a public HTTPS origin
      if (!isLocalHostname(pageHostname) && isLocalHostname(parsedApi.hostname)) {
        return {
          configured: false,
          apiBaseUrl: null,
          healthUrl: null,
          wsUrl: null,
          mode: 'browser_only_unconfigured',
          reason:
            'Ignored localhost perception backend URL on non-local origin; using on-device browser vision.',
        };
      }

      // If page is HTTPS and API is non-local HTTP, upgrade to HTTPS to avoid mixed-content blocking
      if (pageProtocol === 'https:' && parsedApi.protocol === 'http:' && !isLocalHostname(parsedApi.hostname)) {
        parsedApi.protocol = 'https:';
      }

      const normalizedBase = stripTrailingSlashes(parsedApi.toString());
      let resolvedWs: string | null = null;
      if (rawWs) {
        try {
          const parsedWs = new URL(rawWs);
          if (parsedWs.protocol === 'ws:' || parsedWs.protocol === 'wss:') {
            if (pageProtocol === 'https:' && parsedWs.protocol === 'ws:' && !isLocalHostname(parsedWs.hostname)) {
              parsedWs.protocol = 'wss:';
            }
            resolvedWs = parsedWs.toString();
          }
        } catch {
          resolvedWs = null;
        }
      }
      if (!resolvedWs) {
        resolvedWs = deriveWebSocketUrl(normalizedBase, pageProtocol);
      }

      return {
        configured: Boolean(resolvedWs),
        apiBaseUrl: normalizedBase,
        healthUrl: `${normalizedBase}/api/health`,
        wsUrl: resolvedWs,
        mode: isLocalHostname(parsedApi.hostname) ? 'local_dev_default' : 'configured_remote',
        reason: isLocalHostname(parsedApi.hostname)
          ? 'Using configured local FastAPI perception server.'
          : 'Using production environment-configured perception server (TLS/WSS).',
      };
    } catch {
      return {
        configured: false,
        apiBaseUrl: null,
        healthUrl: null,
        wsUrl: null,
        mode: 'browser_only_unconfigured',
        reason: 'Malformed VITE_PERCEPTION_API_URL; using on-device browser vision.',
      };
    }
  }

  // Only allow default localhost:8000 probing when running locally on localhost/127.0.0.1
  if (isLocalHostname(pageHostname)) {
    const localBase = 'http://localhost:8000';
    return {
      configured: true,
      apiBaseUrl: localBase,
      healthUrl: `${localBase}/api/health`,
      wsUrl: 'ws://localhost:8000/ws/perception',
      mode: 'local_dev_default',
      reason: 'Local development mode: probing optional FastAPI perception server at localhost:8000.',
    };
  }

  return {
    configured: false,
    apiBaseUrl: null,
    healthUrl: null,
    wsUrl: null,
    mode: 'browser_only_unconfigured',
    reason:
      'No VITE_PERCEPTION_API_URL configured for this deployed host; running on-device browser vision without probing localhost.',
  };
}
