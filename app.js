'use strict';

/* ===== Configuração ===== */
const SCRIPT_URL = ''; // endereço confirmado do script; se vazio, usa as alternativas abaixo ou Ajustes
// Endereço lido de uma captura de tela, com letras ambíguas (0/O, l/I):
// o app testa as alternativas e guarda a que responder.
const SCRIPT_CANDIDATES = ["https://script.google.com/macros/s/AKfycbxR2ThBXi5Bn0ShCNtk-h6APD_AExtflXVxzhZTwyDb3XVZlSDFh26nxS-Yk2nLrRmn/exec", "https://script.google.com/macros/s/AKfycbxR2ThBXi5Bn0ShCNtk-h6APD_AExtflXVxzhZTwyDb3XVZISDFh26nxS-Yk2nLrRmn/exec", "https://script.google.com/macros/s/AKfycbxR2ThBXi5Bn0ShCNtk-h6APD_AExtfIXVxzhZTwyDb3XVZlSDFh26nxS-Yk2nLrRmn/exec", "https://script.google.com/macros/s/AKfycbxR2ThBXi5Bn0ShCNtk-h6APD_AExtfIXVxzhZTwyDb3XVZISDFh26nxS-Yk2nLrRmn/exec", "https://script.google.com/macros/s/AKfycbxR2ThBXi5BnOShCNtk-h6APD_AExtflXVxzhZTwyDb3XVZlSDFh26nxS-Yk2nLrRmn/exec", "https://script.google.com/macros/s/AKfycbxR2ThBXi5BnOShCNtk-h6APD_AExtflXVxzhZTwyDb3XVZISDFh26nxS-Yk2nLrRmn/exec", "https://script.google.com/macros/s/AKfycbxR2ThBXi5BnOShCNtk-h6APD_AExtfIXVxzhZTwyDb3XVZlSDFh26nxS-Yk2nLrRmn/exec", "https://script.google.com/macros/s/AKfycbxR2ThBXi5BnOShCNtk-h6APD_AExtfIXVxzhZTwyDb3XVZISDFh26nxS-Yk2nLrRmn/exec"];
const CACHE_KEY = 'compras.v2';
const OLD_KEY = 'compras.v1';
const SECTIONS = [
  'Hortifrúti', 'Padaria', 'Açougue e peixaria', 'Frios e laticínios', 'Mercearia',
  'Bebidas', 'Congelados', 'Limpeza', 'Higiene', 'Farmácia', 'Casa e outros'
];
const UNITS = { un: { base: 'un', f: 1 }, g: { base: 'kg', f: 0.001 }, kg: { base: 'kg', f: 1 },
  mL: { base: 'L', f: 0.001 }, L: { base: 'L', f: 1 } };

/* Na planilha o destino é "Sete Lagoas" ou "BH"; no app aparece 7L ou BH. */
const toSheet = d => (d === '7L' ? 'Sete Lagoas' : 'BH');
const fromSheet = l => (/bh|belo/i.test(l) ? 'BH' : '7L');

/* ===== Estado (cópia local da planilha + alterações pendentes) ===== */
function blankState() {
  return {
    items: [], catalog: [], prices: [], stores: [], pending: [],
    lastSync: null, currentStore: '', defaultDest: 'BH',
    url: SCRIPT_URL, pass: '', migrated: false,
    calc: [blankCalc(), blankCalc()]
  };
}
function blankCalc() { return { name: '', price: '', qty: '', unit: 'g', packs: '1' }; }

let state = load();
let filter = 'all';
let nextDest = state.defaultDest;
let syncing = false, syncAgain = false, lastError = '';

function load() {
  try { return Object.assign(blankState(), JSON.parse(localStorage.getItem(CACHE_KEY) || '{}')); }
  catch (e) { return blankState(); }
}
function save() { localStorage.setItem(CACHE_KEY, JSON.stringify(state)); }
const scriptUrl = () => SCRIPT_URL || state.url || SCRIPT_CANDIDATES[0];
const connected = () => !!(scriptUrl() && state.pass);

