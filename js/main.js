import {
  reloadInventory,  state, PRESETS, INVENTORY, onChange, emit, addFurniture, serialize, load, itemOf,
  VIEWER, renameProject, backupAll, restoreAll, packShare, unpackShare, newProject, saveProject, listProjects, openProject, deleteProject, restoreLastProject, newId,
  commitHistory, undo, redo, canUndo, canRedo, saveInventory,
} from './state.js';
import { parseVenue, demoVenue, exportDxf, looksLikeDxf, VENUE_LIBRARY } from './dxf.js';
import { blobToDataUrl } from './pptx.js';
import { traceImage, strokesToSegments, dimensionsFor, readDimensions, toMetres } from './trace.js';
import { suggestLayout, composeDesign } from './layout.js';
import { LOOKS, autoLook } from './venuelook.js';
import * as cloud from './cloud.js';
import { findInventory, seatsOf } from './match.js';
import * as plan from './plan2d.js';
import * as view3d from './view3d.js';
import { initInventory, renderInventory, showPreview } from './inventory.js';
import { initMood, renderMood, renderSidebarPalette, getActiveColor } from './mood.js';
import { buildPresentation } from './present.js';
import { t, applyLang, getLang, itemName } from './i18n.js';

const $ = (id) => document.getElementById(id);
let currentView = 'plan';
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function toast(msg) {
  const el = $('toast'); el.textContent = msg; el.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('show'), 3200);
}
function download(name, content, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
// Default event names follow the current language until the user types their own.
const DEFAULT_NAMES = ['New event', 'אירוע חדש', ''];
const eventLabel = (name) => (DEFAULT_NAMES.includes(name || '') ? t('newEventName') : name);
const fileBase = () => (state.eventName || 'event').replace(/[\\/:*?"<>|]/g, '').trim() || 'event';
plan.setNamer(itemName);

// ---------- views ----------
function showView(v) {
  currentView = v;
  if (v !== '3d' && v !== 'split') view3d.stopWalk();
  document.querySelectorAll('.tabs button').forEach((x) => x.classList.toggle('active', x.dataset.view === v));
  const split = v === 'split';
  $('stage').classList.toggle('split', split);
  $('planView').classList.toggle('active', v === 'plan' || split);
  $('threeView').classList.toggle('active', v === '3d' || split);
  $('moodView').classList.toggle('active', v === 'mood');
  $('invView').classList.toggle('active', v === 'inventory');
  $('presentView').classList.toggle('active', v === 'present');
  requestAnimationFrame(() => {
    if (v === 'plan' || split) { plan.resize(); plan.fit(); }
    if (v === '3d' || split) { view3d.rebuild(); view3d.resize(); }
    if (v === 'inventory') { renderInventory(); showPreview(); }
    if (v === 'present') { $('presentDoc').innerHTML = `<p class="hint">${t('building')}</p>`; setTimeout(buildPresentation, 30); }
  });
}
document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => showView(b.dataset.view)));
document.querySelectorAll('[data-goto]').forEach((b) => b.addEventListener('click', () => showView(b.dataset.goto)));
const show3d = () => currentView === '3d' || currentView === 'split';

// ---------- events (projects) ----------
async function renderEventSelect() {
  const all = await listProjects().catch(() => []);
  const cur = all.find((p) => p.id === state.id);
  if (cur) Object.assign(cur, { eventName: state.eventName, brief: state.brief }); else all.unshift({ id: state.id, eventName: state.eventName, brief: state.brief });
  $('eventSelect').innerHTML = all.map((p) => `<option value="${p.id}" ${p.id === state.id ? 'selected' : ''}>${evLabel(p)}</option>`).join('');
  if ($('eventBtnLabel').querySelector('input')) return; // mid-rename
  $('eventBtnLabel').innerHTML = evLabel(cur || all[0] || {});
  $('eventList').innerHTML = all.map((p) => `<div class="ev-item${p.id === state.id ? ' active' : ''}" data-id="${p.id}" title="${esc(t('dblRename'))}">${evLabel(p)}</div>`).join('');
}
$('eventSelect').onchange = async (e) => { await saveProject(); await openProject(e.target.value); afterOpen(); toast(t('opened')); };
$('newEvent').onclick = async () => { await saveProject(); newProject(t('newEventName')); await saveProject(); afterOpen(); showView('mood'); $('eventName').select(); };
async function renameEvent(suggest) {
  const name = prompt(t('renamePrompt'), suggest ?? state.eventName ?? '');
  if (name == null || !name.trim()) return false;
  await setEventName(name); return true;
}
async function setEventName(name) {
  state.eventName = name.trim(); $('eventName').value = state.eventName; emit('brief'); await saveProject(); await renderEventSelect();
}
// The event switcher: a list of events — click one to open it, double-click any name (or the current one on the button) to rename it in place.
let evClick;
const evLabel = (p) => `${esc(eventLabel(p.eventName))}${p.brief?.date ? ' · ' + p.brief.date : ''}`;
function editName(el, id, current) {
  const inp = document.createElement('input');
  inp.className = 'ev-edit'; inp.value = current || '';
  el.replaceChildren(inp); inp.focus(); inp.select();
  let cancel = false, finished = false;
  const done = async () => {
    if (finished) return; finished = true;
    const v = inp.value.trim();
    inp.remove(); // let the list and button redraw
    if (!cancel && v && v !== current) {
      if (id === state.id) await setEventName(v); else { await renameProject(id, v); await renderEventSelect(); }
      toast(t('renamed'));
    } else await renderEventSelect();
  };
  inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') inp.blur(); if (e.key === 'Escape') { cancel = true; inp.blur(); } });
  inp.addEventListener('click', (e) => e.stopPropagation());
  inp.addEventListener('dblclick', (e) => e.stopPropagation());
  inp.addEventListener('blur', done);
}
$('eventBtn').addEventListener('click', () => { clearTimeout(evClick); evClick = setTimeout(() => $('eventList').classList.toggle('hidden'), 220); });
$('eventBtn').addEventListener('dblclick', () => { clearTimeout(evClick); $('eventList').classList.add('hidden'); editName($('eventBtnLabel'), state.id, state.eventName); });
$('eventList').addEventListener('click', (e) => {
  const row = e.target.closest('[data-id]'); if (!row || row.querySelector('input')) return;
  clearTimeout(evClick);
  evClick = setTimeout(async () => {
    $('eventList').classList.add('hidden');
    if (row.dataset.id === state.id) return;
    await saveProject(); await openProject(row.dataset.id); afterOpen(); toast(t('opened'));
  }, 260);
});
$('eventList').addEventListener('dblclick', async (e) => {
  const row = e.target.closest('[data-id]'); if (!row) return;
  clearTimeout(evClick);
  const p = (await listProjects()).find((x) => x.id === row.dataset.id);
  editName(row, row.dataset.id, row.dataset.id === state.id ? state.eventName : p?.eventName);
});
document.addEventListener('pointerdown', (e) => { if (!e.target.closest('.event-pick')) $('eventList').classList.add('hidden'); });
$('renameEvent').onclick = async () => { closeMenu(); await renameEvent(); };
$('dupEvent').onclick = async () => {
  closeMenu(); await saveProject();
  const base = (state.eventName || '').replace(/\s*(\(\d+\)|[-–·]\s*(v|גרסה)\s*\d+)$/i, '');
  const names = (await listProjects()).map((p) => p.eventName || '');
  let n = 2; while (names.includes(`${base} – v${n}`)) n++;
  load({ ...JSON.parse(serialize()), id: newId('ev'), eventName: `${base} – v${n}` }); await saveProject(); afterOpen();
  await renameEvent(state.eventName);
};
$('delEvent').onclick = async () => {
  if (!confirm(t('confirmDelete', { name: state.eventName || t('untitled') }))) return;
  cloud.noteDeleted(state.id); await deleteProject(state.id);
  if (!(await restoreLastProject())) { newProject(t('newEventName')); await saveProject(); }
  afterOpen(); closeMenu();
};
$('exportProject').onclick = () => { download(`${fileBase()}.event.json`, serialize(), 'application/json'); closeMenu(); };
$('importProject').onchange = async (e) => {
  const f = e.target.files[0]; if (!f) return;
  try { const data = JSON.parse(await f.text()); load({ ...data, id: data.id || newId('ev') }); await saveProject(); afterOpen(); toast(t('opened')); } catch { toast(t('badFile')); }
  e.target.value = ''; closeMenu();
};
const closeMenu = () => document.querySelector('.menu')?.removeAttribute('open');
function afterOpen() { renderEventSelect(); plan.fit(); if (show3d()) view3d.rebuild(); }

// ---------- brief ----------
const briefFields = { briefClient: 'client', briefType: 'type', briefDate: 'date', briefGuests: 'guests', briefVenue: 'venueName' };
for (const [id, k] of Object.entries(briefFields)) $(id).addEventListener('change', (e) => { state.brief[k] = k === 'guests' ? +e.target.value : e.target.value; emit('brief'); });
$('eventName').addEventListener('input', (e) => { state.eventName = e.target.value; emit('brief'); });
function renderBrief() {
  $('eventName').value = DEFAULT_NAMES.includes(state.eventName || '') ? '' : state.eventName;
  for (const [id, k] of Object.entries(briefFields)) $(id).value = state.brief[k] || '';
  $('briefType').value = state.brief.type || 'wedding';
}
function renderStats() {
  const seats = state.placed.reduce((s, p) => s + seatsOf(itemOf(p)), 0); // tables' chairs + people on sofas, armchairs, poufs, chairs
  const g = +state.brief.guests || 0, lines = [];
  if (g) lines.push(`<b>${t('seatsOf', { seats, guests: g })}</b> — ${seats >= g ? `<span class="ok">${t('seatsOk')}</span>` : `<span class="warn">${t('seatsShort', { n: g - seats })}</span>`}`);
  else if (seats) lines.push(t('seatsOnly', { seats }));
  for (const inv of INVENTORY) {
    const used = state.placed.filter((p) => itemOf(p)?.invId === inv.id).length;
    if (inv.stock > 0 && used > inv.stock) lines.push(`<span class="warn">${t('overStock', { name: esc(itemName({ ...inv, invId: inv.id })), used, stock: inv.stock })}</span>`);
  }
  const clash = plan.overlaps().size;
  if (clash) lines.push(`<span class="warn">${t('clashes', { n: clash })}</span>`);
  $('guestStats').innerHTML = lines.join('<br>');
}

// ---------- venue ----------
function setVenueFromDxf(text, name, look) {
  state.venue = parseVenue(text, $('venueUnits').value);
  state.venue.wallHeight = +$('wallHeight').value || 320;
  if (LOOKS[look]) Object.assign(state.venue, { look, wallHeight: LOOKS[look].wallHeight });
  toast(t('dxfLoaded', { name, n: state.venue.segments.length }));
  emit('venue'); plan.fit();
}
$('venueFile').addEventListener('change', async (e) => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try {
    // Decide by file name first: some systems label .dxf files as "image/vnd.dxf".
    const isCad = /\.(dxf|dwg)$/i.test(f.name) || /dxf|dwg/i.test(f.type);
    if (!isCad && (f.type.startsWith('image/') || /\.(png|jpe?g|heic|heif|webp|gif)$/i.test(f.name))) {
      // A screenshot / photo of the plan: place it to scale as a background to design on.
      const src = await blobToDataUrl(f, 2400);
      const img = await new Promise((r, j) => { const i = new Image(); i.onload = () => r(i); i.onerror = () => j(new Error('image')); i.src = src; });
      // Place it roughly first (2000 cm wide), then the user marks the room corners and types width + length.
      const w = 2000, h = Math.round((w * img.height) / img.width);
      state.venue = { segments: [], layers: {}, wallHeight: +$('wallHeight').value || 320, image: { src, x: 0, y: 0, w, h, opacity: 0.7 } };
      emit('venue'); showView(currentView === 'split' ? 'split' : 'plan'); plan.fit();
      calibrateRoom();
      return;
    }
    if (/\.dwg$/i.test(f.name)) { toast(t('dwgClosed')); return; }
    const text = await f.text();
    if (!looksLikeDxf(text)) { toast(t('notDxf')); return; }
    setVenueFromDxf(text, f.name);
  } catch (err) { toast(t('dxfError', { msg: String(err.message).slice(0, 80) })); }
});
function renderVenueLibrary() {
  $('venueLibrary').innerHTML = `<option value="">${t('venueLibrary')}</option>` + VENUE_LIBRARY.map((v, i) => `<option value="${i}">${esc(getLang() === 'he' ? v.he : v.en)}</option>`).join('');
}
$('venueLibrary').addEventListener('change', async (e) => {
  const v = VENUE_LIBRARY[e.target.value]; e.target.value = ''; if (!v) return;
  try { setVenueFromDxf(await (await fetch(v.file)).text(), getLang() === 'he' ? v.he : v.en, v.look); } catch (err) { toast(t('dxfError', { msg: err.message })); }
});
$('demoVenue').addEventListener('click', () => {
  if (state.venue && !confirm(t('confirmDemo'))) return;
  state.venue = demoVenue(); emit('venue'); plan.fit();
  if (!state.furniture.length) {
    addFurniture(PRESETS[0], 18); addFurniture(PRESETS[4], 1); addFurniture(PRESETS[10], 1);
    addFurniture(PRESETS[9], 1); addFurniture(PRESETS[8], 1); addFurniture(PRESETS[12], 4);
    const inv = (id) => INVENTORY.find((i) => i.id === id);
    addFurniture(inv('curved-rust'), 2); addFurniture(inv('slipper-green'), 4); addFurniture(inv('low-round-linen'), 2); addFurniture(inv('bistro-candle'), 6); addFurniture(inv('pouf-damask'), 2);
  }
  toast(t('demoLoaded'));
});
$('wallHeight').addEventListener('change', () => { if (state.venue) { state.venue.wallHeight = +$('wallHeight').value; emit('venue'); } });
function renderLayers() {
  $('demoVenue').classList.toggle('hidden', !!state.venue);
  $('scaleBtn').classList.toggle('hidden', !state.venue?.image);
  const box = $('layerList'); box.innerHTML = '';
  if (!state.venue) return;
  autoLook(state.venue);
  $('wallHeight').value = state.venue.wallHeight || 320;
  $('venueLook').innerHTML = `<option value="">${t('lookPlain')}</option>` + Object.entries(LOOKS).map(([k, l]) => `<option value="${k}" ${state.venue.look === k ? 'selected' : ''}>${esc(getLang() === 'he' ? l.he : l.en)}</option>`).join('');
  for (const name of Object.keys(state.venue.layers)) {
    const l = document.createElement('label');
    l.innerHTML = `<span><input type="checkbox" ${state.venue.layers[name] ? 'checked' : ''}/> ${esc(name)}</span>`;
    l.querySelector('input').addEventListener('change', (e) => { state.venue.layers[name] = e.target.checked; emit('venue'); });
    box.append(l);
  }
}

