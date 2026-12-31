// Desenho dos temas do painel Camadas a partir do banco local (substitui o "export" do servidor).
// Usa Cesium e canvas da página; os dados vêm do núcleo (banco-nucleo.js).
import { Cancelado, NaoSuportado, camposDe, compilarWhere, feicoesParaDesenho, infoCamada, metadados, mx, my } from './banco-nucleo.js';
import { cronometrar } from './desempenho.js';

const Cesium = window.Cesium;

// Quem entrega as feições para desenhar: o núcleo direto, ou os workers (definido pela fachada, banco.js).
let fornecer = (S, camada, ext, campos, { sinal } = {}) => feicoesParaDesenho(S, camada, ext, campos, sinal);
export function definirFornecedorDesenho(fn) { fornecer = fn; }
/** Feições de uma camada do banco para outros desenhos (lotes por classe, particulares.js). */
export const feicoesDoBanco = (...a) => fornecer(...a);

/** Campos que o desenho usa: os do símbolo (renderer) e os citados nos rótulos e nos filtros dos rótulos. */
function camposDoDesenho(meta, info) {
  const todos = camposDe(info);
  if (info._s === 'Mapa_UsoDoSoloNew' && Number(info._id) === 16 && todos.includes('OBJECTID')) return ['OBJECTID', ...camposDoDesenhoBase(meta, info, todos).filter((c) => c !== 'OBJECTID')];
  if (info._s === 'Mapa_UsoDoSoloNew' && Number(info._id) === 14 && todos.includes('objectid')) return ['objectid', ...camposDoDesenhoBase(meta, info, todos).filter((c) => c !== 'objectid')];
  return camposDoDesenhoBase(meta, info, todos);
}
function camposDoDesenhoBase(meta, info, todos) {
  const ren = meta.drawingInfo?.renderer || {};
  const textos = [ren.field1, ren.field2, ren.field3, ren.field,
    ...(meta.drawingInfo?.labelingInfo || []).flatMap((l) => [l.labelExpression, l.where])].filter(Boolean).join(' ');
  const fichas = new Set((textos.match(/[A-Za-z_][\w.]*/g) || []).map((t) => t.toLowerCase()));
  return todos.filter((c) => { const k = c.toLowerCase(); return fichas.has(k) || [...fichas].some((t) => t.endsWith(`.${k}`) || k.endsWith(`.${t}`)); });
}

// ------------------------------------------------------------------ desenho dos temas (substitui o "export")
const PT = 96 / 72; // pontos -> pixels

function corCss(c, alfaExtra = 1) {
  if (!c) return null;
  return `rgba(${c[0]},${c[1]},${c[2]},${((c[3] ?? 255) / 255) * alfaExtra})`;
}

const imagens = new Map();
function imagemDe(sim) {
  const chave = sim.url || sim.imageData?.slice(0, 64) + (sim.imageData?.length || 0);
  if (imagens.has(chave)) return imagens.get(chave);
  const img = new Image();
  const p = new Promise((ok) => { img.onload = () => ok(img); img.onerror = () => ok(null); });
  img.src = sim.imageData ? `data:${sim.contentType || 'image/png'};base64,${sim.imageData}` : sim.url;
  const r = { img, p };
  imagens.set(chave, r);
  return r;
}

/**
 * 1.57: delimitação padrão — linha branca no satélite e preta no mapa — para áreas públicas, imóveis públicos, áreas
 * particulares, cadastro imobiliário, patrimônio histórico e circunscrição (a cor é trocada pelo app conforme o fundo).
 */
export const CONTORNO = { cor: '#FFFFFF' };
/** Altura da câmera (o app atualiza): regras de desenho por altura, como o Cadastro Imobiliário (Proprietário). */
export const ALTURA_DESENHO = { camera: 0 };
// Cadastro Imobiliário (Proprietário) — Mapa_UsoDoSoloNew 1 a 6 (1.66): até 10 km só as linhas; com as cores abaixo de 6 km
const proprietario = (info) => info._s === 'Mapa_UsoDoSoloNew' && Number(info._id) >= 1 && Number(info._id) <= 6;
/** Árvores excluídas ou mudadas de lugar (arvores.js): não são desenhadas no ponto antigo. */
export const ARVORES = { fora: new Set() };
/** Áreas públicas (contornos), para tirar dos Vazios Urbanos e das Glebas o que está sobre área pública (1.81). */
export const AREAS_PUB = { grade: null };
fetch(new URL('../data/cadastro/areas_publicas_contornos.json.gz', import.meta.url)).then(async (r) => {
  const d = JSON.parse(await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).text()); const C = 0.01, grade = new Map();
  for (const aneis of d.areas) { const xs = aneis.flat().map((p) => p[0]), ys = aneis.flat().map((p) => p[1]); const it = { aneis, b: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
    for (let gx = Math.floor(it.b[0] / C); gx <= Math.floor(it.b[2] / C); gx++) for (let gy = Math.floor(it.b[1] / C); gy <= Math.floor(it.b[3] / C); gy++) { const k = `${gx}:${gy}`; if (!grade.has(k)) grade.set(k, []); grade.get(k).push(it); } }
  AREAS_PUB.grade = grade;
}).catch(() => { AREAS_PUB.grade = new Map(); });
const emAreaPublica = (x, y) => { const g = AREAS_PUB.grade; if (!g) return false;
  for (const it of g.get(`${Math.floor(x / 0.01)}:${Math.floor(y / 0.01)}`) || []) {
    if (x < it.b[0] || x > it.b[2] || y < it.b[1] || y > it.b[3]) continue;
    let d = false; for (const a of it.aneis) for (let i = 0, j = a.length - 1; i < a.length; j = i++) if ((a[i][1] > y) !== (a[j][1] > y) && x < ((a[j][0] - a[i][0]) * (y - a[i][1])) / (a[j][1] - a[i][1]) + a[i][0]) d = !d;
    if (d) return true; }
  return false; };
