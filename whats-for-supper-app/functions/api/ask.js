// Sends the app's requests to Claude with the household owner's API key, kept secret on the server.
// Needs: ANTHROPIC_API_KEY (secret), ALLOWED_CODES, KV binding SUPPER_KV (for the daily limit).
const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 40);
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const DAILY_LIMIT = 150; // AI requests per household per day; one weekly plan uses about 8

export async function onRequestPost({ request, env }) {
  const k = norm(request.headers.get('x-household'));
  const allowed = String(env.ALLOWED_CODES || '').split(',').map(norm).filter(Boolean);
  if (!k || !allowed.includes(k)) return json({ error: 'Unknown passcode' }, 403);
  if (!env.ANTHROPIC_API_KEY) return json({ error: 'The AI key is not set up yet' }, 500);

  const day = new Date().toISOString().slice(0, 10);
  const rlKey = `rl:${k}:${day}`;
  const used = parseInt((await env.SUPPER_KV.get(rlKey)) || '0', 10);
  if (used >= DAILY_LIMIT) return json({ error: 'Daily limit reached' }, 429);
  await env.SUPPER_KV.put(rlKey, String(used + 1), { expirationTtl: 172800 });

  let p;
  try { p = await request.json(); } catch { return json({ error: 'Bad request' }, 400); }
  const prompt = String(p.prompt || '').slice(0, 60000);
  const images = Array.isArray(p.images) ? p.images.slice(0, 2) : [];
  const content = [
    ...images.map(data => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: String(data) } })),
    { type: 'text', text: prompt + (p.json ? '\n\nReply with only the JSON, no other text.' : '') }
  ];
  const messages = [{ role: 'user', content }];
  const body = {
    model: p.tier === 'quick' ? 'claude-haiku-5-5' : 'claude-sonnet-5-5',
    max_tokens: p.webSearch ? 8000 : 6000,
    messages
  };
  if (p.webSearch) body.tools = [{ type: 'web_search_20250305', name: 'web_search', max_uses: 4 }];

  let data;
  for (let i = 0; i < 4; i++) {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify(body)
    });
    data = await r.json().catch(() => ({}));
    if (!r.ok) return json({ error: data?.error?.message || 'AI request failed' }, r.status === 429 ? 429 : 502);
    if (data.stop_reason !== 'pause_turn') break;
    messages.push({ role: 'assistant', content: data.content }); // long web searches can pause; let it continue
  }
  const text = (data.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
  return json({ text });
}
