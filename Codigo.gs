// Ponte entre o app Compras e esta planilha.
// Senha que o app precisa informar. Não a publique em lugar nenhum.
const SENHA = 'TROQUE_PELA_SENHA';
const PLANILHA_ID = '14NffU4iGoZAx3tSG-E1akpgQIWDL8b-K7bBPdC_IILI';

// Colunas da aba Lista (base 1)
const C = { item: 1, qtd: 2, local: 3, comprado: 4, incluido: 5, origem: 6, secao: 7, compradoEm: 8, arquivado: 9, id: 10 };
const NCOL = 10;

function doGet(e) { return atender_(e.parameter.senha, []); }

function doPost(e) {
  let corpo = {};
  try { corpo = JSON.parse(e.postData.contents); } catch (err) { return saida_({ ok: false, erro: 'pedido inválido' }); }
  return atender_(corpo.senha, corpo.ops || []);
}

function atender_(senha, ops) {
  if (senha !== SENHA) return saida_({ ok: false, erro: 'senha' });
  const trava = LockService.getScriptLock();
  trava.waitLock(20000);
  try {
    const ss = SpreadsheetApp.openById(PLANILHA_ID);
    ops.forEach(function (op) { aplicar_(ss, op); });
    SpreadsheetApp.flush();
    const dados = ler_(ss);
    dados.ok = true;
    return saida_(dados);
  } finally {
    trava.releaseLock();
  }
}

function saida_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function aba_(ss, nome) { return ss.getSheetByName(nome); }

function linhaDoId_(sh, coluna, id) {
  const n = sh.getLastRow() - 1;
  if (n < 1 || !id) return -1;
  const ids = sh.getRange(2, coluna, n, 1).getValues();
  for (let i = 0; i < ids.length; i++) if (String(ids[i][0]) === String(id)) return i + 2;
  return -1;
}

function aplicar_(ss, op) {
  const lista = aba_(ss, 'Lista'), precos = aba_(ss, 'Preços'), lojas = aba_(ss, 'Lojas');
  switch (op.tipo) {
    case 'add': {
      if (linhaDoId_(lista, C.id, op.id) > 0) return; // já gravado (reenvio)
      lista.appendRow([op.item, op.qtd || '', op.local, false, new Date(op.incluido || Date.now()),
        op.origem || 'app', op.secao || '', '', false, op.id]);
      caixas_(lista, lista.getLastRow());
      return;
    }
    case 'update': {
      const r = linhaDoId_(lista, C.id, op.id); if (r < 0) return;
      if (op.item !== undefined) lista.getRange(r, C.item).setValue(op.item);
      if (op.qtd !== undefined) lista.getRange(r, C.qtd).setValue(op.qtd);
      if (op.local !== undefined) lista.getRange(r, C.local).setValue(op.local);
      if (op.secao !== undefined) lista.getRange(r, C.secao).setValue(op.secao);
      if (op.comprado !== undefined) {
        lista.getRange(r, C.comprado).setValue(!!op.comprado);
        lista.getRange(r, C.compradoEm).setValue(op.comprado ? new Date(op.compradoEm || Date.now()) : '');
      }
      return;
    }
    case 'archive': {
      (op.ids || []).forEach(function (id) {
        const r = linhaDoId_(lista, C.id, id); if (r > 0) lista.getRange(r, C.arquivado).setValue(true);
      });
      return;
    }
    case 'remove': {
      const r = linhaDoId_(lista, C.id, op.id); if (r > 0) lista.deleteRow(r);
      return;
    }
    case 'addPrice': {
      if (linhaDoId_(precos, 7, op.id) > 0) return;
      precos.appendRow([new Date(op.data || Date.now()), op.item, op.loja, Number(op.preco), Number(op.qtd), op.unidade, op.id]);
      return;
    }
    case 'delPrice': {
      const r = linhaDoId_(precos, 7, op.id); if (r > 0) precos.deleteRow(r);
      return;
    }
    case 'addStore': {
      const n = lojas.getLastRow() - 1;
      const nomes = n > 0 ? lojas.getRange(2, 1, n, 1).getValues().map(function (x) { return String(x[0]); }) : [];
      if (nomes.indexOf(op.nome) < 0) lojas.appendRow([op.nome]);
      return;
    }
    case 'delStore': {
      const n = lojas.getLastRow() - 1; if (n < 1) return;
      const nomes = lojas.getRange(2, 1, n, 1).getValues();
      for (let i = nomes.length - 1; i >= 0; i--) if (String(nomes[i][0]) === op.nome) lojas.deleteRow(i + 2);
      return;
    }
  }
}

