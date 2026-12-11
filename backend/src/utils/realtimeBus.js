const sseClients = new Set();

export function publishQmsEvent({
  scope = 'workspace',
  action = 'updated',
  entityId = '',
  actorEmail = '',
  data = null,
} = {}) {
  if (sseClients.size === 0) return;
  const payload = JSON.stringify({
    scope,
    action,
    entityId: entityId ? String(entityId) : '',
    actorEmail: actorEmail || '',
    ...(data !== null && data !== undefined ? { data } : {}),
    ts: Date.now(),
  });
  const frame = `event: qms-update\ndata: ${payload}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(frame);
    } catch {
      sseClients.delete(res);
    }
  }
}

export function registerSseClient(req, res) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  if (typeof res.flushHeaders === 'function') {
    res.flushHeaders();
  }

  sseClients.add(res);
  try {
    res.write(`event: connected\ndata: ${JSON.stringify({ ok: true, ts: Date.now() })}\n\n`);
  } catch {
    sseClients.delete(res);
    return;
  }

  const heartbeat = setInterval(() => {
    try {
      res.write(`: ping ${Date.now()}\n\n`);
    } catch {
      clearInterval(heartbeat);
      sseClients.delete(res);
    }
  }, 15000);

  const cleanup = () => {
    clearInterval(heartbeat);
    sseClients.delete(res);
  };

  req.on('close', cleanup);
  req.on('aborted', cleanup);
  res.on('error', cleanup);
}

export function closeAllSseClients() {
  for (const res of sseClients) {
    try {
      res.end();
    } catch {
      // Ignore already-closed stream
    }
  }
  sseClients.clear();
}
