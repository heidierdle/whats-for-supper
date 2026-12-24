// Stores one record per household, keyed by its passcode.
// Needs: KV binding SUPPER_KV, and ALLOWED_CODES (comma-separated passcodes).
const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 40);
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

function household(request, env) {
  const k = norm(request.headers.get('x-household'));
  const allowed = String(env.ALLOWED_CODES || '').split(',').map(norm).filter(Boolean);
  return k && allowed.includes(k) ? k : null;
}

export async function onRequestGet({ request, env }) {
  const k = household(request, env);
  if (!k) return json({ error: 'Unknown passcode' }, 403);
  const v = await env.SUPPER_KV.get('h:' + k);
  return v ? new Response(v, { headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } }) : json({});
}

export async function onRequestPut({ request, env }) {
  const k = household(request, env);
  if (!k) return json({ error: 'Unknown passcode' }, 403);
  const body = await request.text();
  if (body.length > 5_000_000) return json({ error: 'Too big' }, 413);
  try { JSON.parse(body); } catch { return json({ error: 'Bad data' }, 400); }
  await env.SUPPER_KV.put('h:' + k, body);
  return json({ ok: true });
}
