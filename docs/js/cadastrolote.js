// Cadastro do lote pela Associação (1.91): ocupação, organização e ocupantes, com contato e área de atuação.
//
// Aberto, sem a senha do cofre, para a conta que o preencheu; cada login tem o seu cadastro, separado dos outros.
// Guardado na hora no aparelho e, com a gravação do sistema liberada, no banco privado (associacao/<login>/lotes.json).
// Entra sozinho no banco da Bússola (1.102), sempre cifrado (cadastro-cifra.js), com o Google Drive só de passagem.
// São nomes e contatos de moradores: nunca vão abertos para o repositório.
import { CFG } from './config.js';
import { el, aviso, baixarArquivo } from './util.js';
import { cofreDisponivel, cofreAberto } from './banco.js';
import { gravacaoAberta, aoMudarGravacao, lerDado, gravarDado } from './gravacao.js';
import { abrirArquivo, codigoCadastrado } from './cofre-chave.js';
import { abrirRegistros, chaveParaCofre, cifrarRegistro, deB64 } from './cadastro-cifra.js';

export const USOS = [['residencial', 'Residencial'], ['comercial', 'Comercial'], ['misto', 'Misto'], ['publico', 'Público'], ['religioso', 'Religioso'], ['vago', 'Desocupado']];
export const ORGS = [['individual', 'Individual'], ['quitinete', 'Quitinete'], ['condominio', 'Condomínio']];
export const VINCULOS = [['proprietario', 'Proprietário'], ['inquilino', 'Inquilino']];
/** Quem ocupa o imóvel (1.98): o registro guarda em `tipo`. */
export const PERFIS = [['residencial', 'Morador'], ['comercial', 'Comerciante'], ['misto', 'Misto']];
export const comercio = (o) => o?.tipo === 'comercial' || o?.tipo === 'misto';
export const AREAS_COMERCIO = {
  Alimentação: ['Restaurante', 'Pizzaria', 'Sanduíches e hamburgueria', 'Lanchonete', 'Padaria e confeitaria', 'Bar', 'Cafeteria', 'Açaí e sorveteria', 'Churrascaria e espetinho', 'Marmitaria', 'Doces e bolos', 'Delivery'],
  'Mercado e abastecimento': ['Supermercado', 'Mercearia e conveniência', 'Açougue', 'Hortifrúti', 'Distribuidora de bebidas', 'Gás e água'],
  Saúde: ['Clínica médica', 'Odontologia', 'Farmácia', 'Laboratório', 'Fisioterapia', 'Psicologia', 'Ótica', 'Hospital'],
  'Bem-estar e beleza': ['Salão de beleza', 'Barbearia', 'Estética', 'Academia', 'Pilates e ioga', 'Massagem e spa'],
  Educação: ['Educação infantil', 'Ensino fundamental ou médio', 'Ensino superior', 'Idiomas', 'Cursos profissionalizantes', 'Reforço escolar', 'Música, dança e lutas'],
  Serviços: ['Advocacia', 'Contabilidade', 'Imobiliária', 'Engenharia e arquitetura', 'Informática e celulares', 'Gráfica e papelaria', 'Lavanderia', 'Costura', 'Eventos', 'Banco e lotérica', 'Assistência técnica', 'Escritório'],
  Automotivo: ['Oficina mecânica', 'Autopeças', 'Lava a jato', 'Funilaria e pintura', 'Pneus e alinhamento', 'Posto de combustível', 'Compra e venda de veículos', 'Estacionamento'],
  'Moda e varejo': ['Roupas', 'Calçados e acessórios', 'Móveis e decoração', 'Eletrodomésticos e eletrônicos', 'Presentes e utilidades', 'Joias e relógios'],
  'Casa e construção': ['Material de construção', 'Marcenaria', 'Serralheria', 'Vidraçaria', 'Elétrica e hidráulica', 'Tintas'],
  Pets: ['Pet shop', 'Clínica veterinária', 'Banho e tosa'],
  'Hospedagem e lazer': ['Hotel e pousada', 'Casa de festas', 'Clube', 'Jogos'],
  'Indústria e logística': ['Fábrica', 'Confecção', 'Depósito', 'Transportadora'],
  Outra: [],
};
/** Área provável pela descrição da atividade na Receita (só sugestão, para confirmar). */
const PALPITES = [[/pizz/i, 'Alimentação', 'Pizzaria'], [/lanchon|sandu/i, 'Alimentação', 'Lanchonete'], [/restaurante/i, 'Alimentação', 'Restaurante'], [/padaria|confeit/i, 'Alimentação', 'Padaria e confeitaria'],
  [/\bbar(es)?\b/i, 'Alimentação', 'Bar'], [/aliment|refei/i, 'Alimentação', ''], [/supermercad|merc(earia|ado)|bebidas|carnes|hortifr/i, 'Mercado e abastecimento', ''], [/odonto/i, 'Saúde', 'Odontologia'], [/farm[aá]c/i, 'Saúde', 'Farmácia'],
  [/m[eé]dic|sa[uú]de|fisiot|psico|laborat/i, 'Saúde', ''], [/cabeleir|beleza|est[eé]tic|manicure/i, 'Bem-estar e beleza', 'Salão de beleza'], [/\bcondicionamento f|academia/i, 'Bem-estar e beleza', 'Academia'],
  [/idioma/i, 'Educação', 'Idiomas'], [/ensino|educa|treinamento|curso/i, 'Educação', ''], [/ve[ií]culo|automot|motociclet|pneu/i, 'Automotivo', ''], [/vestu|cal[cç]ado|roupa/i, 'Moda e varejo', 'Roupas'],
  [/constru[cç]|marcen|serralh|vidra/i, 'Casa e construção', ''], [/animais|veterin/i, 'Pets', ''], [/hot[eé]is|hospedag/i, 'Hospedagem e lazer', 'Hotel e pousada'], [/fabrica|confec/i, 'Indústria e logística', ''],
  [/advoca/i, 'Serviços', 'Advocacia'], [/contab/i, 'Serviços', 'Contabilidade'], [/im[oó]ve|imobili/i, 'Serviços', 'Imobiliária'], [/servi[cç]o|repara|manuten|consult|escrit/i, 'Serviços', '']];
