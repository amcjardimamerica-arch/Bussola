// Painel do lote (1.104): a "Ficha corrida", escolhida pelo titular em 02/01/2027. É a parte desenhada da ficha (fichalote.js).
//
//  - Assunto à esquerda, dado à direita, só em texto: responsável pelo lote, empresas por unidade e cadastro imobiliário.
//  - Maquete: só em condomínio com mais de 4 unidades. Cada janela é uma unidade e o andar inteiro fica na mesma linha,
//    sem alargar o painel (acima de 12 por andar, o prédio desliza para o lado).
//  - A caixa de escrever aparece na linha em edição e some ao salvar.
// O andar vem do número da unidade (1204 = 12º). Boxes e escaninhos não contam como imóvel.
import { el, fmtNum, semAcento } from './util.js';
import { USOS, ORGS, VINCULOS, PERFIS, AREAS_COMERCIO, comercio, linhaTelefone, telCompleto, chaveTel, so, fmtTel, finalidadeDe, sugestao, ocupanteDaEmpresa, contatosAbertos, vinculoComProva, semDoc } from './cadastrolote.js';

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
  publico: 'M3 9l9-5 9 5zM5 9v9M10 9v9M14 9v9M19 9v9M3 20h18', vago: 'M4 4h16v16H4zM4 20 20 4', religioso: 'M12 3v9M9 6h6M5 21v-7l7-4 7 4v7zM10 21v-4h4v4', manutencao: 'M14.500 6.500a4 4 0 0 0 5 5L11 20a2.100 2.100 0 0 1-3-3zM14.500 6.500 17 4',
  proprietario: 'M14.500 9.500a4.500 4.500 0 1 0-3.300 4.300L13 15.600h2.500V18H18v2.500h3v-3.300l-6.700-6.700M9 8.500h.01', inquilino: 'M6 3h9l4 4v14H6zM15 3v4h4M9 12h7M9 16h4', verificar: 'M8.500 9a3.500 3.500 0 1 1 5.300 3c-1.100.700-1.800 1.300-1.800 2.700M12 18.500h.01',
};
export function icone(nome, classe = 'pl-ic') {
  const s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', classe); s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(NS, 'path'); p.setAttribute('d', TRACOS[nome] || ''); s.append(p); return s;
}
/** Cores dos botões do cadastro: uso do imóvel nas cores do mapa; vínculo em azul (proprietário) e roxo (inquilino). */
export const COR_CADASTRO = { residencial: '#53c800', comercial: '#e60000', misto: '#ffa500', publico: '#ffff00', vago: '#111315', religioso: '#9c27b0', proprietario: '#2196f3', inquilino: '#b26bff', verificar: '#8d949b' };
/** Texto escuro ou claro, o que tiver mais contraste com o fundo. */
export function textoSobre(cor) {
  const n = parseInt(String(cor).replace('#', '').slice(0, 6), 16), c = [n >> 16, (n >> 8) & 255, n & 255].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2] > 0.19 ? '#101418' : '#ffffff';
}
const marca = (chave, texto) => (texto ? el('span', { class: 'pl-marca' }, el('i', { style: `background:${COR_CADASTRO[chave]};color:${textoSobre(COR_CADASTRO[chave])}` }, icone(chave)), texto) : null);

/** A cor do tipo, clareada até ser legível sobre a ficha escura. */
function corLegivel(cor) {
  let c = [16, 8, 0].map((d) => (parseInt(String(cor).replace('#', '').slice(0, 6), 16) >> d) & 255);
  const luz = () => c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  for (let i = 0; i < 20 && luz() < 0.27; i++) c = c.map((v) => Math.round(v + (255 - v) * 0.12));
  return `rgb(${c.join(', ')})`;
}
/** Alto da ficha: tipo do lote na cor dele, acima do endereço, e a quantidade de casas ou ocupantes, abaixo. */
export function cabecalho(caixa, tipo, cor, resumo = []) {
  const topo = caixa.querySelector('.painel-topo > div'); caixa.querySelectorAll('.pl-tag, .pl-res').forEach((x) => x.remove()); if (!topo) return;
  caixa.style.setProperty('--tipo', corLegivel(cor)); topo.prepend(el('span', { class: 'pl-tag' }, tipo));
  if (resumo.length) topo.append(el('p', { class: 'pl-res' }, resumo.flatMap(([n, r], i) => [i ? ' · ' : '', el('b', {}, fmtNum(n)), ` ${r}`])));
}

// ------------------------------------------------------------------ unidades do lote
const TIPOS = [[/^(AP|APT|APTO|APART\w*)(?![A-Z])/, 'Apartamento'], [/^(SL|SALA|SALAS|CONJ\w*)(?![A-Z])/, 'Sala'], [/^(LJ|LOJA)(?![A-Z])/, 'Loja'], [/^(CS|CASA)(?![A-Z])/, 'Casa']];
const FORA = /^(BOX|BX|VAGA|GARAG|ESC(?!OL)|DEPOSITO|CONDOMINIO)/;
const mail = (e) => (contatosAbertos() ? t(e?.['E-mail']) : '');
const itens = (v) => t(v).split(/;\s*/).filter(Boolean);
const linkMail = (m, classe = '') => el('a', { class: classe, href: `mailto:${m}` }, m);
const REDE = [[/instagram/i, 'Instagram'], [/facebook|fb\.com/i, 'Facebook'], [/wa\.me|whatsapp/i, 'WhatsApp'], [/linktr/i, 'Linktree'], [/youtube/i, 'YouTube'], [/tiktok/i, 'TikTok'], [/linkedin/i, 'LinkedIn']];
/** Site e redes sociais: o nome da rede ou o endereço do site. */
const linkRede = (u) => { let h; try { h = new URL(u); } catch { return null; } return /^https?:$/.test(h.protocol) ? el('a', { class: 'pl-rede', href: h.href, target: '_blank', rel: 'noopener' }, REDE.find(([re]) => re.test(h.hostname))?.[1] || h.hostname.replace(/^www\./, '')) : null; };
const ehTel = (v) => /^[(\d][\d\s().-]{7,}$/.test(t(v)) && so(v).length >= 10 && so(v).length <= 11;
const fone1 = (v) => linhaTelefone(v);
/** Número de um link de WhatsApp publicado pela própria empresa. */
const doLinkZap = (u) => (/wa\.me\/|whatsapp\.com\/send/i.test(u) ? so(u.match(/(?:wa\.me\/|phone=)\+?(\d{10,13})/i)?.[1]) : '');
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
const temDado = (o) => !!(o.nome || o.loja || o.tel || o.whats || o.cnpj || o.assoc);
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
      return { ...un, nome: un.tipo && un.num !== null ? `${un.tipo} ${un.rot}${un.bloco ? ` · bloco ${un.bloco}` : ''}` : un.nome.replace(/^Imóvel \(inscrição final (\d+)\)$/, 'Imóvel $1'), rot: un.num === null ? i.slice(-4) : un.rot, fora: FORA.test(maiusc(c)), insc: i, area: +u.areaedif || 0, cnpjs: [] }; }) : [];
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
/** Nome curto do tipo do lote, como aparece no alto do painel (1.104): vago e abandonado são "Desocupado". */
export function tipoDoLote(f) {
  const v = t(f);
  if (!v) return 'Não identificado';
  if (/vago|abandonad|desocupad|baldio/i.test(v)) return 'Desocupado';
  if (/institucional|p[úu]blico/i.test(v)) return 'Público';
  return { 'Condomínio residencial': 'Residencial · condomínio', 'Condomínio comercial': 'Comercial · condomínio', 'Condomínio misto': 'Misto · condomínio', 'Condomínio horizontal (casas)': 'Residencial · condomínio de casas' }[v] || v;
}
const plural = (n, um, varios) => `${fmtNum(n)} ${n === 1 ? um : varios}`;
const PLURAL = { Apartamento: 'apartamentos', Sala: 'salas', Loja: 'lojas', Casa: 'casas' };
const SINDICO = ['sindico', 'Síndico'];
const nomeVinculo = (v) => (v === 'sindico' ? 'Síndico' : rotulo(VINCULOS, v));
const soMarca = (o) => !!(o.soEstrela && !o.nome && !o.loja && !o.tel && !o.whats && !o.obs); // registro que só guarda a estrela
const acaoTexto = (texto, aoClicar, classe = '') => el('button', { class: `pl-acao ${classe}`, type: 'button', onclick: aoClicar }, texto);

