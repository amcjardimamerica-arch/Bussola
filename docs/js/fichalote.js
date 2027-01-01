// Ficha do lote (1.28): a mesma para todos os lotes de Goiânia — clique comum e painel Associação.
//
// Desde a 1.98 (desenho aprovado pelo titular), de cima para baixo:
//   1. etiqueta do tipo do lote, endereço e "Quadra, lote · Bairro · CEP";
//   2. Quadra (um bloco por imóvel) ou, em condomínio com mais de 4 unidades, Fachada, com o contato do escolhido (painellote.js);
//   3. Dados do imóvel;
//   4. Cadastro, em linhas que abrem: proprietário, morador ou comerciante, classificação, cadastro imobiliário, inscrições
//      de IPTU, numeração predial, levantamento e localização;
//   5. rodapé fixo: Copiar, Street View, Editar e Polígono.
// Sem a senha do cofre, os campos protegidos ficam sem a informação, sem aviso nem cadeado.
// O que a pessoa escreve ou corrige fica guardado neste aparelho (por inscrição do lote) — o site é estático.
import { AREAS } from './mapavetorial.js';
import { el, fmtNum, fmtGraus, aviso, nomeBairro } from './util.js';
import { cofreDisponivel, consultarOuServidor } from './banco.js';
import { gravacaoAberta, lerDado, gravarDado, quemGrava, repoDoSite } from './gravacao.js';
import { CFG } from './config.js';
import { tipoCondominio } from './geo360.js';
import { contatosAbertos } from './cadastrolote.js';
import { quadroDoLote, unidadesDoLote, etiqueta, dadosDoImovel, reais, linhaCadastro, rodape } from './painellote.js';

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
  'Praça', 'Escola', 'Condomínio', 'Lote vago', 'Abandonado', 'Em obra', 'Outro'];