export const palpiteArea = (t) => { const p = PALPITES.find(([re]) => re.test(t || '')); return p ? { area: p[1], sub: p[2] } : { area: '', sub: '' }; };

export const so = (t) => String(t || '').replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '');
/** Número só com DDD e assinante (sem o 55 e sem o zero de longa distância). */
const nacional = (t) => so(t).replace(/^0(?=\d{10,11}$)/, '');
export const ehCelular = (t) => { const d = nacional(t); return (d.length === 11 && d[2] === '9') || (d.length === 9 && d[0] === '9'); };
export function fmtTel(t) {
  const d = nacional(t);
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  if (d.length === 9) return `${d.slice(0, 5)}-${d.slice(5)}`;
  if (d.length === 8) return `${d.slice(0, 4)}-${d.slice(4)}`;
  return String(t || '').trim();
}
const comDDD = (t) => { const d = nacional(t); return d.length === 8 || d.length === 9 ? `62${d}` : d; };
const NS = 'http://www.w3.org/2000/svg';
function icone(caminho, classe, rotulo) {
  const s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', classe); s.setAttribute('role', 'img'); s.setAttribute('aria-label', rotulo);
  const p = document.createElementNS(NS, 'path'); p.setAttribute('d', caminho); s.append(p); return s;
}
// balão de conversa com telefone (desenho próprio) e telefone de mesa
const ZAP = 'M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 2a8 8 0 1 1-4.3 14.8l-.4-.2-2.5.6.7-2.4-.3-.4A8 8 0 0 1 12 4zM8.9 7.4c-.3 0-.7.1-1 .5-.4.4-1 1.1-1 2.3 0 1.300 1 2.700 2.300 4 1.500 1.500 3.300 2.400 4.600 2.400 1.100 0 2-.6 2.300-1.300.2-.5.2-.9.1-1l-2.300-1.200c-.3-.1-.5 0-.7.2l-.7.9c-.2.2-.4.2-.6.1-1.200-.5-2.200-1.400-2.800-2.500-.1-.2-.1-.4.1-.6l.6-.7c.1-.2.2-.4.1-.6l-.7-1.900c-.1-.4-.3-.5-.6-.6z';
const FIXO = 'M12 5c4.500 0 8.500 1.400 10 3.600.6.900.3 2.900-.3 3.400-.5.4-3.700-.2-4.200-.7-.5-.5-.2-1.900-.7-2.300C16 8.300 14 8 12 8s-4 .3-4.800 1c-.5.4-.2 1.800-.7 2.300-.5.5-3.700 1.100-4.200.7C1.700 11.500 1.400 9.500 2 8.600 3.500 6.400 7.500 5 12 5zM8.500 11h7l3.500 6.500V20a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-2.500zM12 13a2.700 2.700 0 1 0 0 5.400A2.700 2.700 0 0 0 12 13z';
/** Contato: WhatsApp abre a conversa; telefone comum, a ligação. */
export function contato(tel, zap, texto = '', dica = 'Abrir a conversa no WhatsApp') {
  if (!so(tel)) return null;
  const d = comDDD(tel);
  return zap ? el('a', { class: 'cl-contato zap', href: `https://wa.me/55${d}`, target: '_blank', rel: 'noopener', title: dica }, icone(ZAP, 'cl-ic', 'WhatsApp'), texto || fmtTel(tel))
    : el('a', { class: 'cl-contato', href: `tel:+55${d}`, title: 'Ligar' }, texto ? null : icone(FIXO, 'cl-ic', 'Telefone'), texto || fmtTel(tel));
}
/** Chave do número: DDD (62 na falta) e os 8 últimos dígitos, com ou sem o nono dígito. */
export const chaveTel = (t) => { const d = comDDD(t); return d.length < 10 ? d : d.slice(0, 2) + d.slice(-8); };
export const telCompleto = (t) => /^[1-9]{2}\d{8,9}$/.test(comDDD(t));
/**
 * Um número com as ações dele (1.108). WhatsApp informado: o número abre a conversa e "Ligar" faz a ligação. Celular sem essa
 * informação: o número liga e "WhatsApp?" tenta a conversa, sem afirmar que existe. Fixo: só a ligação.
 */
