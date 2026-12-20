'use strict';

/* ===== Estado ===== */
const STORAGE_KEY = 'compras.v1';
const SECTIONS = [
  'Hortifrúti', 'Padaria', 'Açougue e peixaria', 'Frios e laticínios', 'Mercearia',
  'Bebidas', 'Congelados', 'Limpeza', 'Higiene', 'Farmácia', 'Casa e outros'
];
const UNITS = { un: { base: 'un', f: 1 }, g: { base: 'kg', f: 0.001 }, kg: { base: 'kg', f: 1 },
  mL: { base: 'L', f: 0.001 }, L: { base: 'L', f: 1 } };

function blankState() {
  return {
    version: 1, items: [], catalog: {}, stores: [], currentStore: null,
    defaultDest: 'BH', lastBackup: null,
    calc: [blankCalc(), blankCalc()]
  };
}
function blankCalc() { return { name: '', price: '', qty: '', unit: 'g', packs: '1' }; }

let state = load();
let filter = 'all';
let nextDest = state.defaultDest;

function load() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return blankState();
    return Object.assign(blankState(), JSON.parse(raw));
  } catch (e) { return blankState(); }
}
function save() { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); }

/* ===== Utilidades ===== */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const norm = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const num = v => { const n = parseFloat(String(v).replace(/\s/g, '').replace(',', '.')); return isFinite(n) ? n : NaN; };
const brl = n => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const fmtN = n => n.toLocaleString('pt-BR', { maximumFractionDigits: 3 });
const destClass = d => (d === '7L' ? 'sl' : 'bh');
const storeName = id => (state.stores.find(s => s.id === id) || {}).name || 'loja removida';
const fmtDate = iso => new Date(iso).toLocaleDateString('pt-BR');

function unitPrice(p) {
  const u = UNITS[p.unit]; const price = num(p.price); const qty = num(p.qty); const packs = num(p.packs || 1) || 1;
  if (!u || !(price > 0) || !(qty > 0)) return null;
  return { value: price / (qty * u.f * packs), base: u.base };
}

/* ===== Interpretação do texto (digitado ou ditado) ===== */
const DEST_RE = /(?:^|\s)(?:para|pra|p\/)?\s*(bh|belo horizonte|7\s?l|sete lagoas)\.?$/i;
function destFrom(word) { return /bh|belo/i.test(word) ? 'BH' : '7L'; }

function parseInput(text, fallbackDest) {
  let t = text.trim().replace(/[.!]+$/, '');
  let dest = fallbackDest;
  const m = t.match(DEST_RE);
  if (m) { dest = destFrom(m[1]); t = t.slice(0, m.index).trim(); }
  return t.split(/\s*[,;\n]\s*|\s+e\s+/i)
    .map(s => s.trim().replace(/[.!]+$/, ''))
    .filter(Boolean)
    .map(s => {
      let d = dest; const mm = s.match(DEST_RE);
      if (mm) { d = destFrom(mm[1]); s = s.slice(0, mm.index).trim(); }
      return s ? { name: cap(s), dest: d } : null;
    }).filter(Boolean);
}

/* ===== Operações da lista ===== */
function catEntry(name) {
  const k = norm(name);
  if (!state.catalog[k]) state.catalog[k] = { name, dest: 'BH', section: '', prices: [] };
  return state.catalog[k];
}

function addItems(parsed) {
  let added = 0, revived = 0, dup = 0;
  for (const p of parsed) {
    const k = norm(p.name);
    const existing = state.items.find(i => norm(i.name) === k);
    const cat = catEntry(p.name);
    if (existing) {
      if (existing.checked) { existing.checked = false; existing.checkedAt = null; existing.dest = p.dest; revived++; }
      else dup++;
      continue;
    }
    cat.dest = p.dest;
    state.items.push({ id: uid(), name: cat.name, dest: p.dest, section: cat.section || '',
      checked: false, checkedAt: null, addedAt: Date.now() });
    added++;
  }
  save(); render();
  if (dup && !added && !revived) toast('Já está na lista.');
}

function toggleItem(id) {
  const it = state.items.find(i => i.id === id); if (!it) return;
  it.checked = !it.checked; it.checkedAt = it.checked ? Date.now() : null;
  save(); render();
}

function snapshot() { return JSON.stringify(state); }
function restore(snap) { state = JSON.parse(snap); save(); render(); renderConfig(); }

