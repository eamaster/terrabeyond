import { ALLOWED_UPSTREAM_HOSTS } from './capabilities.js';

export class ProviderError extends Error {
  constructor(
    message: string,
    public readonly code:
      | 'SSRF_BLOCKED'
      | 'TIMEOUT'
      | 'UPSTREAM_HTTP'
      | 'RATE_LIMITED'
      | 'RESPONSE_TOO_LARGE'
      | 'INVALID_SCHEMA'
      | 'ABORTED'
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
  method?: 'GET' | 'POST';
  headers?: Record<string, string>;
  body?: string;
  dedupe?: boolean;
}

const inFlightRequests = new Map<string, Promise<unknown>>();
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

export function buildCanonicalCacheKey(
  providerId: string,
  operation: string,
  params: Record<string, string | number | boolean | undefined>,
): string {
  const normalizedEntries = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== '')
    .sort(([a], [b]) => a.localeCompare(b))
    .map(
      ([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v).trim().toLowerCase())}`,
    );
  return `tb:v2:${providerId}:${operation}:${normalizedEntries.join('&')}`;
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

function parseRetryAfterMs(headerVal: string | null): number | null {
  if (!headerVal) return null;
  const trimmed = headerVal.trim();
  const secs = Number(trimmed);
  if (Number.isFinite(secs) && secs >= 0) {
    return secs * 1000;
  }
  const dateMs = Date.parse(trimmed);
  if (Number.isFinite(dateMs)) {
    return Math.max(0, dateMs - Date.now());
  }
  return null;
}

async function readResponseTextBounded(
  response: Response,
  maxBytes: number,
  hostname: string,
  abortController: AbortController,
): Promise<string> {
  const contentLength = response.headers.get('content-length');
  if (contentLength && Number(contentLength) > maxBytes) {
    throw new ProviderError(
      `Upstream response Content-Length (${contentLength}) exceeds ${maxBytes} byte cap.`,
      'RESPONSE_TOO_LARGE',
      413,
    );
  }

  if (response.body && typeof response.body.getReader === 'function') {
    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let totalBytes = 0;
    let out = '';
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          totalBytes += value.byteLength;
          if (totalBytes > maxBytes) {
            try {
              await reader.cancel();
            } catch {
              // Ignore cancel failure
            }
            abortController.abort(new Error('Response exceeds maxBytes'));
            throw new ProviderError(
              `Upstream streamed body (${totalBytes}+ bytes) exceeds ${maxBytes} byte cap for ${hostname}.`,
              'RESPONSE_TOO_LARGE',
              413,
            );
          }
          out += decoder.decode(value, { stream: true });
        }
      }
      out += decoder.decode();
      return out;
    } finally {
      reader.releaseLock();
    }
  }

  const buf = await response.arrayBuffer();
  if (buf.byteLength > maxBytes) {
    throw new ProviderError(
      `Upstream response body (${buf.byteLength} bytes) exceeds ${maxBytes} byte cap.`,
      'RESPONSE_TOO_LARGE',
      413,
    );
  }
  return new TextDecoder('utf-8').decode(buf);
}

function raceWithCallerSignal<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) {
    return Promise.reject(new ProviderError('Request aborted by caller signal', 'ABORTED', 499));
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      reject(new ProviderError('Request aborted by caller signal', 'ABORTED', 499));
    };
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (val) => {
        signal.removeEventListener('abort', onAbort);
        resolve(val);
      },
      (err) => {
        signal.removeEventListener('abort', onAbort);
        reject(err);
      },
    );
  });
}

export async function fetchJsonWithResilience<T>(
  rawUrl: string,
  parse: (json: unknown) => T,
  options: ResilientFetchOptions = {},
): Promise<T> {
  if (options.signal?.aborted) {
    throw new ProviderError('Request aborted before upstream fetch', 'ABORTED', 499);
  }
  const url = assertApprovedUpstreamUrl(rawUrl);
  const method = options.method ?? 'GET';
  const key = `${method}:${url.toString()}:${options.body ?? ''}`;

  const canDedupe = options.dedupe !== false;
  if (canDedupe) {
    const existing = inFlightRequests.get(key) as Promise<T> | undefined;
    if (existing) {
      return raceWithCallerSignal(existing, options.signal);
    }
  }

  // Isolate shared execution from an individual subscriber aborting early
  const sharedPromise = executeFetchWithRetry(url, parse, {
    ...options,
    signal: canDedupe ? undefined : options.signal,
  }).finally(() => {
    if (canDedupe) {
      inFlightRequests.delete(key);
    }
  });

  if (canDedupe) {
    inFlightRequests.set(key, sharedPromise);
    return raceWithCallerSignal(sharedPromise, options.signal);
  }
  return sharedPromise;
}

async function fetchWithValidatedRedirects(
  initialUrl: URL,
  init: RequestInit,
  fetchImpl: typeof fetch,
): Promise<{ response: Response; finalUrl: URL }> {
  let currentUrl = initialUrl;
  const maxRedirects = 3;

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const response = await fetchImpl(currentUrl.toString(), {
      ...init,
      redirect: 'manual',
    });

    if (!REDIRECT_STATUSES.has(response.status)) {
      return { response, finalUrl: currentUrl };
    }

    const loc = response.headers.get('location');
    if (!loc) {
      throw new ProviderError(
        `Redirect HTTP ${response.status} from ${currentUrl.hostname} missing Location header`,
        'SSRF_BLOCKED',
        403,
      );
    }

    const nextCandidate = new URL(loc, currentUrl);
    currentUrl = assertApprovedUpstreamUrl(nextCandidate.toString());
  }

  throw new ProviderError(
    `Exceeded maximum (${maxRedirects}) upstream redirects from ${initialUrl.hostname}`,
    'SSRF_BLOCKED',
    508,
  );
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
    options.userAgent ?? 'TerraBeyond/2.1 (https://github.com/eamaster/terrabeyond)';
  const method = options.method ?? 'GET';

  let lastError: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    if (options.signal?.aborted) {
      throw new ProviderError('Request aborted by caller signal', 'ABORTED', 499);
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error('Request timeout')), timeoutMs);
    const onAbort = () => controller.abort(options.signal?.reason);
    options.signal?.addEventListener('abort', onAbort, { once: true });

    try {
      const { response, finalUrl } = await fetchWithValidatedRedirects(
        url,
        {
          method,
          headers: {
            Accept: 'application/json',
            'User-Agent': userAgent,
            ...(options.headers ?? {}),
          },
          body: method === 'POST' ? options.body : undefined,
          signal: controller.signal,
        },
        fetchImpl,
      );

      if (!response.ok) {
        if (response.status === 429) {
          const retryMs = parseRetryAfterMs(response.headers.get('retry-after'));
          if (retryMs !== null && retryMs <= 2000 && attempt < maxRetries) {
            await new Promise((r) => setTimeout(r, Math.max(100, retryMs)));
            continue;
          }
          throw new ProviderError(
            `Upstream rate limit (HTTP 429) from ${finalUrl.hostname}`,
            'RATE_LIMITED',
            429,
          );
        }

        const retriable = response.status >= 500 && response.status <= 504;
        if (retriable && attempt < maxRetries) {
          const retryMs = parseRetryAfterMs(response.headers.get('retry-after'));
          const waitMs =
            retryMs !== null ? Math.min(2000, Math.max(100, retryMs)) : 250 * (attempt + 1);
          await new Promise((r) => setTimeout(r, waitMs));
          continue;
        }
        throw new ProviderError(
          `Upstream HTTP ${response.status} from ${finalUrl.hostname}`,
          'UPSTREAM_HTTP',
          response.status,
        );
      }

      const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
      if (contentType && contentType.includes('text/html')) {
        throw new ProviderError(
          `Expected JSON from ${finalUrl.hostname} but received text/html`,
          'INVALID_SCHEMA',
          502,
        );
      }

      const rawText = await readResponseTextBounded(
        response,
        maxBytes,
        finalUrl.hostname,
        controller,
      );
      const trimmed = rawText.trimStart().toLowerCase();
      if (trimmed.startsWith('<!doctype') || trimmed.startsWith('<html')) {
        throw new ProviderError(
          `Expected JSON from ${finalUrl.hostname} but received HTML error page`,
          'INVALID_SCHEMA',
          502,
        );
      }

      let json: unknown;
      try {
        json = JSON.parse(rawText);
      } catch {
        throw new ProviderError(`Malformed JSON from ${finalUrl.hostname}`, 'INVALID_SCHEMA', 502);
      }

      try {
        return parse(json);
      } catch (err) {
        throw new ProviderError(
          `Schema validation failed for ${finalUrl.hostname}: ${err instanceof Error ? err.message : 'invalid payload'}`,
          'INVALID_SCHEMA',
          502,
        );
      }
    } catch (err) {
      if (err instanceof ProviderError) {
        lastError = err;
        if (
          err.code === 'SSRF_BLOCKED' ||
          err.code === 'RESPONSE_TOO_LARGE' ||
          err.code === 'INVALID_SCHEMA' ||
          err.code === 'RATE_LIMITED' ||
          err.code === 'ABORTED' ||
          attempt >= maxRetries
        ) {
          throw err;
        }
      } else if (err instanceof Error && err.name === 'AbortError') {
        if (options.signal?.aborted) {
          throw new ProviderError('Request aborted by caller signal', 'ABORTED', 499);
        }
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