export function linhaTelefone(tel, whats = false) {
  const certo = telCompleto(tel);
  return el('span', { class: 'pl-fone' }, whats && certo ? [contato(tel, true), contato(tel, false, 'Ligar')]
    : [contato(tel, false), certo && ehCelular(tel) ? el('a', { class: 'cl-contato tentar', href: `https://wa.me/55${comDDD(tel)}`, target: '_blank', rel: 'noopener', title: 'Celular: o WhatsApp deste número ainda não foi confirmado' }, 'WhatsApp?') : null]);
}

/** Cadastro de um login: lê e grava por lote ("bairro|quadra|lote"). */
export class CadastroAssociacao {
  constructor(login) {
    this.login = login || 'anonimo';
    this.chave = `bussola:cadastro-lotes:${this.login}`;
    this.arq = `associacao/${this.login.normalize('NFD').replace(/[^\w.-]+/g, '_')}/lotes.json`;
    try { this.lotes = JSON.parse(localStorage.getItem(this.chave) || '{}'); } catch { this.lotes = {}; }
    this.aoMudar = () => {};
    aoMudarGravacao((aberta) => { if (aberta) this.sincronizar().catch(() => {}); });
    if (gravacaoAberta()) this.sincronizar().catch(() => {});
    this.chaveDrive = `bussola:cadastro-drive:${this.login}`; // por lote, a versão que está na passagem (fila) e no banco
    let g = null; try { g = JSON.parse(localStorage.getItem(this.chaveDrive) || 'null'); } catch { /* recomeça */ }
    this.fila = g?.fila || {}; this.banco = g?.banco || {}; this.k = g?.k || ''; // k: chave da conta (cadastro-cifra.js)
    this.erroDrive = ''; this.outras = {};
    addEventListener('online', () => { if (this.erroDrive) this.sincronizarDrive(); }); // a internet voltou: envia o que ficou só no aparelho
    addEventListener('bussola:cofre', () => this._lerOutras().catch((e) => console.warn('cadastros das contas:', e.message)));
    this.sincronizarDrive();
    this._lerOutras().catch(() => {});
  }
  // ---- Banco da Bússola (data/bairros/cadastros/<login>.json), alimentado sozinho. O registro sai do aparelho cifrado, passa
  // pelo Google Drive (scripts/cadastro-associacao.gs), entra no banco (scripts/receber_cadastros.py) e é apagado do Drive.
  get driveLigado() { return !!CFG.cadastroAssociacao?.url && !!window.bussolaSessao?.chaveCadastro; }
  get situacaoDrive() {
    if (!CFG.cadastroAssociacao?.url) return 'O cadastro fica neste aparelho.';
    if (!window.bussolaSessao?.chaveCadastro) return 'Para enviar ao banco da Bússola, saia e entre de novo.';
    return this.erroDrive || (this._esperando().length ? 'Salvo. Entra no banco da Bússola em alguns minutos.' : 'Guardado no banco da Bússola.');
  }
  /** Situação de um lote: no banco, a caminho ou só neste aparelho. */
  situacaoDe(k) {
    const r = this.lotes[k];
    if (!r) return this.outras[k] ? `Cadastro da conta ${this.outras[k].por}.` : '';
    if (this.banco[k] === r.em) return 'Guardado no banco da Bússola.';
    if (this.fila[k] === r.em) return Date.now() - Date.parse(r.em) > 864e5 ? 'Salvo no Google Drive. A entrada no banco está demorando mais que o normal.' : 'Salvo. Entra no banco da Bússola em alguns minutos.';
    return this.situacaoDrive;
  }
  _esperando() { return Object.keys(this.lotes).filter((k) => this.banco[k] !== this.lotes[k].em); }
  async _pedirDrive(acao, resto = {}) {
    // text/plain evita a consulta prévia de CORS, que o Apps Script não atende
    const r = await fetch(CFG.cadastroAssociacao.url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ acao, login: this.login, chave: window.bussolaSessao.chaveCadastro, ...resto }) });
    const d = await r.json(); if (d.erro) throw new Error(d.erro); return d;
  }
  async _pedirBanco(nome) {
    const r = await fetch(`${CFG.dados}bairros/cadastros/${encodeURIComponent(nome)}.json`, { cache: 'no-cache' });
    if (!r.ok) throw new Error(`banco respondeu ${r.status}`);
    return r.json();
  }
  /** Cadastro desta conta no banco, ainda cifrado; {} se ela não tem nenhum. */
  async _lerBanco() { return (await this._pedirBanco('indice')).contas.includes(this.login) ? this._pedirBanco(this.login) : {}; }
  /** Junta registros cifrados aos do aparelho; só abre os mais novos. */
  async _receber(lotes) {
    const novos = Object.fromEntries(Object.entries(lotes || {}).filter(([k, x]) => String(x.em) > String(this.lotes[k]?.em || '')));
    if (Object.keys(novos).length) this.lotes = CadastroAssociacao.juntar(this.lotes, await abrirRegistros(this.k, this.login, novos));
  }
  /** Traz o que esta conta gravou em outros aparelhos e envia o que falta; o que for salvo no meio do caminho também vai. */
  sincronizarDrive() {
    if (!this.driveLigado) return Promise.resolve(false);
    return (this._indoDrive ||= (async () => {
      try {
        const banco = await this._lerBanco().catch(() => null), versoes = (l) => Object.fromEntries(Object.entries(l || {}).map(([k, x]) => [k, x.em]));
        if (banco) { this.banco = versoes(banco.lotes); if (this.k) await this._receber(banco.lotes); }
        const d = await this._pedirDrive('ler');
        if (!d.chave) throw new Error('falta atualizar o script do Google Drive');
        this.k = d.chave; this.fila = versoes(d.fila);
        await this._receber(banco?.lotes); await this._receber(d.fila);
        this.lotes = CadastroAssociacao.juntar(this.lotes, d.antigos); this._local(); // gravados pelo script da 1.95, ainda sem cifra
        const codigo = banco && !banco.chave_cofre && Object.keys(this.lotes).length ? await codigoCadastrado() : null;
        let chave_cofre = codigo ? await chaveParaCofre(this.k, codigo) : undefined;
        const recusados = {}; let motivo = ''; // um lote recusado não segura os outros; sem resposta, para e tenta depois
        const pendentes = () => this._esperando().filter((k) => this.fila[k] !== this.lotes[k].em && recusados[k] !== this.lotes[k].em);
        for (let falta = pendentes(); falta.length; falta = pendentes()) {
          const itens = await Promise.all(falta.slice(0, 40).map(async (lote) => { const dados = this.lotes[lote]; return { lote, em: dados.em, c: await cifrarRegistro(this.k, this.login, lote, dados) }; }));
          const r = await this._pedirDrive('gravar', { itens, chave_cofre }); chave_cofre = undefined;
          for (const { lote, em } of itens) if (r.recusados?.[lote]) { recusados[lote] = em; motivo = r.recusados[lote]; } else this.fila[lote] = em;
          for (const [lote, x] of Object.entries(r.mais_novos || {})) this.fila[lote] = x.em; // outro aparelho salvou depois: vale o dele
          await this._receber(r.mais_novos); this._local();
        }
        if (chave_cofre) await this._pedirDrive('gravar', { itens: [], chave_cofre }); // registros já enviados, mas sem a chave para o cofre
        const quais = Object.keys(recusados).map((k) => k.split('|').slice(1).join('/'));
        this.erroDrive = quais.length ? `Guardado neste aparelho; não entrou ${quais.length === 1 ? 'o lote' : 'os lotes'} ${quais.slice(0, 5).join(', ')} (${motivo}).` : '';
      } catch (e) { this.erroDrive = `Guardado neste aparelho; o envio ainda não foi possível (${e.message}).`; }
      finally { this._indoDrive = null; this._local(); try { localStorage.setItem(this.chaveDrive, JSON.stringify({ k: this.k, fila: this.fila, banco: this.banco })); } catch { /* sem espaço: reenvia depois */ } }
      // sem resposta (ou login ainda não liberado), tenta de novo sozinho: 1, 2, 4… até de 15 em 15 minutos; a caminho do banco, confere em 15
      clearTimeout(this._denovo); this._espera = this.erroDrive ? Math.min((this._espera || 30000) * 2, 900000) : 0;
      if (this.erroDrive || this._esperando().length) this._denovo = setTimeout(() => this.sincronizarDrive(), this._espera || 900000);
      this.aoMudar();
      return !this.erroDrive;
    })());
  }
  /** Com o cofre aberto, lê também o cadastro das outras contas; com ele fechado, esquece. */
  async _lerOutras() {
    if (!cofreAberto()) { if (Object.keys(this.outras).length) { this.outras = {}; this.aoMudar(); } return; }
    const [codigo, indice] = await Promise.all([codigoCadastrado(), this._pedirBanco('indice')]);
    if (!codigo) return;
    let outras = {};
    for (const login of indice.contas.filter((x) => x !== this.login)) {
      try {
        const b = await this._pedirBanco(login); if (!b.chave_cofre) continue;
        outras = CadastroAssociacao.juntar(outras, await abrirRegistros((await abrirArquivo(deB64(b.chave_cofre), codigo)).k, login, b.lotes));
      } catch (e) { console.warn('cadastro da conta', login, e.message); }
    }
    if (!cofreAberto()) return;
    this.outras = outras; this.aoMudar();
  }
  /** Registro do lote: o desta conta ou, com o cofre aberto, o de outra. */
  de(k) { const r = this.lotes[k] || this.outras[k]; return r && !r.apagado ? r : null; }
  todos() { return Object.entries({ ...this.outras, ...this.lotes }).filter(([, r]) => !r.apagado); }
  _local() { try { localStorage.setItem(this.chave, JSON.stringify(this.lotes)); return true; } catch { return false; } }
  /** Junta dois cadastros: em cada lote vale o registro mais recente. */
  static juntar(a, b) { const r = { ...(a || {}) }; for (const [k, v] of Object.entries(b || {})) if (!r[k] || String(v.em) > String(r[k].em)) r[k] = v; return r; }
  async salvar(k, registro) {
    this.lotes[k] = { ...registro, em: new Date().toISOString(), por: this.login };
    const ok = this._local();
    this.aoMudar();
    const drive = this.driveLigado ? await this.sincronizarDrive() : null;
    if (!gravacaoAberta() && drive !== null && ok) { aviso(this.situacaoDrive, drive ? 'info' : 'alerta'); return; }
    if (!gravacaoAberta()) { aviso(ok ? 'Cadastro salvo na sua conta, neste aparelho.' : 'O navegador não deixou guardar o cadastro neste aparelho.', ok ? 'info' : 'alerta'); return; }
    try { await this.sincronizar(); aviso('Cadastro salvo no sistema.'); } catch (e) { aviso(`Salvo neste aparelho; o sistema não respondeu (${e.message}).`, 'alerta'); }
  }
  /** Lê o que está no sistema, junta com o do aparelho e grava o que faltar lá. */
  async sincronizar() {
    const la = (await lerDado(this.arq))?.lotes || {};
    this.lotes = CadastroAssociacao.juntar(la, this.lotes); this._local(); this.aoMudar();
    if (Object.entries(this.lotes).some(([k, v]) => la[k]?.em !== v.em)) await gravarDado(this.arq, (atual) => ({ login: this.login, lotes: CadastroAssociacao.juntar(atual?.lotes, this.lotes) }), 'Cadastro de lotes da Associação');
  }
  baixar() { baixarArquivo(`cadastro-lotes-${this.login}-${new Date().toISOString().slice(0, 10)}.json`, new Blob([JSON.stringify({ login: this.login, lotes: this.lotes }, null, 1)], { type: 'application/json' })); }
  baixarPlanilha() {
    const col = ['Bairro', 'Quadra', 'Lote', 'Ocupação', 'Organização', 'Unidade', 'Tipo', 'Nome', 'Telefone', 'WhatsApp', 'Vínculo', 'Estabelecimento', 'Área', 'Subárea', 'Observações', 'Atualizado em'];
    // apóstrofo antes de = + - @: a planilha não executa o texto como fórmula
    const c = (v) => { const t = String(v ?? ''); return `"${(/^[=+\-@]/.test(t) ? `'${t}` : t).replace(/"/g, '""')}"`; };
    const nome = (lista, k) => lista.find(([x]) => x === k)?.[1] || '';
    const linhas = this.todos().flatMap(([k, r]) => (r.ocupantes?.length ? r.ocupantes : [{}]).map((o) => [...k.split('|'), nome(USOS, r.uso === 'abandonado' ? 'vago' : r.uso), nome(ORGS, r.org), o.un, comercio(o) ? (o.tipo === 'misto' ? 'Misto' : 'Comercial') : o.nome ? 'Residencial' : '',
      o.nome, o.tel ? fmtTel(o.tel) : '', o.whats ?? (o.zap && o.tel) ? fmtTel(o.whats ?? o.tel) : '', o.vinc ? nome(VINCULOS, o.vinc) : '', o.loja, o.area, o.sub, o.obs || r.obs, r.em?.slice(0, 10)]));
    baixarArquivo(`cadastro-lotes-${this.login}.csv`, new Blob([`\ufeff${[col, ...linhas].map((l) => l.map(c).join(';')).join('\r\n')}`], { type: 'text/csv;charset=utf-8' }));
  }
  async importar(arquivo) {
    const d = JSON.parse(await arquivo.text());
    if (!d?.lotes || typeof d.lotes !== 'object') throw new Error('o arquivo não é um cadastro de lotes da Bússola');
    this.lotes = CadastroAssociacao.juntar(this.lotes, d.lotes); this._local(); this.aoMudar();
    if (gravacaoAberta()) await this.sincronizar();
    await this.sincronizarDrive();
    return Object.keys(d.lotes).length;
  }
}

