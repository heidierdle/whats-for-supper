// Finds a recipe page's own preview photo (the one shown when the link is shared) and serves it,
// so recipe cards can show a picture. Results are cached for a week.
const none = () => new Response('', { status: 404, headers: { 'cache-control': 'public, max-age=86400' } });
const UA = { 'user-agent': 'Mozilla/5.0 (compatible; WhatsForSupper/1.0; family meal planner)' };

export async function onRequestGet({ request }) {
  let page;
  try { page = new URL(new URL(request.url).searchParams.get('u') || ''); } catch { return none(); }
  if (page.protocol !== 'https:') return none();

  const cache = caches.default;
  const cacheKey = new Request(request.url, { method: 'GET' });
  const hit = await cache.match(cacheKey);
  if (hit) return hit;

  let html;
  try {
    const r = await fetch(page, { headers: { ...UA, accept: 'text/html' }, redirect: 'follow' });
    if (!r.ok) return none();
    html = (await r.text()).slice(0, 500000);
  } catch { return none(); }

  let src = null;
  for (const tag of html.match(/<meta\b[^>]*>/gi) || []) {
    if (!/(?:property|name)\s*=\s*["'](?:og:image(?::secure_url|:url)?|twitter:image(?::src)?)["']/i.test(tag)) continue;
    const m = tag.match(/content\s*=\s*["']([^"']+)["']/i);
    if (m) { src = m[1].replace(/&amp;/g, '&'); break; }
  }
  if (!src) return none();

  let img;
  try {
    const u = new URL(src, page);
    if (u.protocol !== 'https:') return none();
    img = await fetch(u, { headers: UA, redirect: 'follow' });
  } catch { return none(); }
  const type = img.headers.get('content-type') || '';
  if (!img.ok || !type.startsWith('image/')) return none();

  const resp = new Response(img.body, { headers: { 'content-type': type, 'cache-control': 'public, max-age=604800' } });
  await cache.put(cacheKey, resp.clone());
  return resp;
}