/* ===== Renderização da lista ===== */
function lastPriceText(name) {
  const c = state.catalog[norm(name)]; if (!c || !c.prices.length) return '';
  const here = state.currentStore ? c.prices.filter(p => p.store === state.currentStore) : [];
  const p = (here.length ? here : c.prices).slice(-1)[0];
  const up = unitPrice(p);
  let t = `${brl(num(p.price))}`;
  if (up && p.unit !== 'un') t += ` · ${brl(up.value)}/${up.base}`;
  if (!here.length || !state.currentStore) t += ` · ${storeName(p.store)}`;
  return t;
}

function itemHTML(it) {
  const meta = lastPriceText(it.name);
  return `<li class="item ${destClass(it.dest)} ${it.checked ? 'done' : ''}" data-id="${it.id}">
    <span class="check">${it.checked ? '✓' : ''}</span>
    <div class="main"><div class="name">${esc(it.name)}</div>${meta ? `<div class="meta">${esc(meta)}</div>` : ''}</div>
    <span class="tag">${it.dest}</span>
    <button class="more" data-edit="${it.id}" aria-label="Detalhes de ${esc(it.name)}">⋯</button>
  </li>`;
}

function render() {
  const list = $('#list');
  const visible = state.items.filter(i => filter === 'all' || i.dest === filter);
  const open = visible.filter(i => !i.checked);
  const done = visible.filter(i => i.checked).sort((a, b) => a.checkedAt - b.checkedAt);
  let html = '';
  const groups = ['', ...SECTIONS];
  const used = groups.filter(g => open.some(i => (i.section || '') === g));
  for (const g of used) {
    if (used.length > 1 || g) html += `<li class="section-title">${esc(g || 'Sem seção')}</li>`;
    html += open.filter(i => (i.section || '') === g).sort((a, b) => a.addedAt - b.addedAt).map(itemHTML).join('');
  }
  if (done.length) {
    html += `<li class="section-title done-title">No carrinho (${done.length})</li>`;
    html += done.map(itemHTML).join('');
  }
  list.innerHTML = html;
  $('#empty').hidden = visible.length > 0;
  $('#btnClear').hidden = !state.items.some(i => i.checked);
  renderStoreSelect();
  renderDatalist();
  const dt = $('#destToggle');
  dt.textContent = nextDest; dt.className = 'dest-toggle ' + destClass(nextDest);
}

function renderStoreSelect() {
  const sel = $('#storeSelect');
  sel.innerHTML = `<option value="">— escolher —</option>` +
    state.stores.map(s => `<option value="${s.id}" ${s.id === state.currentStore ? 'selected' : ''}>${esc(s.name)}</option>`).join('') +
    `<option value="__new">+ Nova loja…</option>`;
}
function renderDatalist() {
  $('#catalogNames').innerHTML = Object.values(state.catalog)
    .map(c => `<option value="${esc(c.name)}"></option>`).join('');
}

/* ===== Folha de detalhes do item ===== */
function openSheet(html) {
  $('#sheetContent').innerHTML = html;
  $('#sheet').hidden = false;
}
function closeSheet() { $('#sheet').hidden = true; $('#sheetContent').innerHTML = ''; }

function storeOptions(selected) {
  return state.stores.map(s => `<option value="${s.id}" ${s.id === selected ? 'selected' : ''}>${esc(s.name)}</option>`).join('') +
    `<option value="__new">+ Nova loja…</option>`;
}

function historyHTML(cat) {
  if (!cat.prices.length) return '<p class="hint">Nenhum preço registrado.</p>';
  const rows = cat.prices.map((p, idx) => ({ p, idx, up: unitPrice(p) }));
  const bases = {};
  rows.forEach(r => { if (r.up) (bases[r.up.base] = bases[r.up.base] || []).push(r); });
  const bestIdx = new Set(Object.values(bases).map(arr => arr.reduce((a, b) => (b.up.value < a.up.value ? b : a)).idx));
  const showBest = rows.length > 1;
  return `<ul class="history">` + rows.slice().reverse().map(r => `
    <li class="${showBest && bestIdx.has(r.idx) ? 'best' : ''}">
      <div style="display:flex;justify-content:space-between;align-items:center">
        <strong>${brl(num(r.p.price))}${r.up ? ` · ${brl(r.up.value)}/${r.up.base}` : ''}</strong>
        <button class="btn-link" data-delprice="${r.idx}" aria-label="Apagar preço">×</button>
      </div>
      <div class="sub">${esc(storeName(r.p.store))} · ${fmtDate(r.p.date)} · ${fmtN(num(r.p.qty))} ${r.p.unit}${num(r.p.packs) > 1 ? ` × ${r.p.packs}` : ''}${showBest && bestIdx.has(r.idx) ? ' · mais barato' : ''}</div>
    </li>`).join('') + `</ul>`;
}