/* ===== Utilidades ===== */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const uid = () => 'a' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const norm = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const num = v => { const n = parseFloat(String(v).replace(/\s/g, '').replace(',', '.')); return isFinite(n) ? n : NaN; };
const brl = n => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const fmtN = n => n.toLocaleString('pt-BR', { maximumFractionDigits: 3 });
const destClass = d => (d === '7L' ? 'sl' : 'bh');
const fmtDate = ms => new Date(ms).toLocaleDateString('pt-BR');
const fmtTime = ms => new Date(ms).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

function unitPrice(p) {
  const u = UNITS[p.unit]; const price = num(p.price); const qty = num(p.qty); const packs = num(p.packs || 1) || 1;
  if (!u || !(price > 0) || !(qty > 0)) return null;
  return { value: price / (qty * u.f * packs), base: u.base };
}

/* ===== Alterações: aplicadas já na tela e enfileiradas para a planilha ===== */
function applyLocal(op) {
  const it = op.id ? state.items.find(i => i.id === op.id) : null;
  switch (op.tipo) {
    case 'add':
      if (!state.items.some(i => i.id === op.id)) {
        state.items.push({ id: op.id, item: op.item, qtd: op.qtd || '', local: fromSheet(op.local), comprado: false,
          incluido: op.incluido, origem: 'app', secao: op.secao || '', compradoEm: null });
      }
      if (!state.catalog.some(c => norm(c.item) === norm(op.item))) state.catalog.push({ item: op.item, local: fromSheet(op.local), secao: op.secao || '' });
      break;
    case 'update':
      if (!it) break;
      ['item', 'qtd', 'secao'].forEach(k => { if (op[k] !== undefined) it[k] = op[k]; });
      if (op.local !== undefined) it.local = fromSheet(op.local);
      if (op.comprado !== undefined) { it.comprado = op.comprado; it.compradoEm = op.comprado ? op.compradoEm : null; }
      break;
    case 'archive': state.items = state.items.filter(i => !op.ids.includes(i.id)); break;
    case 'remove': state.items = state.items.filter(i => i.id !== op.id); break;
    case 'addPrice':
      if (!state.prices.some(p => p.id === op.id)) state.prices.push({ id: op.id, data: op.data, item: op.item, loja: op.loja, preco: op.preco, qtd: op.qtd, unidade: op.unidade });
      break;
    case 'delPrice': state.prices = state.prices.filter(p => p.id !== op.id); break;
    case 'addStore': if (!state.stores.includes(op.nome)) state.stores.push(op.nome); break;
    case 'delStore': state.stores = state.stores.filter(s => s !== op.nome); break;
  }
}

function change(op) {
  applyLocal(op);
  state.pending.push(op);
  save(); render();
  scheduleSync();
}

/* ===== Sincronização com a planilha ===== */
let syncTimer;
function scheduleSync(delay = 600) { clearTimeout(syncTimer); syncTimer = setTimeout(sync, delay); }

async function sync() {
  if (!connected()) { renderStatus(); return; }
  if (syncing) { syncAgain = true; return; }
  syncing = true; renderStatus();
  const sent = state.pending.slice();
  try {
    const body = JSON.stringify({ senha: state.pass, ops: sent });
    const urls = (SCRIPT_URL || state.url) ? [scriptUrl()] : SCRIPT_CANDIDATES;
    let data = null;
    for (const u of urls) {
      try {
        const r = await fetch(u, { method: 'POST', body, redirect: 'follow' });
        data = await r.json();
        if (!SCRIPT_URL && !state.url) state.url = u; // achou o endereço certo
        break;
      } catch (e) { data = null; }
    }
    if (!data) throw new Error('rede');
    if (!data.ok) throw new Error(data.erro === 'senha' ? 'Senha incorreta' : (data.erro || 'erro'));
    state.pending = state.pending.slice(sent.length);
    state.items = data.itens.map(i => Object.assign(i, { local: fromSheet(i.local) }));
    state.catalog = data.catalogo.map(c => Object.assign(c, { local: fromSheet(c.local) }));
    state.prices = data.precos;
    state.stores = data.lojas;
    state.pending.forEach(applyLocal); // o que foi feito durante o envio
    state.lastSync = Date.now(); lastError = '';
    save();
    if (!state.migrated) migrateOld();
  } catch (e) {
    lastError = /senha/i.test(e.message) ? 'Senha incorreta' : 'Sem conexão';
  } finally {
    syncing = false;
    render(); renderConfig();
    if (syncAgain) { syncAgain = false; scheduleSync(100); }
  }
}

