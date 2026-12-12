// Shared helpers for the TV app and the sender page.
(function () {
  const cfg = window.FZ_CONFIG || {};
  const isSet = (v) => typeof v === 'string' && v.length > 0 && !v.startsWith('__');

  const PASTELS = [
    { bg: '#FFD9C7', ink: '#7A5546' }, // peach
    { bg: '#CDEBD9', ink: '#4A6656' }, // mint
    { bg: '#DCD3FF', ink: '#57507E' }, // lilac
    { bg: '#FFEFB0', ink: '#7A6A2E' }, // butter
    { bg: '#CFE6F5', ink: '#4B5E70' }, // sky
  ];

  function pastelFor(id) {
    let h = 0;
    const s = String(id || '');
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return PASTELS[h % PASTELS.length];
  }

  function esc(v) {
    return String(v ?? '').replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[c]));
  }

  function timeAgo(iso) {
    const t = new Date(iso).getTime();
    if (!t) return '';
    const s = Math.max(0, (Date.now() - t) / 1000);
    if (s < 90) return 'just now';
    const m = s / 60, h = m / 60, d = h / 24;
    if (m < 60) return `${Math.round(m)} min ago`;
    if (h < 24) return `${Math.round(h)}h ago`;
    if (d < 2) return 'yesterday';
    if (d < 7) return `${Math.round(d)} days ago`;
    return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }

  function shortAgo(iso) {
    const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
    if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m`;
    if (s < 86400) return `${Math.round(s / 3600)}h`;
    return `${Math.round(s / 86400)}d`;
  }

  const VERDICTS = {
    watched: { screen: 'Watched it', book: 'Reading it' },
    obsessed: { screen: 'Obsessed', book: 'Loved it' },
    nope: { screen: 'Not for me', book: 'Not for me' },
  };
  function verdictLabel(verdict, kind) {
    const v = VERDICTS[verdict];
    if (!v) return '';
    return kind === 'book' ? v.book : v.screen;
  }

  async function rpc(fn, body) {
    const res = await fetch(`${cfg.SUPABASE_URL}/rest/v1/rpc/${fn}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: cfg.SUPABASE_ANON_KEY,
        Authorization: `Bearer ${cfg.SUPABASE_ANON_KEY}`,
      },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      let msg = `HTTP ${res.status}`;
      try { msg = (await res.json()).message || msg; } catch (_) {}
      const err = new Error(msg);
      err.status = res.status;
      throw err;
    }
    const text = await res.text();
    return text ? JSON.parse(text) : null;
  }

  window.FZ = { cfg, isSet, pastelFor, esc, timeAgo, shortAgo, verdictLabel, rpc, PASTELS };
})();
