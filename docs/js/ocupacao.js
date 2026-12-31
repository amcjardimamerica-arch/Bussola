// Ocupação do lote (1.90): cadastro que cada login da Associação faz dos seus lotes, no alto da ficha.
//
//   - ocupação (residencial, comercial, misto, público, religioso ou vago), organização (individual, quitinete ou
//     condomínio) e, por ocupante, proprietário ou inquilino, nome e contatos (WhatsApp ou telefone);
//   - quitinete e condomínio: um cadastro por unidade (casa, apartamento, sala, loja);
//   - comércio: responsável, nome da loja, área e subárea de atuação.
//
// Aberto e sem senha para a conta que preencheu: cada login lê e grava só o que é dele. Fica guardado neste aparelho e,
// com CFG.cadastroAssociacao.url preenchido, na planilha do Google Drive (scripts/cadastro-associacao.gs), de onde
// volta para qualquer aparelho em que o mesmo login entrar. O envio leva a chave derivada da senha (acesso.js).
// Enquanto o lote não tem cadastro da conta, o painel mostra o que o levantamento já traz.
import { CFG } from './config.js';
import { el, aviso, fmtNum, memoria, baixarArquivo } from './util.js';

const t = (v) => String(v ?? '').trim();
const login = () => window.bussolaSessao?.login || 'anonimo';
const chaveLocal = () => `bussola:ocupacao:${login()}`;
const ouvintes = new Set();
export const aoMudarCadastros = (fn) => ouvintes.add(fn);
const avisar = () => { for (const fn of ouvintes) { try { fn(); } catch { /* ouvinte */ } } };

export const OCUPACOES = [
  ['residencial', 'Residencial'], ['comercial', 'Comercial'], ['misto', 'Residencial e comercial'],
  ['publico', 'Público'], ['religioso', 'Religioso'], ['vago', 'Vago'],
];
export const ORGANIZACOES = [['individual', 'Individual'], ['quitinete', 'Quitinete'], ['condominio', 'Condomínio']];
const VINCULOS = [['proprietario', 'Proprietário'], ['inquilino', 'Inquilino']];
const TIPOS_UNIDADE = ['Casa', 'Apartamento', 'Sala', 'Loja'];
const nomeDe = (lista, id) => (lista.find((x) => x[0] === id) || [])[1] || '';