/** Vazios Urbanos sobre área pública (praça, parque, equipamento ou outra): não são desenhados (1.72). */
export const VAZIOS_FORA = { ids: null };
fetch(new URL('../data/cadastro/vazios_urbanos_excluir.json', import.meta.url)).then((r) => r.json()).then((d) => { VAZIOS_FORA.ids = new Set(d.objectid); VAZIOS_FORA.glebas = new Set(d.glebas_objectid || []); }).catch(() => { VAZIOS_FORA.ids = new Set(); VAZIOS_FORA.glebas = new Set(); });
const COM_CONTORNO = { Mapa_UsoDoSoloNew: null, Mapa_Simplifica_Goiania_UsoDoSolo: null, Mapa_PatrimonioHistorico: [0, 1, 2, 4, 6], Mapa_Limites: [3] };
const temContorno = (s, id) => s in COM_CONTORNO && (COM_CONTORNO[s] === null || COM_CONTORNO[s].includes(Number(id)));

const _iconesProprios = new Map();
function iconeProprio(tipo) {
  if (_iconesProprios.has(tipo)) return _iconesProprios.get(tipo);
  const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(48, 48) : Object.assign(document.createElement('canvas'), { width: 48, height: 48 });
  const g = c.getContext('2d');
  if (tipo === 'nascente') {
    g.fillStyle = '#00B0FF'; g.strokeStyle = '#ffffff'; g.lineWidth = 3;
    g.beginPath(); g.moveTo(24, 4); g.bezierCurveTo(24, 4, 8, 24, 8, 31); g.arc(24, 31, 16, Math.PI, 0, true); g.bezierCurveTo(40, 24, 24, 4, 24, 4); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = 'rgba(255,255,255,.55)'; g.beginPath(); g.ellipse(18, 31, 3.5, 6, 0.4, 0, 7); g.fill();
  } else {
    g.fillStyle = '#D50000'; g.strokeStyle = '#ffffff'; g.lineWidth = 3;
    g.beginPath(); g.arc(24, 24, 20, 0, 7); g.fill(); g.stroke();
    g.fillStyle = '#FFEA00'; g.beginPath(); g.moveTo(27, 6); g.lineTo(13, 27); g.lineTo(22, 27); g.lineTo(19, 42); g.lineTo(35, 20); g.lineTo(26, 20); g.closePath(); g.fill();
  }
  _iconesProprios.set(tipo, c);
  return c;
}

/** Ícone de árvore (3: existente), muda (4: plantio previsto/feito) e toco (5: remoção de toco). */
const _iconesArvore = new Map();
function iconeArvore(id) {
  if (_iconesArvore.has(id)) return _iconesArvore.get(id);
  // o desenho dos temas pode rodar num trabalhador (sem document): OffscreenCanvas quando houver
  const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(32, 32) : Object.assign(document.createElement('canvas'), { width: 32, height: 32 });
  const g = c.getContext('2d');
  if (id === 5) { g.fillStyle = '#6d4c41'; g.strokeStyle = '#3e2723'; g.lineWidth = 2; g.beginPath(); g.ellipse(16, 18, 9, 7, 0, 0, 7); g.fill(); g.stroke();
    g.strokeStyle = '#a1887f'; g.beginPath(); g.ellipse(16, 18, 4.5, 3.4, 0, 0, 7); g.stroke(); }
  else {
    const muda = id === 4;
    g.fillStyle = '#5d4037'; g.fillRect(14.5, muda ? 16 : 18, 3, muda ? 13 : 11);
    g.fillStyle = muda ? '#9ccc65' : '#2e7d32'; g.strokeStyle = muda ? '#33691e' : '#1b5e20'; g.lineWidth = 1.6;
    g.beginPath(); g.arc(16, muda ? 13 : 13, muda ? 7.5 : 11, 0, 7); g.fill(); g.stroke();
    if (!muda) { g.fillStyle = 'rgba(255,255,255,.18)'; g.beginPath(); g.arc(12.5, 9.5, 4, 0, 7); g.fill(); }
  }
  _iconesArvore.set(id, c);
  return c;
}

