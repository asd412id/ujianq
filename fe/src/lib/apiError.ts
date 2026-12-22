export const API_ERROR_FALLBACK = 'Terjadi kesalahan. Silakan coba lagi.';

type ApiErrorLike = {
  isAxiosError?: boolean;
  name?: string;
  response?: {
    status?: number;
    data?: unknown;
  };
};

/**
 * Returns the server message for 4xx responses so the user sees actionable
 * validation errors. Network errors and 5xx responses use a safe fallback.
 */
export function apiErrorMessage(error: unknown, fallback: string = API_ERROR_FALLBACK): string {
  if (typeof error === 'string') {
    const message = error.trim();
    return message || fallback;
  }

  if (!error || typeof error !== 'object') {
    return fallback;
  }

  const errorLike = error as ApiErrorLike;
  const response = errorLike.response;
  if (!response) {
    if (error instanceof Error && !errorLike.isAxiosError && errorLike.name !== 'AxiosError') {
      const message = error.message.trim();
      if (message) return message;
    }
    return fallback;
  }

  const status = Number(response.status || 0);
  if (status >= 500) {
    return fallback;
  }

  const data = response.data;
  const message =
    typeof data === 'string'
      ? data.trim()
      : data && typeof data === 'object' && typeof (data as { message?: unknown }).message === 'string'
        ? String((data as { message: string }).message).trim()
        : '';

  return message || fallback;
}

/**
 * True when a request failed because of connectivity or a server-side error
 * that may succeed when retried (no response, 5xx, 408, 429).
 */
export function isTransientRequestError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return true;
  const response = (error as ApiErrorLike).response;
  if (!response) return true;
  const status = Number(response.status || 0);
  return status >= 500 || status === 408 || status === 429;
}
