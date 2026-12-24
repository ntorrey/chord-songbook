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
  // a chord row, cut into chords, bars, and notes such as "(riff 1)" or "x2"
  const tokens = l => [...l.matchAll(/\([^()]*\)|\S+/g)].map(m => {
    const s = m[0], chord = !!parseChord(s), note = !chord && /^\(.+\)$/.test(s) ? s.slice(1, -1).trim() : null;
    return { at: m.index, s, chord, note, fill: !chord && FILL.test(s) };
  });
  const isChordLine = l => { const t = tokens(l); return t.some(x => x.chord) && t.every(x => x.chord || x.fill || x.note); };
  // guitar tab: a string name, a bar, then mostly dashes; and the row of chords or counts right above it
  const isTab = l => /^\s*(?:[A-Ga-g][#b♯♭]?)?\s*[|:‖]/.test(l) && (l.match(/[-–—]/g) || []).length >= 4 && !/\p{L}{4}/u.test(l);
  const isTabHead = l => { const t = l.replace(/[()|]/g, ' ').trim().split(/\s+/); return !!t[0] && t.every(x => parseChord(x) || /^[\d+&e.]+$/.test(x)); };
  const LABEL = /^\[?\s*((?:verse|chorus|refrain|bridge|intro|outro|pre-?chorus|tag|coda|ending|interlude|instrumental|solo|antiphon|response|doxology|hook|riff|lick|fill|break|tab)\b[^\]]{0,30}?)\s*:?\s*\]?\s*:?$/i;
  const sectionOf = l => {
    const b = /^\s*\[([^\]]+)\]\s*:?\s*$/.exec(l);
    if (b && b[1][0] !== '*' && !parseChord(b[1].trim())) return b[1].trim();
    const m = LABEL.exec(l.trim());
    return m && !/[,.;!?]/.test(m[1]) ? m[1] : null;
  };
  const untab = l => { let o = ''; for (const c of l) o += c === '\t' ? ' '.repeat(8 - o.length % 8) : c; return o; };

  // A chord a letter or so off cannot be on a syllable of its own ("s[G]ong", "son[G]g"): move it to the
  // start of the word. Real mid-word places ("A[G]mazing") have a vowel on both sides and stay.
  function syllable(s, at) {
    const before = /[\p{L}'’]*$/u.exec(s.slice(0, at))[0], after = /^[\p{L}'’]*/u.exec(s.slice(at))[0];
    if (!before || !after) return at;
    const v = x => (x.normalize('NFD').match(/[aeiouy]+/gi) || []).length;
    return v(before) === 0 || (v(after) === 0 && v(before) === 1) || (before.length === 1 && s[at - 2] === '-') ? at - before.length : at;
  }

  // References to riffs are left out too: "(riff 1)", "Riff 1:", "riff 2" at the end of a chord row.
  // The word stays when it is part of the lyrics.
  function dropRiffs(L) {
    return L.flatMap(l => {
      if (!/riff/i.test(l)) return [l];
      if (/^[^\p{L}\d]*(?:(?:play|repeat|main|intro|outro|with|w\/)\s*)*riffs?\s*#?\d*[^\p{L}\d]*(?:x\s*\d+|\d+\s*x)?[^\p{L}\d]*$/iu.test(l)) return [];
      // blanks of the same length keep the chords over their words
      let s = l.replace(/\s*\[\*[^\]]*\briffs?\b[^\]]*\]/gi, '').replace(/\([^()]*\briffs?\b[^()]*\)/gi, m => ' '.repeat(m.length));
      const bare = s.replace(/\briffs?\s*#?\d*(?=\s|$)/gi, m => ' '.repeat(m.length));
      if (isChordLine(bare)) s = bare;
      return s.trim() ? [s.trimEnd()] : [];
    });
  }

  // Guitar tab is left out of songs, with the chord row above it and a heading that would be left empty.
  function dropTab(L) {
    const out = [], headFor = l => isTabHead(l) && !sectionOf(l);
    for (let i = 0; i < L.length; i++) {
      let j = i;
      if (/^\s*\{\s*(sot|start_of_tab)\b/i.test(L[i])) {
        while (j < L.length && !/^\s*\{\s*(eot|end_of_tab)\b/i.test(L[j])) j++;
        j = j < L.length ? j + 1 : i + 1; // never closed: drop only the marker
      } else while (j < L.length && (isTab(L[j]) || (L[j + 1] && isTab(L[j + 1]) && headFor(L[j])))) j++;
      if (j === i) { out.push(L[i]); continue; }
      const next = L.slice(j).find(l => l.trim());
      let h = out.length - 1; while (h >= 0 && !out[h].trim()) h--;
      const name = h >= 0 && sectionOf(out[h]);
      if (name && (/^(riff|lick|fill|tab|solo)\b/i.test(name) || !next || sectionOf(next))) out.length = h;
      if (!out.length || !out.at(-1).trim()) while (j < L.length && !L[j].trim()) j++;
      i = j - 1;
    }
    return out;
  }

  // "Chords above the words" -> "[G]chords in[C]side the words". Leaves ChordPro alone.
  // Notes become [*riff 1], as ChordPro has them.
  function toChordPro(text) {
    const L = dropTab(dropRiffs(text.replace(/\r\n?/g, '\n').replace(/[\u00a0\u2007\u202f]/g, ' ').replace(/[\u200b\ufeff]/g, '').split('\n').map(untab).map(l => l.trimEnd()).filter(l => !/^\s*```\w*$/.test(l))));
    const out = [];
    for (let i = 0; i < L.length; i++) {
      if (!isChordLine(L[i]) || L[i].includes('[')) { out.push(L[i]); continue; }
      const toks = tokens(L[i]), nxt = L[i + 1];
      const words = nxt && nxt.trim() && !isChordLine(nxt) && !isTab(nxt) && !sectionOf(nxt) && !/^\s*[{[]/.test(nxt) && !/\[[A-G*][^\]]*\]/.test(nxt);
      if (!words) { out.push(toks.map(t => t.chord ? `[${t.s}]` : t.note ? `[*${t.note}]` : t.s).join(' ')); continue; }
      const put = toks.filter(t => t.chord || t.note || /[a-z\d]/i.test(t.s));
      let s = nxt.padEnd(Math.max(nxt.length, put.at(-1).at)), r = '', p = 0;
      put.forEach((t, k) => {
        // a chord over the space before a word belongs to that word
        let at = t.at;
        if (s.slice(0, at).trim() && s[at] === ' ' && /\S/.test(s[at + 1] || '') && (put[k + 1]?.at ?? Infinity) > at + 1) at++;
        if (t.chord) at = Math.max(p, syllable(s, at));
        r += s.slice(p, at) + (t.chord ? `[${t.s}]` : `[*${t.note || t.s}]`); p = at;
      });
      out.push((r + s.slice(p)).replace(/ {2,}/g, ' ')); i++;
    }
    return out.join('\n').replace(/\n{3,}/g, '\n\n').replace(/^\n+|\s+$/g, '');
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
        else if (c && /^\*./.test(c)) segs.push({ chord: '', note: c.slice(1).trim(), text: '' });
        else segs.at(-1).text += p;
      });
      if (!segs[0].text && segs.length > 1) segs.shift();
      lines.push({ type: 'line', segs });
    }
    const chords = lines.flatMap(l => l.segs || []).map(s => s.chord).filter(Boolean);
    return { lines, meta, chords };
  }

  // the same song text with its chords (and any key line) rewritten by a transposer
  const rewrite = (text, t) => toChordPro(text)
    .replace(/\[([^\]\n]+)\]/g, (m, c) => parseChord(c.trim()) ? `[${t.chord(c.trim())}]` : m)
    .replace(/^(\s*\{\s*key\s*:\s*)[^}\n]*\}/gim, (m, a) => a + keyName(t.key) + '}');

  const pretty = s => s.replace(/#/g, '♯').replace(/(^|[A-G/(\d+a-z])b(?=\d|$|[^a-z])/g, '$1♭').replace(/([A-G])b/g, '$1♭');
  return { parseChord, parseKey, keyName, detectKey, makeTransposer, toChordPro, parseSong, rewrite, pretty, sig, nameF, pcF, mod };
})();
if (typeof module !== 'undefined') module.exports = Chords;
