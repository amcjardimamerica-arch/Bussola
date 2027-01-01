/**
 * Passagem do cadastro dos lotes: painel da Bússola -> Google Drive -> banco da Bússola (versão 1.102).
 *
 * O registro chega aqui já cifrado pelo navegador de quem o preencheu e espera na aba "passagem". De tempos em tempos o
 * sistema o grava no banco da Bússola (scripts/receber_cadastros.py); este script só o apaga depois de ler, no site, o mesmo
 * registro gravado. O que foi alterado nesse meio tempo é outro registro e continua na fila.
 * Aba "logins": quem pode enviar. Um login novo aparece com a coluna "liberado" vazia: escreva SIM para liberar.
 *
 * Instalação ou atualização (na conta Google da Associação):
 *  1. Abra o projeto em script.google.com, apague o conteúdo, cole este arquivo inteiro e salve.
 *  2. Escolha a função "preparar" na barra de cima, clique em Executar e autorize.
 *  3. Implantar → Gerenciar implantações → lápis (Editar) → Versão: Nova versão → Implantar. O endereço /exec não muda.
 *     (Na primeira instalação: Nova implantação → App da Web → Executar como: Eu; Quem pode acessar: Qualquer pessoa.)
 *
 * O sistema não envia a senha, e sim uma chave derivada dela; aqui fica só o resumo SHA-256 dessa chave.
 * Se o login trocar de senha, apague o conteúdo de "resumo" e de "liberado" na linha dele e libere de novo.
 */
const SITE = 'https://amcjardimamerica-arch.github.io/Bussola/data/bairros/cadastros/';
const ABAS = {
  logins: ['login', 'resumo', 'liberado', 'primeiro_acesso'],
  passagem: ['login', 'lote_chave', 'atualizado_em', 'registro_cifrado'],
};

function planilha_() {
  const p = PropertiesService.getScriptProperties(), id = p.getProperty('PLANILHA');
  if (id) return SpreadsheetApp.openById(id);
  const nova = SpreadsheetApp.create('Bússola — cadastro dos lotes');
  p.setProperty('PLANILHA', nova.getId());
  return nova;
}
function aba_(nome) {
  const pl = planilha_();
  let a = pl.getSheetByName(nome);
  if (!a) {
    a = pl.insertSheet(nome);
    a.getRange(1, 1, a.getMaxRows(), ABAS[nome].length).setNumberFormat('@'); // tudo como texto
    a.getRange(1, 1, 1, ABAS[nome].length).setValues([ABAS[nome]]).setFontWeight('bold');
    a.setFrozenRows(1);
  }
  return a;
}
/** Garante linhas livres: a aba nasce com 1.000, cada exclusão tira uma e o Google recusa ficar sem nenhuma. */
function folga_(a, n) {
  const livres = a.getMaxRows() - a.getLastRow();
  if (livres < n + 1) a.insertRowsAfter(a.getMaxRows(), n + 1 - livres + 200);
}
/** Texto seguro para a célula: nunca começa como fórmula. */
function txt_(v, max) {
  const s = v === undefined || v === null ? '' : String(v).slice(0, max || 500);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}
function resumo_(texto) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, texto).map((b) => ((b + 256) % 256).toString(16).padStart(2, '0')).join('');
}
/** Chave aleatória da conta, criada uma vez: cifra e abre só os registros dela. */
function chaveDaConta_(login) {
  const p = PropertiesService.getScriptProperties(), nome = 'K_' + login;
  let k = p.getProperty(nome);
  if (!k) {
    const acaso = Array.from({ length: 4 }, () => Utilities.getUuid()).join('');
    k = Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, acaso)).replace(/=+$/, '');
    p.setProperty(nome, k);
  }
  return k;
}

/** Confere o login. Login novo entra na lista e espera a liberação de quem cuida da planilha. */
function conferir_(r) {
  const login = String(r.login || '').toLowerCase().slice(0, 80), chave = String(r.chave || '');
  if (!/^[a-z0-9][a-z0-9._-]*$/.test(login) || !/^[0-9a-f]{64}$/.test(chave)) throw new Error('acesso incompleto');
  const a = aba_('logins'), linhas = a.getDataRange().getValues(), resumo = resumo_(chave);
  const i = linhas.findIndex((l, k) => k > 0 && String(l[0]) === login);
  if (i < 0) {
    if (linhas.length > 200) throw new Error('muitos logins à espera de liberação');
    a.appendRow([txt_(login), resumo, '', new Date().toISOString()]);
    throw new Error('login aguardando liberação na planilha');
  }
  if (!String(linhas[i][1])) { a.getRange(i + 1, 2).setValue(resumo); throw new Error('login aguardando liberação na planilha'); }
  if (String(linhas[i][1]) !== resumo) throw new Error('senha diferente da registrada');
  if (String(linhas[i][2]).trim().toUpperCase() !== 'SIM') throw new Error('login aguardando liberação na planilha');
  return login;
}