// Caixas de seleção em Comprado e Arquivado da linha r
function caixas_(sh, r) {
  sh.getRange(r, C.comprado).insertCheckboxes();
  sh.getRange(r, C.arquivado).insertCheckboxes();
}

function ms_(v) { return v instanceof Date ? v.getTime() : (v ? Number(new Date(v)) || null : null); }
function verdadeiro_(v) { return v === true || String(v).toUpperCase() === 'TRUE' || String(v).toUpperCase() === 'VERDADEIRO'; }

function ler_(ss) {
  const lista = aba_(ss, 'Lista'), precos = aba_(ss, 'Preços'), lojas = aba_(ss, 'Lojas');
  const itens = [], catalogo = {};
  const n = lista.getLastRow() - 1;
  if (n > 0) {
    const rng = lista.getRange(2, 1, n, NCOL);
    const v = rng.getValues();
    let mudou = false; const novas = [];
    v.forEach(function (row, i) {
      if (!String(row[C.item - 1]).trim()) return;
      if (!row[C.id - 1]) { // linha incluída por fora (Claude ou à mão): ganha um ID
        row[C.id - 1] = Utilities.getUuid(); mudou = true; novas.push(i + 2);
        if (row[C.comprado - 1] === '') row[C.comprado - 1] = false;
        if (row[C.arquivado - 1] === '') row[C.arquivado - 1] = false;
        if (row[C.incluido - 1] === '') row[C.incluido - 1] = new Date();
        if (row[C.origem - 1] === '') row[C.origem - 1] = 'Claude';
      }
      const nome = String(row[C.item - 1]).trim();
      const it = {
        id: String(row[C.id - 1]), item: nome, qtd: String(row[C.qtd - 1]),
        local: String(row[C.local - 1]) || 'Sete Lagoas', comprado: verdadeiro_(row[C.comprado - 1]),
        incluido: ms_(row[C.incluido - 1]) || 0, origem: String(row[C.origem - 1]),
        secao: String(row[C.secao - 1]), compradoEm: ms_(row[C.compradoEm - 1])
      };
      catalogo[nome.toLowerCase()] = { item: nome, local: it.local, secao: it.secao };
      if (!verdadeiro_(row[C.arquivado - 1])) itens.push(it);
    });
    if (mudou) {
      rng.setValues(v);
      novas.forEach(function (r) { caixas_(lista, r); });
    }
  }
  const precosOut = [];
  const np = precos.getLastRow() - 1;
  if (np > 0) precos.getRange(2, 1, np, 7).getValues().forEach(function (r) {
    if (!r[1]) return;
    precosOut.push({ data: ms_(r[0]), item: String(r[1]), loja: String(r[2]), preco: Number(r[3]), qtd: Number(r[4]), unidade: String(r[5]), id: String(r[6]) });
  });
  const nl = lojas.getLastRow() - 1;
  const lojasOut = nl > 0 ? lojas.getRange(2, 1, nl, 1).getValues().map(function (x) { return String(x[0]); }).filter(String) : [];
  return { itens: itens, catalogo: Object.keys(catalogo).map(function (k) { return catalogo[k]; }), precos: precosOut, lojas: lojasOut };
}