/** Áreas de atuação do comércio: as do levantamento da Associação, com as subáreas de cada uma. */
export const AREAS_COMERCIO = {
  'Alimentação': ['Restaurante', 'Pizzaria', 'Sanduíches e hambúrgueres', 'Lanchonete', 'Pastelaria e salgados', 'Padaria e confeitaria', 'Bar', 'Cafeteria', 'Açaí e sorvetes', 'Espetinho e churrascaria', 'Marmitas', 'Buffet e alimentos preparados'],
  'Mercados e Alimentos': ['Supermercado', 'Minimercado e mercearia', 'Açougue', 'Hortifrúti', 'Bebidas', 'Produtos naturais', 'Indústria de alimentos'],
  'Saúde': ['Consultório e clínica', 'Odontologia', 'Farmácia', 'Hospital e pronto-socorro', 'Laboratório e exames', 'Psicologia e terapias', 'Fisioterapia e reabilitação', 'Ótica'],
  'Esporte e Bem-Estar': ['Academia', 'Pilates e yoga', 'Lutas', 'Escola de esportes', 'Massagem e spa', 'Quadra esportiva'],
  'Beleza e Estética': ['Salão de beleza', 'Barbearia', 'Manicure e unhas', 'Estética', 'Cosméticos e perfumaria', 'Tatuagem e piercing'],
  'Educação': ['Creche e educação infantil', 'Ensino fundamental e médio', 'Ensino superior', 'Ensino técnico', 'Idiomas', 'Reforço e preparatório', 'Música, dança e arte', 'Informática e robótica', 'Autoescola', 'Treinamento profissional'],
  'Automotivo': ['Oficina mecânica', 'Autopeças e acessórios', 'Lava-jato e estética automotiva', 'Borracharia', 'Funilaria e pintura', 'Venda de veículos', 'Posto de combustível', 'Motos'],
  'Moda e Vestuário': ['Roupas e acessórios', 'Calçados', 'Confecção', 'Costura e ajustes', 'Joias e relógios', 'Atacado de vestuário'],
  'Casa, Móveis e Decoração': ['Móveis e colchões', 'Utilidades e decoração', 'Eletrodomésticos', 'Marcenaria', 'Estofados', 'Floricultura'],
  'Construção e Engenharia': ['Material de construção', 'Ferragens e ferramentas', 'Elétrica e hidráulica', 'Vidraçaria', 'Serralheria', 'Arquitetura', 'Engenharia', 'Construtora e incorporadora', 'Locação de equipamentos'],
  'Manutenção e Serviços Técnicos': ['Máquinas e equipamentos', 'Eletrônicos e celulares', 'Refrigeração', 'Chaveiro', 'Segurança e vigilância', 'Limpeza e conservação'],
  'Tecnologia e Comunicação': ['Informática', 'Desenvolvimento de software', 'Celulares e acessórios', 'Internet e telefonia', 'Conteúdo digital'],
  'Publicidade, Mídia e Gráfica': ['Agência de publicidade', 'Gráfica e impressão', 'Marketing e promoção', 'Foto e vídeo', 'Produção artística e musical'],
  'Direito, Contabilidade e Consultoria': ['Advocacia', 'Contabilidade', 'Consultoria empresarial'],
  'Serviços Administrativos e Empresariais': ['Escritório e apoio administrativo', 'Preparação de documentos', 'Representação comercial', 'Intermediação de negócios', 'Coworking'],
  'Serviços Financeiros e Seguros': ['Banco e cooperativa', 'Correspondente bancário e lotérica', 'Corretora de seguros', 'Cobrança e cadastro', 'Holding e participações'],
  'Imóveis e Condomínios': ['Imobiliária', 'Compra, venda e aluguel', 'Administração de condomínios'],
  'Animais de Estimação': ['Pet shop', 'Banho e tosa', 'Clínica veterinária'],
  'Hospedagem, Turismo e Eventos': ['Hotel e pousada', 'Salão de festas', 'Organização de eventos', 'Agência de viagens'],
  'Transporte e Logística': ['Transporte de cargas', 'Entregas', 'Transporte escolar', 'Estacionamento', 'Depósito'],
  'Indústria e Atacado': ['Atacado', 'Distribuidora', 'Indústria'],
  'Comércio Varejista Geral': ['Loja de variedades', 'Papelaria e livraria', 'Presentes', 'Brechó e usados', 'Comércio especializado'],
  'Serviços Pessoais e Domésticos': ['Lavanderia', 'Costureira', 'Cuidador', 'Diarista'],
  'Associações e Entidades': ['Associação', 'Sindicato', 'Entidade social'],
  'Igrejas e Entidades Religiosas': ['Igreja', 'Entidade religiosa'],
  'Administração Pública': ['Órgão público'],
  'Outros': [],
};

// ------------------------------------------------------------------ dados da conta
let guardados = null, dono = null;
export function cadastrosDaConta() {
  if (!guardados || dono !== login()) { dono = login(); guardados = memoria.ler(chaveLocal(), {}) || {}; }
  return guardados;
}
const gravarLocal = () => memoria.gravar(chaveLocal(), cadastrosDaConta());
/** chave do lote -> finalidade: o cadastro da conta muda a cor do lote no mapa dela. */
export const classificacaoDaConta = () => Object.fromEntries(Object.entries(cadastrosDaConta()).filter(([, r]) => r.finalidade).map(([k, r]) => [k, r.finalidade]));

let estadoDrive = '';
export function situacaoDrive() {
  if (!CFG.cadastroAssociacao?.url) return 'Guardado neste aparelho até o Google Drive ser ligado.';
  if (!window.bussolaSessao?.chaveCadastro) return 'Para guardar no Google Drive, saia e entre de novo com a senha.';
  return estadoDrive || 'Guardado no Google Drive.';
}
async function pedir(acao, resto = {}) {
  // text/plain evita a consulta prévia de CORS, que o Apps Script não atende
  const r = await fetch(CFG.cadastroAssociacao.url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ acao, login: login(), chave: window.bussolaSessao?.chaveCadastro, ...resto }) });
  const d = await r.json();
  if (d.erro) throw new Error(d.erro);
  return d;
}
const driveLigado = () => !!CFG.cadastroAssociacao?.url && !!window.bussolaSessao?.chaveCadastro;

