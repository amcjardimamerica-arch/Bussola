// Painel do lote (1.98): a parte desenhada da ficha (fichalote.js), aprovada pelo titular em 01/01/2027.
//
//  - Quadra: cada imóvel do lote é um bloco na cor do seu uso. É o padrão de todo lote.
//  - Fachada: só em condomínio com mais de 4 unidades. Cada janela é uma unidade e o andar inteiro fica na mesma linha,
//    sem alargar o painel (acima de 12 por andar, o prédio desliza para o lado).
// O andar vem do número da unidade (1204 = 12º). Boxes e escaninhos não contam como imóvel.
// Aqui ficam também o cartão de contato e o formulário do cadastro (proprietário ou inquilino; morador, comerciante ou misto).
import { el, fmtNum, semAcento } from './util.js';
import { USOS, ORGS, VINCULOS, PERFIS, AREAS_COMERCIO, comercio, contato, so, ehCelular, fmtTel, finalidadeDe, sugestao, ocupanteDaEmpresa, contatosAbertos, vinculoComProva } from './cadastrolote.js';

const t = (v) => String(v ?? '').trim();
const rotulo = (lista, k) => lista.find(([x]) => x === k)?.[1] || '';

// ------------------------------------------------------------------ ícones e cores
const NS = 'http://www.w3.org/2000/svg';
const CASA = 'M3 11.5 12 4l9 7.5M5.500 10v10h13V10M10 20v-6h4v6';
const LOJA = 'M4 10v10h16V10M3 9.500 5 4h14l2 5.500a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0zM9 20v-5h6v5';
const TRACOS = {
  estrela: 'M12 3l2.700 5.900 6.300.700-4.700 4.300 1.300 6.300L12 17l-5.600 3.200 1.300-6.300L3 9.600l6.300-.700z',
  copiar: 'M9 9h11v11H9zM5 15H4V4h11v1', rua: 'M4 20 8 4M20 20 16 4M12 5v2M12 11v2M12 17v2', editar: 'M4 20l1-4L16 5l3 3L8 19zM14 7l3 3', poligono: 'M5 8l8-4 6 6-3 9-9 1z',
  residencial: CASA, comercial: LOJA, misto: 'M2.500 12 8 7l5.500 5M4 11v9h8v-9M15 20h6V5h-8v1.500M17 9h1M17 13h1M7 20v-4h2v4',
  publico: 'M3 9l9-5 9 5zM5 9v9M10 9v9M14 9v9M19 9v9M3 20h18', vago: 'M4 4h16v16H4zM4 20 20 4', abandonado: 'M3 11.500 12 4l9 7.500M5.500 10v10h13V10M9 12l6 6M15 12l-6 6',
  proprietario: 'M14.500 9.500a4.500 4.500 0 1 0-3.300 4.300L13 15.600h2.500V18H18v2.500h3v-3.300l-6.700-6.700M9 8.500h.01', inquilino: 'M6 3h9l4 4v14H6zM15 3v4h4M9 12h7M9 16h4', verificar: 'M8.500 9a3.500 3.500 0 1 1 5.300 3c-1.100.700-1.800 1.300-1.800 2.700M12 18.500h.01',
};
export function icone(nome, classe = 'pl-ic') {
  const s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', classe); s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(NS, 'path'); p.setAttribute('d', TRACOS[nome] || ''); s.append(p); return s;
}
/** Cores dos botões do cadastro: uso do imóvel nas cores do mapa; vínculo em azul (proprietário) e roxo (inquilino). */
export const COR_CADASTRO = { residencial: '#53c800', comercial: '#e60000', misto: '#ffa500', publico: '#ffff00', vago: '#111315', abandonado: '#6d4c41', proprietario: '#2196f3', inquilino: '#b26bff', verificar: '#8d949b' };
const COR_BLOCO = { ...COR_CADASTRO, comercial: '#c40d0d' };
/** Texto escuro ou claro, o que tiver mais contraste com o fundo. */
export function textoSobre(cor) {
  const n = parseInt(String(cor).replace('#', '').slice(0, 6), 16), c = [n >> 16, (n >> 8) & 255, n & 255].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2] > 0.19 ? '#101418' : '#ffffff';
}
const marca = (chave, texto) => (texto ? el('span', { class: 'pl-marca' }, el('i', { style: `background:${COR_CADASTRO[chave]};color:${textoSobre(COR_CADASTRO[chave])}` }, icone(chave)), texto) : null);

/** Etiqueta colorida do tipo do lote, acima do endereço. */
export function etiqueta(caixa, nome, cor) {
  caixa.querySelector('.pl-tag')?.remove();
  if (nome) caixa.querySelector('.painel-topo > div')?.prepend(el('span', { class: 'pl-tag', style: `background:${cor};color:${textoSobre(cor)}` }, nome));
}

// ------------------------------------------------------------------ unidades do lote
const TIPOS = [[/^(AP|APT|APTO|APART\w*)(?![A-Z])/, 'Apartamento'], [/^(SL|SALA|SALAS|CONJ\w*)(?![A-Z])/, 'Sala'], [/^(LJ|LOJA)(?![A-Z])/, 'Loja'], [/^(CS|CASA)(?![A-Z])/, 'Casa']];
const FORA = /^(BOX|BX|VAGA|GARAG|ESC(?!OL)|DEPOSITO|CONDOMINIO)/;
const mail = (e) => (contatosAbertos() ? t(e?.['E-mail']) : '');
const maiusc = (v) => semAcento(t(v)).toUpperCase();

