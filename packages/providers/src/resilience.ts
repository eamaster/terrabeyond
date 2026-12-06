import { ALLOWED_UPSTREAM_HOSTS } from './capabilities.js';

export class ProviderError extends Error {
  constructor(
    message: string,
    public readonly code:
      | 'SSRF_BLOCKED'
      | 'TIMEOUT'
      | 'UPSTREAM_HTTP'
      | 'RESPONSE_TOO_LARGE'
      | 'INVALID_SCHEMA'
      | 'NETWORK_ERROR',
    public readonly statusCode?: number,
  ) {
    super(message);
    this.name = 'ProviderError';
  }
}

export interface ResilientFetchOptions {
  timeoutMs?: number;
  maxBytes?: number;
  maxRetries?: number;
  userAgent?: string;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
}

const inFlightRequests = new Map<string, Promise<unknown>>();

export function buildCanonicalCacheKey(
  providerId: string,
  operation: string,
  params: Record<string, string | number | undefined>,
): string {
  const normalizedEntries = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== '')
    .sort(([a], [b]) => a.localeCompare(b))
    .map(
      ([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v).trim().toLowerCase())}`,
    );
  return `tb:v1:${providerId}:${operation}:${normalizedEntries.join('&')}`;
}

export function assertApprovedUpstreamUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new ProviderError(`Invalid upstream URL: "${rawUrl}"`, 'SSRF_BLOCKED', 400);
  }
  if (parsed.protocol !== 'https:') {
    throw new ProviderError(
      `Only HTTPS upstream requests are permitted: "${parsed.protocol}"`,
      'SSRF_BLOCKED',
      403,
    );
  }
  if (!ALLOWED_UPSTREAM_HOSTS.has(parsed.hostname)) {
    throw new ProviderError(
      `Upstream hostname "${parsed.hostname}" is not in the approved scientific provider allowlist.`,
      'SSRF_BLOCKED',
      403,
    );
  }
  return parsed;
}

export async function fetchJsonWithResilience<T>(
  rawUrl: string,
  parse: (json: unknown) => T,
  options: ResilientFetchOptions = {},
): Promise<T> {
  const url = assertApprovedUpstreamUrl(rawUrl);
  const key = url.toString();

  const existing = inFlightRequests.get(key) as Promise<T> | undefined;
  if (existing) {
    return existing;
  }

  const run = executeFetchWithRetry(url, parse, options).finally(() => {
    inFlightRequests.delete(key);
  });
  inFlightRequests.set(key, run);
  return run;
}

async function executeFetchWithRetry<T>(
  url: URL,
  parse: (json: unknown) => T,
  options: ResilientFetchOptions,
): Promise<T> {
  const timeoutMs = options.timeoutMs ?? 6000;
  const maxBytes = options.maxBytes ?? 524_288;
  const maxRetries = options.maxRetries ?? 1;
  const fetchImpl = options.fetchImpl ?? fetch;
  const userAgent =
    options.userAgent ?? 'TerraBeyond/1.0 (https://github.com/terrabeyond/terrabeyond)';

  let lastError: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error('Request timeout')), timeoutMs);
    const onAbort = () => controller.abort(options.signal?.reason);
    options.signal?.addEventListener('abort', onAbort, { once: true });

    try {
      const response = await fetchImpl(url.toString(), {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          'User-Agent': userAgent,
        },
        signal: controller.signal,
      });

      if (!response.ok) {
        const retriable = response.status >= 500 && response.status <= 504;
        if (retriable && attempt < maxRetries) {
          await new Promise((r) => setTimeout(r, 250 * (attempt + 1)));
          continue;
        }
        throw new ProviderError(
          `Upstream HTTP ${response.status} from ${url.hostname}`,
          'UPSTREAM_HTTP',
          response.status,
        );
      }

      const contentLength = response.headers.get('content-length');
      if (contentLength && Number(contentLength) > maxBytes) {
        throw new ProviderError(
          `Upstream response Content-Length (${contentLength}) exceeds ${maxBytes} byte cap.`,
          'RESPONSE_TOO_LARGE',
          413,
        );
      }

      const rawText = await response.text();
      if (rawText.length > maxBytes) {
        throw new ProviderError(
          `Upstream response body (${rawText.length} bytes) exceeds ${maxBytes} byte cap.`,
          'RESPONSE_TOO_LARGE',
          413,
        );
      }

      let json: unknown;
      try {
        json = JSON.parse(rawText);
      } catch {
        throw new ProviderError(`Malformed JSON from ${url.hostname}`, 'INVALID_SCHEMA', 502);
      }

      try {
        return parse(json);
      } catch (err) {
        throw new ProviderError(
          `Schema validation failed for ${url.hostname}: ${err instanceof Error ? err.message : 'invalid payload'}`,
          'INVALID_SCHEMA',
          502,
        );
      }
    } catch (err) {
      if (err instanceof ProviderError) {
        lastError = err;
        if (err.code !== 'UPSTREAM_HTTP' || attempt >= maxRetries) {
          throw err;
        }
      } else if (err instanceof Error && err.name === 'AbortError') {
        throw new ProviderError(
          `Timeout after ${timeoutMs} ms fetching ${url.hostname}`,
          'TIMEOUT',
          504,
        );
      } else {
        lastError = new ProviderError(
          `Network failure reaching ${url.hostname}: ${err instanceof Error ? err.message : String(err)}`,
          'NETWORK_ERROR',
          503,
        );
        if (attempt >= maxRetries) {
          throw lastError;
        }
      }
    } finally {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', onAbort);
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new ProviderError('Unknown upstream failure', 'NETWORK_ERROR', 503);
}