/** Guarda na fila os registros cifrados. Devolve os recusados e os que já tinham versão mais nova de outro aparelho. */
function gravar_(login, itens) {
  const a = aba_('passagem'), linhas = a.getDataRange().getValues(), recusados = {}, maisNovos = {}, novas = [];
  const onde = {}; linhas.forEach((l, k) => { if (k > 0 && String(l[0]) === login) onde[String(l[1])] = k; });
  for (const { lote, em, c } of itens) {
    if (String(lote || '').split('|').length !== 3 || String(lote).length > 120 || /^[=+\-@']/.test(lote)) { recusados[lote] = 'lote inválido'; continue; }
    if (!/^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(em) || !/^[\w-]{20,}$/.test(c)) { recusados[lote] = 'registro incompleto'; continue; }
    if (c.length > 49000) { recusados[lote] = 'cadastro grande demais'; continue; }
    const k = onde[lote];
    if (k && String(linhas[k][2]) > em) { maisNovos[lote] = { em: String(linhas[k][2]), c: String(linhas[k][3]).slice(1) }; continue; }
    const linha = [login, lote, em, '.' + c]; // o ponto impede que o texto cifrado comece como fórmula
    if (k) a.getRange(k + 1, 1, 1, 4).setNumberFormat('@').setValues([linha]); else novas.push(linha);
  }
  if (novas.length) { folga_(a, novas.length); a.getRange(a.getLastRow() + 1, 1, novas.length, 4).setNumberFormat('@').setValues(novas); }
  SpreadsheetApp.flush();
  return { recusados, mais_novos: maisNovos };
}

function fila_(login) {
  const por = {};
  aba_('passagem').getDataRange().getValues().forEach((l, k) => {
    if (k > 0 && l[0] && (!login || String(l[0]) === login)) (por[String(l[0])] = por[String(l[0])] || {})[String(l[1])] = { em: String(l[2]), c: String(l[3]).slice(1) };
  });
  return login ? por[login] || {} : por;
}
/** Registros gravados pelo script da versão 1.95, ainda sem cifra: o navegador os devolve cifrados. */
function antigos_(login) {
  const a = planilha_().getSheetByName('lotes'), lotes = {};
  if (a) a.getDataRange().getValues().forEach((l, k) => { if (k > 0 && l[0] === login) { try { lotes[String(l[1])] = JSON.parse(l[11]); } catch (x) { /* linha alterada à mão */ } } });
  return lotes;
}

/** Apaga daqui só o que já está no site: o mesmo registro (conta, lote, data e texto cifrado) ou um mais antigo que o de lá. */
function limpar_() {
  const fila = fila_(), pl = planilha_(), antigas = ['lotes', 'ocupantes'].map((n) => pl.getSheetByName(n)).filter((a) => a);
  const contas = new Set(Object.keys(fila));
  for (const a of antigas) a.getDataRange().getValues().forEach((l, k) => { if (k > 0 && l[0]) contas.add(String(l[0])); });
  const site = {};
  for (const login of contas) {
    const r = UrlFetchApp.fetch(SITE + encodeURIComponent(login) + '.json?t=' + Date.now(), { muteHttpExceptions: true });
    if (r.getResponseCode() === 200) { try { site[login] = JSON.parse(r.getContentText()).lotes || {}; } catch (x) { /* fica para a próxima */ } }
  }
  const apagar = (a, pronto) => {
    const linhas = a.getDataRange().getValues(); let n = 0;
    for (let k = linhas.length - 1; k > 0; k--) {
      const b = site[String(linhas[k][0])], x = b && b[String(linhas[k][1])];
      if (x && pronto(linhas[k], x)) { if (!n) folga_(a, 1); a.deleteRow(k + 1); n++; }
    }
    return n;
  };
  let n = apagar(aba_('passagem'), (l, x) => x.em > String(l[2]) || (x.em === String(l[2]) && '.' + x.c === String(l[3])));
  for (const a of antigas) {
    const quando = a.getName() === 'lotes' ? 2 : 18; // coluna "atualizado_em" de cada aba da 1.95
    n += apagar(a, (l, x) => !!String(l[quando]) && x.em >= String(l[quando]));
    if (a.getLastRow() <= 1) pl.deleteSheet(a);
  }
  return n;
}

const saida_ = (o) => ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
function comTrava_(fazer) {
  const trava = LockService.getScriptLock();
  try { trava.waitLock(25000); return saida_(fazer()); } catch (x) { return saida_({ erro: x.message }); } finally { trava.releaseLock(); }
}

/** Navegador da conta: ler (chave da conta, fila e registros antigos) e gravar. */
function doPost(e) {
  return comTrava_(() => {
    const r = JSON.parse(e.postData.contents || '{}'), login = conferir_(r);
    if (r.acao === 'ler') return { ok: true, chave: chaveDaConta_(login), fila: fila_(login), antigos: antigos_(login) };
    if (r.acao === 'gravar' && Array.isArray(r.itens) && r.itens.length <= 60) {
      if (/^[\w-]{100,2000}$/.test(r.chave_cofre || '')) PropertiesService.getScriptProperties().setProperty('C_' + login, r.chave_cofre);
      return { ok: true, ...gravar_(login, r.itens) };
    }
    throw new Error(r.acao === 'gravar' ? 'sistema desatualizado: recarregue a página' : 'pedido desconhecido');
  });
}

/** Gravação no banco: ?acao=fila entrega os registros cifrados; ?acao=limpar apaga os que já estão no site. */
function doGet(e) {
  const acao = e && e.parameter && e.parameter.acao;
  if (acao === 'fila') return comTrava_(() => {
    const p = PropertiesService.getScriptProperties().getProperties(), contas = {};
    for (const n of Object.keys(p)) if (n.startsWith('C_')) contas[n.slice(2)] = { chave_cofre: p[n], lotes: {} };
    for (const [login, lotes] of Object.entries(fila_())) contas[login] = { chave_cofre: p['C_' + login] || '', lotes };
    return { ok: true, contas };
  });
  if (acao === 'limpar') return comTrava_(() => ({ ok: true, apagados: limpar_() }));
  return ContentService.createTextOutput('Bússola: cadastro dos lotes ligado (1.102).');
}

/** Executar uma vez, para autorizar e criar a planilha. */
function preparar() {
  aba_('logins'); aba_('passagem');
  UrlFetchApp.fetch(SITE, { muteHttpExceptions: true });
  console.log('Pronto. Planilha: ' + planilha_().getUrl());
}
