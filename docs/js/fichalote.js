// Ficha do lote (1.28): a mesma para todos os lotes de Goiânia — clique comum e painel Associação.
//
// Desde a 1.104 é uma folha só, de cima para baixo, sem nada para abrir ("Ficha corrida", escolhida pelo titular):
//   1. tipo do lote, endereço (ou nome do condomínio) e quantidade de casas ou ocupantes;
//   2. em condomínio com mais de 4 unidades, a maquete; depois o responsável pelo lote e as empresas (painellote.js);
//   3. Cadastro imobiliário: classificação, inscrições de IPTU, numeração predial, levantamento e localização num lugar só;
//   4. rodapé fixo: Pedir manutenção, Copiar, Street View, Editar e Polígono.
// Sem a senha do cofre, os campos protegidos ficam sem a informação, sem aviso nem cadeado.
// O que a pessoa escreve ou corrige fica guardado neste aparelho (por inscrição do lote) — o site é estático.
import { AREAS } from './mapavetorial.js';
import { el, fmtNum, fmtGraus, aviso, nomeBairro } from './util.js';
import { cofreDisponivel, consultarOuServidor } from './banco.js';
import { gravacaoAberta, lerDado, gravarDado, quemGrava, repoDoSite } from './gravacao.js';
import { CFG } from './config.js';
import { tipoCondominio } from './geo360.js';
import { contatosAbertos } from './cadastrolote.js';
import { quadroDoLote, unidadesDoLote, cabecalho, tipoDoLote, reais, cadastroImobiliario, listaQueAbre, rodape } from './painellote.js';

/** Classificação de cada lote (cor no mapa): docs/data/lotes_classificacao.json, público e gravável. */
let classificacao = null;
export function lerClassificacao() {
  if (!classificacao) classificacao = fetch(`${CFG.dados}lotes_classificacao.json`, { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : {})).then((d) => d.lotes || {}).catch(() => ({}));
  return classificacao;
}
async function gravarClassificacao(chave, valor) {
  const repo = await repoDoSite();
  await gravarDado('docs/data/lotes_classificacao.json', (atual) => {
    const lotes = { ...(atual?.lotes || {}) };
    if (valor) lotes[chave] = valor; else delete lotes[chave];
    return { nota: 'Classificação de cada lote (bairro|quadra|lote -> finalidade), alterada pela Associação no sistema.', lotes };
  }, `Classificação do lote ${chave}: ${valor || 'retirada'}`, { repo });
  (await lerClassificacao())[chave] = valor;
}

export const TIPOS_IMOVEL = ['Imóvel residencial', 'Imóvel comercial', 'Misto (residencial e comercial)', 'Igreja', 'Imóvel público',
  'Praça', 'Escola', 'Condomínio', 'Desocupado', 'Em obra', 'Outro'];

const t = (v) => String(v ?? '').trim();
const vazio = (v) => v === null || v === undefined || t(v) === '';
const cep = (c) => { const d = t(c).replace(/\D/g, ''); return d.length === 8 ? `${d.slice(0, 5)}-${d.slice(5)}` : t(c); };
const guardado = (chave, padrao) => { try { const v = localStorage.getItem(chave); return v === null ? padrao : JSON.parse(v); } catch { return padrao; } };
const guardar = (chave, valor) => { try { localStorage.setItem(chave, JSON.stringify(valor)); } catch { /* sem armazenamento */ } };
/** Nenhuma ficha cita o Mapa Fácil: o sistema funciona só com os próprios dados. */
const semFonte = (v) => t(v).replace(/\s*\(Mapa F[aá]cil\)/gi, '').replace(/(do |no )?Mapa F[aá]cil/gi, 'cadastro municipal');
const maiuscula = (v) => { const x = t(v).toLowerCase(); return x ? x[0].toUpperCase() + x.slice(1) : ''; };
/** Uso da unidade no cadastro imobiliário: a Prefeitura entrega o código (1 e 2 conferidos com o levantamento); os demais ficam sem nome. */
const usoDaUnidade = (v) => (/^\d*$/.test(t(v)) ? { 1: 'Residencial', 2: 'Não residencial' }[t(v)] || '' : maiuscula(v));
/** Cor da etiqueta fora dos bairros da Associação, pelo uso do cadastro. */
const corDoUso = (f) => (/condom|vertical|horizontal/i.test(f) ? '#2196f3' : /misto/i.test(f) ? '#ffa500' : /n[ãa]o residencial|comerc|servi|ind[úu]stria/i.test(f) ? '#e60000' : /residencial/i.test(f) ? '#53c800' : /vago|territorial|baldio|abandon|desocup/i.test(f) ? '#111315' : '#aab0b7');
const simNao = (v) => (t(v) === '' ? '' : ['1', 'S', 'SIM', 'TRUE'].includes(t(v).toUpperCase()) ? 'Sim' : 'Não');

