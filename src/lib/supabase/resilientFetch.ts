const ATTEMPT_TIMEOUT_MS = 5_500;
const RETRY_DELAY_MS = 120;

function extractMethod(
  input: RequestInfo | URL,
  init?: RequestInit
): string {
  if (init?.method) {
    return init.method.toUpperCase();
  }
  if (typeof Request !== 'undefined' && input instanceof Request) {
    return input.method.toUpperCase();
  }
  return 'GET';
}

function createAttemptSignal(
  callerSignal: AbortSignal | null | undefined,
  timeoutMs: number
): { signal: AbortSignal; cleanup: () => void; didTimeout: () => boolean } {
  const controller = new AbortController();
  let timedOut = false;

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort(new DOMException('Supabase request timeout', 'TimeoutError'));
  }, timeoutMs);

  const onCallerAbort = () => {
    controller.abort(callerSignal?.reason);
  };

  if (callerSignal) {
    if (callerSignal.aborted) {
      clearTimeout(timer);
      controller.abort(callerSignal.reason);
    } else {
      callerSignal.addEventListener('abort', onCallerAbort, { once: true });
    }
  }

  return {
    signal: controller.signal,
    didTimeout: () => timedOut,
    cleanup: () => {
      clearTimeout(timer);
      if (callerSignal) {
        callerSignal.removeEventListener('abort', onCallerAbort);
      }
    },
  };
}

/**
 * Pembungkus `fetch` untuk klien server Supabase agar permintaan baca idempoten
 * (GET/HEAD tanpa body) tidak langsung gagal karena TCP connect timeout 10s
 * yang sesekali terjadi saat koneksi dingin ke edge Supabase.
 */
export const resilientSupabaseFetch: typeof fetch = async (input, init) => {
  const method = extractMethod(input, init);
  const canRetry = (method === 'GET' || method === 'HEAD') && !init?.body;

  if (!canRetry) {
    return globalThis.fetch(input, init);
  }

  const maxAttempts = 2;
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const attemptSig = createAttemptSignal(init?.signal, ATTEMPT_TIMEOUT_MS);
    try {
      const response = await globalThis.fetch(input, {
        ...init,
        signal: attemptSig.signal,
      });
      attemptSig.cleanup();
      return response;
    } catch (err) {
      attemptSig.cleanup();
      lastError = err;

      if (init?.signal?.aborted) {
        throw err;
      }
      if (attempt >= maxAttempts) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
    }
  }

  throw lastError;
};
