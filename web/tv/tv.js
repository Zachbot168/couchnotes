// From Zach TV app. Plain JS, no build step.
(function () {
  const { cfg, isSet, pastelFor, esc, timeAgo, verdictLabel, rpc } = window.FZ;

  const stage = document.getElementById('stage');
  const app = document.getElementById('app');
  const toastEl = document.getElementById('toast');
  const audio = document.getElementById('voice');

  const params = new URLSearchParams(location.search);
  const DEMO = params.has('demo');
  let tvKey = params.get('k') || '';
  try {
    if (tvKey) localStorage.setItem('fz_tv_key', tvKey);
    else tvKey = localStorage.getItem('fz_tv_key') || '';
  } catch (_) { /* storage can be unavailable; the key in the URL still works */ }

  const sister = isSet(cfg.SISTER_NAME) ? cfg.SISTER_NAME : 'sis';
  const WEEK = 7 * 24 * 3600 * 1000;
  const POLL_MS = 3 * 60 * 1000;

  const state = {
    recs: [],
    loaded: false,
    error: null,      // 'config' | 'nokey' | 'badkey' | 'network'
    tab: null,
    returnFid: null,
    voiceId: null,
    lastJson: '',
  };

  // ---------- icons ----------
  const ICON = {
    play: '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4.5v15l13-7.5z"/></svg>',
    pause: '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6 4h4v16H6zM14 4h4v16h-4z"/></svg>',
    mic: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3z"/><path d="M19 11a7 7 0 0 1-14 0M12 18v3"/></svg>',
  };

  // ---------- layout ----------
  // Scale the fixed 1280x720 design to whatever the TV reports, keeping a small
  // margin so TVs that crop the edges (overscan) don't cut anything off.
  const SAFE = Math.min(0.1, Math.max(0, parseFloat(params.get('safe') || '0.03')));
  function fit() {
    const vv = window.visualViewport;
    const w = (vv && vv.width) || document.documentElement.clientWidth || window.innerWidth || screen.width;
    const h = (vv && vv.height) || document.documentElement.clientHeight || window.innerHeight || screen.height;
    if (!w || !h) return;
    const s = Math.min(w / 1280, h / 720) * (1 - SAFE * 2);
    const x = (w - 1280 * s) / 2;
    const y = (h - 720 * s) / 2;
    stage.style.transform = `translate(${x}px, ${y}px) scale(${s})`;
  }
  window.addEventListener('resize', fit);
  window.addEventListener('orientationchange', fit);
  if (window.visualViewport) window.visualViewport.addEventListener('resize', fit);
  window.addEventListener('load', fit);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(fit);
  [0, 100, 400, 1000, 2500].forEach((ms) => setTimeout(fit, ms));
  fit();

  // ---------- data ----------
  const stars = (n) => {
    if (n == null) return '';
    const f = Math.floor(n);
    return '\u2605'.repeat(f) + (n - f >= 0.5 ? '\u00BD' : '');
  };
  const isLb = (r) => r.origin === 'letterboxd';
  const noteOrStars = (r) => r.note || (r.rating != null ? `${stars(r.rating)} from Zach` : '');
  const isNew = (r) => !r.verdict && Date.now() - new Date(r.created_at).getTime() < WEEK;
  const isSeen = (r) => r.verdict === 'watched' || r.verdict === 'obsessed';
  const byId = (id) => state.recs.find((r) => r.id === id);

  async function load() {
    if (DEMO) {
      if (!state.loaded) state.recs = demoRecs();
      state.loaded = true;
      render();
      return;
    }
    if (!isSet(cfg.SUPABASE_URL) || !isSet(cfg.SUPABASE_ANON_KEY)) { state.error = 'config'; state.loaded = true; render(); return; }
    if (!tvKey) { state.error = 'nokey'; state.loaded = true; render(); return; }
    try {
      const rows = (await rpc('tv_get_recs', { k: tvKey })) || [];
      const json = JSON.stringify(rows);
      const changed = json !== state.lastJson || state.error;
      state.lastJson = json;
      state.recs = rows;
      state.error = null;
      state.loaded = true;
      if (changed) render();
    } catch (e) {
      // Keep showing what we have if a background refresh fails.
      if (state.recs.length && /fetch|network|HTTP 5/i.test(e.message)) return;
      state.error = /tv key/i.test(e.message) ? 'badkey' : 'network';
      state.loaded = true;
      render();
    }
  }

  // ---------- rendering ----------
  function art(r, cls) {
    const p = pastelFor(r.id);
    const img = cls === 'card-art'
      ? (r.kind === 'book' ? r.poster_url : (r.backdrop_url || r.poster_url))
      : cls === 'poster' ? r.poster_url : (r.kind === 'book' ? r.poster_url : (r.backdrop_url || r.poster_url));
    const book = r.kind === 'book' ? ' book' : '';
    return `<div class="${cls}${book}" style="background:${p.bg};color:${p.ink}">
      ${esc(r.title)}
      ${img ? `<img src="${esc(img)}" alt="" loading="lazy" onerror="this.remove()">` : ''}
      ${cls === 'card-art' ? cardBadge(r) : ''}
    </div>`;
  }

  function cardBadge(r) {
    if (isNew(r)) return '<span class="badge">New</span>';
    if (r.verdict) return `<span class="badge verdict">${esc(verdictLabel(r.verdict, r.kind))}</span>`;
    return '';
  }

  function chips(r, withProvider = true) {
    const out = [];
    if (withProvider && r.provider) out.push(`<span class="chip provider">${esc(r.provider)}</span>`);
    if (r.kind === 'book') out.push('<span class="chip provider">Book</span>');
    if (r.subtitle) out.push(`<span class="chip">${esc(r.subtitle)}</span>`);
    if (r.genre) out.push(`<span class="chip">${esc(r.genre)}</span>`);
    if (r.rating != null) out.push(`<span class="chip stars">Zach ${stars(r.rating)}</span>`);
    return `<div class="chips">${out.join('')}</div>`;
  }

  function voiceLabel(r) {
    return state.voiceId === r.id && !audio.paused ? `${ICON.pause} Pause voice note` : `${ICON.mic} Play Zach's voice note`;
  }

  function primaryAction(r) {
    if (r.kind !== 'book' && r.provider) {
      return `<button class="btn primary focusable" data-fid="hero-watch" data-act="watch" data-id="${r.id}">${ICON.play} Watch on ${esc(r.provider)}</button>`;
    }
    return `<button class="btn primary focusable" data-fid="hero-open" data-act="open" data-id="${r.id}">${r.kind === 'book' ? "Read Zach's note" : 'See details'}</button>`;
  }

  function tabsFor() {
    const counts = { show: 0, movie: 0, book: 0, watched: 0 };
    state.recs.forEach((r) => { counts[r.kind]++; if (isSeen(r)) counts.watched++; });
    const all = [['show', 'Shows'], ['movie', 'Movies'], ['book', 'Books'], ['watched', 'Watched']];
    if (!state.tab || (counts[state.tab] === 0 && state.tab !== 'watched')) {
      state.tab = (all.find(([k]) => k !== 'watched' && counts[k] > 0) || ['show'])[0];
    }
    return all;
  }

  function renderHome() {
    const recs = state.recs;
    const newCount = recs.filter(isNew).length;
    const hero = recs.find((r) => !r.verdict && !isLb(r)) || recs.find((r) => !r.verdict) || recs[0];
    const tabs = tabsFor();
    const list = recs.filter((r) => (state.tab === 'watched' ? isSeen(r) : r.kind === state.tab));

    const heroHtml = hero ? `
      <section class="hero">
        <div class="hero-text">
          <div class="hero-meta">${isLb(hero) ? 'From Zach\'s Letterboxd' : hero.verdict ? 'From Zach' : 'New from Zach'}, ${esc(timeAgo(hero.created_at))}</div>
          <h1 class="${hero.title.length > 22 ? 'long' : ''}">${esc(hero.title)}</h1>
          ${chips(hero)}
          <div class="actions">
            ${primaryAction(hero)}
            ${hero.voice_url ? `<button class="btn focusable" data-fid="hero-voice" data-act="voice" data-id="${hero.id}">${voiceLabel(hero)}</button>` : ''}
            ${hero.kind !== 'book' && hero.provider && !hero.voice_url ? `<button class="btn focusable" data-fid="hero-more" data-act="open" data-id="${hero.id}">More</button>` : ''}
          </div>
        </div>
        <div class="hero-art">
          ${art(hero, 'art')}
          ${noteOrStars(hero) ? `<div class="sticky"><p class="${noteOrStars(hero).length > 70 ? 'long' : ''}">${esc(clip(hero.note || `gave it ${stars(hero.rating)}`, 110))}</p><div class="sig">- Z</div></div>` : ''}
        </div>
      </section>` : `
      <section class="hero">
        <div class="hero-empty">
          <h1>No picks yet</h1>
          <p>Zach's picking something good. Check back soon.</p>
        </div>
      </section>`;

    const cards = list.map((r) => `
      <button class="card focusable" data-fid="card-${r.id}" data-act="open" data-id="${r.id}">
        ${art(r, 'card-art')}
        <div class="card-title">${esc(r.title)}</div>
        <div class="card-note">${esc(noteOrStars(r))}</div>
      </button>`).join('');

    const emptyRow = state.tab === 'watched'
      ? 'Nothing here yet. Mark a pick as watched and it lands here.'
      : 'No picks in this one yet.';

    app.innerHTML = `
      <div class="home">
        <header class="topbar">
          <div class="wordmark">from zach<span>.</span></div>
          <div class="greeting"><span>Hey ${esc(sister)}</span>
            <span class="pill-new">${newCount ? `${newCount} new pick${newCount > 1 ? 's' : ''}` : 'All caught up'}</span></div>
        </header>
        ${heroHtml}
        ${recs.length ? `
        <section class="row">
          <div class="row-head">
            <h2>${state.tab === 'watched' ? "Picks you've watched" : 'More picks from Zach'}</h2>
            <div class="tabs" role="tablist">
              ${tabs.map(([k, label]) => `<button role="tab" aria-selected="${k === state.tab}" class="tab focusable ${k === state.tab ? 'on' : ''}" data-fid="tab-${k}" data-act="tab" data-tab="${k}">${label}</button>`).join('')}
            </div>
          </div>
          ${list.length ? `<div class="cards">${cards}</div>` : `<div class="row-empty">${emptyRow}</div>`}
        </section>` : ''}
      </div>`;
  }

  function renderDetail(r) {
    const isBook = r.kind === 'book';
    const verdicts = ['watched', 'obsessed', 'nope'];
    const tints = { watched: 'var(--mint)', obsessed: 'var(--peach)', nope: 'var(--white)' };
    app.innerHTML = `
      <div class="detail">
        <div class="detail-art">
          ${art(r, 'poster')}
          <div class="sticky"><p>${esc(isLb(r) ? sentPhrase(r.created_at).replace('sent you this', 'watched it') : sentPhrase(r.created_at))}</p><div class="sig">- Z</div></div>
        </div>
        <div class="detail-text">
          <div class="hero-meta">${isLb(r) ? 'From Zach\'s Letterboxd' : 'Zach\'s pick'}${r.year ? `, ${esc(r.year)}` : ''}</div>
          <h1 class="${r.title.length > 18 ? 'long' : ''}">${esc(r.title)}</h1>
          ${chips(r)}
          ${r.note || r.voice_url ? `
          <div class="why">
            <div class="why-head">Why Zach thinks you'll like it</div>
            ${r.note ? `<p>${esc(r.note)}</p>` : ''}
            ${r.voice_url ? `
            <div class="player">
              <button class="play focusable" data-fid="play" data-act="voice" data-id="${r.id}" aria-label="Play Zach's voice note">${state.voiceId === r.id && !audio.paused ? ICON.pause : ICON.play}</button>
              <div class="wave" aria-hidden="true">${waveBars(r.id)}</div>
              <div class="time" id="vtime">Voice note</div>
            </div>` : ''}
          </div>` : ''}
          <div class="actions">
            ${!isBook && r.provider ? `<button class="btn primary focusable" data-fid="d-watch" data-act="watch" data-id="${r.id}">${ICON.play} Open in ${esc(r.provider)}</button>` : ''}
            ${verdicts.map((v) => `<button class="btn focusable ${r.verdict === v ? 'picked' : ''}" style="background:${tints[v]}" data-fid="d-${v}" data-act="react" data-v="${v}" data-id="${r.id}">${esc(verdictLabel(v, r.kind))}</button>`).join('')}
          </div>
          <div class="react-hint">${r.verdict ? `Zach can see you said "${esc(verdictLabel(r.verdict, r.kind))}"` : "Your reaction goes straight to Zach's phone"}</div>
        </div>
      </div>`;
    updateWave();
  }

  function renderMessage(title, body) {
    app.innerHTML = `<div class="message"><h1>${esc(title)}</h1><p>${esc(body)}</p></div>`;
  }

  function render() {
    const prevFid = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.fid : null;
    if (!state.loaded) { renderMessage('from zach.', 'Loading your picks...'); return; }
    if (state.error && !state.recs.length) {
      const msgs = {
        config: ['Almost ready', 'The app is missing its server settings. Zach needs to finish setup.'],
        nokey: ['This TV isn\'t paired yet', 'Open the app from the From Zach icon on your home screen.'],
        badkey: ['This TV isn\'t paired yet', 'The pairing key doesn\'t match. Zach needs to check the setup.'],
        network: ['Can\'t reach Zach\'s picks', 'Check the TV\'s internet connection. It will keep trying on its own.'],
      };
      renderMessage(...msgs[state.error]);
      return;
    }
    const m = location.hash.match(/rec=([\w-]+)/);
    const rec = m && byId(m[1]);
    if (rec) renderDetail(rec); else renderHome();
    restoreFocus(prevFid, !!rec);
  }

  function restoreFocus(prevFid, inDetail) {
    const pick = (sel) => sel && app.querySelector(`[data-fid="${sel}"]`);
    let el = pick(prevFid);
    if (!el && !inDetail && state.returnFid) { el = pick(state.returnFid); }
    if (!el) {
      el = inDetail
        ? app.querySelector('[data-fid="d-watch"], [data-fid="play"], [data-fid^="d-"]')
        : app.querySelector('[data-fid^="hero-"], .tab.on, .focusable');
    }
    if (el) focusEl(el);
  }

  // ---------- actions ----------
  app.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]');
    if (!el) return;
    const r = el.dataset.id ? byId(el.dataset.id) : null;
    switch (el.dataset.act) {
      case 'open':
        state.returnFid = el.dataset.fid;
        location.hash = `rec=${r.id}`;
        break;
      case 'tab':
        state.tab = el.dataset.tab;
        render();
        break;
      case 'watch':
        openProvider(r);
        break;
      case 'voice':
        toggleVoice(r);
        break;
      case 'react':
        react(r, el.dataset.v);
        break;
    }
  });

  async function react(r, v) {
    const prev = r.verdict;
    r.verdict = v;
    render();
    if (DEMO) { toast(`Sent to Zach: ${verdictLabel(v, r.kind)}`); return; }
    try {
      await rpc('tv_react', { k: tvKey, rec: r.id, v });
      toast(`Sent to Zach: ${verdictLabel(v, r.kind)}`);
    } catch (e) {
      r.verdict = prev;
      render();
      toast("Couldn't send that. Try again in a sec.");
    }
  }

  function openProvider(r) {
    const bridge = window.FromZachTV;
    if (bridge && typeof bridge.openApp === 'function') {
      const ok = String(bridge.openApp(r.provider)) === 'true';
      if (!ok) toast(`Open ${r.provider} from your home screen to watch`);
      return;
    }
    toast(`Open ${r.provider} on your TV to watch ${r.title}`);
  }

  function toggleVoice(r) {
    if (state.voiceId === r.id && !audio.paused) {
      audio.pause();
    } else {
      if (state.voiceId !== r.id) {
        audio.src = r.voice_url;
        state.voiceId = r.id;
      }
      audio.play().catch(() => toast("Couldn't play the voice note"));
    }
  }

  function syncVoiceButtons() {
    const r = byId(state.voiceId);
    if (!r) return;
    const hb = app.querySelector('[data-fid="hero-voice"]');
    if (hb) hb.innerHTML = voiceLabel(r);
    const pb = app.querySelector('[data-fid="play"]');
    if (pb) pb.innerHTML = !audio.paused ? ICON.pause : ICON.play;
    updateWave();
  }
  ['play', 'pause', 'ended', 'timeupdate'].forEach((ev) => audio.addEventListener(ev, syncVoiceButtons));

  function waveBars(id) {
    let seed = 0;
    for (const c of String(id)) seed = (seed * 33 + c.charCodeAt(0)) >>> 0;
    let out = '';
    for (let i = 0; i < 44; i++) {
      seed = (seed * 1103515245 + 12345) >>> 0;
      out += `<i style="height:${8 + (seed % 25)}px"></i>`;
    }
    return out;
  }

  function updateWave() {
    const wave = app.querySelector('.wave');
    const t = document.getElementById('vtime');
    const m = location.hash.match(/rec=([\w-]+)/);
    if (!wave || !m || m[1] !== state.voiceId) return;
    const dur = audio.duration || 0;
    const frac = dur ? audio.currentTime / dur : 0;
    const bars = wave.children;
    for (let i = 0; i < bars.length; i++) bars[i].classList.toggle('on', i / bars.length < frac);
    if (t && dur && isFinite(dur)) t.textContent = `${fmt(audio.currentTime)} of ${fmt(dur)}`;
  }
  const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

  let toastTimer;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), 3200);
  }

  function sentPhrase(iso) {
    const t = timeAgo(iso);
    return /^[A-Z]/.test(t) ? `sent you this on ${t}` : `sent you this ${t}`;
  }

  function clip(s, n) { return s.length > n ? `${s.slice(0, n - 1).trimEnd()}...` : s; }

  // ---------- remote / D-pad navigation ----------
  function focusEl(el) {
    el.focus({ preventScroll: true });
    const row = el.closest('.cards');
    if (row) {
      const left = el.offsetLeft;
      const right = left + el.offsetWidth;
      if (left - row.scrollLeft < 8) row.scrollLeft = left - 8;
      else if (right - row.scrollLeft > row.clientWidth - 8) row.scrollLeft = right - row.clientWidth + 8;
    }
    stage.scrollTop = 0;
    stage.scrollLeft = 0;
  }

  function move(dir) {
    const list = [...app.querySelectorAll('.focusable')].filter((el) => el.offsetParent !== null);
    if (!list.length) return;
    const cur = document.activeElement;
    if (!list.includes(cur)) { focusEl(list[0]); return; }
    const a = cur.getBoundingClientRect();
    const ax = a.left + a.width / 2, ay = a.top + a.height / 2;
    let best = null, bestScore = Infinity;
    for (const el of list) {
      if (el === cur) continue;
      const b = el.getBoundingClientRect();
      const bx = b.left + b.width / 2, by = b.top + b.height / 2;
      let primary, ortho;
      if (dir === 'left') { if (bx >= ax - 1) continue; primary = Math.max(0, a.left - b.right); ortho = Math.abs(by - ay); }
      else if (dir === 'right') { if (bx <= ax + 1) continue; primary = Math.max(0, b.left - a.right); ortho = Math.abs(by - ay); }
      else if (dir === 'up') { if (by >= ay - 1) continue; primary = Math.max(0, a.top - b.bottom); ortho = Math.abs(bx - ax); }
      else { if (by <= ay + 1) continue; primary = Math.max(0, b.top - a.bottom); ortho = Math.abs(bx - ax); }
      const score = primary + ortho * 2;
      if (score < bestScore) { bestScore = score; best = el; }
    }
    if (best) focusEl(best);
  }

  document.addEventListener('keydown', (e) => {
    const dirs = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };
    if (dirs[e.key]) { e.preventDefault(); move(dirs[e.key]); return; }
    if (e.key === 'Escape' || e.key === 'Backspace' || e.key === 'BrowserBack' || e.key === 'GoBack') {
      if (location.hash.includes('rec=')) { e.preventDefault(); history.back(); }
      return;
    }
    if (e.key === 'MediaPlayPause' || e.keyCode === 179) {
      const r = byId(state.voiceId) || byId((location.hash.match(/rec=([\w-]+)/) || [])[1]);
      if (r && r.voice_url) { e.preventDefault(); toggleVoice(r); }
    }
  });

  // Back button from the Android wrapper: returns true if the page handled it.
  window.fzHandleBack = function () {
    if (location.hash.includes('rec=')) { history.back(); return true; }
    return false;
  };

  window.addEventListener('hashchange', () => {
    if (!location.hash.includes('rec=') && state.voiceId) audio.pause();
    render();
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
  setInterval(load, POLL_MS);

  // ---------- demo data (open tv/?demo=1) ----------
  function demoRecs() {
    const ago = (d) => new Date(Date.now() - d * 86400000).toISOString();
    return [
      { id: 'd1', created_at: ago(2), kind: 'show', title: 'Severance', subtitle: '2 seasons', genre: 'Mystery', provider: 'Apple TV+', note: 'push through ep 1. trust me, ep 3 is where it gets insane', voice_url: 'demo.m4a', verdict: null },
      { id: 'd2', created_at: ago(3), kind: 'show', title: 'The Bear', subtitle: '4 seasons', genre: 'Drama', provider: 'Hulu', note: 'the kitchen chaos is SO stressful in the best way', voice_url: 'demo.m4a', verdict: null },
      { id: 'd3', created_at: ago(4), kind: 'show', title: 'Shrinking', subtitle: '2 seasons', genre: 'Comedy', provider: 'Apple TV+', note: 'comfort show, cried twice', verdict: null },
      { id: 'd4', created_at: ago(9), kind: 'show', title: 'Abbott Elementary', subtitle: '5 seasons', genre: 'Comedy', provider: 'Hulu', note: '20 min eps, perfect for bed', verdict: 'obsessed' },
      { id: 'd5', created_at: ago(12), kind: 'show', title: 'Slow Horses', subtitle: '5 seasons', genre: 'Thriller', provider: 'Apple TV+', note: 'if you liked Severance', verdict: null },
      { id: 'd6', created_at: ago(15), kind: 'show', title: 'Only Murders in the Building', subtitle: '5 seasons', genre: 'Mystery', provider: 'Hulu', note: 'cozy mystery night', verdict: 'watched' },
      { id: 'd7', created_at: ago(5), kind: 'movie', title: 'Paddington 2', subtitle: '1h 44m', genre: 'Family', provider: null, note: 'perfect movie. no notes', verdict: null },
      { id: 'd9', created_at: ago(20), kind: 'movie', title: 'Godzilla Minus One', subtitle: '2h 5m', genre: 'Action', provider: 'Netflix', note: 'Period piece in disguise of a monster movie.', origin: 'letterboxd', rating: 4, verdict: null },
      { id: 'd10', created_at: ago(25), kind: 'movie', title: 'Spider-Man: Across the Spider-Verse', subtitle: '2h 20m', genre: 'Animation', provider: null, note: null, origin: 'letterboxd', rating: 4.5, verdict: null },
      { id: 'd8', created_at: ago(6), kind: 'book', title: 'Tomorrow, and Tomorrow, and Tomorrow', subtitle: 'Gabrielle Zevin', genre: 'Fiction', provider: null, note: 'two friends making video games. made me think of us as kids', verdict: null },
    ];
  }

  render();
  load();
})();
