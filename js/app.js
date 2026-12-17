/* =========================================================
   Lupil mind — ИИ-собеседник бренда Sen Jurek (сайт).

   Вход — через общий клиент Google бренда (тот же, что у Sen), поэтому у обоих продуктов
   одна скрытая папка приложения в Google Диске. Разговоры лежат там в lupil-mind-chats.json
   (js/talks.js) и видны и здесь, и в чате Lupil mind внутри Sen.
   Сервер — общий с Sen (LM_CONFIG.api): /api/auth (вход, токен Диска) и /api/chat (ответы Gemini).
   Отвечает только ИИ; готовых шаблонных ответов нет. Чат открывается с 18 лет и после согласия.
   ========================================================= */
(function () {
  'use strict';
  const C = window.LM_CONFIG, ART = window.LM_ART, TALK = window.LupilTalks, IC = window.LM_ICONS, DICT = window.LM_I18N;
  const KEY = 'lupilmind.v1', DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
  const API = 'https://www.googleapis.com/drive/v3', UP = 'https://www.googleapis.com/upload/drive/v3';
  const SEN_FILE = 'sen-jurek-state.json';
  const CRISIS = /(суицид|покончить с собой|покончу|не хочу жить|не хочется жить|убить себя|убью себя|хочу умереть|умереть хочу|лучше бы меня не было|самоповрежд|порезать себя|режу себя|причинить себе вред|нет смысла жить|жить не хочу|өзімді өлтір|өлгім келеді|өмір сүргім келмейді|өзіме қол жұмса|өзіме зиян|өмірдің мәні жоқ|suicid|kill myself|want to die|end my life|don'?t want to live|self[- ]?harm|hurt myself|cut myself|no reason to live)/i;

  /* ---------- состояние (на устройстве) ---------- */
  const DEF = () => ({ v: 1, lang: '', theme: 'system', country: '', countrySrc: '', client: null, consent: null, declined: false, birthYear: '', name: '', chats: [], current: '', gone: [], senAt: 0 });
  let S = (() => { try { return Object.assign(DEF(), JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { return DEF(); } })();
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* место закончилось — разговоры всё равно в Диске */ } };

  /* ---------- мелочи ---------- */
  const $ = (s, r = document) => r.querySelector(s);
  const E = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const I = (n, cls = '') => `<svg class="ico ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${IC[n] || ''}</svg>`;
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const httpOk = /^https?:$/.test(location.protocol);
  const detect = () => { const q = new URLSearchParams(location.search).get('lang'); if (DICT[q]) return q; const n = (navigator.language || 'ru').slice(0, 2); return DICT[n] ? n : 'ru'; };
  const L = () => (DICT[S.lang] ? S.lang : detect());
  const t = (k, ...a) => { let s = (DICT[L()] || DICT.ru)[k]; if (s == null) s = DICT.ru[k]; if (s == null) s = k; if (typeof s === 'string') a.forEach((v, i) => { s = s.replace('{' + i + '}', v); }); return s; };
  const plain = (s) => String(s).replace(/\*\*(.+?)\*\*/g, '$1').replace(/__(.+?)__/g, '$1').replace(/^#{1,6}\s*/gm, '').replace(/^\s*[*-]\s+/gm, '• ').replace(/\n{3,}/g, '\n\n').trim();
  const firstName = () => String(S.name || '').trim().split(/\s+/)[0] || '';
  const age = () => { const y = +S.birthYear; return y > 1900 ? new Date().getFullYear() - y : null; };
  /* страна для телефонов доверия: выбранная, из профиля Sen, по часовому поясу, по языку браузера, иначе Казахстан */
  const TZ = { 'Asia/Almaty': 'KZ', 'Asia/Qyzylorda': 'KZ', 'Asia/Aqtobe': 'KZ', 'Asia/Aqtau': 'KZ', 'Asia/Atyrau': 'KZ', 'Asia/Oral': 'KZ', 'Asia/Qostanay': 'KZ', 'Asia/Bishkek': 'KG', 'Asia/Tashkent': 'UZ', 'Asia/Samarkand': 'UZ', 'Asia/Dushanbe': 'TJ', 'Europe/Moscow': 'RU', 'Europe/Minsk': 'BY', 'Europe/Kyiv': 'UA', 'Europe/Kiev': 'UA', 'Asia/Baku': 'AZ', 'Europe/Istanbul': 'TR', 'Europe/Berlin': 'DE', 'Europe/London': 'GB' };
  const guessCountry = () => {
    let z = ''; try { z = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) { /* нет данных */ }
    if (TZ[z]) return TZ[z];
    if (/^America\//.test(z) && C.helplines.US) return 'US';
    const r = (navigator.language || '').split('-')[1];
    return C.helplines[r] ? r : 'KZ';
  };
  const country = () => (C.helplines[S.country] ? S.country : guessCountry());
  // откуда страна: geo — по местоположению, manual — выбрана, sen — из профиля Sen, иначе — догадка по часовому поясу
  const coSrc = () => (C.helplines[S.country] ? S.countrySrc || 'manual' : 'guess');
  const coName = (k) => { const v = C.helplines[k]; return v ? `${v.flag} ${v.name[L()] || v.name.ru}` : ''; };
  /* страна по местоположению: координаты → код страны (BigDataCloud, без ключа); нет связи — ближайший крупный город */
  let geoBusy = false;
  function detectCountry() {
    return new Promise((resolve) => {
      if (!navigator.geolocation) { toast(t('geo.na')); return resolve(null); }
      geoBusy = true; repaintHelp();
      navigator.geolocation.getCurrentPosition(async (pos) => {
        const { latitude: lat, longitude: lon } = pos.coords;
        let cc = null;
        try {
          const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 6000);
          const r = await fetch(`https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lon}&localityLanguage=en`, { signal: ctl.signal });
          clearTimeout(to); if (r.ok) cc = ((await r.json()).countryCode || '').toUpperCase() || null;
        } catch (e) { /* сервис недоступен — ниже ближайший город */ }
        if (!cc && window.LM_GEO) cc = window.LM_GEO.nearest(lat, lon);
        geoBusy = false;
        if (cc && C.helplines[cc]) { S.country = cc; S.countrySrc = 'geo'; save(); toast(t('geo.ok', coName(cc))); }
        else toast(t('geo.none'));
        repaintHelp(); rerenderSheet(); resolve(cc);
      }, () => { geoBusy = false; repaintHelp(); toast(t('geo.denied')); resolve(null); },
      { enableHighAccuracy: false, timeout: 15000, maximumAge: 6 * 3600e3 });
    });
  }
  // фото профиля Google или первая буква имени
  const avatar = (size = 36) => {
    const n = firstName() || (S.client && S.client.email) || '?', pic = S.client && S.client.picture;
    const letter = `<span class="ava-l">${E(n.trim()[0] ? n.trim()[0].toUpperCase() : '?')}</span>`;
    return `<span class="ava" style="width:${size}px;height:${size}px">${letter}${pic ? `<img src="${E(pic)}" alt="" referrerpolicy="no-referrer" loading="lazy" onerror="this.remove()">` : ''}</span>`;
  };
  const lines = () => C.helplines[country()].items.slice(0, 3).map((x) => ({ phone: x.phone, title: x.title[L()] || x.title.ru }));
  const fmtDay = (ts) => {
    const d = new Date(ts), now = new Date(), y = new Date(now); y.setDate(now.getDate() - 1);
    const same = (a, b) => a.toDateString() === b.toDateString();
    if (same(d, now)) return t('today');
    if (same(d, y)) return t('yesterday');
    return d.toLocaleDateString(L() === 'kk' ? 'kk-KZ' : L() === 'en' ? 'en-GB' : 'ru-RU', { day: 'numeric', month: 'long', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
  };
  const fmtTime = (ts) => new Date(ts).toLocaleTimeString(L() === 'en' ? 'en-GB' : 'ru-RU', { hour: '2-digit', minute: '2-digit' });

  function applyTheme() {
    const dark = S.theme === 'dark' || (S.theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    document.documentElement.lang = L();
    const m = $('meta[name="theme-color"]'); if (m) m.content = dark ? '#151311' : '#F6F3EE';
  }
  matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', applyTheme);

  /* ---------- всплывающее сообщение и окна ---------- */
  let toastT = 0;
  function toast(text) {
    let el = $('#toast'); if (!el) { el = document.createElement('div'); el.id = 'toast'; el.className = 'toast'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
    el.textContent = text; el.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('on'), 2800);
  }
  function confirmBox({ title, text, ok, danger }) {
    return new Promise((res) => {
      const o = document.createElement('div'); o.className = 'scrim';
      o.innerHTML = `<div class="dialog" role="alertdialog" aria-modal="true" aria-labelledby="dlgT"><h2 class="h3" id="dlgT">${E(title)}</h2>${text ? `<p class="muted mt8">${E(text)}</p>` : ''}
        <div class="row-end mt20"><button class="btn ghost" data-r="0">${E(t('cancel'))}</button><button class="btn ${danger ? 'danger' : 'dark'}" data-r="1">${E(ok)}</button></div></div>`;
      const done = (v) => { o.remove(); res(v); };
      o.addEventListener('click', (e) => { const b = e.target.closest('[data-r]'); if (b) done(b.dataset.r === '1'); else if (e.target === o) done(false); });
      o.addEventListener('keydown', (e) => { if (e.key === 'Escape') done(false); });
      document.body.appendChild(o); $('[data-r="1"]', o).focus();
    });
  }

  /* ---------- вход через Google (общий клиент Sen Jurek) ---------- */
  const redirectUri = () => location.origin + '/';
  function signIn() {
    const st = uid() + uid();
    sessionStorage.setItem('lm.state', st);
    const q = new URLSearchParams({ client_id: C.googleClientId, redirect_uri: redirectUri(), response_type: 'code', state: st, scope: 'openid email profile ' + DRIVE_SCOPE, access_type: 'offline', prompt: 'consent select_account', include_granted_scopes: 'true' });
    location.assign('https://accounts.google.com/o/oauth2/v2/auth?' + q);
  }
  async function finishSignIn() {
    const p = new URLSearchParams(location.search);
    const code = p.get('code'), state = p.get('state'), err = p.get('error');
    if (!code && !err) return;
    history.replaceState(null, '', location.pathname);
    if (err || !code || state !== sessionStorage.getItem('lm.state')) { toast(t('signin.err')); return; }
    sessionStorage.removeItem('lm.state');
    paint('signing');
    try {
      const r = await fetch(C.api + '/api/auth', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ provider: 'google', code, redirectUri: redirectUri() }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.id) throw new Error(j.error || 'auth');
      const prevId = S.client && S.client.id;
      if (prevId && prevId !== j.id) Object.assign(S, { chats: [], current: '', gone: [], consent: null, birthYear: '', name: '', senAt: 0 }); // другой аккаунт
      S.client = { id: j.id, token: j.token, email: j.email || '', picture: j.picture || '', drive: j.drive || null };
      if (!S.name && j.name) S.name = j.name;
      save();
    } catch (e) {
      toast(e.message && e.message !== 'auth' && e.message !== 'Failed to fetch' ? e.message : t('signin.off'));
    }
  }

  /* ---------- Google Диск ---------- */
  const drv = () => (S.client && S.client.drive) || null;
  const driveOn = () => !!(S.client && drv() && drv().rt && drv().ok);
  let tokP = null;
  async function token(force) {
    const d = drv();
    if (!d || !d.rt) throw Object.assign(new Error('off'), { code: 'off' });
    if (!force && d.at && d.exp - Date.now() > 120e3) return d.at;
    if (tokP) return tokP;
    tokP = (async () => {
      const r = await fetch(C.api + '/api/auth', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'refresh', id: S.client.id, token: S.client.token, rt: d.rt }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.at) { if (j.code === 'revoked') { d.ok = false; d.at = ''; save(); route(); } throw Object.assign(new Error(j.error || 'token'), { code: j.code || 'temp' }); }
      d.at = j.at; d.exp = j.exp; save();
      return j.at;
    })().finally(() => { tokP = null; });
    return tokP;
  }
  async function gfetch(url, opt = {}, retry = true) {
    const tk = await token();
    const r = await fetch(url, Object.assign({}, opt, { headers: Object.assign({}, opt.headers || {}, { Authorization: 'Bearer ' + tk }) }));
    if (r.status === 401 && retry) { await token(true); return gfetch(url, opt, false); }
    if (!r.ok) throw Object.assign(new Error('Google Drive ' + r.status), { status: r.status });
    return r;
  }
  const drive = {
    async list() {
      let files = [], page = '';
      do {
        const q = new URLSearchParams({ spaces: 'appDataFolder', fields: 'nextPageToken,files(id,name,modifiedTime)', pageSize: '1000' });
        if (page) q.set('pageToken', page);
        const j = await (await gfetch(`${API}/files?${q}`)).json();
        files = files.concat(j.files || []); page = j.nextPageToken || '';
      } while (page);
      return files;
    },
    read: (id) => gfetch(`${API}/files/${encodeURIComponent(id)}?alt=media`),
    async upload(name, blob, id) {
      const meta = id ? {} : { name, parents: ['appDataFolder'] };
      const bd = 'lmb' + uid();
      const body = new Blob([`--${bd}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${bd}\r\nContent-Type: ${blob.type || 'application/json'}\r\n\r\n`, blob, `\r\n--${bd}--`]);
      const url = id ? `${UP}/files/${encodeURIComponent(id)}?uploadType=multipart&fields=id,modifiedTime` : `${UP}/files?uploadType=multipart&fields=id,modifiedTime`;
      return (await gfetch(url, { method: id ? 'PATCH' : 'POST', headers: { 'Content-Type': `multipart/related; boundary=${bd}` }, body })).json();
    },
  };

  /* имя, год рождения и страну берём из профиля Sen, если человек им пользуется (та же папка в Диске) */
  async function readSenProfile(files) {
    const f = files.find((x) => x.name === SEN_FILE);
    if (!f) return;
    const j = await (await drive.read(f.id)).json().catch(() => null);
    const st = j && j.state;
    if (!st) return;
    const p = st.profile || {}, set = st.settings || {};
    if (p.name) S.name = p.name;
    if (!S.birthYear && p.birthYear) S.birthYear = String(p.birthYear);
    if (!S.country && set.country && C.helplines[set.country]) { S.country = set.country; S.countrySrc = 'sen'; }
    if (!S.lang && DICT[set.lang]) S.lang = set.lang;
  }

  /* ---------- синхронизация разговоров ---------- */
  let syncP = null, again = false, lastSync = 0, syncWaiting = false;
  function sync() {
    if (!driveOn() || !httpOk) return Promise.resolve(false);
    if (busy) { syncWaiting = true; return Promise.resolve(false); } // идёт ответ ИИ — синхронизируем сразу после него
    if (syncP) { again = true; return syncP; }
    syncP = (async () => {
      const before = JSON.stringify([S.current, S.chats.map((c) => [c.id, c.msgs.length, c.deleted || 0])]);
      const local = [...S.chats, ...S.gone.map((g) => ({ id: g.id, deleted: g.at, msgs: [] }))];
      const wrapped = Object.assign({}, drive, { list: async () => { const files = await drive.list(); if (Date.now() - S.senAt > 6 * 3600e3) { await readSenProfile(files).catch(() => {}); S.senAt = Date.now(); } return files; } });
      const merged = await TALK.sync(wrapped, local);
      S.chats = merged; S.gone = [];
      if (S.current && !merged.some((c) => c.id === S.current && !c.deleted)) S.current = '';
      save();
      lastSync = Date.now(); setSyncErr(false);
      return before !== JSON.stringify([S.current, S.chats.map((c) => [c.id, c.msgs.length, c.deleted || 0])]);
    })().catch((e) => { setSyncErr(true); console.warn('[Lupil mind] Диск:', e.message); return false; })
      .finally(() => { syncP = null; if (again) { again = false; setTimeout(sync, 1500); } });
    return syncP;
  }
  function setSyncErr(on) { const el = $('#syncErr'); if (el) el.hidden = !on; }
  async function syncAndPaint() {
    const changed = await sync();
    if (changed && view === 'chat' && !busy) { paintList(); if (!($('#ci') && $('#ci').value)) paintLog(); }
  }
  const wake = () => { if (!document.hidden && Date.now() - lastSync > 10e3) syncAndPaint(); };
  document.addEventListener('visibilitychange', wake);
  addEventListener('focus', wake);
  addEventListener('online', () => setTimeout(syncAndPaint, 1000));
  setInterval(() => { if (!document.hidden && Date.now() - lastSync > 40e3) syncAndPaint(); }, 10e3);

  /* ---------- разговоры ---------- */
  const live = () => S.chats.filter((c) => !c.deleted);
  const cur = () => live().find((c) => c.id === S.current) || null;
  function ensureChat() {
    let c = cur();
    if (!c) { c = { id: 'w' + uid(), created: Date.now(), updated: Date.now(), src: 'web', msgs: [] }; S.chats.unshift(c); S.current = c.id; }
    return c;
  }

  /* ---------- ответ ИИ (сервер Sen Jurek → Google Gemini), по частям ---------- */
  async function askAI(msgs, onChunk) {
    const history = msgs.filter((m) => m.text).slice(-20).map((m) => ({ role: m.role === 'me' ? 'user' : 'model', text: String(m.text).slice(0, 2000) }));
    while (history.length && history[0].role !== 'user') history.shift();
    const context = { app: 'lupil-mind', name: firstName(), lang: L(), helplines: lines().map((x) => `${x.title}: ${x.phone}`) };
    const ctl = new AbortController();
    // сервер сам перебирает модели, если одна перегружена (до ~50 с), — ждём первые слова чуть дольше
    let timer = setTimeout(() => ctl.abort(), 58000), full = '';
    try {
      const r = await fetch(C.api + '/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages: history, context }), signal: ctl.signal });
      if (!r.ok) { const d = await r.json().catch(() => ({})); throw Object.assign(new Error(d.error || 'HTTP ' + r.status), { kind: 'busy' }); }
      const reader = r.body.getReader(), dec = new TextDecoder();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        const s = dec.decode(value, { stream: true });
        if (s) { full += s; onChunk(full); clearTimeout(timer); timer = setTimeout(() => ctl.abort(), 30000); }
      }
    } catch (e) {
      if (!full) { // оборвалось на середине — оставляем то, что успело прийти
        if (!e.kind) e.kind = ctl.signal.aborted ? 'slow' : navigator.onLine === false ? 'net' : 'busy';
        throw e;
      }
    } finally { clearTimeout(timer); }
    if (!full.trim()) throw Object.assign(new Error('empty'), { kind: 'busy' });
    return full;
  }

  /* ---------- экраны ---------- */
  let view = '', busy = false;
  const root = () => $('#app');
  const langPill = () => `<div class="seg sm" role="group" aria-label="${E(t('lang'))}">${['ru', 'kk', 'en'].map((l) => `<button data-act="lang" data-l="${l}" class="${L() === l ? 'on' : ''}" aria-pressed="${L() === l}">${l === 'kk' ? 'KZ' : l.toUpperCase()}</button>`).join('')}</div>`;
  const docLink = (k) => `${C.docs[k]}#${L()}`;
  const footer = () => `<footer class="foot"><span class="by"><span>${E(t('by'))}</span>${ART.brand(15)}</span><span class="links"><a href="${docLink('terms')}" target="_blank" rel="noopener">${E(t('terms'))}</a><a href="${docLink('privacy')}" target="_blank" rel="noopener">${E(t('privacy'))}</a></span></footer>`;

  function screen(name) {
    if (name === 'signing') return `<main class="center-screen"><div class="pulse">${ART.mark(96, { live: true })}</div><p class="muted mt16">${E(t('signing'))}</p></main>`;
    if (name === 'welcome') return `<main class="welcome">
      <header class="top"><span class="wm">${ART.mark(30)}<b>Lupil mind</b></span>${langPill()}</header>
      <section class="hero">
        <div class="hero-mark">${ART.mark(176, { live: true })}</div>
        <h1 class="display" translate="no">Lupil mind</h1>
        <p class="lead">${E(t('welcome.lead'))}</p>
        <ul class="points">${['welcome.p1', 'welcome.p2', 'welcome.p3'].map((k) => `<li>${E(t(k))}</li>`).join('')}</ul>
        <button class="btn google" data-act="signin"><span class="g-logo" aria-hidden="true">${GOOGLE}</span>${E(t('signin'))}</button>
        <p class="small muted mt12">${E(t('welcome.note'))}</p>
        <p class="small faint mt8">${E(t('welcome.ai'))}</p>
      </section>${footer()}</main>`;
    if (name === 'connect') return `<main class="card-screen"><div class="panel">
      <span class="badge-ic">${I('cloud')}</span><h1 class="h2 mt16">${E(t('connect.title'))}</h1><p class="muted mt12">${E(t('connect.text'))}</p>
      ${S.client && S.client.email ? `<p class="who mt16">${I('user', 'sm')}<span translate="no">${E(S.client.email)}</span></p>` : ''}
      <div class="col mt24"><button class="btn dark" data-act="signin">${E(t('connect.allow'))}</button><button class="btn ghost" data-act="signout">${E(t('signout'))}</button></div></div>${footer()}</main>`;
    if (name === 'age') {
      const y = new Date().getFullYear();
      return `<main class="card-screen"><div class="panel"><div class="center-t">${ART.mark(72)}</div><h1 class="h2 mt16">${E(t('age.title'))}</h1><p class="muted mt8">${E(t('age.text'))}</p>
        <label class="field mt20"><span class="small bold">${E(t('age.year'))}</span><select id="by"><option value=""></option>${Array.from({ length: 95 }, (_, i) => y - 10 - i).map((v) => `<option value="${v}">${v}</option>`).join('')}</select></label>
        <div class="col mt20"><button class="btn dark" data-act="age">${E(t('continue'))}</button><button class="btn ghost" data-act="signout">${E(t('signout'))}</button></div></div>${footer()}</main>`;
    }
    if (name === 'minor') return `<main class="card-screen"><div class="panel"><div class="center-t">${ART.mark(72)}</div><h1 class="h2 mt16">${E(t('minor.title'))}</h1><p class="muted mt8">${E(t('minor.text'))}</p>${helpList()}
      <div class="col mt20"><button class="btn ghost" data-act="signout">${E(t('signout'))}</button></div></div>${footer()}</main>`;
    if (name === 'gate') {
      const li = (ic, k) => `<li>${I(ic, 'sm')}<span>${E(t(k))}</span></li>`;
      if (S.declined) return `<main class="card-screen"><div class="panel"><div class="center-t">${ART.mark(72)}</div><p class="muted mt16">${E(t('gate.declined'))}</p>
        <div class="col mt20"><button class="btn dark" data-act="undecline">${E(t('gate.back'))}</button><button class="btn ghost" data-act="signout">${E(t('signout'))}</button></div></div>${footer()}</main>`;
      return `<main class="card-screen"><div class="panel">
        <div class="gate-top">${ART.mark(80, { live: true })}<b class="h3 mt8" translate="no">Lupil mind</b><span class="small muted">${E(t('chat.sub'))}</span></div>
        <h1 class="h2 mt24">${E(t('gate.title'))}</h1>
        <ul class="gate-list mt16">${li('sparkles', 'gate.ai')}${li('globe', 'gate.google')}${li('shield-check', 'gate.private')}${li('heart-pulse', 'gate.help')}</ul>
        <p class="xs muted mt12">${E(t('gate.revoke'))} <a href="${docLink('terms')}" target="_blank" rel="noopener">${E(t('terms'))}</a> · <a href="${docLink('privacy')}" target="_blank" rel="noopener">${E(t('privacy'))}</a></p>
        <div class="col mt20"><button class="btn brand" data-act="accept">${E(t('gate.accept'))}</button><button class="btn ghost" data-act="decline">${E(t('gate.decline'))}</button></div></div></main>`;
    }
    return '';
  }
  const helpList = () => `<ul class="help-list mt12">${lines().map((x) => `<li><span>${E(x.title)}</span><a href="tel:${E(String(x.phone).replace(/[^\d+]/g, ''))}" translate="no">${E(x.phone)}</a></li>`).join('')}${lines().some((x) => String(x.phone).trim() === '112') ? '' : `<li><span>${E(t('help.112'))}</span><a href="tel:112" translate="no">112</a></li>`}</ul>`;
  const geoAsk = () => (coSrc() === 'guess' ? `<div class="geo-ask"><p class="xs">${E(t('geo.ask'))}</p><button class="btn ghost sm" data-act="geo" ${geoBusy ? 'disabled' : ''}>${I('map-pin', 'sm')}${E(t(geoBusy ? 'geo.busy' : 'geo.btn'))}</button></div>` : '');
  const helpInner = () => `<b>${I('phone', 'sm')} ${E(t('help.title'))}</b><p class="small mt8">${E(t('help.text'))}</p>${helpList()}<p class="help-co xs">${E(coName(country()))}</p>${geoAsk()}`;
  const helpCard = () => `<div class="help-card" role="note">${helpInner()}</div>`;
  const repaintHelp = () => document.querySelectorAll('.help-card').forEach((el) => { el.innerHTML = helpInner(); });

  /* чат: боковая панель разговоров (на телефоне — выезжает), лента, поле ввода */
  function chatScreen() {
    return `<div class="app-grid">
      <aside class="side" id="side" aria-label="${E(t('chats'))}">
        <div class="side-top"><span class="wm">${ART.mark(28)}<b translate="no">Lupil mind</b></span><button class="icon-btn only-m" data-act="side" aria-label="${E(t('close'))}">${I('x')}</button></div>
        <button class="btn brand new-btn" data-act="new">${I('square-pen', 'sm')}${E(t('newchat'))}</button>
        <h2 class="side-h">${E(t('chats'))}</h2>
        <nav class="list" id="list"></nav>
        <div class="side-foot"><button class="side-row me-row" data-act="settings" aria-label="${E(t('settings'))}">${avatar(36)}<span class="me-t"><b>${E(S.name || firstName() || t('account'))}</b><span class="xs muted" translate="no">${E((S.client && S.client.email) || '')}</span></span>${I('settings', 'sm')}</button></div>
      </aside>
      <div class="scrim-side" data-act="side"></div>
      <main class="chat">
        <header class="chat-head"><button class="icon-btn only-m" data-act="side" aria-label="${E(t('menu'))}">${I('menu')}</button>
          <span class="chat-title">${ART.mark(34)}<b translate="no">Lupil mind</b></span>
          <button class="icon-btn" data-act="new" aria-label="${E(t('newchat'))}">${I('square-pen')}</button></header>
        <p class="sync-err" id="syncErr" hidden>${I('cloud-off', 'sm')}${E(t('sync.err'))}</p>
        <div class="log" id="log" aria-live="polite"></div>
        <div class="composer"><div class="sugs" id="sugs"></div>
          <form class="input" id="cf"><textarea id="ci" rows="1" placeholder="${E(t('chat.placeholder'))}" maxlength="2000" aria-label="${E(t('chat.placeholder'))}"></textarea><button class="send" aria-label="${E(t('send'))}">${I('send-horizontal', 'sm')}</button></form>
          <p class="ai-foot">${E(t('ai.foot'))}</p></div>
      </main></div>`;
  }
  function paintList() {
    const el = $('#list'); if (!el) return;
    const items = live().filter((c) => c.msgs.length || c.id === S.current);
    el.innerHTML = items.length ? items.map((c) => `<div class="item${c.id === S.current ? ' on' : ''}"><button class="item-b" data-act="open" data-id="${E(c.id)}"><span class="item-t">${E(TALK.titleOf(c) || t('newchat'))}</span><span class="item-m">${E(fmtDay(c.updated || c.created))}${c.src === 'sen' ? ` · ${E(t('fromSen'))}` : ''}</span></button><button class="icon-btn sm" data-act="del" data-id="${E(c.id)}" aria-label="${E(t('delete'))}">${I('trash-2', 'sm')}</button></div>`).join('')
      : `<p class="small muted empty-list">${E(t('nochats'))}</p>`;
  }
  const msgHTML = (m) => (m.role === 'me' ? `<div class="msg me">${E(m.text)}</div>${m.crisis ? helpCard() : ''}`
    : `<div class="msg bot" data-ai-generated="true"><div class="tx">${E(m.text)}</div></div>`);
  function paintLog() {
    const log = $('#log'), sugs = $('#sugs'); if (!log) return;
    const c = cur(), msgs = c ? c.msgs : [];
    if (!msgs.length) {
      const n = firstName();
      log.innerHTML = `<div class="empty"><div class="empty-mark">${ART.mark(120, { live: true })}</div><h2 class="h2">${E(n ? t('chat.hello', n) : t('chat.helloNo'))}</h2><p class="muted mt8">${E(t('chat.empty'))}</p></div>`;
      sugs.innerHTML = t('sug').map((s) => `<button class="chip" data-act="sug" data-t="${E(s)}">${E(s)}</button>`).join('');
    } else {
      let out = '', last = '';
      msgs.forEach((m) => { const d = new Date(m.ts).toDateString(); if (d !== last) { out += `<div class="day">${E(fmtDay(m.ts))}</div>`; last = d; } out += msgHTML(m); });
      log.innerHTML = out; sugs.innerHTML = '';
    }
    log.scrollTop = log.scrollHeight;
  }

  /* какой экран показать */
  function which() {
    if (!S.client) return 'welcome';
    if (!driveOn()) return 'connect';
    const a = age();
    if (a == null) return 'age';
    if (a < C.minAge) return 'minor';
    if (!(S.consent && S.consent.terms === C.aiTerms)) return 'gate';
    return 'chat';
  }
  function paint(name) {
    view = name;
    root().innerHTML = name === 'chat' ? chatScreen() : screen(name);
    root().className = 'v-' + name;
    if (name === 'chat') { paintList(); paintLog(); setupComposer(); }
  }
  function route() { applyTheme(); paint(which()); }

  /* ---------- поле ввода и отправка ---------- */
  function setupComposer() {
    const f = $('#cf'), i = $('#ci');
    const fit = () => { i.style.height = 'auto'; i.style.height = Math.min(i.scrollHeight, 160) + 'px'; };
    i.addEventListener('input', fit);
    i.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } });
    f.addEventListener('submit', (e) => { e.preventDefault(); send(); });
  }
  async function send(again) {
    if (busy) return;
    const i = $('#ci'), log = $('#log');
    let text;
    const c = ensureChat();
    if (again) { const lm = [...c.msgs].reverse().find((m) => m.role === 'me'); if (!lm) return; text = lm.text; }
    else {
      text = i.value.trim(); if (!text) return;
      i.value = ''; i.style.height = 'auto';
      const me = { id: uid(), role: 'me', text, ts: Date.now() }; if (CRISIS.test(text)) me.crisis = true;
      c.msgs.push(me); c.updated = me.ts; save();
      paintLog(); paintList();
    }
    busy = true;
    const chatId = c.id;
    log.insertAdjacentHTML('beforeend', `<div class="typing" id="typing" role="status">${ART.mark(28, { live: true })}<span class="xs muted">${E(t('typing'))}</span></div>`);
    log.scrollTop = log.scrollHeight;
    // ответа долго нет (ИИ перегружен и сервер пробует другую модель) — честно говорим, что ждём
    const slowT = setTimeout(() => { const w = $('#typing span'); if (w) w.textContent = t('typing.slow'); }, 9000);
    let node = null, answer = '', err = null;
    try {
      answer = await askAI(c.msgs, (full) => {
        clearTimeout(slowT);
        if (!node) { const w = $('#typing'); if (w) w.remove(); log.insertAdjacentHTML('beforeend', '<div class="msg bot streaming"><div class="tx"></div></div>'); node = log.lastElementChild; }
        node.firstChild.textContent = plain(full); log.scrollTop = log.scrollHeight;
      });
    } catch (e) { err = e; console.warn('[Lupil mind]', e.message); }
    clearTimeout(slowT);
    const w = $('#typing'); if (w) w.remove();
    if (!answer) {
      if (node) node.remove();
      const why = err && err.kind === 'net' ? 'chat.errNet' : err && err.kind === 'slow' ? 'chat.errSlow' : 'chat.err';
      log.insertAdjacentHTML('beforeend', `<div class="chat-err" role="alert">${I('cloud-off', 'sm')}<span class="small">${E(t(why))}</span><button class="link" data-act="retry">${E(t('retry'))}</button></div>`);
      log.scrollTop = log.scrollHeight; busy = false;
      if (syncWaiting) syncAndPaint();
      return;
    }
    const m = { id: uid(), role: 'bot', text: plain(answer), ts: Date.now(), ai: true };
    // пока ждали ответ, разговоры могли обновиться из Диска — кладём ответ в актуальную копию разговора
    let cc = S.chats.find((x) => x.id === chatId && !x.deleted);
    if (!cc) { cc = c; if (!S.chats.includes(c)) S.chats.unshift(c); }
    if (cc !== c) { for (const x of c.msgs) if (!cc.msgs.some((y) => y.id === x.id)) cc.msgs.push(x); cc.msgs.sort((x, y) => x.ts - y.ts); }
    cc.msgs.push(m); cc.updated = m.ts; if (cc.msgs.length > 300) cc.msgs = cc.msgs.slice(-300); save();
    if (node) node.outerHTML = msgHTML(m); else log.insertAdjacentHTML('beforeend', msgHTML(m));
    log.scrollTop = log.scrollHeight; busy = false;
    paintList(); syncWaiting = false; sync();
  }

  /* ---------- настройки ---------- */
  function settingsHTML() {
    const seg = (act, val, opts) => `<div class="seg" role="group">${opts.map(([v, label]) => `<button data-act="${act}" data-v="${v}" class="${val === v ? 'on' : ''}" aria-pressed="${val === v}">${E(label)}</button>`).join('')}</div>`;
    const cs = S.consent;
    return `<div class="sheet" role="dialog" aria-modal="true" aria-labelledby="stT"><div class="sheet-head"><h2 class="h2" id="stT">${E(t('settings'))}</h2><button class="icon-btn" data-act="closeSheet" aria-label="${E(t('close'))}">${I('x')}</button></div>
      <section class="set"><h3 class="set-h">${E(t('account'))}</h3><div class="acct">${avatar(48)}<span class="me-t"><b>${E(S.name || firstName())}</b><span class="small muted" translate="no">${E((S.client && S.client.email) || '')}</span></span></div><button class="btn ghost sm mt12" data-act="signout">${I('log-out', 'sm')}${E(t('signout'))}</button></section>
      <section class="set"><h3 class="set-h">${E(t('lang'))}</h3>${seg('setLang', L(), [['ru', 'Русский'], ['kk', 'Қазақша'], ['en', 'English']])}</section>
      <section class="set"><h3 class="set-h">${E(t('theme'))}</h3>${seg('setTheme', S.theme, [['system', t('theme.system')], ['light', t('theme.light')], ['dark', t('theme.dark')]])}</section>
      <section class="set"><h3 class="set-h">${E(t('country'))}</h3>
        <div class="co-cur"><b>${E(coName(country()))}</b><span class="xs muted">${E(t('co.src.' + coSrc()))}</span></div>
        <button class="btn ghost sm mt8" data-act="geo" ${geoBusy ? 'disabled' : ''}>${I('map-pin', 'sm')}${E(t(geoBusy ? 'geo.busy' : 'geo.btn'))}</button>
        <label class="search mt12">${I('search', 'sm')}<input id="coq" type="search" placeholder="${E(t('co.search'))}" autocomplete="off" aria-label="${E(t('co.search'))}"></label>
        <div class="co-list" id="coList" role="listbox" aria-label="${E(t('country'))}">${Object.entries(C.helplines).sort((a, b) => (a[0] === country() ? -1 : b[0] === country() ? 1 : (a[1].name[L()] || a[1].name.ru).localeCompare(b[1].name[L()] || b[1].name.ru, L()))).map(([k, v]) => `<button class="co${country() === k ? ' on' : ''}" role="option" aria-selected="${country() === k}" data-act="pickCo" data-k="${k}" data-s="${E([k, v.name.ru, v.name.kk, v.name.en, v.alias || ''].join(' ').toLowerCase())}"><span class="flag">${v.flag}</span><span class="grow">${E(v.name[L()] || v.name.ru)}</span>${country() === k ? I('check', 'sm') : ''}</button>`).join('')}</div>
        <p class="small muted co-none" id="coNone" hidden>${E(t('co.empty'))}</p></section>
      <section class="set"><h3 class="set-h">${E(t('consent'))}</h3><div class="row-between"><span class="small muted">${cs ? E(t('consent.given', new Date(cs.at).toLocaleDateString(L() === 'en' ? 'en-GB' : 'ru-RU'))) : E(t('consent.none'))}</span>${cs ? `<button class="link" data-act="revoke">${E(t('revoke'))}</button>` : ''}</div></section>
      <section class="set"><button class="btn ghost danger-t sm" data-act="delall">${I('trash-2', 'sm')}${E(t('delall'))}</button></section>
      <section class="set"><h3 class="set-h">${E(t('docs'))}</h3><div class="doc-links"><a href="${docLink('terms')}" target="_blank" rel="noopener">${E(t('terms'))}</a><a href="${docLink('privacy')}" target="_blank" rel="noopener">${E(t('privacy'))}</a><a href="${docLink('deletion')}" target="_blank" rel="noopener">${E(t('deletion'))}</a></div></section>
      <section class="set"><h3 class="set-h">${E(t('products'))}</h3><a class="prod" href="${C.senUrl}" target="_blank" rel="noopener"><img class="prod-ic" src="${C.senUrl}/assets/icons/icon-192.png" alt="" width="40" height="40"><b translate="no">Sen</b>${I('external-link', 'sm')}</a></section>
      <p class="xs faint center-t mt16">${E(t('version', C.version))}</p></div>`;
  }
  function openSheet() {
    closeSheet();
    const o = document.createElement('div'); o.className = 'scrim sheet-scrim'; o.id = 'sheet'; o.innerHTML = settingsHTML();
    o.addEventListener('click', (e) => { if (e.target === o) closeSheet(); });
    const q = $('#coq', o);
    if (q) q.addEventListener('input', () => {
      const v = q.value.trim().toLowerCase(); let n = 0;
      o.querySelectorAll('#coList .co').forEach((c) => { const ok = !v || c.dataset.s.includes(v); c.hidden = !ok; if (ok) n++; });
      $('#coNone', o).hidden = n > 0;
    });
    document.body.appendChild(o);
    const b = $('[data-act="closeSheet"]', o); if (b) b.focus();
  }
  function closeSheet() { const o = $('#sheet'); if (o) o.remove(); }
  const rerenderSheet = () => { const sh = $('#sheet .sheet'); if (!sh) return; const top = sh.scrollTop; openSheet(); const n = $('#sheet .sheet'); if (n) n.scrollTop = top; };

  async function signOut() {
    if (!(await confirmBox({ title: t('signout.q'), text: t('signout.text'), ok: t('signout') }))) return;
    await sync().catch(() => {});
    const lang = S.lang, theme = S.theme;
    S = Object.assign(DEF(), { lang, theme }); save();
    closeSheet(); route(); toast(t('signedout'));
  }

  /* ---------- действия ---------- */
  const ACT = {
    signin: () => signIn(),
    signout: () => signOut(),
    lang: (b) => { S.lang = b.dataset.l; save(); route(); },
    age: () => { const v = $('#by').value; if (!v) { $('#by').focus(); return; } S.birthYear = v; save(); route(); },
    accept: () => { S.consent = { at: new Date().toISOString(), terms: C.aiTerms }; S.declined = false; save(); route(); },
    decline: () => { S.declined = true; save(); route(); },
    undecline: () => { S.declined = false; save(); route(); },
    side: () => document.body.classList.toggle('side-open'),
    new: () => { S.current = ''; save(); document.body.classList.remove('side-open'); paintList(); paintLog(); $('#ci').focus(); },
    open: (b) => { S.current = b.dataset.id; save(); document.body.classList.remove('side-open'); paintList(); paintLog(); },
    del: async (b) => {
      if (!(await confirmBox({ title: t('delchat'), text: t('delchat.text'), ok: t('delete'), danger: true }))) return;
      const id = b.dataset.id;
      S.chats = S.chats.filter((c) => c.id !== id); S.gone.push({ id, at: Date.now() });
      if (S.current === id) S.current = '';
      save(); paintList(); paintLog(); toast(t('deleted')); sync();
    },
    sug: (b) => { const i = $('#ci'), v = b.dataset.t; if (v.endsWith('…')) { i.value = v.slice(0, -1) + ' '; i.focus(); } else { i.value = v; send(); } },
    retry: (b) => { b.closest('.chat-err').remove(); send(true); },
    settings: () => { document.body.classList.remove('side-open'); openSheet(); },
    closeSheet: () => closeSheet(),
    geo: () => { if (!geoBusy) detectCountry(); },
    pickCo: (b) => { S.country = b.dataset.k; S.countrySrc = 'manual'; save(); repaintHelp(); rerenderSheet(); toast(t('geo.ok', coName(b.dataset.k))); },
    setLang: (b) => { S.lang = b.dataset.v; save(); route(); openSheet(); },
    setTheme: (b) => { S.theme = b.dataset.v; save(); applyTheme(); rerenderSheet(); },
    revoke: async () => {
      if (!(await confirmBox({ title: t('revoke.q'), text: t('revoke.text'), ok: t('revoke'), danger: true }))) return;
      S.consent = null; save(); closeSheet(); route();
    },
    delall: async () => {
      if (!(await confirmBox({ title: t('delall'), text: t('delall.text'), ok: t('delete'), danger: true }))) return;
      const now = Date.now();
      live().forEach((c) => S.gone.push({ id: c.id, at: now }));
      S.chats = []; S.current = ''; save(); closeSheet(); route(); toast(t('deleted')); sync();
    },
  };
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (!b || !ACT[b.dataset.act]) return;
    e.preventDefault();
    ACT[b.dataset.act](b, e);
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeSheet(); document.body.classList.remove('side-open'); } });

  const GOOGLE = '<svg viewBox="0 0 48 48" width="20" height="20"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>';

  /* ---------- запуск ---------- */
  async function start() {
    applyTheme();
    await finishSignIn();
    route();
    if (driveOn()) {
      const changed = await sync();
      if (view !== which()) route(); // из профиля Sen пришёл год рождения или имя
      else if (changed && view === 'chat' && !busy) { paintList(); paintLog(); }
    }
    if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
  }
  window.LM = { state: () => S, sync, route }; // для проверок
  start();
})();