/** Finalidade (cor do lote no mapa) que corresponde ao cadastro. */
export function finalidadeDe(r) {
  if (!r?.uso) return '';
  if (r.uso === 'vago' || r.uso === 'abandonado') return 'Desocupado'; // vago e abandonado são um tipo só (1.104)
  if (r.uso === 'religioso') return 'Religioso';
  if (r.uso === 'publico') return 'Institucional / Público';
  const c = r.org === 'condominio';
  return { residencial: c ? 'Condomínio residencial' : 'Residencial', comercial: c ? 'Condomínio comercial' : 'Comercial', misto: c ? 'Condomínio misto' : 'Misto' }[r.uso] || '';
}

/** Telefones, e-mails e nomes do levantamento abrem com a senha do cofre; sem ela, o campo sai vazio, sem aviso. */
export const contatosAbertos = () => !cofreDisponivel() || cofreAberto();

/** Nome sem o número do CNPJ ou CPF que a Receita põe na razão social do empresário individual. */
export const semDoc = (t) => String(t || '').replace(/^\d{2}\.\d{3}\.\d{3}\s+/, '').replace(/\s+\d{11}$/, '').trim();
const titular = (e) => /^\d{2}\.\d{3}\.\d{3}\s|\s\d{11}$/.test(String(e['Razão social'] || '').trim()) || /Titular/i.test(e['Sócios (Receita Federal)'] || '');

