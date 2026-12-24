{
const $ = id => document.getElementById(id), C = Chords, STORE = 'chord-songbook-v1';
const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
// Text with drawn sharp signs: fonts place ♯ at different heights, often too low.
const SHARP = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
SHARP.setAttribute('viewBox', '0 0 10 16'); SHARP.setAttribute('class', 'sh'); SHARP.setAttribute('role', 'img'); SHARP.setAttribute('aria-label', '♯');
SHARP.innerHTML = '<path d="M3.4 2v13.5M6.6.5V14" stroke-width="1.3"/><path d="M.8 6.7l8.4-2.3M.8 11.6l8.4-2.3" stroke-width="2.1"/>';
const music = (e, txt) => { e.replaceChildren(...txt.split('♯').flatMap((x, i) => i ? [SHARP.cloneNode(true), x] : [x])); return e; };

// ---------- saved data ----------
let db;
try { db = JSON.parse(localStorage.getItem(STORE)); } catch {}
if (!Array.isArray(db?.songs)) db = { songs: STARTER_SONGS.map(s => ({ ...s, shift: 0 })), style: 'auto', size: 20 };
const write = () => { try { localStorage.setItem(STORE, JSON.stringify(db)); } catch { toast('Not saved: this browser has no storage left.'); } };
let snap = Sync.snapshot(db);
const save = () => {
  const n = Object.keys(db.gone || {}).length, was = snap; snap = Sync.stamp(db, snap); write();
  const changed = n !== Object.keys(db.gone).length || was.size !== snap.size || [...snap].some(([id, s]) => { const o = was.get(id); return !o || o.m !== s.m || o.k !== s.k; });
  if (changed) syncSoon();
};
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
let hymns = null, hymnState = '';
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
  if (n.length > 1) needHymns();
  const hits = db.songs.filter(s => !n || norm([s.title, s.artist, ...parsed(s).plain].join(' ')).includes(n))
    .sort((a, b) => (n ? norm(b.title).includes(n) - norm(a.title).includes(n) : 0) || a.title.localeCompare(b.title));
  const row = s => {
    const a = el('a'), t = transposer(s);
    a.href = '#' + encodeURIComponent(s.id);
    if (s === cur) a.setAttribute('aria-current', 'page');
    const line = n && !norm(s.title).includes(n) && parsed(s).plain.find(l => norm(l).includes(n));
    a.append(el('b', '', s.title), music(el('i'), t ? C.pretty(C.keyName(t.key)) : ''), el('small', '', line || s.artist || parsed(s).plain[0] || ''));
    return a;
  };
  box.replaceChildren(...hits.map(row));
  if (!hits.length) box.append(el('p', '', q ? 'Not in your songbook yet.' : 'Your songbook is empty.'));
  if (!q) return;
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
    if (has) s.append(music(el('b'), chord ? C.pretty(t ? t.chord(chord) : chord) : note || ''));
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
  if (!cur) { setFull(false); document.title = 'Chord songbook'; return; }
  const p = parsed(cur), t = transposer(cur);
  document.title = cur.title;
  $('title').textContent = cur.title; $('artist').textContent = [cur.artist, cur.tune && 'Tune: ' + cur.tune].filter(Boolean).join(' · ');
  $('keep').hidden = !cur.online; $('edit').hidden = $('del').hidden = !!cur.online; $('credit').hidden = !cur.online && !cur.from;
  const out = []; let sec = null;
  for (const l of p.lines) {
    if (l.type === 'blank') { sec = null; continue; }
    if (l.type === 'section') { sec = el('section'); sec.append(el('h3', '', l.text)); out.push(sec); continue; }
    if (!sec) { sec = el('section'); out.push(sec); }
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
  $('moved').hidden = !sh; $('rekey').hidden = !!cur.online || !t;
  if (sh && t) music($('rekey'), `Save in ${C.pretty(C.keyName(t.key))}`);
  if (sh) music($('reset'), `${sh > 0 ? '+' : '−'}${Math.abs(sh)} · back to ${C.pretty(C.keyName(p.key))}`);
}
const refresh = () => { save(); drawSong(); drawList(); };
function route() {
  let id = ''; try { id = decodeURIComponent(location.hash.slice(1)); } catch {}
  setMenu(false);
  const prev = cur; cur = db.songs.find(s => s.id === id) || hymns?.find(s => s.id === id) || null;
  if (!cur && /^oh-\d+$/.test(id)) needHymns();
  drawSong(); drawList(); if (cur !== prev) { closeScroll(); $('song').scrollTop = 0; }
}
const go = id => { const h = '#' + encodeURIComponent(id); if (location.hash === h) route(); else location.hash = h; };

const shift = n => { if (!cur || !parsed(cur).key) return; let s = (cur.shift || 0) + n; if (Math.abs(s) >= 12) s = 0; cur.shift = s; refresh(); };
$('up').onclick = () => shift(1);
$('down').onclick = () => shift(-1);
$('key').onchange = e => { const n = +e.target.value; cur.shift = n > 6 ? n - 12 : n; refresh(); };
// makes the key shown the song's own key, so the editor shows these chords too
$('rekey').onclick = () => {
  const { id, text, key, shift } = cur, t = transposer(cur);
  Object.assign(cur, { text: C.rewrite(text, t), key: C.keyName(t.key), shift: 0 }); refresh();
  toast(`Saved in ${C.pretty(cur.key)}.`, () => { const s = db.songs.find(x => x.id === id); if (s) { Object.assign(s, { text, key, shift }); refresh(); } });
};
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
$('search').oninput = drawList;
$('print').onclick = () => print();

// ---------- song menu ----------
const setMenu = on => { $('menu').hidden = !on; $('more').setAttribute('aria-expanded', on); };
$('more').onclick = () => setMenu($('menu').hidden);
document.addEventListener('click', e => { if (!e.target.closest('#more')) setMenu(false); }, true);
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('menu').hidden) { setMenu(false); $('more').focus(); } });

