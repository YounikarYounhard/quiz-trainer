// Профили по коду. Хранилище — Upstash Redis через REST, без пакетов.
// Если переменных окружения нет, отвечаем 501 и сайт живёт локально.

const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOK = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const SET = 'q:codes';
const key = c => 'q:' + c;

async function redis(cmds) {
  const r = await fetch(URL_ + '/pipeline', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + TOK, 'Content-Type': 'application/json' },
    body: JSON.stringify(cmds)
  });
  if (!r.ok) throw new Error('redis ' + r.status);
  return (await r.json()).map(x => x.result);
}

const clean = s => String(s || '').replace(/[^A-Z0-9]/gi, '').toUpperCase().slice(0, 8);

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!URL_ || !TOK) return res.status(501).json({ error: 'storage not configured' });

  try {
    if (req.method === 'GET' && req.query.top) {
      const [codes] = await redis([['SMEMBERS', SET]]);
      if (!codes || !codes.length) return res.json([]);
      // ponytail: читаем всех разом — для группы в пару сотен человек это ок
      const [vals] = await redis([['MGET', ...codes.map(key)]]);
      return res.json(vals.filter(Boolean).map(v => {
        try { const p = JSON.parse(v); delete p.code; return p; } catch { return null; }
      }).filter(Boolean));
    }

    if (req.method === 'GET') {
      const c = clean(req.query.code);
      if (c.length < 4) return res.status(400).json({ error: 'bad code' });
      const [v] = await redis([['GET', key(c)]]);
      if (!v) return res.status(404).json({ error: 'not found' });
      return res.json(JSON.parse(v));
    }

    if (req.method === 'POST') {
      const b = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
      const c = clean(b.code);
      if (c.length < 4) return res.status(400).json({ error: 'bad code' });
      const rec = {
        code: c,
        name: String(b.name || '').slice(0, 40),
        stats: b.stats && typeof b.stats === 'object' ? b.stats : {},
        upd: Date.now()
      };
      const s = JSON.stringify(rec);
      if (s.length > 200000) return res.status(413).json({ error: 'too big' });
      await redis([['SET', key(c), s], ['SADD', SET, c]]);
      return res.json({ ok: true });
    }

    res.status(405).json({ error: 'method' });
  } catch (e) {
    res.status(500).json({ error: String(e.message || e) });
  }
};