/** Empresa do levantamento (Receita) como ocupante do lote. Responsável: o titular ou o primeiro administrador do quadro de sócios. */
export function ocupanteDaEmpresa(e) {
  const tel = contatosAbertos() ? String(e.Telefone || '').split(/[;/]/)[0].trim() : '';
  const socios = contatosAbertos() ? String(e['Sócios (Receita Federal)'] || '').split(/;\s*/).filter(Boolean) : [];
  const resp = semDoc((socios.find((s) => /Administrador|Titular|Presidente|Diretor/i.test(s)) || '').replace(/\s*\(.*$/, ''));
  const loja = semDoc(e['Nome fantasia'] || e['Razão social']), nome = resp || (contatosAbertos() && titular(e) ? semDoc(e['Razão social']) : '');
  return { tipo: 'comercial', loja, nome: nome.toUpperCase() === loja.toUpperCase() ? '' : nome, tel,
    un: (String(e.Complemento || '').match(/\b(sala|loja|apto?|apartamento|casa|box|bloco|andar|quiosque|galp[aã]o)\b\.?\s*[\w-]*/i) || [''])[0].trim(), ...palpiteArea(e['Descrição do CNAE']) };
}

/** Lote sem empresa, com um só nome e um só telefone no levantamento: esse é o ocupante. Com vários, não dá para saber quem é quem. */
function ocupanteDoLevantamento(uso, col) {
  if (!contatosAbertos() || !['residencial', 'comercial', 'misto'].includes(uso)) return [];
  const so1 = (v, sep) => { const l = String(v || '').split(sep).map((x) => x.trim()).filter(Boolean); return l.length === 1 ? l[0] : l.length ? null : ''; };
  const loja = uso === 'residencial' ? '' : so1(col('Nomes no levantamento'), ' / '), nome = so1(col('Contatos do levantamento'), ';'), tel = so1(col('Telefones do levantamento'), ';');
  if (loja === null || nome === null || !(loja || nome)) return [];
  return [{ tipo: uso, loja, nome: nome.toUpperCase() === loja.toUpperCase() ? '' : nome, tel: tel || '', un: '', area: '', sub: '' }];
}

const nomeIgual = (t) => semDoc(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
/**
 * Proprietário ou inquilino: só o que tem prova. `donos` é o cadastro tributário (com o cofre aberto). Vale como prova de
 * proprietário o mesmo CPF ou CNPJ, ou o mesmo nome completo, entre quem ocupa e o proprietário daquela inscrição. Ser sócio
 * do ocupante não prova (a empresa é outra pessoa): vira só a dica. Inquilino nenhuma base traz: vem do cadastro da conta.
 */
export function vinculoComProva(o, { donos = [], insc = '', imoveis = 1, empresa = null } = {}) {
  if (o.vinc) return { vinc: o.vinc };
  const d = insc ? donos.filter((x) => so(x.INSCRICAO) === so(insc)) : donos.length === 1 && imoveis <= 1 ? donos : [];
  for (const x of d) {
    const doc = String(x.CPF_CNPJ || '').replace(/\D/g, ''), dono = nomeIgual(x.PROPRIETAR), completo = dono.split(' ').length > 1;
    const docs = empresa ? [String(empresa.CNPJ || '').replace(/\D/g, ''), (String(empresa['Razão social'] || '').match(/\s(\d{11})$/) || [])[1]] : [];
    if (doc.length >= 11 && docs.includes(doc)) return { vinc: 'proprietario', prova: 'mesmo CPF ou CNPJ do cadastro da Prefeitura' };
    const nomes = empresa ? [empresa['Razão social'], titular(empresa) ? o.nome : ''] : [comercio(o) && o.loja ? '' : o.nome];
    if (completo && nomes.some((n) => n && nomeIgual(n) === dono)) return { vinc: 'proprietario', prova: 'mesmo nome do proprietário no cadastro da Prefeitura' };
    if (completo && empresa && String(empresa['Sócios (Receita Federal)'] || '').split(';').some((s) => nomeIgual(s.replace(/\(.*$/, '')) === dono)) return { vinc: '', prova: 'um sócio da empresa é o proprietário no cadastro da Prefeitura' };
  }
  return { vinc: '' };
}

/** O que o levantamento já sabe do lote, para o quadro não abrir vazio (a confirmar pela Associação). */
export function sugestao(extra) {
  const f = String(extra?.finalidade || ''), col = (n) => extra?.valores?.[extra.colunas?.indexOf(n)];
  const provavel = { morador: 'residencial', comerciante: 'comercial', misto: 'misto' }[String(col('Ocupação provável') || '').trim().toLowerCase()]; // base dos dois bairros
  const uso = /abandonad|vago|desocupad/i.test(f) ? 'vago' : /religios/i.test(f) ? 'religioso' : /p[úu]blico/i.test(f) ? 'publico' : /misto/i.test(f) ? 'misto' : /comercial/i.test(f) ? 'comercial' : /residencial|casas/i.test(f) ? 'residencial' : provavel || '';
  const org = ['', 'vago', 'publico', 'religioso'].includes(uso) ? '' : /condom/i.test(f) ? 'condominio' : (+col('Unid. residenciais') || 0) > 1 ? 'quitinete' : 'individual';
  const daReceita = (extra?.empresas || []).slice(0, 60).map(ocupanteDaEmpresa), ocupantes = daReceita.length ? daReceita : ocupanteDoLevantamento(uso, col);
  return { uso, org, ocupantes };
}