// ---------- inventory gallery: click to add, drag onto the plan ----------
const invLabel = (p) => itemName({ ...p, invId: p.id });
// category chips above the inventory: all / sofas / armchairs / chairs & stools / tables / poufs / other
const INV_CATS = {
  sofas: ['sofa', 'channelSofa', 'curvedSofa', 'bench', 'platform'],
  armchairs: ['armchair', 'club', 'slipper', 'loungeChair'],
  chairs: ['chair', 'stool'],
  tables: ['bistro', 'lowTable', 'roundTable', 'rectTable', 'cocktail', 'counter', 'bar'],
  poufs: ['pouf', 'cushion'],
};
const catOf = (p) => Object.keys(INV_CATS).find((c) => INV_CATS[c].includes(p.kind) && !(c === 'sofas' && p.w < 120)) || (p.kind === 'channelSofa' ? 'armchairs' : 'other');
let invCat = 'all';
function renderGallery() {
  const q = $('invSearch').value.trim().toLowerCase();
  const counts = INVENTORY.reduce((o, p) => ((o[catOf(p)] = (o[catOf(p)] || 0) + 1), o), {});
  $('invCats').innerHTML = ['all', ...Object.keys(INV_CATS), 'other'].filter((c) => c === 'all' || counts[c])
    .map((c) => `<button data-cat="${c}" class="${c === invCat ? 'active' : ''}">${t('cat_' + c)} <small>${c === 'all' ? INVENTORY.length : counts[c]}</small></button>`).join('');
  $('inventory').innerHTML = INVENTORY.map((p, i) => ({ p, i })).filter(({ p }) => invCat === 'all' || catOf(p) === invCat).filter(({ p }) => !q || p.name.toLowerCase().includes(q) || invLabel(p).toLowerCase().includes(q))
    .map(({ p, i }) => `<button class="inv" draggable="true" data-i="${i}" title="${esc(invLabel(p))} · ${p.w}×${p.d}×${p.h} cm"><img src="${p.photo}" alt="" draggable="false">${esc(invLabel(p))}</button>`).join('');
}
$('invSearch').addEventListener('input', renderGallery);
$('invCats').addEventListener('click', (e) => { const b = e.target.closest('[data-cat]'); if (b) { invCat = b.dataset.cat; renderGallery(); } });
document.addEventListener('inventory-changed', renderGallery);
const furnitureFor = (inv) => state.furniture.find((f) => f.invId === inv.id) || addFurniture(inv, 0);
function placeItem(f, x, y) {
  if (x === undefined) plan.placeAtCenter(f); else plan.placeAt(f, x, y);
  f.qty = Math.max(f.qty, state.placed.filter((p) => p.itemId === f.id).length);
  emit('furniture');
}
$('inventory').addEventListener('click', (e) => {
  const b = e.target.closest('.inv'); if (!b) return;
  if (currentView !== 'plan' && currentView !== 'split' && currentView !== '3d') showView('plan');
  placeItem(furnitureFor(INVENTORY[b.dataset.i]));
});
$('inventory').addEventListener('dragstart', (e) => {
  const b = e.target.closest('.inv'); if (!b) return;
  e.dataTransfer.setData('text/x-inv', b.dataset.i); e.dataTransfer.effectAllowed = 'copy';
});
const canvasEl = $('planCanvas');
canvasEl.addEventListener('dragover', (e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; });
canvasEl.addEventListener('drop', (e) => {
  e.preventDefault();
  const i = e.dataTransfer.getData('text/x-inv'); if (i === '') return;
  const w = plan.worldAt(e.clientX, e.clientY);
  placeItem(furnitureFor(INVENTORY[+i]), w.x, w.y);
});

