/* «Питання й відповіді: контрактування 2027» - віджет для сайту НСЗУ або окремого сайту.
 *
 * Вставка (один рядок на будь-якій сторінці):
 *   <div data-zoz-qa data-mode="block" data-full-url="https://…/index.html"></div>
 *   <script src="https://…/zoz-qa.js" defer></script>
 *
 * Режими (data-mode):
 *   full  - повний сайт: пошук, теми, пакети, зустрічі, «поставити питання», «мої питання»;
 *   block - компактний блок для сторінки nszu.gov.ua: пошук, перші відповіді, форма питання з підказками;
 *   admin - модерація для відділу (проєкт відповіді, публікація).
 * Бекенд (data-supabase-url, data-supabase-key) - окремий проєкт Supabase, схема в backend/schema.sql.
 * Без них віджет працює в ДЕМО-режимі: питання зберігаються лише в цьому браузері.
 *
 * Усе малюється в Shadow DOM: стилі сторінки-господаря й віджета не впливають одне на одне.
 * Дані зустрічей - статичні data/meetings.json і data/changes.json поруч зі скриптом.
 * Пошук - модулі порталу НавігаторПМГ (vendor/): PMG_SEARCH.text (нормалізація), PMG_FIND.search і .stem.
 */
(function () {
  'use strict';
  const SCRIPT = document.currentScript;
  const BASE = SCRIPT ? SCRIPT.src.replace(/[^/]*$/, '') : './';
  const WORD = /[0-9a-zа-яґєії']+/g;
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtDate = (iso) => (iso || '').slice(0, 10).split('-').reverse().join('.');
  const toMin = (t) => { const [h, m] = String(t || '0:0').split(':').map(Number); return h * 60 + (m || 0); };
  const pkgList = (p) => String(p || '').split(/[,;]\s*/).map((x) => x.trim()).filter(Boolean);

  const STATUS = {
    voice: { label: 'Відповідь НСЗУ на зустрічі', cls: '', group: 'nszu' },
    chat: { label: 'Відповідь НСЗУ в чаті зустрічі', cls: '', group: 'nszu' },
    site: { label: 'Відповідь НСЗУ на сайті', cls: 'site', group: 'nszu' },
    open: { label: 'Відповідь готується', cls: 'draft', group: 'open' },
    route: { label: 'Передано за належністю', cls: 'route', group: 'route' },
  };
  const Q_STATUS = {
    new: ['Надіслано', 'new'], in_work: ['У роботі', 'draft'], answered: ['Відповідь НСЗУ', ''],
    duplicate: ['Відповідь уже була', 'site'], rejected: ['Не розглядається', 'route'], withdrawn: ['Відкликано', 'old'],
  };

  /* ---------- спільні дані (один раз на сторінку, хоч віджетів кілька) ---------- */
  let shared = null;
  function loadScript(src) {
    return new Promise((res) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = res; document.head.appendChild(s); });
  }
  function loadShared() {
    if (shared) return shared;
    shared = (async () => {
      if (!window.PMG_SEARCH) await loadScript(BASE + 'vendor/pmg-search-norm.js');
      if (!window.PMG_FIND) await loadScript(BASE + 'vendor/pmg-code-search.js');
      const [d, ch] = await Promise.all([
        fetch(BASE + 'data/meetings.json').then((r) => r.json()),
        fetch(BASE + 'data/changes.json').then((r) => (r.ok ? r.json() : { changes: [] })).catch(() => ({ changes: [] })),
      ]);
      const K = { data: d, items: [], byKey: new Map(), change: new Map(), idf: new Map() };
      d.meetings.forEach((m) => m.items.forEach((i) => addItem(K, { ...i, key: `${m.n}-${i.id}`, n: m.n, date: m.date, _order: m.n * 10000 + toMin(i.time) })));
      (ch.changes || []).forEach((c) => {
        c.from.forEach((k) => K.change.set(k, { role: 'old', c }));
        K.change.set(c.to, { role: 'new', c });
        (c.also || []).forEach((k) => K.change.set(k, { role: 'new', c }));
      });
      return K;
    })();
    return shared;
  }
  const norm = (s) => (window.PMG_SEARCH ? window.PMG_SEARCH.text(s) : String(s || '').toLowerCase());
  const stem = (w) => (window.PMG_FIND ? window.PMG_FIND.stem(w) : w);
  function stems(text) {
    const out = [];
    for (const w of norm(text).match(WORD) || []) {
      if (/^\d+$/.test(w)) out.push(w); else if (w.length >= 3) out.push(stem(w));
    }
    return out;
  }
  function addItem(K, it) {
    const pk = pkgList(it.pkg);
    it._pkgs = pk;
    it._t = norm([it.q, it.q_orig || '', it.a, it.topic, it.zoz, pk.map((p) => 'пакет ' + p).join(' ')].join(' '));
    it._sq = stems([it.q, it.topic, pk.map((p) => 'пакет ' + p).join(' ')].join(' '));
    it._sqs = new Set(it._sq); it._sas = new Set(stems(it.a));
    K.items.push(it); K.byKey.set(it.key, it);
    K.idfDirty = true;
  }
  function idfOf(K) {
    if (K.idfDirty) {
      const df = new Map();
      K.items.forEach((it) => new Set([...it._sqs, ...it._sas]).forEach((s) => df.set(s, (df.get(s) || 0) + 1)));
      const N = K.items.length || 1;
      K.idf = new Map([...df].map(([s, d]) => [s, Math.log(1 + N / d)]));
      K.idfDirty = false;
    }
    return K.idf;
  }
  /* Схожість: зважений збіг основ слів (рідкісне слово важить більше). Людина пише довге питання,
     а PMG_FIND шукає всі слова разом - тому для підказок свій ранжувальник поверх тих самих основ. */
  function rank(K, text, o = {}) {
    const qs = o.stems || stems(text);
    if (qs.length < 2) return [];
    const idf = idfOf(K), N = K.items.length || 1;
    const pkg = o.pkg || (norm(text).match(/пакет\w*\s+(\d+)/) || [])[1] || '';
    const uq = [...new Set(qs)];
    return K.items.filter((it) => !o.skip || !o.skip(it)).map((it) => {
      let tot = 0, hit = 0;
      for (const s of uq) {
        const w = idf.get(s) || Math.log(1 + N); tot += w;
        if (it._sqs.has(s)) hit += w; else if (!o.only && it._sas.has(s)) hit += w * 0.5;
      }
      // застаріла відповідь (data/changes.json) поступається актуальній
      const old = K.change.get(it.key)?.role === 'old' ? 0.8 : 1;
      return { it, score: ((tot ? hit / tot : 0) + (pkg && it._pkgs.includes(pkg) ? 0.12 : 0)) * old };
    }).filter((r) => r.score >= (o.min ?? 0.3)).sort((a, b) => b.score - a.score || b.it._order - a.it._order).slice(0, o.top || 5);
  }
  function hl(text, qs) {
    const src = String(text || '');
    if (!qs || !qs.size) return esc(src);
    const n = norm(src); // PMG_SEARCH.text зберігає довжину рядка - позиції збігаються з оригіналом
    let out = '', last = 0, m;
    const re = new RegExp(WORD.source, 'g');
    while ((m = re.exec(n))) {
      const w = m[0], s = /^\d+$/.test(w) ? w : (w.length < 3 ? null : stem(w));
      if (s && qs.has(s)) { out += esc(src.slice(last, m.index)) + '<mark>' + esc(w.length ? src.slice(m.index, m.index + w.length) : '') + '</mark>'; last = m.index + w.length; }
    }
    return out + esc(src.slice(last));
  }

  /* ---------- бекенд: Supabase або демо в localStorage ---------- */
  const DEMO_KEY = 'zozqa-demo-v1';
  function demoStore() {
    const get = () => { try { return JSON.parse(localStorage.getItem(DEMO_KEY)) || { q: [], zoz: null, nextId: 1 }; } catch (_) { return { q: [], zoz: null, nextId: 1 }; } };
    const put = (v) => localStorage.setItem(DEMO_KEY, JSON.stringify(v));
    return {
      demo: true,
      async session() { const v = get(); return v.zoz ? { email: v.zoz.email, zoz: v.zoz, staff: v.staff || null } : (v.staff ? { email: 'demo@nszu', zoz: null, staff: v.staff } : null); },
      async sendCode() { return null; },
      async verify(email, code, reg) {
        if (!/^\d{6}$/.test(code)) return 'У демо підходить будь-який код із 6 цифр';
        const v = get(); v.zoz = { email, zoz_name: reg?.zoz_name || 'Демо-заклад', edrpou: reg?.edrpou || '', contact_name: reg?.contact_name || '' }; put(v); return null;
      },
      async signOut() { const v = get(); v.zoz = null; v.staff = null; put(v); },
      async saveZoz(z) { const v = get(); v.zoz = { ...v.zoz, ...z }; put(v); return null; },
      async ask(row) { const v = get(); v.q.unshift({ id: v.nextId++, ...row, zoz_name: v.zoz?.zoz_name, edrpou: v.zoz?.edrpou, status: 'new', created_at: new Date().toISOString(), answer: null, is_public: false }); put(v); return null; },
      async mine() { return get().q; },
      async withdraw(id) { const v = get(); const r = v.q.find((x) => x.id === id); if (r) r.status = 'withdrawn'; put(v); },
      async publicAnswers() { return get().q.filter((r) => r.is_public && r.answer); },
      async staffLogin(role) { const v = get(); v.staff = role; put(v); },
      async modList() { return get().q; },
      async modWork() { return get().work || {}; },
      async saveWork(id, w) { const v = get(); v.work = v.work || {}; v.work[id] = w; const r = v.q.find((x) => x.id === id); if (r && r.status === 'new') r.status = 'in_work'; put(v); return null; },
      async publish(id, f) {
        const v = get(); const r = v.q.find((x) => x.id === id);
        if (v.staff !== 'publisher') return 'Публікує керівник';
        Object.assign(r, f, { published_at: new Date().toISOString() }); put(v); return null;
      },
    };
  }
  async function supaStore(url, key) {
    const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
    const sb = window.__zozqaSb || (window.__zozqaSb = createClient(url, key));
    const err = (e) => (e ? e.message : null);
    return {
      demo: false, sb,
      async session() {
        const { data: { session } } = await sb.auth.getSession();
        if (!session) return null;
        const [z, s] = await Promise.all([
          sb.from('zq_zoz').select('*').eq('user_id', session.user.id).maybeSingle(),
          sb.from('zq_staff').select('role').eq('user_id', session.user.id).maybeSingle(),
        ]);
        return { email: session.user.email, uid: session.user.id, zoz: z.data, staff: s.data?.role || null };
      },
      async sendCode(email, reg) {
        const { error } = await sb.auth.signInWithOtp({ email, options: { shouldCreateUser: !!reg, data: reg ? { kind: 'zoz', ...reg } : undefined } });
        return err(error);
      },
      async verify(email, token) { const { error } = await sb.auth.verifyOtp({ email, token, type: 'email' }); return err(error); },
      async signOut() { await sb.auth.signOut(); },
      async saveZoz(z) { const { data: { user } } = await sb.auth.getUser(); const { error } = await sb.from('zq_zoz').upsert({ user_id: user.id, ...z }); return err(error); },
      async ask(row) { const { error } = await sb.from('zq_questions').insert(row); return err(error); },
      async mine() {
        const { data: { user } } = await sb.auth.getUser();
        const { data } = await sb.from('zq_questions').select('id,pkg,topic,q,status,answer,answer_ref,is_public,created_at,published_at').eq('author', user.id).order('created_at', { ascending: false });
        return data || [];
      },
      async withdraw(id) { await sb.from('zq_questions').update({ status: 'withdrawn' }).eq('id', id); },
      async publicAnswers() { const { data } = await sb.rpc('zq_public_answers'); return data || []; },
      async modList() { const { data } = await sb.from('zq_questions').select('*').order('created_at', { ascending: false }).limit(300); return data || []; },
      async modWork() { const { data } = await sb.from('zq_work').select('*'); return Object.fromEntries((data || []).map((w) => [w.question_id, w])); },
      async saveWork(id, w, takeInWork) {
        const r = await sb.from('zq_work').upsert({ question_id: id, ...w });
        if (r.error) return err(r.error);
        if (takeInWork) { const r2 = await sb.from('zq_questions').update({ status: 'in_work' }).eq('id', id); return err(r2.error); }
        return null;
      },
      async publish(id, f) { const { error } = await sb.from('zq_questions').update(f).eq('id', id); return err(error); },
      onAuth(cb) { sb.auth.onAuthStateChange(() => setTimeout(cb, 0)); },
    };
  }

  /* ---------- стилі (вигляд nszu.gov.ua) ---------- */
  const CSS = `
:host { all: initial; display: block; font-family: e-Ukraine, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; font-weight: 300;
  --ink:#000; --muted:rgba(0,0,0,.58); --bg:#fff; --card:#edf4fa; --pill:#f1f1f1; --line:#b3b3b3; --line2:#dfe6ec;
  --grad:linear-gradient(135deg,#7dbbe4,#c2f79f); --grad2:linear-gradient(135deg,#d8eaf7,#edfde2); --dark:#000; --on-dark:#fff;
  --ok:#16794a; --ok-s:#e3f5ea; --draft:#8a5a00; --draft-s:#fff1cf; --route:#a3263f; --route-s:#fbe6eb; --site:#1c5fa0; --site-s:#ddeffc; --mark:#fff08a;
  color: var(--ink); line-height: 1.45; font-size: 16px; }
:host([data-theme="dark"]) { --ink:#f2f5f8; --muted:rgba(242,245,248,.62); --bg:#0f151b; --card:#18232e; --pill:#25303b; --line:#4a5866; --line2:#2a3642;
  --grad:linear-gradient(135deg,#1d4560,#2f5a24); --grad2:linear-gradient(135deg,#162b3b,#1d3218); --dark:#05080b; --on-dark:#f2f5f8;
  --ok:#4fd08f; --ok-s:#12301f; --draft:#f0b955; --draft-s:#34280e; --route:#f08aa0; --route-s:#3a1720; --site:#7cc0f5; --site-s:#17324a; --mark:#6b5b00; }
* { box-sizing: border-box; }
.root { background: var(--bg); color: var(--ink); }
button, input, select, textarea { font: inherit; color: inherit; }
b, strong { font-weight: 500; }
a { color: var(--site); }
[hidden] { display: none !important; }
.hero { background: var(--grad); padding: 40px 24px 46px; text-align: center; }
.over { font-size: 12px; text-transform: uppercase; letter-spacing: .08em; font-weight: 500; opacity: .75; }
h1 { margin: 10px auto 0; max-width: 900px; font-weight: 400; font-size: clamp(30px, 4.4vw, 56px); line-height: 1.08; letter-spacing: -.02em; }
.lead { max-width: 760px; margin: 14px auto 0; opacity: .85; }
.search { display: flex; align-items: center; gap: 6px; max-width: 760px; margin: 24px auto 0; padding: 6px 6px 6px 22px; background: var(--bg); border-radius: 999px; box-shadow: 0 6px 24px rgba(0,0,0,.08); }
.search input { flex: 1 1 auto; min-width: 0; height: 44px; border: 0; outline: 0; background: transparent; font-size: 16px; font-weight: 300; }
.search select { flex: 0 0 auto; height: 44px; max-width: 40%; padding: 0 14px; border: 0; border-radius: 999px; background: var(--pill); font-size: 14px; }
.search button { flex: 0 0 44px; height: 44px; border: 0; border-radius: 999px; background: var(--dark); color: var(--on-dark); font-size: 18px; cursor: pointer; }
.ex { margin-top: 10px; font-size: 13px; opacity: .85; }
.ex button { border: 0; background: none; padding: 0 2px; text-decoration: underline; cursor: pointer; font-size: 13px; }
.wrap { max-width: 1280px; margin: 0 auto; padding: 0 24px; }
.stats { display: grid; grid-template-columns: repeat(4, minmax(0,1fr)); gap: 24px; padding: 30px 0 6px; }
.stats div { border-top: 1px solid var(--line); padding-top: 10px; }
.stats strong { display: block; font-size: clamp(30px, 3.6vw, 50px); font-weight: 500; line-height: 1.2; }
.stats span { font-size: 15px; color: var(--muted); }
.tabs { display: flex; gap: 8px; padding: 20px 0 6px; overflow-x: auto; scrollbar-width: none; }
.tabs button { flex: 0 0 auto; padding: 10px 18px; border: 0; border-radius: 999px; background: var(--pill); font-size: 15px; cursor: pointer; white-space: nowrap; }
.tabs button.on { background: var(--dark); color: var(--on-dark); }
section { padding: 14px 0 48px; }
h2 { font-weight: 400; font-size: clamp(24px, 2.6vw, 34px); letter-spacing: -.02em; margin: 6px 0 16px; }
h3 { font-weight: 400; font-size: 21px; margin: 0 0 12px; }
.layout { display: grid; grid-template-columns: 280px minmax(0,1fr); gap: 28px; align-items: start; }
.facet h4 { margin: 0 0 8px; font-size: 13px; font-weight: 500; text-transform: uppercase; letter-spacing: .06em; color: var(--muted); }
.facets { display: grid; gap: 18px; }
.chips { display: flex; flex-wrap: wrap; gap: 6px; }
.chips button { padding: 6px 12px; border: 1px solid var(--line2); border-radius: 999px; background: var(--bg); font-size: 13px; font-weight: 300; cursor: pointer; }
.chips button.on { background: var(--dark); border-color: var(--dark); color: var(--on-dark); }
.chips button small { margin-left: 4px; opacity: .6; }
.chips.more:not(.open) button.x { display: none; }
.link { border: 0; background: none; padding: 4px 0; color: var(--site); font-size: 13.5px; cursor: pointer; text-decoration: underline; }
.bar { display: flex; flex-wrap: wrap; gap: 8px 16px; align-items: center; margin-bottom: 12px; font-size: 14px; color: var(--muted); }
.bar .via { color: var(--site); }
.list { display: grid; gap: 12px; }
.empty { padding: 28px; background: var(--card); color: var(--muted); text-align: center; }
.item { background: var(--card); padding: 20px 22px; border-left: 4px solid var(--ok); }
.item.draft { border-left-color: var(--draft); } .item.route { border-left-color: var(--route); } .item.site { border-left-color: var(--site); }
.item.old { opacity: .8; }
.item.flash { outline: 3px solid var(--site); outline-offset: 2px; }
.meta { display: flex; flex-wrap: wrap; gap: 6px 12px; align-items: center; font-size: 13px; color: var(--muted); margin-bottom: 8px; }
.meta .zoz { color: var(--ink); }
.badge { padding: 3px 10px; border-radius: 999px; font-size: 12px; font-weight: 500; background: var(--ok-s); color: var(--ok); }
.badge.draft { background: var(--draft-s); color: var(--draft); } .badge.route { background: var(--route-s); color: var(--route); }
.badge.site { background: var(--site-s); color: var(--site); } .badge.old { background: var(--pill); color: var(--ink); } .badge.new { background: var(--dark); color: var(--on-dark); }
.q { margin: 0 0 8px; font-size: 17px; font-weight: 400; }
.a { margin: 0; font-size: 15.5px; line-height: 1.55; }
.a.none { color: var(--muted); font-style: italic; }
.dn { margin: 8px 0 0; font-size: 13px; color: var(--draft); }
.chg { margin: 10px 0 0; padding: 10px 12px; background: var(--bg); border: 1px dashed var(--line); font-size: 14px; }
.chg b { color: var(--route); } .chg.fresh b { color: var(--ok); }
.acts { display: flex; flex-wrap: wrap; gap: 8px 16px; margin-top: 10px; }
details { margin-top: 10px; } summary { cursor: pointer; font-size: 13.5px; color: var(--site); }
details ol { margin: 8px 0 0; padding-left: 20px; display: grid; gap: 8px; font-size: 14px; }
details li span { color: var(--muted); }
mark { background: var(--mark); color: inherit; padding: 0 1px; }
.meets { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 18px; }
.meets button { padding: 10px 18px; border: 0; border-radius: 999px; background: var(--pill); font-size: 15px; cursor: pointer; }
.meets button.on { background: var(--dark); color: var(--on-dark); }
.info { display: grid; grid-template-columns: repeat(3, minmax(0,1fr)); background: var(--grad2); }
.info div { padding: 18px 22px; font-size: 14.5px; }
.info b { display: block; font-size: 12px; text-transform: uppercase; letter-spacing: .06em; color: var(--muted); margin-bottom: 4px; font-weight: 500; }
.key { background: var(--dark); color: var(--on-dark); padding: 34px 36px; margin: 18px 0; }
.key h3 { font-size: 26px; } .key ol { margin: 0; padding-left: 22px; display: grid; gap: 12px; line-height: 1.55; }
.key .cav { font-size: 13px; opacity: .7; margin: 14px 0 0; }
.ask { display: grid; grid-template-columns: minmax(0,1.1fr) minmax(0,.9fr); gap: 28px; align-items: start; }
.panel { background: var(--card); padding: 24px; }
.panel + .panel { margin-top: 16px; }
label.f { display: grid; gap: 6px; margin-bottom: 14px; font-size: 14px; }
label.f span { color: var(--muted); }
label.f input, label.f select, label.f textarea { width: 100%; padding: 12px 16px; border: 1px solid var(--line2); background: var(--bg); font-size: 16px; font-weight: 300; }
label.f input, label.f select { border-radius: 999px; }
label.f textarea { min-height: 140px; resize: vertical; border-radius: 18px; line-height: 1.5; }
.row2 { display: grid; grid-template-columns: minmax(0,1fr) minmax(0,1fr); gap: 12px; }
.btn { display: inline-flex; align-items: center; gap: 8px; padding: 13px 26px; border: 0; border-radius: 999px; background: var(--dark); color: var(--on-dark); font-size: 15px; cursor: pointer; text-decoration: none; }
.btn.g { background: var(--pill); color: var(--ink); }
.btn:disabled { opacity: .45; cursor: default; }
.msg { margin: 10px 0 0; font-size: 14px; } .msg.err { color: var(--route); } .msg.ok { color: var(--ok); }
.hint { font-size: 13px; color: var(--muted); }
.check { display: flex; gap: 8px; align-items: center; font-size: 14px; margin: 6px 0 12px; }
.sugg { display: grid; gap: 10px; }
.sugg article { background: var(--bg); padding: 14px 16px; border-left: 4px solid var(--ok); }
.sugg article.draft { border-left-color: var(--draft); } .sugg article.route { border-left-color: var(--route); } .sugg article.site { border-left-color: var(--site); }
.sugg .q { font-size: 15px; } .sugg .a { font-size: 14px; }
.score { display: inline-block; width: 46px; height: 5px; background: var(--line2); vertical-align: middle; } .score i { display: block; height: 100%; background: var(--ok); }
.demo { background: var(--draft-s); color: var(--draft); font-size: 13px; padding: 8px 14px; text-align: center; }
.card { background: var(--card); padding: 18px 20px; margin-bottom: 12px; }
.mg { display: grid; grid-template-columns: minmax(0,1fr) minmax(0,1fr); gap: 16px; margin-top: 10px; }
.foot { font-size: 13px; color: var(--muted); border-top: 1px solid var(--line); padding: 14px 0 26px; }
.orig { margin: 6px 0 12px; font-size: 14px; } .orig summary { cursor: pointer; color: var(--muted); font-size: 13px; }
.orig p { margin: 6px 0 2px; padding: 8px 12px; background: var(--bg); border-left: 3px solid var(--line); font-style: italic; line-height: 1.5; white-space: pre-line; }
.orig small { display: block; color: var(--muted); font-size: 12px; }
.expl { margin: 12px 0 0; padding: 12px 14px; background: var(--bg); border-left: 3px solid var(--site); font-size: 14.5px; }
.expl b { font-size: 13px; text-transform: uppercase; letter-spacing: .05em; color: var(--site); }
.expl p { margin: 6px 0 0; line-height: 1.55; } .expl ul { margin: 6px 0 0; padding-left: 18px; display: grid; gap: 4px; }
/* нейтральний вигляд: сайт поза доменом НСЗУ не має виглядати як nszu.gov.ua */
:host([data-look="plain"]) { font-family: system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif; font-weight: 400;
  --grad: linear-gradient(135deg, #1f4f78, #2f6b9e); --grad2: #eef3f8; --card: #f3f6f9; --pill: #e9eef3; --dark: #1f4f78; --site: #2f6b9e; }
:host([data-look="plain"][data-theme="dark"]) { --grad: linear-gradient(135deg, #142c42, #1d3f5e); --grad2: #162231; --card: #18222c; --pill: #25303b; --dark: #5b9bd5; --on-dark: #0f151b; --site: #7cc0f5; }
:host([data-look="plain"]) .hero { color: #fff; }
:host([data-look="plain"]) .search { color: var(--ink); }
:host([data-look="plain"]) b, :host([data-look="plain"]) strong { font-weight: 600; }
/* компактний блок */
.blk { background: var(--grad2); padding: 28px; }
.blk h2 { margin-top: 0; }
.blk .search { margin: 0 0 16px; max-width: none; }
.blk .item { background: var(--bg); }
.blk .ask { margin-top: 18px; }
.blk .panel { background: var(--bg); }
@media (max-width: 980px) {
  .layout, .ask, .mg { grid-template-columns: minmax(0,1fr); }
  .stats { grid-template-columns: repeat(2, minmax(0,1fr)); gap: 16px; }
  .info { grid-template-columns: minmax(0,1fr); }
}
@media (max-width: 600px) {
  .wrap { padding: 0 14px; } .hero { padding: 26px 14px 30px; }
  .search { flex-wrap: wrap; padding-left: 16px; border-radius: 26px; }
  .search input { flex-basis: calc(100% - 52px); }
  .search select { order: 3; flex: 1 1 100%; max-width: none; margin-bottom: 2px; }
  .item { padding: 16px; } .key { padding: 22px 18px; } .row2 { grid-template-columns: minmax(0,1fr); }
  .panel { padding: 18px 16px; } .blk { padding: 18px 14px; }
}`;

  /* ---------- один віджет ---------- */
  async function mount(host) {
    const mode = host.dataset.mode || 'full';
    // data-ask="off" - відкрита версія без форми питань і «Моїх питань» (рішення 05.12.2026);
    // data-look="plain" - нейтральний вигляд (не під nszu.gov.ua) для сайту поза доменом НСЗУ.
    const ASK = host.dataset.ask !== 'off' || mode === 'admin';
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = `<style>${CSS}</style><div class="root"><div class="empty">Завантаження…</div></div>`;
    const R = root.querySelector('.root');
    if (!host.dataset.theme && host.dataset.autoTheme !== 'off' && matchMedia('(prefers-color-scheme: dark)').matches && mode === 'full') host.dataset.theme = 'dark';
    const K = await loadShared();
    let api;
    if (!ASK) api = { demo: false, session: async () => null, publicAnswers: async () => [] };
    else {
      try { api = host.dataset.supabaseUrl ? await supaStore(host.dataset.supabaseUrl, host.dataset.supabaseKey) : demoStore(); }
      catch (e) { console.error(e); api = demoStore(); }
    }
    const $ = (id) => root.getElementById(id);
    const st = { q: '', pkg: '', status: '', topic: '', meet: '', limit: mode === 'block' ? 4 : 40, tab: 'v', meetN: null };
    let ses = null;
    const seen = new Set();

    const pkgs = () => {
      const m = new Map(); K.items.forEach((it) => it._pkgs.forEach((p) => m.set(p, (m.get(p) || 0) + 1)));
      const num = (p) => (/^\d+$/.test(p) ? +p : 1e4);
      return [...m].sort((a, b) => num(a[0]) - num(b[0]) || a[0].localeCompare(b[0], 'uk'));
    };
    const topics = () => { const m = new Map(); K.items.forEach((it) => m.set(it.topic, (m.get(it.topic) || 0) + 1)); return [...m].sort((a, b) => b[1] - a[1]); };
    const pkLabel = (p) => (/^\d+$/.test(p) ? 'Пакет ' + p : p);

    /* --- картка --- */
    const relCache = new Map();
    function related(it) {
      if (!relCache.has(it.key)) relCache.set(it.key, rank(K, '', { stems: it._sq, only: true, min: 0.5, top: 4, skip: (x) => x === it || (x.n && x.n === it.n) }).map((r) => r.it).sort((a, b) => a._order - b._order));
      return relCache.get(it.key);
    }
    function card(it, qs, compact) {
      const s = STATUS[it.status] || STATUS.voice, ch = K.change.get(it.key);
      const where = it.n ? `Зустріч № ${it.n} · ${fmtDate(it.date)}${it.time ? ' · ' + esc(it.time) : ''} · ${it.src === 'чат' ? 'чат' : 'голосом'}` : `Опубліковано ${fmtDate(it.date)}`;
      const pk = it._pkgs.length ? ' · ' + it._pkgs.map((p) => (/^\d+$/.test(p) ? 'пакет ' + p : p)).join(', ') : '';
      const ans = it.a ? `<p class="a">${hl(it.a, qs)}</p>` : it.status === 'route'
        ? '<p class="a none">На зустрічі НСЗУ по суті не відповіла; питання передано профільному підрозділу.</p>' : '<p class="a none">Відповіді немає</p>';
      const rel = compact ? [] : related(it);
      return `<article class="item ${s.cls} ${ch && ch.role === 'old' ? 'old' : ''}" data-key="${esc(it.key)}">
        <div class="meta"><span class="badge ${s.cls}">${s.label}</span>
          ${ch ? `<span class="badge ${ch.role === 'old' ? 'old' : ''}">${ch.role === 'old' ? 'Застаріла' : 'Позиція змінилась'}</span>` : ''}
          <span>${where}</span>${it.zoz ? `<span class="zoz">${hl(it.zoz, qs)}</span>` : ''}<span>${esc(it.topic)}${pk}</span></div>
        <p class="q">${hl(it.q, qs)}</p>${compact ? '' : orig(it, qs)}${ans}${explain(it.explain)}
        ${ch && ch.role === 'old' ? `<div class="chg"><b>Відповідь змінилась.</b> ${esc(ch.c.what)} <button type="button" class="link" data-go="${esc(ch.c.to)}">Актуальна відповідь →</button></div>` : ''}
        ${ch && ch.role === 'new' ? `<div class="chg fresh"><b>Актуальна відповідь.</b> Раніше звучало інакше: ${esc(ch.c.what)}</div>` : ''}
        ${compact ? '' : `<div class="acts">${it.a ? `<button type="button" class="link" data-copy="${esc(it.key)}">Скопіювати відповідь</button>` : ''}
          ${mode === 'full' ? `<button type="button" class="link" data-link="${esc(it.key)}">Посилання</button>` : ''}
          ${it.ref && K.byKey.get(it.ref) ? `<button type="button" class="link" data-go="${esc(it.ref)}">Відповідь на зустрічі →</button>` : ''}</div>`}
        ${rel.length ? `<details><summary>Схожі питання на інших зустрічах (${rel.length})</summary><ol>${rel.map((r) =>
          `<li><span>${r.n ? `№ ${r.n} · ${fmtDate(r.date)}` : 'сайт'} · ${STATUS[r.status].label}:</span> ${esc(r.a || 'відповіді немає')} <button type="button" class="link" data-go="${esc(r.key)}">відкрити</button></li>`).join('')}</ol></details>` : ''}
      </article>`;
    }

    function orig(it, qs) {
      if (!it.q_orig) return '';
      const how = it.q_src === 'voice'
        ? 'Дослівно з автоматичних субтитрів Teams - можливі помилки розпізнавання мови.'
        : 'Дослівно з чату зустрічі.';
      const part = it.q_part ? ' Запис зводить однакові питання кількох закладів; наведено одне з повідомлень.' : '';
      return `<details class="orig"><summary>Оригінал питання</summary><p>${hl(it.q_orig, qs)}</p><small>${how}${part} Імена людей прибрано.</small></details>`;
    }

    function explain(e) {
      if (!e || (!e.text && !(e.refs || []).length)) return '';
      const refs = (e.refs || []).map((r) => {
        const u = /^https:\/\//.test(r.url || '') ? r.url : '';
        return `<li>${u ? `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(r.t)}</a>` : esc(r.t)}</li>`;
      }).join('');
      return `<div class="expl"><b>Роз'яснення</b>${e.text ? `<p>${esc(e.text)}</p>` : ''}${refs ? `<ul>${refs}</ul>` : ''}</div>`;
    }

    /* --- пошук --- */
    function filtered() {
      const pass = (it) => (!st.pkg || it._pkgs.includes(st.pkg)) && (!st.topic || it.topic === st.topic)
        && (!st.meet || String(it.n || 'site') === st.meet)
        && (!st.status || (st.status === 'changed' ? K.change.has(it.key) : STATUS[it.status].group === st.status));
      let list = K.items.filter(pass), via = '', qs = null;
      const q = st.q.trim();
      if (q) {
        qs = new Set(stems(q));
        let found = [];
        if (window.PMG_FIND) {
          const r = window.PMG_FIND.search(list, q, { text: (e) => e._t, scope: 'zustrichi' });
          found = r.items.sort((a, b) => b.score - a.score || b.e._order - a.e._order).map((x) => x.e);
          via = r.note || '';
        } else found = list.filter((it) => it._t.includes(norm(q)));
        if (!found.length) {
          const set = new Set(list);
          found = rank(K, q, { min: 0.34, top: 30, skip: (it) => !set.has(it), pkg: st.pkg }).map((r) => r.it);
          if (found.length) via = 'усі слова разом ніде не трапляються - показано схожі за змістом';
        }
        list = found;
      } else list.sort((a, b) => b._order - a._order);
      return { list, via, qs };
    }
    function chips(el, list, key, more) {
      el.innerHTML = list.map(([v, label, n], i) => `<button type="button" data-v="${esc(v)}" class="${st[key] === v ? 'on' : ''} ${more && i >= more && st[key] !== v ? 'x' : ''}">${esc(label)}<small>${n}</small></button>`).join('')
        + (more && list.length > more ? `<button type="button" class="link" data-more>${el.classList.contains('open') ? 'згорнути' : `ще ${list.length - more}`}</button>` : '');
      el.querySelectorAll('[data-v]').forEach((b) => b.addEventListener('click', () => { st[key] = st[key] === b.dataset.v ? '' : b.dataset.v; st.limit = 40; if (key === 'pkg') $('pkg').value = st.pkg; renderList(); }));
      const m = el.querySelector('[data-more]'); if (m) m.addEventListener('click', () => { el.classList.toggle('open'); renderList(); });
    }
    function renderList() {
      const { list, via, qs } = filtered();
      if (mode === 'full') {
        const cnt = (f) => K.items.filter(f).length;
        chips($('fSt'), [['nszu', 'Відповідь НСЗУ', cnt((i) => STATUS[i.status].group === 'nszu')], ['open', 'Відповідь готується', cnt((i) => i.status === 'open')],
          ['route', 'Передано за належністю', cnt((i) => i.status === 'route')], ['changed', 'Змінилась між зустрічами', cnt((i) => K.change.has(i.key))]].filter((x) => x[2]), 'status');
        chips($('fTp'), topics().map(([t, n]) => [t, t, n]), 'topic', 10);
        const ms = K.data.meetings.map((m) => [String(m.n), `№ ${m.n} · ${fmtDate(m.date).slice(0, 5)}`, m.items.length]);
        const site = cnt((i) => !i.n); if (site) ms.push(['site', 'На сайті', site]);
        chips($('fMt'), ms, 'meet');
        chips($('fPk'), pkgs().map(([p, n]) => [p, p, n]), 'pkg', 16);
      }
      // блок без запиту - «Останні відповіді»: лише питання з відповіддю НСЗУ
      const pool = mode === 'block' && !st.q ? list.filter((i) => i.a && STATUS[i.status].group === 'nszu') : list;
      const shown = pool.slice(0, st.limit);
      $('cnt').textContent = st.q || mode === 'full' ? `Знайдено ${list.length}${list.length > shown.length ? `, показано ${shown.length}` : ''}` : 'Останні відповіді';
      $('via').textContent = via ? '· ' + via : '';
      $('list').innerHTML = shown.length ? shown.map((it) => card(it, qs, mode === 'block')).join('')
        + (pool.length > shown.length ? (mode === 'block' && host.dataset.fullUrl
          ? `<a class="btn g" href="${esc(host.dataset.fullUrl)}${st.q ? '#q=' + encodeURIComponent(st.q) : ''}" target="_blank" rel="noopener">Усі ${pool.length} відповідей →</a>`
          : `<button type="button" class="btn g" id="more">Показати ще</button>`) : '')
        : `<div class="empty">Нічого не знайдено. Спробуйте інші слова${ASK ? ' або поставте питання' : ''}.</div>`;
      const more = $('more'); if (more) more.addEventListener('click', () => { st.limit += mode === 'block' ? 6 : 40; renderList(); });
    }

    /* --- зустрічі --- */
    function renderMeeting() {
      const ms = K.data.meetings; const m = ms.find((x) => x.n === st.meetN) || ms[ms.length - 1]; st.meetN = m.n;
      $('meets').innerHTML = ms.map((x) => `<button type="button" data-n="${x.n}" class="${x === m ? 'on' : ''}">№ ${x.n} · ${fmtDate(x.date)}</button>`).join('');
      $('meets').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => { st.meetN = +b.dataset.n; renderMeeting(); }));
      $('info').innerHTML = `<div><b>Формат</b>${esc(m.format)}</div><div><b>Далі</b>${esc(m.next)}</div><div><b>Запис і презентація</b>${esc(m.record)}</div>`;
      $('key').innerHTML = `<h3>Що оголосила НСЗУ ${fmtDate(m.date)}</h3><ol>${m.key_points.map((k) => `<li><b>${esc(k.t)}.</b> ${esc(k.d)}</li>`).join('')}</ol><p class="cav">${esc(m.caveat)}.</p>`;
      const items = K.items.filter((i) => i.n === m.n).sort((a, b) => a._order - b._order);
      $('mqt').textContent = `Питання закладів на зустрічі № ${m.n}: ${items.length}`;
      $('mlist').innerHTML = items.map((it) => card(it, null)).join('');
    }

    /* --- питання: підказки, вхід, надсилання --- */
    function renderSugg() {
      const text = $('askq').value, box = $('sugg');
      if (text.trim().length < 12) {
        box.innerHTML = `<p><b>Можливо, відповідь уже є</b></p><p class="hint">Почніть писати питання: тут з’являться схожі відповіді з ${K.data.meetings.length} зустрічей. Збіги слів підсвічено.</p>`;
        return;
      }
      const found = rank(K, text, { pkg: $('askpkg').value, top: mode === 'block' ? 4 : 6, skip: (x) => !x.a });
      const qs = new Set(stems(text));
      found.forEach((r) => seen.add(r.it.key));
      box.innerHTML = found.length ? `<p><b>Можливо, відповідь уже є (${found.length})</b></p>` + found.map(({ it, score }) => {
        const s = STATUS[it.status];
        return `<article class="${s.cls}"><div class="meta"><span class="badge ${s.cls}">${s.label}</span><span>${it.n ? `№ ${it.n} · ${fmtDate(it.date)}` : 'сайт'}</span>
          <span title="наскільки схоже на ваше питання"><span class="score"><i style="width:${Math.min(100, Math.round(score * 100))}%"></i></span></span></div>
          <p class="q">${hl(it.q, qs)}</p><p class="a">${it.a ? hl(it.a, qs) : '<i>відповіді немає</i>'}</p>
          ${K.change.get(it.key)?.role === 'old' ? '<p class="dn">Ця відповідь застаріла - є новіша.</p>' : ''}
          ${mode === 'full' ? `<button type="button" class="link" data-go="${esc(it.key)}">Відкрити повністю</button>` : ''}</article>`;
      }).join('') + '<p class="hint">Не те? Надсилайте питання.</p>' : '<p><b>Схожих відповідей не знайшлося</b></p><p class="hint">Надсилайте питання.</p>';
    }
    function renderAuth() {
      const el = $('auth');
      if (ses && ses.staff && !ses.zoz) { el.innerHTML = `<h3>Ви ввійшли як співробітник НСЗУ</h3><p class="hint">Питання закладів - на сторінці модерації.</p><button class="btn g" type="button" id="out">Вийти</button>`; $('out').onclick = async () => { await api.signOut(); refresh(); }; return; }
      if (ses) {
        const z = ses.zoz || {};
        el.innerHTML = `<h3>${ses.zoz ? 'Ваш заклад' : 'Вкажіть заклад'}</h3><p class="hint">${esc(ses.email)}${z.verified ? ' · заклад підтверджено' : ''}</p>
          <form id="zf"><label class="f"><span>Назва закладу</span><input id="zn" maxlength="300" required value="${esc(z.zoz_name || '')}"></label>
          <div class="row2"><label class="f"><span>Код ЄДРПОУ</span><input id="ze" inputmode="numeric" pattern="[0-9]{8}" maxlength="8" value="${esc(z.edrpou || '')}"></label>
          <label class="f"><span>Контактна особа (необов’язково)</span><input id="zc" maxlength="150" value="${esc(z.contact_name || '')}"></label></div>
          <button class="btn g" type="submit">Зберегти</button> <button class="btn g" type="button" id="out">Вийти</button><p class="msg" id="zm"></p></form>`;
        $('zf').onsubmit = async (e) => { e.preventDefault(); const er = await api.saveZoz({ zoz_name: $('zn').value.trim(), edrpou: $('ze').value.trim() || null, contact_name: $('zc').value.trim() || null }); $('zm').className = 'msg ' + (er ? 'err' : 'ok'); $('zm').textContent = er || 'Збережено'; if (!er) refresh(); };
        $('out').onclick = async () => { await api.signOut(); refresh(); };
        return;
      }
      el.innerHTML = `<h3>Вхід для закладів</h3><p class="hint">Пароль не потрібен: на пошту прийде код із 6 цифр.${api.demo ? ' <b>Демо:</b> лист не надсилається, підходить будь-який код із 6 цифр.' : ''}</p>
        <form id="of"><label class="f"><span>Робоча електронна пошта</span><input id="em" type="email" required autocomplete="email"></label>
          <label class="check"><input type="checkbox" id="first"> Я тут уперше</label>
          <div id="fb" hidden><label class="f"><span>Назва закладу</span><input id="rn" maxlength="300"></label>
            <div class="row2"><label class="f"><span>Код ЄДРПОУ</span><input id="re" inputmode="numeric" pattern="[0-9]{8}" maxlength="8"></label>
            <label class="f"><span>Контактна особа (необов’язково)</span><input id="rc" maxlength="150"></label></div></div>
          <button class="btn" type="submit">Отримати код</button></form>
        <form id="cf" hidden><label class="f"><span>Код із листа</span><input id="code" inputmode="numeric" autocomplete="one-time-code" maxlength="10" required></label>
          <button class="btn" type="submit">Увійти</button> <button class="btn g" type="button" id="back">Інша пошта</button></form>
        <p class="msg" id="om" role="status"></p><p class="hint">Пошту й контактну особу бачить лише підрозділ НСЗУ, що відповідає на питання.</p>`;
      $('first').onchange = (e) => { $('fb').hidden = !e.target.checked; $('rn').required = e.target.checked; };
      const reg = () => ($('first').checked ? { zoz_name: $('rn').value.trim(), edrpou: $('re').value.trim(), contact_name: $('rc').value.trim() } : null);
      $('of').onsubmit = async (e) => {
        e.preventDefault(); $('om').className = 'msg'; $('om').textContent = 'Надсилаю код…';
        const er = await api.sendCode($('em').value.trim(), reg());
        if (er) { $('om').className = 'msg err'; $('om').textContent = /signups? not allowed|not found/i.test(er) ? 'Такої пошти ще немає: позначте «Я тут уперше».' : 'Не вдалося: ' + er; return; }
        $('om').className = 'msg ok'; $('om').textContent = api.demo ? 'Демо: введіть будь-які 6 цифр.' : 'Код надіслано. Перевірте пошту і теку «Спам».';
        $('of').hidden = true; $('cf').hidden = false; $('code').focus();
      };
      $('cf').onsubmit = async (e) => {
        e.preventDefault(); const er = await api.verify($('em').value.trim(), $('code').value.trim(), reg());
        if (er) { $('om').className = 'msg err'; $('om').textContent = 'Код не підійшов: ' + er; return; }
        $('om').textContent = ''; refresh();
      };
      $('back').onclick = () => { $('cf').hidden = true; $('of').hidden = false; };
    }
    async function sendQ(e) {
      e.preventDefault();
      const m = $('askm');
      if (!ses || (!ses.zoz && !ses.staff)) { m.className = 'msg err'; m.textContent = 'Щоб надіслати питання, увійдіть кодом із пошти - форма нижче.'; $('auth').scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
      const q = $('askq').value.trim();
      if (q.length < 10) { m.className = 'msg err'; m.textContent = 'Питання надто коротке.'; return; }
      $('send').disabled = true;
      const er = await api.ask({ q, pkg: $('askpkg').value || null, topic: $('asktp').value || null, seen_refs: [...seen].slice(0, 50) });
      $('send').disabled = false;
      if (er) { m.className = 'msg err'; m.textContent = 'Не надіслано: ' + er; return; }
      m.className = 'msg ok'; m.textContent = api.demo ? 'Демо: питання збережено в цьому браузері - див. «Мої питання» і сторінку модерації.' : 'Питання надіслано. Відповідь з’явиться в «Моїх питаннях».';
      $('askq').value = ''; seen.clear(); renderSugg();
      if (mode === 'full') renderMine();
    }
    async function renderMine() {
      const el = $('mine'); if (!el) return;
      if (!ses) { el.innerHTML = '<div class="empty">Увійдіть, щоб бачити свої питання.</div>'; return; }
      const rows = await api.mine();
      el.innerHTML = rows.length ? rows.map((r) => {
        const [lab, cls] = Q_STATUS[r.status] || [r.status, '']; const ref = r.answer_ref && K.byKey.get(r.answer_ref);
        return `<div class="card"><div class="meta"><span class="badge ${cls}">${lab}</span><span>${fmtDate(r.created_at)}</span>${r.pkg ? `<span>пакет ${esc(r.pkg)}</span>` : ''}${r.topic ? `<span>${esc(r.topic)}</span>` : ''}${r.is_public ? '<span>відповідь опублікована для всіх</span>' : ''}</div>
          <p class="q">${esc(r.q)}</p>${r.answer ? `<p class="a">${esc(r.answer)}</p>` : '<p class="a none">Відповіді ще немає.</p>'}
          ${ref ? `<button type="button" class="link" data-go="${esc(ref.key)}">Відповідь на зустрічі № ${ref.n} →</button>` : ''}
          ${r.status === 'new' ? `<button type="button" class="link" data-wd="${r.id}">Відкликати</button>` : ''}</div>`;
      }).join('') : '<div class="empty">Ви ще не ставили питань.</div>';
      el.querySelectorAll('[data-wd]').forEach((b) => b.addEventListener('click', async () => { if (confirm('Відкликати питання?')) { await api.withdraw(+b.dataset.wd); renderMine(); } }));
    }

    /* --- модерація --- */
    let modF = 'open';
    async function renderMod() {
      const el = $('mod');
      if (!ses || !ses.staff) {
        el.innerHTML = api.demo ? `<div class="card"><h3>Вхід відділу (демо)</h3><p class="hint">На робочому сайті співробітник входить кодом із пошти, роль задає власник у таблиці zq_staff.</p>
          <button class="btn" type="button" data-staff="publisher">Увійти як керівник</button> <button class="btn g" type="button" data-staff="expert">Увійти як експерт</button></div>`
          : '<div class="empty">Сторінка для відділу: увійдіть кодом із пошти робочого облікового запису.</div>';
        el.querySelectorAll('[data-staff]').forEach((b) => b.addEventListener('click', async () => { await api.staffLogin(b.dataset.staff); refresh(); }));
        $('auth').hidden = api.demo;
        if (!api.demo) renderAuth();
        return;
      }
      const pub = ses.staff === 'publisher';
      const F = { open: ['Нові й у роботі', ['new', 'in_work']], done: ['Опрацьовані', ['answered', 'duplicate', 'rejected']], all: ['Усі', null] };
      $('modf').innerHTML = Object.entries(F).map(([k, [l]]) => `<button type="button" data-f="${k}" class="${k === modF ? 'on' : ''}">${l}</button>`).join('') + '<button type="button" data-f="r">↻ Оновити</button>';
      $('modf').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => { if (b.dataset.f !== 'r') modF = b.dataset.f; renderMod(); }));
      const [rows, W] = await Promise.all([api.modList(), api.modWork()]);
      const list = rows.filter((r) => !F[modF][1] || F[modF][1].includes(r.status));
      $('auth').hidden = true;
      el.innerHTML = `<p class="hint">Ви: ${pub ? 'керівник - публікуєте відповіді' : 'експерт - готуєте проєкт, публікує керівник'}. <button type="button" class="link" id="sout">Вийти</button></p>` + (list.length ? list.map((r) => {
        const w = W[r.id] || {}; const [lab, cls] = Q_STATUS[r.status] || [r.status, ''];
        const sim = rank(K, r.q, { pkg: r.pkg || '', top: 3 });
        return `<div class="card" data-id="${r.id}"><div class="meta"><span class="badge ${cls}">${lab}</span><span>№ ${r.id} · ${fmtDate(r.created_at)}</span><span class="zoz">${esc(r.zoz_name || 'заклад не вказано')}</span>${r.edrpou ? `<span>ЄДРПОУ ${esc(r.edrpou)}</span>` : ''}${r.pkg ? `<span>пакет ${esc(r.pkg)}</span>` : ''}${r.seen_refs?.length ? `<span>бачив підказок: ${r.seen_refs.length}</span>` : ''}</div>
          <label class="f"><span>Питання (перед публікацією приберіть прізвища)</span><textarea data-k="q">${esc(r.q)}</textarea></label>
          ${sim.length ? `<details open><summary>Наявні відповіді (${sim.length})</summary><ol>${sim.map(({ it, score }) => `<li><span>${it.n ? `№ ${it.n} · ${fmtDate(it.date)}` : 'сайт'} · ${STATUS[it.status].label} · ${Math.round(score * 100)}%:</span> ${esc(it.a || '-')} ${K.change.get(it.key)?.role === 'old' ? ' <b>(застаріла)</b>' : ''}${pub && it.a && K.change.get(it.key)?.role !== 'old' ? `<button type="button" class="link" data-dup="${esc(it.key)}">дублікат цієї</button>` : ''}</li>`).join('')}</ol></details>` : ''}
          <div class="mg"><div><label class="f"><span>Проєкт відповіді департаменту (закладу не видно)</span><textarea data-k="draft">${esc(w.answer_draft || '')}</textarea></label>
            <label class="f"><span>Примітка відділу</span><input data-k="note" value="${esc(w.moderator_note || '')}"></label>
            <button type="button" class="btn g" data-act="work">Зберегти проєкт</button></div>
          <div><label class="f"><span>Відповідь НСЗУ (бачить заклад)</span><textarea data-k="answer" ${pub ? '' : 'disabled'}>${esc(r.answer || '')}</textarea></label><input type="hidden" data-k="ref" value="${esc(r.answer_ref || '')}">
            <div class="row2"><label class="f"><span>Статус</span><select data-k="status" ${pub ? '' : 'disabled'}>${['answered', 'duplicate', 'rejected', 'in_work', 'new'].map((s) => `<option value="${s}" ${s === r.status ? 'selected' : ''}>${Q_STATUS[s][0]}</option>`).join('')}</select></label>
            <label class="check"><input type="checkbox" data-k="pub" ${r.is_public ? 'checked' : ''} ${pub ? '' : 'disabled'}> Показати всім (без закладу)</label></div>
            <button type="button" class="btn" data-act="publish" ${pub ? '' : 'disabled'}>Опублікувати</button></div></div><p class="msg" data-k="msg"></p></div>`;
      }).join('') : '<div class="empty">Питань немає.</div>');
      $('sout').onclick = async () => { await api.signOut(); refresh(); };
      el.querySelectorAll('.card[data-id]').forEach((a) => {
        const id = +a.dataset.id, f = (k) => a.querySelector(`[data-k="${k}"]`);
        const say = (t, ok) => { f('msg').className = 'msg ' + (ok ? 'ok' : 'err'); f('msg').textContent = t; };
        a.querySelectorAll('[data-dup]').forEach((b) => b.addEventListener('click', () => { const it = K.byKey.get(b.dataset.dup); f('answer').value = `Відповідь НСЗУ ${it.n ? `на зустрічі ${fmtDate(it.date)}` : 'на сайті'}: ${it.a}`; f('ref').value = it.key; f('status').value = 'duplicate'; }));
        a.querySelector('[data-act="work"]').onclick = async () => { const er = await api.saveWork(id, { answer_draft: f('draft').value || null, moderator_note: f('note').value || null }, rows.find((r) => r.id === id)?.status === 'new'); say(er || 'Збережено', !er); };
        a.querySelector('[data-act="publish"]').onclick = async () => {
          const er = await api.publish(id, { q: f('q').value, answer: f('answer').value || null, answer_ref: f('ref').value || null, status: f('status').value, is_public: f('pub').checked });
          say(er || 'Опубліковано', !er); if (!er) loadPublic();
        };
      });
    }

    /* --- каркас за режимом --- */
    const askHtml = `<div class="ask"><div><form class="panel" id="askf"><h3>Ваше питання</h3>
        <label class="f"><span>Питання. Без прізвищ і даних пацієнтів</span><textarea id="askq" maxlength="2000" placeholder="Наприклад: трирічний договір, пакет 5 діє до 31.12.2026. Подавати нову пропозицію чи чекати додаткової угоди?"></textarea></label>
        <div class="row2"><label class="f"><span>Пакет (якщо стосується)</span><select id="askpkg"><option value="">-</option>${pkgs().filter(([p]) => /^\d+$/.test(p)).map(([p]) => `<option value="${p}">Пакет ${p}</option>`).join('')}</select></label>
        <label class="f"><span>Тема</span><select id="asktp"><option value="">-</option>${topics().map(([t]) => `<option>${esc(t)}</option>`).join('')}</select></label></div>
        <button class="btn" type="submit" id="send">Надіслати питання</button><p class="msg" id="askm" role="status"></p>
        <p class="hint">Питання бачать ваш обліковий запис і підрозділ НСЗУ, що готує відповідь. Для всіх відповідь публікують без назви закладу й автора. Не більше 10 питань на добу.</p></form>
        <div class="panel" id="auth"></div></div>
      <div class="panel"><div class="sugg" id="sugg" aria-live="polite"></div></div></div>`;
    const demoBar = api.demo ? '<div class="demo">Демонстраційний режим: база не підключена, питання зберігаються лише в цьому браузері.</div>' : '';

    if (mode === 'admin') {
      R.innerHTML = `${demoBar}<div class="hero"><div class="over">НСЗУ · Модерація</div><h1>Питання закладів</h1>
        <p class="lead">Експерт готує проєкт відповіді, керівник публікує. «Показати всім» додає відповідь у базу без назви закладу й автора.</p></div>
        <div class="wrap"><section><div class="chips" id="modf"></div><div class="panel" id="auth" hidden></div><div id="mod" style="margin-top:14px"></div></section></div>`;
    } else if (mode === 'block') {
      R.innerHTML = `${demoBar}<div class="blk"><h2>Контрактування 2027: питання закладів і відповіді НСЗУ</h2>
        <form class="search" id="sf" role="search"><input id="q" type="search" placeholder="Пошук: підрядники, пакет 5 у трирічних, невролог…" aria-label="Пошук"><select id="pkg" aria-label="Пакет"><option value="">Усі пакети</option>${pkgs().map(([p, n]) => `<option value="${esc(p)}">${esc(pkLabel(p))} (${n})</option>`).join('')}</select><button type="submit" aria-label="Шукати">⌕</button></form>
        <div class="bar"><span id="cnt"></span><span class="via" id="via"></span></div><div class="list" id="list"></div>
        <div class="acts" style="margin-top:16px">${ASK ? '<button type="button" class="btn" id="openask">Поставити питання</button>' : ''}
          ${host.dataset.fullUrl ? `<a class="btn g" href="${esc(host.dataset.fullUrl)}" target="_blank" rel="noopener">Усі зустрічі й відповіді →</a>` : ''}</div>
        ${ASK ? `<div id="askwrap" hidden>${askHtml}</div>` : ''}</div>`;
      if (ASK) $('openask').onclick = () => { $('askwrap').hidden = !$('askwrap').hidden; if (!$('askwrap').hidden) { renderSugg(); $('askq').focus(); } };
    } else {
      R.innerHTML = `${demoBar}<div class="hero"><div class="over">${host.dataset.look === 'plain' ? 'Контрактування на 2027 рік' : 'НСЗУ · Контрактування на 2027 рік'}</div><h1>Зустрічі із закладами: питання й відповіді</h1>
        <p class="lead">${ASK ? 'Усе, про що заклади питали на щоденних зустрічах НСЗУ, і що відповіли. Знайдіть свою відповідь або поставте нове питання: поки ви його пишете, сайт підкаже, де відповідь уже є.'
          : 'Питання закладів охорони здоров’я на щоденних зустрічах НСЗУ щодо укладення договорів на 2027 рік і відповіді НСЗУ. Пошук за словами, темою, пакетом і зустріччю.'}</p>
        <form class="search" id="sf" role="search"><input id="q" type="search" placeholder="Пошук: підрядники, пакет 5 у трирічних, невролог…" aria-label="Пошук"><select id="pkg" aria-label="Пакет"><option value="">Усі пакети</option>${pkgs().map(([p, n]) => `<option value="${esc(p)}">${esc(pkLabel(p))} (${n})</option>`).join('')}</select><button type="submit" aria-label="Шукати">⌕</button></form>
        <div class="ex">Наприклад: <button type="button" data-ex="підрядники">підрядники</button> · <button type="button" data-ex="трирічний договір пакет 5">пакет 5 у трирічних</button> · <button type="button" data-ex="невролог">невролог</button> · <button type="button" data-ex="місце надання">нове місце надання</button></div></div>
        <div class="wrap"><div class="stats" id="stats"></div>
        <nav class="tabs" id="tabs"><button type="button" data-t="v" class="on">Відповіді</button><button type="button" data-t="z">Зустрічі</button>${ASK ? '<button type="button" data-t="p">Поставити питання</button><button type="button" data-t="m">Мої питання</button>' : ''}</nav>
        <section id="t-v"><h2>Відповіді</h2><div class="layout"><aside class="facets"><div class="facet"><h4>Відповідь</h4><div class="chips" id="fSt"></div></div>
          <div class="facet"><h4>Тема</h4><div class="chips more" id="fTp"></div></div><div class="facet"><h4>Зустріч</h4><div class="chips" id="fMt"></div></div>
          <div class="facet"><h4>Пакет</h4><div class="chips more" id="fPk"></div></div></aside>
          <div><div class="bar"><span id="cnt"></span><span class="via" id="via"></span><button type="button" class="link" id="reset">Скинути фільтри</button></div><div class="list" id="list"></div></div></div></section>
        <section id="t-z" hidden><h2>Зустрічі циклу</h2><div class="meets" id="meets"></div><div class="info" id="info"></div><div class="key" id="key"></div><h3 id="mqt"></h3><div class="list" id="mlist"></div></section>
        ${ASK ? `<section id="t-p" hidden><h2>Поставити питання</h2>${askHtml}</section>
        <section id="t-m" hidden><h2>Мої питання</h2><div id="mine"></div></section>` : ''}
        <p class="foot">Відповіді зняті з транскрипту й чату зустрічей у Teams; дати звіряйте зі слайдами НСЗУ.
          Офіційні умови - у Порядку ПМГ на 2027 рік та оголошенні про укладення договорів.</p></div>`;
      const all = K.items.filter((i) => i.n);
      $('stats').innerHTML = [[K.data.meetings.length, 'зустрічей НСЗУ із закладами'], ASK ? [all.length, 'питань від закладів'] : [new Set(all.map((i) => i.zoz).filter(Boolean)).size, 'закладів поставили питання'],
        [all.filter((i) => STATUS[i.status].group === 'nszu').length, 'з відповіддю НСЗУ'], [new Set([...K.change.values()].map((x) => x.c)).size, 'відповідей змінилось між зустрічами']]
        .map(([v, k]) => `<div><strong>${v}</strong><span>${k}</span></div>`).join('');
      $('tabs').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => setTab(b.dataset.t)));
      root.querySelectorAll('[data-ex]').forEach((b) => b.addEventListener('click', () => { $('q').value = b.dataset.ex; st.q = b.dataset.ex; setTab('v'); renderList(); }));
      $('reset').onclick = () => { Object.assign(st, { q: '', pkg: '', status: '', topic: '', meet: '' }); $('q').value = ''; $('pkg').value = ''; renderList(); };
    }
    function setTab(t) {
      st.tab = t;
      ['v', 'z', 'p', 'm'].forEach((x) => { if ($('t-' + x)) $('t-' + x).hidden = x !== t; });
      $('tabs').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.t === t));
      if (t === 'v') renderList(); if (t === 'z') renderMeeting(); if (t === 'p') renderSugg(); if (t === 'm') renderMine();
    }
    function go(key) {
      const it = K.byKey.get(key); if (!it) return;
      if (mode !== 'full') { if (host.dataset.fullUrl) window.open(host.dataset.fullUrl + '#i-' + key, '_blank', 'noopener'); return; }
      Object.assign(st, { q: '', pkg: '', status: '', topic: '', meet: '' }); $('q').value = ''; $('pkg').value = '';
      const order = K.items.slice().sort((a, b) => b._order - a._order);
      st.limit = Math.max(40, order.indexOf(it) + 10);
      setTab('v');
      const el = root.querySelector(`.item[data-key="${CSS_escape(key)}"]`);
      if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 2500); }
      if (host.dataset.hash !== 'off') history.replaceState(null, '', '#i-' + key);
    }
    const CSS_escape = (s) => (window.CSS && CSS.escape ? CSS.escape(s) : s);

    root.addEventListener('click', async (e) => {
      const t = e.target.closest('[data-go],[data-copy],[data-link]'); if (!t) return;
      if (t.dataset.go) { go(t.dataset.go); return; }
      const it = K.byKey.get(t.dataset.copy || t.dataset.link);
      const txt = t.dataset.copy ? it.a : location.href.split('#')[0] + '#i-' + it.key;
      const old = t.textContent;
      try { await navigator.clipboard.writeText(txt); t.textContent = 'Скопійовано'; } catch (_) { t.textContent = 'Не вдалося'; }
      setTimeout(() => { t.textContent = old; }, 1400);
    });

    async function loadPublic() {
      const rows = await api.publicAnswers().catch(() => []);
      rows.forEach((r) => { if (!K.byKey.has('s-' + r.id)) addItem(K, { key: 's-' + r.id, id: r.id, n: null, date: (r.published_at || '').slice(0, 10), time: '', src: 'сайт', zoz: '', topic: r.topic || 'Інше', pkg: r.pkg || '', q: r.q, a: r.answer, status: 'site', ref: r.answer_ref, _order: 990000 }); });
      if (mode !== 'admin' && rows.length) renderList();
    }
    async function refresh() {
      ses = await api.session().catch(() => null);
      if (mode === 'admin') { renderMod(); return; }
      if (!ASK) return;
      renderAuth();
      if (mode === 'full' && st.tab === 'm') renderMine();
    }

    if (mode !== 'admin') {
      let tq = null;
      $('q').addEventListener('input', () => { clearTimeout(tq); tq = setTimeout(() => { st.q = $('q').value; st.limit = mode === 'block' ? 4 : 40; if (mode === 'full' && st.tab !== 'v') setTab('v'); else renderList(); }, 150); });
      $('pkg').addEventListener('change', () => { st.pkg = $('pkg').value; if (mode === 'full') setTab('v'); else renderList(); });
      $('sf').addEventListener('submit', (e) => { e.preventDefault(); st.q = $('q').value; renderList(); });
      let ts = null; const sg = () => { clearTimeout(ts); ts = setTimeout(renderSugg, 200); };
      if (ASK) { $('askq').addEventListener('input', sg); $('askpkg').addEventListener('change', sg); $('askf').addEventListener('submit', sendQ); }
      renderList(); if (ASK) renderSugg();
      if (mode === 'full') {
        const h = decodeURIComponent(location.hash.slice(1));
        if (h.startsWith('i-')) go(h.slice(2));
        else if (h.startsWith('q=')) { st.q = h.slice(2); $('q').value = st.q; renderList(); }
      }
    }
    await refresh();
    loadPublic();
    if (api.onAuth) api.onAuth(refresh);
    host.zozqa = { setTab: mode === 'full' ? setTab : null, go, api, K };
  }

  function boot() { document.querySelectorAll('[data-zoz-qa]').forEach((el) => { if (!el.shadowRoot) mount(el).catch((e) => { console.error(e); }); }); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
