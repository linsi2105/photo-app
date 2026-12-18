import { fitSize, toQuality, jpgName, isHeic, multipartBody, parseTokenHash } from './lib.js';

const CLIENT_ID = '977797358872-97uqpac7jc884leijoe891c41v3eho74.apps.googleusercontent.com'; // Google OAuth Web client ID, see README "One-time Google setup"
const FOLDER = 'Vinted Fotos';
const HEIC_LIB = 'https://cdn.jsdelivr.net/npm/heic2any@0.0.4/dist/heic2any.min.js';
const DRIVE = 'https://www.googleapis.com';

const $ = id => document.getElementById(id);
function progress(done, total) { // total === null hides the bar
  const bar = $('bar');
  bar.className = total == null ? '' : done >= total ? 'on done' : 'on';
  bar.firstElementChild.style.width = total ? (100 * done / total) + '%' : '0';
}
const mb = n => n < 1048576 ? Math.ceil(n / 1024) + ' KB' : (n / 1048576).toFixed(1) + ' MB';
let files = [];   // originals the user picked
let items = [];   // { name, blob, url, card, uploaded }
let run = 0;      // bumps on every re-convert so a stale run stops
let handles = []; // PC Chrome/Edge: file handles of the picked photos (same order as files), used to overwrite them

// ---------- Google sign-in (full-page redirect: popups break in home-screen apps) ----------

// A sign-in started by the Safari relist script also lands here; the script takes the token from the address itself.
if (new URLSearchParams(location.hash.slice(1)).get('state')?.startsWith('relister.')) {
  $('status').textContent = 'Going back to Vinted… If this page stays open, allow the Userscripts extension on this website and reload.';
} else if (location.hash.includes('access_token') || location.hash.includes('error')) {
  const t = parseTokenHash(location.hash, localStorage.getItem('oauthState'));
  if (t) localStorage.setItem('drive', JSON.stringify(t));
  localStorage.removeItem('oauthState');
  history.replaceState(null, '', location.pathname + location.search);
}

function token() {
  try {
    const t = JSON.parse(localStorage.getItem('drive'));
    return t && t.expires > Date.now() + 60_000 ? t : null;
  } catch { return null; }
}

function signIn() {
  if (items.length && !confirm('Signing in reloads the page, so you will need to pick the photos again. Continue?')) return;
  const state = crypto.randomUUID();
  localStorage.setItem('oauthState', state);
  const u = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  u.search = new URLSearchParams({
    client_id: CLIENT_ID, redirect_uri: location.origin + location.pathname, response_type: 'token',
    scope: 'https://www.googleapis.com/auth/drive.file', state, include_granted_scopes: 'true',
  });
  location.href = u;
}

function renderDrive() {
  const el = $('drive');
  el.replaceChildren();
  const t = token();
  if (!CLIENT_ID) {
    el.textContent = 'Drive upload is off: put your Google Client ID into app.js (see README).';
  } else if (t) {
    el.append(`✓ Google Drive connected, uploads go to “${FOLDER}” (until ${new Date(t.expires).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}). `);
    const out = Object.assign(document.createElement('button'), { className: 'secondary', textContent: 'Disconnect' });
    out.onclick = () => { localStorage.removeItem('drive'); renderDrive(); };
    el.append(out);
  } else {
    const b = Object.assign(document.createElement('button'), { textContent: 'Connect Google Drive' });
    b.onclick = signIn;
    el.append(b);
  }
  updateButtons();
}