$('addPreset').addEventListener('click', () => {
  const v = $('presetSelect').value;
  const f = addFurniture(v === 'custom' ? { kind: 'custom', name: 'Custom item', w: 100, d: 60, h: 80, seats: 0, color: '#d8cbb8' } : PRESETS[v], 0);
  placeItem(f);
});
function renderPresets() {
  $('presetSelect').innerHTML = PRESETS.map((p, i) => `<option value="${i}">${esc(itemName(p))}</option>`).join('') + `<option value="custom">${t('custom')}</option>`;
}

function renderFurniture() {
  const list = $('furnitureList'); list.innerHTML = '';
  for (const f of state.furniture) {
    const placed = state.placed.filter((p) => p.itemId === f.id).length;
    const el = document.createElement('div'); el.className = 'fitem';
    el.innerHTML = `
      ${f.photo ? `<img class="thumb" src="${f.photo}" alt="">` : `<button class="color" title="Colour" style="background:${f.color}"></button>`}
      <div class="fmeta"><div class="fname">${esc(itemName(f))}</div><div class="hint">${f.w}×${f.d}×${f.h} · ${t('placedOf', { placed, qty: f.qty })}</div></div>
      <div class="btns">
        ${f.photo && !f.texture ? `<button class="color sm" title="Colour" style="background:${f.color}"></button>` : ''}
        <button data-a="place" title="${t('place')}">＋</button><button data-a="del" title="${t('remove')}">✕</button></div>
      <details class="dims-wrap"><summary>⚙</summary><div class="dims">
        <label>W<input type="number" data-k="w" value="${f.w}"></label>
        <label>D<input type="number" data-k="d" value="${f.d}"></label>
        <label>H<input type="number" data-k="h" value="${f.h}"></label>
        <label>${t('seat')}<input type="number" data-seats-f value="${seatsOf(f)}" min="0"></label>
        <label>${t('qty')}<input type="number" data-k="qty" value="${f.qty}"></label>
      </div></details>`;
    el.querySelectorAll('.dims input[data-k]').forEach((inp) => (inp.onchange = () => { f[inp.dataset.k] = Math.max(0, +inp.value); emit('furniture'); }));
    el.querySelector('[data-seats-f]').onchange = (e) => setPieceSeats(f, e.target.value);
    el.querySelectorAll('.color').forEach((b) => (b.onclick = () => {
      const c = getActiveColor();
      if (c) { f.color = c; emit('furniture'); return; }
      const picker = document.createElement('input'); picker.type = 'color'; picker.value = f.color;
      picker.oninput = () => { f.color = picker.value; emit('furniture'); }; picker.click();
    }));
    el.querySelector('[data-a=place]').onclick = () => placeItem(f);
    el.querySelector('[data-a=del]').onclick = () => {
      state.furniture = state.furniture.filter((x) => x !== f);
      state.placed = state.placed.filter((p) => p.itemId !== f.id); emit('furniture');
    };
    el.addEventListener('click', (e) => { if (e.target.closest('button,input,details')) return; state.selection = state.placed.filter((p) => p.itemId === f.id).map((p) => p.id); emit('select'); });
    list.append(el);
  }
}

