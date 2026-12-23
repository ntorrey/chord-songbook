{
const $ = id => document.getElementById(id), C = Chords, STORE = 'chord-songbook-v1';
const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };

// ---------- saved data ----------
let db;
try { db = JSON.parse(localStorage.getItem(STORE)); } catch {}
if (!Array.isArray(db?.songs)) db = { songs: STARTER_SONGS.map(s => ({ ...s, shift: 0 })), style: 'auto', size: 20 };
const save = () => { try { localStorage.setItem(STORE, JSON.stringify(db)); } catch { toast('Not saved: this browser has no storage left.'); } };
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
let cur = null, editing = null;

const cache = new WeakMap();
const parsed = s => {
  let p = cache.get(s);
  if (!p || p.text !== s.text || p.k !== s.key) {
    p = { ...C.parseSong(s.text), text: s.text, k: s.key };
    p.key = C.parseKey(s.key) || C.parseKey(p.meta.key) || C.detectKey(p.chords);
    p.plain = p.lines.filter(l => l.segs).map(l => l.segs.map(x => x.text).join('').replace(/ +/g, ' ').trim()).filter(Boolean);
    cache.set(s, p);
  }
  return p;
};
const transposer = s => { const k = parsed(s).key; return k && C.makeTransposer(k, s.shift || 0, db.style); };