const t = (v) => String(v ?? '').trim();
const vazio = (v) => v === null || v === undefined || t(v) === '';
const cep = (c) => { const d = t(c).replace(/\D/g, ''); return d.length === 8 ? `${d.slice(0, 5)}-${d.slice(5)}` : t(c); };
const guardado = (chave, padrao) => { try { const v = localStorage.getItem(chave); return v === null ? padrao : JSON.parse(v); } catch { return padrao; } };
const guardar = (chave, valor) => { try { localStorage.setItem(chave, JSON.stringify(valor)); } catch { /* sem armazenamento */ } };
const maiuscula = (v) => { const x = t(v).toLowerCase(); return x ? x[0].toUpperCase() + x.slice(1) : ''; };
/** Uso da unidade no cadastro imobiliário: a Prefeitura entrega o código (1 e 2 conferidos com o levantamento); os demais ficam sem nome. */
const usoDaUnidade = (v) => (/^\d*$/.test(t(v)) ? { 1: 'Residencial', 2: 'Não residencial' }[t(v)] || '' : maiuscula(v));
/** Cor da etiqueta fora dos bairros da Associação, pelo uso do cadastro. */
const corDoUso = (f) => (/condom|vertical|horizontal/i.test(f) ? '#2196f3' : /misto/i.test(f) ? '#ffa500' : /n[ãa]o residencial|comerc|servi|ind[úu]stria/i.test(f) ? '#e60000' : /residencial/i.test(f) ? '#53c800' : /vago|territorial|baldio/i.test(f) ? '#111315' : /abandon/i.test(f) ? '#6d4c41' : '#aab0b7');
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
  const bairroCEP = [nb || nomeBairro(t(u0.nmbairro)) || 'Goiânia', CEP && `CEP ${CEP}`];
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
  const donos = liberado && cofreDisponivel() ? trib : [];
  const quadro = quadroDoLote({ cadastro: comCadastro ? lev.cadastro : null, chave: extra?.chave || '', extra, unidades: unidadesL, condominio: ehCond, nome: edificio, ci,
    finalidade: atual || tipoFora, cor: corDa(atual) || corDoUso(atual || tipoFora),
    donos, ocupantes: extra ? null : ativ.slice(0, 60).map((x) => ({ tipo: 'comercial', loja: t(x.NM_FANT) || t(x.NM_SOCIAL), un: t(x.END_COMP), area: t(x.NM_ATIV1), sub: '', tel: '' })),
    aoSalvar: () => { lev.aplicarCadastro(); marcarTipo(); } });
  const marcarTipo = () => { const f = (comCadastro && quadro.finalidade()) || atual || tipoFora; etiqueta(ident.caixa, f, corDa(f) || corDoUso(f)); };
  marcarTipo();
  if (comCadastro) lev.estrelas?.ver(extra.chave); // a estrela do lote aberto aparece também com a Associação desligada
  ident.corpo.append(quadro);

  // 3. Dados do imóvel: o cadastro imobiliário é a fonte principal; o levantamento completa
  const m2 = (v) => (Number(v) > 0 ? `${fmtNum(Math.round(Number(v)))} m²` : '');
  const venal = us.reduce((s, u) => s + (Number(u.vlvenal) || 0), 0) || Number(col('Valor venal total (R$)')) || 0;
  const frente = Number(u0.areatest) || Number(col('Testada (m)')) || 0;
  const dados = dadosDoImovel([['Terreno', m2(u0.areaterr) || m2(col('Área do terreno (m²)'))], ['Edificada', m2(u0.areattedif) || m2(col('Área edificada total (m²)'))],
    ['Pavimentos', col('Pavimentos (conferido)') || col('Pavimentos') || t(u0.nrpaviment)], ['Frente', frente ? `${fmtNum(frente, frente % 1 ? 1 : 0)} m` : ''],
    ['Unidades', unidadesL.length || us.length], ['Valor venal', reais(venal)]]);
  if (dados) ident.corpo.append(dados);

  // 4. Cadastro
  const cadastro = el('section', { class: 'pl-cadastro' }, el('h3', {}, 'Cadastro'));
  ident.corpo.append(cadastro);
  const linha = (titulo, valor, opcoes) => { const l = linhaCadastro(titulo, valor, opcoes); cadastro.append(l.no); return l; };
  const caixaEditavel = (rotulo, campo, inicial) => {
    const chaveL = `bussola:lote-${campo}:${chaveLote}`;
    const area = el('textarea', { class: 'campo area caixa-lote', rows: 5, readonly: true, 'aria-label': rotulo }, noBanco?.[campo] ?? guardado(chaveL, null) ?? inicial);
    const editar = el('button', { class: 'botao-texto', onclick: () => { area.readOnly = false; area.focus(); } }, 'Editar');
    const salvarB = el('button', { class: 'botao', onclick: () => { area.readOnly = true; guardar(chaveL, area.value); salvar(campo, area.value, rotulo); } }, 'Salvar');
    return el('div', { class: 'caixa-editavel' }, el('h4', { class: 'subtitulo' }, rotulo), area, el('div', { class: 'linha-botoes centro' }, editar, salvarB));
  };
  const chaveP = `bussola:lote-prop:${chaveLote}`;
  const ajustes = { ...guardado(chaveP, {}), ...(noBanco?.proprietario || {}) };
  const nomeDono = donos.length ? t(ajustes['0:PROPRIETAR'] ?? donos[0].PROPRIETAR) : '';
  const lP = linha('Proprietário', donos.length > 1 ? `${nomeDono} e mais ${donos.length - 1}` : nomeDono, { abre: donos.length > 0 });
  // Proprietário (cadastro tributário, cifrado): editável depois de liberado
  const campos = [['PROPRIETAR', 'Nome'], ['CPF_CNPJ', 'CPF/CNPJ'], ['RG', 'RG'], ['TELEFONE', 'Telefone']];
  donos.slice(0, 300).forEach((p, k) => {
    if (donos.length > 1) lP.corpo.append(el('small', { class: 'nota' }, `Inscrição ${t(p.INSCRICAO) || k + 1}${t(p.COMPLEMENT) ? ` · ${t(p.COMPLEMENT)}` : ''}`));
    for (const [c, rotulo] of campos) {
      const kk = `${k}:${c}`;
      lP.corpo.append(el('label', { class: 'rotulo-faixa bloco' }, el('span', {}, rotulo), el('input', { class: 'campo', value: ajustes[kk] ?? t(p[c]), 'aria-label': rotulo,
        onchange: (e) => { ajustes[kk] = e.target.value; guardar(chaveP, ajustes); salvar('proprietario', ajustes, 'Proprietário'); } })));
    }
  });
  const lM = linha('Morador ou comerciante', '', { abre: liberado });
  if (liberado) {
    const linhasM = [];
    for (const nome of ['Nomes no levantamento', 'Contatos do levantamento', 'Telefones do levantamento']) if (!vazio(col(nome))) linhasM.push(t(col(nome)));
    for (const e of extra?.empresas || []) linhasM.push([e['Nome fantasia'] || e['Razão social'], e.CNPJ && `CNPJ ${e.CNPJ}`, e.Telefone, e['E-mail']].filter(Boolean).join(' · '));
    for (const x of ativ) linhasM.push([t(x.NM_FANT) || t(x.NM_SOCIAL), t(x.NM_ATIV1)].filter(Boolean).join(' · '));
    lM.corpo.append(caixaEditavel('Morador ou comerciante', 'morador', noBanco?.texto ?? [...new Set(linhasM)].join('\n')));
  }

  // 4. Classificação do lote e edição: o que funciona hoje no imóvel, o cadastro de base e as informações da empresa
  const l4 = linha('Classificação do lote', atual), s4 = l4.corpo;
  const finalidades = window.bussola?.levantamento?.dados?.finalidades || TIPOS_IMOVEL.map((nome) => ({ nome }));
  const empresasHoje = [...new Set([...(extra?.empresas || []).map((e) => e['Nome fantasia'] || e['Razão social']), ...ativ.map((x) => t(x.NM_FANT) || t(x.NM_SOCIAL))].filter(Boolean))];
  const atual4 = [];
  const add4 = (r, v) => { if (!vazio(v)) atual4.push([r, String(v)]); };
  add4('Empresa em funcionamento', empresasHoje.join('; '));
  add4('Atividade', [...new Set([...(extra?.empresas || []).map((e) => e['Descrição do CNAE']), ...ativ.map((x) => t(x.NM_ATIV1))].filter(Boolean))].join('; '));
  add4('Cadastro de base (Associação)', [t(extra?.finalidade), t(col('Subtipo'))].filter(Boolean).join(' · '));
  add4('Uso no cadastro imobiliário', [...new Set(us.map((u) => usoDaUnidade(u.uso)).filter(Boolean))].join('; '));
  if (atual4.length) s4.append(ident.tabela(atual4));
  const sel = el('select', { class: 'campo', 'aria-label': 'Classificação do lote' },
    el('option', { value: '' }, '— classificação do lote —'), ...finalidades.map((f) => el('option', { value: f.nome, selected: f.nome === atual }, f.nome)));
  sel.addEventListener('change', () => {
    guardar(`bussola:lote-tipo:${chaveLote}`, sel.value); l4.valor(sel.value);
    if (!gravacaoAberta()) return;
    gravarClassificacao(chaveClass, sel.value).then(() => window.bussola?.levantamento?.aplicarClassificacao?.({ [chaveClass]: sel.value }), () => {});
  });
  s4.append(el('label', { class: 'rotulo-faixa bloco' }, el('span', {}, 'Classificação (cor do lote no mapa)'), sel));
  if (liberado) s4.append(caixaEditavel('Informações da empresa', 'empresa', ''));

  // 6. Cadastro imobiliário e dados complementares (lote, quadra, bairro, cadastro e levantamento unificados)
  const s6 = linha('Cadastro imobiliário', 'Só leitura').corpo;
  const linhas = [];
  const por = new Set();
  const add = (rotulo, valor) => { if (vazio(valor) || por.has(rotulo)) return; por.add(rotulo); linhas.push([rotulo, String(valor)]); };
  add('Inscrição cadastral (CI)', ci);
  add('Endereço', ruaNum);
  add('Quadra', nq || t(u0.nrquadra));
  add('Lote', nl || t(u0.nrlote));
  add('Bairro', nb || nomeBairro(t(u0.nmbairro)));
  add('CEP', CEP);
  add('Edifício / condomínio', edificio);
  add('Cartório', t(a.in_cart));
  add('Vistoriado', simNao(a.in_vist));
  add('Condomínio horizontal', cond?.cl ? (cond.cl === 'H' ? 'Sim' : 'Não') : simNao(a.in_cond));
  add('Tipo de condomínio', tipoCondominio(cond)); // sentido comum: vertical = prédio (1.90)
  add('Inscrições no lote', us.length ? fmtNum(us.length) : '');
  add('Área do terreno', u0.areaterr ? `${fmtNum(u0.areaterr, 2)} m²` : '');
  add('Área total edificada', u0.areattedif ? `${fmtNum(u0.areattedif, 2)} m²` : '');
  add('Pavimentos', u0.nrpaviment || '');
  add('Testada (frente)', Number(u0.areatest) ? `${fmtNum(u0.areatest, 2)} m` : '');
  add('Frentes do lote', Number(u0.nrfrenter) ? fmtNum(u0.nrfrenter) : '');
  add('Loteamento', [t(t0.LOTEAMENTO), t(t0.QD_LOTEAME) && `Qd. ${t(t0.QD_LOTEAME)}`, t(t0.LT_LOTEAME) && `Lt. ${t(t0.LT_LOTEAME)}`].filter(Boolean).join(' · '));
  s6.append(ident.tabela(linhas));
  if (us.length) {
    linha('Inscrições de IPTU', fmtNum(us.length)).corpo.append(...us.slice(0, 1000).map((u) => el('dl', { class: 'atributos unidade-vertical' },
      el('dt', {}, 'Inscrição'), el('dd', {}, t(u.nrinscr)),
      el('dt', {}, 'Complemento'), el('dd', {}, t(u.incompl) || '—'),
      el('dt', {}, 'Área edificada'), el('dd', {}, u.areaedif ? `${fmtNum(u.areaedif, 2)} m²` : '—'),
      el('dt', {}, 'Valor venal'), el('dd', {}, u.vlvenal ? `R$ ${fmtNum(u.vlvenal, 2)}` : '—'))));
  }
  if (a.id) ident._anexos(t(a.id), s6);
  // Numeração Predial Oficial do lote (1.55): todos os números, do mais baixo ao mais alto; em vermelho os que fogem
  // da sequência da rua (comparados com os lotes vizinhos do mesmo logradouro e do mesmo lado).
  const lN = ext ? linha('Numeração predial', '') : null;
  if (lN) numeracaoPredial(cons, lote, ext).then((lista) => {
    if (n !== ident.pedido) return;
    if (!lista.length) { lN.no.remove(); return; }
    const validos = lista.filter((x) => !x.retirado), retirados = lista.filter((x) => x.retirado);
    lN.valor(validos.slice(0, 4).map((x) => x.n).join(', ') + (validos.length > 4 ? '…' : ''));
    lN.corpo.append(el('h4', { class: 'subtitulo' }, `Numeração Predial Oficial (${validos.length})`),
      el('p', { class: 'numeros-prediais' }, ...validos.flatMap((x, i) => [i ? ', ' : '', el('span', { class: x.fora ? 'fora-sequencia' : '', title: x.fora ? 'Fora da sequência dos lotes vizinhos' : '' }, x.n)])));
    if (retirados.length) lN.corpo.append(el('p', { class: 'numeros-prediais' }, el('span', { class: 'fora-sequencia' }, `Retirados por estarem fora da sequência da rua: ${retirados.map((x) => x.n).join(', ')}`)));
  }).catch(() => lN.no.remove());

  // 6b. Levantamento da Associação (Earth): todas as descrições do lote, as unidades, empresas, Google e condomínio
  if (extra?.colunas) {
    const s7 = linha('Levantamento', 'Associação').corpo;
    const fora = new Set(['Alvarás municipais', 'Local de votação mais próximo (2026)', 'Distância ao local (m)',
      'Conselho Tutelar 2023 — situação do local', 'Conselho Tutelar — onde votou', 'ID do lote (Mapa Fácil)']);
    // nomes e contatos: só com a senha do cofre; sem ela, ficam fora
    const pessoais = /^(Nomes|Contatos|Telefones) (no|do) levantamento$|^Telefone$|^E-mail$|^S[óo]cios/;
    const mostra = (c) => liberado || !pessoais.test(c);
    const fmt = (v) => (typeof v === 'number' ? fmtNum(v) : String(v));
    s7.append(ident.tabela(extra.colunas.map((c, k) => [c, extra.valores[k]]).filter(([c, v]) => !fora.has(c) && mostra(c) && !vazio(v)).map(([c, v]) => [c, fmt(v)])));
    const tabela = (titulo, cols, linhasT) => {
      if (!linhasT?.length) return;
      s7.append(el('h4', { class: 'subtitulo' }, `${titulo} (${linhasT.length})`), ...linhasT.slice(0, 300).map((r) => el('dl', { class: 'atributos unidade-vertical' },
        ...cols.flatMap((c, k) => (vazio(r[k]) || !mostra(c) ? [] : [el('dt', {}, c), el('dd', {}, fmt(r[k]))])))));
    };
    tabela('Unidades', extra.unidades?.colunas || [], extra.unidades?.linhas);
    tabela('Empresas', extra.empresasCols || [], extra.empresasLinhas);
    tabela('Google Maps', extra.google?.colunas || [], extra.google?.linhas);
    tabela('Condomínio', extra.condominio?.colunas || [], extra.condominio?.linhas);
  }

  // 7. Localização: latitude, longitude e altitude do terreno
  if (ponto) {
    const exagero = ident.globo.cena.verticalExaggeration || 1;
    const alt = ident.globo.relevoAtivo && Number.isFinite(ponto.alt) ? `${fmtNum(ponto.alt / exagero)} m` : '';
    linha('Localização', alt).corpo.append(el('div', { class: 'coordenadas fim' },
      el('div', {}, el('small', {}, 'Latitude, longitude'), el('span', {}, fmtGraus(ponto.lat, ponto.lon))),
      el('div', {}, el('small', {}, 'Altitude do terreno'), el('span', {}, alt || '—'))));
  }

  // Rodapé fixo
  ident.corpo.append(rodape([
    ['copiar', 'Copiar', () => navigator.clipboard?.writeText(enderecoCompleto).then(() => aviso('Endereço copiado.'), () => aviso('Não foi possível copiar.', 'alerta'))],
    ['rua', 'Street View', ponto && `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${ponto.lat},${ponto.lon}`],
    ['editar', 'Editar', () => { if (comCadastro) quadro.editar(); else { l4.no.open = true; l4.no.scrollIntoView({ block: 'nearest' }); } }],
    ['poligono', 'Polígono', aoEditarPoligono]]));
}