// ---------- inspector ----------
function renderInspector() {
  const box = $('inspector');
  const sel = plan.selection();
  $('alignBar').classList.toggle('hidden', sel.length < 2);
  const cur = !sel.length && plan.getSelectedCurtain();
  if (cur) { renderCurtainPanel(box, cur); return; }
  if (!sel.length) { box.classList.add('hidden'); return; }
  box.classList.remove('hidden');
  if (sel.length > 1) {
    box.innerHTML = `<strong>${t('selectedN', { n: sel.length })}</strong>
      <div class="row"><button data-a="rl">${t('rotateL')}</button><button data-a="rr">${t('rotateR')}</button></div>
      <div class="row"><button data-a="dup">${t('duplicate')}</button><button data-a="del" class="danger">${t('delete')}</button></div>`;
  } else {
    const p = sel[0], it = itemOf(p);
    box.innerHTML = `${it.photo ? `<img src="${it.photo}" alt="">` : ''}<strong>${esc(itemName(it))}</strong>
      <div class="size-row">
        <label>${t('widthCm')}<input type="number" min="1" data-size="w" value="${it.w}"></label>
        <label>${t('depthCm')}<input type="number" min="1" data-size="d" value="${it.d}"></label>
        <label>${t('heightCm')}<input type="number" min="1" data-size="h" value="${it.h}"></label>
      </div>
      ${it.invId ? `<span class="hint">${t('sizeSaved')}</span>` : ''}
      <label>${t('x')}<input type="number" data-k="x" value="${Math.round(p.x)}"></label>
      <label>${t('y')}<input type="number" data-k="y" value="${Math.round(p.y)}"></label>
      <label>${t('rotation')}<input type="number" data-k="rot" step="15" value="${Math.round(p.rot)}"></label>
      <label>${t('label')}<input type="text" data-k="label" value="${esc(p.label || '')}"></label>
      <label>${t('seatsHere')}<input type="number" data-seats value="${seatsOf(it)}" min="0"></label>
      <label class="chk"><input type="checkbox" data-lock ${p.locked ? 'checked' : ''}> ${t('lock')}</label>
      <div class="row"><button data-a="rl">${t('rotateL')}</button><button data-a="rr">${t('rotateR')}</button></div>
      <div class="row"><button data-a="dup">${t('duplicate')}</button><button data-a="del" class="danger">${t('delete')}</button></div>`;
    box.querySelectorAll('input[data-k]').forEach((inp) => (inp.onchange = () => { p[inp.dataset.k] = inp.type === 'number' ? +inp.value : inp.value; emit('placed'); }));
    // Size: changes this piece everywhere in the event; for inventory pieces it also becomes the saved default size.
    box.querySelectorAll('[data-size]').forEach((inp) => (inp.onchange = () => {
      const k = inp.dataset.size, v = Math.max(1, Math.round(+inp.value || 0));
      it[k] = v;
      const inv = INVENTORY.find((x) => x.id === it.invId);
      if (inv) { inv[k] = v; saveInventory(); document.dispatchEvent(new CustomEvent('inventory-changed')); }
      emit('furniture'); toast(t('sizeUpdated'));
    }));
    // Seats: tables built here get that many chairs drawn; any other piece just counts that many people (saved as its default)
    box.querySelector('[data-seats]').onchange = (e) => setPieceSeats(it, e.target.value);
    box.querySelector('[data-lock]').onchange = (e) => { p.locked = e.target.checked; emit('placed'); };
  }
  box.querySelector('[data-a=rl]').onclick = () => plan.rotateSelection(-15);
  box.querySelector('[data-a=rr]').onclick = () => plan.rotateSelection(15);
  box.querySelector('[data-a=dup]').onclick = () => plan.duplicateSelection();
  box.querySelector('[data-a=del]').onclick = () => plan.deleteSelection();
}
document.querySelectorAll('[data-align]').forEach((b) => (b.onclick = () => plan.align(b.dataset.align)));

// ---------- base design from the mood board ----------
let pickRows = [];
const pickLabel = (inv) => itemName({ ...inv, invId: inv.id });
function renderPick() {
  const list = $('pickList');
  list.innerHTML = pickRows.length ? '' : `<p class="hint">${t('pickNone')}</p>`;
  pickRows.forEach((r) => {
    const row = document.createElement('label'); row.className = 'pick-row';
    row.innerHTML = `<input type="checkbox" ${r.on ? 'checked' : ''}><img src="${r.inv.photo}" alt=""><span>${esc(pickLabel(r.inv))}<small>${t({ photo: 'pickFromPhoto', text: 'pickFromText', event: 'pickFromEvent', manual: 'add' }[r.from] || 'add')} · ${r.inv.w}×${r.inv.d}${seatsOf(r.inv) ? ' · ' + t('seatEstimate', { n: seatsOf(r.inv) }) : ''}</small></span><input type="number" min="1" value="${r.qty}">`;
    row.querySelector('[type=checkbox]').onchange = (e) => { r.on = e.target.checked; renderPickSeats(); };
    row.querySelector('[type=number]').onchange = (e) => { r.qty = Math.max(1, +e.target.value || 1); renderPickSeats(); };
    list.append(row);
  });
  $('pickAdd').innerHTML = INVENTORY.map((it, i) => `<option value="${i}">${esc(pickLabel(it))}</option>`).join('');
  renderPickSeats();
}
function renderPickSeats() {
  const n = pickRows.filter((r) => r.on).reduce((s, r) => s + seatsOf(r.inv) * r.qty, 0);
  $('pickSeats').textContent = n ? t('seatsAbout', { n }) : '';
}
function openPick(rows) { pickRows = rows; renderPick(); $('pickDialog').showModal(); }
document.addEventListener('mood-pptx', async (e) => {
  toast(t('findingPieces'));
  const found = await findInventory(e.detail.images, e.detail.text).catch(() => []);
  openPick(found.map((f) => ({ inv: f.inv, qty: f.count || 1, on: true, from: f.from })));
});
$('composeFromMood').addEventListener('click', async () => {
  // pieces already chosen for this event, or else whatever the mood board pictures show
  let rows = state.furniture.filter((f) => f.invId).map((f) => ({ inv: INVENTORY.find((i) => i.id === f.invId), qty: Math.max(1, f.qty), on: true, from: 'event' })).filter((r) => r.inv);
  if (!rows.length && state.mood.images.length) {
    toast(t('findingPieces'));
    rows = (await findInventory(state.mood.images, state.mood.pptxText || '').catch(() => [])).map((f) => ({ inv: f.inv, qty: f.count || 1, on: true, from: f.from }));
  }
  openPick(rows);
});
$('pickAddBtn').onclick = () => {
  const inv = INVENTORY[$('pickAdd').value]; if (!inv) return;
  const r = pickRows.find((x) => x.inv.id === inv.id);
  if (r) { r.qty++; r.on = true; } else pickRows.push({ inv, qty: 1, on: true, from: 'manual' });
  renderPick();
};
$('pickClose').onclick = () => $('pickDialog').close();
function applyPick() {
  const chosen = pickRows.filter((r) => r.on);
  const items = chosen.map((r) => { const f = furnitureFor(r.inv); f.qty = r.qty; return { f, qty: r.qty }; });
  emit('furniture');
  return items;
}
$('pickOnly').onclick = () => { applyPick(); $('pickDialog').close(); };
$('pickCompose').onclick = () => {
  const items = applyPick();
  if (!state.venue) { $('pickDialog').close(); toast(t('needVenue')); return; }
  const r = composeDesign(items);
  $('pickDialog').close();
  emit('placed'); showView('plan'); plan.fit();
  toast(r.missing ? t('composedMissing', { m: r.missing }) : t('composed', { n: r.placedCount }));
};