/* Itens guardados só no telefone pela versão anterior: vão para a planilha uma vez. */
function migrateOld() {
  state.migrated = true; save();
  let old; try { old = JSON.parse(localStorage.getItem(OLD_KEY) || 'null'); } catch (e) { old = null; }
  if (!old) return;
  const storeName = id => ((old.stores || []).find(s => s.id === id) || {}).name || '';
  (old.stores || []).forEach(s => change({ tipo: 'addStore', nome: s.name }));
  (old.items || []).filter(i => !i.checked && !state.items.some(x => norm(x.item) === norm(i.name))).forEach(i => change({
    tipo: 'add', id: uid(), item: i.name, qtd: '', local: toSheet(i.dest), secao: i.section || '', incluido: i.addedAt || Date.now(), origem: 'app'
  }));
  Object.values(old.catalog || {}).forEach(c => (c.prices || []).forEach(p => change({
    tipo: 'addPrice', id: uid(), data: new Date(p.date).getTime(), item: c.name, loja: storeName(p.store),
    preco: num(p.price), qtd: num(p.qty), unidade: p.unit
  })));
}

/* ===== Interpretação do texto (digitado ou ditado) ===== */
const DEST_RE = /(?:^|\s)(?:para|pra|p\/)?\s*(bh|belo horizonte|7\s?l|sete lagoas)\.?$/i;
const destFrom = w => (/bh|belo/i.test(w) ? 'BH' : '7L');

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
function addItems(parsed) {
  let changed = false, dup = false;
  for (const p of parsed) {
    const existing = state.items.find(i => norm(i.item) === norm(p.name));
    if (existing) {
      if (existing.comprado) { change({ tipo: 'update', id: existing.id, comprado: false, local: toSheet(p.dest) }); changed = true; }
      else dup = true;
      continue;
    }
    const cat = state.catalog.find(c => norm(c.item) === norm(p.name));
    change({ tipo: 'add', id: uid(), item: cat ? cat.item : p.name, qtd: '', local: toSheet(p.dest),
      secao: cat ? cat.secao : '', incluido: Date.now(), origem: 'app' });
    changed = true;
  }
  if (dup && !changed) toast('Já está na lista.');
}

function toggleItem(id) {
  const it = state.items.find(i => i.id === id); if (!it) return;
  change({ tipo: 'update', id, comprado: !it.comprado, compradoEm: Date.now() });
}

/* ===== Renderização ===== */
function pricesOf(name) { return state.prices.filter(p => norm(p.item) === norm(name)); }

function lastPriceText(name) {
  const ps = pricesOf(name); if (!ps.length) return '';
  const here = state.currentStore ? ps.filter(p => p.loja === state.currentStore) : [];
  const p = (here.length ? here : ps).slice().sort((a, b) => a.data - b.data).slice(-1)[0];
  const up = unitPrice({ price: p.preco, qty: p.qtd, unit: p.unidade });
  let t = brl(Number(p.preco));
  if (up && p.unidade !== 'un') t += ` · ${brl(up.value)}/${up.base}`;
  if (!here.length) t += ` · ${p.loja}`;
  return t;
}

function itemHTML(it) {
  const meta = lastPriceText(it.item);
  return `<li class="item ${destClass(it.local)} ${it.comprado ? 'done' : ''}" data-id="${esc(it.id)}">
    <span class="check">${it.comprado ? '✓' : ''}</span>
    <div class="main"><div class="name">${esc(it.item)}${it.qtd ? `<span class="qty">${esc(it.qtd)}</span>` : ''}</div>${meta ? `<div class="meta">${esc(meta)}</div>` : ''}</div>
    <span class="tag">${it.local}</span>
    <button class="more" data-edit="${esc(it.id)}" aria-label="Detalhes de ${esc(it.item)}">⋯</button>
  </li>`;
}

