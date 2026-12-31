// Cadastro do lote pela Associação (1.91): ocupação, organização e ocupantes, com contato e área de atuação.
//
// Aberto, sem a senha do cofre, para a conta que o preencheu; cada login tem o seu cadastro, separado dos outros.
// Guardado na hora no aparelho e, com a gravação do sistema liberada, no banco privado (associacao/<login>/lotes.json).
// Com o Google Drive ligado (CFG.cadastroAssociacao.url, 1.95), vai também para a planilha da Associação, sem pedir senha.
// Nunca vai para o repositório público: são nomes e contatos de moradores.
import { CFG } from './config.js';
import { el, aviso, baixarArquivo } from './util.js';
import { gravacaoAberta, aoMudarGravacao, lerDado, gravarDado } from './gravacao.js';

export const USOS = [['residencial', 'Residencial'], ['comercial', 'Comercial'], ['misto', 'Misto'], ['publico', 'Público'], ['vago', 'Vago']];
export const ORGS = [['individual', 'Individual'], ['quitinete', 'Quitinete'], ['condominio', 'Condomínio']];
const VINCULOS = [['', 'Não informado'], ['proprietario', 'Proprietário'], ['inquilino', 'Inquilino']];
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
export const ehCelular = (t) => { const d = so(t); return (d.length === 11 && d[2] === '9') || (d.length === 9 && d[0] === '9'); };
export function fmtTel(t) {
  const d = so(t);
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  if (d.length === 9) return `${d.slice(0, 5)}-${d.slice(5)}`;
  if (d.length === 8) return `${d.slice(0, 4)}-${d.slice(4)}`;
  return String(t || '').trim();
}
const comDDD = (t) => { const d = so(t); return d.length === 8 || d.length === 9 ? `62${d}` : d; };
const NS = 'http://www.w3.org/2000/svg';
function icone(caminho, classe, rotulo) {
  const s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', classe); s.setAttribute('role', 'img'); s.setAttribute('aria-label', rotulo);
  const p = document.createElementNS(NS, 'path'); p.setAttribute('d', caminho); s.append(p); return s;
}
// balão de conversa com telefone (desenho próprio) e telefone de mesa
const ZAP = 'M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 2a8 8 0 1 1-4.3 14.8l-.4-.2-2.5.6.7-2.4-.3-.4A8 8 0 0 1 12 4zM8.9 7.4c-.3 0-.7.1-1 .5-.4.4-1 1.1-1 2.3 0 1.300 1 2.700 2.300 4 1.500 1.500 3.300 2.400 4.600 2.400 1.100 0 2-.6 2.300-1.300.2-.5.2-.9.1-1l-2.300-1.200c-.3-.1-.5 0-.7.2l-.7.9c-.2.2-.4.2-.6.1-1.200-.5-2.200-1.400-2.800-2.500-.1-.2-.1-.4.1-.6l.6-.7c.1-.2.2-.4.1-.6l-.7-1.900c-.1-.4-.3-.5-.6-.6z';
const FIXO = 'M12 5c4.500 0 8.500 1.400 10 3.600.6.900.3 2.900-.3 3.400-.5.4-3.700-.2-4.200-.7-.5-.5-.2-1.900-.7-2.300C16 8.300 14 8 12 8s-4 .3-4.800 1c-.5.4-.2 1.800-.7 2.300-.5.5-3.700 1.100-4.200.7C1.700 11.500 1.400 9.500 2 8.600 3.500 6.400 7.500 5 12 5zM8.500 11h7l3.500 6.500V20a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-2.500zM12 13a2.700 2.700 0 1 0 0 5.400A2.700 2.700 0 0 0 12 13z';
/** Contato: WhatsApp abre a conversa; telefone comum, a ligação. */
export function contato(tel, zap) {
  if (!so(tel)) return null;
  const d = comDDD(tel);
  return zap ? el('a', { class: 'cl-contato zap', href: `https://wa.me/55${d}`, target: '_blank', rel: 'noopener', title: 'Abrir no WhatsApp' }, icone(ZAP, 'cl-ic', 'WhatsApp'), fmtTel(tel))
    : el('a', { class: 'cl-contato', href: `tel:+55${d}`, title: 'Ligar' }, icone(FIXO, 'cl-ic', 'Telefone'), fmtTel(tel));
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
    this.chaveDrive = `bussola:cadastro-drive:${this.login}`; // lote -> versão que já está no Drive
    try { this.noDrive = JSON.parse(localStorage.getItem(this.chaveDrive) || '{}'); } catch { this.noDrive = {}; }
    this.erroDrive = '';
    addEventListener('online', () => { if (this.erroDrive) this.sincronizarDrive(); }); // a internet voltou: envia o que ficou só no aparelho
    this.sincronizarDrive();
  }
  // ---- Google Drive (1.95): cada login lê e grava só o seu cadastro, por scripts/cadastro-associacao.gs
  get driveLigado() { return !!CFG.cadastroAssociacao?.url && !!window.bussolaSessao?.chaveCadastro; }
  get situacaoDrive() {
    if (!CFG.cadastroAssociacao?.url) return 'Google Drive ainda não ligado: o cadastro fica neste aparelho.';
    if (!window.bussolaSessao?.chaveCadastro) return 'Para guardar no Google Drive, saia e entre de novo.';
    return this.erroDrive || 'Guardado no Google Drive.';
  }
  async _pedirDrive(acao, resto = {}) {
    // text/plain evita a consulta prévia de CORS, que o Apps Script não atende
    const r = await fetch(CFG.cadastroAssociacao.url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ acao, login: this.login, chave: window.bussolaSessao.chaveCadastro, ...resto }) });
    const d = await r.json(); if (d.erro) throw Object.assign(new Error(d.erro), { recusado: true }); return d;
  }
  _faltaNoDrive() { return Object.keys(this.lotes).filter((k) => this.noDrive[k] !== this.lotes[k].em); }
  /** Envia o que falta e traz o que este login gravou em outros aparelhos; o que for salvo no meio do caminho também vai. */
  sincronizarDrive() {
    if (!this.driveLigado) return Promise.resolve(false);
    return (this._indoDrive ||= (async () => {
      try {
        const { lotes = {} } = await this._pedirDrive('ler');
        for (const [k, r] of Object.entries(lotes)) this.noDrive[k] = r.em;
        this.lotes = CadastroAssociacao.juntar(this.lotes, lotes); this._local();
        const recusados = {}; let motivo = ''; // um lote recusado não segura os outros; sem resposta, para e tenta depois
        const pendentes = () => this._faltaNoDrive().filter((k) => recusados[k] !== this.lotes[k].em);
        for (let falta = pendentes(); falta.length; falta = pendentes()) {
          for (const lote of falta) {
            const dados = this.lotes[lote];
            try { await this._pedirDrive('gravar', { lote, dados }); this.noDrive[lote] = dados.em; delete recusados[lote]; } catch (e) { if (!e.recusado) throw e; recusados[lote] = dados.em; motivo = e.message; }
          }
        }
        const quais = Object.keys(recusados).map((k) => k.split('|').slice(1).join('/'));
        this.erroDrive = quais.length ? `Guardado neste aparelho; o Google Drive recusou ${quais.length === 1 ? 'o lote' : 'os lotes'} ${quais.slice(0, 5).join(', ')} (${motivo}).` : '';
      } catch (e) { this.erroDrive = `Guardado neste aparelho; o Google Drive não respondeu (${e.message}).`; }
      finally { this._indoDrive = null; try { localStorage.setItem(this.chaveDrive, JSON.stringify(this.noDrive)); } catch { /* sem espaço: reenvia depois */ } }
      // sem resposta (ou login ainda não liberado), tenta de novo sozinho: 1, 2, 4… até de 15 em 15 minutos
      clearTimeout(this._denovo); this._espera = this.erroDrive ? Math.min((this._espera || 30000) * 2, 900000) : 0;
      if (this.erroDrive) this._denovo = setTimeout(() => this.sincronizarDrive(), this._espera);
      this.aoMudar();
      return !this.erroDrive;
    })());
  }
  de(k) { const r = this.lotes[k]; return r && !r.apagado ? r : null; }
  todos() { return Object.entries(this.lotes).filter(([, r]) => !r.apagado); }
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
    const col = ['Bairro', 'Quadra', 'Lote', 'Ocupação', 'Organização', 'Unidade', 'Tipo', 'Nome', 'Contato', 'WhatsApp', 'Vínculo', 'Estabelecimento', 'Área', 'Subárea', 'Observações', 'Atualizado em'];
    // apóstrofo antes de = + - @: a planilha não executa o texto como fórmula
    const c = (v) => { const t = String(v ?? ''); return `"${(/^[=+\-@]/.test(t) ? `'${t}` : t).replace(/"/g, '""')}"`; };
    const nome = (lista, k) => lista.find(([x]) => x === k)?.[1] || '';
    const linhas = this.todos().flatMap(([k, r]) => (r.ocupantes?.length ? r.ocupantes : [{}]).map((o) => [...k.split('|'), nome(USOS, r.uso), nome(ORGS, r.org), o.un, o.tipo === 'comercial' ? 'Comercial' : o.nome ? 'Residencial' : '',
      o.nome, o.tel ? fmtTel(o.tel) : '', o.tel ? (o.zap ? 'Sim' : 'Não') : '', o.vinc ? nome(VINCULOS, o.vinc) : '', o.loja, o.area, o.sub, o.obs || r.obs, r.em?.slice(0, 10)]));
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
  if (r.uso === 'vago') return 'Lote vago';
  if (r.uso === 'publico') return 'Institucional / Público';
  const c = r.org === 'condominio';
  return { residencial: c ? 'Condomínio residencial' : 'Residencial', comercial: c ? 'Condomínio comercial' : 'Comercial', misto: c ? 'Condomínio misto' : 'Misto' }[r.uso] || '';
}