// ---------- layout / export ----------
$('autoLayout').addEventListener('click', () => {
  if (!state.furniture.length) { toast(t('addFirst')); return; }
  if (!state.venue) { toast(t('needVenue')); return; }
  try {
    const { missing } = suggestLayout();
    emit('placed');
    toast(missing ? t('layoutMissing', { n: missing }) : t('layoutDone'));
  } catch (err) { toast(err.message); }
});
$('clearLayout').addEventListener('click', () => { state.placed = state.placed.filter((p) => p.locked); state.selection = []; emit('placed'); });
$('exportDxf').addEventListener('click', () => download(`${fileBase()} - plan.dxf`, exportDxf(), 'application/dxf'));
$('fitView').addEventListener('click', plan.fit);
// Tap two opposite room corners, then type the real width and length: the plan image is stretched to fit
// (screenshots are often not to scale in both directions) and the 4 room walls are drawn.
const askMetres = (msg, def = '') => toMetres(parseFloat(String(prompt(msg, def) || '').replace(',', '.')));
function calibrateRoom() {
  $('stage').scrollIntoView({ behavior: 'smooth', block: 'start' });
  toast(t('cornersStep'));
  plan.startCalibrate(async (a, b) => {
    const im = state.venue?.image; if (!im) return;
    // Read the sizes written on the plan around the room (image pixels of the tapped corners).
    toast(t('readingDims'));
    const nat = await new Promise((r) => { const i = new Image(); i.onload = () => r(i); i.src = im.src; });
    const toPx = (q) => ({ u: ((q.x - (im.x || 0)) / im.w) * nat.width, v: (1 - (q.y - (im.y || 0)) / im.h) * nat.height });
    const pa = toPx(a), pb = toPx(b);
    const found = await readDimensions(im.src, { x0: Math.min(pa.u, pb.u), x1: Math.max(pa.u, pb.u), y0: Math.min(pa.v, pb.v), y1: Math.max(pa.v, pb.v) });
    const W = askMetres(t('askRoomWidth'), found.w ?? ''); if (!(W > 0)) return;
    const L = askMetres(t('askRoomLength'), found.l ?? ''); if (!(L > 0)) return;
    const dx = Math.abs(b.x - a.x), dy = Math.abs(b.y - a.y); if (dx < 1 || dy < 1) return;
    const kx = (W * 100) / dx, ky = (L * 100) / dy, x0 = Math.min(a.x, b.x), y0 = Math.min(a.y, b.y);
    // move the room's bottom-left corner to 0,0 and scale each axis
    im.x = ((im.x || 0) - x0) * kx; im.y = ((im.y || 0) - y0) * ky; im.w *= kx; im.h *= ky;
    const Wc = W * 100, Lc = L * 100;
    toast(t('tracing'));
    // Trace the picture into CAD lines, add dimension lines, then hide the photo (it stays as a layer).
    traceImage(im.src).then((tr) => {
      const traced = strokesToSegments(tr, im, { W: Wc, L: Lc });
      const walls = traced.filter((s) => s.layer === 'WALLS').length;
      const outline = walls < 4 ? [[0, 0, Wc, 0], [Wc, 0, Wc, Lc], [Wc, Lc, 0, Lc], [0, Lc, 0, 0]].map(([x1, y1, x2, y2]) => ({ x1, y1, x2, y2, layer: 'WALLS' })) : [];
      const dims = dimensionsFor(Wc, Lc);
      state.venue.segments = [...outline, ...traced, ...dims.segs];
      state.venue.texts = dims.texts;
      state.venue.layers = { WALLS: true, DETAIL: true, DIMENSIONS: true, PHOTO: false };
      emit('venue'); plan.fit(); toast(t('roomDone', { w: W, l: L }));
    }).catch(() => toast(t('traceFail')));
  });
}
$('scaleBtn').addEventListener('click', calibrateRoom);
function renderMeasureUi() {
  const on = plan.isMeasuring();
  $('measureBtn').textContent = on ? t('measureOn') : t('measure');
  const er = plan.isErasing(); $('eraseBtn').textContent = er ? t('eraseOn') : t('erase'); $('eraseBtn').classList.toggle('primary', er);
  $('eraseSizeBox').classList.toggle('hidden', !er); $('eraseSize').value = plan.eraseSize();
  const cu = plan.isDrawingCurtain(); $('curtainBtn').textContent = cu ? t('curtainOn') : t('curtainBtn'); $('curtainBtn').classList.toggle('primary', cu);
  $('measureBtn').classList.toggle('primary', on);
  $('clearMeasures').classList.toggle('hidden', !(state.measures || []).length);
}
$('measureBtn').addEventListener('click', () => { if (plan.toggleMeasure()) toast(t('measureHint')); renderMeasureUi(); });
$('clearMeasures').addEventListener('click', () => { state.measures = []; emit('measure'); });
$('undoBtn').onclick = () => emit('undo');
$('undoTop').onclick = () => emit('undo');
$('redoTop').onclick = () => emit('redo');
$('redoBtn').onclick = () => emit('redo');

// ---------- 3D ----------
document.querySelectorAll('[data-cam]').forEach((b) => b.addEventListener('click', () => view3d.setCamera(b.dataset.cam)));
$('lightMood').addEventListener('change', (e) => { state.mood.light = e.target.value; view3d.setLighting(e.target.value); emit('moodText'); });
$('renderShot').addEventListener('click', () => view3d.snapshot('render'));
// walking mode tools
document.addEventListener('walk-mode', (e) => {
  $('walkTools').classList.toggle('hidden', !e.detail);
  document.querySelector('[data-cam="walk"]').classList.toggle('primary', e.detail);
  if (e.detail) toast(t('walkHint'));
});
$('walkExit').onclick = () => view3d.stopWalk();
$('walkSnap').onclick = () => openRender(view3d.capture(2400, 1350, 'image/jpeg'));
$('walkBeauty').onclick = async () => { toast(t('rendering')); await new Promise((r) => setTimeout(r, 60)); openRender(await view3d.beautyRender()); };
let lastRender = null;
function openRender(url) { lastRender = url; $('renderImg').src = url; $('renderDialog').showModal(); }
$('renderClose').onclick = () => $('renderDialog').close();
$('renderSave').onclick = () => { const a = document.createElement('a'); a.href = lastRender; a.download = `${fileBase()} - view ${(state.renders || []).length + 1}.jpg`; a.click(); };
$('renderToDeck').onclick = () => { (state.renders ||= []).push(lastRender); emit('renders'); toast(t('addedToDeck')); $('renderDialog').close(); };
$('renderAll').addEventListener('click', () => view3d.renderAll());

// ---------- presentation ----------
$('buildPresent').onclick = () => buildPresentation();
$('printPresent').onclick = () => { document.body.classList.add('printing-present'); window.print(); setTimeout(() => document.body.classList.remove('printing-present'), 500); };
$('presentSuppliers').onchange = () => buildPresentation();

// ---------- language ----------
$('langToggle').onclick = () => { applyLang(getLang() === 'he' ? 'en' : 'he'); $('saveState').textContent = '✓ ' + t('saved'); refreshAll(); };
function refreshAll() {
  renderLayers(); renderVenueLibrary(); renderMeasureUi(); renderPresets(); renderGallery(); renderFurniture(); renderMood(); renderStats(); renderInspector(); renderEventSelect(); plan.draw();
  if (currentView === 'inventory') renderInventory();
  if (currentView === 'present') buildPresentation();
}

// ---------- saving ----------
let saveTimer;
function autosave() {
  if (VIEWER) return;
  $('saveState').textContent = t('saving');
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    try { await saveProject(); $('saveState').textContent = '✓ ' + t('saved'); cloud.pushSoon(); } catch { $('saveState').textContent = '⚠'; }
    renderEventSelect();
  }, 600);
}
window.addEventListener('beforeunload', () => { saveProject(); });

// ---------- reactions ----------
let rebuild3d, commitTimer;
function refreshUndo() { $('undoBtn').disabled = $('undoTop').disabled = !canUndo(); $('redoBtn').disabled = $('redoTop').disabled = !canRedo(); }
onChange((reason) => {
  if (reason === 'undo' || reason === 'redo') {
    if (reason === 'undo' ? undo() : redo()) emit('restored');
    return;
  }
  if (reason === 'load') { saveInventory({ stamp: false }); /* event copies pick up corrected inventory sizes */ renderBrief(); renderLayers(); renderMood(); $('lightMood').value = state.mood.light || 'evening'; }
  if (reason === 'venue') renderLayers();
  if (['measure', 'measureMode', 'load'].includes(reason)) renderMeasureUi();
  if (reason === 'mood') renderMood();
  // one user action can fire several changes in a row — record them as a single undo step
  if (reason === 'furniture' || reason === 'placed' || reason === 'venue' || reason === 'curtains') { clearTimeout(commitTimer); commitTimer = setTimeout(() => { commitHistory(); refreshUndo(); }, 0); }
  if (['furniture', 'placed', 'mood', 'load', 'restored'].includes(reason)) renderFurniture();
  refreshUndo();
  if (reason !== 'move') renderInspector();
  if (reason !== 'moodText') { plan.draw(); if (reason !== 'move') renderStats(); }
  if (show3d()) {
    if (reason === 'move' || reason === 'select') view3d.sync();
    else if (['placed', 'furniture', 'venue', 'mood', 'load', 'restored', 'curtains'].includes(reason)) { clearTimeout(rebuild3d); rebuild3d = setTimeout(() => view3d.rebuild(), 120); }
  }
  if (reason !== 'select' && reason !== 'move') autosave();
});
onChange((reason) => { if (reason === 'select') renderSidebarPalette(); });

window.addEventListener('resize', () => { plan.resize(); view3d.resize(); });

