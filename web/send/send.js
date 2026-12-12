// "Send to sis" page: Zach's private page for sending picks to the TV.
const { cfg, isSet, pastelFor, esc, shortAgo, verdictLabel } = window.FZ;

const app = document.getElementById('app');
const toastEl = document.getElementById('toast');
const DEMO = new URLSearchParams(location.search).has('demo');
const sister = isSet(cfg.SISTER_NAME) ? cfg.SISTER_NAME : 'sis';
const REGION = 'US';
const MAX_VOICE_SEC = 60;

let sb = null;
const S = {
  kind: 'show',
  query: '',
  results: [],
  searchMsg: '',
  picked: null,
  loadingDetails: false,
  voiceBlob: null,
  voiceUrl: null,
  voiceMime: '',
  recorder: null,
  recStart: 0,
  sending: false,
  sent: [],
  reactions: [],
  lb: null,
  syncing: false,
};

// ---------- helpers ----------
let toastTimer;
function toast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 3000);
}
const $ = (sel) => app.querySelector(sel);
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
const ICON = {
  search: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#5E5B75" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
  mic: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3z"/><path d="M19 11a7 7 0 0 1-14 0M12 18v3"/></svg>',
  stop: '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="5" y="5" width="14" height="14" rx="2"/></svg>',
  trash: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>',
  check: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#25233A" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>',
};

function thumb(item) {
  const p = pastelFor(item.title);
  return `<div class="thumb" style="background:${p.bg};color:${p.ink}">${esc(item.title.slice(0, 18))}${item.poster_url ? `<img src="${esc(item.poster_url)}" alt="" loading="lazy" onerror="this.remove()">` : ''}</div>`;
}

// ---------- TMDB + Open Library ----------
async function tmdb(path, params = {}) {
  const key = cfg.TMDB_API_KEY;
  const url = new URL(`https://api.themoviedb.org/3${path}`);
  Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v));
  const headers = {};
  if (key.startsWith('eyJ')) headers.Authorization = `Bearer ${key}`; // v4 read token
  else url.searchParams.set('api_key', key);                          // v3 key
  const res = await fetch(url, { headers });
  if (!res.ok) throw new Error(`TMDB ${res.status}`);
  return res.json();
}

const STARS = (n) => (n == null ? '' : '\u2605'.repeat(Math.floor(n)) + (n % 1 >= 0.5 ? '\u00BD' : ''));
const IMG = (p, size) => (p ? `https://image.tmdb.org/t/p/${size}${p}` : null);

function cleanProvider(name) {
  if (!name) return null;
  const n = name.toLowerCase();
  if (n.includes('netflix')) return 'Netflix';
  if (n.includes('hulu')) return 'Hulu';
  if (n.includes('disney')) return 'Disney+';
  if (n.includes('apple tv')) return 'Apple TV+';
  if (n.includes('amazon') || n.includes('prime video')) return 'Prime Video';
  if (n === 'max' || n.includes('hbo')) return 'Max';
  if (n.includes('peacock')) return 'Peacock';
  if (n.includes('paramount')) return 'Paramount+';
  if (n.includes('youtube')) return 'YouTube';
  if (n.includes('crunchyroll')) return 'Crunchyroll';
  if (n.includes('tubi')) return 'Tubi';
  return name;
}