// ---------- library ----------
// The free hymn library is fetched once, when first needed, and is then kept for offline use.
let hymns = null, hymnState = '', browse = false;
async function loadHymns() {
  if (hymns || hymnState === 'loading') return;
  hymnState = 'loading';
  try {
    const r = await fetch('hymns.json'); if (!r.ok) throw 0;
    hymns = (await r.json()).songs.map(s => ({ ...s, shift: 0, online: true, hay: ' ' + norm([s.title, s.tune, s.artist, s.text.replace(/\[[^\]\n]*\]/g, '')].join(' ')) }));
    hymnState = '';
  } catch { hymnState = 'failed'; }
}
const needHymns = () => { if (!hymns && hymnState !== 'loading') loadHymns().then(route); };
const norm = s => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/[’‘]/g, "'").replace(/[^\p{L}\p{N}' ]/gu, ' ').replace(/ +/g, ' ').toLowerCase().trim();
function drawList() {
  const q = $('search').value.trim(), n = norm(q), box = $('list');
  if (n.length > 1 || browse) needHymns();
  const hits = db.songs.filter(s => !n || norm([s.title, s.artist, ...parsed(s).plain].join(' ')).includes(n))
    .sort((a, b) => (n ? norm(b.title).includes(n) - norm(a.title).includes(n) : 0) || a.title.localeCompare(b.title));
  const row = s => {
    const a = el('a'), t = transposer(s);
    a.href = '#' + encodeURIComponent(s.id);
    if (s === cur) a.setAttribute('aria-current', 'page');
    const line = n && !norm(s.title).includes(n) && parsed(s).plain.find(l => norm(l).includes(n));
    a.append(el('b', '', s.title), el('i', '', t ? C.pretty(C.keyName(t.key)) : ''), el('small', '', line || s.artist || parsed(s).plain[0] || ''));
    return a;
  };
  box.replaceChildren(...hits.map(row));
  if (!hits.length) box.append(el('p', '', q ? 'Not in your songbook yet.' : 'Your songbook is empty.'));
  if (!q && !browse) {
    const b = el('button', 'wide', 'Browse free hymns online'); b.onclick = () => { browse = true; drawList(); }; box.append(b);
    return;
  }
  // same hymn already in the songbook: leave it out here
  const have = new Set(db.songs.map(s => s.from).filter(Boolean));
  const words = n.split(' ').filter(Boolean);
  const found = (hymns || []).filter(s => !have.has(s.id) && words.every(w => s.hay.includes(' ' + w)))
    .map(s => ({ s, rank: norm(s.title).startsWith(n) ? 0 : norm(s.title).includes(n) ? 1 : s.hay.includes(n) ? 2 : 3 })).sort((a, b) => a.rank - b.rank).map(x => x.s);
  box.append(el('h2', '', 'Free hymns online'));
  if (hymnState === 'loading') box.append(el('p', '', 'Searching…'));
  else if (hymnState === 'failed') {
    box.append(el('p', '', location.protocol === 'file:' ? 'Online hymns work on the web version of this app.' : 'The hymn library could not be reached.'));
    if (location.protocol !== 'file:') { const b = el('button', 'wide', 'Try again'); b.onclick = () => { hymnState = ''; drawList(); }; box.append(b); }
  } else if (!found.length) box.append(el('p', '', 'No match.'));
  box.append(...found.map(row));
  if (q) {
    box.append(el('h2', '', 'Any other song'));
    box.append(el('p', '', 'Look it up on the web, copy the chords and words, then paste them here.'));
    const b = el('button', 'wide', `Find “${q}”`); b.onclick = () => openEditor(null, { title: q }); box.append(b);
  }
}

// ---------- song ----------
function lineEl(segs, t) {
  const row = el('div', 'l'), has = segs.some(s => s.chord || s.note);
  let word = null;
  const put = (chord, text, note) => {
    if (!word) { word = el('span', 'w'); row.append(word); }
    const s = el('span', 's');
    if (has) s.append(el('b', '', chord ? C.pretty(t ? t.chord(chord) : chord) : note || ''));
    if (note) s.firstChild.className = 'n';
    s.append(el('span', '', text)); word.append(s);
    return s;
  };
  segs.forEach((sg, i) => {
    const parts = sg.text.match(/[^\s-]*-+(?=\S)|\S+\s*|\s+/g) || [''];
    const next = segs.slice(i + 1).find(x => x.text)?.text || '';
    parts.forEach((p, j) => {
      const inside = p ? /\p{L}$/u.test(p) : !!word;
      const s = put(j ? '' : sg.chord, p, j ? '' : sg.note);
      if (/[\s-]$/.test(p)) word = null;
      else if (inside && j === parts.length - 1 && /^\p{L}/u.test(next)) s.classList.add('mid');
    });
  });
  return row;
}
function drawSong() {
  document.body.classList.toggle('open', !!cur);
  $('song').hidden = $('bar').hidden = !cur; $('empty').hidden = !!cur;
  if (!cur) { document.title = 'Chord songbook'; return; }
  const p = parsed(cur), t = transposer(cur);
  document.title = cur.title;
  $('title').textContent = cur.title; $('artist').textContent = [cur.artist, cur.tune && 'Tune: ' + cur.tune].filter(Boolean).join(' · ');
  $('keep').hidden = !cur.online; $('edit').hidden = $('del').hidden = !!cur.online; $('credit').hidden = !cur.online && !cur.from;
  const out = []; let sec = null;
  for (const l of p.lines) {
    if (l.type === 'blank') { sec = null; continue; }
    if (l.type === 'section') { sec = el('section'); sec.append(el('h3', '', l.text)); out.push(sec); continue; }
    if (!sec) { sec = el('section'); out.push(sec); }
    if (l.type === 'tab') {
      if (cur.shift) sec.append(el('p', 'tn', `Tab is for the original key, ${C.pretty(C.keyName(p.key))}.`));
      sec.append(el('pre', 'tab', l.rows.join('\n'))); continue;
    }
    sec.append(lineEl(l.segs, t));
  }
  $('sheet').replaceChildren(...out);
  $('sheet').style.setProperty('--size', db.size + 'px');
  for (const id of ['up', 'down', 'key']) $(id).disabled = !t;
  const opts = [];
  if (t) for (let n = 0; n < 12; n++) {
    const o = el('option', '', C.pretty(C.keyName(C.makeTransposer(p.key, n, db.style).key)));
    o.value = n; opts.push([C.mod(C.pcF(p.key.f) + n, 12), o]);
  } else opts.push([0, el('option', '', '–')]);
  $('key').replaceChildren(...opts.sort((a, b) => a[0] - b[0]).map(x => x[1]));
  if (t) $('key').value = C.mod(cur.shift || 0, 12);
  for (const b of $('style').children) { const on = b.dataset.s === db.style; b.setAttribute('aria-checked', on); b.tabIndex = on ? 0 : -1; }
  const sh = cur.shift || 0;
  $('reset').hidden = !sh;
  if (sh) $('reset').textContent = `${sh > 0 ? '+' : '−'}${Math.abs(sh)} · back to ${C.pretty(C.keyName(p.key))}`;
}
const refresh = () => { save(); drawSong(); drawList(); };
function route() {
  let id = ''; try { id = decodeURIComponent(location.hash.slice(1)); } catch {}
  const prev = cur; cur = db.songs.find(s => s.id === id) || hymns?.find(s => s.id === id) || null;
  if (!cur && /^oh-\d+$/.test(id)) needHymns();
  drawSong(); drawList(); if (cur !== prev) $('song').scrollTop = 0;
}
const go = id => { const h = '#' + encodeURIComponent(id); if (location.hash === h) route(); else location.hash = h; };

const shift = n => { if (!cur || !parsed(cur).key) return; let s = (cur.shift || 0) + n; if (Math.abs(s) >= 12) s = 0; cur.shift = s; refresh(); };
$('up').onclick = () => shift(1);
$('down').onclick = () => shift(-1);
$('key').onchange = e => { const n = +e.target.value; cur.shift = n > 6 ? n - 12 : n; refresh(); };
$('reset').onclick = () => { cur.shift = 0; refresh(); };
$('style').onclick = e => { const s = e.target.closest('[data-s]')?.dataset.s; if (s) { db.style = s; refresh(); } };
$('style').onkeydown = e => {
  const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!d) return;
  const b = [...$('style').children], n = b[C.mod(b.findIndex(x => x.dataset.s === db.style) + d, b.length)];
  db.style = n.dataset.s; refresh(); n.focus();
};
const size = d => { db.size = Math.min(40, Math.max(14, db.size + d)); save(); drawSong(); };
$('smaller').onclick = () => size(-2);
$('bigger').onclick = () => size(2);
$('keep').onclick = () => {
  const { id, title, artist, tune, key, text, shift } = cur, s = { id: newId(), from: id, title, artist, tune, key, text, shift };
  db.songs.push(s); cur.shift = 0; save(); go(s.id); toast(`Added “${title}” to your songbook.`);
};
$('back').onclick = () => { location.hash = ''; };
$('search').oninput = () => { browse = false; drawList(); };
$('print').onclick = () => print();

// ---------- toast ----------
let timer;
function toast(msg, undo) {
  const [s, b] = $('toast').children;
  s.textContent = msg; b.hidden = !undo; $('toast').hidden = false;
  b.onclick = () => { $('toast').hidden = true; undo(); };
  clearTimeout(timer); timer = setTimeout(() => { $('toast').hidden = true; }, undo ? 9000 : 5000);
}
$('del').onclick = () => {
  const s = cur; db.songs = db.songs.filter(x => x !== s); save(); location.hash = ''; route();
  toast(`Deleted “${s.title}”.`, () => { db.songs.push(s); save(); go(s.id); });
};

// ---------- editor ----------
function openEditor(song, fill = {}) {
  editing = song; const s = song || fill;
  $('edhead').textContent = song ? 'Edit song' : 'Add song';
  for (const k of ['title', 'artist', 'key', 'text']) $('f-' + k).value = s[k] || '';
  $('err').textContent = ''; $('editor').showModal(); (s.title ? $('f-text') : $('f-title')).focus();
}
$('add').onclick = () => openEditor(null, { title: $('list').querySelector('a') ? '' : $('search').value.trim() });
$('edit').onclick = () => openEditor(cur);
$('paste').hidden = !navigator.clipboard?.readText;
$('paste').onclick = async () => {
  try {
    const t = await navigator.clipboard.readText();
    if (t.trim()) { $('f-text').value = C.toChordPro(t); $('err').textContent = ''; } else $('err').textContent = 'Nothing has been copied yet.';
  } catch { $('err').textContent = 'The browser did not allow pasting. Press and hold in the box below, then choose Paste.'; }
};
// turn a pasted sheet into song text at once, so it can be checked before saving
$('f-text').addEventListener('paste', () => setTimeout(() => {
  const b = $('f-text'), t = C.toChordPro(b.value);
  if (t !== b.value) { b.value = t; b.scrollTop = 0; }
}));
$('cancel').onclick = () => $('editor').close();
$('web').onclick = () => {
  const t = $('f-title').value.trim();
  if (!t) { $('err').textContent = 'Type the title first.'; $('f-title').focus(); return; }
  $('err').textContent = '';
  open('https://duckduckgo.com/?q=' + encodeURIComponent(`${t} ${$('f-artist').value.trim()} lyrics with chords`), '_blank', 'noopener');
};
$('form').onsubmit = e => {
  e.preventDefault();
  const text = C.toChordPro($('f-text').value), m = C.parseSong(text).meta, key = $('f-key').value.trim() || m.key || '';
  const title = $('f-title').value.trim() || m.title;
  const err = !title ? ['Give the song a title.', 'f-title'] : !text.trim() ? ['Paste or type the words and chords.', 'f-text']
    : key && !C.parseKey(key) ? ['Write the key like D, Eb or F#m, or leave it empty.', 'f-key'] : null;
  if (err) { $('err').textContent = err[0]; $(err[1]).focus(); return; }
  const data = { title, artist: $('f-artist').value.trim() || m.artist || '', key, text };
  const s = editing || { id: newId(), shift: 0 };
  if (editing && s.key !== key) s.shift = 0;
  Object.assign(s, data); if (!editing) db.songs.push(s);
  save(); $('search').value = ''; $('editor').close(); go(s.id);
};

// ---------- files ----------
async function readSong(f) {
  if (/\.mxl$/i.test(f.name)) return MusicXML.convert(await MusicXML.unzip(await f.arrayBuffer()), f.name);
  const b = new Uint8Array(await f.arrayBuffer());
  const enc = b[0] === 0xff && b[1] === 0xfe ? 'utf-16le' : b[0] === 0xfe && b[1] === 0xff ? 'utf-16be' : 'utf-8';
  let t; try { t = new TextDecoder(enc, { fatal: true }).decode(b); } catch { t = new TextDecoder('windows-1252').decode(b); }
  if (t.includes('\0')) throw new Error('This kind of file cannot be read.');
  if (/<score-(partwise|timewise)/.test(t)) return MusicXML.convert(t, f.name);
  const text = C.toChordPro(t), m = C.parseSong(text).meta;
  return { title: m.title || f.name.replace(/\.[^.]+$/, ''), artist: m.artist || '', key: C.parseKey(m.key) ? m.key : '', text, hasChords: true };
}
async function addFiles(files) {
  const ok = [], bad = [];
  for (const f of files) try { ok.push(await readSong(f)); } catch (e) { bad.push(`${f.name}: ${e.message}`); }
  if (ok.length === 1 && !bad.length) {
    if (!$('editor').open) openEditor(null, ok[0]);
    else for (const k of ['title', 'artist', 'key', 'text']) $('f-' + k).value = ok[0][k];
    $('err').textContent = ok[0].hasChords ? '' : 'This score has words but no chord symbols. You can add chords in brackets.';
    return;
  }
  for (const s of ok) db.songs.push({ id: newId(), shift: 0, title: s.title, artist: s.artist, key: s.key, text: s.text });
  if (ok.length) { $('editor').close(); save(); drawList(); }
  const msg = (ok.length ? `Added ${ok.length} songs. ` : '') + bad.join(' ');
  if ($('editor').open) $('err').textContent = msg; else toast(msg);
}
$('open').onclick = () => $('file').click();
$('file').onchange = async e => { const f = [...e.target.files]; e.target.value = ''; if (f.length) await addFiles(f); };
addEventListener('dragover', e => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); });
addEventListener('drop', e => { if (e.dataTransfer?.files.length) { e.preventDefault(); addFiles([...e.dataTransfer.files]); } });