function dentro(aneis, x, y) {
  let d = false;
  for (const a of aneis) for (let i = 0, j = a.length - 1; i < a.length; j = i++) {
    if ((a[i][1] > y) !== (a[j][1] > y) && x < ((a[j][0] - a[i][0]) * (y - a[i][1])) / (a[j][1] - a[i][1]) + a[i][0]) d = !d;
  }
  return d;
}

/**
 * Abre a ficha do lote.
 * lote: { attributes (camada Divisas de Lote: ci, nm_lot, in_cart, in_vist, in_cond, nm_cond, id), geometry (Web Mercator) }
 * quadra: atributos da quadra (nm_qdr) ou null; bairro: nome; ponto: { lon, lat, alt };
 * extra: dados da Associação para este lote { colunas, valores, empresas: [{...}] } (só nos bairros com levantamento).
 */
/**
 * Números prediais do lote, do menor ao maior, marcando os que fogem da sequência da rua: para cada logradouro, os
 * números do mesmo lado (mesma paridade) num raio de ~120 m são postos em ordem pela posição ao longo da rua; o número
 * cuja diferença para a reta ajustada passa de 3× o desvio típico (e de 20) fica marcado.
 */
async function numeracaoPredial(cons, lote, ext) {
  const m = 120, env = [ext[0] - m, ext[1] - m, ext[2] + m, ext[3] + m].join(',');
  const r = await consultarOuServidor('Feature_Base', 5, { f: 'json', where: '1=1', outFields: 'objectid,nm_npo,cd_log', geometry: env, geometryType: 'esriGeometryEnvelope',
    inSR: '3857', outSR: '3857', spatialRel: 'esriSpatialRelIntersects', returnGeometry: 'true' }).then((x) => x.features || []).catch(() => []);
  const pts = r.map((f) => {
    const a = f.geometry?.rings?.[0]; if (!a) return null;
    const cx = a.reduce((s, p) => s + p[0], 0) / a.length, cy = a.reduce((s, p) => s + p[1], 0) / a.length;
    return { n: String(f.attributes.nm_npo ?? '').trim(), v: parseInt(f.attributes.nm_npo, 10), log: f.attributes.cd_log, x: cx, y: cy, doLote: dentro(lote.geometry.rings, cx, cy),
      retirado: !!AREAS.npoFora?.has(f.attributes.objectid) };
  }).filter((p) => p && p.n);
  const doLote = pts.filter((p) => p.doLote);
  for (const p of doLote) {
    const lado = pts.filter((q) => q.log === p.log && Number.isFinite(q.v) && Number.isFinite(p.v) && q.v % 2 === p.v % 2);
    if (lado.length < 4 || !Number.isFinite(p.v)) continue;
    // direção da rua pelos próprios pontos (componente principal) e posição de cada um ao longo dela
    const mx = lado.reduce((s, q) => s + q.x, 0) / lado.length, my = lado.reduce((s, q) => s + q.y, 0) / lado.length;
    let sxx = 0, syy = 0, sxy = 0; for (const q of lado) { const dx = q.x - mx, dy = q.y - my; sxx += dx * dx; syy += dy * dy; sxy += dx * dy; }
    const ang = 0.5 * Math.atan2(2 * sxy, sxx - syy), ux = Math.cos(ang), uy = Math.sin(ang);
    const t = (q) => (q.x - mx) * ux + (q.y - my) * uy;
    const xs = lado.map(t), ys = lado.map((q) => q.v), mt = xs.reduce((s, x) => s + x, 0) / xs.length, mv = ys.reduce((s, y) => s + y, 0) / ys.length;
    let num = 0, den = 0; xs.forEach((x, i) => { num += (x - mt) * (ys[i] - mv); den += (x - mt) ** 2; });
    const b = den ? num / den : 0, a0 = mv - b * mt;
    const res = ys.map((y, i) => Math.abs(y - (a0 + b * xs[i]))).sort((x, y) => x - y);
    const tipico = res[Math.floor(res.length / 2)] || 1;
    p.fora = Math.abs(p.v - (a0 + b * t(p))) > Math.max(20, 3 * tipico);
  }
  const vistos = new Set();
  // 1.74: os retirados por estarem fora da sequência da rua aparecem à parte, em vermelho
  for (const p of doLote) if (p.retirado) p.fora = true;
  return doLote.filter((p) => !vistos.has(p.n) && vistos.add(p.n))
    .sort((x, y) => (x.v || 0) - (y.v || 0) || x.n.localeCompare(y.n)).map((p) => ({ n: p.n, fora: !!p.fora, retirado: p.retirado }));
}