function simboloDe(renderer, valores, campos) {
  if (!renderer) return null;
  const v = (nome) => { if (!nome) return undefined; const k = campos.findIndex((c) => c.toLowerCase() === String(nome).toLowerCase() || c.toLowerCase().endsWith(`.${String(nome).toLowerCase()}`)); return k >= 0 ? valores[k] : undefined; };
  if (renderer.type === 'simple') return renderer.symbol;
  if (renderer.type === 'uniqueValue') {
    const partes = [renderer.field1, renderer.field2, renderer.field3].filter(Boolean).map((f) => { const x = v(f); return x == null ? '<Null>' : String(x).trim(); });
    const chave = partes.join(renderer.fieldDelimiter || ',');
    if (!renderer._mapa) { renderer._mapa = new Map(); for (const u of renderer.uniqueValueInfos || []) renderer._mapa.set(String(u.value).trim(), u.symbol); }
    return renderer._mapa.get(chave) || renderer._mapa.get(partes[0]) || renderer.defaultSymbol || null;
  }
  if (renderer.type === 'classBreaks') {
    const x = +v(renderer.field);
    if (!Number.isFinite(x)) return renderer.defaultSymbol || null;
    let min = renderer.minValue ?? -Infinity;
    for (const c of renderer.classBreakInfos || []) {
      const lo = c.classMinValue ?? min;
      if (x >= lo && x <= c.classMaxValue) return c.symbol;
      min = c.classMaxValue;
    }
    return renderer.defaultSymbol || null;
  }
  return null;
}

function tracejado(estilo, largura) {
  const w = Math.max(1, largura);
  return { esriSLSDash: [4 * w, 3 * w], esriSLSDot: [w, 2 * w], esriSLSDashDot: [4 * w, 2 * w, w, 2 * w], esriSLSDashDotDot: [4 * w, 2 * w, w, 2 * w, w, 2 * w], esriSLSShortDash: [2 * w, 2 * w], esriSLSLongDash: [8 * w, 3 * w] }[estilo] || [];
}

function desenharMarcador(g, sim, px, py, alfa) {
  if (sim.type === 'esriPMS') {
    const { img } = imagemDe(sim);
    if (!img.complete || !img.naturalWidth) return;
    const w = (sim.width || 12) * PT, h = (sim.height || 12) * PT;
    g.save(); g.globalAlpha = alfa; g.translate(px + (sim.xoffset || 0) * PT, py - (sim.yoffset || 0) * PT);
    if (sim.angle) g.rotate(-sim.angle * Math.PI / 180);
    g.drawImage(img, -w / 2, -h / 2, w, h); g.restore();
    return;
  }
  if (sim.type !== 'esriSMS') return;
  const r = ((sim.size || 6) * PT) / 2;
  g.beginPath();
  switch (sim.style) {
    case 'esriSMSSquare': g.rect(px - r, py - r, 2 * r, 2 * r); break;
    case 'esriSMSDiamond': g.moveTo(px, py - r); g.lineTo(px + r, py); g.lineTo(px, py + r); g.lineTo(px - r, py); g.closePath(); break;
    case 'esriSMSTriangle': g.moveTo(px, py - r); g.lineTo(px + r, py + r); g.lineTo(px - r, py + r); g.closePath(); break;
    case 'esriSMSCross': g.moveTo(px - r, py); g.lineTo(px + r, py); g.moveTo(px, py - r); g.lineTo(px, py + r); break;
    case 'esriSMSX': g.moveTo(px - r, py - r); g.lineTo(px + r, py + r); g.moveTo(px + r, py - r); g.lineTo(px - r, py + r); break;
    default: g.arc(px, py, r, 0, 2 * Math.PI);
  }
  const linha = ['esriSMSCross', 'esriSMSX'].includes(sim.style);
  if (!linha && sim.color) { g.fillStyle = corCss(sim.color, alfa); g.fill(); }
  const o = sim.outline;
  if (linha || (o && o.color && o.width)) { g.lineWidth = Math.max(1, (o?.width || 1) * PT); g.strokeStyle = corCss(o?.color || sim.color, alfa); g.stroke(); }
}

const ESCALA_N0 = 591657527.591555 * Math.cos(16.68 * Math.PI / 180); // escala real no nível 0 em Goiânia