// ---------- slow scrolling ----------
// Speeds 1 to 20 are kept for next time. The pace follows the text size, so a speed means the same number of lines a minute.
let rolling = false, pos = 0, lastFrame = 0, holdUntil = 0, frame, awake = null;
const speed = () => Math.min(20, Math.max(1, Math.round(db.speed) || 5));
const roomLeft = () => { const s = $('song'); return s.scrollHeight - s.clientHeight - s.scrollTop; };
function drawScroll() {
  $('play').setAttribute('aria-label', rolling ? 'Pause scrolling' : 'Start scrolling'); $('play').classList.toggle('on', rolling);
  $('speed').textContent = speed(); $('slower').disabled = speed() <= 1; $('faster').disabled = speed() >= 20;
}
// keeps the screen from switching off while the song scrolls
async function stayAwake() {
  if (!rolling || awake || !navigator.wakeLock) return;
  try { const w = await navigator.wakeLock.request('screen'); if (!rolling || awake) return w.release(); awake = w; w.addEventListener('release', () => { if (awake === w) awake = null; }); } catch {}
}
function roll(now) {
  if (!rolling) return;
  const s = $('song'), dt = Math.min(500, now - lastFrame) / 1000; lastFrame = now;
  // moved by hand: let that finish, then go on from there
  if (Math.abs(s.scrollTop - pos) > 2) { pos = s.scrollTop; holdUntil = Math.max(holdUntil, now + 400); }
  else if (now >= holdUntil) {
    pos += speed() * db.size * .08 * dt; s.scrollTop = pos;
    if (roomLeft() < 1) return setRoll(false);
  }
  frame = requestAnimationFrame(roll);
}
function setRoll(on) {
  if (on && roomLeft() < 1) {
    if (!$('song').scrollTop) { toast('The whole song already fits on the screen.'); on = false; } else $('song').scrollTop = 0;
  }
  cancelAnimationFrame(frame); rolling = on;
  if (on) { pos = $('song').scrollTop; holdUntil = 0; lastFrame = performance.now(); frame = requestAnimationFrame(roll); stayAwake(); }
  else if (awake) { awake.release().catch(() => {}); awake = null; }
  drawScroll();
}
function closeScroll() { setRoll(false); $('scroller').hidden = true; }
$('scroll').onclick = () => { if ($('scroller').hidden) { $('scroller').hidden = false; setRoll(true); } else closeScroll(); };
$('play').onclick = () => setRoll(!rolling);
const setSpeed = d => { db.speed = Math.min(20, Math.max(1, speed() + d)); write(); drawScroll(); };
$('slower').onclick = () => setSpeed(-1);
$('faster').onclick = () => setSpeed(1);
$('scroller').addEventListener('click', () => { if (document.body.classList.contains('full')) showExit(); });
$('song').addEventListener('touchstart', () => { holdUntil = Infinity; }, { passive: true });
for (const t of ['touchend', 'touchcancel']) $('song').addEventListener(t, e => { if (!e.touches.length) { pos = $('song').scrollTop; holdUntil = performance.now() + 300; } }, { passive: true });
document.addEventListener('visibilitychange', () => { if (!document.hidden) stayAwake(); });

