// Simula o Google (planilha, propriedades e site) e confere scripts/cadastro-associacao.gs: fila, liberação e limpeza só do que já está no site.
import fs from 'node:fs'; import vm from 'node:vm'; import crypto from 'node:crypto'; import assert from 'node:assert';
const abas = {}, props = {}, site = {};
class Aba {
  constructor(nome) { this.nome = nome; this.l = []; this.max = 1000; }
  getName() { return this.nome; } getMaxRows() { return this.max; } getLastRow() { return this.l.length; } setFrozenRows() {}
  insertRowsAfter(_, n) { this.max += n; } appendRow(r) { this.l.push([...r]); }
  deleteRow(k) { assert(this.max > 2, 'o Google recusa apagar todas as linhas'); this.l.splice(k - 1, 1); this.max--; }
  getDataRange() { return { getValues: () => this.l.map((r) => [...r]) }; }
  getRange(l, c, n = 1, m = 1) { const g = { setNumberFormat: () => g, setFontWeight: () => g, setValue: (v) => { this.l[l - 1][c - 1] = v; return g; },
    setValues: (v) => { assert(l + n - 1 <= this.max && v.length === n && v.every((r) => r.length === m)); v.forEach((r, i) => { const d = (this.l[l - 1 + i] ||= []); r.forEach((x, j) => { d[c - 1 + j] = x; }); }); return g; } }; return g; }
}
const planilha = { getId: () => 'P', getUrl: () => 'U', getSheetByName: (n) => abas[n] || null, insertSheet: (n) => (abas[n] = new Aba(n)), deleteSheet: (a) => { delete abas[a.nome]; } };
const resposta = (t) => ({ t, setMimeType() { return this; } });
const g = vm.createContext({ console, Set,
  SpreadsheetApp: { create: () => planilha, openById: () => planilha, flush() {} },
  PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] ?? null, setProperty: (k, v) => { props[k] = v; }, getProperties: () => ({ ...props }) }) },
  Utilities: { DigestAlgorithm: { SHA_256: 1 }, computeDigest: (_, t) => [...crypto.createHash('sha256').update(t).digest()].map((b) => (b > 127 ? b - 256 : b)), getUuid: () => crypto.randomUUID(),
    base64EncodeWebSafe: (b) => `${Buffer.from(b.map((x) => (x + 256) % 256)).toString('base64url')}=` },
  LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) }, ContentService: { MimeType: { JSON: 1 }, createTextOutput: resposta },
  UrlFetchApp: { fetch: (u) => { const s = site[decodeURIComponent(u.split('/').pop().split('.json')[0])]; return { getResponseCode: () => (s ? 200 : 404), getContentText: () => JSON.stringify(s) }; } } });
vm.runInContext(fs.readFileSync(new URL('../scripts/cadastro-associacao.gs', import.meta.url), 'utf8'), g);
const post = (o) => JSON.parse(g.doPost({ postData: { contents: JSON.stringify(o) } }).t), get = (acao) => JSON.parse(g.doGet({ parameter: { acao } }).t);
const A = { login: 'a.b', chave: 'a'.repeat(64) }, B = { login: 'c', chave: 'b'.repeat(64) }, em = (n) => `2027-01-01T10:00:0${n}.000Z`, c = (x) => x.repeat(30);

g.preparar();
assert.match(post({ ...A, acao: 'ler' }).erro, /aguardando/); post({ ...B, acao: 'ler' });
abas.logins.l[1][2] = 'SIM'; abas.logins.l[2][2] = 'sim';
const k = post({ ...A, acao: 'ler' }).chave;
assert.equal(Buffer.from(k, 'base64url').length, 32); assert.equal(post({ ...A, acao: 'ler' }).chave, k); assert.notEqual(post({ ...B, acao: 'ler' }).chave, k);
assert.match(post({ ...A, chave: 'c'.repeat(64), acao: 'ler' }).erro, /senha diferente/);
// planilha da versão 1.95: os registros sem cifra voltam para o navegador da própria conta
abas.lotes = new Aba('lotes'); abas.lotes.l = [['login'], ['a.b', 'X|1|1', em(1), '', '', '', '', '', '', '', '', '{"uso":"vago","em":"' + em(1) + '"}']];
abas.ocupantes = new Aba('ocupantes'); abas.ocupantes.l = [['login'], ['a.b', 'X|1|1', ...Array(16).fill(''), em(1)]];
assert.deepEqual(Object.keys(post({ ...A, acao: 'ler' }).antigos), ['X|1|1']); assert.deepEqual(post({ ...B, acao: 'ler' }).antigos, {});
const r = post({ ...A, acao: 'gravar', chave_cofre: c('k').repeat(5), itens: [{ lote: 'X|1|1', em: em(1), c: c('a') }, { lote: 'X|1|2', em: em(3), c: c('b') }, { lote: '=x', em: em(1), c: c('a') }, { lote: 'X|1|3', em: em(1), c: 'z'.repeat(49001) }] });
assert.deepEqual(r.recusados, { '=x': 'lote inválido', 'X|1|3': 'cadastro grande demais' });
assert.deepEqual(post({ ...A, acao: 'gravar', itens: [{ lote: 'X|1|2', em: em(2), c: c('v') }] }).mais_novos, { 'X|1|2': { em: em(3), c: c('b') } }); // mais antigo não entra
post({ ...B, acao: 'gravar', itens: [{ lote: 'X|1|2', em: em(1), c: c('o') }] });
const f = get('fila').contas; assert.equal(f['a.b'].lotes['X|1|2'].c, c('b')); assert.equal(f['a.b'].chave_cofre, c('k').repeat(5)); assert.equal(f.c.lotes['X|1|2'].c, c('o'));
// limpeza: nada no site, nada sai
assert.equal(get('limpar').apagados, 0);
// o site tem o lote 1 e a versão anterior do lote 2: só o 1 sai (e as linhas dele da 1.95)
site['a.b'] = { lotes: { 'X|1|1': { em: em(1), c: c('a') }, 'X|1|2': { em: em(2), c: c('v') } } };
assert.equal(get('limpar').apagados, 3); assert(!abas.lotes && !abas.ocupantes);
post({ ...A, acao: 'gravar', itens: [{ lote: 'X|1|1', em: em(0), c: c('q') }] }); assert.equal(get('limpar').apagados, 1); // mais antigo que o do site
assert.deepEqual(Object.keys(get('fila').contas['a.b'].lotes), ['X|1|2']); assert.equal(get('fila').contas.c.lotes['X|1|2'].c, c('o'));
// mesma data e texto diferente: não é o mesmo registro
site['a.b'].lotes['X|1|2'] = { em: em(3), c: c('v') }; assert.equal(get('limpar').apagados, 0);
site['a.b'].lotes['X|1|2'].c = c('b'); assert.equal(get('limpar').apagados, 1); assert.deepEqual(get('fila').contas['a.b'], { chave_cofre: c('k').repeat(5), lotes: {} });
post({ ...B, acao: 'gravar', chave_cofre: c('w').repeat(5), itens: [] }); assert.equal(get('fila').contas.c.chave_cofre, c('w').repeat(5)); // só a chave
assert.match(post({ ...A, acao: 'gravar', lote: 'X|1|1', dados: {} }).erro, /recarregue/); // página da 1.95 ainda aberta
console.log('ok');