export class ProvedorTema {
  /** Desenha as camadas escolhidas de um tema a partir do banco local, como a imagem "export" do portal. */
  constructor({ servico, camadas, retangulo, tamanho = 512, credito, soContorno = false }) {
    this.soContorno = soContorno; // só a linha branca de cada área (contorno intermitente dos Vazios Urbanos)
    this.S = servico;
    this.ids = camadas;
    this._T = tamanho; this._ret = retangulo;
    this._grade = new Cesium.WebMercatorTilingScheme();
    this._erro = new Cesium.Event();
    // Bloco cancelado (saiu da tela durante a navegação) não é erro: o globo pede de novo, sem aviso.
    this._erro.addEventListener((e) => {
      const err = e?.error;
      // 1.29.0: sem "retry" aqui — o Cesium repete o pedido na hora, dentro do mesmo tratamento de erro, e o bloco
      // cancelado de novo virava um laço sem fim que travava a tela (Saneamento, Sistema Viário, Meio Ambiente a 4 km).
      // O bloco cancelado é marcado como cancelado no próprio pedido (requestImage) e o globo o pede de novo depois.
      if (err?.name === 'Cancelado' || err?.name === 'AbortError' || /cancelad/i.test(String(err?.message || e?.message || ''))) { e.retry = false; e.cancelado = true; }
    });
    this._credito = credito ? new Cesium.Credit(credito) : undefined;
    this._metas = null;
  }
  get tileWidth() { return this._T; }
  get tileHeight() { return this._T; }
  get minimumLevel() { return this._ret ? 9 : 0; }
  get maximumLevel() { return 21; }
  get tilingScheme() { return this._grade; }
  get rectangle() { return this._ret || this._grade.rectangle; }
  get tileDiscardPolicy() { return undefined; }
  get errorEvent() { return this._erro; }
  get credit() { return this._credito; }
  get proxy() { return undefined; }
  get hasAlphaChannel() { return true; }
  get ready() { return true; }
  get readyPromise() { return Promise.resolve(true); }
  getTileCredits() { return undefined; }
  pickFeatures() { return undefined; }

  async _carregarMetas() {
    if (this._metas) return this._metas;
    const metas = await Promise.all(this.ids.map(async (id) => ({ id, info: infoCamada(this.S, id), meta: await metadados(this.S, id) })));
    // ArcGIS desenha a camada de id maior primeiro (por baixo)
    // Imóveis Particulares (1.71): o cadastro geral ("Particular" e "Não Identificado") por baixo e os itens específicos
    // por cima — Vazios Urbanos, Glebas e Religioso —, para cada imóvel ficar com uma marcação só.
    const PRIORIDADE = this.S === 'Mapa_UsoDoSoloNew' ? { 4: -3, 6: -3, 11: -3, 16: 1, 14: 2, 5: 3 } : {};
    const pr = (m) => PRIORIDADE[m.id] ?? 0;
    this._metas = metas.filter((m) => m.info && m.meta).sort((a, b) => pr(a) - pr(b) || b.id - a.id);
    for (const m of this._metas) for (const s of this._simbolos(m.meta.drawingInfo?.renderer)) if (s?.type === 'esriPMS' || s?.type === 'esriPFS') imagemDe(s);
    await Promise.all([...imagens.values()].map((i) => i.p));
    return this._metas;
  }

  _simbolos(r) {
    if (!r) return [];
    return [r.symbol, r.defaultSymbol, ...(r.uniqueValueInfos || []).map((u) => u.symbol), ...(r.classBreakInfos || []).map((c) => c.symbol)].filter(Boolean);
  }

  _visivel(meta, nivel, info) {
    // 1.60: Divisas de Macrozona e de Região Administrativa aparecem em qualquer altura
    if (info && info._s === 'Mapa_Limites' && [3, 4, 5, 6].includes(Number(info._id))) return true; // 3: circunscrição do Registro de Imóveis (1.66)
    // 1.90: Patrimônio Histórico em qualquer altura; Glebas (dentro de Vazios Urbanos) a partir de 5 km
    if (info && (info._s === 'Mapa_PatrimonioHistorico' || (info._s === 'Mapa_PontosNotaveis' && Number(info._id) === 3))) return true;
    if (info && info._s === 'Mapa_UsoDoSoloNew' && Number(info._id) === 14) return ALTURA_DESENHO.camera <= 5000;
    if (info && proprietario(info)) return ALTURA_DESENHO.camera <= 5000;
    if (info && info._s === 'Mapa_Sanemanento') return ALTURA_DESENHO.camera <= 10000; // 1.68: redes de esgoto e água abaixo de 10 km // 1.67: aparece com 5 km de altura ou menos
    const escala = ESCALA_N0 / 2 ** nivel;
    if (meta.minScale && escala > meta.minScale) return false;
    if (meta.maxScale && escala < meta.maxScale) return false;
    return true;
  }