async function searchItems(kind, q) {
  if (DEMO) return demoSearch(kind, q);
  if (kind === 'book') {
    const url = `https://openlibrary.org/search.json?q=${encodeURIComponent(q)}&limit=6&fields=key,title,author_name,first_publish_year,cover_i`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Open Library ${res.status}`);
    const data = await res.json();
    return (data.docs || []).map((d) => ({
      kind, source_id: d.key, title: d.title,
      subtitle: (d.author_name || [])[0] || null,
      year: d.first_publish_year ? String(d.first_publish_year) : null,
      poster_url: d.cover_i ? `https://covers.openlibrary.org/b/id/${d.cover_i}-L.jpg` : null,
      backdrop_url: null, genre: null, provider: null,
    }));
  }
  if (!isSet(cfg.TMDB_API_KEY)) throw new Error('no-tmdb');
  const data = await tmdb(`/search/${kind === 'show' ? 'tv' : 'movie'}`, { query: q, include_adult: 'false', language: 'en-US', page: '1' });
  return (data.results || []).slice(0, 6).map((d) => ({
    kind, source_id: String(d.id), title: d.name || d.title,
    year: (d.first_air_date || d.release_date || '').slice(0, 4) || null,
    poster_url: IMG(d.poster_path, 'w342'), backdrop_url: IMG(d.backdrop_path, 'w780'),
    subtitle: null, genre: null, provider: null,
  }));
}

async function addDetails(item) {
  if (DEMO || item.kind === 'book') return item;
  const d = await tmdb(`/${item.kind === 'show' ? 'tv' : 'movie'}/${item.source_id}`, { append_to_response: 'watch/providers', language: 'en-US' });
  const us = ((d['watch/providers'] || {}).results || {})[REGION] || {};
  const prov = (us.flatrate || us.free || us.ads || [])[0];
  let subtitle = null;
  if (item.kind === 'show' && d.number_of_seasons) subtitle = `${d.number_of_seasons} season${d.number_of_seasons > 1 ? 's' : ''}`;
  if (item.kind === 'movie' && d.runtime) subtitle = `${Math.floor(d.runtime / 60)}h ${d.runtime % 60}m`;
  return {
    ...item,
    subtitle,
    genre: (d.genres || [])[0] ? d.genres[0].name : null,
    provider: cleanProvider(prov && prov.provider_name),
    backdrop_url: item.backdrop_url || IMG(d.backdrop_path, 'w780'),
  };
}

// ---------- views ----------
function viewMessage(title, body) {
  app.innerHTML = `<div class="card"><h1>${esc(title)}</h1><p class="sub">${esc(body)}</p></div>`;
}

function viewLogin(err = '') {
  app.innerHTML = `
    <div class="topline"><div><h1>Send to ${esc(sister)}<span>.</span></h1><div class="sub">Sign in once on this phone</div></div></div>
    <form class="card" id="login">
      <label class="field"><span>Email</span><input class="input" type="email" name="email" autocomplete="email" required></label>
      <label class="field"><span>Password</span><input class="input" type="password" name="password" autocomplete="current-password" required></label>
      ${err ? `<div class="err">${esc(err)}</div>` : ''}
      <button class="btn primary" type="submit">Sign in</button>
    </form>`;
  $('#login').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const btn = e.target.querySelector('button');
    btn.disabled = true; btn.textContent = 'Signing in...';
    const { error } = await sb.auth.signInWithPassword({ email: f.get('email'), password: f.get('password') });
    if (error) viewLogin(error.message === 'Invalid login credentials' ? 'That email and password don\'t match.' : error.message);
  });
}

