/* Connects the app to its Cloudflare backend: household storage (/api/state) and the AI (/api/ask). */
(function () {
  const code = () => { try { return (localStorage.getItem('mp-code') || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 40); } catch { return ''; } };

  function fail(status, msg) {
    const e = new Error(msg || 'Request failed');
    e.code = status === 403 ? 'forbidden' : status === 429 ? 'rate_limited' : 'error';
    return e;
  }

  /* ---- household storage, shaped like the in-Claude database the app was built on ---- */
  const db = {
    doc(path) {
      const k = String(path).split('/')[1] || '';
      return {
        onSnapshot(cb, onErr) {
          let stop = false, last = null, first = true;
          const tick = async () => {
            try {
              const r = await fetch('/api/state', { headers: { 'x-household': k }, cache: 'no-store' });
              if (!r.ok) { const e = fail(r.status); if (r.status === 403) { stop = true; onErr && onErr(e); return; } throw e; }
              const d = await r.json();
              if (first || d.at !== last) {
                last = d.at;
                cb({ exists: !!d.state, metadata: { fromCache: false }, data: () => d });
              }
            } catch (e) { if (first) onErr && onErr(e); }
            first = false;
            if (!stop) setTimeout(tick, document.hidden ? 60000 : 15000);
          };
          tick();
          return () => { stop = true; };
        },
        async set(obj) {
          const r = await fetch('/api/state', { method: 'PUT', headers: { 'x-household': k, 'content-type': 'application/json' }, body: JSON.stringify(obj) });
          if (!r.ok) throw fail(r.status);
        }
      };
    }
  };

  /* ---- AI ---- */
  async function toBase64Jpeg(blob) {
    const bmp = await createImageBitmap(blob);
    const s = Math.min(1, 1568 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    const out = await new Promise(res => c.toBlob(res, 'image/jpeg', 0.85));
    const buf = new Uint8Array(await out.arrayBuffer());
    let bin = ''; for (let i = 0; i < buf.length; i += 32768) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 32768));
    return btoa(bin);
  }
  async function ask(prompt, opts, json) {
    const images = opts && opts.images ? await Promise.all(opts.images.map(toBase64Jpeg)) : [];
    const r = await fetch('/api/ask', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-household': code() },
      body: JSON.stringify({ prompt: typeof prompt === 'string' ? prompt : JSON.stringify(prompt), images, webSearch: !!(opts && opts.webSearch), tier: opts && opts.modelTier, json })
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw fail(r.status, d.error);
    return d.text || '';
  }
  function parseJSON(t) {
    t = String(t).replace(/```(?:json)?/g, '');
    const a = t.indexOf('{'), b = t.lastIndexOf('}');
    if (a < 0 || b < a) throw fail(0, 'No JSON in reply');
    return JSON.parse(t.slice(a, b + 1));
  }
  const sample = async (input, opts) => ({ text: await ask(input, opts, false), truncated: false });
  sample.json = async (prompt, opts) => parseJSON(await ask(prompt, opts, true));
  sample.limits = async () => ({ images: true, webSearch: true });

  window.supperSite = true; // the live site can show recipe photos
  window.claude = { use: async name => (name === 'db' ? db : name === 'sample' ? sample : null) };
})();