function render() {
  const visible = state.items.filter(i => filter === 'all' || i.local === filter);
  const open = visible.filter(i => !i.comprado);
  const done = visible.filter(i => i.comprado).sort((a, b) => (a.compradoEm || 0) - (b.compradoEm || 0));
  let html = '';
  const groups = ['', ...SECTIONS, ...new Set(open.map(i => i.secao).filter(s => s && !SECTIONS.includes(s)))];
  const used = groups.filter(g => open.some(i => (i.secao || '') === g));
  for (const g of used) {
    if (used.length > 1 || g) html += `<li class="section-title">${esc(g || 'Sem seção')}</li>`;
    html += open.filter(i => (i.secao || '') === g).sort((a, b) => a.incluido - b.incluido).map(itemHTML).join('');
  }
  if (done.length) {
    html += `<li class="section-title done-title">No carrinho (${done.length})</li>`;
    html += done.map(itemHTML).join('');
  }
  $('#list').innerHTML = html;
  const empty = $('#empty');
  empty.hidden = visible.length > 0;
  empty.innerHTML = connected()
    ? 'Lista vazia. Escreva abaixo ou toque no microfone do teclado para ditar. Exemplo: <em>arroz, feijão e leite para BH</em>.'
    : 'Falta conectar a planilha. Abra <strong>Ajustes</strong> e informe a senha.';
  $('#btnClear').hidden = !state.items.some(i => i.comprado);
  renderStoreSelect();
  $('#catalogNames').innerHTML = state.catalog.map(c => `<option value="${esc(c.item)}"></option>`).join('');
  const dt = $('#destToggle');
  dt.textContent = nextDest; dt.className = 'dest-toggle ' + destClass(nextDest);
  renderStatus();
}

function renderStatus() {
  const el = $('#syncStatus'); const btn = $('#btnSync');
  btn.classList.toggle('spin', syncing);
  el.classList.remove('warn');
  if (!connected()) { el.textContent = 'Planilha não conectada'; el.classList.add('warn'); return; }
  if (syncing) { el.textContent = 'Atualizando…'; return; }
  if (lastError) {
    el.textContent = lastError + (state.pending.length ? ` · ${state.pending.length} a enviar` : '');
    el.classList.add('warn'); return;
  }
  el.textContent = state.lastSync ? `Atualizado às ${fmtTime(state.lastSync)}` : '';
}

function renderStoreSelect() {
  $('#storeSelect').innerHTML = `<option value="">— escolher —</option>` +
    state.stores.map(s => `<option ${s === state.currentStore ? 'selected' : ''}>${esc(s)}</option>`).join('') +
    `<option value="__new">+ Nova loja…</option>`;
}

/* ===== Folha de detalhes do item ===== */
function openSheet(html) { $('#sheetContent').innerHTML = html; $('#sheet').hidden = false; }
function closeSheet() { $('#sheet').hidden = true; $('#sheetContent').innerHTML = ''; }

function storeOptions(selected) {
  return state.stores.map(s => `<option ${s === selected ? 'selected' : ''}>${esc(s)}</option>`).join('') +
    `<option value="__new">+ Nova loja…</option>`;
}

