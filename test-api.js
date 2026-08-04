// Проверка профилей по коду: node api/p.test.js
// Redis подменён на объект в памяти, сеть не нужна.
process.env.KV_REST_API_URL = 'https://fake';
process.env.KV_REST_API_TOKEN = 't';

const store = {}, sets = {};
global.fetch = async (u, o) => {
  const res = JSON.parse(o.body).map(([op, ...a]) => {
    if (op === 'SET') { store[a[0]] = a[1]; return { result: 'OK' }; }
    if (op === 'GET') return { result: store[a[0]] ?? null };
    if (op === 'MGET') return { result: a.map(k => store[k] ?? null) };
    if (op === 'SADD') { (sets[a[0]] = sets[a[0]] || new Set()).add(a[1]); return { result: 1 }; }
    if (op === 'SMEMBERS') return { result: [...(sets[a[0]] || [])] };
    throw new Error('неизвестная команда ' + op);
  });
  return { ok: true, status: 200, json: async () => res };
};

const call = (handler, req) => new Promise(done => {
  const res = {
    code: 200, setHeader() {},
    status(c) { this.code = c; return this; },
    json(b) { done({ code: this.code, body: b }); }
  };
  handler(req, res);
});

let failed = 0;
const ok = (cond, what) => { if (!cond) { failed++; console.error('✗ ' + what); } };

(async () => {
  const h = require('./api/p.js');

  let r = await call(h, { method: 'GET', query: { code: 'AB12CD' } });
  ok(r.code === 404, 'незнакомый код должен давать 404, получили ' + r.code);

  r = await call(h, { method: 'POST', query: {}, body: { code: 'ab12cd', name: 'Сонный Гусь', stats: { t1: { best: 80, runs: 2 } } } });
  ok(r.code === 200 && r.body.ok, 'профиль должен сохраняться');

  r = await call(h, { method: 'GET', query: { code: 'AB12CD' } });
  ok(r.body.name === 'Сонный Гусь', 'код должен читаться независимо от регистра');
  ok(r.body.stats.t1.best === 80, 'оценки должны вернуться целыми');

  await call(h, { method: 'POST', query: {}, body: { code: 'XY99ZZ', name: 'Наглый Тапок', stats: {} } });
  r = await call(h, { method: 'GET', query: { top: '1' } });
  ok(r.body.length === 2, 'в рейтинге должно быть двое, а не ' + r.body.length);
  ok(!('code' in r.body[0]), 'чужие коды не должны утекать в рейтинг');

  r = await call(h, { method: 'GET', query: { code: 'A' } });
  ok(r.code === 400, 'слишком короткий код должен давать 400');

  r = await call(h, { method: 'POST', query: {}, body: { code: 'ZZ11ZZ', name: 'x', stats: { big: 'y'.repeat(250000) } } });
  ok(r.code === 413, 'раздутый профиль должен отбиваться 413, получили ' + r.code);

  r = await call(h, { method: 'DELETE', query: {} });
  ok(r.code === 405, 'чужой метод должен давать 405');

  delete process.env.KV_REST_API_URL;
  delete require.cache[require.resolve('./api/p.js')];
  r = await call(require('./api/p.js'), { method: 'GET', query: {} });
  ok(r.code === 501, 'без настроенного хранилища должен быть 501');

  console.log(failed ? failed + ' проверок упало' : 'все проверки прошли');
  process.exit(failed ? 1 : 0);
})();