/** O que o levantamento já sabe do lote, para o quadro não abrir vazio (a confirmar pela Associação). */
export function sugestao(extra) {
  const f = String(extra?.finalidade || ''), col = (n) => extra?.valores?.[extra.colunas?.indexOf(n)];
  const uso = /vago/i.test(f) ? 'vago' : /p[úu]blico/i.test(f) ? 'publico' : /misto/i.test(f) ? 'misto' : /comercial/i.test(f) ? 'comercial' : /residencial|casas/i.test(f) ? 'residencial' : '';
  const org = ['', 'vago', 'publico'].includes(uso) ? '' : /condom/i.test(f) ? 'condominio' : (+col('Unid. residenciais') || 0) > 1 ? 'quitinete' : 'individual';
  const ocupantes = (extra?.empresas || []).slice(0, 60).map((e) => ({ tipo: 'comercial', loja: e['Nome fantasia'] || e['Razão social'] || '', nome: '', tel: String(e.Telefone || '').split(/[;/]/)[0].trim(),
    zap: ehCelular(String(e.Telefone || '').split(/[;/]/)[0]), un: (String(e.Complemento || '').match(/\b(sala|loja|apto?|apartamento|casa|box|bloco|andar|quiosque|galp[aã]o)\b\.?\s*[\w-]*/i) || [''])[0].trim(), ...palpiteArea(e['Descrição do CNAE']) }));
  return { uso, org, ocupantes };
}