function openItem(id) {
  const it = state.items.find(i => i.id === id); if (!it) return;
  const cat = catEntry(it.name);
  const last = cat.prices.slice(-1)[0];
  openSheet(`
    <h3>Detalhes</h3>
    <label class="field">Nome<input id="fName" value="${esc(it.name)}"></label>
    <div class="seg">
      <button class="chip bh ${it.dest === 'BH' ? 'active' : ''}" data-setdest="BH">BH</button>
      <button class="chip sl ${it.dest === '7L' ? 'active' : ''}" data-setdest="7L">7L</button>
    </div>
    <label class="field">Seção<select id="fSection">
      <option value="">Sem seção</option>
      ${SECTIONS.map(s => `<option ${s === it.section ? 'selected' : ''}>${s}</option>`).join('')}
    </select></label>

    <h3 style="margin-top:18px">Registrar preço</h3>
    <label class="field">Loja<select id="pStore"><option value="">— escolher —</option>${storeOptions(state.currentStore)}</select></label>
    <div class="row2">
      <label class="field">Preço (R$)<input id="pPrice" inputmode="decimal" placeholder="0,00"></label>
      <label class="field">Quantidade<input id="pQty" inputmode="decimal" value="${last ? esc(last.qty) : '1'}"></label>
      <label class="field">Unidade<select id="pUnit">
        ${Object.keys(UNITS).map(u => `<option ${last ? (u === last.unit ? 'selected' : '') : (u === 'un' ? 'selected' : '')}>${u}</option>`).join('')}
      </select></label>
    </div>
    <button class="btn-primary" id="btnSavePrice">Salvar preço</button>

    <h3 style="margin-top:18px">Histórico de preços</h3>
    <div id="hist">${historyHTML(cat)}</div>

    <div class="sheet-actions">
      <button class="btn-danger" id="btnDelItem">Tirar da lista</button>
      <button class="btn-secondary" id="btnSaveItem">Concluir</button>
    </div>`);

  let dest = it.dest;
  const sheet = $('#sheetContent');
  sheet.onclick = e => {
    const t = e.target;
    if (t.dataset.setdest) {
      dest = t.dataset.setdest;
      $$('[data-setdest]', sheet).forEach(b => b.classList.toggle('active', b.dataset.setdest === dest));
    } else if (t.dataset.delprice !== undefined) {
      if (!confirm('Apagar este preço?')) return;
      cat.prices.splice(+t.dataset.delprice, 1); save();
      $('#hist').innerHTML = historyHTML(cat); render();
    } else if (t.id === 'btnSavePrice') {
      const store = $('#pStore').value;
      const price = num($('#pPrice').value), qty = num($('#pQty').value);
      if (!store) return toast('Escolha a loja.');
      if (!(price > 0)) return toast('Informe o preço.');
      if (!(qty > 0)) return toast('Informe a quantidade.');
      cat.prices.push({ store, price: String(price), qty: String(qty), unit: $('#pUnit').value, packs: '1', date: new Date().toISOString() });
      save(); $('#pPrice').value = ''; $('#hist').innerHTML = historyHTML(cat); render();
      toast('Preço salvo.');
    } else if (t.id === 'btnDelItem') {
      const snap = snapshot();
      state.items = state.items.filter(i => i.id !== id); save(); closeSheet(); render();
      toast(`"${it.name}" saiu da lista.`, () => restore(snap));
    } else if (t.id === 'btnSaveItem') {
      const newName = $('#fName').value.trim() || it.name;
      const section = $('#fSection').value;
      if (norm(newName) !== norm(it.name)) {
        const oldK = norm(it.name), newK = norm(newName);
        if (!state.catalog[newK]) { state.catalog[newK] = Object.assign({}, state.catalog[oldK], { name: newName }); delete state.catalog[oldK]; }
        it.name = newName;
      }
      it.dest = dest; it.section = section;
      const c = catEntry(it.name); c.dest = dest; c.section = section;
      save(); closeSheet(); render(); renderConfig();
    }
  };
  $('#pStore').onchange = e => { if (e.target.value === '__new') { const id2 = newStore(); e.target.innerHTML = `<option value="">— escolher —</option>${storeOptions(id2)}`; } };
}