function historyHTML(name) {
  const rows = pricesOf(name).map(p => ({ p, up: unitPrice({ price: p.preco, qty: p.qtd, unit: p.unidade }) }));
  if (!rows.length) return '<p class="hint">Nenhum preço registrado.</p>';
  const best = {};
  rows.forEach(r => { if (r.up && (!best[r.up.base] || r.up.value < best[r.up.base].up.value)) best[r.up.base] = r; });
  const bestIds = new Set(Object.values(best).map(r => r.p.id));
  const show = rows.length > 1;
  return `<ul class="history">` + rows.sort((a, b) => b.p.data - a.p.data).map(r => `
    <li class="${show && bestIds.has(r.p.id) ? 'best' : ''}">
      <div style="display:flex;justify-content:space-between;align-items:center">
        <strong>${brl(Number(r.p.preco))}${r.up ? ` · ${brl(r.up.value)}/${r.up.base}` : ''}</strong>
        <button class="btn-link" data-delprice="${esc(r.p.id)}" aria-label="Apagar preço">×</button>
      </div>
      <div class="sub">${esc(r.p.loja)} · ${fmtDate(r.p.data)} · ${fmtN(Number(r.p.qtd))} ${esc(r.p.unidade)}${show && bestIds.has(r.p.id) ? ' · mais barato' : ''}</div>
    </li>`).join('') + `</ul>`;
}

function openItem(id) {
  const it = state.items.find(i => i.id === id); if (!it) return;
  const last = pricesOf(it.item).sort((a, b) => a.data - b.data).slice(-1)[0];
  openSheet(`
    <h3>Detalhes</h3>
    <label class="field">Nome<input id="fName" value="${esc(it.item)}"></label>
    <label class="field">Quantidade<input id="fQty" value="${esc(it.qtd)}" placeholder="ex.: 2 kg, 6 unidades"></label>
    <div class="seg">
      <button class="chip bh ${it.local === 'BH' ? 'active' : ''}" data-setdest="BH">BH</button>
      <button class="chip sl ${it.local === '7L' ? 'active' : ''}" data-setdest="7L">7L</button>
    </div>
    <label class="field">Seção<select id="fSection">
      <option value="">Sem seção</option>
      ${[...new Set([...SECTIONS, it.secao].filter(Boolean))].map(s => `<option ${s === it.secao ? 'selected' : ''}>${esc(s)}</option>`).join('')}
    </select></label>

    <h3 style="margin-top:18px">Registrar preço</h3>
    <label class="field">Loja<select id="pStore"><option value="">— escolher —</option>${storeOptions(state.currentStore)}</select></label>
    <div class="row2">
      <label class="field">Preço (R$)<input id="pPrice" inputmode="decimal" placeholder="0,00"></label>
      <label class="field">Quantidade<input id="pQty" inputmode="decimal" value="${last ? esc(last.qtd) : '1'}"></label>
      <label class="field">Unidade<select id="pUnit">
        ${Object.keys(UNITS).map(u => `<option ${(last ? last.unidade : 'un') === u ? 'selected' : ''}>${u}</option>`).join('')}
      </select></label>
    </div>
    <button class="btn-primary" id="btnSavePrice">Salvar preço</button>

    <h3 style="margin-top:18px">Histórico de preços</h3>
    <div id="hist">${historyHTML(it.item)}</div>

    <div class="sheet-actions">
      <button class="btn-danger" id="btnDelItem">Tirar da lista</button>
      <button class="btn-secondary" id="btnSaveItem">Concluir</button>
    </div>`);

  let dest = it.local;
  const sheet = $('#sheetContent');
  sheet.onclick = e => {
    const t = e.target;
    if (t.dataset.setdest) {
      dest = t.dataset.setdest;
      $$('[data-setdest]', sheet).forEach(b => b.classList.toggle('active', b.dataset.setdest === dest));
    } else if (t.dataset.delprice !== undefined) {
      if (!confirm('Apagar este preço?')) return;
      change({ tipo: 'delPrice', id: t.dataset.delprice });
      $('#hist').innerHTML = historyHTML(it.item);
    } else if (t.id === 'btnSavePrice') {
      const loja = $('#pStore').value;
      const preco = num($('#pPrice').value), qtd = num($('#pQty').value);
      if (!loja || loja === '__new') return toast('Escolha a loja.');
      if (!(preco > 0)) return toast('Informe o preço.');
      if (!(qtd > 0)) return toast('Informe a quantidade.');
      change({ tipo: 'addPrice', id: uid(), data: Date.now(), item: it.item, loja, preco, qtd, unidade: $('#pUnit').value });
      $('#pPrice').value = ''; $('#hist').innerHTML = historyHTML(it.item);
      toast('Preço salvo.');
    } else if (t.id === 'btnDelItem') {
      if (!confirm(`Tirar "${it.item}" da lista? A linha sai também da planilha.`)) return;
      change({ tipo: 'remove', id });
      closeSheet();
    } else if (t.id === 'btnSaveItem') {
      const op = { tipo: 'update', id };
      const nm = $('#fName').value.trim();
      if (nm && nm !== it.item) op.item = nm;
      const q = $('#fQty').value.trim();
      if (q !== (it.qtd || '')) op.qtd = q;
      if (dest !== it.local) op.local = toSheet(dest);
      const sec = $('#fSection').value;
      if (sec !== (it.secao || '')) op.secao = sec;
      closeSheet();
      if (Object.keys(op).length > 2) change(op);
    }
  };
  $('#pStore').onchange = e => {
    if (e.target.value === '__new') {
      const n = newStore();
      e.target.innerHTML = `<option value="">— escolher —</option>${storeOptions(n)}`;
    }
  };
}