async function enviarPendentes() {
  for (const [lote, r] of Object.entries(cadastrosDaConta())) {
    if (!r.pendente) continue;
    const em = r.em, dados = { ...r }; delete dados.pendente;
    await pedir('gravar', { lote, dados });
    const atual = cadastrosDaConta()[lote];
    if (atual?.em === em) delete atual.pendente; // não marca como enviado o que foi mudado enquanto enviava
    gravarLocal();
  }
}

/** Envia o que falta e traz do Drive o que este login gravou em outros aparelhos (vale o mais recente). */
let sincronizando = null;
export function sincronizarCadastros() {
  if (!driveLigado()) return Promise.resolve(false);
  return (sincronizando ||= (async () => {
    try {
      await enviarPendentes();
      const meus = cadastrosDaConta(), { lotes = {} } = await pedir('ler');
      for (const [k, r] of Object.entries(lotes)) if (!meus[k] || (!meus[k].pendente && t(r.em) > t(meus[k].em))) meus[k] = r;
      gravarLocal(); estadoDrive = '';
    } catch (e) { estadoDrive = `Guardado neste aparelho; o Google Drive não respondeu (${e.message}).`; }
    finally { sincronizando = null; avisar(); }
    return !estadoDrive;
  })().then((ok) => (ok && Object.values(cadastrosDaConta()).some((r) => r.pendente) ? sincronizarCadastros() : ok))); // salvo durante a leitura: envia já
}

function finalidadeDe(r, atual) {
  const cond = r.organizacao === 'condominio';
  switch (r.ocupacao) {
    case 'residencial': return cond ? (/^Condomínio (residencial|horizontal)/.test(atual) ? atual : 'Condomínio residencial') : 'Residencial';
    case 'comercial': return cond ? 'Condomínio comercial' : 'Comercial';
    case 'misto': return cond ? 'Condomínio misto' : 'Misto';
    case 'publico': return 'Institucional / Público';
    case 'religioso': return 'Religioso';
    case 'vago': return 'Lote vago';
    default: return '';
  }
}

async function gravar(chave, registro) {
  cadastrosDaConta()[chave] = { ...registro, por: login(), em: new Date().toISOString(), pendente: true };
  gravarLocal(); avisar();
  if (driveLigado()) await sincronizarCadastros();
}

/** Planilha com os cadastros desta conta, um ocupante por linha. */
export function baixarCadastros() {
  const cab = ['Bairro', 'Quadra', 'Lote', 'Inscrição', 'Endereço', 'Ocupação', 'Organização', 'Unidade', 'Vínculo', 'Nome', 'Comércio', 'Loja', 'Área', 'Subárea', 'Contatos', 'Observação', 'Atualizado em'];
  const linhas = [];
  for (const r of Object.values(cadastrosDaConta())) {
    for (const o of r.ocupantes?.length ? r.ocupantes : [{}]) {
      linhas.push([r.bairro, r.quadra, r.lote, r.ci, r.endereco, nomeDe(OCUPACOES, r.ocupacao), nomeDe(ORGANIZACOES, r.organizacao), o.unidade, nomeDe(VINCULOS, o.vinculo), o.nome,
        o.comercial ? 'Sim' : '', o.loja, o.area, o.subarea, (o.contatos || []).map((c) => `${c.n}${c.w ? ' (WhatsApp)' : ''}`).join(' / '), r.obs, r.em && new Date(r.em).toLocaleString('pt-BR')]);
    }
  }
  if (!linhas.length) { aviso('Nenhum lote cadastrado por esta conta ainda.', 'alerta'); return; }
  const campo = (v) => { let x = t(v); if (/^[=+\-@]/.test(x)) x = `'${x}`; return `"${x.replace(/"/g, '""')}"`; };
  baixarArquivo('cadastro-dos-lotes.csv', `\ufeff${[cab, ...linhas].map((l) => l.map(campo).join(';')).join('\r\n')}`, 'text/csv');
}

// ------------------------------------------------------------------ contatos
const digitos = (n) => t(n).replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '').replace(/^0+/, '');
/** Celular (9 dígitos começando por 9) costuma ser WhatsApp; fixo, não. A pessoa pode trocar na edição. */
export const pareceWhatsApp = (n) => /^(\d{2})?9\d{8}$/.test(digitos(n));
export function formatarContato(n) {
  let d = digitos(n);
  if (d.length === 8 || d.length === 9) d = `62${d}`; // sem DDD: Goiânia
  return d.length === 11 ? `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}` : d.length === 10 ? `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}` : t(n);
}
const comDDD = (n) => { const d = digitos(n); return d.length === 8 || d.length === 9 ? `62${d}` : d; };