const rotulo = (lista, k) => lista.find(([x]) => x === k)?.[1] || '';
const chip = (t, classe = '') => (t ? el('span', { class: `cl-chip ${classe}` }, t) : null);

/** Quadro do lote: mostra o cadastro (nome e contato, sem caixas de texto) e, em "Editar", o formulário. */
export function quadroDoLote({ cadastro, chave, extra, resumo = [], ci = '', aoSalvar = () => {} }) {
  const caixa = el('section', { class: 'cl-quadro', 'aria-label': 'Cadastro do lote' });
  const ver = () => {
    const salvo = cadastro.de(chave), r = salvo || sugestao(extra);
    caixa.dataset.uso = r.uso || 'indefinido'; caixa.classList.remove('editando'); caixa.textContent = '';
    const unico = (r.ocupantes || []).length === 1 ? r.ocupantes[0] : null;
    caixa.append(el('header', { class: 'cl-topo' }, el('div', {}, el('small', {}, 'Ocupação do lote'), el('strong', {}, rotulo(USOS, r.uso) || extra?.finalidade || 'A informar')),
      el('button', { class: 'botao cl-editar', type: 'button', onclick: editar }, 'Editar')),
    el('div', { class: 'cl-chips' }, chip(rotulo(ORGS, r.org)), chip(unico?.vinc && `Ocupante ${rotulo(VINCULOS, unico.vinc).toLowerCase()}`), chip(!salvo && r.uso ? 'Do levantamento, a confirmar' : '', 'aviso')));
    const lista = el('ul', { class: 'cl-lista' });
    for (const o of r.ocupantes || []) {
      const com = o.tipo === 'comercial';
      lista.append(el('li', { class: com ? 'comercial' : '' },
        el('div', { class: 'cl-linha' }, o.un ? el('span', { class: 'cl-un' }, o.un) : null, el('strong', {}, (com ? o.loja || o.nome : o.nome) || 'Nome não informado'), com ? chip('Comercial', 'com') : null),
        com && o.loja && o.nome ? el('span', { class: 'cl-resp' }, `Responsável: ${o.nome}`) : null,
        contato(o.tel, o.zap),
        com && o.area ? el('div', { class: 'cl-area' }, el('span', {}, o.area), o.sub ? el('span', { class: 'sub' }, o.sub) : null) : null,
        !unico && o.vinc ? el('small', { class: 'cl-resp' }, rotulo(VINCULOS, o.vinc)) : null,
        o.obs ? el('small', { class: 'cl-resp' }, o.obs) : null));
    }
    if (lista.children.length) caixa.append(lista);
    else if (!['vago', 'publico'].includes(r.uso)) caixa.append(el('p', { class: 'nota' }, 'Nenhum ocupante cadastrado.'));
    if (r.obs) caixa.append(el('p', { class: 'nota' }, r.obs));
    const dados = resumo.filter(([, v]) => v);
    if (dados.length) caixa.append(el('dl', { class: 'cl-resumo' }, dados.map(([k, v]) => el('div', {}, el('dt', {}, k), el('dd', {}, String(v))))));
    if (salvo?.em) caixa.append(el('small', { class: 'cl-rodape' }, `Atualizado em ${new Date(salvo.em).toLocaleDateString('pt-BR')}. ${cadastro.situacaoDrive}`));
  };
  const editar = () => {
    const base = structuredClone(cadastro.de(chave) || sugestao(extra));
    const r = { uso: base.uso || '', org: base.org || '', obs: base.obs || '', ocupantes: base.ocupantes || [] };
    caixa.classList.add('editando'); caixa.textContent = '';
    const opcoes = (titulo, lista, k) => el('fieldset', { class: 'cl-opcoes' }, el('legend', {}, titulo), el('div', {}, lista.map(([v, t]) => el('label', {},
      el('input', { type: 'radio', name: `cl-${k}`, value: v, checked: r[k] === v, onchange: () => { r[k] = v; if (k === 'uso') caixa.dataset.uso = v; montar(); } }), el('span', {}, t)))));
    const lista = el('div', { class: 'cl-form-lista' });
    const texto = (o, k, rot, extraAt = {}) => el('label', { class: 'cl-campo' }, el('span', {}, rot), el('input', { class: 'campo', value: o[k] || '', oninput: (e) => { o[k] = e.target.value; }, ...extraAt }));
    const escolha = (o, k, rot, ops, muda) => el('label', { class: 'cl-campo' }, el('span', {}, rot), el('select', { class: 'campo', onchange: (e) => { o[k] = e.target.value; muda?.(); } }, ops.map(([v, t]) => el('option', { value: v, selected: (o[k] || '') === v }, t))));
    const nova = () => ({ tipo: r.uso === 'comercial' ? 'comercial' : 'residencial', un: '', nome: '', tel: '', zap: true, vinc: '' });
    const montar = () => {
      lista.textContent = '';
      if (['vago', 'publico'].includes(r.uso) && !r.ocupantes.length) return;
      if (!r.ocupantes.length) r.ocupantes.push(nova());
      r.ocupantes.forEach((o, i) => {
        const com = o.tipo === 'comercial';
        const zap = el('input', { type: 'checkbox', checked: !!o.zap, onchange: (e) => { o.zap = e.target.checked; o._zap = true; } });
        const tel = el('input', { class: 'campo', type: 'tel', inputmode: 'tel', placeholder: '(62) 90000-0000', value: o.tel ? fmtTel(o.tel) : '',
          oninput: (e) => { o.tel = e.target.value; if (!o._zap && so(o.tel).length >= 8) { o.zap = ehCelular(o.tel); zap.checked = o.zap; } } });
        lista.append(el('div', { class: 'cl-form' }, el('div', { class: 'cl-form-topo' }, el('strong', {}, o.un || `Ocupante ${i + 1}`),
          el('button', { class: 'botao-texto', type: 'button', onclick: () => { r.ocupantes.splice(i, 1); montar(); } }, 'Remover')),
        el('div', { class: 'cl-par' }, escolha(o, 'tipo', 'Tipo', [['residencial', 'Morador'], ['comercial', 'Comércio']], montar), texto(o, 'un', 'Unidade', { placeholder: 'Casa 2, Sala 101…' })),
        com ? texto(o, 'loja', 'Nome do estabelecimento') : null,
        texto(o, 'nome', com ? 'Nome do responsável' : 'Nome do ocupante'),
        el('div', { class: 'cl-par tel' }, el('label', { class: 'cl-campo' }, el('span', {}, 'Contato'), tel), el('label', { class: 'cl-zap' }, zap, el('span', {}, 'É WhatsApp'))),
        escolha(o, 'vinc', 'O ocupante é', VINCULOS),
        com ? el('div', { class: 'cl-par' }, escolha(o, 'area', 'Área de atuação', [['', 'Escolher…'], ...Object.keys(AREAS_COMERCIO).map((a) => [a, a])], () => { o.sub = ''; montar(); }),
          (AREAS_COMERCIO[o.area] || []).length ? escolha(o, 'sub', 'Subárea', [['', 'Escolher…'], ...AREAS_COMERCIO[o.area].map((a) => [a, a]), ...(o.sub && !AREAS_COMERCIO[o.area].includes(o.sub) ? [[o.sub, o.sub]] : [])]) : texto(o, 'sub', 'Subárea')) : null,
        texto(o, 'obs', 'Observações')));
      });
      const uns = (extra?.unidades?.linhas || []).map((u) => String(u[0] || '').trim()).filter((u) => u && !r.ocupantes.some((o) => o.un === u));
      lista.append(el('div', { class: 'linha-botoes' }, el('button', { class: 'botao-texto', type: 'button', onclick: () => { r.ocupantes.push(nova()); montar(); } }, r.org === 'quitinete' || r.org === 'condominio' ? '+ Incluir unidade' : '+ Incluir ocupante'),
        uns.length && r.org !== 'individual' ? el('button', { class: 'botao-texto', type: 'button', onclick: () => {
          r.ocupantes = r.ocupantes.filter((o) => o.nome || o.loja || o.tel || o.un); r.ocupantes.push(...uns.map((un) => ({ ...nova(), un }))); montar(); } }, `Trazer as ${uns.length} unidades do cadastro`) : null));
    };
    caixa.append(opcoes('Ocupação', USOS, 'uso'), opcoes('Organização', ORGS, 'org'), lista, texto(r, 'obs', 'Observações do lote'),
      el('div', { class: 'linha-botoes cl-acoes' }, el('button', { class: 'botao', type: 'button', onclick: async () => {
        const limpo = { uso: r.uso, org: r.org, obs: r.obs.trim(), ci: String(ci || ''), endereco: extra?.endereco || '', ocupantes: r.ocupantes.map(({ _zap, ...o }) => ({ ...Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'string' ? v.trim() : v])), tel: so(o.tel) }))
          .filter((o) => o.nome || o.loja || o.tel || o.un) };
        const p = cadastro.salvar(chave, limpo); ver(); caixa.scrollIntoView({ block: 'nearest' }); aoSalvar(limpo); await p; if (!caixa.classList.contains('editando')) ver();
      } }, 'Salvar'), el('button', { class: 'botao-texto', type: 'button', onclick: ver }, 'Cancelar')));
    montar();
  };
  ver();
  return caixa;
}
