// MusicXML -> song text with [chords]. Reads the staff voice carrying the lyrics, and the chord symbols.
const MusicXML = (() => {
  const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  const dec = s => s.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (m, e) =>
    e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENT[e] ?? m);
  function parse(xml) {
    const root = { n: '', a: {}, c: [], t: '' }, st = [root];
    xml = xml.replace(/<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!DOCTYPE[^>[]*(\[[\s\S]*?\])?[^>]*>/g, '');
    for (const m of xml.matchAll(/<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|<!\[CDATA\[([\s\S]*?)\]\]>|([^<]+)/g)) {
      const top = st.at(-1);
      if (m[2]) {
        if (m[1]) { if (st.length > 1) st.pop(); continue; }
        const el = { n: m[2], a: {}, c: [], t: '' };
        for (const x of m[3].matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) el.a[x[1]] = dec(x[2] ?? x[3]);
        top.c.push(el); if (!m[4]) st.push(el);
      } else top.t += m[5] ?? dec(m[6] || '');
    }
    return root;
  }
  const kids = (e, n) => e ? e.c.filter(x => x.n === n) : [];
  const kid = (e, n) => e?.c.find(x => x.n === n);
  const txt = (e, ...p) => { for (const n of p) e = kid(e, n); return e ? e.t.trim() : ''; };
  const all = (e, n, o = []) => { for (const x of e.c) { if (x.n === n) o.push(x); all(x, n, o); } return o; };

  const KIND = { major: '', minor: 'm', augmented: 'aug', diminished: 'dim', dominant: '7', 'major-seventh': 'maj7', 'minor-seventh': 'm7',
    'diminished-seventh': 'dim7', 'augmented-seventh': 'aug7', 'half-diminished': 'm7b5', 'major-minor': 'm(maj7)', 'major-sixth': '6', 'minor-sixth': 'm6',
    'dominant-ninth': '9', 'major-ninth': 'maj9', 'minor-ninth': 'm9', 'dominant-11th': '11', 'major-11th': 'maj11', 'minor-11th': 'm11',
    'dominant-13th': '13', 'major-13th': 'maj13', 'minor-13th': 'm13', 'suspended-second': 'sus2', 'suspended-fourth': 'sus4', power: '5' };
  const acc = a => { a = Math.round(+a || 0); return (a > 0 ? '#' : 'b').repeat(Math.abs(a)); };
  function chordOf(h) {
    const r = kid(h, 'root'); if (!r) return null;
    const kind = txt(h, 'kind'); if (kind === 'none') return null;
    let s = txt(r, 'root-step') + acc(txt(r, 'root-alter')) + (KIND[kind] ?? '');
    for (const d of kids(h, 'degree')) {
      const v = acc(txt(d, 'degree-alter')) + txt(d, 'degree-value'), t = txt(d, 'degree-type');
      s += t === 'subtract' ? `(no${txt(d, 'degree-value')})` : t === 'alter' ? `(${v})` : /^[#b]/.test(v) ? `(${v})` : `add${v}`;
    }
    const b = kid(h, 'bass');
    return s + (b ? '/' + txt(b, 'bass-step') + acc(txt(b, 'bass-alter')) : '');
  }

  // notes: [{ t, dur, ly: [{ v: verse, s: syllable, syl }] }], harm: [{ t, c }] -> one text block per verse
  function layout(notes, harm) {
    notes.sort((a, b) => a.t - b.t);
    harm.sort((a, b) => a.t - b.t);
    notes.forEach((n, i) => {
      const next = notes[i + 1]?.t ?? Infinity;
      const mine = harm.filter(h => (h.t >= n.t - 1e-6 || i === 0) && h.t < next - 1e-6);
      n.on = mine.filter(h => h.t <= n.t + 1e-6).map(h => `[${h.c}]`).join('');
      n.after = mine.filter(h => h.t > n.t + 1e-6).map(h => `[${h.c}]`).join('');
    });

    // Lines: a new line starts where every verse begins a word and nearly all begin it with a capital.
    const wordEnd = l => l.syl === 'single' || l.syl === 'end';
    const many = new Set(notes.flatMap(n => n.ly.map(l => l.v))).size > 1;
    const blocks = [];
    for (const n of notes) {
      const multi = !many || n.ly.length > 1;
      if (!blocks.length || blocks.at(-1).multi !== multi) blocks.push({ multi, notes: [] });
      blocks.at(-1).notes.push(n);
    }
    // a stray syllable or two sung by one verse only is not a refrain
    for (let i = blocks.length - 1; i >= 0; i--) if (!blocks[i].multi && blocks[i].notes.length < 5 && blocks.length > 1) {
      const to = blocks[i - 1] || blocks[i + 1];
      if (blocks[i - 1]) to.notes.push(...blocks[i].notes); else to.notes.unshift(...blocks[i].notes);
      blocks.splice(i, 1);
      if (blocks[i] && blocks[i - 1]) { blocks[i - 1].notes.push(...blocks[i].notes); blocks.splice(i, 1); }
    }
    const out = [];
    for (const b of blocks) {
      let count = 0;
      b.notes.forEach((n, i) => {
        count++;
        const nx = b.notes[i + 1]; if (!nx) return;
        const caps = nx.ly.filter(l => /^[^\p{L}]*\p{Lu}/u.test(l.s) && !/^(Lord|God|Christ|Je|Sav|Fa|Spir|Mar|Zi|I$|O$)/.test(l.s)).length / nx.ly.length;
        const punct = n.ly.filter(l => /[,.;:!?]["'”’)]*$/.test(l.s)).length / n.ly.length;
        const ends = n.ly.every(wordEnd);
        n.br = ends && ((count >= 4 && caps >= .75 && (nx.ly.length > 1 || punct)) || (count >= 6 && caps >= .5 && nx.ly.length > 1) || (count >= 7 && punct >= .6) || (count >= 12 && punct > 0) || count >= 18);
        if (n.br) count = 0;
      });
      const vs = [...new Set(b.notes.flatMap(n => n.ly.map(l => l.v)))].sort((x, y) => x - y);
      for (const v of vs) {
        let s = '';
        for (const n of b.notes) {
          const l = n.ly.find(x => x.v === v);
          s += n.on + (l ? l.s : '') + n.after + (l && wordEnd(l) ? ' ' : '') + (n.br ? '\n' : '');
        }
        const label = !b.multi ? 'Refrain' : vs.length > 1 ? 'Verse ' + v : '';
        out.push((label ? `[${label}]\n` : '') + s.replace(/ +\n/g, '\n').trim());
      }
    }
    return out;
  }

  function convert(xml, fileName = '') {
    const score = kid(parse(xml), 'score-partwise');
    if (!score) throw new Error('This is not a partwise MusicXML score.');
    let key = null, harm = [];
    const voices = new Map();
    kids(score, 'part').forEach((part, pi) => {
      let t = 0, div = 1; const hs = [];
      for (const me of kids(part, 'measure')) {
        const start = t; let end = t;
        for (const e of me.c) {
          const dur = (+txt(e, 'duration') || 0) / div;
          if (e.n === 'attributes') {
            div = +txt(e, 'divisions') || div;
            const k = kid(e, 'key'); if (k && !key) key = { fifths: +txt(k, 'fifths') || 0, mode: txt(k, 'mode') };
          } else if (e.n === 'backup') t = Math.max(start, t - dur);
          else if (e.n === 'forward') t += dur;
          else if (e.n === 'harmony') { const c = chordOf(e); if (c) hs.push({ t: t + (+txt(e, 'offset') || 0) / div, c }); }
          else if (e.n === 'note' && !kid(e, 'chord') && !kid(e, 'grace')) {
            const id = [pi, txt(e, 'staff'), txt(e, 'voice')].join('/');
            const ly = kids(e, 'lyric').map(l => {
              const syl = kids(l, 'syllabic');
              return { v: l.a.number || '1', s: kids(l, 'text').map(x => x.t).join('‿').replace(/[\u00f8\uE551]/g, '‿').trim(), syl: syl.at(-1)?.t.trim() || 'single' };
            }).filter(l => l.s);
            if (ly.length) { if (!voices.has(id)) voices.set(id, []); voices.get(id).push({ t, dur, ly }); }
            t += dur;
          }
          end = Math.max(end, t);
        }
        t = end;
      }
      if (hs.length > harm.length) harm = hs;
    });
    const notes = [...voices.values()].sort((a, b) => b.length - a.length)[0];
    if (!notes) throw new Error('No lyrics were found in this score.');
    const out = layout(notes, harm);
    const names = ['Cb', 'Gb', 'Db', 'Ab', 'Eb', 'Bb', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F#', 'C#', 'G#', 'D#', 'A#'];
    let keyTxt = '';
    if (key && names[key.fifths + 7]) {
      const rel = names[key.fifths + 10], last = harm.at(-1)?.c.split('/')[0] || '';
      const minor = key.mode === 'minor' || (!key.mode && (last === rel + 'm' || (last === rel && harm[0]?.c.split('/')[0] === rel + 'm')));
      const tonic = /^[A-G][#b]?m(?!a)/.exec(last)?.[0];
      keyTxt = minor ? rel + 'm' : !key.mode && tonic && harm[0].c.startsWith(tonic) ? tonic : names[key.fifths + 7]; // also modal tunes, e.g. Dorian
    }
    const credit = all(score, 'credit-words')[0]?.t.trim();
    const title = txt(score, 'work', 'work-title') || txt(score, 'movement-title') || credit || fileName.replace(/\.[^.]+$/, '');
    const artist = all(score, 'creator').find(c => c.a.type === 'composer')?.t.trim() || '';
    return { title, artist, key: keyTxt, text: out.join('\n\n'), hasChords: harm.length > 0 };
  }

  // .mxl is a zip: find the score inside and inflate it.
  async function unzip(buf) {
    const v = new DataView(buf), u8 = new Uint8Array(buf);
    let e = buf.byteLength - 22; while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw new Error('This .mxl file could not be opened.');
    let p = v.getUint32(e + 16, true), hit = null;
    for (let i = v.getUint16(e + 10, true); i > 0; i--) {
      const nl = v.getUint16(p + 28, true), name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nl));
      if (!hit && !name.startsWith('META-INF') && /\.(musicxml|xml)$/i.test(name)) hit = { m: v.getUint16(p + 10, true), size: v.getUint32(p + 20, true), at: v.getUint32(p + 42, true) };
      p += 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
    }
    if (!hit) throw new Error('No score was found inside this .mxl file.');
    const s = hit.at + 30 + v.getUint16(hit.at + 26, true) + v.getUint16(hit.at + 28, true), data = u8.slice(s, s + hit.size);
    return hit.m === 0 ? new TextDecoder().decode(data)
      : new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
  }
  return { convert, unzip, layout, parse, kids, kid, txt };
})();
if (typeof module !== 'undefined') module.exports = MusicXML;