const svg = (classe, d) => { const s = el('span', { class: `oc-ico ${classe}`, 'aria-hidden': 'true' }); s.innerHTML = `<svg viewBox="0 0 24 24"><path d="${d}"/></svg>`; return s; };
const ZAP = 'M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2a8.2 8.2 0 0 1-4.2-1.1l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.6.8-.8 1-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.3-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6a2.7 2.7 0 0 0 1.7-1.2 2.2 2.2 0 0 0 .2-1.2c-.1-.1-.3-.2-.5-.3z';
const TEL = 'M6.6 10.8a15.2 15.2 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.2 11.4 11.4 0 0 0 3.6.6 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1 11.4 11.4 0 0 0 .6 3.6 1 1 0 0 1-.3 1z';
const ICONES = {
  residencial: 'M12 3 2 11h3v9h5v-6h4v6h5v-9h3z', comercial: 'M4 4h16l1 5a3 3 0 0 1-2 2.8V20H5v-8.2A3 3 0 0 1 3 9zm3 9v5h6v-5z',
  misto: 'M3 21V9l6-5 6 5h6v12zm4-3h4v-4H7zm9 0h3v-6h-3z', publico: 'M12 2 3 7v2h18V7zM5 11v7H3v3h18v-3h-2v-7h-3v7h-2.5v-7h-3v7H8v-7z',
  religioso: 'M11 2h2v3h3v2h-3v3l7 5v7h-6v-5h-4v5H4v-7l7-5V7H8V5h3z', vago: 'M4 4h4v2H6v2H4zm12 0h4v4h-2V6h-2zM4 16h2v2h2v2H4zm14 0h2v4h-4v-2h2z', '': 'M11 17h2v2h-2zm1-14a5 5 0 0 0-5 5h2a3 3 0 1 1 4.5 2.6c-1.5.9-2.5 2-2.5 4.4h2c0-1.5.5-2 1.6-2.7A5 5 0 0 0 12 3z',
};

function linkContato(c) {
  const d = comDDD(c.n), texto = formatarContato(c.n);
  if (c.w && d.length >= 10) return el('a', { class: 'oc-contato zap', href: `https://wa.me/55${d}`, target: '_blank', rel: 'noopener', title: 'Abrir no WhatsApp' }, svg('zap', ZAP), texto);
  return el('a', { class: 'oc-contato', href: `tel:${d.length >= 10 ? `+55${d}` : d}`, title: 'Telefone' }, svg('tel', TEL), texto);
}

// ------------------------------------------------------------------ o que o levantamento já traz
const OCUPACAO_DA_FINALIDADE = (f) => (/^Institucional/.test(f) ? 'publico' : f === 'Religioso' ? 'religioso' : f === 'Lote vago' ? 'vago' : /misto/i.test(f) ? 'misto'
  : /comercial/i.test(f) ? 'comercial' : /residencial|horizontal/i.test(f) ? 'residencial' : '');