function viewCompose() {
  app.innerHTML = `
    <div class="topline">
      <div><h1>Send to ${esc(sister)}<span>.</span></h1><div class="sub">It shows up on her TV right away</div></div>
      ${DEMO ? '' : '<button class="link" id="signout">Sign out</button>'}
    </div>
    <div class="seg" role="group" aria-label="What are you sending?">
      ${[['show', 'Show'], ['movie', 'Movie'], ['book', 'Book']].map(([k, l]) => `<button type="button" data-kind="${k}" aria-pressed="${S.kind === k}">${l}</button>`).join('')}
    </div>
    <label class="search">${ICON.search}<span class="sr" style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)">Search</span>
      <input id="q" type="search" autocomplete="off" placeholder="${S.kind === 'book' ? 'Search books' : S.kind === 'movie' ? 'Search movies' : 'Search shows'}" value="${esc(S.query)}">
    </label>
    <div class="results" id="results"></div>
    <label class="field"><span>Your note</span>
      <textarea class="note" id="note" maxlength="500" rows="2" placeholder="why she'll love it..."></textarea>
    </label>
    <div id="voice"></div>
    <div class="row2">
      <button class="btn primary grow" id="send" type="button">Send to her TV</button>
    </div>
    <section><h2>Letterboxd</h2><div id="lb"></div></section>
    <section><h2>Her reactions</h2><div class="list" id="reactions"></div></section>
    <section><h2>You've sent</h2><div class="list" id="sent"></div></section>`;

  app.querySelectorAll('[data-kind]').forEach((b) => b.addEventListener('click', () => {
    if (S.kind === b.dataset.kind) return;
    const note = $('#note').value;
    S.kind = b.dataset.kind; S.results = []; S.picked = null; S.searchMsg = '';
    viewCompose();
    $('#note').value = note;
    if (S.query.trim().length > 1) runSearch();
  }));
  $('#q').addEventListener('input', (e) => { S.query = e.target.value; S.picked = null; debouncedSearch(); });
  $('#send').addEventListener('click', send);
  const so = $('#signout');
  if (so) so.addEventListener('click', () => sb.auth.signOut());
  renderResults(); renderVoice(); renderLists(); renderLb(); updateSend();
}

function renderResults() {
  const el = $('#results');
  if (!el) return;
  if (S.picked) {
    const p = S.picked;
    const meta = [p.provider, p.subtitle, p.year].filter(Boolean).join(', ');
    el.innerHTML = `
      <div class="result picked">${thumb(p)}
        <div class="r-main"><div class="r-title">${esc(p.title)}</div>
        <div class="r-meta">${S.loadingDetails ? 'Getting details...' : esc(meta || (p.kind === 'book' ? 'Book' : 'No streaming info found'))}</div></div>
        ${ICON.check}
      </div>
      <button class="link" id="change" type="button">Pick something else</button>`;
    $('#change').addEventListener('click', () => { S.picked = null; renderResults(); updateSend(); });
    return;
  }
  if (S.searchMsg) { el.innerHTML = `<div class="hint">${esc(S.searchMsg)}</div>`; return; }
  el.innerHTML = S.results.map((r, i) => `
    <button class="result" type="button" data-i="${i}">${thumb(r)}
      <div class="r-main"><div class="r-title">${esc(r.title)}</div>
      <div class="r-meta">${esc([r.subtitle, r.year].filter(Boolean).join(', '))}</div></div>
    </button>`).join('');
  el.querySelectorAll('[data-i]').forEach((b) => b.addEventListener('click', () => pick(S.results[+b.dataset.i])));
}

async function pick(item) {
  S.picked = item; S.loadingDetails = true;
  renderResults(); updateSend();
  try {
    const full = await addDetails(item);
    if (S.picked === item) S.picked = full;
  } catch (e) {
    toast("Couldn't load streaming info, you can still send it");
  }
  S.loadingDetails = false;
  renderResults(); updateSend();
}

let searchSeq = 0;
async function runSearch() {
  const q = S.query.trim();
  const seq = ++searchSeq;
  if (q.length < 2) { S.results = []; S.searchMsg = ''; renderResults(); return; }
  S.searchMsg = 'Searching...'; renderResults();
  try {
    const results = await searchItems(S.kind, q);
    if (seq !== searchSeq) return;
    S.results = results;
    S.searchMsg = results.length ? '' : 'Nothing found. Try another spelling.';
  } catch (e) {
    if (seq !== searchSeq) return;
    S.results = [];
    S.searchMsg = e.message === 'no-tmdb' ? 'Show and movie search needs a TMDB key in setup.' : "Search isn't working right now. Check your connection.";
  }
  renderResults();
}
const debouncedSearch = debounce(runSearch, 350);

