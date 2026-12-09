import { createApp } from '../src/shield-app.mjs';

let handler = null;
let initError = null;

try {
  handler = createApp();
} catch (err) {
  initError = err;
  console.error('SolShield cold init error:', err);
}

export default async function vercelHandler(req, res) {
  if (initError || !handler) {
    res.statusCode = 500;
    res.setHeader('content-type', 'application/json; charset=utf-8');
    res.end(
      JSON.stringify({
        error: 'INIT_FAILED',
        message: initError?.message || 'Handler failed to initialize'
      })
    );
    return;
  }
  try {
    await handler(req, res);
  } catch (err) {
    console.error('SolShield request error:', err);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('content-type', 'application/json; charset=utf-8');
      res.end(
        JSON.stringify({
          error: 'REQUEST_FAILED',
          message: err?.message || 'Unhandled server error'
        })
      );
    }
  }
}
