// منطق مستقل از صفحه: تاریخ، مرور، شماره‌گذاری، ادغام و ذخیره‌سازی
const STEPS = [2, 7, 21, 60, 180, 365]; // فاصله‌ها به روز

const ymd = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const addDays = (n, from = new Date()) => { const d = new Date(from); d.setDate(d.getDate() + n); return ymd(d); };
const faDate = v => new Intl.DateTimeFormat('fa-IR-u-ca-persian', { year: 'numeric', month: 'long', day: 'numeric' })
  .format(new Date(v.length === 10 ? v + 'T12:00:00' : v));

function review(note, remembered) {
  const stage = remembered ? Math.min(note.stage + 1, STEPS.length - 1) : 0;
  return { ...note, stage, due: addDays(STEPS[stage]), reviewedAt: new Date().toISOString() };
}

const topicKey = n => n.cat + ' ← ' + n.sub;

// شماره‌ها در هر موضوع یکتا می‌مانند؛ اگر دو دستگاه شماره یکسان داده باشند، نکته جدیدتر شماره بعدی را می‌گیرد
function renumber(notes) {
  const used = {}, max = {};
  for (const n of notes) max[topicKey(n)] = Math.max(max[topicKey(n)] || 0, n.num || 0);
  for (const n of [...notes].sort((a, b) => (a.created + a.id).localeCompare(b.created + b.id))) {
    const k = topicKey(n);
    used[k] ||= new Set();
    if (!n.num || used[k].has(n.num)) n.num = ++max[k];
    used[k].add(n.num);
  }
  return notes;
}

// متن و وضعیت مرور جداگانه ادغام می‌شوند تا هیچ‌کدام دیگری را پاک نکند
function merge(a, b) {
  const map = new Map(a.map(n => [n.id, n]));
  for (const n of b) {
    const o = map.get(n.id);
    if (!o) { map.set(n.id, n); continue; }
    const content = (n.updated || '') > (o.updated || '') ? n : o;
    const rev = (n.reviewedAt || '') > (o.reviewedAt || '') ? n : o;
    map.set(n.id, { ...content, stage: rev.stage, due: rev.due, reviewedAt: rev.reviewedAt });
  }
  return renumber([...map.values()].map(n => ({ ...n })));
}

const normalize = s => String(s).toLowerCase()
  .replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/[أإآ]/g, 'ا')
  .replace(/[۰-۹]/g, c => c.charCodeAt(0) - 1776).replace(/[٠-٩]/g, c => c.charCodeAt(0) - 1632)
  .replace(/\u200c/g, ' ').replace(/\s+/g, ' ').trim();

// IndexedDB: دو مخزن برای نکته‌ها و عکس‌ها
let dbPromise;
function db() {
  return dbPromise ||= new Promise((ok, no) => {
    const r = indexedDB.open('daneshname', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('notes', { keyPath: 'id' }); r.result.createObjectStore('images'); };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
}
async function idb(store, mode, fn) {
  const d = await db();
  return new Promise((ok, no) => {
    const t = d.transaction(store, mode), req = fn(t.objectStore(store));
    t.oncomplete = () => ok(req && req.result);
    t.onerror = t.onabort = () => no(t.error);
  });
}
const allNotes = () => idb('notes', 'readonly', s => s.getAll());
const putNotes = list => idb('notes', 'readwrite', s => { list.forEach(n => s.put(n)); });
const getImage = id => idb('images', 'readonly', s => s.get(id));
const putImage = (id, data) => idb('images', 'readwrite', s => s.put(data, id));

// همگام‌سازی با مخزن خصوصی گیت‌هاب
const b64 = str => { const u = new TextEncoder().encode(str); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };

async function gh(cfg, path, opts = {}) {
  return fetch(`https://api.github.com/repos/${cfg.repo}${path}`, {
    cache: 'no-store', ...opts,
    headers: { Authorization: 'Bearer ' + cfg.token, Accept: 'application/vnd.github+json', ...opts.headers }
  });
}
const fail = r => { throw new Error(r.status === 401 ? 'کلید دسترسی نادرست یا منقضی است' : r.status === 403 ? 'دسترسی نوشتن ندارید یا سقف درخواست پر شده' : 'خطای گیت‌هاب ' + r.status); };
const RAW = { headers: { Accept: 'application/vnd.github.raw+json' } };

async function syncGitHub(cfg) {
  const info = await gh(cfg, '');
  if (!info.ok) info.status === 404 ? (() => { throw new Error('مخزن پیدا نشد؛ نام و دسترسی کلید را بررسی کنید'); })() : fail(info);
  if (!(await info.json()).private) throw new Error('این مخزن عمومی است؛ برای نکته‌ها مخزن خصوصی بسازید');

  for (let attempt = 0; attempt < 3; attempt++) {
    const meta = await gh(cfg, '/contents/notes.json');
    let remote = [], sha;
    if (meta.ok) {
      sha = (await meta.json()).sha;
      const blob = await gh(cfg, '/git/blobs/' + sha, RAW);
      if (!blob.ok) fail(blob);
      remote = await blob.json();
    } else if (meta.status !== 404) fail(meta);

    const merged = merge(await allNotes(), remote);
    const ids = [...new Set(merged.filter(n => !n.deleted).flatMap(n => n.images))];
    const uploaded = new Set(remote.flatMap(n => n.deleted ? [] : n.images));
    for (const id of ids) {
      const local = await getImage(id);
      if (local && !uploaded.has(id)) {
        const r = await gh(cfg, `/contents/images/${id}.txt`, { method: 'PUT', body: JSON.stringify({ message: 'عکس', content: b64(local) }) });
        if (!r.ok && r.status !== 422) fail(r); // 422 یعنی قبلاً بارگذاری شده
      } else if (!local) {
        const r = await gh(cfg, `/contents/images/${id}.txt`, RAW);
        if (r.ok) await putImage(id, await r.text()); else if (r.status !== 404) fail(r);
      }
    }
    await putNotes(merged);
    const json = JSON.stringify(merged);
    if (json === JSON.stringify(remote)) return;
    const put = await gh(cfg, '/contents/notes.json', { method: 'PUT', body: JSON.stringify({ message: 'همگام‌سازی', content: b64(json), sha }) });
    if (put.ok) return;
    if (put.status !== 409 && put.status !== 422) fail(put);
  }
  throw new Error('تداخل همزمان؛ دوباره تلاش کنید');
}
