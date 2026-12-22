export function sendError(req, res, status, error, field) {
  return res.status(status).json({ error, correlationId: req.correlationId, field });
}

export function logFailure(event, error, req) {
  const code = typeof error?.code === 'string' && /^(?:[A-Z0-9]{5}|[A-Z_]{2,32})$/.test(error.code)
    ? error.code : undefined;
  const locations = typeof error?.stack === 'string' ? error.stack.split('\n').slice(1)
    .map((line) => line.match(/^\s+at .*?(backend[/\\]src[/\\][\w./\\-]+\.js:\d+:\d+)/)?.[1])
    .filter(Boolean).slice(0, 5) : [];
  console.error(JSON.stringify({ event, correlationId: req?.correlationId, method: req?.method, code, locations }));
}