/** Lê "Apartamento 101 BL-B", "AP.1204", "SL 03": tipo, número, bloco e andar. */
export function lerUnidade(nome, complemento = '', tipo = '') {
  const s = maiusc(nome), c = maiusc(complemento);
  tipo ||= TIPOS.find(([re]) => re.test(s))?.[1] || '';
  const final = s.match(/INSCRICAO FINAL (\d+)/), m = final ? null : s.replace(/^\D+/, '').match(/^(\d{1,4})(?!\d)(?:\s*-?\s*([A-Z]\d{0,2})(?![A-Z0-9]))?/);
  const b = `${s} ${c}`.match(/(?:BLOCO|BL|TORRE|TR)[\s.:-]*0*([A-Z](?![A-Z])|\d{1,2}(?!\d))/);
  const num = m ? +m[1] : null, andar = tipo !== 'Casa' && m && m[1].length >= 3 && num >= 100 && num < 6100 ? Math.floor(num / 100) : null;
  return { nome: t(nome), tipo, num, letra: m?.[2] || '', bloco: b?.[1] || '', torre: /TORRE|TR[\s.:-]*\d/.test(`${s} ${c}`), andar, rot: final ? final[1] : m ? m[1] + (m[2] || '') : t(nome).replace(/^\D{3,}\s/, '').slice(0, 6) };
}
const temDado = (o) => !!(o.nome || o.loja || o.tel || o.cnpj || o.assoc);
const mesma = (u, o) => { // o ocupante é desta unidade?
  if (o.insc && u.insc) return t(o.insc) === t(u.insc); // duas unidades podem ter o mesmo nome no lote
  if (!t(o.un)) return false;
  if (maiusc(o.un) === maiusc(u.nome)) return true;
  const v = lerUnidade(o.un);
  return v.num !== null && v.num === u.num && v.letra === u.letra && (!v.tipo || !u.tipo || v.tipo === u.tipo) && (!v.bloco || !u.bloco || v.bloco === u.bloco);
};

/** Imóveis do lote: as unidades do levantamento ou, fora dele, as inscrições do cadastro imobiliário (sem boxes nem escaninhos). */
export function unidadesDoLote(extra, inscricoes = []) {
  const col = extra?.unidades?.colunas || [], k = (n) => col.indexOf(n), linhas = extra?.unidades?.linhas || [];
  const lista = linhas.length ? linhas.map((r) => ({ ...lerUnidade(r[0], r[k('Complemento no cadastro')], ['Unidade', null].includes(r[1]) ? '' : r[1]), fora: FORA.test(maiusc(r[1])) || t(r[0]) === '--',
    insc: t(r[k('Inscrição de IPTU da unidade')]), area: +r[k('Área edificada (m²)')] || 0, cnpjs: t(r[k('CNPJs ativos')]).split(';').map((x) => x.trim()).filter(Boolean) }))
    : inscricoes.length > 1 ? inscricoes.map((u) => { const c = t(u.incompl), i = t(u.nrinscr), un = lerUnidade(c || `Imóvel (inscrição final ${i.slice(-4)})`, c);
      return { ...un, nome: un.tipo && un.num !== null ? `${un.tipo} ${un.rot}${un.bloco ? ` · bloco ${un.bloco}` : ''}` : un.nome.replace(/^Imóvel \(inscrição final (\d+)\)$/, 'Imóvel $1'), fora: FORA.test(maiusc(c)), insc: i, area: +u.areaedif || 0, cnpjs: [] }; }) : [];
  return lista.filter((u) => !u.fora);
}

/** Linhas da fachada, de cima para baixo: um andar por linha; unidades sem andar no número, em linhas de até `porLinha`. */
export function linhasDaFachada(unidades, porLinha = 5) {
  const ordem = (a, b) => (a.num ?? 1e6) - (b.num ?? 1e6) || a.rot.localeCompare(b.rot, 'pt-BR', { numeric: true });
  const andares = [...new Set(unidades.map((u) => u.andar).filter((a) => a !== null))].sort((a, b) => b - a);
  const r = andares.map((a) => ({ rot: `${a}º`, andar: a, un: unidades.filter((u) => u.andar === a).sort(ordem) }));
  for (const tipo of [...new Set(unidades.filter((u) => u.andar === null).map((u) => u.tipo))]) {
    const l = unidades.filter((u) => u.andar === null && u.tipo === tipo).sort(ordem);
    for (let i = 0; i < l.length; i += porLinha) r.push({ rot: andares.length ? (tipo === 'Loja' ? 'Loja' : 's/a') : '', andar: null, un: l.slice(i, i + porLinha) });
  }
  return r;
}

// ------------------------------------------------------------------ painel
/**
 * Quadro do lote. cadastro/chave: cadastro da conta (sem eles, só leitura); extra: levantamento da Associação;
 * unidades: unidadesDoLote(); condominio: o lote é condomínio pelos dados oficiais; finalidade e cor: as do mapa.
 * Devolve o elemento, com `.editar()` para abrir o formulário.
 */