function newStore() {
  const n = (prompt('Nome da loja (ex.: Supermercado X, 7L):') || '').trim();
  if (!n) return state.currentStore;
  const s = { id: uid(), name: n }; state.stores.push(s); state.currentStore = s.id;
  save(); renderStoreSelect(); renderConfig();
  return s.id;
}

/* ===== Recorrentes ===== */
function openRecorrentes() {
  const onList = new Set(state.items.filter(i => !i.checked).map(i => norm(i.name)));
  const cats = Object.entries(state.catalog).filter(([k]) => !onList.has(k))
    .sort((a, b) => a[1].name.localeCompare(b[1].name, 'pt-BR'));
  openSheet(`
    <h3>Recorrentes</h3>
    ${cats.length ? `<input id="recSearch" class="field" placeholder="Procurar" style="width:100%;padding:12px;border:1.5px solid var(--line);border-radius:12px;margin-bottom:10px">` : ''}
    <div id="recList">${cats.length ? cats.map(([k, c]) => `
      <button class="rec-item ${destClass(c.dest)}" data-rec="${esc(k)}"><span style="flex:1">${esc(c.name)}</span><span class="hint" style="margin:0">${c.dest}</span></button>`).join('')
      : '<p class="hint">Os itens que você adicionar aparecerão aqui para as próximas compras.</p>'}</div>
    <div class="sheet-actions"><span></span><button class="btn-secondary" data-close>Fechar</button></div>`);
  const sheet = $('#sheetContent');
  sheet.onclick = e => {
    const b = e.target.closest('[data-rec]');
    if (b && !b.classList.contains('added')) {
      const c = state.catalog[b.dataset.rec];
      addItems([{ name: c.name, dest: c.dest || state.defaultDest }]);
      b.classList.add('added');
    }
  };
  const s = $('#recSearch');
  if (s) s.oninput = () => { const q = norm(s.value); $$('[data-rec]', sheet).forEach(b => { b.style.display = norm(b.textContent).includes(q) ? '' : 'none'; }); };
}

/* ===== Calculadora ===== */
function renderCalc() {
  const rows = state.calc;
  const ups = rows.map(unitPrice);
  const valid = ups.map((u, i) => ({ u, i, r: rows[i] })).filter(x => x.u);
  const bases = [...new Set(valid.map(x => x.u.base))];
  let bestI = -1;
  if (valid.length >= 2 && bases.length === 1) bestI = valid.reduce((a, b) => (b.u.value < a.u.value ? b : a)).i;

  $('#calcRows').innerHTML = rows.map((r, i) => `
    <div class="calc-row ${i === bestI ? 'best' : ''}" data-i="${i}">
      <div class="full"><strong>Produto ${String.fromCharCode(65 + i)}</strong>${rows.length > 2 ? `<button class="x" data-rm="${i}" aria-label="Remover">×</button>` : ''}</div>
      <label class="full" style="display:block">Nome (opcional)<input data-k="name" value="${esc(r.name)}" placeholder="ex.: marca"></label>
      <label>Preço (R$)<input data-k="price" inputmode="decimal" value="${esc(r.price)}" placeholder="0,00"></label>
      <label>Embalagens<input data-k="packs" inputmode="numeric" value="${esc(r.packs)}"></label>
      <label>Quantidade<input data-k="qty" inputmode="decimal" value="${esc(r.qty)}" placeholder="ex.: 500"></label>
      <label>Unidade<select data-k="unit">${Object.keys(UNITS).map(u => `<option ${u === r.unit ? 'selected' : ''}>${u}</option>`).join('')}</select></label>
      <div class="full unitprice">${ups[i] ? `${brl(ups[i].value)} por ${ups[i].base}` : '&nbsp;'}</div>
    </div>`).join('');
  renderCalcResult(valid, bases, bestI);
}