function newStore() {
  const n = (prompt('Nome da loja (ex.: Supermercado X, 7L):') || '').trim();
  if (!n) return state.currentStore;
  change({ tipo: 'addStore', nome: n });
  state.currentStore = n; save(); render();
  return n;
}

/* ===== Recorrentes ===== */
function openRecorrentes() {
  const onList = new Set(state.items.filter(i => !i.comprado).map(i => norm(i.item)));
  const cats = state.catalog.filter(c => !onList.has(norm(c.item))).sort((a, b) => a.item.localeCompare(b.item, 'pt-BR'));
  openSheet(`
    <h3>Recorrentes</h3>
    ${cats.length ? `<input id="recSearch" placeholder="Procurar" style="width:100%;padding:12px;border:1.5px solid var(--line);border-radius:12px;margin-bottom:10px;font-size:17px">` : ''}
    <div id="recList">${cats.length ? cats.map((c, i) => `
      <button class="rec-item ${destClass(c.local)}" data-rec="${i}"><span style="flex:1">${esc(c.item)}</span><span class="hint" style="margin:0">${c.local}</span></button>`).join('')
      : '<p class="hint">Os itens que passarem pela lista aparecerão aqui para as próximas compras.</p>'}</div>
    <div class="sheet-actions"><span></span><button class="btn-secondary" data-close>Fechar</button></div>`);
  const sheet = $('#sheetContent');
  sheet.onclick = e => {
    const b = e.target.closest('[data-rec]');
    if (b && !b.classList.contains('added')) {
      const c = cats[+b.dataset.rec];
      addItems([{ name: c.item, dest: c.local }]);
      b.classList.add('added');
    }
  };
  const s = $('#recSearch');
  if (s) s.oninput = () => { const q = norm(s.value); $$('[data-rec]', sheet).forEach(b => { b.style.display = norm(b.textContent).includes(q) ? '' : 'none'; }); };
}

/* ===== Calculadora ===== */
function calcState() {
  const ups = state.calc.map(unitPrice);
  const valid = ups.map((u, i) => ({ u, i })).filter(x => x.u);
  const bases = [...new Set(valid.map(x => x.u.base))];
  let bestI = -1;
  if (valid.length >= 2 && bases.length === 1) bestI = valid.reduce((a, b) => (b.u.value < a.u.value ? b : a)).i;
  return { ups, valid, bases, bestI };
}

