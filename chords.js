// Chord engine: parsing, transposing, spelling, and reading song text. No browser code here.
// Notes are positions on the circle of fifths: ... Bb=-2 F=-1 C=0 G=1 D=2 ... so adding a
// constant transposes every note while keeping its spelling right (E/G# in Dm -> G/B in Fm).
const Chords = (() => {
  const LET = 'FCGDAEB';
  const mod = (a, b) => ((a % b) + b) % b;
  const toF = (l, acc = '') => LET.indexOf(l) - 1 +
    7 * ([...acc].filter(c => c === '#' || c === '♯').length - [...acc].filter(c => c === 'b' || c === '♭').length);
  const accOf = f => Math.floor((f + 1) / 7);
  const nameF = f => { const a = accOf(f); return LET[mod(f + 1, 7)] + (a > 0 ? '#' : 'b').repeat(Math.abs(a)); };
  const pcF = f => mod(f * 7, 12);
  const inRange = (pc, lo) => { let f = mod(pc * 7, 12); while (f - 12 >= lo) f -= 12; while (f < lo) f += 12; return f; };
  const SHARP = -1, FLAT = -6; // lowest fifth of the 12 plain sharp names / flat names

  const QUAL = /^(?:maj|min|dim|aug|sus|add|no|omit|alt|mi|ma|m|M|°|º|o(?=7)|ø|Δ|\+|-|#|b|♯|♭|\/?\d+|[(),])*$/;
  function parseChord(s) {
    const m = /^\(?([A-G])(##|bb|[#b♯♭])?(.*?)(?:\/([A-G])(##|bb|[#b♯♭])?)?\)?$/.exec(s);
    if (!m) return null;
    let q = m[3];
    if (s.startsWith('(') !== (s.endsWith(')') && (q.split('(').length === q.split(')').length))) {
      if (s.startsWith('(')) return null;
      if (s.endsWith(')')) q += ')';
    }
    if (!QUAL.test(q)) return null;
    return { root: toF(m[1], m[2]), q, bass: m[4] ? toF(m[4], m[5]) : null, paren: s.startsWith('(') };
  }

  const parseKey = s => {
    const m = /^\s*([A-Ga-g])\s*(#|b|♯|♭|sharp|flat)?\s*(m|min|minor|-)?(?:aj|ajor)?\s*(major)?\s*$/.exec(s || '');
    if (!m) return null;
    const acc = { sharp: '#', flat: 'b' }[m[2]] || m[2] || '';
    return { f: toF(m[1].toUpperCase(), acc), minor: !!m[3] };
  };
  const sig = k => k.f - (k.minor ? 3 : 0);
  const keyName = k => nameF(k.f) + (k.minor ? 'm' : '');

  // Work out the key from the chords: how many fit, with weight on the first and last.
  function detectKey(chords) {
    const cs = chords.map(parseChord).filter(Boolean);
    if (!cs.length) return null;
    const isMin = c => /^(m(?!a)|min|-)/.test(c.q);
    let best = null, top = -1;
    for (let pc = 0; pc < 12; pc++) for (const minor of [false, true]) {
      const maj = minor ? [3, 8, 10, 7] : [0, 5, 7], min = minor ? [0, 5, 7] : [2, 4, 9];
      let n = 0;
      cs.forEach((c, i) => {
        const d = mod(pcF(c.root) - pc, 12), m = isMin(c);
        if ((m ? min : maj).includes(d)) n += 1;
        if (d === 0 && m === minor) n += (i === cs.length - 1 ? cs.length * .25 + 1 : 0) + (i === 0 ? cs.length * .15 + .5 : 0);
      });
      if (n > top) { top = n; best = { pc, minor }; }
    }
    // keep the spelling the song itself uses for that note, if it uses one
    const own = cs.find(c => pcF(c.root) === best.pc);
    return own ? { f: own.root, minor: best.minor } : autoKey(best.pc, best.minor, 0);
  }

  function autoKey(pc, minor, origSig) {
    const off = minor ? 3 : 0;
    let s = inRange(pc, -5 + off) - off;           // -5 .. 6 accidentals
    if (s === 6 && origSig < 0) s = -6;
    return { f: s + off, minor };
  }

  // style: 'auto' (usual spelling for the key), 'sharp' or 'flat'
  function makeTransposer(key, semis, style) {
    const pc = mod(pcF(key.f) + semis, 12);
    let to;
    if (style === 'sharp') to = { f: inRange(pc, SHARP), minor: key.minor };
    else if (style === 'flat') to = { f: inRange(pc, FLAT), minor: key.minor };
    else to = mod(semis, 12) === 0 ? key : autoKey(pc, key.minor, sig(key));
    const delta = to.f - key.f, s = sig(to);
    const same = style === 'auto' && delta === 0;
    const spell = f => {
      const g = f + delta;
      if (same) return nameF(g);
      const a = accOf(g), white = a !== 0 && [0, 2, 4, 5, 7, 9, 11].includes(pcF(g));
      const inKey = Math.abs(s) <= 7 && g >= to.f - (to.minor ? 4 : 1) && g <= to.f + 5;
      const wrongWay = (style === 'sharp' && a < 0) || (style === 'flat' && a > 0);
      if (!wrongWay && Math.abs(a) < 2 && (!white || inKey)) return nameF(g);
      const sharp = style === 'sharp' || (style === 'auto' && (a > 0 || (a === 0 && s > 0)));
      return nameF(inRange(pcF(g), sharp ? SHARP : FLAT));
    };
    return {
      key: to,
      chord(txt) {
        const c = parseChord(txt);
        if (!c) return txt;
        const out = spell(c.root) + c.q + (c.bass === null ? '' : '/' + spell(c.bass));
        return c.paren ? `(${out})` : out;
      },
    };
  }

  // ---------- song text ----------
  const FILL = /^(?:N\.?C\.?|[|:%\-–.]+|\(?[x×]\d+\)?|\d+[x×])$/i;
  const isChordLine = l => {
    const t = l.trim().split(/\s+/).filter(Boolean);
    return t.some(x => parseChord(x)) && t.every(x => parseChord(x) || FILL.test(x));
  };
  const LABEL = /^\[?\s*((?:verse|chorus|refrain|bridge|intro|outro|pre-?chorus|tag|coda|ending|interlude|instrumental|solo|antiphon|response|doxology|hook)\b[^\]]{0,30}?)\s*:?\s*\]?\s*:?$/i;
  const sectionOf = l => {
    const b = /^\s*\[([^\]]+)\]\s*:?\s*$/.exec(l);
    if (b && !parseChord(b[1].trim())) return b[1].trim();
    const m = LABEL.exec(l.trim());
    return m && !/[,.;!?]/.test(m[1]) ? m[1] : null;
  };
  const untab = l => { let o = ''; for (const c of l) o += c === '\t' ? ' '.repeat(8 - o.length % 8) : c; return o; };

  // "Chords above the words" -> "[G]chords in[C]side the words". Leaves ChordPro alone.
  function toChordPro(text) {
    const L = text.replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ').split('\n').map(untab).map(l => l.trimEnd());
    const out = [];
    for (let i = 0; i < L.length; i++) {
      if (!isChordLine(L[i]) || L[i].includes('[')) { out.push(L[i]); continue; }
      const toks = [...L[i].matchAll(/\S+/g)].map(m => ({ at: m.index, s: m[0] }));
      const nxt = L[i + 1];
      const words = nxt && nxt.trim() && !isChordLine(nxt) && !sectionOf(nxt) && !/^\s*[{[]/.test(nxt) && !/\[[A-G][^\]]*\]/.test(nxt);
      if (!words) { out.push(toks.map(t => parseChord(t.s) ? `[${t.s}]` : t.s).join(' ')); continue; }
      let s = nxt.padEnd(Math.max(nxt.length, toks.at(-1).at)), r = '', p = 0;
      for (const t of toks) { if (!parseChord(t.s)) continue; r += s.slice(p, t.at) + `[${t.s}]`; p = t.at; }
      out.push(r + s.slice(p)); i++;
    }
    return out.join('\n').replace(/^\n+|\s+$/g, '');
  }

  const DIR = /^\s*\{\s*([a-z_]+)\s*(?::\s*(.*?))?\s*\}\s*$/i;
  function parseSong(text) {
    const lines = [], meta = {};
    for (const raw of toChordPro(text).split('\n')) {
      const d = DIR.exec(raw);
      if (d) {
        const k = d[1].toLowerCase(), v = d[2] || '';
        if (k === 'title' || k === 't') meta.title = v;
        else if (['artist', 'subtitle', 'st', 'composer'].includes(k)) meta.artist ||= v;
        else if (k === 'key') meta.key = v;
        else if (['comment', 'c', 'ci', 'comment_italic'].includes(k)) lines.push({ type: 'section', text: v });
        else if (/^(soc|start_of_chorus)$/.test(k)) lines.push({ type: 'section', text: v || 'Chorus' });
        else if (/^(sov|start_of_verse)$/.test(k)) lines.push({ type: 'section', text: v || 'Verse' });
        else if (/^(sob|start_of_bridge)$/.test(k)) lines.push({ type: 'section', text: v || 'Bridge' });
        continue;
      }
      if (/^\s*#/.test(raw)) continue;
      if (!raw.trim()) { lines.push({ type: 'blank' }); continue; }
      const sec = sectionOf(raw);
      if (sec) { lines.push({ type: 'section', text: sec }); continue; }
      const segs = [{ chord: '', text: '' }];
      raw.split(/(\[[^\]]*\])/).forEach(p => {
        const c = /^\[(.*)\]$/.exec(p)?.[1].trim();
        if (c && parseChord(c)) segs.push({ chord: c, text: '' });
        else segs.at(-1).text += p;
      });
      if (!segs[0].text) segs.shift();
      lines.push({ type: 'line', segs });
    }
    const chords = lines.flatMap(l => l.segs || []).map(s => s.chord).filter(Boolean);
    return { lines, meta, chords };
  }

  const pretty = s => s.replace(/#/g, '♯').replace(/(^|[A-G/(\d+a-z])b(?=\d|$|[^a-z])/g, '$1♭').replace(/([A-G])b/g, '$1♭');
  return { parseChord, parseKey, keyName, detectKey, makeTransposer, toChordPro, parseSong, pretty, sig, nameF, pcF, mod };
})();
if (typeof module !== 'undefined') module.exports = Chords;