/** Unidades do lote no cadastro (sem a linha geral do condomínio nem garagens e escaninhos). */
function unidadesDoLote(extra) {
  const c = extra?.unidades?.colunas || [], k = (n) => c.indexOf(n);
  const lista = (extra?.unidades?.linhas || []).map((u) => t(u[k('Unidade')])).filter((u) => /^(casa|apartamento|sala|loja|kit)/i.test(u));
  // Lote pequeno não traz a lista das unidades, só a conta por tipo ("2 casas, 1 lojas")
  if (!lista.length) {
    const TIPO = { casas: 'Casa', lojas: 'Loja', salas: 'Sala', apartamentos: 'Apartamento' }, i = extra?.colunas?.indexOf('Unidades por tipo (cadastro)') ?? -1;
    for (const [, n, tipo] of t(i < 0 ? '' : extra.valores?.[i]).matchAll(/(\d+) (casas|lojas|salas|apartamentos)/g)) for (let j = 0; j < Math.min(+n, 100); j++) lista.push(TIPO[tipo]);
  }
  // Duas unidades com o mesmo nome no cadastro ("Casa" e "Casa"): numeradas, para nenhuma sumir da lista
  const vezes = {}, total = {}; for (const u of lista) total[u] = (total[u] || 0) + 1;
  return lista.map((u) => ({ unidade: total[u] > 1 ? `${u} ${(vezes[u] = (vezes[u] || 0) + 1)}` : u, comercial: /^(sala|loja)/i.test(u) }));
}
function doLevantamento({ extra, liberado }) {
  const col = (n) => { const i = extra.colunas.indexOf(n); return i < 0 ? null : extra.valores?.[i]; };
  const f = t(extra.finalidade), ocupacao = OCUPACAO_DA_FINALIDADE(f), unidades = unidadesDoLote(extra), n = Number(col('Unidades no cadastro')) || 0;
  const r = { ocupacao, organizacao: /^Condomínio/.test(f) || t(col('Tipo de condomínio')) ? 'condominio' : n === 1 && ocupacao && ocupacao !== 'vago' ? 'individual' : '', ocupantes: [], obs: '' };
  // Celular antigo, ainda com 8 dígitos (Receita Federal): recebe o 9 da frente
  const atual = (x) => digitos(x).replace(/^(\d{2})([6-9]\d{7})$/, '$19$2').replace(/^([6-9]\d{7})$/, '9$1');
  const contatos = (v) => t(v).split(/[;/]/).map(atual).filter((x) => x.length >= 8).map((x) => ({ n: formatarContato(x), w: pareceWhatsApp(x) }));
  const area = (a) => (AREAS_COMERCIO[t(a)] ? t(a) : '');
  for (const e of extra.empresas || []) {
    const loja = t(e['Nome fantasia']) || t(e['Razão social']);
    if (loja) r.ocupantes.push({ unidade: '', comercial: true, loja, nome: '', area: area(e['Área do comércio']), subarea: '', contatos: contatos(e.Telefone) });
  }
  // Nomes e telefones de moradores continuam protegidos pela senha, como no resto da ficha: só entram com ela aberta.
  if (liberado) {
    const nomes = t(col('Contatos do levantamento')), fones = contatos(col('Telefones do levantamento'));
    if (nomes || fones.length) r.ocupantes.push({ unidade: '', nome: nomes, comercial: false, contatos: fones });
  }
  return { r, unidades };
}

// ------------------------------------------------------------------ painel
const vazioO = (o) => !t(o.nome) && !t(o.loja) && !(o.contatos || []).some((c) => t(c.n)) && !o.area && !o.vinculo;

export function painelOcupacao(ctx) {
  const caixa = el('section', { class: 'oc', 'aria-label': 'Ocupação do lote' });
  const base = doLevantamento(ctx);
  const mostrar = () => ler(caixa, ctx, base, () => editar(caixa, ctx, base, mostrar));
  mostrar();
  return caixa;
}

