/* =========================================================
   Общие разговоры Lupil mind — один и тот же файл в Sen и на сайте Lupil mind.

   Оба продукта входят через один клиент Google бренда Sen Jurek, поэтому у них общая скрытая
   папка приложения в Google Диске пользователя. Разговоры лежат там в файле lupil-mind-chats.json:
     { app: 'lupil-mind', v: 1, at, chats: [ { id, created, updated, deleted?, src, msgs: [ { id, role: 'me'|'bot', text, ts, ai?, crisis? } ] } ] }
   Слияние без «базы»: разговоры — по id, сообщения — объединение по id (сообщения не правятся и не
   удаляются по одному). Удалённый разговор остаётся меткой deleted, чтобы не вернулся с другого устройства.
   ========================================================= */
(function (root) {
  'use strict';
  const FILE = 'lupil-mind-chats.json';
  const MAX_MSGS = 300, MAX_CHATS = 200;
  const msgKey = (m) => String(m.id || (m.role + ':' + m.ts));
  const lastTs = (msgs) => msgs.reduce((t, m) => Math.max(t, +m.ts || 0), 0);
  const clean = (m) => {
    const o = { id: msgKey(m), role: m.role === 'me' ? 'me' : 'bot', text: String(m.text || '').slice(0, 8000), ts: +m.ts || 0 };
    for (const k of ['ai', 'crisis', 'topic']) if (m[k]) o[k] = m[k];
    if (Array.isArray(m.acts) && m.acts.length) o.acts = m.acts.slice(0, 4);
    return o;
  };
  const norm = (c) => {
    const msgs = (Array.isArray(c.msgs) ? c.msgs : []).filter((m) => m && (m.role === 'me' || m.role === 'bot') && m.text).map(clean);
    const out = { id: String(c.id), created: +c.created || (msgs[0] ? msgs[0].ts : 0), updated: Math.max(+c.updated || 0, lastTs(msgs)), src: c.src || '', msgs };
    if (c.deleted) { out.deleted = +c.deleted || Date.now(); out.msgs = []; }
    if (c.title) out.title = String(c.title).slice(0, 80);
    return out;
  };
  function mergeChat(a, b) {
    if (!a) return norm(b);
    if (!b) return norm(a);
    a = norm(a); b = norm(b);
    if (a.deleted || b.deleted) return { id: a.id, created: Math.min(a.created || b.created, b.created || a.created), updated: Math.max(a.updated, b.updated), src: a.src || b.src, deleted: Math.max(a.deleted || 0, b.deleted || 0), msgs: [] };
    const map = new Map();
    for (const m of [...a.msgs, ...b.msgs]) if (!map.has(m.id)) map.set(m.id, m);
    const msgs = [...map.values()].sort((x, y) => x.ts - y.ts).slice(-MAX_MSGS);
    const out = { id: a.id, created: Math.min(a.created || b.created, b.created || a.created), updated: Math.max(a.updated, b.updated, lastTs(msgs)), src: a.src || b.src, msgs };
    const title = b.updated > a.updated ? b.title || a.title : a.title || b.title;
    if (title) out.title = title;
    return out;
  }
  function merge(a, b) {
    const map = new Map();
    for (const c of [...(a || []), ...(b || [])]) {
      if (!c || c.id == null) continue;
      const id = String(c.id);
      map.set(id, mergeChat(map.get(id), c));
    }
    const all = [...map.values()].sort((x, y) => y.updated - x.updated);
    const live = all.filter((c) => !c.deleted).slice(0, MAX_CHATS), dead = all.filter((c) => c.deleted).slice(0, MAX_CHATS);
    return [...live, ...dead];
  }
  const canon = (list) => JSON.stringify(list.map((c) => [c.id, c.deleted || 0, c.title || '', c.msgs.map((m) => m.id).join(',')]));
  const same = (a, b) => canon(a) === canon(b);
  const latest = (list) => list.filter((c) => !c.deleted && c.msgs.length).sort((x, y) => y.updated - x.updated)[0] || null;
  const titleOf = (c) => c.title || ((c.msgs.find((m) => m.role === 'me') || {}).text || '').replace(/\s+/g, ' ').slice(0, 60);

  /* drive — { list(), read(id), upload(name, blob, id) } того приложения, где работает код.
     Возвращает объединённый список разговоров (и сам загружает его в Диск, если там чего-то не хватало). */
  async function sync(drive, local) {
    const files = await drive.list();
    const f = files.find((x) => x.name === FILE);
    let remote = [];
    if (f) {
      const j = await (await drive.read(f.id)).json().catch(() => null);
      if (j && j.app === 'lupil-mind' && Array.isArray(j.chats)) remote = j.chats;
    }
    const merged = merge(local, remote);
    if (!f || !same(merged, merge(remote, []))) {
      const body = new Blob([JSON.stringify({ app: 'lupil-mind', v: 1, at: Date.now(), chats: merged })], { type: 'application/json' });
      await drive.upload(FILE, body, f && f.id);
    }
    return merged;
  }

  root.LupilTalks = { FILE, merge, mergeChat, norm, sync, latest, titleOf, msgKey, same };
})(typeof window !== 'undefined' ? window : globalThis);
