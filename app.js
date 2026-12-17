const $ = (s, el = document) => el.querySelector(s);
const view = $('#view');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const fa = n => Number(n).toLocaleString('fa-IR', { useGrouping: false });
const store = {
  get: k => { try { return JSON.parse(localStorage.getItem('dn_' + k)); } catch { return null; } },
  set: (k, v) => localStorage.setItem('dn_' + k, JSON.stringify(v))
};
let notes = [], page = 'review', editing = null;
const shown = new Set();
const heading = n => n.title || n.text.split(/\s+/).slice(0, 4).join(' ') + ' …';

const live = () => notes.filter(n => !n.deleted);
const byTopic = list => [...list].sort((a, b) => a.cat.localeCompare(b.cat, 'fa') || a.sub.localeCompare(b.sub, 'fa') || a.num - b.num);
const dueNotes = () => byTopic(live().filter(n => n.due <= ymd()));
const uniq = a => [...new Set(a.filter(Boolean))].sort((x, y) => x.localeCompare(y, 'fa'));

async function reload() {
  notes = await allNotes();
  const d = dueNotes().length;
  $('#due').textContent = d ? fa(d) : '';
}

function noteHTML(n, actions = '') {
  return `<article class="card">
    <div class="meta">${esc(topicKey(n))} · نکته ${fa(n.num)} · ${faDate(n.created)}</div>
    ${n.title ? `<b>${esc(n.title)}</b>` : ''}
    <div class="text">${esc(n.text)}</div>
    ${n.table ? `<div class="scroll"><table>${n.table.map(r => `<tr>${r.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</table></div>` : ''}
    ${n.images.map(id => `<img data-img="${esc(id)}" alt="عکس نکته">`).join('')}
    ${n.source ? `<div class="meta">منبع: ${esc(n.source)}</div>` : ''}
    ${n.tags.length ? `<div class="meta">${n.tags.map(t => '#' + esc(t)).join(' ')}</div>` : ''}
    ${actions}
  </article>`;
}
const fillImages = () => Promise.all([...view.querySelectorAll('img[data-img]')].map(async el => {
  const data = await getImage(el.dataset.img);
  if (data) { el.src = data; await el.decode().catch(() => {}); } else el.alt = 'عکس هنوز همگام نشده';
}));

const pages = {
  review() {
    const list = dueNotes();
    view.innerHTML = list.length
      ? `<p>${fa(list.length)} نکته برای مرور. اول به یاد بیاورید، بعد جواب بدهید.</p>` + list.map(n => shown.has(n.id) ? noteHTML(n,
          `<div class="row"><button class="primary" data-yes="${n.id}">یادم بود</button><button class="danger" data-no="${n.id}">یادم نبود</button></div>`)
          : `<article class="card"><div class="meta">${esc(topicKey(n))} · نکته ${fa(n.num)}</div><b>${esc(heading(n))}</b><div class="row"><button data-show="${n.id}">نمایش نکته</button></div></article>`).join('')
      : `<div class="card">امروز مروری ندارید. ${live().length ? '' : 'اولین نکته را از «نکته جدید» بنویسید.'}</div>`;
    fillImages();
  },

  add() {
    const n = notes.find(x => x.id === editing);
    const last = store.get('last') || { cat: 'عمرانی', sub: '' };
    const images = n ? [...n.images] : [];
    let table = n?.table ? n.table.map(r => [...r]) : null;
    const opts = a => a.map(v => `<option value="${esc(v)}">`).join('');
    view.innerHTML = `<h2>${n ? 'ویرایش نکته ' + fa(n.num) : 'نکته جدید'}</h2>
    <form id="form">
      <label>موضوع اصلی (انتخاب کنید یا بنویسید)<input name="cat" list="cats" required value="${esc(n?.cat ?? last.cat)}"></label>
      <label>زیرموضوع (مثلاً بتن، فولاد)<input name="sub" list="subs" required value="${esc(n?.sub ?? last.sub)}"></label>
      <datalist id="cats">${opts(uniq(['عمرانی', ...live().map(x => x.cat)]))}</datalist>
      <datalist id="subs">${opts(uniq(['بتن', 'فولاد', 'ژئوتکنیک', 'اجرا', ...live().map(x => x.sub)]))}</datalist>
      <label>عنوان یا پرسش (اختیاری؛ در مرور فقط همین را می‌بینید)<input name="title" value="${esc(n?.title)}"></label>
      <label>متن نکته<textarea name="text" rows="6" required>${esc(n?.text)}</textarea></label>
      <label>منبع (کتاب و صفحه، آیین‌نامه، کارگاه)<input name="source" value="${esc(n?.source)}"></label>
      <label>برچسب‌ها (با ویرگول جدا کنید)<input name="tags" value="${esc(n?.tags.join('، '))}"></label>
      <label>عکس<input type="file" id="files" accept="image/*" multiple></label>
      <div class="thumbs" id="thumbs"></div>
      <div id="tbl"></div>
      <div class="row"><button class="primary" id="save">ذخیره</button>${n ? '<button type="button" id="cancel">انصراف</button>' : ''}</div>
    </form>`;

    const drawThumbs = async () => {
      $('#thumbs').innerHTML = images.map((id, i) => `<div><img data-img="${id}" alt=""><button type="button" data-rm="${i}">حذف</button></div>`).join('');
      await fillImages();
    };
    const drawTable = () => {
      $('#tbl').innerHTML = !table ? '<div class="row"><button type="button" data-t="new">افزودن جدول</button></div>'
        : `<div class="scroll"><table>${table.map((r, i) => `<tr>${r.map((c, j) => `<td><input data-c="${i},${j}" value="${esc(c)}"></td>`).join('')}</tr>`).join('')}</table></div>
          <div class="row"><button type="button" data-t="row">+ سطر</button><button type="button" data-t="col">+ ستون</button><button type="button" data-t="delrow">− سطر</button><button type="button" data-t="delcol">− ستون</button><button type="button" class="danger" data-t="del">حذف جدول</button></div>`;
    };
    drawThumbs(); drawTable();

    $('#thumbs').onclick = e => { if (e.target.dataset.rm) { images.splice(+e.target.dataset.rm, 1); drawThumbs(); } };
    $('#tbl').oninput = e => { const [i, j] = e.target.dataset.c.split(','); table[i][j] = e.target.value; };
    $('#tbl').onclick = e => {
      const t = e.target.dataset.t;
      if (!t) return;
      if (t === 'new') table = [['', ''], ['', '']];
      if (t === 'row') table.push(table[0].map(() => ''));
      if (t === 'col') table.forEach(r => r.push(''));
      if (t === 'delrow' && table.length > 1) table.pop();
      if (t === 'delcol' && table[0].length > 1) table.forEach(r => r.pop());
      if (t === 'del') table = null;
      drawTable();
    };
    $('#files').onchange = async e => {
      $('#save').disabled = true;
      for (const f of e.target.files) {
        try { const id = crypto.randomUUID(); await putImage(id, await shrink(f)); images.push(id); }
        catch { alert('این عکس خوانده نشد: ' + f.name); }
      }
      e.target.value = '';
      await drawThumbs();
      $('#save').disabled = false;
    };
    if (n) $('#cancel').onclick = () => go('list');
    $('#form').onsubmit = async e => {
      e.preventDefault();
      $('#save').disabled = true;
      const f = Object.fromEntries(new FormData(e.target));
      const cat = f.cat.trim(), sub = f.sub.trim(), text = f.text.trim();
      if (!cat || !sub || !text) { $('#save').disabled = false; return alert('موضوع، زیرموضوع و متن لازم است'); }
      const now = new Date().toISOString();
      const moved = n && (n.cat !== cat || n.sub !== sub);
      const note = {
        ...(n || { id: crypto.randomUUID(), created: now, stage: 0, due: addDays(STEPS[0]), reviewedAt: '' }),
        cat, sub, text, title: f.title.trim(), source: f.source.trim(),
        tags: f.tags.split(/[,،]/).map(s => s.trim()).filter(Boolean),
        images, table: table?.some(r => r.some(c => c.trim())) ? table.filter(r => r.some(c => c.trim())) : null, updated: now
      };
      if (!n || moved) note.num = 1 + Math.max(0, ...notes.filter(x => x.id !== note.id && topicKey(x) === topicKey(note)).map(x => x.num));
      await putNotes([note]);
      store.set('last', { cat, sub });
      editing = null;
      await reload();
      go(n ? 'list' : 'add');
      flash(`نکته ${fa(note.num)} ذخیره شد`);
      autoSync();
    };
  },

  list() {
    view.innerHTML = `<input id="q" type="search" placeholder="جستجو در متن، موضوع، منبع، برچسب و جدول"><div id="res"></div>`;
    const draw = () => {
      const words = normalize($('#q').value).split(' ');
      const found = byTopic(live()).filter(n => {
        const hay = normalize([n.cat, n.sub, n.title || '', n.text, n.source, ...n.tags, ...(n.table || []).flat()].join(' '));
        return words.every(w => hay.includes(w));
      });
      $('#res').innerHTML = `<p class="meta">${fa(found.length)} نکته</p>` + found.map(n => noteHTML(n,
        `<div class="meta">مرور بعدی: ${faDate(n.due)}</div><div class="row"><button data-edit="${n.id}">ویرایش</button><button class="danger" data-del="${n.id}">حذف</button></div>`)).join('');
      fillImages();
    };
    $('#q').oninput = draw;
    draw();
  },

  pdf() {
    view.innerHTML = `<div class="noprint card">
      <label>کدام موضوع؟<select id="pick"><option value="">همه نکته‌ها</option>${uniq(live().flatMap(n => [n.cat, topicKey(n)])).map(v => `<option>${esc(v)}</option>`).join('')}</select></label>
      <div class="row"><button class="primary" id="print">ساخت PDF</button></div>
      <div class="meta">در پنجره چاپ، «ذخیره به‌صورت PDF» را انتخاب کنید.</div></div><div id="book"></div>`;
    let ready;
    const draw = () => {
      const p = $('#pick').value;
      const list = byTopic(live().filter(n => !p || n.cat === p || topicKey(n) === p));
      const topics = [...new Set(list.map(topicKey))];
      $('#book').innerHTML = `<section class="cover"><h1>دانشنامه مهندسی من</h1><p>${esc(p || 'همه موضوعات')}<br>${faDate(ymd())}<br>${fa(list.length)} نکته</p></section>
        <section class="toc card"><h2>فهرست</h2>${topics.map((t, i) => `<div><a href="#t${i}">${esc(t)} (${fa(list.filter(n => topicKey(n) === t).length)} نکته)</a></div>`).join('')}</section>` +
        topics.map((t, i) => `<h2 id="t${i}">${esc(t)}</h2>` + list.filter(n => topicKey(n) === t).map(n => noteHTML(n)).join('')).join('');
      ready = fillImages();
    };
    $('#pick').onchange = draw;
    $('#print').onclick = async () => { await ready; window.print(); };
    draw();
  },

  settings() {
    const c = store.get('sync') || { repo: '', token: '' };
    view.innerHTML = `<div class="card"><h2>همگام‌سازی گیت‌هاب</h2>
      <label>مخزن خصوصی (نام‌کاربری/نام‌مخزن)<input id="repo" dir="ltr" value="${esc(c.repo)}"></label>
      <label>کلید دسترسی (Fine-grained token)<input id="token" dir="ltr" type="password" value="${esc(c.token)}"></label>
      <div class="row"><button class="primary" id="sync">ذخیره و همگام‌سازی</button></div></div>
    <div class="card"><h2>یادآور روزانه</h2><label>ساعت<input id="time" type="time" value="21:00"></label>
      <div class="row"><button id="cal">افزودن به تقویم گوگل</button></div></div>
    <div class="card"><h2>پشتیبان</h2><div class="row"><button id="export">دریافت فایل پشتیبان</button></div>
      <label>بازیابی از فایل<input type="file" id="import" accept=".json,application/json"></label></div>`;
    $('#sync').onclick = () => {
      store.set('sync', { repo: $('#repo').value.trim(), token: $('#token').value.trim() });
      autoSync(true);
    };
    $('#cal').onclick = () => {
      const day = ymd().replace(/-/g, ''), t = ($('#time').value || '21:00').replace(':', '') + '00';
      const q = new URLSearchParams({ action: 'TEMPLATE', text: 'مرور دانشنامه مهندسی', details: location.href, dates: `${day}T${t}/${day}T${t}`, recur: 'RRULE:FREQ=DAILY', ctz: 'Asia/Tehran' });
      window.open('https://calendar.google.com/calendar/render?' + q, '_blank');
    };
    $('#export').onclick = async () => {
      const images = {};
      for (const id of new Set(live().flatMap(n => n.images))) images[id] = await getImage(id);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify({ notes, images })], { type: 'application/json' }));
      a.download = `daneshname-${ymd()}.json`;
      a.click();
    };
    $('#import').onchange = async e => {
      try {
        const data = JSON.parse(await e.target.files[0].text());
        if (!Array.isArray(data.notes)) throw 0;
        for (const [id, v] of Object.entries(data.images || {})) if (v) await putImage(id, v);
        await putNotes(merge(notes, data.notes));
        await reload();
        flash('بازیابی شد');
      } catch { alert('این فایل پشتیبان معتبر نیست'); }
    };
  }
};

async function shrink(file) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, 1400 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  const x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
  x.drawImage(bmp, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.8);
}

function go(p) {
  page = p;
  document.querySelectorAll('nav button').forEach(b => b.classList.toggle('on', b.dataset.go === p));
  pages[p]();
  window.scrollTo(0, 0);
}
const flash = m => { $('#status').textContent = m; };

let syncing = false, again = false;
async function autoSync(manual) {
  const cfg = store.get('sync');
  if (!cfg?.repo || !cfg?.token) { if (manual) alert('نام مخزن و کلید را وارد کنید'); return; }
  if (!navigator.onLine) return flash('آفلاین؛ بعداً همگام می‌شود');
  if (syncing) { again = true; return; }
  syncing = true;
  flash('در حال همگام‌سازی…');
  try {
    await syncGitHub(cfg);
    await reload();
    flash('همگام شد');
    if (page === 'review' || page === 'list') { if (!$('#q')?.value) go(page); }
  } catch (err) {
    flash('همگام نشد');
    if (manual) alert(err.message === 'Failed to fetch' ? 'اتصال به گیت‌هاب برقرار نشد' : err.message);
  }
  syncing = false;
  if (again) { again = false; autoSync(); }
}

document.addEventListener('click', async e => {
  const d = e.target.closest('button')?.dataset;
  if (!d) return;
  if (d.go) { editing = null; return go(d.go); }
  if (d.edit) { editing = d.edit; return go('add'); }
  if (d.show) { shown.add(d.show); const y = scrollY; go(page); return scrollTo(0, y); }
  const id = d.yes || d.no || d.del;
  if (!id) return;
  if (d.del && !confirm('این نکته حذف شود؟')) return;
  const n = notes.find(x => x.id === id);
  await putNotes([d.del ? { ...n, deleted: true, updated: new Date().toISOString() } : review(n, !!d.yes)]);
  shown.delete(id);
  await reload();
  go(page);
  autoSync();
});
window.addEventListener('online', () => autoSync());

reload().then(() => { go('review'); autoSync(); });
navigator.storage?.persist?.();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