function renderCalcResult(valid, bases, bestI) {
  const out = $('#calcResult');
  const label = i => state.calc[i].name ? `${String.fromCharCode(65 + i)} (${esc(state.calc[i].name)})` : String.fromCharCode(65 + i);
  if (valid.length < 2) { out.innerHTML = ''; return; }
  if (bases.length > 1) { out.innerHTML = 'Unidades incompatíveis: não se compara peso com volume ou com unidade.'; return; }
  const best = valid.find(x => x.i === bestI);
  const base = best.u.base;
  let html = `<div class="win">Mais barato: ${label(bestI)}, ${brl(best.u.value)} por ${base}.</div>`;
  valid.filter(x => x.i !== bestI).sort((a, b) => a.u.value - b.u.value).forEach(x => {
    const diff = x.u.value - best.u.value; const pct = diff / best.u.value * 100;
    html += diff < 1e-9
      ? `<div>${label(x.i)} sai pelo mesmo preço.</div>`
      : `<div>${label(x.i)} custa ${fmtN(Math.round(pct * 10) / 10)}% a mais (${brl(diff)} por ${base}).</div>`;
  });
  out.innerHTML = html;
}

/* ===== Ajustes ===== */
function renderConfig() {
  $('#storeList').innerHTML = state.stores.length
    ? state.stores.map(s => `<li><span>${esc(s.name)}</span><button data-delstore="${s.id}" aria-label="Remover loja">×</button></li>`).join('')
    : '<li class="hint">Nenhuma loja cadastrada.</li>';
  $$('[data-default]').forEach(b => b.classList.toggle('active', b.dataset.default === state.defaultDest));
  $('#lastBackup').textContent = state.lastBackup ? `Última exportação: ${fmtDate(state.lastBackup)}.` : 'Nenhuma exportação feita ainda.';
  const cats = Object.entries(state.catalog).sort((a, b) => a[1].name.localeCompare(b[1].name, 'pt-BR'));
  $('#catalogList').innerHTML = cats.length
    ? cats.map(([k, c]) => `<li><span>${esc(c.name)} <span class="hint">· ${c.prices.length} preço(s)</span></span><button data-delcat="${esc(k)}" aria-label="Esquecer">×</button></li>`).join('')
    : '<li class="hint">Vazio.</li>';
}

/* ===== Cópia de segurança ===== */
async function exportBackup() {
  const date = new Date().toISOString().slice(0, 10);
  const data = JSON.stringify(Object.assign({}, state, { exportedAt: new Date().toISOString() }), null, 1);
  const file = new File([data], `compras-backup-${date}.json`, { type: 'application/json' });
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: 'Cópia das compras' });
    } else {
      const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    }
    state.lastBackup = new Date().toISOString(); save(); renderConfig();
  } catch (e) {
    if (e && e.name !== 'AbortError') toast('Não foi possível exportar.');
  }
}

function importBackup(file) {
  const r = new FileReader();
  r.onload = () => {
    try {
      const data = JSON.parse(r.result);
      if (!Array.isArray(data.items) || typeof data.catalog !== 'object') throw new Error('formato');
      if (!confirm('Substituir todos os dados deste telefone pela cópia?')) return;
      delete data.exportedAt;
      state = Object.assign(blankState(), data); save();
      nextDest = state.defaultDest; render(); renderConfig(); renderCalc();
      toast('Cópia restaurada.');
    } catch (e) { toast('Arquivo inválido.'); }
  };
  r.readAsText(file);
}

/* ===== Aviso com desfazer ===== */
let toastTimer;
function toast(msg, undo) {
  const el = $('#toast');
  el.innerHTML = `<span>${esc(msg)}</span>${undo ? '<button>Desfazer</button>' : ''}`;
  el.hidden = false;
  if (undo) el.querySelector('button').onclick = () => { el.hidden = true; undo(); };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, undo ? 6000 : 2200);
}

/* ===== Tela acesa durante a compra ===== */
let wakeLock = null;
async function keepAwake() {
  try {
    if ('wakeLock' in navigator && document.visibilityState === 'visible' && !wakeLock) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    }
  } catch (e) { /* sem suporte: segue normalmente */ }
}

/* ===== Eventos ===== */
function showView(v) {
  $$('.tab').forEach(t => t.classList.toggle('active', t.dataset.view === v));
  $$('.view').forEach(s => s.classList.toggle('active', s.id === 'view-' + v));
  document.body.classList.toggle('no-addbar', v !== 'lista');
  if (v === 'calc') renderCalc();
  if (v === 'config') renderConfig();
  window.scrollTo(0, 0);
}

$$('.tab').forEach(t => t.onclick = () => showView(t.dataset.view));

$$('[data-filter]').forEach(b => b.onclick = () => {
  filter = b.dataset.filter;
  $$('[data-filter]').forEach(x => x.classList.toggle('active', x === b));
  render();
});