function renderCalc() {
  const { ups, valid, bases, bestI } = calcState();
  $('#calcRows').innerHTML = state.calc.map((r, i) => `
    <div class="calc-row ${i === bestI ? 'best' : ''}" data-i="${i}">
      <div class="full"><strong>Produto ${String.fromCharCode(65 + i)}</strong>${state.calc.length > 2 ? `<button class="x" data-rm="${i}" aria-label="Remover">×</button>` : ''}</div>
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
    ? state.stores.map(s => `<li><span>${esc(s)}</span><button data-delstore="${esc(s)}" aria-label="Remover loja">×</button></li>`).join('')
    : '<li class="hint">Nenhuma loja cadastrada.</li>';
  $$('[data-default]').forEach(b => b.classList.toggle('active', b.dataset.default === state.defaultDest));
  const u = $('#connUrl');
  if (SCRIPT_URL) u.closest('label').hidden = true;
  else if (document.activeElement !== u) u.value = state.url;
  if (document.activeElement !== $('#connPass')) $('#connPass').value = state.pass;
  $('#connInfo').textContent = !connected() ? 'Não conectado.'
    : lastError ? `${lastError}.` : state.lastSync ? `Conectado. Última atualização: ${fmtDate(state.lastSync)} às ${fmtTime(state.lastSync)}.` : '';
}

/* ===== Aviso ===== */
let toastTimer;
function toast(msg) {
  const el = $('#toast');
  el.innerHTML = `<span>${esc(msg)}</span>`;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 2200);
}

/* ===== Tela acesa durante a compra ===== */
let wakeLock = null;
async function keepAwake() {
  try {
    if ('wakeLock' in navigator && document.visibilityState === 'visible' && !wakeLock) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    }
  } catch (e) { /* sem suporte */ }
}

/* ===== Puxar para atualizar ===== */
let ptrStart = null, ptrArmed = false;
window.addEventListener('touchstart', e => {
  ptrStart = (window.scrollY <= 0 && $('#view-lista').classList.contains('active') && $('#sheet').hidden) ? e.touches[0].clientY : null;
}, { passive: true });
window.addEventListener('touchmove', e => {
  if (ptrStart === null) return;
  const dy = e.touches[0].clientY - ptrStart;
  ptrArmed = dy > 70;
  const p = $('#ptr');
  p.classList.toggle('show', dy > 20);
  p.textContent = ptrArmed ? 'Solte para atualizar' : 'Puxe para atualizar';
}, { passive: true });
window.addEventListener('touchend', () => {
  if (ptrStart !== null && ptrArmed) sync();
  ptrStart = null; ptrArmed = false;
  $('#ptr').classList.remove('show');
});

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
  const ids = state.items.filter(i => i.comprado).map(i => i.id);
  change({ tipo: 'archive', ids });
  toast(`${ids.length} item(ns) retirado(s) da tela. Continuam na planilha.`);
};

$('#btnRecorrentes').onclick = openRecorrentes;
$('#btnSync').onclick = () => sync();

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
  else { state.currentStore = e.target.value; save(); }
  render();
};

$('#sheet').addEventListener('click', e => { if (e.target.closest('[data-close]')) closeSheet(); });

/* Calculadora */
$('#calcRows').addEventListener('input', e => {
  const row = e.target.closest('.calc-row'); if (!row || !e.target.dataset.k) return;
  state.calc[+row.dataset.i][e.target.dataset.k] = e.target.value; save();
  const { ups, valid, bases, bestI } = calcState();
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
  change({ tipo: 'addStore', nome: n });
  if (!state.currentStore) { state.currentStore = n; save(); }
  $('#storeName').value = ''; renderConfig(); render();
};
$('#view-config').addEventListener('click', e => {
  const t = e.target;
  if (t.dataset.delstore) {
    if (!confirm('Remover esta loja? Os preços já registrados nela continuam no histórico.')) return;
    change({ tipo: 'delStore', nome: t.dataset.delstore });
    if (state.currentStore === t.dataset.delstore) { state.currentStore = ''; save(); }
    renderConfig(); render();
  } else if (t.dataset.default) {
    state.defaultDest = t.dataset.default; nextDest = state.defaultDest; save(); renderConfig(); render();
  }
});
$('#connForm').onsubmit = e => {
  e.preventDefault();
  if (!SCRIPT_URL) state.url = $('#connUrl').value.trim();
  state.pass = $('#connPass').value.trim();
  save(); lastError = ''; $('#connInfo').textContent = 'Conectando…';
  sync();
};

document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { keepAwake(); sync(); } });
window.addEventListener('online', () => sync());
document.addEventListener('click', keepAwake, { once: true });

/* ===== Início ===== */
render();
sync();
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