// ---------- start ----------
applyLang();
renderVenueLibrary();
renderPresets();
renderGallery();
initInventory(toast);
initMood(toast);
(async () => {
  if (VIEWER) {
    document.body.classList.add('viewer');
    try { load(await unpackShare()); } catch (e) { $('planView').insertAdjacentHTML('beforeend', `<div class="share-error">${t(e.cut ? 'shareCut' : 'shareBroken')}</div>`); }
    showView('split');
    new ResizeObserver(() => { plan.resize(); plan.fit(); }).observe($('planCanvas'));
    setTimeout(() => { plan.resize(); plan.fit(); view3d.resize(); }, 600); return;
  }
  const ok = await restoreLastProject().catch(() => false);
  if (!ok) newProject(t('newEventName'));
  await saveProject().catch(() => {});
  renderEventSelect();
  plan.resize();
  plan.fit();
})();

$('seatsToggle').onchange = () => plan.draw();

// ---------- seat suggestions (ghosts) ----------
import('./suggest.js').then(({ suggestSeats }) => {
  const setG = (g) => { plan.setGhosts(g); $('ghostTools').classList.toggle('hidden', !g.length); };
  let current = [];
  $('suggestSeats').onclick = () => {
    const have = state.placed.reduce((s, p) => s + seatsOf(itemOf(p)), 0), need = Math.max(0, (+state.brief?.guests || 0) - have);
    current = suggestSeats(need || Infinity);
    setG(current);
    toast(current.length ? t('ghostFound', { n: current.length, seats: current.reduce((s, g) => s + g.seats, 0) }) : t('ghostNone'));
  };
  const accept = (list) => {
    for (const g of list) { const f = furnitureFor(g.inv); state.placed.push({ id: newId('p'), itemId: f.id, x: Math.round(g.x), y: Math.round(g.y), rot: Math.round(g.rot) }); }
    current = current.filter((g) => !list.includes(g)); emit('placed'); setG(current);
  };
  $('planCanvas').addEventListener('ghost-accept', (e) => accept(e.detail));
  $('ghostAll').onclick = () => accept([...current]);
  $('ghostClear').onclick = () => { current = []; setG([]); };
});

// ---------- view-only share link ----------
$('shareLink').onclick = async () => {
  closeMenu();
  const url = await packShare();
  try { await navigator.clipboard.writeText(url); toast(t('shareCopied')); } catch { prompt(t('shareCopy'), url); }
};

// ---------- backup everything / restore on another computer ----------
$('backupAll').onclick = async () => {
  closeMenu();
  download(`event-studio-backup-${new Date().toISOString().slice(0, 10)}.json`, await backupAll(), 'application/json');
  try { localStorage.setItem('rk-last-backup', String(Date.now())); } catch { /* ignore */ }
  toast(t('backupDone'));
};
$('restoreAll').onchange = async (e) => {
  const f = e.target.files[0]; e.target.value = ''; closeMenu(); if (!f) return;
  try {
    const n = await restoreAll(await f.text());
    toast(t('restoreDone', { n }));
    setTimeout(() => location.reload(), 1200); // reload so the restored inventory and events are picked up
  } catch { toast(t('restoreBad')); }
};
// a gentle reminder when the last backup is over a week old
(() => {
  if (VIEWER) return;
  let last = 0; try { last = +localStorage.getItem('rk-last-backup') || 0; } catch { /* ignore */ }
  if (Date.now() - last > 7 * 864e5) setTimeout(() => toast(t('backupRemind')), 4000);
})();

// ---------- text notes on the plan ----------
$('addNote').onclick = () => {
  const text = prompt(t('notePrompt'), '');
  if (!text || !text.trim()) return;
  const f = addFurniture({ kind: 'note', name: t('noteName'), w: 160, d: 90, h: 0, seats: 0, color: 'rgba(255,255,255,0.9)' }, 0);
  const p = plan.placeAtCenter(f); p.label = text.trim(); emit('placed');
  toast(t('noteHint'));
};

// ---------- adapt this design to another hall: five layout ideas, each opens as a new sketch ----------
const ADAPT_STYLES = ['islands', 'perimeter', 'centralBar', 'axis', 'zones'];
let adaptRun = null;
async function adaptVenueList() {
  const others = (await listProjects()).filter((p) => p.id !== state.id && p.venue?.segments?.length);
  const lib = VENUE_LIBRARY.map((v, i) => `<option value="lib:${i}">${esc(getLang() === 'he' ? v.he : v.en)}</option>`);
  const ev = others.map((p) => `<option value="ev:${p.id}">${esc(t('adaptFromEvent', { name: eventLabel(p.eventName) }))}</option>`);
  $('adaptVenue').innerHTML = [...lib, ...ev].join('');
}
async function adaptTarget(v) {
  if (v.startsWith('lib:')) {
    const L = VENUE_LIBRARY[+v.slice(4)];
    const venue = parseVenue(await (await fetch(L.file)).text());
    venue.wallHeight = state.venue?.wallHeight || 320;
    if (LOOKS[L.look]) Object.assign(venue, { look: L.look, wallHeight: LOOKS[L.look].wallHeight });
    return { venue, name: (getLang() === 'he' ? L.he : L.en).split(/\s[—(]/)[0] };
  }
  const p = (await listProjects()).find((x) => x.id === v.slice(3));
  return { venue: structuredClone(p.venue), name: p.brief?.venueName || eventLabel(p.eventName) };
}
$('adaptBtn').onclick = async () => {
  if (!state.placed.length) { toast(t('adaptEmpty')); return; }
  await adaptVenueList(); $('adaptOptions').innerHTML = ''; $('adaptDialog').showModal();
};
$('adaptClose').onclick = () => $('adaptDialog').close();
$('adaptGo').onclick = async () => {
  const target = await adaptTarget($('adaptVenue').value).catch(() => null);
  if (!target) { toast(t('adaptNoVenue')); return; }
  // the pieces of this design, as many as are on the plan now (text notes stay behind)
  const counts = new Map();
  for (const p of state.placed) { const f = itemOf(p); if (f && f.kind !== 'note') counts.set(f, (counts.get(f) || 0) + 1); }
  const items = [...counts].map(([f, qty]) => ({ f, qty })), total = [...counts.values()].reduce((a, b) => a + b, 0);
  $('adaptOptions').innerHTML = `<p class="hint">${t('adaptWorking')}</p>`;
  await new Promise((r) => setTimeout(r, 30));
  const keep = { venue: state.venue, placed: state.placed };
  const options = [];
  try {
    for (const style of ADAPT_STYLES) {
      state.venue = target.venue; state.placed = [];
      const r = composeDesign(items, { style, dry: true });
      state.placed = r.placed;
      const seats = r.placed.reduce((s, p) => s + seatsOf(itemOf(p)), 0);
      options.push({ style, placed: r.placed, seats, count: r.placed.length, img: plan.snapshotPlan(900, 620) });
      await new Promise((res) => setTimeout(res, 0));
    }
  } finally { state.venue = keep.venue; state.placed = keep.placed; plan.draw(); }
  adaptRun = { target, options };
  $('adaptOptions').innerHTML = options.map((o, i) => `<figure class="adapt-card">
    <img src="${o.img}" alt="">
    <figcaption><strong>${t('style_' + o.style)}</strong><span>${t('styleDesc_' + o.style)}</span>
    <small>${t('adaptStats', { n: o.count, total, seats: o.seats })}</small>
    <button class="primary" data-open="${i}">${t('adaptOpen')}</button></figcaption></figure>`).join('');
};
$('adaptOptions').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-open]'); if (!b || !adaptRun) return;
  const o = adaptRun.options[+b.dataset.open], { target } = adaptRun;
  await saveProject(); // the current design is saved and left untouched
  const base = JSON.parse(serialize());
  load({ ...base, id: newId('ev'), eventName: `${eventLabel(state.eventName)} · ${target.name} · ${t('style_' + o.style)}`, brief: { ...base.brief, venueName: target.name }, venue: structuredClone(target.venue), placed: o.placed.map((p) => ({ ...p })), measures: [], renders: [] });
  await saveProject(); afterOpen(); $('adaptDialog').close(); showView('plan');
  toast(t('adaptOpened'));
});