// ---------- full screen ----------
// Hides everything but the song. The browser's own full screen is used too where there is one (not on iPhone).
let hideExit;
function showExit(ms = 4000) {
  document.body.classList.add('tapped'); clearTimeout(hideExit);
  hideExit = setTimeout(() => { if (!document.querySelector('#unfull:focus-visible,#scroller :focus-visible')) document.body.classList.remove('tapped'); }, ms);
}
function setFull(on) {
  if (on === document.body.classList.contains('full')) return;
  document.body.classList.toggle('full', on); document.body.classList.remove('tapped');
  if (on) { showExit(); document.documentElement.requestFullscreen?.({ navigationUI: 'hide' })?.catch(() => {}); }
  else { clearTimeout(hideExit); if (document.fullscreenElement) document.exitFullscreen()?.catch(() => {}); $('full').focus({ preventScroll: true }); }
}
$('full').onclick = () => setFull(true);
$('unfull').onclick = () => setFull(false);
$('song').addEventListener('click', e => {
  if (!document.body.classList.contains('full') || e.target.closest('a,button')) return;
  if (document.body.classList.contains('tapped')) { clearTimeout(hideExit); document.body.classList.remove('tapped'); } else showExit();
});
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) setFull(false); });
document.addEventListener('keydown', e => { if (document.body.classList.contains('full')) { if (e.key === 'Escape') setFull(false); else if (e.key === 'Tab') showExit(); } });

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
  for (const k of ['title', 'artist', 'key', 'text']) $('f-' + k).value = k === 'text' ? C.toChordPro(s[k] || '') : s[k] || '';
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
  // syncing may have replaced or removed the song while it was being edited
  const s = (editing && db.songs.find(x => x.id === editing.id)) || editing || { id: newId(), shift: 0 };
  if (editing && s.key !== key) s.shift = 0;
  Object.assign(s, data); if (!db.songs.includes(s)) db.songs.push(s);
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

