// หน้าเว็บแชทแบบ LINE (DESIGN DEC-15): vanilla JS ไม่มี build แสดงข้อความด้วย textContent เท่านั้น (FR-38.6)
(() => {
  const STICKERS = [
    ['happy', 'ดีใจ', '😄'], ['love', 'รักเลย', '🥰'], ['laugh', 'ขำก๊าก', '🤣'], ['ok', 'โอเค', '👌'],
    ['thanks', 'ขอบคุณ', '🙏'], ['sad', 'เศร้า', '😢'], ['angry', 'โกรธ', '😡'], ['sleepy', 'ง่วง', '😴'],
    ['hungry', 'หิวแล้ว', '🤤'], ['cheer', 'สู้ๆ', '💪'], ['party', 'ฉลอง', '🎉'], ['think', 'คิดอยู่', '🤔'],
  ];
  const EMOJI = '😀😃😄😁😆😅🤣😂🙂😉😊😍🥰😘😋😎🤩🥳😏😒😞😔😢😭😤😡🤯😱😴🤔🤗🙄👍👎👌✌️🙏👏💪🔥✨🎉❤️💔🍊🍜🍚🍺☕🎂'.match(/\p{Extended_Pictographic}(?:️)?/gu);
  const BOT = 'พี่ส้ม';

  const $ = (tag, props = {}, ...kids) => {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === 'class') el.className = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (v !== undefined && v !== null) el.setAttribute(k, v);
    }
    for (const kid of kids.flat()) if (kid !== null && kid !== undefined && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    return el;
  };
  // ไอคอนเส้นสีเทาแบบ LINE (SVG สร้างด้วย DOM ไม่ใช้ innerHTML)
  const SVGNS = 'http://www.w3.org/2000/svg';
  const ICONS = {
    camera: [['path', { d: 'M4 8.5h3l1.6-2.5h6.8L17 8.5h3a1 1 0 0 1 1 1V18a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9.5a1 1 0 0 1 1-1z' }], ['circle', { cx: 12, cy: 13.3, r: 3.6 }]],
    smile: [['circle', { cx: 12, cy: 12, r: 9 }], ['path', { d: 'M8.3 14a4.2 4.2 0 0 0 7.4 0' }], ['path', { d: 'M9 9.6v.6M15 9.6v.6' }]],
    sticker: [['path', { d: 'M5 3.5h14a1.5 1.5 0 0 1 1.5 1.5v9L14 20.5H5A1.5 1.5 0 0 1 3.5 19V5A1.5 1.5 0 0 1 5 3.5z' }], ['path', { d: 'M20.5 14H15.5a1.5 1.5 0 0 0-1.5 1.5v5' }], ['path', { d: 'M8.5 11a3.6 3.6 0 0 0 6 0' }], ['path', { d: 'M9 8.3v.5M15 8.3v.5' }]],
  };
  const icon = (name) => {
    const svg = document.createElementNS(SVGNS, 'svg');
    for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', width: 26, height: 26, fill: 'none', stroke: '#8b9096', 'stroke-width': 1.7, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) svg.setAttribute(k, v);
    for (const [tag, attrs] of ICONS[name]) {
      const el = document.createElementNS(SVGNS, tag);
      for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
      svg.append(el);
    }
    return svg;
  };
  const store = {
    get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } },
  };

  const root = document.getElementById('app');
  const S = {
    clientId: store.get('pisom.cid') || (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2) + Date.now()),
    name: null, lastSeq: 0, ws: null, msgs: new Map(), members: [BOT], reads: {}, replyTo: null, mentions: new Set(), retry: 0, joined: false,
  };
  store.set('pisom.cid', S.clientId);

  const hue = (s) => { let h = 0; for (const c of s) h = (h * 31 + c.codePointAt(0)) % 360; return h; };
  const initial = (s) => [...(s || '?')][0].toUpperCase();
  const fmtTime = (ts) => new Date(ts).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', hour12: false });
  const fmtDay = (ts) => new Date(ts).toLocaleDateString('th-TH', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const dayKey = (ts) => new Date(ts).toDateString();

  // ---------- เชื่อมต่อ ----------
  function connect(joinName) {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${proto}://${location.host}/ws`);
    S.ws = ws;
    ws.onopen = () => {
      S.retry = 0;
      ws.send(JSON.stringify({ t: 'join', clientId: S.clientId, ...(joinName ? { name: joinName } : {}), ...(S.lastSeq ? { since: S.lastSeq } : {}) }));
    };
    ws.onmessage = (ev) => { let d; try { d = JSON.parse(ev.data); } catch { return; } onEvent(d); };
    ws.onclose = () => {
      setOnline(false);
      if (S.ws !== ws) return;
      S.retry++;
      setTimeout(() => { if (S.ws === ws && (S.joined || S.name)) connect(); }, Math.min(5000, 700 * S.retry));
    };
    ws.onerror = () => {};
  }
  const send = (obj) => { if (S.ws && S.ws.readyState === 1) { S.ws.send(JSON.stringify(obj)); return true; } toast('ยังไม่ได้เชื่อมต่อ รอสักครู่'); return false; };

  function onEvent(d) {
    if (d.t === 'joined') {
      S.name = d.you.name; S.joined = true; store.set('pisom.name', S.name);
      S.members = d.members;
      Object.assign(S.reads, d.reads || {});
      if (!ui.list) buildChat();
      setOnline(true);
      for (const m of d.messages) addMsg(m, true);
      scrollBottom(true); reportRead();
    } else if (d.t === 'msg') {
      if (d.m.name && !S.members.includes(d.m.name)) S.members.push(d.m.name);
      const mine = d.m.name === S.name && !d.m.isBot;
      const near = nearBottom();
      addMsg(d.m, false);
      if (mine || near) scrollBottom(true);
      reportRead();
    } else if (d.t === 'unsent') {
      const m = S.msgs.get(d.id);
      if (m) { m.data.unsent = true; m.data.text = ''; m.data.imageUrl = null; m.data.stickerId = null; renderRow(m); }
    } else if (d.t === 'reads') {
      Object.assign(S.reads, d.counts);
      for (const [seq] of Object.entries(d.counts)) for (const m of S.msgs.values()) if (m.data.seq === Number(seq)) updateMeta(m);
    } else if (d.t === 'error') {
      if (!S.joined && ui.joinErr) { ui.joinErr.textContent = d.message || 'เข้ากลุ่มไม่ได้'; if (d.code === 'bad_name' && S.name) { S.name = null; showJoin(); } }
      else toast(d.message || 'เกิดข้อผิดพลาด');
    }
  }

  // ---------- หน้าเข้ากลุ่ม ----------
  const ui = {};
  function showJoin(err) {
    root.replaceChildren();
    const input = $('input', { type: 'text', maxlength: '30', placeholder: 'ชื่อที่จะแสดงในกลุ่ม', autocomplete: 'nickname', value: store.get('pisom.name') || '' });
    ui.joinErr = $('div', { class: 'err' }, err || '');
    const go = () => {
      const n = input.value.trim();
      if (!n) { ui.joinErr.textContent = 'ใส่ชื่อก่อนนะ'; return; }
      ui.joinErr.textContent = '';
      S.name = n; connect(n);
    };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
    root.append($('div', { class: 'join' },
      $('div', { class: 'logo' }, '🍊'), $('h1', {}, 'กลุ่มพี่ส้ม'),
      $('p', {}, 'ใส่ชื่อแล้วเข้าไปคุยกับพี่ส้มและเพื่อนๆ ได้เลย'),
      input, $('button', { onclick: go }, 'เข้ากลุ่ม'), ui.joinErr));
    input.focus();
  }

  // ---------- หน้าแชท ----------
  function buildChat() {
    root.replaceChildren();
    ui.dot = $('span', { class: 'dot off' });
    ui.banner = $('div', { class: 'banner', hidden: '' }, 'กำลังเชื่อมต่อใหม่…');
    ui.list = $('div', { class: 'list' });
    ui.list.addEventListener('scroll', () => reportRead());
    ui.panelBox = $('div');
    ui.reply = $('div');
    ui.mlist = $('div');
    ui.input = $('textarea', { rows: '1', placeholder: 'พิมพ์ข้อความ', enterkeyhint: 'send' });
    ui.input.addEventListener('input', onInput);
    ui.input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); sendText(); } });
    ui.file = $('input', { type: 'file', accept: 'image/png,image/jpeg,image/gif,image/webp', hidden: '' });
    ui.file.addEventListener('change', () => { const f = ui.file.files[0]; ui.file.value = ''; if (f) uploadImage(f); });
    root.append(
      $('div', { class: 'head' }, $('div', {}, $('div', { class: 'title' }, 'กลุ่มพี่ส้ม 🍊'), $('div', { class: 'sub' }, 'คุณคือ ' + S.name)), ui.dot),
      ui.banner, ui.list,
      $('div', { class: 'composer' }, ui.reply, ui.mlist, ui.panelBox,
        $('div', { class: 'inputrow' },
          $('button', { class: 'icon', title: 'ส่งรูป', 'aria-label': 'ส่งรูป', onclick: () => ui.file.click() }, icon('camera')),
          $('button', { class: 'icon', title: 'อีโมจิ', 'aria-label': 'อีโมจิ', onclick: () => togglePanel('emoji') }, icon('smile')),
          $('button', { class: 'icon', title: 'สติกเกอร์', 'aria-label': 'สติกเกอร์', onclick: () => togglePanel('stick') }, icon('sticker')),
          ui.input, $('button', { class: 'send', onclick: sendText }, 'ส่ง')),
        ui.file));
    document.addEventListener('visibilitychange', reportRead);
    document.addEventListener('click', (e) => { if (ui.menu && !ui.menu.contains(e.target)) closeMenu(); });
  }

  function setOnline(on) { if (!ui.dot) return; ui.dot.className = 'dot' + (on ? '' : ' off'); ui.banner.hidden = on; }

  function togglePanel(kind) {
    if (ui.panelKind === kind) { ui.panelBox.replaceChildren(); ui.panelKind = null; return; }
    ui.panelKind = kind;
    if (kind === 'emoji') {
      ui.panelBox.replaceChildren($('div', { class: 'panel emoji' }, EMOJI.map((e) => $('button', { onclick: () => insertAtCursor(e) }, e))));
    } else {
      ui.panelBox.replaceChildren($('div', { class: 'panel stick' }, STICKERS.map(([id, name, e]) =>
        $('button', { title: name, onclick: () => { if (send({ t: 'send', cmid: uid(), kind: 'sticker', stickerId: id, mentions: [], ...(S.replyTo ? { replyTo: S.replyTo.id } : {}) })) clearReply(); togglePanel('stick'); } }, e))));
    }
  }
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now() + '-' + Math.random());
  function insertAtCursor(s) {
    const i = ui.input, a = i.selectionStart ?? i.value.length, b = i.selectionEnd ?? a;
    i.value = i.value.slice(0, a) + s + i.value.slice(b);
    i.selectionStart = i.selectionEnd = a + s.length; i.focus();
  }

  // @mention
  function onInput() {
    ui.input.style.height = 'auto'; ui.input.style.height = Math.min(110, ui.input.scrollHeight) + 'px';
    const before = ui.input.value.slice(0, ui.input.selectionStart);
    const m = before.match(/(?:^|\s)@([^\s@]*)$/);
    if (!m) { ui.mlist.replaceChildren(); return; }
    const q = m[1].toLowerCase();
    const list = S.members.filter((n) => n !== S.name && n.toLowerCase().includes(q)).slice(0, 8);
    ui.mlist.replaceChildren(list.length ? $('div', { class: 'mlist' }, list.map((n) => $('button', { onclick: () => pickMention(n, m[1].length) }, '@' + n))) : '');
  }
  function pickMention(name, typedLen) {
    const i = ui.input, pos = i.selectionStart;
    const start = pos - typedLen - 1;
    i.value = i.value.slice(0, start) + '@' + name + ' ' + i.value.slice(pos);
    i.selectionStart = i.selectionEnd = start + name.length + 2;
    S.mentions.add(name); ui.mlist.replaceChildren(); i.focus();
  }

  function sendText() {
    const text = ui.input.value.trim();
    if (!text) return;
    const mentions = [...S.mentions].filter((n) => text.includes('@' + n));
    if (send({ t: 'send', cmid: uid(), kind: 'text', text, mentions, ...(S.replyTo ? { replyTo: S.replyTo.id } : {}) })) {
      ui.input.value = ''; ui.input.style.height = 'auto'; S.mentions.clear(); clearReply(); ui.mlist.replaceChildren();
    }
  }

  async function uploadImage(file) {
    try {
      const r = await fetch('/upload', { method: 'POST', headers: { 'content-type': file.type || 'image/png', 'x-client-id': S.clientId, 'x-cmid': uid() }, body: file });
      if (!r.ok) { const j = await r.json().catch(() => ({})); toast(j.error === 'too_large' ? 'รูปใหญ่เกิน 10 MB' : j.error === 'not_image' ? 'ไฟล์นี้ไม่ใช่รูปภาพ' : 'ส่งรูปไม่สำเร็จ'); }
    } catch { toast('ส่งรูปไม่สำเร็จ'); }
  }

  function setReply(m) {
    S.replyTo = m.data;
    const t = m.data.kind === 'image' ? '[รูปภาพ]' : m.data.kind === 'sticker' ? '[สติกเกอร์]' : m.data.text;
    ui.reply.replaceChildren($('div', { class: 'replybar' }, $('div', { class: 't' }, 'ตอบกลับ ' + (m.data.name || '') + ': ' + t), $('button', { onclick: clearReply }, '✕')));
    ui.input.focus();
  }
  function clearReply() { S.replyTo = null; ui.reply.replaceChildren(); }

  // ---------- วาดข้อความ ----------
  const URL_RE = /https?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)\]]/g;
  function linkify(text, parent, mentions) {
    let last = 0;
    const flushText = (s) => {
      if (!s) return;
      // ไฮไลต์ @mention ที่รู้จัก
      const names = (mentions || []).map((n) => '@' + n);
      if (!names.length) { parent.append(document.createTextNode(s)); return; }
      let rest = s;
      while (rest) {
        let hit = -1, hitName = '';
        for (const n of names) { const i = rest.indexOf(n); if (i >= 0 && (hit < 0 || i < hit)) { hit = i; hitName = n; } }
        if (hit < 0) { parent.append(document.createTextNode(rest)); break; }
        parent.append(document.createTextNode(rest.slice(0, hit)), $('span', { class: 'mention' }, hitName));
        rest = rest.slice(hit + hitName.length);
      }
    };
    for (const m of text.matchAll(URL_RE)) {
      flushText(text.slice(last, m.index));
      parent.append($('a', { href: m[0], target: '_blank', rel: 'noopener noreferrer' }, m[0]));
      last = m.index + m[0].length;
    }
    flushText(text.slice(last));
  }

  function addMsg(d, bulk) {
    const prev = S.msgs.get(d.id);
    if (prev) { prev.data = { ...prev.data, ...d }; renderRow(prev); return; }
    if (d.seq > S.lastSeq) S.lastSeq = d.seq;
    const entry = { data: d, el: null };
    S.msgs.set(d.id, entry);
    // เส้นแบ่งวัน
    const lastEntry = [...S.msgs.values()].at(-2);
    if (!lastEntry || dayKey(lastEntry.data.ts) !== dayKey(d.ts)) ui.list.append($('div', { class: 'day' }, $('span', {}, fmtDay(d.ts))));
    entry.el = $('div', { 'data-id': d.id });
    ui.list.append(entry.el);
    renderRow(entry);
  }

  function renderRow(entry) {
    const d = entry.data;
    const el = entry.el;
    el.className = '';
    if (d.kind === 'system') { el.className = 'sys'; el.replaceChildren($('span', {}, d.text)); return; }
    const own = d.name === S.name && !d.isBot;
    el.className = 'row' + (own ? ' own' : '');
    const bubble = $('div', { class: 'bubble' });
    if (d.unsent) { bubble.classList.add('gone'); bubble.textContent = 'ยกเลิกข้อความแล้ว'; }
    else {
      if (d.replyPreview) {
        const q = $('div', { class: 'quote', onclick: (e) => { e.stopPropagation(); jumpTo(d.replyTo); } }, $('b', {}, d.replyPreview.name || ''), $('span', {}, d.replyPreview.text));
        bubble.append(q);
      }
      if (d.kind === 'image' && d.imageUrl) {
        bubble.classList.add('img');
        const src = `${d.imageUrl}?c=${encodeURIComponent(S.clientId)}`;
        bubble.append($('img', { src, alt: 'รูปภาพ', loading: 'lazy', onclick: (e) => { e.stopPropagation(); openViewer(src); } }));
        bubble.querySelector('img').addEventListener('load', () => { if (nearBottom(300)) scrollBottom(); });
      } else if (d.kind === 'sticker') {
        bubble.classList.add('sticker');
        bubble.textContent = (STICKERS.find((s) => s[0] === d.stickerId) || [])[2] || '🙂';
      } else linkify(d.text || '', bubble, d.mentions);
    }
    const meta = $('div', { class: 'meta' });
    entry.meta = meta;
    const col = $('div', { class: 'col' });
    if (!own) col.append($('div', { class: 'who' }, d.name || ''));
    col.append($('div', { class: 'line' }, bubble, meta));
    el.replaceChildren(own ? '' : $('div', { class: 'avatar' + (d.isBot ? ' bot' : ''), style: d.isBot ? null : `background:hsl(${hue(d.name || '')} 55% 45%)` }, d.isBot ? '🍊' : initial(d.name)), col);
    bubble.addEventListener('click', (e) => { if (!d.unsent) openMenu(e, entry, own); });
    updateMeta(entry);
  }

  function updateMeta(entry) {
    const d = entry.data;
    if (!entry.meta) return;
    const n = S.reads[d.seq];
    const own = d.name === S.name && !d.isBot;
    entry.meta.replaceChildren(...(own && n > 0 ? [$('div', {}, 'อ่านแล้ว ' + n)] : []), $('div', {}, fmtTime(d.ts)));
  }

  function jumpTo(id) {
    const m = S.msgs.get(id);
    if (!m?.el) return;
    m.el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    m.el.classList.add('flash'); setTimeout(() => m.el.classList.remove('flash'), 1300);
  }

  function openMenu(e, entry, own) {
    closeMenu();
    const items = [$('button', { onclick: () => { closeMenu(); setReply(entry); } }, 'ตอบกลับ')];
    if (own) items.push($('button', { onclick: () => { closeMenu(); send({ t: 'unsend', id: entry.data.id }); } }, 'ยกเลิกข้อความ'));
    const menu = $('div', { class: 'menu' }, items);
    document.body.append(menu);
    const r = e.currentTarget.getBoundingClientRect();
    menu.style.left = Math.max(8, Math.min(innerWidth - menu.offsetWidth - 8, r.left)) + 'px';
    menu.style.top = Math.max(8, Math.min(innerHeight - menu.offsetHeight - 8, r.bottom + 4)) + 'px';
    ui.menu = menu;
    e.stopPropagation();
  }
  function closeMenu() { if (ui.menu) { ui.menu.remove(); ui.menu = null; } }

  function openViewer(src) {
    const v = $('div', { class: 'viewer', onclick: () => v.remove() }, $('img', { src, alt: 'รูปภาพ' }));
    document.body.append(v);
  }

  // ---------- เลื่อนและอ่านแล้ว ----------
  const nearBottom = (px = 120) => !ui.list || ui.list.scrollHeight - ui.list.scrollTop - ui.list.clientHeight < px;
  const scrollBottom = () => { if (ui.list) ui.list.scrollTop = ui.list.scrollHeight; };
  let readTimer = null, reported = 0;
  function reportRead() {
    clearTimeout(readTimer);
    readTimer = setTimeout(() => {
      if (document.hidden || !nearBottom(200) || !S.joined) return;
      if (S.lastSeq > reported && S.ws?.readyState === 1) { reported = S.lastSeq; S.ws.send(JSON.stringify({ t: 'read', upTo: S.lastSeq })); }
    }, 250);
  }

  function toast(text) {
    const t = $('div', { class: 'toast' }, text);
    root.append(t); setTimeout(() => t.remove(), 2600);
  }

  // ---------- เริ่ม ----------
  const saved = store.get('pisom.name');
  if (saved && store.get('pisom.joined') === '1') { S.name = saved; connect(); }
  else showJoin();
  window.addEventListener('pagehide', () => {});
  const origSet = store.set;
  store.set = (k, v) => { origSet(k, v); };
  const joinedWatch = setInterval(() => { if (S.joined) { store.set('pisom.joined', '1'); clearInterval(joinedWatch); } }, 500);
})();