export function quadroDoLote({ cadastro = null, chave = '', extra = null, unidades = [], condominio = false, nome = '', finalidade = '', cor = '#2196f3', ocupantes = null, donos = [], ci = '', aoSalvar = () => {} }) {
  const caixa = el('section', { class: 'pl-quadro', 'aria-label': 'Ocupação do lote' });
  let noAlvo = -1, escolhida = null, mostrarTodos = false, blocoAtual = null, busca = '';
  const lerRegistro = () => { const salvo = cadastro?.de(chave) || null; return { salvo, r: salvo || { ...sugestao(extra), ...(ocupantes ? { ocupantes } : {}) } }; };

  /** Imóveis e ocupantes do lote, com o que a conta cadastrou em primeiro lugar. */
  const modelo = () => {
    const { salvo, r } = lerRegistro(), empresas = extra?.empresas || [], ocup = [...(r.ocupantes || [])];
    const un = unidades.map((u) => ({ ...u, ocup: [] })), gerais = [];
    ocup.forEach((o, pos) => {
      // empresa da Receita: pela ordem da sugestão ou, no que a conta gravou, pelo CNPJ guardado no ocupante
      const e = salvo ? (o.cnpj ? empresas.find((x) => x.CNPJ === o.cnpj) : null) : extra ? empresas[pos] : null, cnpj = e?.CNPJ || o.cnpj || '';
      const x = { ...o, email: e ? mail(e) : '', cnpj, pos };
      if (salvo && e && !o.nome && !o.loja) { const c = ocupanteDaEmpresa(e); Object.assign(x, { loja: c.loja, nome: c.nome, tel: o.tel || c.tel }); }
      const dona = (salvo && un.find((u) => mesma(u, o))) || un.find((u) => (cnpj && u.cnpjs.includes(cnpj)) || mesma(u, o));
      (dona ? dona.ocup : gerais).push(x);
    });
    const ehCond = salvo?.org ? salvo.org === 'condominio' : condominio || un.length > 5;
    if (salvo && ehCond) for (const o of gerais.filter((x) => lerUnidade(x.un).num !== null)) { // unidade que só existe no cadastro da conta
      const u = un.find((x) => mesma(x, o)) || un[un.push({ ...lerUnidade(o.un), insc: '', area: 0, cnpjs: [], ocup: [] }) - 1]; u.ocup.push(o); gerais.splice(gerais.indexOf(o), 1);
    }
    const fachada = ehCond && un.length > 4;
    if (fachada) { // unidade sem cadastro da conta mostra as empresas que a Receita registra nela
      const jaEm = new Set(un.flatMap((u) => u.ocup.map((o) => o.cnpj)).filter(Boolean));
      for (const e of empresas) { if (!e.CNPJ || jaEm.has(e.CNPJ)) continue; const u = un.find((x) => x.cnpjs.includes(e.CNPJ)); const o = { ...ocupanteDaEmpresa(e), email: mail(e), cnpj: e.CNPJ };
        if (u) { if (!salvo || !(salvo.ocupantes || []).some((x) => mesma(u, x))) u.ocup.push(o); } else if (!gerais.some((g) => g.cnpj === e.CNPJ)) gerais.push(o); }
    }
    // proprietário ou inquilino: só com prova; sem ela, "verificar"
    const porCnpj = new Map(empresas.map((e) => [e.CNPJ, e]));
    for (const u of [...un, { ocup: gerais, insc: '' }]) for (const o of u.ocup) Object.assign(o, (({ vinc, prova }) => ({ vinc, _prova: prova || '' }))(vinculoComProva(o, { donos, insc: u.insc || o.insc || '', imoveis: unidades.length, empresa: o.cnpj ? porCnpj.get(o.cnpj) || null : null })));
    return { salvo, r, un, gerais, fachada };
  };
  const vinculo = (o) => (o.vinc ? marca(o.vinc, rotulo(VINCULOS, o.vinc)) : marca('verificar', 'verificar'));

  // ---------------------------------------------------------------- cartão de contato
  const nomeDe = (o) => (comercio(o) ? o.loja || o.nome : o.nome || o.loja) || 'Nome não informado';
  /** Associado: marca a pessoa e acende a estrela do lote no mapa; outro clique apaga. */
  const botaoAssociado = (o, u) => (cadastro ? el('button', { class: 'pl-assoc', type: 'button', 'aria-pressed': String(!!o?.assoc), title: o?.assoc ? 'Retirar a marca de associado' : 'Marcar como associado', onclick: () => associar(o, u) }, icone('estrela'), 'Associado') : null);
  const associar = (o, u) => {
    const m = modelo(), usa = m.salvo || !m.fachada; // na Fachada sem cadastro, as empresas da Receita não entram todas no registro
    const base = structuredClone(m.salvo || { auto: true, obs: '', ocupantes: usa ? m.r.ocupantes || [] : [] });
    if (!m.salvo && usa) base.ocupantes.forEach((x, i) => { const c = extra?.empresas?.[i]?.CNPJ; if (c) x.cnpj = c; });
    const limpo = ({ email, pos, _prova, vinc, ...x }) => ({ ...x, vinc: _prova ? '' : vinc || '', // o vínculo por prova é recalculado, não gravado
      ...(u && !u.geral ? { un: u.nome, ...(u.insc ? { insc: u.insc } : {}) } : {}) });
    let alvo = o && usa && o.pos !== undefined ? base.ocupantes[o.pos] : null;
    if (!alvo && o) { // empresa que a Receita registra nesta unidade: as vizinhas de sala entram junto, para não sumirem do cartão
      const juntas = (u && !u.geral ? u.ocup.filter((x) => x.pos === undefined || !usa) : [o]).map((x) => [x, limpo(x)]);
      base.ocupantes.push(...juntas.map(([, x]) => x)); alvo = juntas.find(([x]) => x === o)[1];
    }
    if (!alvo) { alvo = limpo({ tipo: u?.tipo === 'Sala' || u?.tipo === 'Loja' ? 'comercial' : 'residencial', un: '', nome: '', tel: '', zap: true, vinc: '', soEstrela: true }); base.ocupantes.push(alvo); }
    if (alvo.assoc) { delete alvo.assoc; if (alvo.soEstrela && !alvo.nome && !alvo.loja && !alvo.tel && !alvo.obs && !alvo.vinc) base.ocupantes.splice(base.ocupantes.indexOf(alvo), 1); } else alvo.assoc = true;
    const registro = { ...base, uso: base.uso || '', org: base.org || '', ci: String(ci || ''), endereco: extra?.endereco || '' };
    cadastro.salvar(chave, registro); if (!m.fachada) noAlvo = base.ocupantes.indexOf(alvo);
    ver(); aoSalvar(registro); caixa.querySelector(`.pl-assoc[aria-pressed=${!!alvo.assoc}]`)?.focus({ preventScroll: true });
  };
  const umOcupante = (o, u = null) => el('div', { class: 'pl-pessoa' },
    el('strong', { class: 'pl-nome' }, nomeDe(o)), botaoAssociado(o, u),
    el('div', { class: 'pl-marcas' }, marca(o.tipo || 'residencial', rotulo(PERFIS, o.tipo || 'residencial')), vinculo(o)),
    o._prova ? el('span', { class: 'pl-sub' }, o._prova[0].toUpperCase() + o._prova.slice(1)) : null,
    comercio(o) && o.area ? el('span', { class: 'pl-sub' }, [o.area, o.sub].filter(Boolean).join(' · ')) : null,
    comercio(o) && o.loja && o.nome ? el('span', { class: 'pl-sub' }, `Responsável: ${o.nome}`) : null,
    o.cnpj ? el('span', { class: 'pl-sub' }, `CNPJ ${o.cnpj}`) : null,
    o.email ? el('a', { class: 'pl-sub', href: `mailto:${o.email}` }, o.email) : null,
    o.obs ? el('span', { class: 'pl-sub' }, o.obs) : null,
    so(o.tel) ? el('div', { class: 'pl-fones' }, contato(o.tel, false), o.zap ? contato(o.tel, true, 'WhatsApp') : null) : null);
  const cartao = ({ papel, lista, u = null, vazio = 'Sem cadastro', outros = [] }) => el('section', { class: 'pl-cartao', 'aria-live': 'polite' },
    papel ? el('small', {}, papel) : null,
    lista.length ? lista.slice(0, 40).map((o) => umOcupante(o, u)) : [el('strong', { class: 'pl-nome' }, vazio), botaoAssociado(null, u)],
    lista.length > 40 ? el('small', {}, `e mais ${lista.length - 40}`) : null,
    u?.insc ? el('small', {}, `Inscrição de IPTU ${u.insc}`) : null,
    outros.length ? el('details', { class: 'pl-outros' }, el('summary', {}, `${fmtNum(outros.length)} ${outros.length === 1 ? 'empresa' : 'empresas'} sem unidade identificada`), outros.slice(0, 200).map((o) => umOcupante(o, u))) : null,
    cadastro && u ? el('button', { class: 'botao', type: 'button', onclick: () => editar(u) }, lista.length ? 'Editar cadastro' : 'Cadastrar ocupante') : null);
  const papelDe = (u) => [u.nome, u.andar !== null ? `${u.andar}º andar` : '', u.area ? `${fmtNum(Math.round(u.area))} m²` : ''].filter(Boolean).join(' · ');

  // ---------------------------------------------------------------- Quadra
  const desenharQuadra = ({ salvo, r, un, gerais }) => {
    // os imóveis com ocupante primeiro; os que faltam cadastrar depois
    const blocos = [...un.flatMap((u) => (u.ocup.length ? u.ocup.map((o) => ({ u, o })) : [{ u, o: null }])), ...gerais.map((o) => ({ u: null, o }))].sort((a, b) => !a.o - !b.o);
    const so1 = blocos.length === 1 && blocos[0].o, casca = so1 && so1.soEstrela && !un.length && !so1.nome && !so1.loja && !so1.tel ? so1 : null; // só a marca de associado
    if (!blocos.length || casca) { // lote sem imóvel separado nem ocupante: um bloco só
      const fixo = ['vago', 'publico', 'abandonado'].includes(r.uso) || /vago|p[úu]blico|religioso|pra[çc]a|abandonad|n[ãa]o identificad/i.test(finalidade);
      const fundo = !fixo ? '' : salvo ? COR_BLOCO[r.uso] || cor : cor, tipo = (salvo && finalidadeDe(r)) || finalidade || rotulo(USOS, r.uso);
      caixa.append(el('div', { class: 'pl-quadra' }, el(cadastro ? 'button' : 'div', { type: cadastro ? 'button' : null, class: `pl-bloco unico${fixo ? '' : ' vazio'}`, style: fixo ? `background:${fundo};color:${textoSobre(fundo)}` : '', onclick: cadastro ? () => editar() : null },
        el('span', { class: 'pl-un' }, nome || (fixo ? '' : finalidade)), el('strong', {}, fixo ? tipo : 'Sem cadastro'),
        cadastro ? el('span', {}, fixo ? 'Editar cadastro' : 'Cadastrar ocupante') : null, cadastro && !fixo ? el('span', { class: 'pl-pe', 'aria-hidden': 'true' }, '+') : null)), botaoAssociado(casca, null));
      return;
    }
    if (noAlvo >= 0) { const i = blocos.findIndex((b) => b.o?.pos === noAlvo); noAlvo = -1; if (i >= 0) { escolhida = i; if (i > 3) mostrarTodos = true; } }
    if (escolhida === null || escolhida >= blocos.length) escolhida = Math.max(0, blocos.findIndex((b) => b.o));
    const limite = mostrarTodos ? blocos.length : blocos.length > 4 ? 4 : blocos.length;
    const grade = el('div', { class: 'pl-quadra' });
    blocos.slice(0, limite).forEach(({ u, o }, i) => {
      const uso = o ? o.tipo || 'residencial' : '', f = COR_BLOCO[uso];
      grade.append(el('button', { type: 'button', class: `pl-bloco${o ? '' : ' vazio'}${blocos.length === 1 ? ' unico' : ''}`, style: f ? `background:${f};color:${textoSobre(f)}` : '', 'aria-pressed': String(i === escolhida),
        onclick: () => { if (!o && cadastro) { editar(u); return; } escolhida = i; ver(`.pl-bloco:nth-child(${i + 1})`); } },
      el('span', { class: 'pl-un' }, u?.nome || o?.un || (o ? rotulo(PERFIS, uso) : '')), el('strong', {}, o ? nomeDe(o) : 'Sem cadastro'),
      el('span', {}, o ? (comercio(o) && o.area ? [o.area, o.sub].filter(Boolean).join(' · ') : rotulo(VINCULOS, o.vinc) || el('span', { class: 'pl-ver' }, 'verificar')) : cadastro ? 'Cadastrar ocupante' : ''),
      o ? el('span', { class: 'pl-pe' }, so(o.tel) ? fmtTel(o.tel) : '') : cadastro ? el('span', { class: 'pl-pe', 'aria-hidden': 'true' }, '+') : null));
    });
    caixa.append(grade);
    if (blocos.length > limite) caixa.append(el('button', { class: 'botao-texto', type: 'button', onclick: () => { mostrarTodos = true; ver(); } }, `Mostrar mais ${blocos.length - limite}`));
    const b = blocos[escolhida];
    if (b?.o) caixa.append(cartao({ papel: b.u ? papelDe(b.u) : [b.o.un, rotulo(PERFIS, b.o.tipo || 'residencial')].filter(Boolean).join(' · '), lista: [b.o], u: b.u }));
    else if (b) caixa.append(cartao({ papel: papelDe(b.u), lista: [], u: b.u }));
  };

  // ---------------------------------------------------------------- Fachada
  const desenharFachada = ({ un, gerais }) => {
    const casas = un.every((u) => u.tipo === 'Casa'), salas = un.filter((u) => u.tipo === 'Sala').length > un.length / 2;
    const qual = casas ? 'Casa' : salas ? 'Sala' : 'Apartamento';
    // blocos ou torres: um prédio por vez
    const porBloco = new Map(); for (const u of un) porBloco.set(u.bloco, [...(porBloco.get(u.bloco) || []), u]);
    const separa = [...porBloco].filter(([b, l]) => b && l.length > 2).length > 1;
    const nomesB = separa ? [...porBloco.keys()].sort((a, b) => (a === '') - (b === '') || a.localeCompare(b, 'pt-BR', { numeric: true })) : [''];
    if (!nomesB.includes(blocoAtual)) blocoAtual = nomesB[0];
    const doBloco = separa ? porBloco.get(blocoAtual) : un;
    const sel = un.find((u) => u === escolhida || u.insc && u.insc === escolhida?.insc || !u.insc && u.nome === escolhida?.nome) || null;
    const porAndar = Math.max(0, ...linhasDaFachada(doBloco).filter((l) => l.andar !== null).map((l) => l.un.length));
    const linhas = linhasDaFachada(doBloco, Math.max(5, Math.min(porAndar, 10))), maior = Math.max(...linhas.map((l) => l.un.length)), curto = maior > 8;
    const cadastradas = un.filter((u) => u.ocup.length).length;
    const campo = el('input', { type: 'search', placeholder: `${qual} ou nome`, 'aria-label': `Buscar ${qual.toLowerCase()} ou nome`, value: busca, autocomplete: 'off' });
    const conta = el('span', { role: 'status' });
    const texto = (u) => semAcento([u.nome, u.rot, ...u.ocup.flatMap((o) => [o.nome, o.loja, o.area, o.sub])].filter(Boolean).join(' '));
    const predio = el('div', { class: `pl-predio${casas ? ' casas' : ''}${maior > 12 ? ' largo' : ''}`, style: `--topo:${cor};--linhas:${linhas.length};--largura:${maior > 12 ? `${34 + maior * 27}px` : '100%'}` });
    const janelas = [];
    for (const l of linhas) {
      predio.append(el('div', { class: `pl-andar${linhas[0].rot || linhas.at(-1).rot ? '' : ' sem-rotulo'}` }, el('span', { class: 'pl-nivel', title: l.rot === 's/a' ? 'Sem andar no cadastro' : null }, l.rot), l.un.map((u) => {
        const b = el('button', { type: 'button', class: `pl-janela${u.ocup.length ? ' com' : ''}`, 'aria-pressed': String(u === sel), 'aria-label': `${u.nome}: ${u.ocup.length ? nomeDe(u.ocup[0]) : 'sem cadastro'}`, title: u.nome,
          onclick: () => { escolhida = u === sel ? null : u; const topo = predio.parentNode.scrollTop, lado = predio.parentNode.scrollLeft; ver(); const q = caixa.querySelector('.pl-rola'); if (q) { q.scrollTop = topo; q.scrollLeft = lado; } caixa.querySelector('.pl-janela[aria-pressed=true]')?.focus({ preventScroll: true }); } },
        curto && u.andar !== null ? u.rot.replace(/^\d*(\d\d\D*\d*)$/, '$1') : u.rot);
        janelas.push([b, texto(u), u]); return b;
      })));
    }
    if (!casas) predio.append(el('div', { class: 'pl-andar terreo' }, el('span', { class: 'pl-nivel' }, 'T'), el('button', { type: 'button', 'aria-pressed': String(!sel), onclick: () => { escolhida = null; ver(); } }, 'Portaria e administração')));
    const filtrar = () => {
      const q = semAcento(busca); let n = 0;
      for (const [b, tx] of janelas) { const ok = !q || tx.includes(q); b.classList.toggle('apagada', !ok); n += ok; }
      const total = q ? un.filter((u) => texto(u).includes(q)).length : 0;
      conta.textContent = q ? (total === 1 ? '1 encontrada' : `${total} encontradas`) : cadastro || cadastradas ? `${fmtNum(cadastradas)} de ${fmtNum(un.length)} cadastradas` : `${fmtNum(un.length)} unidades`;
      return n;
    };
    campo.addEventListener('input', () => { busca = campo.value; filtrar(); });
    campo.addEventListener('keydown', (e) => { // Enter abre a primeira unidade achada, mesmo em outro bloco
      if (e.key !== 'Enter' || !busca) return; const u = un.find((x) => texto(x).includes(semAcento(busca))); if (!u) return;
      if (separa) blocoAtual = u.bloco; escolhida = u; busca = ''; ver(); caixa.querySelector('.pl-janela[aria-pressed=true]')?.scrollIntoView({ block: 'nearest' });
    });
    const torre = un.some((u) => u.torre);
    caixa.append(el('div', { class: 'pl-cena' }, el('div', { class: 'pl-busca' }, campo, conta),
      separa ? el('div', { class: 'pl-blocos', role: 'group', 'aria-label': 'Blocos do condomínio' }, nomesB.map((b) => el('button', { type: 'button', 'aria-pressed': String(b === blocoAtual), onclick: () => { blocoAtual = b; escolhida = null; ver(); } }, b ? `${torre ? 'Torre' : 'Bloco'} ${b}` : 'Sem bloco'))) : null,
      nome || casas ? el('div', { class: 'pl-letreiro', style: `--topo:${cor}` }, nome || 'Casas do condomínio') : el('div', { class: 'pl-letreiro liso', style: `--topo:${cor}` }),
      el('div', { class: 'pl-rola', tabindex: linhas.length > 12 || maior > 12 ? '0' : null, role: 'group', 'aria-label': 'Unidades do condomínio' }, predio), el('div', { class: 'pl-chao' })));
    filtrar();
    // administração: o que a conta cadastrou e o CNPJ do próprio condomínio; as demais empresas do endereço ficam recolhidas
    const daCasa = gerais.filter((o) => !o.cnpj || /^(condom[ií]nio|cond\b|edif[ií]cio|associa[çc][ãa]o)/i.test(t(o.loja))), demais = gerais.filter((o) => !daCasa.includes(o));
    const geral = { nome: 'Administração', andar: null, area: 0, insc: '', ocup: gerais, geral: true };
    caixa.append(sel ? cartao({ papel: papelDe(sel), lista: sel.ocup, u: sel })
      : cartao({ papel: casas ? 'Condomínio' : 'Portaria e administração', lista: daCasa, outros: demais, u: geral, vazio: nome || 'Condomínio' }));
  };

  const ver = (foco) => {
    const m = modelo();
    caixa.textContent = ''; caixa.classList.remove('editando');
    if (m.fachada) desenharFachada(m); else desenharQuadra(m);
    if (m.r.obs) caixa.append(el('p', { class: 'nota' }, m.r.obs));
    if (m.salvo?.em) caixa.append(el('small', { class: 'cl-rodape' }, `Atualizado em ${new Date(m.salvo.em).toLocaleDateString('pt-BR')}. ${cadastro.situacaoDe(chave)}`));
    caixa.dataset.modo = m.fachada ? 'fachada' : 'quadra';
    if (foco) caixa.querySelector(foco)?.focus({ preventScroll: true });
  };

  // ---------------------------------------------------------------- formulário
  /** u: unidade a cadastrar (na Fachada o formulário traz só ela); sem unidade, o lote inteiro. */
  const editar = (u = null) => {
    if (!cadastro) return;
    const m = modelo();
    if (m.fachada && !u) u = escolhida || { nome: 'Administração', ocup: m.gerais, geral: true };
    const base = structuredClone(m.salvo?.auto ? { ...m.salvo, ...(({ uso, org }) => ({ uso, org }))(sugestao(extra)) } : m.salvo || { ...sugestao(extra), ...(m.fachada ? { ocupantes: [] } : {}) });
    const r = { uso: base.uso || '', org: base.org || (m.fachada ? 'condominio' : ''), obs: base.obs || '', ocupantes: base.ocupantes || [] };
    const nova = (un = '', insc = '') => ({ ...(insc ? { insc } : {}), tipo: r.uso === 'comercial' ? 'comercial' : r.uso === 'misto' && !u ? 'misto' : 'residencial', un, nome: '', tel: '', zap: true, vinc: '' });
    let foco = null;
    if (u && (m.fachada || !r.ocupantes.some((o) => mesma(u, o)))) {
      const daqui = r.ocupantes.filter((o) => (u.geral ? !m.un.some((x) => mesma(x, o)) : mesma(u, o))); // administração: quem não é de nenhuma unidade
      if (m.fachada) {
        foco = new Set(daqui);
        if (!foco.size) for (const o of u.ocup.filter((x) => !u.geral && x.cnpj).slice(0, 10)) { const { email, pos, ...limpo } = o; const c = { ...limpo, un: u.nome, ...(u.insc ? { insc: u.insc } : {}) }; r.ocupantes.push(c); foco.add(c); }
      }
      if (!daqui.length && !foco?.size) { const o = { ...nova(u.nome, u.insc), ...(u.tipo === 'Sala' || u.tipo === 'Loja' ? { tipo: 'comercial' } : {}) }; r.ocupantes.push(o); foco?.add(o); }
    }
    caixa.classList.add('editando'); caixa.textContent = '';
    /** Botões com ícone colorido; clicar no marcado desmarca quando `livre`. */
    const botoes = (titulo, lista, o, k, { livre = false, muda = null, padrao = '' } = {}) => {
      const g = el('div', { class: 'pl-opcoes', role: 'group', 'aria-label': titulo, style: `--n:${Math.min(lista.length, 3)}` });
      const pintar = () => [...g.children].forEach((b) => b.setAttribute('aria-pressed', String((o[k] || padrao) === b.dataset.valor)));
      g.append(...lista.map(([v, tx]) => el('button', { type: 'button', dataset: { valor: v, campo: k }, onclick: () => { o[k] = livre && o[k] === v ? '' : v; pintar(); muda?.(); } },
        COR_CADASTRO[v] ? el('i', { style: `background:${COR_CADASTRO[v]};color:${textoSobre(COR_CADASTRO[v])}` }, icone(v)) : null, tx)));
      pintar(); return el('div', { class: 'pl-grupo' }, el('span', {}, titulo), g);
    };
    const texto = (o, k, rot, extraAt = {}) => el('label', { class: 'cl-campo' }, el('span', {}, rot), el('input', { class: 'campo', value: o[k] || '', oninput: (e) => { o[k] = e.target.value; }, ...extraAt }));
    const escolha = (o, k, rot, ops, muda) => el('label', { class: 'cl-campo' }, el('span', {}, rot), el('select', { class: 'campo', onchange: (e) => { o[k] = e.target.value; muda?.(); } }, ops.map(([v, tx]) => el('option', { value: v, selected: (o[k] || '') === v }, tx))));
    const lista = el('div', { class: 'cl-form-lista' });
    const montar = () => {
      lista.textContent = '';
      if (!foco && ['vago', 'publico', 'abandonado'].includes(r.uso) && !r.ocupantes.length) return;
      if (!foco && !r.ocupantes.length) r.ocupantes.push(nova());
      const visiveis = foco ? r.ocupantes.filter((o) => foco.has(o)) : r.ocupantes;
      visiveis.forEach((o, i) => {
        const com = comercio(o);
        const zap = el('input', { type: 'checkbox', checked: !!o.zap, onchange: (e) => { o.zap = e.target.checked; o._zap = true; } });
        const tel = el('input', { class: 'campo', type: 'tel', inputmode: 'tel', placeholder: '(62) 90000-0000', value: o.tel ? fmtTel(o.tel) : '',
          oninput: (e) => { o.tel = e.target.value; if (!o._zap && so(o.tel).length >= 8) { o.zap = ehCelular(o.tel); zap.checked = o.zap; } } });
        lista.append(el('div', { class: 'cl-form' }, el('div', { class: 'cl-form-topo' }, el('strong', {}, o.un || `Ocupante ${i + 1}`),
          el('button', { class: 'botao-texto', type: 'button', onclick: () => { r.ocupantes.splice(r.ocupantes.indexOf(o), 1); foco?.delete(o); montar(); } }, 'Remover')),
        botoes('O ocupante é', VINCULOS, o, 'vinc', { livre: true }),
        botoes('Ocupa como', PERFIS, o, 'tipo', { muda: montar, padrao: 'residencial' }),
        foco ? null : texto(o, 'un', 'Unidade', { placeholder: 'Casa 2, Sala 101…', oninput: (e) => { o.un = e.target.value; delete o.insc; } }),
        com ? texto(o, 'loja', 'Nome do estabelecimento') : null,
        texto(o, 'nome', com ? (o.tipo === 'misto' ? 'Nome do morador ou responsável' : 'Nome do responsável') : 'Nome do morador'),
        el('div', { class: 'cl-par tel' }, el('label', { class: 'cl-campo' }, el('span', {}, 'Contato'), tel), el('label', { class: 'cl-zap' }, zap, el('span', {}, 'É WhatsApp'))),
        com ? el('div', { class: 'cl-par' }, escolha(o, 'area', 'Área de atuação', [['', 'Escolher…'], ...Object.keys(AREAS_COMERCIO).map((a) => [a, a])], () => { o.sub = ''; montar(); }),
          (AREAS_COMERCIO[o.area] || []).length ? escolha(o, 'sub', 'Subárea', [['', 'Escolher…'], ...AREAS_COMERCIO[o.area].map((a) => [a, a]), ...(o.sub && !AREAS_COMERCIO[o.area].includes(o.sub) ? [[o.sub, o.sub]] : [])]) : texto(o, 'sub', 'Subárea')) : null,
        texto(o, 'obs', 'Observações')));
      });
      const faltam = foco ? [] : unidades.filter((x) => !r.ocupantes.some((o) => mesma(x, o)));
      lista.append(el('div', { class: 'linha-botoes' }, el('button', { class: 'botao-texto', type: 'button', onclick: () => { const o = nova(foco ? u.nome : '', foco ? u.insc : ''); r.ocupantes.push(o); foco?.add(o); montar(); } }, '+ Incluir ocupante'),
        faltam.length && r.org !== 'individual' ? el('button', { class: 'botao-texto', type: 'button', onclick: () => {
          r.ocupantes = r.ocupantes.filter((o) => temDado(o) || o.un); r.ocupantes.push(...faltam.map((x) => nova(x.nome, x.insc))); montar(); } }, `Trazer as ${faltam.length} unidades do cadastro`) : null));
    };
    const doLote = [botoes('Ocupação do lote', USOS, r, 'uso', { livre: true, muda: montar }), botoes('Organização', ORGS, r, 'org', { livre: true, muda: montar })];
    caixa.append(...(foco ? [] : doLote), lista, ...(foco ? [el('details', { class: 'pl-linha' }, el('summary', {}, el('span', {}, 'Dados do lote inteiro')), el('div', { class: 'secao-corpo' }, ...doLote, texto(r, 'obs', 'Observações do lote')))] : [texto(r, 'obs', 'Observações do lote')]),
      el('div', { class: 'linha-botoes cl-acoes' }, el('button', { class: 'botao destaque', type: 'button', onclick: async () => {
        const ocup = r.ocupantes.filter((o) => !(foco?.has(o) && u.geral) || temDado(o)).map((o) => ({ ...Object.fromEntries(Object.entries(o).filter(([k]) => !k.startsWith('_') && k !== 'email' && k !== 'pos').map(([k, v]) => [k, typeof v === 'string' ? v.trim() : v])), tel: so(o.tel) }))
          .filter((o) => temDado(o) || o.un);
        // ocupação do lote em branco: vem dos ocupantes (moradores e comerciantes juntos = misto)
        const tipos = new Set(ocup.map((o) => o.tipo || 'residencial')), uso = r.uso || (!ocup.length ? '' : tipos.size > 1 ? 'misto' : [...tipos][0]);
        const limpo = { uso, org: r.org, obs: r.obs.trim(), ci: String(ci || ''), endereco: extra?.endereco || '', ocupantes: ocup };
        const p = cadastro.salvar(chave, limpo); if (!m.fachada) escolhida = null; ver(); caixa.scrollIntoView({ block: 'nearest' }); aoSalvar(limpo); await p; if (!caixa.classList.contains('editando')) ver();
      } }, 'Salvar'), el('button', { class: 'botao-texto', type: 'button', onclick: () => ver() }, 'Cancelar')));
    montar(); caixa.scrollIntoView({ block: 'nearest' });
  };
  caixa.editar = editar;
  caixa.finalidade = () => finalidadeDe(cadastro?.de(chave));
  ver();
  return caixa;
}