  requestImage(x, y, nivel, request) {
    // Passo 7: se o Cesium cancelar o bloco (saiu da tela), o pedido é abortado até o worker.
    const ac = new AbortController();
    const vigia = setInterval(() => { if (request && request.state === Cesium.RequestState.CANCELLED) ac.abort(); }, 100);
    return this._desenhar(x, y, nivel, { sinal: ac.signal, nivel })
      .catch((e) => {
        if (e instanceof Cancelado || ac.signal.aborted) {
          // Pedido cancelado (pela fila do banco ou pelo globo): marcado como cancelado, o Cesium volta o bloco a
          // "não carregado" e o pede de novo no próximo quadro, sem erro nem repetição imediata.
          if (request) request.state = Cesium.RequestState.CANCELLED;
          throw e;
        }
        console.warn('tema local', this.S, e); return this._tela();
      })
      .finally(() => clearInterval(vigia));
  }

  _tela() { const c = document.createElement('canvas'); c.width = c.height = this._T; return c; }

  async _desenhar(x, y, nivel, opcoes = {}) {
    return cronometrar('desenhar', () => this._desenharSemMedida(x, y, nivel, opcoes));
  }

  async _desenharSemMedida(x, y, nivel, opcoes = {}) {
    const metas = await this._carregarMetas();
    const ret = this._grade.tileXYToRectangle(x, y, nivel);
    const ext = [ret.west, ret.south, ret.east, ret.north].map((r) => r * 180 / Math.PI);
    const T = this._T;
    const x0 = mx(ext[0]), x1 = mx(ext[2]), y0 = my(ext[1]), y1 = my(ext[3]);
    const kx = T / (x1 - x0), ky = T / (y1 - y0);
    const pxX = (lon) => (mx(lon) - x0) * kx, pxY = (lat) => (y1 - my(lat)) * ky;
    const folga = (ext[2] - ext[0]) * 0.06;
    const caixa = [ext[0] - folga, ext[1] - folga, ext[2] + folga, ext[3] + folga];
    const tela = this._tela();
    const g = tela.getContext('2d');
    g.lineJoin = 'round'; g.lineCap = 'round';
    const rotulos = [];
    const marcasProprias = []; // ícones próprios desenhados por cima das áreas (ex.: subestação)
    for (const { info, meta } of metas) {
      if (!this._visivel(meta, nivel, info) || !info.geo) continue;
      // Camada densa (esgoto, água, rede elétrica, árvores, lotes do uso do solo — dezenas a centenas de milhares de
      // feições): só de perto, a partir de um nível abaixo do bloco do banco (~3 km de altura). Com "z - 4" (cidade
      // inteira) o Saneamento travava a tela por minutos (1.29.0).
      if (info.z != null && info.zv == null && nivel < info.z - 1) continue;
      // Meio Ambiente (1.42): árvores, plantios e tocos só de perto (nível 16+, ~1,5 km), com ícone próprio do tamanho
      // da copa, para não cobrirem o mapa nem aparecerem fora do lugar ao afastar.
      const historica = info._s === 'Mapa_PatrimonioHistorico' && Number(info._id) === 3; // árvores históricas: ícone de árvore
      const patrimonio = info._s === 'Mapa_PatrimonioHistorico' || (info._s === 'Mapa_PontosNotaveis' && Number(info._id) === 3);
      const proprio = info._s === 'Mapa_MeioAmbiente' && Number(info._id) === 1 ? 'nascente' : info._s === 'Mapa_Energia' && Number(info._id) === 5 ? 'subestacao' : null;
      const arvore = historica || (info._s === 'Mapa_MeioAmbiente' && [3, 4, 5].includes(Number(info._id)));
      if (arvore && !historica && nivel < 14) continue;
      const campos = camposDoDesenho(meta, info);
      let d;
      try { d = await fornecer(info._s, info._id, caixa, campos, opcoes); }
      catch (e) { if (e instanceof Cancelado) throw e; if (e instanceof NaoSuportado || /fora do banco|muitos blocos|grande demais/.test(e?.message || '')) continue; throw e; }
      if (!d || !d.n) continue;
      const ren = meta.drawingInfo?.renderer;
      const alfa = 1 - (meta.drawingInfo?.transparency || 0) / 100;
      const escala = ESCALA_N0 / 2 ** nivel;
      const etiquetas = (meta.drawingInfo?.labelingInfo || []).filter((l) => l.labelExpression && (!l.minScale || escala <= l.minScale) && (!l.maxScale || escala >= l.maxScale))
        .map((l) => ({ l, filtro: (() => { try { return compilarWhere(l.where, campos); } catch { return () => true; } })() }));
      const { xy, partes, inicio, caixas: cx } = d;
      // 1.71: no cadastro de imóveis, várias inscrições (apartamentos, salas) repetem o mesmo contorno do lote: desenha uma vez só
      const unicos = this.S === 'Mapa_UsoDoSoloNew' ? new Set() : null;
      const vaziosFora = this.S === 'Mapa_UsoDoSoloNew' && Number(info._id) === 16 && campos[0] === 'OBJECTID' ? VAZIOS_FORA.ids
        : this.S === 'Mapa_UsoDoSoloNew' && Number(info._id) === 14 && campos[0] === 'objectid' ? VAZIOS_FORA.glebas : null; // glebas sobre área pública (1.81)
      // Vazios Urbanos com as Glebas (1.81): miolo preto a 75% e, numa camada à parte, o contorno branco intermitente
      const vazio = this.S === 'Mapa_UsoDoSoloNew' && [14, 16].includes(Number(info._id));
      // item específico de Imóveis Particulares apaga o que estiver por baixo antes de pintar (sem misturar cores)
      const especifico = this.S === 'Mapa_UsoDoSoloNew' && [5, 14, 16].includes(Number(info._id));
      const tipo = d.geo;
      // Linhas do mesmo símbolo vão num caminho só, riscado uma vez (antes: um stroke por feição).
      const lotesLinha = new Map();
      for (let i = 0; i < d.n; i++) {
        const e0 = cx[i * 4], e1 = cx[i * 4 + 1], e2 = cx[i * 4 + 2], e3 = cx[i * 4 + 3];
        if (e2 < caixa[0] || e0 > caixa[2] || e3 < caixa[1] || e1 > caixa[3]) continue;
        const valores = d.valores[i];
        const p0 = inicio[i], p1 = inicio[i + 1];
        const ini = (k) => (k === 0 ? 0 : partes[k - 1]);
        if (vaziosFora && vaziosFora.has(Number(valores?.[0]))) continue; // vazio sobre área pública
        if (vazio && tipo === 'area') { let sx = 0, sy = 0, nv = 0; for (let a = (p0 === 0 ? 0 : partes[p0 - 1]); a < partes[p0]; a++) { sx += xy[a * 2]; sy += xy[a * 2 + 1]; nv++; }
          if (nv && emAreaPublica(sx / nv, sy / nv)) continue; } // centro sobre área pública: não é imóvel particular
        if (unicos && tipo === 'area') { // contorno idêntico (mesmos vértices): pula
          let sx = 0, sy = 0, nv = 0; for (let a = ini(p0); a < partes[p1 - 1]; a++) { sx += xy[a * 2]; sy += xy[a * 2 + 1]; nv++; }
          const kk = `${(sx / nv).toFixed(7)}:${(sy / nv).toFixed(7)}:${nv}`; if (unicos.has(kk)) continue; unicos.add(kk);
        }
        for (const { l, filtro } of etiquetas) {
          if (!filtro({ valores })) continue;
          const texto = textoDoRotulo(l.labelExpression, valores, campos);
          if (!texto) continue;
          let px, py;
          if (tipo === 'ponto') { const a = ini(p0); [px, py] = [pxX(xy[a * 2]), pxY(xy[a * 2 + 1])]; }
          else if (tipo === 'linha') { const a = ini(p0), b = partes[p0], m = a + Math.floor((b - a) / 2); [px, py] = [pxX(xy[m * 2]), pxY(xy[m * 2 + 1])]; }
          else [px, py] = [pxX((e0 + e2) / 2), pxY((e1 + e3) / 2)];
          rotulos.push({ texto, px, py, sim: l.symbol, ponto: tipo === 'ponto' });
        }
        const sim = simboloDe(ren, valores, campos);
        if (!sim) continue;
        if (proprio && (tipo === 'ponto' || tipo === 'area')) {
          // nascente: gota de água azul; subestação de energia: raio em destaque (1.58)
          const icone = iconeProprio(proprio), t = nivel >= 16 ? 26 : nivel >= 13 ? 20 : 14;
          if (tipo === 'ponto') { for (let k = p0; k < p1; k++) for (let a = ini(k); a < partes[k]; a++) g.drawImage(icone, pxX(xy[a * 2]) - t / 2, pxY(xy[a * 2 + 1]) - t / 2, t, t); continue; }
          // área (subestação): desenha a área normalmente e põe o ícone no centro
          let sx = 0, sy = 0, n = 0; for (let k = p0; k < p1; k++) for (let a = ini(k); a < partes[k]; a++) { sx += pxX(xy[a * 2]); sy += pxY(xy[a * 2 + 1]); n++; }
          if (n) marcasProprias.push([icone, sx / n - t / 2, sy / n - t / 2, t]);
        }
        if (tipo === 'ponto' && arvore) {
          const icone = iconeArvore(historica ? 3 : Number(info._id)), t = historica ? (nivel >= 17 ? 22 : 16) : nivel >= 19 ? 18 : nivel >= 18 ? 14 : nivel >= 17 ? 10 : nivel >= 16 ? 7 : nivel >= 15 ? 5 : 4;
          const fora = !historica && ARVORES.fora.size ? ARVORES.fora : null;
          for (let k = p0; k < p1; k++) for (let a = ini(k); a < partes[k]; a++) {
            if (fora) { // tolerância de 1 m no arredondamento
              const X = Math.round(xy[a * 2]), Y = Math.round(xy[a * 2 + 1]); let some = false;
              for (let dx = -1; dx <= 1 && !some; dx++) for (let dy = -1; dy <= 1; dy++) if (fora.has(`${X + dx}|${Y + dy}`)) { some = true; break; }
              if (some) continue;
            }
            g.drawImage(icone, pxX(xy[a * 2]) - t / 2, pxY(xy[a * 2 + 1]) - t / 2, t, t);
          }
          continue;
        }
        if (tipo === 'ponto') { for (let k = p0; k < p1; k++) for (let a = ini(k); a < partes[k]; a++) desenharMarcador(g, sim, pxX(xy[a * 2]), pxY(xy[a * 2 + 1]), alfa); continue; }
        if (tipo === 'area') {
          if (patrimonio) { // 1.90: de longe, o imóvel tombado (menor que 5 px) vira um quadro visível; a árvore histórica, o ícone
            const px = pxX((e0 + e2) / 2), py = pxY((e1 + e3) / 2);
            if (historica) { const t = nivel >= 17 ? 22 : 16; marcasProprias.push([iconeArvore(3), px - t / 2, py - t / 2, t]); continue; }
            if (Math.max(pxX(e2) - pxX(e0), pxY(e1) - pxY(e3)) < 5) { g.fillStyle = corCss(sim.color || [230, 76, 0, 255]); g.strokeStyle = '#000000'; g.lineWidth = 0.8; g.beginPath(); g.rect(px - 2.5, py - 2.5, 5, 5); g.fill(); g.stroke(); continue; }
          }
          g.beginPath();
          for (let k = p0; k < p1; k++) {
            const a0 = ini(k), a1 = partes[k];
            tracar(g, xy, a0, a1, pxX, pxY, T);
            g.closePath();
          }
          if (sim.type === 'esriPFS') {
            const { img } = imagemDe(sim);
            if (img.naturalWidth) { g.save(); g.globalAlpha = alfa; g.fillStyle = g.createPattern(img, 'repeat'); g.fill('evenodd'); g.restore(); }
          } else if (this.soContorno) {
            g.lineWidth = 1.6; g.strokeStyle = '#FFFFFF'; g.stroke(); continue;
          } else if (vazio) {
            g.save(); g.globalCompositeOperation = 'destination-out'; g.fillStyle = '#000'; g.fill('evenodd'); g.restore();
            g.fillStyle = 'rgba(0,0,0,0.75)'; g.fill('evenodd'); continue;
          } else if (sim.color && sim.style !== 'esriSFSNull') {
            if (especifico) { g.save(); g.globalCompositeOperation = 'destination-out'; g.fillStyle = '#000'; g.fill('evenodd'); g.restore(); }
            g.fillStyle = corCss(sim.color, alfa * (sim.style && sim.style !== 'esriSFSSolid' ? 0.45 : 1));
            g.fill('evenodd');
          }
          const o = sim.outline;
          if (temContorno(info._s, info._id)) { g.lineWidth = 1.4; g.strokeStyle = CONTORNO.cor; g.stroke(); }
          else if (o && o.color && o.width && o.style !== 'esriSLSNull') { g.setLineDash(tracejado(o.style, o.width * PT)); g.lineWidth = Math.max(0.6, o.width * PT); g.strokeStyle = corCss(o.color, alfa); g.stroke(); g.setLineDash([]); }
        } else {
          const linha = sim.type === 'esriSLS' ? sim : sim.outline || sim;
          if (linha.style === 'esriSLSNull' || !linha.color) continue;
          const chave = `${linha.style}|${linha.width}|${linha.color}`;
          let lote = lotesLinha.get(chave);
          if (!lote) lotesLinha.set(chave, (lote = { linha, caminho: new Path2D() }));
          for (let k = p0; k < p1; k++) {
            const a0 = ini(k), a1 = partes[k];
            tracar(lote.caminho, xy, a0, a1, pxX, pxY, T);
          }
        }
      }
      for (const { linha, caminho } of lotesLinha.values()) {
        g.setLineDash(tracejado(linha.style, (linha.width || 1) * PT));
        // Saneamento: linhas finas, para mostrar a rede sem cobrir o mapa
        g.lineWidth = this.S === 'Mapa_Sanemanento' ? (nivel >= 17 ? 1.4 : nivel >= 15 ? 1.1 : 0.8) : Math.max(0.6, (linha.width || 1) * PT);
        g.strokeStyle = corCss(linha.color, alfa);
        g.stroke(caminho);
        g.setLineDash([]);
      }
    }
    // rótulos por cima de tudo, sem sobreposição. A conferência de sobreposição usa uma grade de 32 px (antes cada
    // rótulo era comparado com todos os anteriores: com milhares de nomes de rua por bloco o Sistema Viário travava).
    const grade = new Map(), CEL = 32;
    const livre = (c) => {
      for (let i = Math.floor(c[0] / CEL); i <= Math.floor(c[2] / CEL); i++) for (let j = Math.floor(c[1] / CEL); j <= Math.floor(c[3] / CEL); j++) {
        for (const b of grade.get(i * 1000 + j) || []) if (c[0] < b[2] && c[2] > b[0] && c[1] < b[3] && c[3] > b[1]) return false;
      }
      return true;
    };
    const guardar = (c) => {
      for (let i = Math.floor(c[0] / CEL); i <= Math.floor(c[2] / CEL); i++) for (let j = Math.floor(c[1] / CEL); j <= Math.floor(c[3] / CEL); j++) {
        const k = i * 1000 + j; let l = grade.get(k); if (!l) grade.set(k, (l = [])); l.push(c);
      }
    };
    for (const [icone, x, y, t] of marcasProprias) g.drawImage(icone, x, y, t, t);
    for (const r of rotulos) {
      if (r.px < -50 || r.py < -20 || r.px > T + 50 || r.py > T + 20) continue;
      const ts = r.sim || {};
      const tam = ((ts.font?.size || 8) * PT);
      g.font = `${ts.font?.style === 'italic' ? 'italic ' : ''}${ts.font?.weight === 'bold' ? '700 ' : '500 '}${tam}px ${ts.font?.family ? `"${ts.font.family}", ` : ''}system-ui, sans-serif`;
      const w = g.measureText(r.texto).width;
      const x = r.ponto ? r.px + 4 + (ts.xoffset || 0) * PT : r.px - w / 2, y = r.ponto ? r.py - 4 - (ts.yoffset || 0) * PT : r.py + tam / 3;
      const c = [x - 2, y - tam, x + w + 2, y + 3];
      if (c[0] < 0 || c[1] < 0 || c[2] > T || c[3] > T || !livre(c)) continue;
      guardar(c);
      g.lineJoin = 'round';
      g.lineWidth = Math.max(2.5, (ts.haloSize || 1.5) * PT * 1.6);
      g.strokeStyle = ts.haloColor ? corCss(ts.haloColor) : 'rgba(255,255,255,.9)';
      g.strokeText(r.texto, x, y);
      g.fillStyle = corCss(ts.color || [0, 0, 0, 255]);
      g.fillText(r.texto, x, y);
    }
    return tela;
  }
}