// hall look: the real finishes of a known hall in 3D (raises the walls to that hall's height the first time)
$('venueLook').addEventListener('change', (e) => {
  if (!state.venue) return;
  const k = e.target.value; state.venue.look = k; // '' = plain, chosen on purpose
  if (LOOKS[k] && (state.venue.wallHeight || 320) === 320) state.venue.wallHeight = LOOKS[k].wallHeight;
  emit('venue'); if (k) toast(t('lookOn'));
});

// Seats per piece — one place for both seat fields (side panel and furniture list).
// Tables built in the app get that many chairs drawn; any other piece just counts that many people.
// The number applies to every copy of that piece in the event (and becomes the inventory default).
function setPieceSeats(it, value) {
  const v = Math.max(0, Math.round(+value || 0));
  const before = state.placed.reduce((s, p) => s + seatsOf(itemOf(p)), 0);
  if (!it.invId && ['roundTable', 'rectTable'].includes(it.kind)) { it.seats = v; delete it.seatCount; }
  else {
    for (const f of state.furniture) if (f === it || (it.invId && f.invId === it.invId)) f.seatCount = v;
    const inv = INVENTORY.find((x) => x.id === it.invId);
    if (inv) { inv.seatCount = v; saveInventory(); }
  }
  emit('furniture');
  const copies = state.placed.filter((p) => { const f = itemOf(p); return f === it || (it.invId && f?.invId === it.invId); }).length;
  const after = state.placed.reduce((s, p) => s + seatsOf(itemOf(p)), 0);
  toast(t('seatsUpdatedAll', { n: v, copies, diff: (after - before >= 0 ? '+' : '') + (after - before), total: after }));
}

// ---------- item count: everything on the plan, grouped by supplier ----------
function countRows() {
  const by = new Map();
  for (const p of state.placed) {
    const f = itemOf(p); if (!f || f.kind === 'note') continue;
    const key = f.invId || f.id, r = by.get(key) || { f, n: 0, seats: 0 };
    r.n++; r.seats += seatsOf(f); by.set(key, r);
  }
  const rows = [...by.values()].map((r) => {
    const inv = INVENTORY.find((x) => x.id === r.f.invId);
    return { ...r, name: itemName(r.f), supplier: inv?.supplier || r.f.supplier || '', sku: inv?.sku || r.f.sku || '', stock: inv?.stock ?? null, size: `${r.f.w}×${r.f.d}×${r.f.h}`, photo: r.f.photo };
  });
  rows.sort((a, b) => (a.supplier || 'ת').localeCompare(b.supplier || 'ת') || b.n - a.n);
  return rows;
}
function openCount() {
  const rows = countRows(), total = rows.reduce((s, r) => s + r.n, 0), seats = rows.reduce((s, r) => s + r.seats, 0);
  const groups = [...new Set(rows.map((r) => r.supplier))];
  $('countBody').innerHTML = !rows.length ? `<p class="hint">${t('countEmpty')}</p>` : `<p class="hint">${t('countSummary', { n: total, kinds: rows.length, seats })}</p>` + groups.map((g) => `
    <h3>${esc(g || t('countNoSupplier'))} <small>· ${rows.filter((r) => r.supplier === g).reduce((s, r) => s + r.n, 0)}</small></h3>
    <table class="count-table"><thead><tr><th></th><th>${t('countItem')}</th><th>${t('countQty')}</th><th>${t('countStock')}</th><th>${t('countSku')}</th><th>${t('countSeats')}</th></tr></thead><tbody>
    ${rows.filter((r) => r.supplier === g).map((r) => `<tr class="${r.stock && r.n > r.stock ? 'over' : ''}">
      <td>${r.photo ? `<img src="${r.photo}" alt="">` : ''}</td><td>${esc(r.name)}<div class="hint">${r.size} cm</div></td>
      <td><b>${r.n}</b></td><td>${r.stock ?? '—'}${r.stock && r.n > r.stock ? ` ⚠ ${t('countOver', { n: r.n - r.stock })}` : ''}</td><td>${esc(r.sku || '—')}</td><td>${r.seats || '—'}</td></tr>`).join('')}
    </tbody></table>`).join('');
  const cs = state.curtains || [];
  if (cs.length) $('countBody').insertAdjacentHTML('beforeend', `<h3>🪟 ${t('curtainsTitle')} <small>· ${cs.length}</small></h3>
    <table class="count-table"><thead><tr><th>${t('countItem')}</th><th>${t('curtainLenCol')}</th><th>${t('curtainHeight')}</th><th>${t('curtainFabric')}</th><th>${t('curtainFabricNeed')}</th></tr></thead><tbody>
    ${cs.map((c) => { const L = plan.curtainLength(c) / 100; return `<tr><td><span class="sw-dot" style="background:${c.color}"></span> ${esc(c.name)}</td><td>${L.toFixed(2)} m</td><td>${(c.height / 100).toFixed(2)} m</td><td>${t('fabric_' + c.fabric)}</td><td><b>${(L * (c.fullness || 2)).toFixed(2)} m</b> (×${c.fullness || 2})</td></tr>`; }).join('')}
    </tbody></table><p class="hint">${t('curtainTotal', { len: cs.reduce((s, c) => s + plan.curtainLength(c), 0) / 100 > 0 ? (cs.reduce((s, c) => s + plan.curtainLength(c), 0) / 100).toFixed(2) : '0', fab: cs.reduce((s, c) => s + (plan.curtainLength(c) / 100) * (c.fullness || 2), 0).toFixed(2) })}</p>`);
  $('countDialog').showModal();
}
$('countBtn').onclick = openCount; $('countBtn2').onclick = openCount; $('countTop').onclick = openCount;
$('countClose').onclick = () => $('countDialog').close();
$('countCopy').onclick = async () => {
  const rows = countRows(), groups = [...new Set(rows.map((r) => r.supplier))];
  const txt = [`${eventLabel(state.eventName)}${state.brief?.date ? ' · ' + state.brief.date : ''}`, ...groups.flatMap((g) => ['', `*${g || t('countNoSupplier')}*`, ...rows.filter((r) => r.supplier === g).map((r) => `${r.n} × ${r.name}${r.sku ? ` (${t('countSku')} ${r.sku})` : ''}`)]), '', t('countSummary', { n: rows.reduce((s, r) => s + r.n, 0), kinds: rows.length, seats: rows.reduce((s, r) => s + r.seats, 0) }),
    ...((state.curtains || []).length ? ['', `*${t('curtainsTitle')}*`, ...state.curtains.map((c) => { const L = plan.curtainLength(c) / 100; return `${c.name}: ${L.toFixed(2)} m × ${(c.height / 100).toFixed(2)} m · ${t('fabric_' + c.fabric)} ${c.color} · ${t('curtainFabricNeed')} ${(L * (c.fullness || 2)).toFixed(2)} m`; })] : [])].join('\n');
  try { await navigator.clipboard.writeText(txt); toast(t('countCopied')); } catch { prompt(t('countCopy'), txt); }
};
$('countCsv').onclick = () => {
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [[t('countSupplier'), t('countItem'), t('countSku'), t('countQty'), t('countStock'), t('countSize'), t('countSeats')].map(q).join(','),
    ...countRows().map((r) => [r.supplier, r.name, r.sku, r.n, r.stock ?? '', r.size, r.seats].map(q).join(',')),
    ...(state.curtains || []).map((c) => { const L = plan.curtainLength(c) / 100; return [t('curtainsTitle'), `${c.name} · ${t('fabric_' + c.fabric)} ${c.color}`, '', `${L.toFixed(2)} m`, '', `${t('curtainHeight')} ${(c.height / 100).toFixed(2)} m`, `${t('curtainFabricNeed')} ${(L * (c.fullness || 2)).toFixed(2)} m`].map(q).join(','); })];
  download(`${fileBase()} - items.csv`, '\ufeff' + lines.join('\r\n'), 'text/csv'); // BOM so Excel reads Hebrew
};