function ler(caixa, ctx, base, aoEditar) {
  const salvo = cadastrosDaConta()[ctx.chave], r = salvo || base.r;
  caixa.textContent = ''; caixa.dataset.ocupacao = r.ocupacao || ''; caixa.classList.remove('editando');
  const multi = r.organizacao === 'quitinete' || r.organizacao === 'condominio';
  const chips = [];
  if (r.organizacao && r.ocupacao !== 'vago') chips.push(nomeDe(ORGANIZACOES, r.organizacao));
  if (!multi && r.ocupantes?.[0]?.vinculo) chips.push(nomeDe(VINCULOS, r.ocupantes[0].vinculo));
  const col = (n) => { const i = ctx.extra.colunas.indexOf(n); return i < 0 ? null : ctx.extra.valores?.[i]; };
  caixa.append(el('header', { class: 'oc-topo' }, svg('ocup', ICONES[r.ocupacao] || ICONES['']),
    el('div', {}, el('strong', {}, nomeDe(OCUPACOES, r.ocupacao) || 'Ocupação não informada'), chips.length ? el('span', { class: 'oc-chips' }, chips.join(' · ')) : null),
    el('button', { type: 'button', class: 'botao-texto oc-editar', onclick: aoEditar }, 'Editar')));
  const lista = (r.ocupantes || []).filter((o) => !vazioO(o));
  const cartao = (o) => {
    const com = o.comercial, titulo = com ? t(o.loja) || t(o.nome) : t(o.nome);
    return el('li', { class: com ? 'comercial' : '' },
      el('div', { class: 'oc-linha' }, o.unidade ? el('span', { class: 'oc-unidade' }, o.unidade) : null, el('strong', {}, titulo || 'Sem nome'),
        com ? el('span', { class: 'oc-tag' }, 'Comercial') : null, multi && o.vinculo ? el('span', { class: 'oc-tag clara' }, nomeDe(VINCULOS, o.vinculo)) : null),
      com && o.loja && o.nome ? el('div', { class: 'oc-sec' }, `Responsável: ${o.nome}`) : null,
      com && o.area ? el('div', { class: 'oc-sec' }, [o.area, o.subarea].filter(Boolean).join(' › ')) : null,
      (o.contatos || []).filter((c) => t(c.n)).length ? el('div', { class: 'oc-contatos' }, o.contatos.filter((c) => t(c.n)).map(linkContato)) : null);
  };
  if (lista.length) {
    const ul = el('ul', { class: 'oc-lista' }, lista.slice(0, 6).map(cartao));
    caixa.append(ul);
    if (lista.length > 6) { const b = el('button', { type: 'button', class: 'botao-texto', onclick: () => { ul.append(...lista.slice(6).map(cartao)); b.remove(); } }, `Ver os outros ${lista.length - 6}`); caixa.append(b); }
  } else if (r.ocupacao !== 'vago') caixa.append(el('p', { class: 'oc-vazio' }, 'Ocupante e contato ainda não cadastrados.'));
  if (t(r.obs)) caixa.append(el('p', { class: 'oc-obs' }, r.obs));
  const fatos = [];
  if (Number(col('Área do terreno (m²)'))) fatos.push(`Terreno ${fmtNum(col('Área do terreno (m²)'))} m²`);
  if (Number(col('Área edificada total (m²)'))) fatos.push(`Construção ${fmtNum(col('Área edificada total (m²)'))} m²`);
  if (Number(col('Pavimentos'))) fatos.push(`${fmtNum(col('Pavimentos'))} pavimento${Number(col('Pavimentos')) > 1 ? 's' : ''}`);
  if (Number(col('Unidades no cadastro')) > 1) fatos.push(`${fmtNum(col('Unidades no cadastro'))} unidades`);
  if (fatos.length) caixa.append(el('p', { class: 'oc-fatos' }, fatos.join(' · ')));
  caixa.append(el('small', { class: 'oc-rodape' }, salvo ? `Atualizado em ${new Date(salvo.em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}. ${salvo.pendente && CFG.cadastroAssociacao?.url ? 'Falta enviar ao Google Drive.' : situacaoDrive()}`
    : 'Dados do levantamento. Confirme ou complete em Editar.'));
}