$('#list').onclick = e => {
  const ed = e.target.closest('[data-edit]');
  if (ed) return openItem(ed.dataset.edit);
  const li = e.target.closest('.item');
  if (li) toggleItem(li.dataset.id);
};

$('#btnClear').onclick = () => {
  const snap = snapshot();
  const n = state.items.filter(i => i.checked).length;
  state.items = state.items.filter(i => !i.checked); save(); render();
  toast(`${n} item(ns) retirado(s).`, () => restore(snap));
};

$('#btnRecorrentes').onclick = openRecorrentes;

$('#addBar').onsubmit = e => {
  e.preventDefault();
  const inp = $('#addInput');
  const parsed = parseInput(inp.value, nextDest);
  if (parsed.length) addItems(parsed);
  inp.value = '';
};
$('#destToggle').onclick = () => { nextDest = nextDest === 'BH' ? '7L' : 'BH'; render(); };

$('#storeSelect').onchange = e => {
  if (e.target.value === '__new') newStore();
  else { state.currentStore = e.target.value || null; save(); }
  render();
};

$('#sheet').addEventListener('click', e => { if (e.target.closest('[data-close]')) closeSheet(); });

/* Calculadora */
$('#calcRows').addEventListener('input', e => {
  const row = e.target.closest('.calc-row'); if (!row || !e.target.dataset.k) return;
  state.calc[+row.dataset.i][e.target.dataset.k] = e.target.value; save();
  // atualiza só os resultados, sem redesenhar os campos (mantém o foco e o teclado)
  const ups = state.calc.map(unitPrice);
  const valid = ups.map((u, i) => ({ u, i })).filter(x => x.u);
  const bases = [...new Set(valid.map(x => x.u.base))];
  let bestI = -1;
  if (valid.length >= 2 && bases.length === 1) bestI = valid.reduce((a, b) => (b.u.value < a.u.value ? b : a)).i;
  $$('.calc-row').forEach((r, i) => {
    r.classList.toggle('best', i === bestI);
    r.querySelector('.unitprice').innerHTML = ups[i] ? `${brl(ups[i].value)} por ${ups[i].base}` : '&nbsp;';
  });
  renderCalcResult(valid, bases, bestI);
});
$('#calcRows').addEventListener('change', e => { if (e.target.tagName === 'SELECT') e.target.dispatchEvent(new Event('input', { bubbles: true })); });
$('#calcRows').addEventListener('click', e => {
  if (e.target.dataset.rm !== undefined) { state.calc.splice(+e.target.dataset.rm, 1); save(); renderCalc(); }
});
$('#btnAddCalc').onclick = () => { if (state.calc.length < 6) { state.calc.push(blankCalc()); save(); renderCalc(); } };
$('#btnResetCalc').onclick = () => { state.calc = [blankCalc(), blankCalc()]; save(); renderCalc(); };

/* Ajustes */
$('#storeForm').onsubmit = e => {
  e.preventDefault(); const n = $('#storeName').value.trim(); if (!n) return;
  state.stores.push({ id: uid(), name: n }); if (!state.currentStore) state.currentStore = state.stores[0].id;
  $('#storeName').value = ''; save(); renderConfig(); render();
};
$('#view-config').addEventListener('click', e => {
  const t = e.target;
  if (t.dataset.delstore) {
    if (!confirm('Remover esta loja? Os preços já registrados nela continuam no histórico.')) return;
    state.stores = state.stores.filter(s => s.id !== t.dataset.delstore);
    if (state.currentStore === t.dataset.delstore) state.currentStore = null;
    save(); renderConfig(); render();
  } else if (t.dataset.delcat) {
    if (!confirm('Esquecer este item e o histórico de preços dele?')) return;
    delete state.catalog[t.dataset.delcat]; save(); renderConfig(); render();
  } else if (t.dataset.default) {
    state.defaultDest = t.dataset.default; nextDest = state.defaultDest; save(); renderConfig(); render();
  }
});
$('#btnExport').onclick = exportBackup;
$('#fileImport').onchange = e => { if (e.target.files[0]) importBackup(e.target.files[0]); e.target.value = ''; };

document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') keepAwake(); });
document.addEventListener('click', keepAwake, { once: true });

/* ===== Início ===== */
render();
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
if (state.lastBackup && Date.now() - new Date(state.lastBackup) > 30 * 864e5 && Object.keys(state.catalog).length) {
  setTimeout(() => toast('Faz mais de 30 dias da última cópia. Exporte em Ajustes.'), 800);
}