// ---------- voice notes ----------
function renderVoice() {
  const el = $('#voice');
  if (!el) return;
  if (S.recorder) {
    const secs = Math.floor((Date.now() - S.recStart) / 1000);
    el.innerHTML = `<div class="row2"><button class="btn rec grow" id="stop" type="button">${ICON.stop} Stop recording, 0:${String(secs).padStart(2, '0')}</button></div>`;
    $('#stop').addEventListener('click', stopRecording);
    return;
  }
  if (S.voiceUrl) {
    el.innerHTML = `<div class="voice"><audio controls src="${S.voiceUrl}"></audio>
      <button class="icon-btn" id="delvoice" type="button" aria-label="Delete voice note">${ICON.trash}</button></div>`;
    $('#delvoice').addEventListener('click', () => { URL.revokeObjectURL(S.voiceUrl); S.voiceUrl = null; S.voiceBlob = null; renderVoice(); });
    return;
  }
  el.innerHTML = `<button class="btn" id="record" type="button" style="width:100%">${ICON.mic} Record a voice note</button>`;
  $('#record').addEventListener('click', startRecording);
}

let recTimer;
async function startRecording() {
  if (!navigator.mediaDevices || !window.MediaRecorder) { toast("This browser can't record audio"); return; }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const mime = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'].find((m) => MediaRecorder.isTypeSupported(m)) || '';
    const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    const chunks = [];
    rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    rec.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      S.voiceMime = rec.mimeType || mime || 'audio/webm';
      S.voiceBlob = new Blob(chunks, { type: S.voiceMime });
      S.voiceUrl = URL.createObjectURL(S.voiceBlob);
      S.recorder = null;
      clearInterval(recTimer);
      renderVoice();
    };
    rec.start();
    S.recorder = rec; S.recStart = Date.now();
    recTimer = setInterval(() => {
      if ((Date.now() - S.recStart) / 1000 >= MAX_VOICE_SEC) stopRecording(); else renderVoice();
    }, 500);
    renderVoice();
  } catch (e) {
    toast('Allow microphone access to record');
  }
}
function stopRecording() { if (S.recorder && S.recorder.state !== 'inactive') S.recorder.stop(); }

// ---------- send ----------
function updateSend() {
  const b = $('#send');
  if (!b) return;
  b.disabled = !S.picked || S.loadingDetails || S.sending || !!S.recorder;
  b.textContent = S.sending ? 'Sending...' : 'Send to her TV';
}

async function send() {
  if (!S.picked) return;
  S.sending = true; updateSend();
  const p = S.picked;
  const note = $('#note').value.trim() || null;
  try {
    let voice_url = null;
    if (S.voiceBlob && !DEMO) {
      const ext = S.voiceMime.includes('mp4') ? 'm4a' : 'webm';
      const path = `${crypto.randomUUID()}.${ext}`;
      const up = await sb.storage.from('voice').upload(path, S.voiceBlob, { contentType: S.voiceMime.split(';')[0], upsert: false });
      if (up.error) throw up.error;
      voice_url = sb.storage.from('voice').getPublicUrl(path).data.publicUrl;
    }
    const row = {
      kind: p.kind, title: p.title, subtitle: p.subtitle, year: p.year, genre: p.genre,
      poster_url: p.poster_url, backdrop_url: p.backdrop_url, provider: p.provider,
      note, voice_url, source_id: p.source_id,
    };
    if (DEMO) {
      S.sent.unshift({ ...row, id: String(Date.now()), created_at: new Date().toISOString() });
    } else {
      const { error } = await sb.from('recs').insert(row);
      if (error) throw error;
    }
    toast(`Sent. ${p.title} is on her TV`);
    S.picked = null; S.results = []; S.query = '';
    if (S.voiceUrl) URL.revokeObjectURL(S.voiceUrl);
    S.voiceUrl = null; S.voiceBlob = null;
    S.sending = false;
    viewCompose();
    if (!DEMO) loadLists();
  } catch (e) {
    S.sending = false; updateSend();
    toast(`Couldn't send: ${e.message || 'unknown error'}`);
  }
}

// ---------- lists ----------
const TINT = { watched: 'var(--mint)', obsessed: 'var(--peach)', nope: 'var(--ground)' };