function editar(caixa, ctx, base, aoFechar) {
  const salvo = cadastrosDaConta()[ctx.chave];
  const r = JSON.parse(JSON.stringify(salvo || base.r));
  r.ocupantes ||= [];
  caixa.textContent = ''; caixa.classList.add('editando');
  const opcoes = (rotulo, lista, valor, aoEscolher) => {
    const grupo = el('div', { class: 'oc-opcoes', role: 'group', 'aria-label': rotulo });
    const pintar = () => { for (const b of grupo.children) b.setAttribute('aria-pressed', String(b.dataset.v === valor)); };
    grupo.append(...lista.map(([id, nome]) => el('button', { type: 'button', dataset: { v: id }, onclick: () => { valor = valor === id ? '' : id; pintar(); aoEscolher(valor); } }, nome)));
    pintar();
    return el('div', { class: 'oc-campo' }, el('span', {}, rotulo), grupo);
  };
  const entrada = (rotulo, valor, aoMudar, extra = {}) => el('label', { class: 'oc-campo' }, el('span', {}, rotulo),
    el('input', { class: 'campo', value: valor || '', autocomplete: 'off', ...extra, oninput: (e) => aoMudar(e.target.value, e.target) }));
  const escolha = (rotulo, valor, itens, aoMudar) => {
    const s = el('select', { class: 'campo', 'aria-label': rotulo, onchange: () => aoMudar(s.value) }, el('option', { value: '' }, 'Escolha'),
      ...(valor && !itens.includes(valor) ? [valor, ...itens] : itens).map((i) => el('option', { value: i, selected: i === valor }, i)));
    return el('label', { class: 'oc-campo' }, el('span', {}, rotulo), s);
  };

  const corpo = el('div', { class: 'oc-ocupantes' });
  const multi = () => r.organizacao === 'quitinete' || r.organizacao === 'condominio';
  // Num lote comercial todo ocupante é comércio, tenha ou não a unidade sido aberta; a marca de cada um não é alterada
  const ehComercio = (o) => r.ocupacao === 'comercial' || !!o.comercial;
  const linhaContato = (o, c, refazer) => {
    const zap = el('input', { type: 'checkbox', checked: !!c.w, 'aria-label': 'É WhatsApp', onchange: (e) => { c.w = e.target.checked; c.escolhido = true; } });
    return el('div', { class: 'oc-contato-ed' },
      el('input', { class: 'campo', type: 'tel', inputmode: 'tel', value: c.n || '', placeholder: '(62) 90000-0000', 'aria-label': 'Número de contato',
        oninput: (e) => { c.n = e.target.value; if (!c.escolhido) { c.w = pareceWhatsApp(c.n); zap.checked = c.w; } } }),
      el('label', { class: 'oc-zap' }, zap, svg('zap', ZAP), 'WhatsApp'),
      o.contatos.length > 1 ? el('button', { type: 'button', class: 'botao-icone', 'aria-label': 'Retirar contato', onclick: () => { o.contatos.splice(o.contatos.indexOf(c), 1); refazer(); } }, '×') : null);
  };
  const campos = (o, aoNomear) => {
    const d = el('div', { class: 'oc-form' });
    const montar = () => {
      d.textContent = '';
      o.contatos ||= []; if (!o.contatos.length) o.contatos.push({ n: '', w: false });
      if (multi()) {
        const m = t(o.unidade).match(/^(\S+)\s*(.*)$/) || []; let tipo = TIPOS_UNIDADE.includes(m[1]) ? m[1] : o.unidade ? '' : r.ocupacao === 'comercial' ? 'Sala' : 'Casa', num = tipo ? m[2] || '' : t(o.unidade);
        const junta = () => { o.unidade = [tipo, t(num)].filter(Boolean).join(' '); aoNomear?.(); };
        if (!o.unidade) o.unidade = tipo;
        d.append(el('div', { class: 'oc-dupla' }, escolha('Unidade', tipo, TIPOS_UNIDADE, (v) => { tipo = v; junta(); }), entrada('Número', num, (v) => { num = v; junta(); })));
      }
      if (r.ocupacao !== 'comercial' && (r.ocupacao !== 'residencial' || o.comercial || multi())) {
        d.append(el('label', { class: 'oc-marca' }, el('input', { type: 'checkbox', checked: !!o.comercial, onchange: (e) => { o.comercial = e.target.checked; montar(); } }), 'É comércio ou serviço'));
      }
      if (ehComercio(o)) d.append(entrada('Nome da loja ou empresa', o.loja, (v) => { o.loja = v; aoNomear?.(); }));
      d.append(entrada(ehComercio(o) ? 'Responsável' : 'Nome do ocupante', o.nome, (v) => { o.nome = v; aoNomear?.(); }), opcoes('O ocupante é', VINCULOS, o.vinculo || '', (v) => { o.vinculo = v; }));
      if (ehComercio(o)) {
        d.append(el('div', { class: 'oc-dupla' }, escolha('Área', o.area, Object.keys(AREAS_COMERCIO), (v) => { o.area = v; o.subarea = ''; montar(); }),
          escolha('Subárea', o.subarea, [...(AREAS_COMERCIO[o.area] || []), 'Outra'], (v) => { o.subarea = v; montar(); })));
        const livre = o.subarea && !(AREAS_COMERCIO[o.area] || []).includes(o.subarea);
        if (livre) d.append(entrada('Qual subárea', o.subarea === 'Outra' ? '' : o.subarea, (v) => { o.subarea = v || 'Outra'; }));
      }
      d.append(el('div', { class: 'oc-campo' }, el('span', {}, 'Contato'), ...o.contatos.map((c) => linhaContato(o, c, montar)),
        el('button', { type: 'button', class: 'botao-texto', onclick: () => { o.contatos.push({ n: '', w: false }); montar(); } }, '+ outro contato')));
    };
    montar();
    return d;
  };
  const refazer = () => {
    corpo.textContent = '';
    caixa.dataset.ocupacao = r.ocupacao || '';
    if (r.ocupacao === 'vago') return;
    if (!multi() && r.ocupantes.length < 2) {
      if (!r.ocupantes.length) r.ocupantes.push({ contatos: [] });
      corpo.append(campos(r.ocupantes[0]));
      corpo.append(el('button', { type: 'button', class: 'botao-texto', onclick: () => { r.ocupantes.push({ contatos: [], comercial: r.ocupacao === 'comercial' }); refazer(); } }, '+ outro ocupante'));
      return;
    }
    // Quitinete e condomínio: as unidades do cadastro entram na lista, para a pessoa só completar
    if (multi()) for (const u of base.unidades) if (!r.ocupantes.some((o) => o.unidade === u.unidade)) r.ocupantes.push({ ...u, contatos: [] });
    if (!r.ocupantes.length) r.ocupantes.push({ contatos: [] });
    for (const o of r.ocupantes) {
      const nome = el('span', {});
      const nomear = () => { nome.textContent = [multi() ? o.unidade || 'Unidade' : '', t(ehComercio(o) ? o.loja || o.nome : o.nome)].filter(Boolean).join(' · ') || 'Ocupante sem nome'; };
      const det = el('details', { class: 'oc-item', open: r.ocupantes.length === 1 || o.novo }, el('summary', {}, nome,
        el('button', { type: 'button', class: 'botao-icone', 'aria-label': 'Retirar cadastro', onclick: (e) => { e.preventDefault(); r.ocupantes.splice(r.ocupantes.indexOf(o), 1); det.remove(); } }, '×')));
      delete o.novo;
      nomear();
      const abrir = () => { if (det.open && det.children.length === 1) { det.append(campos(o, nomear)); nomear(); } }; // o formulário de cada unidade só é montado ao abrir
      det.addEventListener('toggle', abrir); abrir();
      corpo.append(det);
    }
    corpo.append(el('button', { type: 'button', class: 'botao-texto', onclick: () => { r.ocupantes.push({ contatos: [], novo: true, comercial: r.ocupacao === 'comercial' }); refazer(); corpo.lastElementChild.previousElementSibling.scrollIntoView({ block: 'nearest' }); } }, multi() ? '+ incluir unidade' : '+ outro ocupante'));
  };

  const salvar = async () => {
    const ocupantes = r.ocupacao === 'vago' ? [] : r.ocupantes.filter((o) => !vazioO(o)).map((o) => ({ unidade: multi() ? t(o.unidade) : '', nome: t(o.nome), vinculo: o.vinculo || '', comercial: ehComercio(o),
      ...(ehComercio(o) ? { loja: t(o.loja), area: o.area || '', subarea: o.subarea === 'Outra' ? '' : o.subarea || '' } : {}),
      contatos: (o.contatos || []).filter((c) => t(c.n)).map((c) => ({ n: formatarContato(c.n), w: !!c.w })) }));
    const novo = { ocupacao: r.ocupacao || '', organizacao: r.ocupacao === 'vago' ? '' : r.organizacao || '', ocupantes, obs: t(r.obs), ci: ctx.ci, bairro: ctx.bairro, quadra: ctx.quadra, lote: ctx.lote, endereco: ctx.endereco };
    novo.finalidade = finalidadeDe(novo, t(ctx.extra.finalidade));
    const p = gravar(ctx.chave, novo);
    aoFechar();
    aviso('Cadastro do lote salvo.');
    await p; if (!caixa.classList.contains('editando')) aoFechar();
  };
  caixa.append(
    opcoes('Ocupação', OCUPACOES, r.ocupacao, (v) => { r.ocupacao = v; refazer(); }),
    opcoes('Organização', ORGANIZACOES, r.organizacao, (v) => { r.organizacao = v; refazer(); }),
    corpo,
    el('label', { class: 'oc-campo' }, el('span', {}, 'Observação'), el('textarea', { class: 'campo area', rows: 2, oninput: (e) => { r.obs = e.target.value; } }, r.obs || '')),
    el('div', { class: 'linha-botoes' }, el('button', { type: 'button', class: 'botao destaque', onclick: salvar }, 'Salvar'), el('button', { type: 'button', class: 'botao', onclick: aoFechar }, 'Cancelar')));
  refazer();
}
