import { json, handle } from '../lib/http.mjs';
import { ocrCheque } from '../lib/abc.mjs';
import { validGuid, validId, taskOf } from '../lib/driver.mjs';

const MAX_B64 = 5.5 * 1024 * 1024;

export default handle(async req => {
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  const { guid, id, data } = await req.json().catch(() => ({}));
  if (!validGuid(guid) || !validId(id)) return json({ error: 'bad_request' }, 400);
  const m = /^data:image\/(jpeg|png);base64,([A-Za-z0-9+/=]+)$/.exec(data || '');
  if (!m) return json({ error: 'bad_image' }, 400);
  if (m[2].length > MAX_B64) return json({ error: 'too_big' }, 413);
  if (!(await taskOf(guid, id)).task) return json({ error: 'not_found' }, 404);
  const res = await ocrCheque(id, m[2], `image/${m[1]}`);
  if (!res.ok) return json({ error: 'ocr_failed', message: `${res.status} ${res.text}`.trim() }, 502);
  return json(res.cheque);
});

export const config = { path: '/api/ocr' };