function renderLists() {
  const r = $('#reactions'), s = $('#sent');
  if (r) {
    r.innerHTML = S.reactions.length ? S.reactions.map((x) => `
      <div class="item"><div class="t">${esc((x.recs && x.recs.title) || 'A pick you deleted')}</div>
        <span class="tag" style="background:${TINT[x.verdict]}">${esc(verdictLabel(x.verdict, x.recs && x.recs.kind))}</span>
        <span class="ago">${esc(shortAgo(x.created_at))}</span></div>`).join('')
      : `<div class="empty">No reactions yet. When she reacts on the TV, it shows up here.</div>`;
  }
  if (s) {
    s.innerHTML = S.sent.length ? S.sent.map((x) => `
      <div class="item"><div class="t">${esc(x.title)}</div>
        ${x.origin === 'letterboxd' ? `<span class="tag" style="background:var(--butter)">${esc(STARS(x.rating))}</span>` : ''}
        <span class="ago">${esc(shortAgo(x.created_at))}</span>
        <button class="icon-btn" type="button" data-del="${esc(x.id)}" aria-label="Remove ${esc(x.title)} from her TV">${ICON.trash}</button></div>`).join('')
      : `<div class="empty">Nothing sent yet.</div>`;
    s.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', () => removeRec(b.dataset.del)));
  }
}

async function removeRec(id) {
  const rec = S.sent.find((x) => x.id === id);
  if (!rec || !confirm(`Remove "${rec.title}" from her TV?`)) return;
  if (DEMO) { S.sent = S.sent.filter((x) => x.id !== id); renderLists(); return; }
  if (rec.origin === 'letterboxd') {
    const { error } = await sb.from('recs').update({ hidden: true }).eq('id', id);
    if (error) { toast(`Couldn't remove it: ${error.message}`); return; }
    toast('Removed from her TV. Letterboxd won\'t add it back');
    loadLists();
    return;
  }
  const { error } = await sb.from('recs').delete().eq('id', id);
  if (error) { toast(`Couldn't remove it: ${error.message}`); return; }
  if (rec.voice_url) {
    const path = rec.voice_url.split('/voice/')[1];
    if (path) await sb.storage.from('voice').remove([path]);
  }
  toast('Removed from her TV');
  loadLists();
}

async function loadLists() {
  if (DEMO || !sb) return;
  const [sent, reacts] = await Promise.all([
    sb.from('recs').select('id,title,kind,created_at,voice_url,origin,rating,tmdb_id,subtitle,provider').eq('hidden', false).order('created_at', { ascending: false }).limit(40),
    sb.from('reactions').select('id,verdict,created_at,recs(title,kind)').order('created_at', { ascending: false }).limit(15),
  ]);
  if (!sent.error) S.sent = sent.data;
  if (!reacts.error) S.reactions = reacts.data;
  renderLists();
  const st = await sb.rpc('lb_status');
  if (!st.error && st.data && st.data.length) { S.lb = st.data[0]; renderLb(); }
  enrichLetterboxd();
}

// ---------- Letterboxd ----------
function renderLb() {
  const el = $('#lb');
  if (!el) return;
  const lb = S.lb;
  if (!lb || !lb.username) {
    el.innerHTML = '<div class="empty">Not connected. Run supabase/letterboxd.sql to turn it on.</div>';
    return;
  }
  const when = lb.last_sync ? `Last checked ${shortAgo(lb.last_sync)} ago` : 'Not checked yet';
  el.innerHTML = `
    <div class="item"><div class="t" style="white-space:normal">
      <div>@${esc(lb.username)}, films and shows you rate ${esc(STARS(Number(lb.min_rating)))}+ go to her TV</div>
      <div class="sub">${esc(when)}${lb.last_result ? `: ${esc(lb.last_result)}` : ''}</div></div>
      <button class="btn" id="lbsync" type="button" ${S.syncing ? 'disabled' : ''}>${S.syncing ? 'Checking...' : 'Sync now'}</button>
    </div>`;
  $('#lbsync').addEventListener('click', syncLb);
}

