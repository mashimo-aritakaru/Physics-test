// Serverless-функция: GET — вернуть топ, POST — добавить результат.
const { Redis } = require('@upstash/redis');

const TEST_MAX_SECONDS = 20 * 60; // 20 минут

const redis = new Redis({
  url:   process.env.KV_REST_API_URL   || process.env.UPSTASH_REDIS_REST_URL,
  token: process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN,
});

const KEY = 'leaderboard:test';

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();

  try {
    // ---------- GET: топ-50 ----------
    if (req.method === 'GET') {
      const raw = await redis.zrange(KEY, 0, 49, { withScores: true, rev: true });
      const entries = [];
      for (let i = 0; i < raw.length; i += 2) {
        try {
          const member = raw[i];
          const data = typeof member === 'string' ? JSON.parse(member) : member;
          entries.push(data);
        } catch (e) { /* пропускаем битые записи */ }
      }
      return res.status(200).json({ entries });
    }

    // ---------- POST: добавить ----------
    if (req.method === 'POST') {
      let body = req.body;
      if (typeof body === 'string') {
        try { body = JSON.parse(body); } catch (e) { body = null; }
      }
      if (!body) return res.status(400).json({ error: 'empty body' });

      const name    = String(body.name || 'Аноним').trim().slice(0, 20) || 'Аноним';
      const correct = parseInt(body.correct, 10);
      const total   = parseInt(body.total, 10);
      const time    = parseInt(body.time, 10);

      if (!Number.isFinite(correct) || !Number.isFinite(total) || !Number.isFinite(time)) {
        return res.status(400).json({ error: 'invalid numbers' });
      }
      if (total !== 30) return res.status(400).json({ error: 'only full test (30)' });
      if (correct < 0 || correct > total) return res.status(400).json({ error: 'invalid correct' });
      if (time < 5 || time > TEST_MAX_SECONDS) return res.status(400).json({ error: 'invalid time' });

      // Чем больше правильных — тем выше. При равенстве — меньше времени = выше.
      // Диапазон: correct * 100000 + (1200 - time), всё положительно.
      const score = correct * 100000 + (TEST_MAX_SECONDS - time);

      const member = JSON.stringify({
        name,
        correct,
        total,
        time,
        date: new Date().toISOString()
      });

      await redis.zadd(KEY, { score, member });
      // Держим не больше 500 записей, чтобы база не росла бесконечно
      await redis.zremrangebyrank(KEY, 0, -501);

      return res.status(200).json({ ok: true });
    }

    return res.status(405).json({ error: 'method not allowed' });
  } catch (err) {
    console.error('leaderboard error:', err);
    return res.status(500).json({ error: 'server error' });
  }
};