/** "Dados do imóvel": até seis números, só os que existem. */
export function dadosDoImovel(pares) {
  const l = pares.filter(([, v]) => t(v) && t(v) !== '0');
  return l.length ? el('section', { class: 'pl-dados' }, el('h3', {}, 'Dados do imóvel'), el('dl', {}, l.map(([k, v]) => el('div', {}, el('dt', {}, k), el('dd', {}, String(v)))))) : null;
}
/** R$ 620 mil, R$ 9,9 mi. */
export const reais = (v) => (!(v > 0) ? '' : v >= 1e6 ? `R$ ${fmtNum(v / 1e6, 1)} mi` : v >= 1e4 ? `R$ ${fmtNum(Math.round(v / 1e3))} mil` : `R$ ${fmtNum(v, 2)}`);

/** Linha do cadastro: título, valor e, ao abrir, o conteúdo. Sem conteúdo, é só a linha. Devolve { no, corpo, valor(v) }. */
export function linhaCadastro(titulo, valor = '', { abre = true, aberto = false } = {}) {
  const v = el('span', { class: 'pl-valor' }, valor), corpo = el('div', { class: 'secao-corpo' });
  const no = abre ? el('details', { class: 'pl-linha', open: aberto }, el('summary', {}, el('span', {}, titulo), v), corpo) : el('div', { class: 'pl-linha so' }, el('span', {}, titulo), v);
  return { no, corpo, valor: (x) => { v.textContent = x; } };
}

/** Rodapé fixo: [ícone, rótulo, ação ou endereço]. */
export const rodape = (itens) => el('div', { class: 'pl-rodape' }, itens.filter((i) => i && i[2]).map(([ic, nome, acao]) => (typeof acao === 'string'
  ? el('a', { href: acao, target: '_blank', rel: 'noopener' }, icone(ic), nome) : el('button', { type: 'button', onclick: acao }, icone(ic), nome))));