// ---------- account and syncing ----------
const ACCOUNT = 'chord-songbook-account';
const loadAccount = () => { try { const a = JSON.parse(localStorage.getItem(ACCOUNT)); return a && a.email ? a : null; } catch { return null; } };
let account = loadAccount(), mode = 'signin', busy = false, again = false, soon, note = '';
const storeAccount = a => { account = a; if (a) localStorage.setItem(ACCOUNT, JSON.stringify(a)); else localStorage.removeItem(ACCOUNT); };
function drawAccount(msg = '') {
  const inn = !!account?.token;
  $('account').textContent = inn ? 'Your account' : 'Sign in to sync';
  $('st-state').textContent = inn ? note || (busy ? 'Syncing…' : `Synced with ${account.email}.`) : account ? 'You are signed out, so changes stay on this device.' : 'Sign in to have the same songs on all your devices.';
  $('ac-who').textContent = account?.email || ''; $('ac-state').textContent = note || (busy ? 'Syncing…' : 'Your songs are up to date on this device.');
  const T = { signin: ['Sign in', 'Sign in'], signup: ['Create an account', 'Create account'], forgot: ['Forgot your password?', 'Send me a code'], reset: ['Choose a new password', 'Save and sign in'], password: ['Change password', 'Change password'], remove: ['Delete account', 'Delete my account'] }[mode];
  $('ac-title').textContent = inn && !['password', 'remove'].includes(mode) ? 'Your account' : T[0]; $('ac-go').textContent = T[1];
  const form = !inn || mode === 'password' || mode === 'remove'; $('ac-form').hidden = !form; $('ac-in').hidden = !inn || form;
  const show = { email: !inn, code: mode === 'reset', current: mode === 'password' || mode === 'remove', pass: ['signin', 'signup', 'reset', 'password'].includes(mode) };
  for (const k in show) { $('ac-l-' + k).hidden = !show[k]; $('ac-' + k).disabled = !show[k]; }
  $('ac-pass').autocomplete = mode === 'signin' ? 'current-password' : 'new-password';
  $('ac-l-pass').firstChild.textContent = mode === 'signin' ? 'Password' : mode === 'signup' ? 'Password (at least 10 characters)' : 'New password (at least 10 characters)';
  $('ac-help').textContent = { signin: 'Use the same account on each device and your songs will be on all of them.', signup: 'Songs already on this device will be added to your account.', forgot: 'A code will be emailed to you if there is an account with this address.', reset: 'Enter the code from the email. It works for 15 minutes.', password: 'Your other devices will need to sign in again.', remove: 'This deletes your account and the synced copy of your songs. The songs on this device stay.' }[mode];
  for (const b of $('ac-links').children) b.hidden = !b.dataset.on.split(' ').includes(mode) || (b.className === 'out' && inn) || (b.className === 'inn' && !inn);
  $('ac-err').textContent = msg;
}
const setMode = (m, msg) => { mode = m; drawAccount(msg); $('ac-pass').value = $('ac-current').value = $('ac-code').value = ''; };
$('gear').onclick = () => $('settings').showModal();
$('st-back').onclick = () => $('settings').close();
// each choice leaves the settings page, so its message can be seen
for (const id of ['account', 'backup', 'restore', 'install']) $(id).addEventListener('click', () => $('settings').close());
$('account').onclick = () => { setMode(account ? 'signin' : 'signup'); if (account?.email) $('ac-email').value = account.email; $('acct').showModal(); if (account?.token) sync(); };
$('ac-links').onclick = e => { const m = e.target.dataset.go; if (m === 'close') $('acct').close(); else if (m) setMode(m); };
$('ac-form').onsubmit = async e => {
  e.preventDefault(); if ($('ac-go').disabled) return;
  const v = k => $('ac-' + k).value, api = Sync.client(account?.token), was = account?.email, m = mode; $('ac-go').disabled = true; $('ac-err').textContent = 'One moment…';
  try {
    if (m === 'forgot') { await api.post('/forgot', { email: v('email') }); setMode('reset'); return; }
    if (m === 'remove') { await api.post('/delete', { password: v('current') }); storeAccount(null); setMode('signin'); $('acct').close(); toast('Your account was deleted. The songs on this device are still here.'); return; }
    const r = await api.post('/' + m, { email: v('email'), password: v('pass'), code: v('code'), current: v('current') });
    // another person's songs on this device: do not mix them into this account without asking
    const other = m !== 'password' && was && was !== r.email && db.songs.length && !confirm(`The songs on this device were synced with ${was}. Add them to ${r.email} too?\n\nChoose Cancel to remove them from this device and show only the songs of ${r.email}.`);
    if (other) { db.songs = []; db.gone = {}; snap = Sync.snapshot(db); write(); route(); }
    storeAccount({ email: r.email, token: r.token }); note = ''; setMode('signin');
    await sync(); if (!note) { $('acct').close(); toast(m === 'password' ? 'Password changed.' : 'Signed in. Your songs are synced.'); }
  } catch (x) { drawAccount(x.message); } finally { $('ac-go').disabled = false; }
};
$('ac-sync').onclick = () => sync();
$('ac-signout').onclick = async () => {
  await sync(); if (note && !confirm('Some changes may not be synced yet. Sign out anyway? They stay on this device.')) return;
  try { await Sync.client(account.token).post('/signout'); } catch {}
  storeAccount({ email: account.email }); note = ''; setMode('signin'); $('acct').close(); toast('Signed out. Your songs are still on this device.');
};
async function sync() {
  if (!account?.token) return;
  if (busy) { again = true; return busy; }
  const token = account.token;
  busy = (async () => {
    try {
      await Sync.run(Sync.client(token), () => db, next => {
        if (account?.token !== token) throw new Error('Signed out.');
        const here = new Map(db.songs.map(s => [s.id, s])), openId = cur && !cur.online ? cur.id : null;
        const look = openId && JSON.stringify(here.get(openId));
        // keep the same objects, so an open song or editor is not cut off
        db.songs = next.songs.map(s => { const o = here.get(s.id); if (!o) return s; for (const k of Object.keys(o)) if (!(k in s)) delete o[k]; return Object.assign(o, s); });
        db.gone = next.gone; snap = Sync.snapshot(db); write();
        if (openId && next.alias[openId]) return go(next.alias[openId]);
        if (openId && JSON.stringify(db.songs.find(s => s.id === openId)) === look) drawList(); else route();
      }, STARTER_SONGS);
      note = '';
    } catch (e) {
      note = e.message;
      if (e.kind === 'signin' && account?.token === token) { storeAccount({ email: account.email }); note = ''; }
    }
  })();
  drawAccount($('ac-err').textContent); await busy; busy = false; drawAccount(mode === 'signin' && !account?.token ? 'Please sign in again.' : '');
  if (again) { again = false; return sync(); }
}
function syncSoon() { if (!account?.token) return; clearTimeout(soon); soon = setTimeout(sync, 1500); }
addEventListener('online', () => sync());
document.addEventListener('visibilitychange', () => { if (account?.token) { if (document.hidden) { clearTimeout(soon); } sync(); } });
setInterval(() => { if (!document.hidden) sync(); }, 120000);

// ---------- start ----------
addEventListener('hashchange', route);
addEventListener('storage', e => { if (e.key === STORE && e.newValue) try { db = JSON.parse(e.newValue); snap = Sync.snapshot(db); route(); } catch {}
  if (e.key === ACCOUNT) { account = loadAccount(); drawAccount(); } });
let prompt_;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); prompt_ = e; $('st-app').hidden = false; });
$('install').onclick = () => { prompt_?.prompt(); $('st-app').hidden = true; };
if (!location.hash && innerWidth > 760 && db.songs.length) history.replaceState(null, '', '#' + encodeURIComponent([...db.songs].sort((a, b) => a.title.localeCompare(b.title))[0].id));
route();
drawAccount(); sync();
music($('style').children[1].firstElementChild, '♯');
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
}
