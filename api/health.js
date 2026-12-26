import { applyCors, sendJson } from './_utils.js';

export default function handler(req, res) {
  applyCors(req, res, 'GET, OPTIONS');

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }

  if (req.method !== 'GET') {
    return sendJson(res, 405, { error: 'Method Not Allowed' });
  }

  return sendJson(res, 200, {
    status: 'ok',
    timestamp: Date.now(),
  });
}
