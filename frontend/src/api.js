export async function api(path, { method = 'GET', body, signal, useLocalDate = false } = {}) {
  const headers = {};
  if (useLocalDate) headers['X-Time-Zone'] = new Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  const response = await fetch(`/api${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal,
  }).catch((error) => {
    if (error.name === 'AbortError') throw error;
    throw new Error('Could not reach Sweety. Please try again.', { cause: error });
  });
  if (response.status === 204) return;

  const result = await response.json().catch(() => null);
  if (!response.ok || !result) {
    throw Object.assign(new Error(result?.error ?? 'Could not reach Sweety. Please try again.'), {
      status: response.status,
      field: result?.field,
      correlationId: result?.correlationId ?? response.headers.get('X-Correlation-ID'),
    });
  }
  return result;
}