async function syncLb() {
  if (DEMO || !sb) return;
  S.syncing = true; renderLb();
  const { data, error } = await sb.rpc('sync_letterboxd');
  S.syncing = false;
  toast(error ? `Sync failed: ${error.message}` : String(data));
  loadLists();
}

// Fill in seasons/runtime, genre and where-to-stream for Letterboxd picks, a few at a time.
let enriching = false;
async function enrichLetterboxd() {
  if (enriching || !isSet(cfg.TMDB_API_KEY)) return;
  enriching = true;
  const todo = S.sent.filter((x) => x.origin === 'letterboxd' && x.tmdb_id && x.subtitle == null).slice(0, 6);
  for (const x of todo) {
    try {
      const full = await addDetails({ kind: x.kind, source_id: x.tmdb_id, backdrop_url: null });
      await sb.from('recs').update({
        subtitle: full.subtitle || '', genre: full.genre, provider: full.provider, backdrop_url: full.backdrop_url,
      }).eq('id', x.id);
      x.subtitle = full.subtitle || '';
    } catch (e) { /* try again next time */ }
  }
  enriching = false;
}

// ---------- demo ----------
function demoSearch(kind, q) {
  const pool = {
    show: [['The Bear', '2022'], ['The Big Bang Theory', '2007'], ['Bear Grylls: Running Wild', '2014']],
    movie: [['Paddington 2', '2017'], ['Past Lives', '2023']],
    book: [['Tomorrow, and Tomorrow, and Tomorrow', '2022', 'Gabrielle Zevin'], ['The Midnight Library', '2020', 'Matt Haig']],
  }[kind];
  const hits = pool.filter(([t]) => t.toLowerCase().includes(q.toLowerCase()));
  return (hits.length ? hits : pool).map(([title, year, author], i) => ({
    kind, source_id: `demo${i}`, title, year, subtitle: author || null, poster_url: null, backdrop_url: null,
    genre: null, provider: kind === 'show' ? 'Hulu' : null,
  }));
}

// ---------- boot ----------
async function boot() {
  if (DEMO) {
    const ago = (h) => new Date(Date.now() - h * 3600000).toISOString();
    S.reactions = [
      { verdict: 'obsessed', created_at: ago(2), recs: { title: 'Severance', kind: 'show' } },
      { verdict: 'watched', created_at: ago(26), recs: { title: 'Shrinking', kind: 'show' } },
      { verdict: 'nope', created_at: ago(72), recs: { title: 'Slow Horses', kind: 'show' } },
    ];
    S.sent = [
      { id: 'a', title: 'Severance', created_at: ago(48) },
      { id: 'b', title: 'Shrinking', created_at: ago(96) },
    ];
    S.lb = { username: 'megadong420', min_rating: 3.5, last_sync: ago(1), last_result: '2 new, 31 rated 3.5+ in feed' };
    S.sent.unshift({ id: 'c', title: 'Godzilla Minus One', created_at: ago(30), origin: 'letterboxd', rating: 4 });
    viewCompose();
    return;
  }
  if (!isSet(cfg.SUPABASE_URL) || !isSet(cfg.SUPABASE_ANON_KEY)) {
    viewMessage('Almost ready', 'This page is missing its Supabase settings. Add them in your GitHub repo secrets and redeploy (see the setup guide).');
    return;
  }
  viewMessage('Loading', 'One sec...');
  try {
    const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
    sb = createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true } });
  } catch (e) {
    viewMessage("Can't load", 'Check your connection and reload the page.');
    return;
  }
  let signedIn = null;
  const show = (session) => {
    const now = !!session;
    if (now === signedIn) return;
    signedIn = now;
    if (now) { viewCompose(); loadLists(); } else viewLogin();
  };
  const { data } = await sb.auth.getSession();
  show(data.session);
  sb.auth.onAuthStateChange((_e, session) => show(session));
  setInterval(() => { if (!document.hidden && signedIn) loadLists(); }, 60000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && signedIn) loadLists(); });
}

boot();