function download(name, text, type) {
  const a = el('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
$('export').onclick = () => {
  // the song as shown: current key and sharp/flat choice
  const p = parsed(cur), t = transposer(cur);
  const body = cur.text.split('\n').filter(l => !/^\s*\{\s*(title|t|key|artist)\s*:/i.test(l)).join('\n')
    .replace(/\[([^\]\n]+)\]/g, (m, c) => t && C.parseChord(c.trim()) ? `[${t.chord(c.trim())}]` : m);
  const head = [`{title: ${cur.title}}`, cur.artist && `{artist: ${cur.artist}}`, t && `{key: ${C.keyName(t.key)}}`].filter(Boolean).join('\n');
  download(cur.title.replace(/[\\/:*?"<>|]/g, '') + '.cho', head + '\n\n' + body + '\n', 'text/plain');
};
$('backup').onclick = () => download('songbook-backup.json', JSON.stringify(db, null, 1), 'application/json');
$('restore').onclick = () => $('bfile').click();
$('bfile').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try {
    const list = JSON.parse(await f.text()).songs.filter(s => s && typeof s.title === 'string' && typeof s.text === 'string');
    const before = db.songs, map = new Map(before.map(s => [s.id, s]));
    for (const s of list) {
      const id = String(s.id || newId());
      map.set(id, { id, title: s.title, artist: String(s.artist || ''), key: String(s.key || ''), text: s.text, shift: Number.isInteger(s.shift) ? s.shift % 12 : 0, ...(s.from ? { from: String(s.from), tune: String(s.tune || '') } : {}) });
    }
    db.songs = [...map.values()]; save(); route();
    toast(`Restored ${list.length} songs.`, () => { db.songs = before; save(); route(); });
  } catch { toast('That file is not a songbook backup.'); }
};

// ---------- start ----------
addEventListener('hashchange', route);
addEventListener('storage', e => { if (e.key === STORE && e.newValue) try { db = JSON.parse(e.newValue); route(); } catch {} });
let prompt_;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); prompt_ = e; $('install').hidden = false; });
$('install').onclick = () => { prompt_?.prompt(); $('install').hidden = true; };
if (!location.hash && innerWidth > 760 && db.songs.length) history.replaceState(null, '', '#' + encodeURIComponent([...db.songs].sort((a, b) => a.title.localeCompare(b.title))[0].id));
route();
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
}