/**
 * Traça um anel/linha no canvas só com o que importa para o bloco: pontos a menos de ~0,6 px do anterior são
 * descartados e trechos inteiros fora do bloco, do mesmo lado, viram um segmento só (o desenho dentro do bloco é o
 * mesmo, inclusive o preenchimento par-ímpar). Sem isso, polígonos enormes (setores da COMURG, Macrozonas) eram
 * traçados inteiros, com dezenas de milhares de vértices, em cada bloco — e a camada não terminava de carregar.
 */
export function tracar(t, xy, a0, a1, fx, fy, T) {
  const lo = -64, hi = T + 64;
  const cod = (X, Y) => (X < lo ? 1 : X > hi ? 2 : 0) | (Y < lo ? 4 : Y > hi ? 8 : 0);
  let lx = 0, ly = 0, lado = 0, px = 0, py = 0, pend = false;
  for (let a = a0; a < a1; a++) {
    const X = fx(xy[a * 2]), Y = fy(xy[a * 2 + 1]);
    if (a === a0) { t.moveTo(X, Y); lx = X; ly = Y; lado = cod(X, Y); continue; }
    const c = cod(X, Y), r = lado & c, ultimo = a === a1 - 1;
    if (r && !ultimo) { lado = r; px = X; py = Y; pend = true; continue; }
    if (pend) { t.lineTo(px, py); lx = px; ly = py; pend = false; }
    if (!ultimo && Math.abs(X - lx) < 0.6 && Math.abs(Y - ly) < 0.6) continue;
    t.lineTo(X, Y); lx = X; ly = Y; lado = c;
  }
}

/** Texto do rótulo a partir da expressão do ArcGIS ("[campo]" e concatenações simples). */
function textoDoRotulo(expr, valores, campos) {
  const v = (nome) => { const n = nome.toLowerCase(); const k = campos.findIndex((c) => c.toLowerCase() === n || c.toLowerCase().endsWith(`.${n.split('.').pop()}`)); return k >= 0 ? valores[k] : ''; };
  const t = String(expr).replace(/\[([^\]]+)\]/g, (_, c) => String(v(c) ?? '').trim())
    .replace(/\s*&\s*/g, '').replace(/"\s*"/g, ' ').replace(/^"|"$/g, '').replace(/\bvbnewline\b/gi, ' ').trim();
  return t.length > 60 ? `${t.slice(0, 58)}…` : t;
}

