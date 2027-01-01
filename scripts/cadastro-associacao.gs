/**
 * Cadastro dos lotes da Associação no Google Drive — Google Apps Script (Bússola 1.95).
 *
 * Cada login grava e lê só os próprios lotes. Os dados ficam numa planilha do seu Google Drive, criada sozinha na
 * primeira gravação com o nome "Bússola — cadastro dos lotes":
 *   aba "lotes"      uma linha por lote (a coluna "dados" é a que o sistema lê de volta);
 *   aba "ocupantes"  uma linha por ocupante, para consulta e para alimentar o banco de dados principal;
 *   aba "logins"     quem pode usar. Um login novo aparece com a coluna "liberado" vazia: escreva SIM para liberar.
 *
 * Instalação (uma vez, na conta Google da Associação):
 *  1. Abra script.google.com → Novo projeto. Apague o conteúdo, cole este arquivo inteiro e salve.
 *  2. Implantar → Nova implantação → tipo "App da Web":
 *       Executar como: Eu      Quem pode acessar: Qualquer pessoa
 *     Autorize e copie o endereço que termina em /exec.
 *  3. Envie esse endereço no chat, para ser colocado no sistema (docs/js/config.js, cadastroAssociacao.url).
 *  4. Entre na Bússola, salve um lote, abra a planilha e escreva SIM na linha do seu login (aba "logins").
 *
 * Segurança: o sistema não envia a senha, e sim uma chave derivada dela; aqui fica só o resumo SHA-256 dessa chave.
 * Se o login trocar de senha, apague o conteúdo de "resumo" e de "liberado" na linha dele e libere de novo.
 */
const ABAS = {
  logins: ['login', 'resumo', 'liberado', 'primeiro_acesso'],
  lotes: ['login', 'lote_chave', 'atualizado_em', 'bairro', 'quadra', 'lote', 'inscricao', 'endereco', 'ocupacao', 'organizacao', 'observacao', 'dados'],
  ocupantes: ['login', 'lote_chave', 'bairro', 'quadra', 'lote', 'inscricao', 'ocupacao', 'organizacao', 'unidade', 'vinculo', 'nome', 'comercio', 'loja', 'area', 'subarea', 'contato', 'whatsapp', 'observacao', 'atualizado_em'],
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
    a.getRange(1, 1, a.getMaxRows(), ABAS[nome].length).setNumberFormat('@'); // tudo como texto: telefone não vira número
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
function resumo_(chave) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, chave).map((b) => ((b + 256) % 256).toString(16).padStart(2, '0')).join('');
}

/** Confere o login. Login novo entra na lista e espera a liberação de quem cuida da planilha. */
function conferir_(r) {
  const login = String(r.login || '').toLowerCase().slice(0, 80), chave = String(r.chave || '');
  if (!login || !/^[0-9a-f]{64}$/.test(chave)) throw new Error('acesso incompleto');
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

function gravar_(login, chaveLote, d) {
  const partes = String(chaveLote || '').split('|'); // "bairro|quadra|lote"
  if (partes.length !== 3) throw new Error('lote inválido');
  const local = partes.map((p) => txt_(p)), uso = txt_(d.uso), org = txt_(d.org);
  const json = JSON.stringify(d);
  if (json.length > 48000) throw new Error('cadastro do lote grande demais para uma célula');
  const lote = txt_(chaveLote, 120), em = txt_(d.em, 30), a = aba_('lotes'), linhas = a.getDataRange().getValues();
  const i = linhas.findIndex((l, k) => k > 0 && l[0] === login && String(l[1]) === lote);
  if (i > 0 && String(linhas[i][2]) > String(d.em || '')) return; // já há um mais novo, de outro aparelho
  const linha = [login, lote, em, ...local, txt_(d.ci), txt_(d.endereco), uso, org, txt_(d.obs, 2000), json];
  // ocupantes: retira os do lote e coloca os atuais
  const o = aba_('ocupantes'), atuais = o.getDataRange().getValues();
  folga_(o, (d.ocupantes || []).length);
  for (let k = atuais.length - 1; k > 0; k--) if (atuais[k][0] === login && String(atuais[k][1]) === lote) o.deleteRow(k + 1);
  const novas = (d.ocupantes || []).map((x) => [login, lote, ...local, txt_(d.ci), uso, org, txt_(x.un), txt_(x.vinc), txt_(x.nome),
    x.tipo === 'comercial' || x.tipo === 'misto' ? 'SIM' : '', txt_(x.loja), txt_(x.area), txt_(x.sub), txt_(x.tel), x.tel && x.zap ? 'SIM' : '', txt_(x.obs), em]);
  if (novas.length) o.getRange(o.getLastRow() + 1, 1, novas.length, novas[0].length).setNumberFormat('@').setValues(novas);
  // o lote por último: se algo falhar antes, a versão não fica registrada e o sistema envia de novo
  folga_(a, 1);
  a.getRange(i > 0 ? i + 1 : a.getLastRow() + 1, 1, 1, linha.length).setNumberFormat('@').setValues([linha]);
}

function doPost(e) {
  const saida = (o) => ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
  const trava = LockService.getScriptLock();
  try {
    const r = JSON.parse(e.postData.contents || '{}');
    trava.waitLock(20000);
    const login = conferir_(r);
    if (r.acao === 'gravar') { gravar_(login, r.lote, r.dados || {}); return saida({ ok: true }); }
    if (r.acao === 'ler') {
      const lotes = {};
      aba_('lotes').getDataRange().getValues().forEach((l, k) => { if (k > 0 && l[0] === login) { try { lotes[String(l[1])] = JSON.parse(l[11]); } catch (x) { /* linha alterada à mão */ } } });
      return saida({ ok: true, lotes });
    }
    return saida({ erro: 'pedido desconhecido' });
  } catch (x) { return saida({ erro: x.message }); } finally { trava.releaseLock(); }
}

function doGet() { return ContentService.createTextOutput('Bússola: cadastro dos lotes ligado.'); }