/**
 * Ficha corrida do lote (1.104): responsável, empresas e maquete, só em texto. A caixa de escrever aparece na seção em edição e
 * some ao salvar. cadastro/chave: cadastro da conta (sem eles, só as anotações); extra: levantamento da Associação; unidades:
 * unidadesDoLote(); condominio: o lote é condomínio pelos dados oficiais; finalidade e cor: as do mapa; donos: cadastro
 * tributário (com o cofre); notas: { tipo, morador, empresa }, cada uma com { valor(), salvar(v) }.
 * Devolve o elemento, com `.editar(unidade)`, `.finalidade()` e `.resumo()`.
 */
export function quadroDoLote({ cadastro = null, chave = '', extra = null, unidades = [], condominio = false, nome = '', finalidade = '', cor = '#2196f3', ocupantes = null, donos = [], ci = '', levantados = [], locais = '', notas = {}, aoSalvar = () => {}, aoSalvarDono = null }) {
  const caixa = el('section', { class: 'pl-quadro', 'aria-label': 'Ocupação do lote' });
  let escolhida = null, blocoAtual = null, busca = '', buscando = false, editando = false, edicao = null, salvoEm = '';
  const abertos = new Set();
  const porCnpj = new Map((extra?.empresas || []).map((e) => [e.CNPJ, e]));

  /** Imóveis e ocupantes do lote, com o que a conta cadastrou em primeiro lugar. */
  const modelo = () => {
    const salvo = cadastro?.de(chave) || null, r = salvo || { ...sugestao(extra), ...(ocupantes ? { ocupantes } : {}) }, empresas = extra?.empresas || [];
    const un = unidades.map((u) => ({ ...u, ocup: [] })), gerais = [], resp = [];
    const deFonte = new Set((salvo ? sugestao(extra).ocupantes || [] : []).map((o) => chaveTel(o.tel)).filter(Boolean)); // celular que só veio da Receita não é WhatsApp confirmado
    (r.ocupantes || []).forEach((o, pos) => {
      // empresa da Receita: pela ordem da sugestão ou, no que a conta gravou, pelo CNPJ guardado no ocupante
      const e = salvo ? porCnpj.get(o.cnpj) : extra ? empresas[pos] : null, cnpj = e?.CNPJ || o.cnpj || '', x = { ...o, email: e ? mail(e) : '', cnpj, pos, whats: o.whats ?? (salvo && o.zap && so(o.tel) ? (contatosAbertos() ? (deFonte.has(chaveTel(o.tel)) ? '' : o.tel) : undefined) : '') }; if (x.whats !== undefined) delete x.zap; // até a 1.107 era uma marca só (`zap`); com o cofre fechado não dá para comparar com a Receita, e ela fica como está
      if (salvo && e && !o.nome && !o.loja) { const c = ocupanteDaEmpresa(e); Object.assign(x, { loja: c.loja, nome: c.nome, tel: o.tel || c.tel }); }
      if (o.resp || (soMarca(o) && !t(o.un))) { resp.push(x); return; }
      const dona = (salvo && un.find((u) => mesma(u, o))) || un.find((u) => (cnpj && u.cnpjs.includes(cnpj)) || mesma(u, o));
      (dona ? dona.ocup : gerais).push(x);
    });
    const ehCond = salvo?.org ? salvo.org === 'condominio' : condominio || un.length > 5;
    if (salvo && ehCond) for (const o of gerais.filter((x) => lerUnidade(x.un).num !== null)) { // unidade que só existe no cadastro da conta
      const u = un.find((x) => mesma(x, o)) || un[un.push({ ...lerUnidade(o.un), insc: '', area: 0, cnpjs: [], ocup: [] }) - 1]; u.ocup.push(o); gerais.splice(gerais.indexOf(o), 1);
    }
    const fachada = ehCond && un.length > 4;
    if (fachada || salvo?.auto) { // o que a conta ainda não cadastrou continua vindo da Receita
      const jaEm = new Set([...un.flatMap((u) => u.ocup), ...gerais, ...resp].map((o) => o.cnpj).filter(Boolean));
      for (const e of empresas) { if (!e.CNPJ || jaEm.has(e.CNPJ)) continue; const u = un.find((x) => x.cnpjs.includes(e.CNPJ)), o = { ...ocupanteDaEmpresa(e), email: mail(e), cnpj: e.CNPJ };
        if (!u) gerais.push(o); else if (!(salvo?.ocupantes || []).some((x) => mesma(u, x))) u.ocup.push(o); }
    }
    // proprietário ou inquilino: só com prova; sem ela, "verificar"
    for (const u of [...un, { ocup: [...gerais, ...resp], insc: '' }]) for (const o of u.ocup) Object.assign(o, (({ vinc, prova }) => ({ vinc, _prova: prova || '' }))(vinculoComProva(o, { donos, insc: u.insc || o.insc || '', imoveis: unidades.length, empresa: porCnpj.get(o.cnpj) || null })));
    // quem responde pelo lote: o cadastrado; na falta, o morador da casa única ou a administração do condomínio
    const daCasa = (o) => (fachada ? !o.cnpj || /^condom/i.test(t(porCnpj.get(o.cnpj)?.['Descrição do CNAE'])) || /^(condom[ií]nio|cond\b|edif[ií]cio|associa[çc][ãa]o)/i.test(t(o.loja)) : !comercio(o) && un.length <= 1);
    if (!resp.some((o) => !soMarca(o))) for (const lista of [gerais, ...(!fachada && un.length === 1 ? [un[0].ocup] : [])]) for (const o of lista.filter(daCasa)) { resp.push(o); lista.splice(lista.indexOf(o), 1); }
    return { salvo, r, un, gerais, resp, fachada };
  };

  // ---------------------------------------------------------------- gravação
  const limpo = ({ email, pos, _prova, vinc, ...x }) => ({ ...x, vinc: _prova ? '' : vinc || '' }); // o vínculo por prova é recalculado, não gravado
  /** Registro da conta pronto para mudar e a posição dele que corresponde ao ocupante `o` (ou a um novo, com `inicio`). */
  const abrirRegistro = (o, u, inicio = null) => {
    const m = modelo(), usa = m.salvo || !m.fachada; // na maquete sem cadastro, as empresas da Receita não entram todas no registro
    const base = structuredClone(m.salvo || { auto: true, obs: '', uso: '', org: '', ocupantes: usa ? m.r.ocupantes || [] : [] }); base.ocupantes ||= [];
    if (!m.salvo && usa) base.ocupantes.forEach((x, i) => { const c = extra?.empresas?.[i]?.CNPJ; if (c) x.cnpj = c; });
    let alvo = o && usa && o.pos !== undefined ? base.ocupantes[o.pos] : null;
    if (!alvo) {
      // empresa que a Receita registra nesta unidade: as vizinhas de sala entram junto, para não sumirem
      const daqui = u && !u.geral ? m.un.find((x) => (u.insc ? x.insc === u.insc : x.nome === u.nome)) : null, lugar = daqui ? { un: daqui.nome, ...(daqui.insc ? { insc: daqui.insc } : {}) } : {};
      for (const x of daqui ? daqui.ocup.filter((y) => y.pos === undefined || !usa) : []) { const c = { ...limpo(x), ...lugar }; base.ocupantes.push(c); if (o && x.cnpj && x.cnpj === o.cnpj) alvo = c; }
      if (!alvo) { alvo = o ? { ...limpo(o), ...lugar } : { ...inicio, ...lugar }; base.ocupantes.push(alvo); }
    }
    return { m, base, alvo };
  };
  const gravarRegistro = async (m, base, secao) => {
    if (m.fachada) base.org ||= 'condominio';
    if (!base.uso && !sugestao(extra).uso && !/religios/i.test(finalidade)) { // lote ainda sem tipo: vem de quem o ocupa (moradores e comerciantes juntos = misto)
      const tipos = new Set(base.ocupantes.filter((o) => temDado(o) && !soMarca(o) && o.tipo).map((o) => o.tipo)); if (tipos.size) base.uso = tipos.size > 1 ? 'misto' : [...tipos][0];
    }
    const registro = { ...base, uso: base.uso || '', org: base.org || '', ci: String(ci || ''), endereco: extra?.endereco || '' };
    const p = cadastro.salvar(chave, registro);
    editando = false; edicao = null; salvoEm = secao; ver(); aoSalvar(registro); await p; if (!edicao && !editando) ver(); // mostra se já foi para o banco
  };
  /** Antes de sair da linha em edição (outra unidade, outro bloco, outra linha): guarda o que já foi escrito nela. */
  const guardarEdicao = async () => { if (edicao?.mudou) await edicao.salvar(); edicao = null; editando = false; salvoEm = ''; };
  /** Associado: marca a pessoa e acende a estrela do lote no mapa; outro clique apaga. */
  const associar = async (o, u) => {
    if (edicao?.mudou) { await guardarEdicao(); const m = modelo(), lista = u ? m.un.find((x) => (u.insc ? x.insc === u.insc : x.nome === u.nome))?.ocup || [] : m.resp; o = (o?.pos !== undefined && [...m.un.flatMap((x) => x.ocup), ...m.gerais, ...m.resp].find((x) => x.pos === o.pos)) || o || lista[0] || null; }
    const { m, base, alvo } = abrirRegistro(o, u, { tipo: u?.tipo === 'Sala' || u?.tipo === 'Loja' ? 'comercial' : 'residencial', un: '', nome: '', tel: '', whats: '', vinc: '', soEstrela: true, ...(u ? {} : { resp: true }) });
    if (alvo.assoc) { delete alvo.assoc; if (soMarca(alvo) && !alvo.vinc) base.ocupantes.splice(base.ocupantes.indexOf(alvo), 1); } else alvo.assoc = true;
    const ligado = !!alvo.assoc; gravarRegistro(m, base, ''); caixa.querySelector(`.pl-assoc[aria-pressed=${ligado}]`)?.focus({ preventScroll: true });
  };
  const botaoAssociado = (o, u = null) => (cadastro ? el('button', { class: 'pl-assoc', type: 'button', 'aria-pressed': String(!!o?.assoc), title: o?.assoc ? 'Retirar a marca de associado' : 'Marcar como associado', onclick: () => associar(o, u) }, icone('estrela'), 'Associado') : null);

  // ---------------------------------------------------------------- texto da ficha
  const linhaTexto = (v, classe = '') => (t(v) ? el('p', { class: classe }, v) : null);
  /** Telefones do ocupante e da empresa dele, um por linha: primeiro o WhatsApp informado, depois os demais, sem repetir número. */
  const fones = (o) => {
    const e = (contatosAbertos() && porCnpj.get(o.cnpj)) || {}, zaps = [o.whats, ...itens(e.WhatsApp), ...itens(e['Site e redes']).map(doLinkZap)].filter((v) => so(v)), certos = new Set(zaps.map(chaveTel)), vistos = new Set();
    const nos = [...zaps, o.tel, ...itens(e.Telefone)].filter((v) => so(v) && !vistos.has(chaveTel(v)) && vistos.add(chaveTel(v))).map((v) => linhaTelefone(v, certos.has(chaveTel(v))));
    return nos.length ? el('div', { class: 'pl-fones' }, nos) : null;
  };
  /** Os e-mails, o site e as redes da empresa (Receita e páginas públicas dela). */
  const maisContatos = (o, classe = '', outro = null) => { const e = contatosAbertos() && porCnpj.get(o.cnpj), rs = e ? itens(e['Site e redes']).filter((u) => !doLinkZap(u)).map(linkRede).filter(Boolean) : [];
    if (outro) rs.push(outro);
    return [...itens(o.email).map((m) => linkMail(m, classe)), rs.length ? el('div', { class: 'pl-redes' }, rs) : null].filter(Boolean); };
  const marcas = (o, tipo, u, comEstrela = true) => el('div', { class: 'pl-marcas' }, tipo ? marca(tipo, rotulo(PERFIS, tipo)) : null, o.vinc === 'sindico' ? el('span', { class: 'pl-marca' }, 'Síndico') : o.vinc ? marca(o.vinc, nomeVinculo(o.vinc)) : marca('verificar', 'verificar'), comEstrela ? botaoAssociado(o, u) : null);
  const pessoa = (o, u) => [el('strong', { class: 'pl-nome' }, o.nome || o.loja || 'Nome não informado'),
    o.cnpj ? linhaTexto('Administração do condomínio') : marcas(o, o.tipo || (o.resp ? '' : 'residencial'), u), linhaTexto(o._prova && o._prova[0].toUpperCase() + o._prova.slice(1), 'pl-sub'),
    o.cnpj ? linhaTexto(`CNPJ ${o.cnpj}`, 'pl-sub') : null, linhaTexto(o.obs, 'pl-sub'), fones(o), ...maisContatos(o, 'pl-sub'), o.cnpj ? botaoAssociado(o, u) : null];
  const dados = (pares, classe = '') => { const com = pares.filter(([, v]) => v instanceof Node || t(v)); return com.length ? el('dl', { class: `pl-dados ${classe}` }, com.map(([k, v]) => el('div', {}, el('dt', {}, k), el('dd', {}, v)))) : null; };
  /** Busca da empresa no Google Maps pelo nome e endereço: endereço público, sem chave nem custo; o telefone é lido lá, nada é gravado. */
  const noGoogle = (o, e) => { const n = o.loja || t(e['Nome fantasia']) || t(e['Razão social']), onde = t(e['Endereço na Receita']);
    return n && onde ? el('a', { class: 'pl-rede', href: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([n, onde, t(e.Bairro), 'Goiânia'].filter(Boolean).join(', '))}`, target: '_blank', rel: 'noopener' }, 'Ver no Google Maps') : null; };
  /** Empresa: nome fantasia, CNPJ, área, administrador e contato; o resto fica em "Mais informações", que abre e fecha. */
  const empresa = (o, u) => {
    const e = porCnpj.get(o.cnpj) || {}, titulo = o.loja || o.nome || 'Nome não informado', razao = t(e['Razão social']), igual = (a, b) => semAcento(a) === semAcento(b);
    const socios = (contatosAbertos() ? t(e['Sócios (Receita Federal)']) : '').split(/;\s*/).filter(Boolean).map((s) => ({ nome: semDoc(s.replace(/\s*\(.*$/, '')), manda: /Administrador|Titular|Presidente|Diretor/i.test(s), texto: s }));
    const quem = socios.filter((s) => s.manda).map((s) => s.nome); if (o.nome && !quem.some((x) => igual(x, o.nome))) quem.unshift(o.nome); // o nome que a conta cadastrou vem primeiro
    const chaveMais = `mais:${o.cnpj || `${u?.insc || u?.nome || ''}:${titulo}`}`, aberto = abertos.has(chaveMais), quadroSocios = quem.length > 3 || socios.some((s) => !s.manda) ? socios.map((s) => s.texto) : [];
    const contatos = [fones(o), ...maisContatos(o, '', noGoogle(o, e))].filter(Boolean);
    const mais = dados([['Razão social', igual(razao, titulo) ? '' : razao], ['Atividade', e['Descrição do CNAE']], ['Sócios', quadroSocios.length ? el('span', {}, quadroSocios.map((s) => el('span', { class: 'pl-item' }, s))) : ''],
      ['Abertura', e['Início da atividade']], ['Porte', e.Porte], ['Tipo', e['Matriz/filial']], ['Vínculo', el('span', {}, marcas(o, o.tipo === 'misto' ? 'misto' : '', null, false), linhaTexto(o._prova && o._prova[0].toUpperCase() + o._prova.slice(1), 'pl-sub'))], ['Observações', o.obs]], 'mais');
    mais.hidden = !aberto;
    const b = el('button', { class: 'pl-acao', type: 'button', 'aria-expanded': String(aberto), onclick: () => { mais.hidden = !mais.hidden; abertos[mais.hidden ? 'delete' : 'add'](chaveMais); b.setAttribute('aria-expanded', String(!mais.hidden)); b.textContent = mais.hidden ? 'Mais informações' : 'Ocultar'; } }, aberto ? 'Ocultar' : 'Mais informações');
    return [el('strong', { class: 'pl-nome' }, titulo), dados([['CNPJ', o.cnpj], ['Área', [...new Set([o.area || t(e['Área do comércio']), o.sub].filter(Boolean))].join(' · ')],
      [quem.length > 1 ? 'Administra\u00addores' : 'Administrador', quem.slice(0, 3).length ? el('span', {}, quem.slice(0, 3).map((x) => el('span', { class: 'pl-item' }, x))) : ''], ['Contato', contatos.length ? el('span', {}, contatos) : '']]), mais, el('div', { class: 'pl-linha' }, b, botaoAssociado(o, u))];
  };
  const semCadastro = (o, u, abrir) => [el('p', { class: 'pl-nada' }, 'Sem cadastro'), cadastro || notas.morador ? acaoTexto('Cadastrar', abrir) : null, botaoAssociado(o, u)];

  // proprietários no cadastro da Prefeitura (com o cofre), um por nome
  const gruposDeDonos = (lista) => { const g = new Map(); for (const d of lista) { const k = semAcento(t(d.PROPRIETAR)).toUpperCase(); if (k) g.set(k, [...(g.get(k) || []), d]); } return [...g.values()]; };
  const mesmoNome = (o, g) => !!t(o.nome) && semAcento(t(o.nome)).toUpperCase() === semAcento(t(g[0].PROPRIETAR)).toUpperCase(); // só esse proprietário deixa de repetir o nome
  const dono = (g, { semNome = false } = {}) => { const d = g[0]; return [semNome ? null : el('strong', { class: 'pl-nome' }, d.PROPRIETAR), semNome ? null : el('div', { class: 'pl-marcas' }, marca('proprietario', 'Proprietário')),
    t(d.CPF_CNPJ) ? linhaTexto(`CPF/CNPJ ${d.CPF_CNPJ}`, 'pl-sub') : null, t(d.RG) ? linhaTexto(`RG ${d.RG}`, 'pl-sub') : null, g.length > 1 ? linhaTexto(`${fmtNum(g.length)} inscrições de IPTU`, 'pl-sub') : null, fones({ tel: d.TELEFONE })]; };

  /** Uma linha da ficha: assunto à esquerda, dado à direita. `alvo` abre a edição dela. */
  const secao = (k, rot, sub, conteudo, alvo = null) => {
    const emEdicao = edicao?.k === k;
    return el('section', { class: `pl-sec${emEdicao ? ' editando' : ''}`, dataset: { sec: k }, tabindex: '-1' },
      el('h3', {}, rot, sub ? el('b', {}, sub) : null, editando && alvo && !emEdicao ? acaoTexto('Editar', () => abrirEdicao({ k, ...alvo }), 'pl-ed') : null),
      el('div', { class: 'pl-corpo' }, ...(emEdicao ? [formulario(edicao)] : [conteudo].flat(Infinity)), salvoEm === k ? el('p', { class: 'pl-ok', role: 'status' }, '✓ Salvo') : null));
  };
  const comLimite = (k, lista, max, fazer, nomeMais = 'Mostrar mais') => { const todos = abertos.has(k) || lista.length <= max + 1, nos = (todos ? lista : lista.slice(0, max)).map(fazer);
    return todos ? nos : [...nos, el('section', { class: 'pl-sec so' }, el('h3', {}), el('div', { class: 'pl-corpo' }, acaoTexto(`${nomeMais} ${fmtNum(lista.length - max)}`, () => { abertos.add(k); ver(); })))]; };
  const curtoDe = (v) => t(v).replace(/^Apartamento\b/i, 'Apto');
  const chaveDe = (o, i = 0) => (o.pos !== undefined ? `o${o.pos}` : o.cnpj ? `c${o.cnpj}` : `n${i}`);
  const secaoDe = (o, u, i) => { const com = comercio(o), local = curtoDe(u?.nome || o.un);
    return secao(chaveDe(o, i), com ? 'Empresa' : 'Morador', local, com ? empresa(o, u) : pessoa(o, u), cadastro ? { o, u } : null); };

  // ---------------------------------------------------------------- maquete das unidades (condomínio com mais de 4)
  const maquete = ({ un }) => {
    const casas = un.every((u) => u.tipo === 'Casa'), porBloco = new Map(); for (const u of un) porBloco.set(u.bloco, [...(porBloco.get(u.bloco) || []), u]);
    const separa = [...porBloco].filter(([b, l]) => b && l.length > 2).length > 1; // blocos ou torres: um prédio por vez
    const nomesB = separa ? [...porBloco.keys()].sort((a, b) => (a === '') - (b === '') || a.localeCompare(b, 'pt-BR', { numeric: true })) : [''];
    if (!nomesB.includes(blocoAtual)) blocoAtual = nomesB[0];
    const doBloco = separa ? porBloco.get(blocoAtual) : un, sel = achada(un), porAndar = Math.max(0, ...linhasDaFachada(doBloco).filter((l) => l.andar !== null).map((l) => l.un.length));
    const linhas = linhasDaFachada(doBloco, Math.max(5, Math.min(porAndar, 10))), maior = Math.max(...linhas.map((l) => l.un.length)), curto = maior > 8;
    const texto = (u) => semAcento([u.nome, u.rot, ...u.ocup.flatMap((o) => [o.nome, o.loja, o.area, o.sub])].filter(Boolean).join(' '));
    const predio = el('div', { class: `pl-predio${casas ? ' casas' : ''}${maior > 12 ? ' largo' : ''}`, style: `--largura:${maior > 12 ? `${34 + maior * 27}px` : '100%'}` }), janelas = [];
    for (const l of linhas) predio.append(el('div', { class: `pl-andar${linhas[0].rot || linhas.at(-1).rot ? '' : ' sem-rotulo'}` }, el('span', { class: 'pl-nivel', title: l.rot === 's/a' ? 'Sem andar no cadastro' : null }, l.rot), l.un.map((u) => {
      const b = el('button', { type: 'button', class: `pl-janela${cadastrada(u) ? ' com' : ''}`, 'aria-pressed': String(u === sel), 'aria-label': `${u.nome}: ${cadastrada(u) ? nomeDe(u.ocup[0]) : 'sem cadastro'}`, title: u.nome,
        onclick: async () => { await guardarEdicao(); escolhida = u === sel ? null : u; ver(); caixa.querySelector('.pl-janela[aria-pressed=true]')?.focus({ preventScroll: true }); } },
      curto && u.andar !== null ? u.rot.replace(/^\d*(\d\d\D*\d*)$/, '$1') : u.rot);
      janelas.push([b, texto(u)]); return b;
    })));
    const conta = el('span', { role: 'status' }), filtrar = () => { const q = semAcento(busca); for (const [b, tx] of janelas) b.classList.toggle('apagada', !!q && !tx.includes(q)); const n = q ? un.filter((u) => texto(u).includes(q)).length : 0; conta.textContent = q ? plural(n, 'encontrada', 'encontradas') : ''; };
    const campo = buscando ? el('input', { type: 'search', placeholder: 'Número ou nome', 'aria-label': 'Buscar unidade ou nome', value: busca, autocomplete: 'off', oninput: (e) => { busca = e.target.value; filtrar(); },
      onkeydown: (e) => { const u = e.key === 'Enter' && busca && un.find((x) => texto(x).includes(semAcento(busca))); if (e.key === 'Escape' || u) { const ir = () => { if (u) { if (separa) blocoAtual = u.bloco; escolhida = u; } buscando = false; busca = ''; ver(); caixa.querySelector('.pl-janela[aria-pressed=true]')?.scrollIntoView({ block: 'nearest' }); }; if (edicao?.mudou) guardarEdicao().then(ir); else ir(); } } }) : null;
    const torre = un.some((u) => u.torre), rola = linhas.length > 12 || maior > 12;
    const no = el('div', { class: 'pl-cena' },
      separa ? el('div', { class: 'pl-blocos', role: 'group', 'aria-label': 'Blocos do condomínio' }, nomesB.map((b) => el('button', { type: 'button', 'aria-pressed': String(b === blocoAtual), onclick: async () => { await guardarEdicao(); blocoAtual = b; escolhida = null; ver(); } }, b ? `${torre ? 'Torre' : 'Bloco'} ${b}` : 'Sem bloco'))) : null,
      el('div', { class: 'pl-rola', style: `--topo:${cor}`, tabindex: rola ? '0' : null, role: 'group', 'aria-label': 'Unidades do condomínio' }, predio),
      un.length > 20 ? el('div', { class: 'pl-busca' }, campo || acaoTexto('Buscar unidade ou nome', () => { buscando = true; ver(); caixa.querySelector('.pl-busca input').focus(); }), conta) : null);
    filtrar(); return no;
  };
  const cadastrada = (u) => u.ocup.some((o) => !soMarca(o));
  const nomeDe = (o) => (comercio(o) ? o.loja || o.nome : o.nome || o.loja) || 'Nome não informado';
  const achada = (un) => (escolhida && un.find((u) => u === escolhida || (u.insc ? u.insc === escolhida.insc : u.nome === escolhida.nome))) || null;
  const papelDe = (u) => [u.andar !== null ? `${u.andar}º andar` : '', u.area ? `${fmtNum(Math.round(u.area))} m²` : '', u.insc && `IPTU ${u.insc}`].filter(Boolean).join(' · ');

  // ---------------------------------------------------------------- a ficha
  const ver = () => {
    const m = modelo(), nos = [], novaDe = (extraN = {}) => ({ papel: 'ocupante', u: m.fachada ? achada(m.un) : null, ...extraN });
    const rolagem = [caixa.parentElement, caixa.querySelector('.pl-rola')].map((x) => [x?.scrollTop || 0, x?.scrollLeft || 0]), bloco0 = ver.bloco;
    caixa.textContent = ''; caixa.dataset.modo = m.fachada ? 'fachada' : 'quadra'; caixa.classList.toggle('editando', editando);
    if (editando && (cadastro || notas.tipo)) nos.push(secao('tipo', 'Tipo do lote', '', el('p', {}, tipoDoLote(finalidadeDe(m.salvo) || notas.tipo?.valor() || finalidade)), { papel: 'tipo' }));
    // unidade escolhida na maquete
    if (m.fachada) {
      nos.push(maquete(m)); const u = achada(m.un);
      if (u) {
        const ds = gruposDeDonos(donos.filter((d) => u.insc && so(d.INSCRICAO) === so(u.insc))), pe = linhaTexto(papelDe(u), 'pl-sub');
        if (!u.ocup.length) nos.push(secao('unidade', curtoDe(u.nome), '', [semCadastro(null, u, () => abrirEdicao({ k: 'unidade', papel: 'ocupante', u })), pe], { papel: 'ocupante', u }));
        u.ocup.forEach((o, i) => nos.push(secao(chaveDe(o, i), comercio(o) ? 'Empresa' : 'Morador', curtoDe(u.nome), [soMarca(o) ? semCadastro(o, u, () => abrirEdicao({ k: chaveDe(o, i), o, u })) : comercio(o) ? empresa(o, u) : pessoa(o, u), i ? null : pe], cadastro ? { o, u } : null)));
        ds.forEach((g, i) => nos.push(secao(`dono-u${i}`, 'Proprietário', curtoDe(u.nome), dono(g, { semNome: u.ocup.some((o) => mesmoNome(o, g)) }), aoSalvarDono ? { papel: 'dono', g } : null)));
      }
    }
    // responsável pelo lote: o cadastrado e o proprietário na Prefeitura
    const gente = m.resp.filter((o) => !soMarca(o)), so1 = m.resp.find(soMarca) || null, ds = m.fachada && donos.length > 1 ? [] : gruposDeDonos(donos), alvoDono = (g) => ({ papel: 'dono', g });
    if (gente.length) gente.forEach((o, i) => nos.push(secao(i ? chaveDe(o, i) : 'resp', 'Responsável pelo lote', '', pessoa(o, null), cadastro ? { o, papel: 'resp' } : null)));
    const iguais = (g) => gente.some((o) => mesmoNome(o, g));
    const abrirResp = () => (cadastro ? abrirEdicao({ k: 'resp', papel: 'resp', o: so1 }) : abrirEdicao({ k: 'nota-morador', papel: 'nota', nota: notas.morador }));
    if (!gente.length && (!ds.length || edicao?.k === 'resp')) nos.push(secao('resp', 'Responsável pelo lote', '', semCadastro(so1, null, abrirResp), cadastro ? { papel: 'resp', o: so1 } : null));
    nos.push(...comLimite('donos', ds, 4, (g, i) => secao(`dono${i}`, gente.length ? 'Proprietário' : 'Responsável pelo lote', '', [dono(g, { semNome: iguais(g) }), !gente.length && !i ? botaoAssociado(so1, null) : null], aoSalvarDono ? alvoDono(g) : null), 'Mostrar mais proprietários:'));
    if (editando && !gente.length && ds.length && cadastro && edicao?.k !== 'resp') nos.push(secao('resp', 'Outro responsável', '', acaoTexto('Cadastrar', abrirResp)));
    const jaVistos = semAcento([...gente, ...m.gerais, ...m.un.flatMap((u) => u.ocup)].flatMap((o) => [o.nome, o.loja, so(o.tel), fmtTel(o.tel), so(o.whats), fmtTel(o.whats)]).join('|')).toUpperCase(), doLev = levantados.flatMap((v) => t(v).split(/\s+\/\s+|;\s*/)).filter((v) => v && !jaVistos.includes(semAcento(v).toUpperCase()) && !(so(v).length > 7 && jaVistos.includes(so(v))));
    if (doLev.length) nos.push(secao('lev', 'Contatos do levantamento', '', [...new Set(doLev)].map((v) => el('p', {}, ehTel(v) ? fone1(v) : v))));
    // empresas e serviços com página pública neste endereço, sem CNPJ correspondente no lote
    const doLugar = t(locais).split('\n').filter(Boolean).map((l) => l.split(' · '));
    nos.push(...comLimite('locais', doLugar, 3, ([n, ...xs], i) => secao(`local${i}`, i ? '' : 'Outros contatos no endereço', '', [el('strong', { class: 'pl-nome' }, n), xs.some(ehTel) ? el('div', { class: 'pl-fones' }, xs.filter(ehTel).map(fone1)) : null, ...xs.filter((x) => !ehTel(x) && !/^https?:/.test(x)).map((x) => (x.includes('@') ? linkMail(x) : el('span', {}, x))), el('div', { class: 'pl-redes' }, xs.filter((x) => /^https?:/.test(x)).map(linkRede).filter(Boolean))]), 'Mostrar mais contatos:'));
    // imóveis e empresas
    if (!m.fachada) {
      const linhas = [...m.un.flatMap((u) => u.ocup.map((o) => [o, u])), ...m.gerais.map((o) => [o, null])], vagas = m.un.length > 1 ? m.un.filter((u) => !u.ocup.length) : [];
      nos.push(...comLimite('ocupantes', linhas, 6, ([o, u], i) => secaoDe(o, u, i)));
      if (edicao?.vaga) nos.push(secao(edicao.k, edicao.u.nome, '', null));
      if (vagas.length) nos.push(el('section', { class: 'pl-sec', dataset: { sec: 'vagas' } }, el('h3', {}, 'Imóveis sem cadastro'), el('div', { class: 'pl-corpo pl-lista' }, vagas.slice(0, abertos.has('vagas') ? undefined : 12).map((u) => (cadastro ? acaoTexto(u.nome, () => abrirEdicao({ k: `u${u.insc || u.nome}`, papel: 'ocupante', u, vaga: true })) : el('span', {}, u.nome))),
        vagas.length > 12 && !abertos.has('vagas') ? acaoTexto(`e mais ${vagas.length - 12}`, () => { abertos.add('vagas'); ver(); }) : null)));
    } else nos.push(...comLimite('ocupantes', m.gerais, 3, (o, i) => secaoDe(o, null, i), 'Mostrar mais empresas sem unidade:'));
    if (edicao?.k === 'novo') nos.push(secao('novo', edicao.tipo === 'comercial' ? 'Nova empresa' : 'Novo morador', edicao.u?.nome || '', null));
    else if (editando && cadastro) nos.push(el('section', { class: 'pl-sec so' }, el('h3', {}, 'Incluir'), el('div', { class: 'pl-corpo pl-lista' }, acaoTexto('+ Morador', () => abrirEdicao({ k: 'novo', tipo: 'residencial', ...novaDe() })), acaoTexto('+ Empresa', () => abrirEdicao({ k: 'novo', tipo: 'comercial', ...novaDe() })))));
    for (const [k, rot] of [['morador', 'Anotações'], ['empresa', 'Anotações da empresa']]) { const x = notas[k]; if (x && (x.valor() || edicao?.k === `nota-${k}` || (editando && !cadastro))) nos.push(secao(`nota-${k}`, rot, '', el('p', { class: 'pl-nota' }, x.valor()), { papel: 'nota', nota: x })); }
    if (t(m.r.obs)) nos.push(secao('obs', 'Observações', '', el('p', { class: 'pl-nota' }, m.r.obs), { papel: 'tipo' }));
    if (m.salvo?.em) nos.push(el('section', { class: 'pl-sec so' }, el('h3', {}, 'Cadastro da conta'), el('div', { class: 'pl-corpo' }, el('p', { class: 'pl-sub cl-rodape' }, `Atualizado em ${new Date(m.salvo.em).toLocaleDateString('pt-BR')}. ${cadastro.situacaoDe?.(chave) || ''}`))));
    caixa.append(...nos.flat()); ver.bloco = blocoAtual;
    [caixa.parentElement, bloco0 === blocoAtual ? caixa.querySelector('.pl-rola') : null].forEach((x, i) => { if (x) { x.scrollTop = rolagem[i][0]; x.scrollLeft = rolagem[i][1]; } });
    if (salvoEm) { const q = caixa.querySelector('.pl-ok'); clearTimeout(ver.t); ver.t = setTimeout(() => { salvoEm = ''; caixa.querySelector('.pl-ok')?.remove(); }, 6000); const s = q?.closest('.pl-sec'); s?.focus({ preventScroll: true }); s?.scrollIntoView({ block: 'nearest' }); }
  };

  // ---------------------------------------------------------------- edição: a caixa aparece na própria linha
  const abrirEdicao = async (alvo) => {
    await guardarEdicao();
    const { o, u, papel } = alvo, com = alvo.tipo === 'comercial' || ['Sala', 'Loja'].includes(u?.tipo);
    editando = true; salvoEm = ''; edicao = { ...alvo, d: papel === 'tipo' ? null : o ? { ...structuredClone(limpo(o)), vinc: o.vinc || '' } : { tipo: papel === 'resp' ? '' : com ? 'comercial' : 'residencial', un: u?.nome || '', nome: '', tel: '', whats: '', vinc: '' } };
    if (papel === 'resp' && o && soMarca(o)) edicao.d.tipo = '';
    ver(); const f = caixa.querySelector('.pl-form'); f?.closest('.pl-sec').scrollIntoView({ block: 'nearest' }); f?.querySelector('input:not([type=checkbox]),textarea,select')?.focus({ preventScroll: true });
  };
  const botoes = (titulo, lista, o, k, { livre = false, muda = null } = {}) => {
    const g = el('div', { class: 'pl-opcoes', role: 'group', 'aria-label': titulo, style: `--n:${Math.min(lista.length, 2)}` }), pintar = () => [...g.children].forEach((b) => b.setAttribute('aria-pressed', String((o[k] || '') === b.dataset.valor)));
    g.append(...lista.map(([v, tx]) => el('button', { type: 'button', dataset: { valor: v, campo: k }, onclick: () => { o[k] = livre && o[k] === v ? '' : v; edicao.mudou = true; pintar(); muda?.(); } }, COR_CADASTRO[v] ? el('i', { style: `background:${COR_CADASTRO[v]};color:${textoSobre(COR_CADASTRO[v])}` }, icone(v)) : null, tx)));
    pintar(); return el('div', { class: 'pl-grupo' }, el('span', {}, titulo), g);
  };
  const formulario = (ed) => {
    if (ed.form) return ed.form; // a ficha foi refeita com a edição aberta: o que já foi escrito continua
    const f = (ed.form = el('div', { class: 'pl-form', oninput: () => { ed.mudou = true; } })), d = ed.d;
    const texto = (o, k, rot, at = {}) => el('label', { class: 'cl-campo' }, el('span', {}, rot), el('input', { class: 'campo', value: o[k] || '', oninput: (e) => { o[k] = e.target.value; }, ...at }));
    const escolha = (o, k, rot, ops, muda) => el('label', { class: 'cl-campo' }, el('span', {}, rot), el('select', { class: 'campo', onchange: (e) => { o[k] = e.target.value; ed.mudou = true; muda?.(); } }, ops.map(([v, tx]) => el('option', { value: v, selected: (o[k] || '') === v }, tx))));
    const fim = (remover = null) => el('div', { class: 'pl-fim' }, el('button', { class: 'botao destaque', type: 'button', onclick: () => ed.salvar() }, 'Salvar'), acaoTexto('Cancelar', () => { edicao = null; editando = false; ver(); }), remover ? acaoTexto('Remover', remover, 'pl-remover') : null);
    const fechar = (k) => { edicao = null; editando = false; salvoEm = k; ver(); };
    if (ed.papel === 'nota') {
      const v = { x: ed.nota.valor() }; ed.salvar = async () => { await ed.nota.salvar(v.x.trim()); fechar(ed.k); };
      f.append(el('textarea', { class: 'campo area', rows: 5, 'aria-label': 'Anotações', oninput: (e) => { v.x = e.target.value; } }, v.x), fim()); return f;
    }
    if (ed.papel === 'dono') {
      const v = Object.fromEntries(['PROPRIETAR', 'CPF_CNPJ', 'RG', 'TELEFONE'].map((c) => [c, t(ed.g[0][c])])); ed.salvar = async () => { aoSalvarDono(ed.g, v); fechar(ed.k); };
      f.append(texto(v, 'PROPRIETAR', 'Nome'), texto(v, 'CPF_CNPJ', 'CPF/CNPJ'), texto(v, 'RG', 'RG'), texto(v, 'TELEFONE', 'Telefone', { type: 'tel', inputmode: 'tel' }), fim()); return f;
    }
    if (ed.papel === 'tipo') {
      if (!cadastro) { const v = { x: notas.tipo.valor() }; ed.salvar = async () => { await notas.tipo.salvar(v.x); fechar(ed.k); }; f.append(escolha(v, 'x', 'Tipo (cor do lote no mapa)', [['', 'Não identificado'], ...notas.tipo.opcoes.map((x) => [x, tipoDoLote(x)])]), fim()); return f; }
      const m = modelo(), sg = sugestao(extra), v = { uso: m.salvo?.uso === 'abandonado' ? 'vago' : m.salvo?.uso || sg.uso, org: m.salvo?.org || sg.org || (m.fachada ? 'condominio' : ''), obs: m.r.obs || '' };
      ed.salvar = async () => { const { base } = abrirRegistro(m.resp[0] || null, null, {}); base.ocupantes = base.ocupantes.filter((o) => temDado(o) || o.un || o.resp); delete base.auto; Object.assign(base, v, { obs: v.obs.trim() }); await gravarRegistro(m, base, 'tipo'); };
      f.append(botoes('Tipo do lote', USOS, v, 'uso', { livre: true }), botoes('Organização', ORGS, v, 'org', { livre: true }), texto(v, 'obs', 'Observações do lote'), fim()); return f;
    }
    // pessoa ou empresa
    const resp = ed.papel === 'resp', cond = modelo().fachada;
    ed.salvar = async () => {
      const { m, base, alvo } = abrirRegistro(ed.o || null, ed.u || null, {}), novo = Object.fromEntries(Object.entries(d).filter(([k]) => !k.startsWith('_')).map(([k, v]) => [k, typeof v === 'string' ? v.trim() : v]));
      const original = ed.o && ed.o._prova && novo.vinc === ed.o.vinc ? '' : novo.vinc; // o que veio por prova não vira informação da conta
      const adiar = novo.zap && !so(novo.whats) && so(novo.tel) === so(ed.o?.tel); if (!adiar) delete novo.zap; // marca antiga ainda sem conferência
      const insc = ed.u ? alvo.insc : undefined; for (const k of Object.keys(alvo)) delete alvo[k];
      Object.assign(alvo, novo, { tel: so(novo.tel), whats: so(novo.whats), vinc: original }, adiar ? { whats: undefined } : {}, resp ? { resp: true } : {}, insc && { insc }); if (!soMarca(alvo)) delete alvo.soEstrela;
      if (!temDado(alvo) && !alvo.un) base.ocupantes.splice(base.ocupantes.indexOf(alvo), 1);
      const i = base.ocupantes.indexOf(alvo); await gravarRegistro(m, base, resp ? 'resp' : `o${i}`);
    };
    const remover = ed.o && !soMarca(ed.o) ? () => { const { m, base, alvo } = abrirRegistro(ed.o, ed.u || null); base.ocupantes.splice(base.ocupantes.indexOf(alvo), 1); delete base.auto; gravarRegistro(m, base, ''); } : null;
    const montar = () => {
      const com = comercio(d) && !resp, campos = {};
      const numero = (k, rot, dica) => { // telefone e WhatsApp: dois números, que podem ser o mesmo
        const aviso = el('small', { class: 'pl-aviso', role: 'status' }), i = (campos[k] = el('input', { class: 'campo', type: 'tel', inputmode: 'tel', placeholder: dica, value: d[k] ? fmtTel(d[k]) : '', oninput: (e) => { d[k] = e.target.value; aviso.textContent = ''; repetir(); },
          onchange: () => { aviso.textContent = so(d[k]) && !telCompleto(d[k]) ? 'Número incompleto: confira o DDD e os dígitos.' : ''; } }));
        return el('label', { class: 'cl-campo' }, el('span', {}, rot), i, aviso);
      };
      const mesmo = acaoTexto('Usar o mesmo número do telefone', () => { d.whats = d.tel; campos.whats.value = fmtTel(d.tel); campos.whats.dispatchEvent(new Event('change')); ed.mudou = true; repetir(); campos.whats.focus(); });
      const repetir = () => { mesmo.hidden = !telCompleto(d.tel) || chaveTel(d.tel) === chaveTel(d.whats); };
      f.replaceChildren(...[com ? texto(d, 'loja', 'Nome do estabelecimento') : null,
        texto(d, 'nome', resp ? 'Nome' : com ? (d.tipo === 'misto' ? 'Nome do morador ou responsável' : 'Nome do responsável') : 'Nome do morador'),
        numero('tel', com ? 'Telefone da empresa' : 'Telefone', '(62) 3000-0000'), numero('whats', com ? 'WhatsApp da empresa' : 'WhatsApp', '(62) 90000-0000'), mesmo,
        botoes(resp ? 'O responsável é' : 'O ocupante é', resp && cond ? [...VINCULOS, SINDICO] : VINCULOS, d, 'vinc', { livre: true }),
        botoes('Ocupa como', PERFIS, d, 'tipo', { livre: resp, muda: montar }),
        com ? escolha(d, 'area', 'Área de atuação', [['', 'Escolher…'], ...Object.keys(AREAS_COMERCIO).map((a) => [a, a])], () => { d.sub = ''; montar(); }) : null,
        com ? ((AREAS_COMERCIO[d.area] || []).length ? escolha(d, 'sub', 'Subárea', [['', 'Escolher…'], ...AREAS_COMERCIO[d.area].map((a) => [a, a]), ...(d.sub && !AREAS_COMERCIO[d.area].includes(d.sub) ? [[d.sub, d.sub]] : [])]) : texto(d, 'sub', 'Subárea')) : null,
        ed.u || resp ? null : texto(d, 'un', 'Unidade', { placeholder: 'Casa 2, Sala 101…', oninput: (e) => { d.un = e.target.value; delete d.insc; } }),
        texto(d, 'obs', 'Observações'), fim(remover)].filter(Boolean));
      repetir();
    };
    montar(); return f;
  };

  /** Botão Editar: abre a linha da unidade escolhida ou a do responsável; as demais ganham "Editar". */
  caixa.editar = (u = null) => {
    const m = modelo(); if (u) escolhida = u;
    if (!cadastro) { if (notas.tipo) abrirEdicao({ k: 'tipo', papel: 'tipo' }); return; }
    const alvo = u && !m.fachada ? m.un.find((x) => (u.insc ? x.insc === u.insc : x.nome === u.nome)) : m.fachada ? achada(m.un) : null;
    if (alvo) { const o = alvo.ocup[0]; abrirEdicao(o ? { k: chaveDe(o), o, u: alvo } : { k: m.fachada ? 'unidade' : `u${alvo.insc || alvo.nome}`, papel: 'ocupante', u: alvo, vaga: !m.fachada }); return; }
    const o = m.resp.find((x) => !soMarca(x)) || m.resp[0] || null; abrirEdicao({ k: 'resp', papel: 'resp', o });
  };
  caixa.finalidade = () => finalidadeDe(cadastro?.de(chave));
  /** "2 ocupantes", "3 casas · 1 ocupante", "32 apartamentos · 8 cadastrados". */
  caixa.resumo = () => {
    const m = modelo(), tipos = new Map(); for (const u of m.un) tipos.set(u.tipo, (tipos.get(u.tipo) || 0) + 1);
    const casas = m.un.length > 1 ? [...tipos].sort((a, b) => b[1] - a[1]).map(([k, n]) => [n, n === 1 ? (k || 'Unidade').toLowerCase() : PLURAL[k] || (tipos.size > 1 ? 'outras unidades' : 'imóveis')]) : [];
    if (m.fachada) { const c = m.un.filter(cadastrada).length; return c ? [...casas, [c, 'com cadastro']] : casas; }
    const n = [...m.un.flatMap((u) => u.ocup), ...m.gerais, ...m.resp.filter((o) => !soMarca(o) && (!o.resp || o.tipo))].length;
    return n || casas.length ? [...casas, [n, n === 1 ? 'ocupante' : 'ocupantes']] : [];
  };
  ver();
  return caixa;
}

/** R$ 1.153.727. */
export const reais = (v) => (v > 0 ? `R$\u00a0${fmtNum(Math.round(v))}` : '');

/** Cadastro imobiliário: tudo o que é do imóvel, em pares, numa linha só da ficha. Devolve { no, corpo, por(rótulo, valor) }. */
export function cadastroImobiliario(pares) {
  const dl = el('dl', { class: 'pl-pares' }), corpo = el('div', { class: 'pl-corpo' }, dl), feitos = new Map();
  const par = (k, v) => { const dd = el('dd', {}, v), no = el('div', { class: typeof v === 'string' && v.length + k.length > 34 ? 'longo' : '' }, el('dt', {}, k), dd); feitos.set(k, no); return no; };
  const vale = (v) => v instanceof Node || (t(v) !== '' && t(v) !== '0');
  dl.append(...pares.filter(([, v]) => vale(v)).map(([k, v]) => par(k, v instanceof Node ? v : String(v))));
  return { no: el('section', { class: 'pl-sec pl-imobiliario', dataset: { sec: 'imobiliario' } }, el('h3', {}, 'Cadastro imobiliário'), corpo), corpo,
    por: (k, v) => { const antes = feitos.get(k); if (!vale(v)) return; const no = par(k, v); if (antes) antes.replaceWith(no); else dl.append(no); } };
}
/** Lista longa: mostra as primeiras e um texto que abre o resto. */
export function listaQueAbre(nos, max, texto) {
  const caixa = el('div', { class: 'pl-abre' }); if (nos.length <= max + (max ? 1 : 0)) { caixa.append(...nos); return caixa; }
  const b = acaoTexto(texto, () => { b.replaceWith(...nos.slice(max)); }); caixa.append(...nos.slice(0, max), b); return caixa;
}

/** Rodapé fixo: pedido de manutenção com o código e, embaixo, [ícone, rótulo, ação ou endereço]. */
export const rodape = (itens, manutencao = null) => el('div', { class: 'pl-rodape' }, manutencao, el('div', { class: 'pl-acoes' }, itens.filter((i) => i && i[2]).map(([ic, nome, acao]) => (typeof acao === 'string'
  ? el('a', { href: acao, target: '_blank', rel: 'noopener' }, icone(ic), nome) : el('button', { type: 'button', onclick: acao }, icone(ic), nome)))));