export async function fichaLote(ident, { lote, quadra, bairro, ponto, extra = null, aoEditarPoligono = null }) {
  const n = ++ident.pedido;
  const a = lote?.attributes || {};
  // Levantamento da Associação (Earth): também no clique comum, para os lotes dos bairros da Associação.
  if (!extra && window.bussola?.levantamento?.extraDoLote) {
    try { extra = await window.bussola.levantamento.extraDoLote({ id: t(a.id), ci: t(a.ci), bairro: nomeBairro(t(bairro)), quadra: t(quadra?.nm_qdr), lote: t(a.nm_lot) }); } catch { extra = null; }
    if (n !== ident.pedido) return;
  }
  const ci = t(a.ci);
  const nq = t(quadra?.nm_qdr || extra?.quadra), nl = t(extra?.colunas ? extra.lote : a.nm_lot);
  const nb = nomeBairro(t(bairro)) || '';
  ident.caixa.hidden = false;
  const titulo0 = [nq && `Quadra ${nq}`, nl && `Lote ${nl}`].filter(Boolean).join(' · ') || 'Lote em Goiânia';
  ident.titulo(titulo0, [nb, 'Goiânia'].filter(Boolean).join(' · '));
  ident.corpo.textContent = '';
  const carregando = el('p', { class: 'nota carregando' }, 'Reunindo os dados do lote…');
  ident.corpo.append(carregando);

  // --- dados: cadastro imobiliário (principal), tributário (rua, nº, CEP; proprietário com o cofre) e atividades
  const cons = (S, c, p) => consultarOuServidor(S, c, { f: 'json', returnGeometry: 'false', ...p }).then((r) => r.features || []).catch(() => []);
  const ext = lote?.geometry?.rings ? lote.geometry.rings.flat().reduce((e, [x, y]) => [Math.min(e[0], x), Math.min(e[1], y), Math.max(e[2], x), Math.max(e[3], y)], [Infinity, Infinity, -Infinity, -Infinity]) : null;
  const [unidades, tributario, atividades, loteBase] = await Promise.all([
    /^\d{6,}$/.test(ci) ? cons('Feature_Base', 3, { where: `ci = '${ci}'`, orderByFields: 'nrinscr',
      outFields: 'nrinscr,tplogradou,nmlogradou,nrimovel,incompl,nrquadra,nrlote,nmbairro,areaterr,areaedif,areattedif,nrpaviment,nmedificio,vlvenal,nrfrenter,areatest,uso' }) : [],
    // Cadastro tributário: unidades do lote (pela inscrição do lote, dentro da área do lote)
    ext || ponto ? cons('Mapa_Tributario_Web', 0, {
      geometry: ext ? [ext[0] - 15, ext[1] - 15, ext[2] + 15, ext[3] + 15].join(',') : `${ponto.lon - 0.0003},${ponto.lat - 0.0003},${ponto.lon + 0.0003},${ponto.lat + 0.0003}`,
      geometryType: 'esriGeometryEnvelope', inSR: ext ? '3857' : '4326', spatialRel: 'esriSpatialRelIntersects', outFields: '*',
      where: /^\d{6,}$/.test(ci) ? `INSC_LOTES = '${ci}'` : '1=1' }) : [],
    ext ? cons('Feature_Base', 9, { geometry: ext.join(','), geometryType: 'esriGeometryEnvelope', inSR: '3857', outSR: '3857', returnGeometry: 'true',
      spatialRel: 'esriSpatialRelIntersects', outFields: 'NM_SOCIAL,NM_FANT,NM_ATIV1,NM_LOG,END_COMP,NR_INSCR' }) : [],
    // Lote aberto pela Associação: cartório, vistoria e condomínio vêm da camada de lotes da Base Cadastral
    !('in_cart' in a) && /^\d{6,}$/.test(ci) ? cons('Feature_Base', 0, { where: `ci = '${ci}'`, outFields: 'id,in_cart,in_vist,in_cond,nm_cond' }) : [],
  ]);
  if (loteBase[0]) Object.assign(a, { ...loteBase[0].attributes, ...a });
  if (n !== ident.pedido) return;
  carregando.remove();
  // inscrição usada pela Prefeitura em mais de um lote: cada um fica com a linha do seu número
  const doNumero = extra?.repetida ? unidades.filter((f) => t(f.attributes.nrlote) === extra.numero) : [];
  const us = (doNumero.length ? doNumero : unidades).map((f) => f.attributes);
  const trib = tributario.map((f) => f.attributes);
  const ativ = atividades.filter((f) => !lote?.geometry?.rings || (f.geometry && dentro(lote.geometry.rings, f.geometry.x, f.geometry.y))).map((f) => f.attributes);
  const u0 = us[0] || {}, t0 = trib[0] || {};

  // --- endereço: rua e número do cadastro imobiliário; CEP do cadastro tributário
  const ruaCad = (t(u0.nmlogradou).toUpperCase().startsWith(`${t(u0.tplogradou).toUpperCase()} `) ? t(u0.nmlogradou)
    : [t(u0.tplogradou), t(u0.nmlogradou)].filter(Boolean).join(' '));
  const ruaTrib = t(t0.LOGRADOURO).replace(/\s+N\.\s*.*$/i, '').replace(/\s+QD\..*$/i, '');
  const TIPOS_RUA = { R: 'Rua', AV: 'Avenida', AL: 'Alameda', PC: 'Praça', PCA: 'Praça', TV: 'Travessa', VLA: 'Viela', ROD: 'Rodovia' };
  const rua = (ruaCad || ruaTrib || t(extra?.endereco)).replace(/^([A-Z]+)\.?\s+/i, (x, k) => (TIPOS_RUA[k.toUpperCase()] ? `${TIPOS_RUA[k.toUpperCase()]} ` : x));
  const npos = String(extra?.colunas ? extra.valores[extra.colunas.indexOf('Números prediais')] ?? '' : '');
  const numero = [t(u0.nrimovel), t(t0.NUMR_CORRE)].find((x) => /\d/.test(x) && +x !== 0) || (/^\d+$/.test(npos) ? npos : t(u0.nrimovel));
  const ruaNum = [rua.replace(/\s+/g, ' '), numero && numero !== '0' ? numero : ''].filter(Boolean).join(', ');
  const CEP = cep(t0.CEP) || t(extra?.colunas ? extra.valores[extra.colunas.indexOf('CEP')] : '');
  const bairroCEP = [nb || nomeBairro(t(u0.nmbairro)) || 'Goiânia', CEP.replace('-', '\u2011')]; // hífen que não quebra a linha
  ident.titulo(ruaNum || titulo0, [ruaNum && [nq && `Quadra ${nq}`, nl && `${nq ? 'lote' : 'Lote'} ${nl}`].filter(Boolean).join(', '), ...bairroCEP].filter(Boolean).join(' · '));
  const enderecoCompleto = [ruaNum, nq && `Quadra ${nq}`, nl && `Lote ${nl}`, nb, 'Goiânia - GO', CEP && `CEP ${CEP}`].filter(Boolean).join(', ');

  const chaveLote = (extra?.repetida ? '' : ci) || `${nb}-${nq}-${nl}`;
  // Banco de dados (gravacao.js): com a gravação aberta, o que a Associação escreveu neste lote vem do banco e
  // cada alteração é gravada lá (vale para todos os computadores); sem ela, fica só neste aparelho.
  const arqLote = `lotes/${String(chaveLote).normalize('NFD').replace(/[^\w-]+/g, '_')}.json`;
  let noBanco = null;
  if (gravacaoAberta()) { try { noBanco = await lerDado(arqLote); } catch { noBanco = null; } if (n !== ident.pedido) return; }
  const salvar = (campo, valor, oQue) => {
    if (!gravacaoAberta()) { aviso(`${oQue} guardado só neste aparelho (gravação fechada).`); return; }
    gravarDado(arqLote, (atual) => ({ ...(atual || {}), ci, quadra: nq, lote: nl, bairro: nb, [campo]: valor, por: quemGrava(), em: new Date().toISOString() }), `Lote ${chaveLote}: ${oQue.toLowerCase()}`)
      .then(() => aviso(`${oQue} gravado no banco de dados.`), (e) => aviso(`${oQue} ficou só neste aparelho (${e.message}).`, 'alerta'));
  };
  const liberado = contatosAbertos();
  const col = (nome) => { const k = extra?.colunas ? extra.colunas.indexOf(nome) : -1; return k < 0 ? null : extra.valores[k]; };
  const lev = window.bussola?.levantamento;
  const corDa = (nome) => lev?.cor?.[nome] || (lev?.dados?.finalidades || []).find((f) => f.nome === nome)?.cor;
  const classes = await lerClassificacao();
  // Condomínio oficial do recadastramento 2024-2025 (Serviços Públicos): atualiza os campos de condomínio do lote.
  const cond = ponto ? await window.bussola?.geo360?.condominioEm?.(ponto.lon, ponto.lat).catch?.(() => null) : null;
  if (n !== ident.pedido) return;
  const chaveClass = `${nb}|${nq}|${nl}`;
  const atual = classes[chaveClass] || noBanco?.tipo || guardado(`bussola:lote-tipo:${chaveLote}`, '') || t(extra?.finalidade);

  // 2. Quadra ou Fachada, com o cadastro da Associação (aberto para a conta que o preencheu)
  const soUso = [...new Set(us.map((u) => usoDaUnidade(u.uso)).filter(Boolean))];
  const unidadesL = unidadesDoLote(extra, us);
  const ehCond = /condom/i.test(atual) || !!cond || simNao(a.in_cond) === 'Sim' || unidadesL.length > 5;
  const edificio = t(cond?.n) || t(u0.nmedificio) || t(a.nm_cond) || t(col('Edifício / condomínio')); // nome oficial 2024-2025 primeiro
  const tipoFora = ehCond ? tipoCondominio(cond) || 'Condomínio' : soUso.length > 1 ? 'Misto' : soUso[0] || '';
  const comCadastro = !!(extra?.colunas && lev?.cadastro);
  const fachadaNome = ehCond && edificio && unidadesL.length > 4;
  if (fachadaNome) ident.titulo(edificio, [ruaNum, [nq && `Quadra ${nq}`, nl && `${nq ? 'lote' : 'Lote'} ${nl}`].filter(Boolean).join(', '), ...bairroCEP].filter(Boolean).join(' · '));
  // proprietário (cadastro tributário, com o cofre), com as correções guardadas
  const chaveP = `bussola:lote-prop:${chaveLote}`, ajustes = { ...guardado(chaveP, {}), ...(noBanco?.proprietario || {}) };
  const donos = (liberado && cofreDisponivel() ? trib : []).map((p, k) => ({ ...p, ...Object.fromEntries(['PROPRIETAR', 'CPF_CNPJ', 'RG', 'TELEFONE'].filter((c) => `${k}:${c}` in ajustes).map((c) => [c, ajustes[`${k}:${c}`]])), _k: k }));
  // anotações escritas antes da ficha corrida e, fora dos bairros da Associação, as de agora
  const nota = (campo, rotulo) => ({ valor: () => (liberado ? t(noBanco?.[campo] ?? guardado(`bussola:lote-${campo}:${chaveLote}`, '')) : ''),
    salvar: (v) => { guardar(`bussola:lote-${campo}:${chaveLote}`, v); if (noBanco) noBanco[campo] = v; salvar(campo, v, rotulo); } });
  let tipoEscolhido = atual;
  const notaTipo = { valor: () => tipoEscolhido, opcoes: (lev?.dados?.finalidades || TIPOS_IMOVEL.map((nome) => ({ nome }))).map((f) => f.nome), salvar: (v) => {
    tipoEscolhido = v; guardar(`bussola:lote-tipo:${chaveLote}`, v); marcarTipo();
    if (gravacaoAberta()) gravarClassificacao(chaveClass, v).then(() => lev?.aplicarClassificacao?.({ [chaveClass]: v }), () => {});
  } };
  const quadro = quadroDoLote({ cadastro: comCadastro ? lev.cadastro : null, chave: extra?.chave || '', extra, unidades: unidadesL, condominio: ehCond, nome: edificio, ci,
    finalidade: atual || tipoFora, cor: corDa(atual) || corDoUso(atual || tipoFora), donos,
    ocupantes: extra ? null : ativ.slice(0, 60).map((x) => ({ tipo: 'comercial', loja: t(x.NM_FANT) || t(x.NM_SOCIAL), un: t(x.END_COMP), area: t(x.NM_ATIV1), sub: '', tel: '' })),
    levantados: liberado ? ['Nomes no levantamento', 'Contatos do levantamento', 'Telefones do levantamento'].map((c) => t(col(c))) : [],
    notas: { tipo: comCadastro ? null : notaTipo, morador: liberado ? nota('morador', 'Morador ou comerciante') : null, empresa: liberado ? nota('empresa', 'Informações da empresa') : null },
    aoSalvar: () => { lev.aplicarCadastro(); marcarTipo(); },
    aoSalvarDono: (grupo, v) => { for (const d of grupo) for (const [c, x] of Object.entries(v)) { if (x !== t(d[c])) { ajustes[`${d._k}:${c}`] = x; d[c] = x; } } guardar(chaveP, ajustes); salvar('proprietario', ajustes, 'Proprietário'); } });
  const marcarTipo = () => { const f = (comCadastro && quadro.finalidade()) || tipoEscolhido || tipoFora; cabecalho(ident.caixa, tipoDoLote(f), corDa(f) || corDoUso(f), quadro.resumo()); };
  marcarTipo();
  if (comCadastro) lev.estrelas?.ver(extra.chave); // a estrela do lote aberto aparece também com a Associação desligada
  ident.corpo.append(quadro);

  // 3. Cadastro imobiliário: a Prefeitura é a fonte principal; o levantamento completa. Nada do que já está acima se repete.
  const m2 = (v) => (Number(v) > 0 ? `${fmtNum(Number(v), Number(v) % 1 ? 1 : 0)}\u00a0m²` : '');
  const fmt = (v) => (typeof v === 'number' ? fmtNum(v, v % 1 ? 1 : 0) : String(v));
  const venal = us.reduce((s, u) => s + (Number(u.vlvenal) || 0), 0) || Number(col('Valor venal total (R$)')) || 0;
  const frente = Number(u0.areatest) || Number(col('Testada (m)')) || 0;
  const exagero = ident.globo.cena.verticalExaggeration || 1;
  const google = (extra?.google?.linhas || []).map((g) => { const c = (nome) => t(g[extra.google.colunas.indexOf(nome)]), nome = [c('Estabelecimento (Google Maps)'), c('Tipo no Google')].filter(Boolean).join(' · ');
    return c('Link') ? el('a', { href: c('Link'), target: '_blank', rel: 'noopener' }, nome) : el('span', {}, nome); });
  const imob = cadastroImobiliario([
    ['Inscrição do lote', ci], ['IPTU', us.length === 1 ? t(u0.nrinscr) : us.length ? `${fmtNum(us.length)} inscrições` : ''],
    ['Número predial', /\d/.test(npos) ? npos : numero && numero !== '0' ? numero : ''],
    ['Edifício', fachadaNome ? '' : edificio], ['Uso', soUso.join(' e ')], ['Subtipo', t(col('Subtipo'))],
    ['Condomínio', tipoCondominio(cond) || t(col('Tipo de condomínio')) || (simNao(a.in_cond) === 'Sim' ? 'Sim' : '')],
    ['Unidades', t(col('Unidades por tipo (cadastro)')) || (unidadesL.length > 1 ? fmtNum(unidadesL.length) : '')], ['Vagas de garagem', col('Vagas de garagem')],
    ['Terreno', m2(u0.areaterr) || m2(col('Área do terreno (m²)'))], ['Edificada', m2(u0.areattedif) || m2(col('Área edificada total (m²)'))],
    ['Pavimentos (IPTU)', t(u0.nrpaviment) || col('Pavimentos')], // só os declarados à Prefeitura
    ['Frente', frente ? `${fmtNum(frente, frente % 1 ? 1 : 0)} m` : ''], ['Frentes do lote', Number(u0.nrfrenter) > 1 ? fmtNum(u0.nrfrenter) : ''], ['Valor venal', reais(venal)],
    ['Loteamento', [t(t0.LOTEAMENTO), t(t0.QD_LOTEAME) && `Qd. ${t(t0.QD_LOTEAME)}`, t(t0.LT_LOTEAME) && `Lt. ${t(t0.LT_LOTEAME)}`].filter(Boolean).join(' · ')],
    ['Cartório', t(a.in_cart) || t(col('Cartório'))], ['Vistoriado', simNao(a.in_vist)], ['Zona eleitoral', col('Zona eleitoral')], ['Conselho Tutelar', col('Conselho Tutelar — região')],
    ['Atividades na Prefeitura', col('Atividades no cadastro municipal')], ['Área pública', col('Área pública no lote')], ['Google Maps', google.length ? listaQueAbre(google, 4, `Mostrar os ${google.length}`) : ''],
    ['Atualizado em', col('Última alteração do cadastro')],
    ['Coordenadas', ponto ? el('span', { class: 'coordenadas-lote' }, fmtGraus(ponto.lat, ponto.lon)) : ''], ['Altitude', ponto && ident.globo.relevoAtivo && Number.isFinite(ponto.alt) ? `${fmtNum(ponto.alt / exagero)} m` : '']]);
  ident.corpo.append(imob.no);
  if (us.length > 1) { // as inscrições do lote, uma por linha
    const donoDa = new Map(donos.map((d) => [t(d.INSCRICAO).replace(/\D/g, ''), t(d.PROPRIETAR)]));
    imob.corpo.append(el('h4', { class: 'pl-sub' }, 'Inscrições de IPTU'), listaQueAbre(us.slice(0, 1000).map((u) => el('p', { class: 'pl-insc' }, el('b', {}, t(u.nrinscr)),
      [t(u.incompl), m2(u.areaedif), reais(Number(u.vlvenal)), donoDa.get(t(u.nrinscr).replace(/\D/g, ''))].filter(Boolean).map((x) => ` · ${x}`).join(''))), 3, `Mostrar as ${fmtNum(us.length)} inscrições`));
  }
  // o que o levantamento traz além disso: de onde veio a informação e como foi conferida
  if (extra?.colunas) {
    const fora = /^(Bairro|Quadra|Lote|Inscrição do lote|Endereço|Finalidade|Subtipo|Área do comércio|CNPJs ativos|Empresas|Unidades|Unid\.|Pavimentos|Altura 3D|Base dos pavimentos|Conferência de pavimentos|Edifício|Área do terreno|Área edificada|Alvarás|Google Maps|Nomes no|Contatos do|Telefones do|Área pública|Local de votação|Zona eleitoral|Distância ao local|Conselho Tutelar|ID do lote|Código para|Tipo de condomínio|CEP|Números prediais|Valor venal|Testada|Última alteração|Vagas|Cartório|Atividades no)/;
    const mais = extra.colunas.map((c, k) => [c, extra.valores[k]]).filter(([c, v]) => !fora.test(c) && !vazio(v) && v !== 0 && t(v) !== edificio).map(([c, v]) => [semFonte(c), semFonte(fmt(v))]).filter(([, v]) => v !== 'Com cadastro');
    const cc = extra.condominio?.colunas || []; for (const l of extra.condominio?.linhas || []) for (const c of ['Nome no Google Maps', 'Endereço no Google Maps']) { const v = l[cc.indexOf(c)]; if (!vazio(v)) mais.push([c, t(v)]); }
    const vistos = new Set(), unicos = mais.filter(([, v]) => !vistos.has(v) && vistos.add(v)); // a mesma frase em dois campos sai uma vez
    if (unicos.length) imob.corpo.append(listaQueAbre(unicos.map(([c, v]) => el('p', { class: 'pl-insc' }, `${c}: `, el('span', {}, v))), 0, 'Mostrar a origem das informações'));
  }
  if (a.id) ident._anexos(t(a.id), imob.corpo);
  // Numeração Predial Oficial do lote (1.55): do mais baixo ao mais alto; em vermelho os que fogem da sequência da rua
  // (comparados com os lotes vizinhos do mesmo logradouro e do mesmo lado).
  if (ext) numeracaoPredial(cons, lote, ext).then((lista) => {
    if (n !== ident.pedido || !lista.length) return;
    const validos = lista.filter((x) => !x.retirado), retirados = lista.filter((x) => x.retirado), no = el('span', { class: 'numeros-prediais' });
    no.append(...validos.flatMap((x, i) => [i ? ', ' : '', el('span', { class: x.fora ? 'fora-sequencia' : '', title: x.fora ? 'Fora da sequência dos lotes vizinhos' : '' }, x.n)]));
    if (retirados.length) no.append(el('span', { class: 'fora-sequencia' }, `${validos.length ? ' · ' : ''}fora da sequência da rua: ${retirados.map((x) => x.n).join(', ')}`));
    imob.por('Número predial', no);
  }).catch(() => {});

  // 4. Rodapé fixo
  const codigo = t(col('Código para manutenção'));
  ident.corpo.append(rodape([
    ['copiar', 'Copiar', () => navigator.clipboard?.writeText(enderecoCompleto).then(() => aviso('Endereço copiado.'), () => aviso('Não foi possível copiar.', 'alerta'))],
    ['rua', 'Street View', ponto && `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${ponto.lat},${ponto.lon}`],
    ['editar', 'Editar', () => quadro.editar()],
    ['poligono', 'Polígono', aoEditarPoligono]], codigo ? lev?._manutencao?.(codigo, { rodape: true }) : null));
}