// ---------- cloud backup (Google Drive) ----------
function renderCloud(s) {
  const on = cloud.cloudOn(), info = cloud.cloudInfo();
  const label = !on ? t('cloudOffBtn') : s === 'syncing' || s === 'pending' ? t('cloudSyncing') : cloud.signedIn() ? t('cloudSynced', { time: info.last ? new Date(info.last).toLocaleTimeString(getLang() === 'he' ? 'he-IL' : 'en-GB', { hour: '2-digit', minute: '2-digit' }) : '' }) : t('cloudSignIn');
  $('cloudBtn').textContent = label;
  $('cloudBtn').classList.toggle('warn', on && !cloud.signedIn());
  $('cloudSetup').classList.toggle('hidden', cloud.hasClientId());
  $('cloudState').textContent = !cloud.hasClientId() ? '' : on ? (info.last ? t('cloudLast', { when: new Date(info.last).toLocaleString(getLang() === 'he' ? 'he-IL' : 'en-GB') }) : t('cloudConnected')) : t('cloudReady');
  $('cloudOff').classList.toggle('hidden', !on);
  $('cloudSync').classList.toggle('hidden', !cloud.hasClientId());
}
document.addEventListener('cloud-status', (e) => renderCloud(e.detail));
async function cloudSyncNow() {
  try {
    await cloud.signIn();
    const r = await cloud.syncAll();
    renderEventSelect(); if ($('cloudDialog').open) $('cloudDialog').close();
    toast(t('cloudDone', { up: r.up, down: r.down }));
    if (r.reloadInv) { reloadInventory(); document.dispatchEvent(new CustomEvent('inventory-changed')); emit('furniture'); } // the inventory came from another device
  } catch (e) {
    toast(t(e.setup ? 'cloudNeedsSetup' : e.offline ? 'cloudOffline' : e.expired || e.signin ? 'cloudSignInAgain' : 'cloudFailed'));
    if (e.setup) { renderCloud(); $('cloudDialog').showModal(); }
  }
  renderCloud();
}
const openCloud = () => { closeMenu(); renderCloud(); $('cloudDialog').showModal(); };
$('cloudBtn').onclick = () => (cloud.cloudOn() && cloud.hasClientId() ? cloudSyncNow() : openCloud());
$('cloudMenu').onclick = openCloud;
$('cloudClose').onclick = () => $('cloudDialog').close();
$('cloudSync').onclick = () => cloudSyncNow();
$('cloudSaveId').onclick = () => { const v = $('cloudClientId').value.trim(); if (!/apps\.googleusercontent\.com$/.test(v)) { toast(t('cloudBadId')); return; } cloud.setClientId(v); renderCloud(); cloudSyncNow(); };
$('cloudOff').onclick = () => { cloud.signOut(); renderCloud(); toast(t('cloudDisconnected')); };
onChange(async (reason) => { if (reason === 'cloud-deleted') { if (!(await restoreLastProject())) { newProject(t('newEventName')); await saveProject(); } afterOpen(); } });
if (!VIEWER) renderCloud();

// eraser for the venue drawing
$('eraseBtn').addEventListener('click', () => {
  if (!state.venue) { toast(t('eraseNoVenue')); return; }
  if (plan.isMeasuring()) { plan.toggleMeasure(false); }
  if (plan.toggleEraser()) toast(t('eraseHint'));
  renderMeasureUi();
});
$('eraseSize').addEventListener('input', (e) => plan.setEraseSize(+e.target.value));

// ---------- curtain plan ----------
const FABRICS = ['sheer', 'linen', 'velvet', 'blackout'];
function renderCurtainPanel(box, c) {
  box.classList.remove('hidden');
  const len = plan.curtainLength(c) / 100, fab = len * (c.fullness || 2);
  const swatches = [...new Set([...(state.mood.palette || []), '#f4efe6', '#ffffff', '#1b1918', '#5a1f2a', '#7a3416', '#2a2f4a'])].slice(0, 12);
  box.innerHTML = `<strong>🪟 ${t('curtainTitle')}</strong>
    <label>${t('label')}<input type="text" data-c="name" value="${esc(c.name || '')}"></label>
    <div class="curtain-dims">
      <div><b>${t('curtainTotalLen')}</b> ${len.toFixed(2)} ${t('m')}</div>
      <div><b>${t('curtainHeightLbl')}</b> ${(c.height / 100).toFixed(2)} ${t('m')}</div>
      ${c.pts.length > 2 ? `<div><b>${t('curtainSections')}</b> ${c.pts.slice(1).map((q, i) => (Math.hypot(q.x - c.pts[i].x, q.y - c.pts[i].y) / 100).toFixed(2)).join(' + ')} ${t('m')}</div>` : ''}
      <div><b>${t('curtainFabricLbl')}</b> ${fab.toFixed(2)} ${t('m')} (×${c.fullness || 2}) · ${((len * (c.height / 100)) || 0).toFixed(1)} ${t('sqm')}</div>
    </div>
    <label>${t('curtainHeight')}<input type="number" data-c="height" value="${c.height}" min="50"></label>
    <label>${t('curtainFabric')}<select data-c="fabric">${FABRICS.map((f) => `<option value="${f}" ${c.fabric === f ? 'selected' : ''}>${t('fabric_' + f)}</option>`).join('')}</select></label>
    <label>${t('curtainFull')}<select data-c="fullness">${[1, 1.5, 2, 2.5, 3].map((v) => `<option value="${v}" ${+c.fullness === v ? 'selected' : ''}>×${v}</option>`).join('')}</select></label>
    <label>${t('curtainColor')}<input type="color" data-c="color" value="${c.color || '#f4efe6'}"></label>
    <div class="swatches">${swatches.map((s) => `<button class="sw" data-sw="${s}" style="background:${s}" title="${s}"></button>`).join('')}</div>
    ${c.pts.length > 2 && plan.getSelectedSeg() >= 0 ? `<div class="row"><button data-a="delseg">${t('curtainDelSeg', { len: (Math.hypot(c.pts[plan.getSelectedSeg() + 1].x - c.pts[plan.getSelectedSeg()].x, c.pts[plan.getSelectedSeg() + 1].y - c.pts[plan.getSelectedSeg()].y) / 100).toFixed(2) })}</button></div>` : ''}
    <div class="hint">${t('curtainSegHint')}</div>
    <div class="row"><button data-a="del" class="danger">${t('curtainDelAll')}</button></div>`;
  box.querySelector('[data-a=delseg]')?.addEventListener('click', () => plan.deleteCurtainSeg(c.id, plan.getSelectedSeg()));
  box.querySelectorAll('[data-c]').forEach((inp) => (inp.onchange = () => { const k = inp.dataset.c; plan.updateCurtain(c.id, { [k]: ['height', 'fullness'].includes(k) ? +inp.value : inp.value }); renderInspector(); }));
  box.querySelectorAll('[data-sw]').forEach((b) => (b.onclick = () => { plan.updateCurtain(c.id, { color: b.dataset.sw }); renderInspector(); }));
  box.querySelector('[data-a=del]').onclick = () => plan.deleteCurtain(c.id);
}
$('curtainBtn').addEventListener('click', () => {
  if (plan.isMeasuring()) plan.toggleMeasure(false);
  if (plan.isErasing()) plan.toggleEraser(false);
  if (plan.toggleCurtainTool()) toast(t('curtainHint'));
  renderMeasureUi();
});
onChange((reason) => { if (reason === 'curtain-select' || reason === 'curtains') renderInspector(); });
