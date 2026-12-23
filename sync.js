// Keeps the songbook the same on several devices through an account on the songbook server (server/).
// Each song carries m (when its words last changed) and k (when its key last changed); deletions are
// remembered in "gone". The newest change wins, so devices can be offline and catch up later.
const Sync = (() => {
  const SERVER = typeof location !== 'undefined' && location.hostname === 'localhost' ? 'http://localhost:8787' : 'https://frnathant-songbook.fly.dev';
  const content = s => JSON.stringify([s.title, s.artist || '', s.key || '', s.text, s.tune || '', s.from || '']);
  const newer = (a, b) => Math.max(a || 0, b || 0);

  // Compare with the last saved state and time-stamp whatever changed since.
  const snapshot = db => new Map(db.songs.map(s => [s.id, { c: content(s), shift: s.shift || 0, m: s.m || 0, k: s.k || 0 }]));
  function stamp(db, snap, now = Date.now()) {
    db.gone ||= {};
    const here = new Set();
    for (const s of db.songs) {
      const o = snap.get(s.id); here.add(s.id);
      s.m = o && o.c === content(s) ? o.m : Math.max(now, (o?.m || 0) + 1, (db.gone[s.id] || 0) + 1);
      s.k = o && o.shift === (s.shift || 0) ? o.k : o || s.shift ? Math.max(now, (o?.k || 0) + 1) : 0;
      delete db.gone[s.id];
    }
    for (const id of snap.keys()) if (!here.has(id)) db.gone[id] = Math.max(now, snap.get(id).m + 1);
    return snapshot(db);
  }

  function merge(a, b, starters = [], now = Date.now()) {
    const A = new Map(a.songs.map(s => [s.id, s])), B = new Map(b.songs.map(s => [s.id, s]));
    const start = new Map(starters.map(s => [s.id, content(s)])), gone = { ...(a.gone || {}) }, songs = [], alias = {};
    for (const [id, t] of Object.entries(b.gone || {})) gone[id] = newer(gone[id], t);
    for (const id of new Set([...A.keys(), ...B.keys()])) {
      const x = A.get(id), y = B.get(id); let s;
      if (!x || !y) s = { ...(x || y) };
      else {
        const same = content(x) === content(y), mx = x.m || 0, my = y.m || 0;
        let win = mx > my ? x : y;
        if (!same && mx === my) {
          // both changed before syncing existed: an untouched starter song gives way, otherwise keep both
          if (start.get(id) === content(y)) win = x;
          else if (start.get(id) !== content(x)) songs.push({ ...x, id: id + '-' + now.toString(36), title: x.title + ' (other copy)', m: now });
        }
        const kx = x.k || 0, ky = y.k || 0, key = kx > ky || (kx === ky && !y.shift) ? x : y;
        s = { ...win, m: newer(mx, my) + (!same && mx === my && win === x ? 1 : 0), shift: key.shift || 0, k: newer(kx, ky) };
      }
      if ((gone[id] || 0) > (s.m || 0)) continue;
      delete gone[id]; songs.push(s);
    }
    // the same song added separately on two devices becomes one
    const seen = new Map(), out = [];
    for (const s of songs.sort((p, q) => p.id < q.id ? -1 : 1)) {
      const first = seen.get(content(s));
      if (!first) { seen.set(content(s), s); out.push(s); continue; }
      if ((s.k || 0) > (first.k || 0)) { first.shift = s.shift; first.k = s.k; }
      alias[s.id] = first.id; gone[s.id] = Math.max(now, (s.m || 0) + 1);
    }
    return { songs: out, gone, alias };
  }

  // One fixed way to write the file, so "nothing changed" can be recognised.
  const canon = d => JSON.stringify({ v: 1,
    songs: [...d.songs].sort((p, q) => p.id < q.id ? -1 : 1).map(s => ({ id: s.id, title: s.title, artist: s.artist || '', key: s.key || '', tune: s.tune || '', from: s.from || '', shift: s.shift || 0, m: s.m || 0, k: s.k || 0, text: s.text })),
    gone: Object.fromEntries(Object.entries(d.gone || {}).sort((p, q) => p[0] < q[0] ? -1 : 1)) }, null, 1);
  function read(txt) {
    let d; try { d = JSON.parse(txt); } catch {}
    const num = x => Number.isFinite(x) ? x : 0;
    if (!d || d.v !== 1 || !Array.isArray(d.songs) || !d.songs.every(s => s && typeof s.id === 'string' && typeof s.title === 'string' && typeof s.text === 'string')) throw fail('Your synced songs could not be read, so nothing was changed.');
    return { songs: d.songs.map(s => ({ id: s.id, title: s.title, artist: String(s.artist || ''), key: String(s.key || ''), text: s.text, shift: num(s.shift) % 12, m: num(s.m), k: num(s.k), ...(s.tune ? { tune: String(s.tune) } : {}), ...(s.from ? { from: String(s.from) } : {}) })),
      gone: Object.fromEntries(Object.entries(d.gone && typeof d.gone === 'object' ? d.gone : {}).map(([i, t]) => [i, num(t)])) };
  }

  const fail = (msg, kind = 'error') => Object.assign(new Error(msg), { kind });

  // kind: offline, signin (sign in again), conflict (another device saved first), or the server's own code
  function client(token = '', go = (...a) => fetch(...a)) {
    async function call(method, path, body) {
      let r;
      try {
        r = await go(SERVER + path, { method, cache: 'no-store', body: body && JSON.stringify(body), signal: AbortSignal.timeout(45000),
          headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) } });
      } catch { throw fail('The songbook server cannot be reached. Your songs are safe on this device and will sync later.', 'offline'); }
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw fail(d.error || 'The server had a problem. Syncing will try again shortly.', d.code || 'error');
      return d;
    }
    return {
      post: (path, body = {}) => call('POST', path, body),
      async pull() { const r = await call('GET', '/songs'); return { data: r.data ? read(r.data) : null, version: r.version }; },
      push: (text, version) => call('PUT', '/songs', { version, data: text }),
    };
  }

  // get(): current songbook, apply(merged): store it. Repeats if another device wrote in between.
  async function run(api, get, apply, starters) {
    for (let i = 0; ; i++) {
      const { data, version } = await api.pull(), here = get();
      const next = merge(here, data || { songs: [], gone: {} }, starters), text = canon(next);
      if (text !== canon(here)) apply(next);
      if (data && canon(data) === text) return;
      try { await api.push(text, version); return; } catch (e) { if (e.kind !== 'conflict' || i >= 4) throw e.kind === 'conflict' ? fail('Another device is syncing. This will try again shortly.') : e; }
    }
  }
  return { snapshot, stamp, merge, canon, read, client, run };
})();
if (typeof module !== 'undefined') module.exports = Sync;