async function api(path, opts = {}) {
  const t = token();
  if (!t) throw new Error('signin');
  const r = await fetch(DRIVE + path, { ...opts, headers: { ...opts.headers, Authorization: 'Bearer ' + t.token } });
  if (r.status === 401) { localStorage.removeItem('drive'); throw new Error('signin'); }
  if (!r.ok) throw new Error(`Drive error ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return r.json();
}

let folderId;
async function folder() {
  if (folderId) return folderId;
  // drive.file only lists folders this app created, so this finds the app's own folder
  const q = encodeURIComponent(`name='${FOLDER}' and mimeType='application/vnd.google-apps.folder' and trashed=false`);
  const { files: found } = await api(`/drive/v3/files?q=${q}&fields=files(id)&spaces=drive`);
  folderId = found[0]?.id ?? (await api('/drive/v3/files', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: FOLDER, mimeType: 'application/vnd.google-apps.folder' }),
  })).id;
  return folderId;
}

// ---------- keep the screen on while working (a locked phone pauses the page) ----------

let busy = 0, lock = null;
async function grabLock() {
  if (!busy || lock || document.visibilityState !== 'visible' || !navigator.wakeLock) return;
  try {
    lock = await navigator.wakeLock.request('screen');
    lock.onrelease = () => { lock = null; };
    if (!busy) lock.release(); // work finished while we waited
  } catch { /* not supported (iOS < 18.4) or denied: work runs anyway */ }
}
document.addEventListener('visibilitychange', grabLock); // the OS drops the lock when you switch away
async function awake(fn) {
  busy++;
  grabLock();
  try { return await fn(); } finally { if (!--busy) lock?.release(); }
}

async function uploadAll() {
  $('upload').disabled = true;
  let done = 0;
  try {
    for (const it of items) {
      progress(done, items.length);
      if (it.uploaded) { done++; continue; }
      $('status').textContent = `Uploading ${done + 1} of ${items.length}…`;
      const body = multipartBody({ name: it.name, parents: [await folder()] }, it.blob, 'b' + crypto.randomUUID());
      await api('/upload/drive/v3/files?uploadType=multipart&fields=id', { method: 'POST', body });
      it.uploaded = true;
      setNote(it, '✓ in Drive', 'ok');
      done++;
    }
    progress(done, items.length);
    $('status').textContent = `${done} photo${done === 1 ? '' : 's'} in “${FOLDER}”.`;
  } catch (e) {
    $('status').textContent = e.message === 'signin'
      ? 'Google sign-in expired. Connect again, then upload the rest.'
      : e.message;
    renderDrive();
  }
  updateButtons();
}

// ---------- converting ----------

let heicLib;
function loadHeicLib() {
  return heicLib ??= new Promise((ok, fail) => {
    const s = Object.assign(document.createElement('script'), { src: HEIC_LIB, onload: ok });
    s.onerror = () => { heicLib = null; fail(new Error('Could not load the HEIC converter (offline?)')); };
    document.head.append(s);
  });
}

async function draw(blob, quality, maxEdge) {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode(); // naturalWidth/Height and drawImage already follow EXIF rotation
    const { w, h } = fitSize(img.naturalWidth, img.naturalHeight, maxEdge);
    const c = Object.assign(document.createElement('canvas'), { width: w, height: h });
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; // transparent PNGs get white, not black
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    const out = await new Promise((ok, fail) => c.toBlob(b => b ? ok(b) : fail(new Error('Could not encode JPG')), 'image/jpeg', quality));
    c.width = c.height = 0; // free canvas memory right away (iOS has a small budget)
    return out;
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function convert(file, quality, maxEdge) {
  try {
    return await draw(file, quality, maxEdge);
  } catch (e) {
    if (!isHeic(file)) throw new Error('Not a readable image');
    await loadHeicLib(); // browsers without native HEIC (Android, desktop Chrome)
    const png = await window.heic2any({ blob: file, toType: 'image/png' });
    return draw(Array.isArray(png) ? png[0] : png, quality, maxEdge);
  }
}

function setNote(it, text, cls = '') {
  const n = it.card.querySelector('.note');
  n.textContent = text;
  n.className = 'note ' + cls;
}

async function convertAll() {
  const my = ++run;
  items.forEach(it => it.url && URL.revokeObjectURL(it.url));
  $('grid').replaceChildren();
  items = files.map((f, i) => {
    const card = document.createElement('div');
    card.className = 'card';
    card.innerHTML = '<img alt=""><div><b class="name"></b><br><span class="size"></span><br><span class="note muted">waiting…</span></div>';
    card.querySelector('.name').textContent = jpgName(f.name);
    card.querySelector('.size').textContent = mb(f.size);
    $('grid').append(card);
    return { name: jpgName(f.name), card, src: f, handle: handles[i] };
  });
  updateButtons();
  const q = toQuality($('quality').value), edge = Number($('maxEdge').value);
  let ok = 0;
  for (const [i, f] of files.entries()) {
    if (my !== run) return;
    progress(i, files.length);
    const it = items[i];
    $('status').textContent = `Converting ${i + 1} of ${files.length}…`;
    setNote(it, 'converting…', 'muted');
    try {
      const blob = await convert(f, q, edge);
      if (my !== run) return;
      it.blob = blob;
      it.url = URL.createObjectURL(blob);
      it.card.querySelector('img').src = it.url;
      it.card.querySelector('.size').textContent = `${mb(f.size)} → ${mb(blob.size)}`;
      setNote(it, '');
      ok++;
    } catch (e) {
      setNote(it, e.message, 'err');
    }
  }
  progress(files.length, files.length);
  items = items.filter(it => it.blob);
  $('status').textContent = `${ok} of ${files.length} converted.`;
  updateButtons();
}

const canOverwrite = it => it.handle && !it.replaced && /\.jpe?g$/i.test(it.handle.name); // the name stays, so only real .jpg files

// Files from showOpenFilePicker are read-only, and asking for write access per file needs a fresh click each time.
// So one folder permission covers every file inside it; the files are found again through that folder.
async function writableDir(mine) {
  const states = await Promise.all(mine.map(it => it.handle.queryPermission({ mode: 'readwrite' })));
  if (states.every(st => st === 'granted')) return null; // one granted file is not enough: the others would ask one by one
  return showDirectoryPicker({ mode: 'readwrite', startIn: mine[0].handle }); // opens in the photos' own folder: just press "Edit files"
}

async function inside(dir, handle) {
  const path = await dir.resolve(handle);
  if (!path) throw new Error('Not inside the folder you allowed.');
  let d = dir;
  for (const p of path.slice(0, -1)) d = await d.getDirectoryHandle(p);
  return d.getFileHandle(path.at(-1));
}

async function overwrite(mine, dir) {
  const n = mine.length;
  if (!confirm(`Overwrite ${n} original photo${n === 1 ? '' : 's'} with the converted JPG${n === 1 ? '' : 's'}?\n\n` +
    'Photos that would not get smaller are left as they are.\n' +
    'Google Drive keeps the old version of each file for 30 days (right-click the file → File information → Manage versions).')) return false;
  let done = 0, kept = 0, failed = 0;
  for (const [i, it] of mine.entries()) {
    $('status').textContent = `Overwriting ${i + 1} of ${n}…`;
    progress(i, n);
    if (it.blob.size >= it.src.size) { setNote(it, 'kept: already small', 'muted'); it.replaced = true; kept++; continue; }
    try {
      const w = await (dir ? await inside(dir, it.handle) : it.handle).createWritable(); // writes a temp copy; the original changes only on close()
      await w.write(it.blob);
      await w.close();
      it.replaced = true;
      setNote(it, '✓ overwritten', 'ok');
      done++;
    } catch (e) {
      setNote(it, e.message, 'err');
      failed++;
    }
  }
  progress(n, n);
  files = []; handles = []; // the picked File snapshots are stale now, so they must not be converted again
  $('status').textContent = `${done} overwritten, ${kept} kept${failed ? `, ${failed} failed` : ''}.`;
  return true;
}

async function saveAll() {
  const mine = items.filter(canOverwrite);
  let dir = null;
  if (mine.length) {
    try { dir = await writableDir(mine); } // first thing, while the click is still fresh
    catch (e) { if (e.name !== 'AbortError') $('status').textContent = e.message; return; }
    if (!await overwrite(mine, dir)) return;
  }
  const rest = items.filter(it => !it.replaced && !mine.includes(it));
  updateButtons();
  if (!rest.length) return;
  const out = rest.map(it => new File([it.blob], it.name, { type: 'image/jpeg' }));
  if (navigator.canShare?.({ files: out })) {
    try { await navigator.share({ files: out }); }
    catch (e) { if (e.name !== 'AbortError') $('status').textContent = e.message; }
    return;
  }
  for (const f of out) {
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(f), download: f.name });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
}

function updateButtons() {
  const ready = items.length > 0 && items.every(it => it.blob);
  $('convert').disabled = !files.length;
  $('save').disabled = !ready || items.every(it => it.replaced);
  $('upload').disabled = !ready || !CLIENT_ID || !token() || items.every(it => it.uploaded);
}

// ---------- wiring ----------

function select(fs, hs) {
  run++; // stops a conversion that is still running
  items.forEach(it => it.url && URL.revokeObjectURL(it.url));
  items = [];
  $('grid').replaceChildren();
  progress(0, null);
  files = fs; handles = hs;
  $('status').textContent = fs.length ? `${fs.length} photo${fs.length === 1 ? '' : 's'} selected. Set quality and size, then press Convert.` : '';
  updateButtons();
}

// PC Chrome/Edge: the picker gives file handles, so Save can overwrite the originals. Phones use the normal file input.
async function pickWithHandles() {
  try {
    const hs = await showOpenFilePicker({
      multiple: true, mode: 'readwrite', // one permission prompt for all picked files (ignored by older Chrome)
      types: [{ description: 'Photos', accept: { 'image/*': ['.jpg', '.jpeg', '.png', '.heic', '.heif', '.webp'] } }],
    });
    select(await Promise.all(hs.map(h => h.getFile())), hs);
  } catch (e) {
    if (e.name !== 'AbortError') $('status').textContent = e.message;
  }
}
$('files').onclick = e => { if ('showOpenFilePicker' in window) { e.preventDefault(); pickWithHandles(); } };
$('files').onchange = e => { select([...e.target.files], []); e.target.value = ''; };
$('convert').onclick = () => awake(convertAll);
$('quality').oninput = e => { $('qval').textContent = e.target.value + '%'; };
const stale = () => files.length && items.length && ($('status').textContent = 'Settings changed. Press Convert to apply them.');
$('quality').onchange = stale;
$('maxEdge').onchange = stale;
$('save').onclick = saveAll;
$('upload').onclick = () => awake(uploadAll);
renderDrive();
