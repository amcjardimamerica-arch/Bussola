// Mapa desenhado no navegador a partir dos dados vetoriais do Mapa Fácil:
//
// - ProvedorVetorial, modo "mapa": fundo abstrato, sem fotos, no espírito do mapa
//   do Google Earth — quadras, ruas com hierarquia e nomes, relevo sombreado e
//   nomes de bairro. Modo "sobre": só nomes e traçados, transparente, por cima do satélite.
// - ProvedorLotes: os lotes de um ou mais bairros escolhidos, carregados sob demanda
//   e desenhados aqui mesmo, sem pedir o mapa de Goiânia inteira ao servidor.
import { CFG } from './config.js';
import { cronometrarSinc, contadores } from './desempenho.js';
import { consultarOuServidor } from './banco.js';

const Cesium = window.Cesium;
const MUNDO = 20037508.342789244;
const NIVEL_MINIMO = 9;
// Aproximação progressiva, como no Mapa Fácil: primeiro as divisas dos bairros, depois as
// quadras, depois quadras e lotes. Os números aparecem e crescem conforme a aproximação.
export const NIVEIS = { bairros: 11, quadras: 15, numeroQuadra: 16, lotes: 17, numeroLote: 17 };
// Aparecimento pela altura da câmera (a mesma do rodapé): quadras e lotes a partir de 5 km para baixo,
// número da quadra a partir de 4 km e número do lote a partir de 2,5 km (com 3 km não cabiam todos). O nível mínimo do bloco evita pedir a
// cidade inteira de uma vez quando a câmera está inclinada.
export const ALTURA = { camera: Infinity };
// 1.53: quadras e linhas dos lotes até 5 km; números dos lotes até 2 km
// 1.90: Base Cadastral — até 3 km: lotes, número predial oficial e todas as ruas; até 5 km: quadras, segmentos e só as
// avenidas principais; qualquer altura: divisas e nomes dos bairros. `lotes` e `numeroLote` valem para os lotes por bairro.
export const LIMITE_ALTURA = { quadras: 5000, lotes: 5000, numeroQuadra: 5000, numeroLote: 2000, lotesBase: 3000, numeroLoteBase: 3000, npo: 3000, ruas: 3000, avenidas: 5000 };
const NIVEL_MINIMO_DE = { quadras: 13, lotes: 14, numeroQuadra: 14, numeroLote: 15, lotesBase: 14, numeroLoteBase: 15, npo: 15 };
export const mostraNaAltura = (item, nivel) => ALTURA.camera <= LIMITE_ALTURA[item] && nivel >= NIVEL_MINIMO_DE[item];
/** Faixa de altura: muda quando a câmera cruza 5, 4 ou 3 km (então os mapas desenhados são refeitos). */
/**
 * Filtro de bairros do painel Bairros: com ele ligado, o mapa desenha quadras, lotes e números de quadra só dentro
 * dos bairros marcados (Jardim América e/ou Nova Suíça). `aneis` são anéis em Web Mercator; null = cidade inteira.
 */
/** Centro exato (centroide de área) de um anel; se a área for nula, a média dos vértices. */
export function centroDoAnel(anel) {
  let A = 0, cx = 0, cy = 0;
  const [x0, y0] = anel[0];
  for (let i = 0, j = anel.length - 1; i < anel.length; j = i++) {
    const xi = anel[i][0] - x0, yi = anel[i][1] - y0, xj = anel[j][0] - x0, yj = anel[j][1] - y0;
    const c = xj * yi - xi * yj;
    A += c; cx += (xj + xi) * c; cy += (yj + yi) * c;
  }
  if (Math.abs(A) < 1e-9) { let sx = 0, sy = 0; for (const [a, b] of anel) { sx += a; sy += b; } return [sx / anel.length, sy / anel.length]; }
  return [x0 + cx / (3 * A), y0 + cy / (3 * A)];
}
/** Tamanho da letra do marcador de quadra (px de tela), pela altura da câmera — o mesmo em quadras.js. */
export const pxMarcadorQuadra = (h) => (h <= 700 ? 12 : h <= 1500 ? 11 : h <= 3500 ? 10 : 8);

export const FILTRO_BAIRROS = { aneis: null, ext: null, semNumeroDeLote: false };
/** Caixas (em Web Mercator) dos marcadores de número de quadra: o número do lote que cairia embaixo é deslocado. */
function marcasDeQuadra(quadras, q, pxM) {
  return quadras.map((f) => {
    const a = f.geometry?.rings?.[0], nq = String(f.attributes?.nm_qdr || '').trim();
    if (!a || !nq) return null;
    const [cx, cy] = centroDoAnel(a);
    const w = (nq.length * pxM * 0.62 + pxM) / 2 + 2, h = pxM * 0.75 + 2;
    return { x: q.x(cx), y: q.y(cy), w, h };
  }).filter(Boolean);
}
/**
 * Camadas da Base Cadastral (Feature_Base) controladas por cada opção — também entram na ficha do clique.
 * Lote (0), quadra (1) e bairro (2) entram sempre na ficha, para o clique selecionar o que aparece no mapa.
 */
/** "Ruas e quadras" do painel de fundos ligado (o app atualiza). */
export const REALCE = { ligado: false };
export const CAMADAS_DA_OPCAO = { areasVerdes: 4, imoveisPublicos: 4, npo: 5, atividades: 9 };
/** Área pública verde (praça, área verde, parque, reserva) x imóvel público (os demais destinos). */
// 1.72: classificação de cada área pública (pacote de pendências 05/12/2026) e parques que faltam na camada de Área
// Pública. Classes: v = praça, parque, canteiro ou jardim; e = imóvel fechado com serviço público; o = demais.
export const AREAS = { classes: null, parques: null };
const R_A = 6378137, mxA = (lon) => (lon * Math.PI / 180) * R_A, myA = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI / 180) / 2)) * R_A;
export const carregarAreas = () => (AREAS._p ||= Promise.all([
  fetch('data/cadastro/areas_publicas_classes.json').then((r) => r.json()).then((d) => { AREAS.classes = d.areas; }).catch(() => { AREAS.classes = {}; }),
  fetch('data/cadastro/demais_areas_publicas.json').then((r) => r.json()).then((d) => { AREAS.demais = new Set(d.objectid); }).catch(() => { AREAS.demais = new Set(); }),
  fetch('data/cadastro/npo_invalidos.json').then((r) => r.json()).then((d) => { AREAS.npoFora = new Set(d.objectid); AREAS.npoDetalhe = d.detalhe; }).catch(() => { AREAS.npoFora = new Set(); }),
  fetch('data/cadastro/parques_faltantes.geojson').then((r) => r.json()).then((d) => {
    AREAS.parques = d.features.map((f) => (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates).flat().map((anel) => anel.map(([x, y]) => [mxA(x), myA(y)])));
  }).catch(() => { AREAS.parques = []; }),
]));
// Segmentos de logradouro unificados (1.80): carregados uma vez, com índice em grade (células de 2 km)
export const SEGMENTOS = { lista: null, grade: null,
  noRetangulo(ret) {
    const C = 2000, out = new Set();
    for (let gx = Math.floor(ret.west / C); gx <= Math.floor(ret.east / C); gx++) for (let gy = Math.floor(ret.south / C); gy <= Math.floor(ret.north / C); gy++)
      for (const x of this.grade.get(`${gx}:${gy}`) || []) if (!(x.b[2] < ret.west || x.b[0] > ret.east || x.b[3] < ret.south || x.b[1] > ret.north)) out.add(x);
    return [...out];
  } };
// Nomes das avenidas e eixos principais de 10 a 5 km (1.84): usa como REFERÊNCIA o levantamento de Vias e Mobilidade →
// Avenidas e Eixos Principais (data/transporte/eixos.json), sem desenhar o traçado — só os nomes
export const EIXOS = { lista: null, grade: null };
export const carregarEixos = () => (EIXOS._p ||= fetch('data/transporte/eixos.json').then((r) => r.json()).then((d) => {
  const C = 3000, grade = new Map();
  EIXOS.lista = d.eixos.filter((e) => e.n && e.p?.length > 1).map((e) => { const m = e.p.map(([x, y]) => [mxA(x), myA(y)]); const xs = m.map((q) => q[0]), ys = m.map((q) => q[1]);
    const it = { geometry: { paths: [m] }, attributes: { nm: e.n, in_hie: e.h }, b: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
    for (let gx = Math.floor(it.b[0] / C); gx <= Math.floor(it.b[2] / C); gx++) for (let gy = Math.floor(it.b[1] / C); gy <= Math.floor(it.b[3] / C); gy++) { const k = `${gx}:${gy}`; if (!grade.has(k)) grade.set(k, []); grade.get(k).push(it); }
    return it; });
  EIXOS.grade = grade;
}).catch(() => { EIXOS.lista = []; EIXOS.grade = new Map(); }));
carregarEixos();
export const carregarSegmentos = () => (SEGMENTOS._p ||= fetch('data/segmentos/segmentos.json.gz').then(async (r) => {
  const d = JSON.parse(await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).text());
  const C = 2000, grade = new Map();
  const lista = d.itens.map(([v, partes]) => {
    const a = Object.fromEntries(d.campos.map((c, i) => [c, v[i]]));
    const m = partes.map((p) => p.map(([x, y]) => [mxA(x), myA(y)])), xs = m.flat().map((q) => q[0]), ys = m.flat().map((q) => q[1]);
    const it = { a, ll: partes, m, b: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
    for (let gx = Math.floor(it.b[0] / C); gx <= Math.floor(it.b[2] / C); gx++) for (let gy = Math.floor(it.b[1] / C); gy <= Math.floor(it.b[3] / C); gy++) {
      const k = `${gx}:${gy}`; if (!grade.has(k)) grade.set(k, []); grade.get(k).push(it); }
    return it;
  });
  SEGMENTOS.grade = grade; SEGMENTOS.lista = lista;
  return lista;
}).catch(() => null));
export const ehAreaVerde = (a = {}) => /AREAS VERDES|PARQUES|RESERVAS ECOL/i.test(a.nm_grupo_d || '') || /PRA[CÇ]A|AREA VERDE|PARQUE|BOSQUE/i.test(a.nm_destin || '');
export function idsDaFicha() {
  const ids = [0, 1, 2];
  if (BASE.ligado) for (const [k, id] of Object.entries(CAMADAS_DA_OPCAO)) if (BASE[k]) ids.push(id);
  return [...new Set(ids)].sort((a, b) => a - b);
}
/**
 * Opções da Base Cadastral (painel Camadas): controlam o desenho cadastral na cidade inteira — nomes de rua,
 * quadras, lotes, divisas e nomes de bairro, áreas públicas (verde #00FF00, contorno branco) e atividades econômicas.
 */
// 1.34: o mapa abre limpo — nada da Base Cadastral (nem o destaque das avenidas) aparece sem ser escolhido.
// As escolhas da pessoa ficam guardadas (chave nova: as antigas, que ligavam tudo por padrão, não valem mais).
// 1.65: ao abrir, nada marcado — as escolhas valem só enquanto o sistema está aberto (não são lembradas de uma
// abertura para a outra, para o mapa e o painel começarem sempre limpos).
export const BASE = { ligado: false, ruas: false, quadras: false, lotes: false, divisas: false, nomesBairros: false, areasVerdes: false, imoveisPublicos: false,
  atividades: false, npo: false, avenidas: false, segmentos: false };
export const gravarBase = () => {}; // mantido para os chamadores; nada é guardado
const baseVe = (k) => BASE.ligado && BASE[k];
function dentroAneis(aneis, x, y) {
  let d = false;
  for (const a of aneis) {
    for (let i = 0, j = a.length - 1; i < a.length; j = i++) {
      const [xi, yi] = a[i], [xj, yj] = a[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) d = !d;
    }
  }
  return d;
}
/** A feição (polígono) entra no filtro pelo ponto médio do primeiro anel. */
export function passaFiltro(f) {
  if (!FILTRO_BAIRROS.aneis) return true;
  const anel = f.geometry?.rings?.[0];
  if (!anel) return false;
  let sx = 0, sy = 0;
  for (const [a, b] of anel) { sx += a; sy += b; }
  return FILTRO_BAIRROS.aneis.some((an) => dentroAneis(an, sx / anel.length, sy / anel.length));
}
/** O bloco do mapa toca a área dos bairros filtrados? (evita consultar fora dela) */
export function blocoNoFiltro(ret) {
  const e = FILTRO_BAIRROS.ext;
  return !e || (ret.west < e[2] && ret.east > e[0] && ret.south < e[3] && ret.north > e[1]);
}

// faixas onde o desenho muda (refaz os blocos ao cruzar): 5 km, 3 km, 2,5 km e 2 km (números dos lotes e predial, 1.55.1)
export const faixaAltura = (h) => (h > 10000 ? -1 : h > 5000 ? 0 : h > 3000 ? 1 : h > 2500 ? 2 : h > 2000 ? 3 : 4);

// ---------------------------------------------------------------- fila de pedidos
/** Limita as consultas simultâneas ao servidor municipal (não o sobrecarrega). */
class Fila {
  constructor(maximo) { this.maximo = maximo; this.ativos = 0; this.espera = []; }
  rodar(tarefa, cancelada = () => false) {
    return new Promise((ok, erro) => {
      const iniciar = () => {
        if (cancelada()) { contadores.cancelados++; erro(new Error('cancelado')); this._proximo(); return; }
        this.ativos++;
        tarefa().then(ok, erro).finally(() => { this.ativos--; this._proximo(); });
      };
      if (this.ativos < this.maximo) iniciar(); else this.espera.push(iniciar);
    });
  }
  _proximo() { if (this.espera.length && this.ativos < this.maximo) this.espera.pop()(); } // o mais recente primeiro
}
export const filaMunicipal = new Fila(4);

async function consultar(camada, parametros, cancelada) {
  return filaMunicipal.rodar(async () => {
    // Passo 7: sinal e nível vêm do bloco pedido pelo Cesium (pendurados na função "cancelada").
    const d = await consultarOuServidor('Feature_Base', camada, parametros, { sinal: cancelada?.sinal, nivel: cancelada?.nivel });
    return d.features || [];
  }, cancelada);
}

// ------------------------------------------------------------------------ estilos
/** Classe viária pelo campo in_hie da base municipal. */
export function classeVia(hie) {
  const h = Number(hie) || 0;
  if (h >= 50) return 'expressa';
  if (h >= 31) return 'arterial';
  if (h >= 21) return 'coletora';
  return 'local';
}
const LARGURA_M = { local: 9, coletora: 13, arterial: 19, expressa: 26 };
const LARGURA_MIN = { local: 0.9, coletora: 1.4, arterial: 2.2, expressa: 2.8 };
const ORDEM = ['local', 'coletora', 'arterial', 'expressa'];

const ESTILO = {
  mapa: {
    fundo: '#e9e4da', urbano: '#efebe3', quadra: '#f7f4ee', quadraBorda: '#dcd5c8',
    via: { local: ['#d3ccbf', '#ffffff'], coletora: ['#cdc3b1', '#ffffff'], arterial: ['#e0bd62', '#ffe7a0'], expressa: ['#d49a3a', '#fbcf74'] },
    texto: '#4f545b', halo: 'rgba(255,255,255,.95)', bairro: '#857a69', quadraTexto: '#8f8574', divisa: '#9c8f7a',
    loteBorda: '#cfc6b6', loteTexto: '#7d7465',
  },
  sobre: {
    quadraBorda: 'rgba(255,255,255,.42)',
    via: { local: [null, 'rgba(255,255,255,.30)'], coletora: [null, 'rgba(255,255,255,.45)'], arterial: ['rgba(0,0,0,.25)', 'rgba(255,214,90,.6)'], expressa: ['rgba(0,0,0,.25)', 'rgba(255,185,70,.7)'] },
    viaSemDestaque: { arterial: [null, 'rgba(255,255,255,.5)'], expressa: [null, 'rgba(255,255,255,.55)'] },
    texto: '#ffffff', halo: 'rgba(0,0,0,.85)', bairro: '#ffe9a8', quadraTexto: '#ffffff', divisa: 'rgba(255,233,168,.85)',
    loteBorda: 'rgba(255,255,255,.62)', loteTexto: 'rgba(255,255,255,.92)',
  },
};

/** Nome de logradouro legível: "R C 212" -> "R. C-212", "AV T 63" -> "Av. T-63". */
export function nomeVia(nm) {
  const s = String(nm || '').trim().replace(/\s+/g, ' ');
  if (!s) return '';
  const m = s.match(/^(R|AV|Av|AL|Al|PÇA|Pça|PÇ|Pç|RDV|VIA|Via|TR|TRV|Trv|VL|Vla|ETR|EST|Est|VD|VDP|Vdp|ACS|VEL|PAS)\s+(.*)$/);
  const tipos = { R: 'R.', AV: 'Av.', Av: 'Av.', AL: 'Al.', Al: 'Al.', 'PÇA': 'Pç.', 'Pça': 'Pç.', 'PÇ': 'Pç.', 'Pç': 'Pç.', RDV: 'Rod.', VIA: 'Via', Via: 'Via',
    TR: 'Tv.', TRV: 'Tv.', Trv: 'Tv.', VL: 'Vl.', Vla: 'Vl.', ETR: 'Estr.', EST: 'Estr.', Est: 'Estr.', VD: 'Vd.', VDP: 'Vd.', Vdp: 'Vd.', ACS: 'Ac.', VEL: 'Vel.', PAS: 'Pass.' };
  if (!m) return s;
  const resto = m[2].replace(/^([A-Z]{1,3}) (\d+[A-Z]?)$/, '$1-$2');
  return `${tipos[m[1]] || m[1]} ${resto}`;
}

// ------------------------------------------------------------------ geometria
export class Quadro {
  constructor(ret, T) {
    this.o = ret.west; this.n = ret.north; this.T = T;
    this.kx = T / (ret.east - ret.west); this.ky = T / (ret.north - ret.south);
    this.mpp = (ret.east - ret.west) / T;
  }
  x(v) { return (v - this.o) * this.kx; }
  y(v) { return (this.n - v) * this.ky; }
  caminho(g, partes) {
    for (const p of partes) {
      if (!p.length) continue;
      g.moveTo(this.x(p[0][0]), this.y(p[0][1]));
      for (let i = 1; i < p.length; i++) g.lineTo(this.x(p[i][0]), this.y(p[i][1]));
    }
  }
}

/** Ponto e ângulo no meio de uma linha (em pixels), para o rótulo seguir a rua. */
function meioDaLinha(q, partes, fracao = 0.5) {
  let melhor = null;
  for (const p of partes) {
    const pts = p.map(([x, y]) => [q.x(x), q.y(y)]);
    let total = 0;
    for (let i = 1; i < pts.length; i++) total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    if (!melhor || total > melhor.total) melhor = { pts, total };
  }
  if (!melhor || melhor.total < 1) return null;
  let alvo = melhor.total * fracao;
  const { pts } = melhor;
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1], [bx, by] = pts[i];
    const d = Math.hypot(bx - ax, by - ay);
    if (alvo <= d || i === pts.length - 1) {
      const t = d ? Math.min(1, alvo / d) : 0;
      let ang = Math.atan2(by - ay, bx - ax);
      if (ang > Math.PI / 2) ang -= Math.PI; else if (ang < -Math.PI / 2) ang += Math.PI;
      return { x: ax + (bx - ax) * t, y: ay + (by - ay) * t, ang, total: melhor.total };
    }
    alvo -= d;
  }
  return null;
}

/**
 * Número do lote sempre desenhado (nenhum some): a fonte se ajusta ao tamanho do lote na tela, com mínimo legível.
 */
/**
 * 1.73: números dentro do lote, centralizados e sem passar da divisa. Mede o vão do lote no centro (largura na
 * horizontal e altura na vertical que passam pelo centro) e encolhe a fonte até caber. Com os dois números, o do lote
 * vai na metade de cima e o predial na de baixo, cada um com metade da altura. Lote: branco com contorno preto;
 * predial: preto com contorno branco.
 */
function vaoNoLote(anel, x, y) {
  const cortes = (fixo, i, j) => { const v = []; for (let k = 0, m = anel.length - 1; k < anel.length; m = k++) {
    const a = anel[m], b = anel[k]; if ((a[i] > fixo) !== (b[i] > fixo)) v.push(a[j] + ((fixo - a[i]) * (b[j] - a[j])) / (b[i] - a[i])); } return v.sort((p, q) => p - q); };
  const intervalo = (v, c) => { for (let k = 0; k + 1 < v.length; k += 2) if (c >= v[k] && c <= v[k + 1]) return [v[k], v[k + 1]]; return v.length >= 2 ? [v[0], v[1]] : null; };
  const hx = intervalo(cortes(y, 1, 0), x); const cx = hx ? (hx[0] + hx[1]) / 2 : x;
  const vy = intervalo(cortes(cx, 0, 1), y); const cy = vy ? (vy[0] + vy[1]) / 2 : y;
  const hx2 = intervalo(cortes(cy, 1, 0), cx);
  return { cx, cy, w: hx2 ? hx2[1] - hx2[0] : 0, h: vy ? vy[1] - vy[0] : 0 };
}
export function numerosNoLote(g, anelPx, x, y, lote, predial, max = 14) {
  const v = vaoNoLote(anelPx, x, y);
  if (v.w < 6 || v.h < 6) return;
  const linhas = [lote && { t: lote, fundo: '#000000', letra: '#FFFFFF' }, predial && { t: predial, fundo: '#FFFFFF', letra: '#000000' }].filter(Boolean);
  if (!linhas.length) return;
  // 1.78: o MAIOR tamanho que cabe no lote sem passar da divisa (até um teto por altura); com o número do lote e o
  // predial juntos, os dois são reduzidos para caberem um em cima do outro no mesmo lote, no mesmo tamanho.
  const altLinha = (v.h * 0.86) / linhas.length;
  g.save(); g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  g.font = '800 10px system-ui, sans-serif';
  const w10 = Math.max(...linhas.map((l) => g.measureText(l.t).width)) || 1;
  const px = Math.min(max, altLinha * 0.92, (v.w * 0.88 * 10) / w10);
  if (px < 5) { g.restore(); return; } // nem o mínimo cabe: aparece ao aproximar
  g.font = `800 ${px.toFixed(1)}px system-ui, sans-serif`; g.lineWidth = Math.max(1.6, Math.min(3, px / 6.5)); // contorno fino: não engole o número
  const passo = Math.min(altLinha, px * 1.12);
  linhas.forEach((l, i) => { const yy = v.cy + (i - (linhas.length - 1) / 2) * passo;
    g.strokeStyle = l.fundo; g.strokeText(l.t, v.cx, yy); g.fillStyle = l.letra; g.fillText(l.t, v.cx, yy); });
  g.restore();
}

export function numeroNoLote(g, texto, cx, cy, larguraPx, alturaPx, { cor, halo, max = 14, min = 7 }) {
  const px = Math.max(min, Math.min(max, (larguraPx * 0.85) / Math.max(1, texto.length * 0.6), alturaPx * 0.6));
  g.save();
  g.font = `600 ${px.toFixed(1)}px system-ui, "Segoe UI", Roboto, sans-serif`;
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  if (BASE.ligado) {
    // quadro branco com número preto: o inverso da etiqueta do número predial (1.56)
    // 1.67: só o número, preto com contorno branco
    g.lineJoin = 'round'; g.lineWidth = Math.max(2.4, px / 3.5); g.strokeStyle = '#FFFFFF'; g.strokeText(texto, cx, cy);
    g.fillStyle = '#000000'; g.fillText(texto, cx, cy);
    g.restore();
    return;
  }
  g.lineWidth = Math.max(2, px / 4); g.strokeStyle = halo; g.strokeText(texto, cx, cy);
  g.fillStyle = cor; g.fillText(texto, cx, cy);
  g.restore();
}

/** Desenha rótulos sem sobreposição e sem cortar na borda do bloco. */
class Rotulos {
  constructor(g, T) { this.g = g; this.T = T; this.caixas = []; this.nomes = []; }
  _livre(c, folga = 3) {
    if (c.x0 < 2 || c.y0 < 2 || c.x1 > this.T - 2 || c.y1 > this.T - 2) return false;
    return !this.caixas.some((b) => c.x0 < b.x1 + folga && c.x1 > b.x0 - folga && c.y0 < b.y1 + folga && c.y1 > b.y0 - folga);
  }
  texto(t, x, y, { ang = 0, fonte, cor, halo, distanciaNome = 0, forcar = false }) {
    const g = this.g;
    g.font = fonte;
    const w = g.measureText(t).width, h = parseFloat(fonte.match(/(\d+(?:\.\d+)?)px/)[1]);
    const cos = Math.abs(Math.cos(ang)), sen = Math.abs(Math.sin(ang));
    const meiaL = (w * cos + h * sen) / 2 + 2, meiaA = (w * sen + h * cos) / 2 + 2;
    const caixa = { x0: x - meiaL, y0: y - meiaA, x1: x + meiaL, y1: y + meiaA };
    if (!forcar && !this._livre(caixa)) return false;
    if (distanciaNome && this.nomes.some((n) => n.t === t && Math.hypot(n.x - x, n.y - y) < distanciaNome)) return false;
    this.caixas.push(caixa);
    this.nomes.push({ t, x, y });
    g.save();
    g.translate(x, y); g.rotate(ang);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineJoin = 'round'; g.lineWidth = 3.2; g.strokeStyle = halo; g.strokeText(t, 0, 0);
    g.fillStyle = cor; g.fillText(t, 0, 0);
    g.restore();
    return true;
  }
}

// ------------------------------------------------------- provedor base (Cesium)
export class ProvedorCanvas {
  constructor({ retangulo, tamanho = 512, credito, nivelMinimo = NIVEL_MINIMO, nivelMaximo = 21 }) {
    this._T = tamanho; this._ret = retangulo; this._min = nivelMinimo; this._max = nivelMaximo;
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
  }
  get tileWidth() { return this._T; }
  get tileHeight() { return this._T; }
  get minimumLevel() { return this._ret ? this._min : 0; }
  get maximumLevel() { return this._max; }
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
  _tela() {
    const c = document.createElement('canvas');
    c.width = c.height = this._T;
    return c;
  }
}

const NIVEL_PERTO = 13;
/**
 * Desenhos de lotes (1.91.2). Com nível mínimo 14 o Cesium pedia a cidade inteira nesse nível antes de desenhar a tela.
 * Agora ele pede também os blocos grandes que só servem de passagem (nível 12 ou menos): esses saem vazios, sem ler os
 * lotes. Se, com tudo carregado, um deles estiver mesmo na tela (fundo do mapa inclinado, câmera longe), ele passa a
 * ser desenhado e a camada é pedida de novo; o desenho anterior fica até o novo chegar.
 */
export class ProvedorCadastroLotes extends ProvedorCanvas {
  constructor(op, cena) {
    super({ ...op, nivelMinimo: 9 });
    this._vazios = new Set(); this._usados = new Set(); this._pedido = false;
    const parar = cena.postRender.addEventListener(() => {
      if (!this._reload) { if (this._pedido) parar(); return; } // camada retirada do mapa
      if (!this._vazios.size || !cena.globe.tilesLoaded) return;
      let novo = false;
      for (const bloco of cena.globe._surface._tilesToRender) for (const { readyImagery: m, loadingImagery: vindo } of bloco.data?.imagery || []) {
        if (vindo) continue; // enquanto o bloco certo não chega, o Cesium mostra um maior no lugar
        const k = m && `${m.level}/${m.x}/${m.y}`;
        if (m?.imageryLayer.imageryProvider === this && this._vazios.delete(k)) { this._usados.add(k); novo = true; }
      }
      if (novo) { this._reload(); cena.requestRender(); }
    });
  }
  /** Tela, quadro e escala da linha do bloco; `vazio` quando ele é só de passagem. */
  _bloco(x, y, nivel) {
    this._pedido = true;
    const tela = this._tela(), chave = `${nivel}/${x}/${y}`;
    if (nivel < NIVEL_PERTO && !this._usados.has(chave)) { this._vazios.add(chave); return { tela, vazio: true }; }
    // até o nível 13 a tela dobra de tamanho, para a linha ter no chão a mesma espessura do nível 14
    const ret = this._grade.tileXYToNativeRectangle(x, y, nivel), T = nivel <= NIVEL_PERTO ? this._T * 2 : this._T;
    tela.width = tela.height = T;
    return { ret, tela, g: tela.getContext('2d'), q: new Quadro(ret, T), linha: nivel < NIVEL_PERTO ? 2 ** (nivel - NIVEL_PERTO) : 1 };
  }
  /** Lotes do cadastro no retângulo. Acima do nível 12 a área passa do limite do banco: consulta em partes, sem repetir lote. */
  async _lotes({ west, south, east, north }, nivel, folga, campos, opcoes) {
    const n = 2 ** Math.max(0, 12 - nivel), dx = (east - west) / n, dy = (north - south) / n, partes = [];
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const o = west + i * dx, s = south + j * dy;
      partes.push(consultarOuServidor('Feature_Base', 0, { f: 'json', where: '1=1', outFields: 'OBJECTID', geometry: [o - folga, s - folga, o + dx + folga, s + dy + folga].join(','),
        geometryType: 'esriGeometryEnvelope', inSR: '3857', outSR: '3857', spatialRel: 'esriSpatialRelIntersects', returnGeometry: 'true', ...campos }, opcoes));
    }
    const lidas = (await Promise.all(partes)).map((r) => r.features || []);
    return n === 1 ? lidas[0] : [...new Map(lidas.flat().map((f) => [f.attributes.OBJECTID, f])).values()];
  }
}

/** Relevo sombreado próprio (relevo/sombra, Copernicus DEM): bloco do mesmo nível, ou do ancestral recortado. */
function blocoRelevo(x, y, nivel, request) {
  const z = Math.min(nivel, CFG.relevo.sombraNivelMaximo), d = nivel - z;
  const ax = x >> d, ay = y >> d;
  const url = CFG.relevo.sombra.replace('{z}', z).replace('{x}', ax).replace('{y}', ay);
  const pedido = new Cesium.Resource({ url, request }).fetchImage({ preferImageBitmap: true });
  if (!pedido) return undefined;
  const lado = 256 >> d;
  return pedido.then((img) => ({ img, sx: (x - (ax << d)) * lado, sy: (y - (ay << d)) * lado, lado }), () => null);
}

export class ProvedorVetorial extends ProvedorCanvas {
  /** modo: 'mapa' (fundo abstrato) ou 'sobre' (nomes e traçados por cima do satélite). */
  constructor({ modo = 'mapa', bairros = [], retangulo, territorio }) {
    super({ retangulo, credito: modo === 'mapa' ? 'Mapa: Prefeitura de Goiânia (Mapa Fácil) · Relevo: Copernicus DEM' : 'Nomes: Prefeitura de Goiânia' });
    this.modo = modo;
    this.estilo = ESTILO[modo];
    this.territorio = territorio;
    // Nomes de bairro: os mais populosos primeiro (ganham o espaço quando há disputa).
    // Glebas e fazendas são parcelas rurais, não bairros de rótulo.
    this.bairros = [...bairros].filter((b) => b.c && !['Gleba', 'Faz'].includes(b.t) && !/^(gleba|faz)/i.test(b.b || b.n))
      .sort((a, b) => (b.pop || 0) - (a.pop || 0))
      .map((b) => ({ n: b.n || b.b, x: b.c[0] * (Math.PI / 180) * 6378137, y: Math.log(Math.tan(Math.PI / 4 + (b.c[1] * Math.PI) / 360)) * 6378137 }));
    this._rotulosBairro = new Map();
  }

  /**
   * Nomes de bairro escolhidos uma vez por nível, para a cidade inteira (os mais
   * populosos ganham a disputa). Assim o mesmo nome sai inteiro nos blocos vizinhos.
   */
  _bairrosDoNivel(nivel) {
    if (this._rotulosBairro.has(nivel)) return this._rotulosBairro.get(nivel);
    const mpp = (2 * MUNDO) / (2 ** nivel) / this._T;
    const fonte = `600 ${nivel >= 14 ? 13 : 11.5}px system-ui, "Segoe UI", Roboto, sans-serif`;
    const g = document.createElement('canvas').getContext('2d');
    g.font = fonte;
    const aceitos = [];
    for (const b of this.bairros) {
      const meiaL = (g.measureText(b.n).width / 2 + 8) * mpp, meiaA = 12 * mpp;
      const c = { x0: b.x - meiaL, x1: b.x + meiaL, y0: b.y - meiaA, y1: b.y + meiaA };
      if (aceitos.some((a) => c.x0 < a.c.x1 && c.x1 > a.c.x0 && c.y0 < a.c.y1 && c.y1 > a.c.y0)) continue;
      aceitos.push({ ...b, c });
    }
    const r = { fonte, lista: aceitos };
    this._rotulosBairro.set(nivel, r);
    return r;
  }

  requestImage(x, y, nivel, request) {
    const ret = this._grade.tileXYToNativeRectangle(x, y, nivel);
    const cancelada = () => request && request.state === Cesium.RequestState.CANCELLED;
    const ac = new AbortController();
    cancelada.sinal = ac.signal; cancelada.nivel = nivel;
    let relevo = Promise.resolve(null);
    if (this.modo === 'mapa') {
      relevo = blocoRelevo(x, y, nivel, request);
      if (!relevo) return undefined; // o agendador do Cesium pede de novo depois
    }
    const vigia = setInterval(() => { if (cancelada()) ac.abort(); }, 100);
    return Promise.all([relevo, this._dados(ret, nivel, cancelada)])
      .then(([r, dados]) => { if (ac.signal.aborted) throw new Error('cancelado'); return this._desenhar(ret, nivel, r, dados); })
      .catch((e) => { if (/cancelad/i.test(String(e?.message || '')) && request) request.state = Cesium.RequestState.CANCELLED; throw e; })
      .finally(() => clearInterval(vigia));
  }

  async _dados(ret, nivel, cancelada) {
    const q = new Quadro(ret, this._T);
    const folga = (ret.east - ret.west) * 0.04;
    const env = [ret.west - folga, ret.south - folga, ret.east + folga, ret.north + folga].join(',');
    const comum = { geometry: env, geometryType: 'esriGeometryEnvelope', inSR: '3857', outSR: '3857',
      spatialRel: 'esriSpatialRelIntersects', returnGeometry: 'true', geometryPrecision: '1',
      maxAllowableOffset: String(Math.max(0.3, q.mpp * 0.7)) };
    const sobre = this.modo === 'sobre';
    const noFiltro = blocoNoFiltro(ret);
    const ver = { quadras: baseVe('quadras') && noFiltro && mostraNaAltura('quadras', nivel), lotes: baseVe('lotes') && noFiltro && mostraNaAltura('lotesBase', nivel),
      numeroQuadra: mostraNaAltura('numeroQuadra', nivel), numeroLote: baseVe('lotes') && mostraNaAltura('numeroLoteBase', nivel),
      ruas: BASE.ligado ? (BASE.ruas ? (ALTURA.camera <= LIMITE_ALTURA.ruas ? true : ALTURA.camera <= LIMITE_ALTURA.avenidas ? 'principais' : false) : false) : true, nomesBairros: baseVe('nomesBairros'),
      // Cadastro de Atividade Econômica: a partir de 5 km de altura (como quadras e lotes).
      atividades: !!BASE.atividades && ALTURA.camera <= 5000 && nivel >= 13, // em Comércio, sem depender da Base Cadastral (1.82)
      npo: baseVe('npo') && mostraNaAltura('npo', nivel) };
    // com Segmentos de Logradouro (até 5 km) ou todos os nomes das ruas, todas as vias entram já no nível 13
    const todas = BASE.ligado && (BASE.segmentos || ver.ruas === true) && nivel >= 13;
    const filtroVias = todas || nivel >= (sobre ? 15 : 14) ? '1=1' : nivel >= 12 ? 'in_hie >= 21' : 'in_hie >= 40';
    const [limites, quadras, vias, lotes, atividades, npo] = await Promise.all([
      baseVe('divisas') ? consultar(2, { ...comum, outFields: 'OBJECTID', where: '1=1', maxAllowableOffset: String(Math.max(1, q.mpp)) }, cancelada).catch(() => []) : [],
      ver.quadras ? consultar(1, { ...comum, outFields: ver.numeroQuadra ? 'nm_qdr' : 'OBJECTID', where: '1=1' }, cancelada).catch(() => []) : [],
      // no satélite, as vias só são lidas quando algo delas vai ser desenhado (1.91.2)
      (!sobre || REALCE.ligado || (BASE.ligado && (ver.ruas === true || (BASE.segmentos && !SEGMENTOS.lista)))) ? consultar(7, { ...comum, outFields: 'nm,in_hie', where: filtroVias }, cancelada).catch(() => []) : [],
      // Divisas dos lotes dentro das quadras, carregadas por bloco do mapa conforme a aproximação.
      (ver.lotes || ver.npo || ver.atividades) ? consultar(0, { ...comum, outFields: (ver.numeroLote || ver.npo) ? 'nm_lot' : 'OBJECTID', where: '1=1',
        maxAllowableOffset: String(Math.max(0.15, q.mpp * 0.5)) }, cancelada).catch(() => []) : [],
      ver.atividades ? consultar(9, { ...comum, outFields: 'OBJECTID', where: '1=1' }, cancelada).catch(() => []) : [],
      // 1.74: sem os números prediais fora da sequência da rua (lote com mais de um número)
      ver.npo ? consultar(5, { ...comum, outFields: 'objectid,nm_npo', where: '1=1' }, cancelada).then((l) => l.filter((f) => !AREAS.npoFora?.has(f.attributes.objectid))).catch(() => []) : [],
    ]);
    // Painel Associação com bairros marcados: quadras e lotes só deles. Áreas verdes, praças e imóveis públicos
    // (opções da Base Cadastral) valem para Goiânia inteira, com ou sem o painel aberto.
    return { limites, quadras: quadras.filter(passaFiltro), vias, lotes: lotes.filter(passaFiltro), atividades, npo, ver };
  }

  _desenhar(ret, nivel, relevo, dados) {
    return cronometrarSinc('desenhar-mapa', () => this._desenharSemMedida(ret, nivel, relevo, dados));
  }

  _desenharSemMedida(ret, nivel, relevo, { limites = [], quadras, vias, lotes = [], atividades = [], npo = [], ver = {} }) {
    const T = this._T, e = this.estilo, q = new Quadro(ret, T);
    const tela = this._tela(), g = tela.getContext('2d');
    const mapa = this.modo === 'mapa';

    if (mapa) { g.fillStyle = ver.quadras ? e.fundo : e.urbano; g.fillRect(0, 0, T, T); }

    // Quadras
    if (quadras.length) {
      g.beginPath();
      for (const f of quadras) if (f.geometry?.rings) q.caminho(g, f.geometry.rings);
      if (mapa) { g.fillStyle = e.quadra; g.fill('evenodd'); }
      g.strokeStyle = e.quadraBorda; g.lineWidth = nivel >= 17 ? 1.2 : 0.8; g.stroke();
    }
    // Lotes: divisas finas dentro das quadras.
    if ((ver.lotes || ver.atividades) && lotes.length) { // com Atividade Econômica, as divisas dos lotes também aparecem
      g.save();
      g.beginPath();
      for (const f of lotes) if (f.geometry?.rings) q.caminho(g, f.geometry.rings);
      g.lineJoin = 'round';
      g.strokeStyle = BASE.ligado || BASE.atividades ? (mapa ? '#000000' : '#FFFFFF') : e.loteBorda; g.lineWidth = nivel >= 19 ? 1.1 : 0.8; g.stroke(); // branco no satélite, preto no mapa (1.56)
      g.restore();
    }

    // Vias, das menores para as maiores: contorno de todas e depois o miolo.
    const porClasse = Object.fromEntries(ORDEM.map((c) => [c, []]));
    // 1.67: sobre o satélite, com a Base Cadastral ligada, o traçado das ruas só aparece com "Nomes das ruas" marcado
    // 1.78: sobre o satélite, com a Base Cadastral ligada, só os nomes das ruas (sem o traçado branco das vias)
    // 1.82: com o satélite e só o Cadastro de Atividade Econômica (Comércio) ligado, nada de ruas — como era na Base Cadastral
    // 1.87: o mesmo vale para as áreas do Cadastro Imobiliário — sem Base Cadastral nem "Ruas e quadras", não aparecem ruas nem nomes
    const soAtividades = !mapa && !BASE.ligado && !REALCE.ligado;
    const semTracado = !mapa && (BASE.ligado || soAtividades);
    const viasDesenhadas = soAtividades ? [] : mapa || !BASE.ligado || BASE.ruas ? vias : [];
    for (const f of viasDesenhadas) if (f.geometry?.paths) porClasse[classeVia(f.attributes.in_hie)].push(f);
    const largura = (c) => Math.min(30, Math.max(LARGURA_MIN[c], LARGURA_M[c] / q.mpp));
    g.lineCap = 'round'; g.lineJoin = 'round';
    for (const etapa of (semTracado ? [] : [0, 1])) {
      for (const c of ORDEM) {
        // Avenidas e vias principais em amarelo só com a opção "Avenidas principais em destaque" (Sistema Viário).
        const [contorno, miolo] = !mapa && !BASE.avenidas && (c === 'arterial' || c === 'expressa') ? e.viaSemDestaque[c] : e.via[c];
        const cor = etapa === 0 ? contorno : miolo;
        if (!cor || !porClasse[c].length) continue;
        const w = mapa ? largura(c) : Math.min(4, largura(c) * 0.28);
        g.beginPath();
        for (const f of porClasse[c]) q.caminho(g, f.geometry.paths);
        g.strokeStyle = cor;
        g.lineWidth = etapa === 0 ? w + (mapa ? 1.6 : 1.4) : w;
        g.stroke();
      }
    }

    // Segmentos de Logradouro (Base Cadastral, 1.51): desenhados aqui, nos blocos do mapa (leve), com cor alternada entre
    // trechos vizinhos e um ponto em cada ponta. O clique abre a ficha (segmentos.js).
    if (BASE.ligado && BASE.segmentos && nivel >= 13 && ALTURA.camera <= 5000) {
      // 1.53: cor pela direção do segmento, do começo ao fim — branco nos horizontais, preto nos verticais e cinza nos
      // diagonais —, com um contorno fino para o branco aparecer também no fundo claro.
      const w = nivel >= 18 ? 4 : nivel >= 16 ? 3 : 2;
      const corDirecao = (paths) => {
        const p = paths[0], a = p[0], z = paths[paths.length - 1][paths[paths.length - 1].length - 1];
        let ang = Math.abs(Math.atan2(z[1] - a[1], z[0] - a[0]) * 180 / Math.PI); if (ang > 90) ang = 180 - ang;
        return ang < 22.5 ? '#ffffff' : ang > 67.5 ? '#000000' : '#9e9e9e';
      };
      // 1.80: segmentos do arquivo com as pistas duplas sem canteiro já unificadas e os cruzamentos refeitos
      // (scripts/segmentos_unificar.py); enquanto o arquivo não chega, os segmentos do cadastro
      const unicas = SEGMENTOS.lista ? SEGMENTOS.noRetangulo(ret).map((x) => ({ geometry: { paths: x.m }, attributes: x.a })) : vias;
      for (const f of unicas) {
        if (!f.geometry?.paths?.length) continue;
        g.beginPath(); q.caminho(g, f.geometry.paths);
        g.strokeStyle = 'rgba(60,60,60,.55)'; g.lineWidth = w + 1.6; g.stroke();
        g.strokeStyle = '#FFFFFF'; g.lineWidth = w; g.stroke(); // 1.56: todos os segmentos em branco
        void corDirecao;
      }
      if (nivel >= 16) {
        const r = nivel >= 18 ? 3.2 : 2.4;
        g.fillStyle = '#ffffff'; g.strokeStyle = '#000000'; g.lineWidth = 1.2;
        for (const f of unicas) for (const p of f.geometry?.paths || []) for (const v of [p[0], p[p.length - 1]]) {
          g.beginPath(); g.arc(q.x(v[0]), q.y(v[1]), r, 0, Math.PI * 2); g.fill(); g.stroke();
        }
      }
    }

    // Relevo sombreado multiplicado por cima de tudo (só no mapa).
    if (mapa && relevo) {
      g.save();
      g.globalCompositeOperation = 'multiply';
      g.globalAlpha = 0.42;
      g.imageSmoothingQuality = 'high';
      g.drawImage(relevo.img, relevo.sx, relevo.sy, relevo.lado, relevo.lado, 0, 0, T, T);
      g.restore();
    }

    // Divisa de cada bairro: três linhas da mesma largura, preta, amarela e preta (#000000, #FFFF00, #000000),
    // por cima das ruas e abaixo dos nomes. A preta larga por baixo deixa uma faixa preta de cada lado da amarela.
    if (limites.length) {
      const w = nivel >= 15 ? 2 : 1.4;
      g.save();
      g.beginPath();
      for (const f of limites) if (f.geometry?.rings) q.caminho(g, f.geometry.rings);
      g.setLineDash([]);
      g.lineJoin = 'round';
      g.strokeStyle = '#000000'; g.lineWidth = w * 3; g.stroke();
      g.strokeStyle = '#FFFF00'; g.lineWidth = w; g.stroke();
      g.restore();
    }

    const r = new Rotulos(g, T);
    // Número Predial Oficial: contorno fino e o número.
    if (npo.length) {
      g.save(); g.beginPath();
      for (const f of npo) if (f.geometry?.rings) q.caminho(g, f.geometry.rings);
      g.lineWidth = 1; g.strokeStyle = this.modo === 'sobre' ? '#FFFFFF' : '#000000'; g.stroke(); // branco no satélite, preto no mapa (1.56)
      g.restore();
    }
    // Atividades econômicas (Base Cadastral): ponto por estabelecimento.
    if (atividades.length) {
      g.save();
      for (const f of atividades) {
        const x = f.geometry?.x, y = f.geometry?.y;
        if (x == null) continue;
        g.beginPath(); g.arc(q.x(x), q.y(y), nivel >= 17 ? 3.5 : 2.5, 0, Math.PI * 2);
        g.fillStyle = '#e91e63'; g.fill(); g.lineWidth = 1; g.strokeStyle = '#ffffff'; g.stroke();
      }
      g.restore();
    }
    // Nomes de bairro (vista de bairros)
    if (ver.nomesBairros) { // qualquer altura (1.90)
      const { fonte, lista } = this._bairrosDoNivel(nivel);
      for (const b of lista) {
        if (b.c.x1 < ret.west || b.c.x0 > ret.east || b.c.y1 < ret.south || b.c.y0 > ret.north) continue;
        r.texto(b.n, q.x(b.x), q.y(b.y), { fonte, cor: e.bairro, halo: e.halo, forcar: true });
      }
    }
    // Nomes de rua: arteriais desde o nível 14, todas a partir do 16.
    // 1.56: entre 8 km e 4 km de altura, só as avenidas principais e corredores; abaixo de 4 km, todas as ruas
    // 1.84: de 10 a 5 km, os nomes das Avenidas e Eixos Principais (Vias e Mobilidade) como referência; abaixo de 5 km, todas
    const eixosNoBloco = () => { if (!EIXOS.grade) return []; const C = 3000, out = new Set();
      for (let gx = Math.floor(ret.west / C); gx <= Math.floor(ret.east / C); gx++) for (let gy = Math.floor(ret.south / C); gy <= Math.floor(ret.north / C); gy++)
        for (const x of EIXOS.grade.get(`${gx}:${gy}`) || []) if (!(x.b[2] < ret.west || x.b[0] > ret.east || x.b[3] < ret.south || x.b[1] > ret.north)) out.add(x);
      return [...out]; };
    const nomeadas = ver.ruas === false ? [] : ver.ruas === 'principais' ? eixosNoBloco()
      : [...porClasse.expressa, ...porClasse.arterial, ...(nivel >= 15 || BASE.ligado ? porClasse.coletora : []), ...(nivel >= 16 || (BASE.ligado && nivel >= 15) ? porClasse.local : [])];
    // 1.84: nomes do mesmo tamanho em toda a tela (fonte calculada para a tela e corrigida pela escala de cada bloco),
    // tamanho médio e fácil de ler, repetidos ao longo da rua sem se sobrepor (nem a outro nome, nem à borda do bloco)
    // 1.86: metros por pixel da tela pela câmera de verdade (campo de visão e altura da área do mapa), para o nome sair
    // com o MESMO tamanho na tela em todos os blocos
    const camG = globalThis.bussola?.globo?.camera, telaG = globalThis.bussola?.globo?.cena?.canvas;
    const fovy = camG?.frustum?.fovy || (Math.PI / 3), altTela = telaG?.clientHeight || (typeof innerHeight !== 'undefined' && innerHeight) || 900;
    const telaMpp = Math.max(0.05, (2 * ALTURA.camera * Math.tan(fovy / 2)) / altTela);
    const escalaBloco = Math.max(0.25, Math.min(4, telaMpp / q.mpp));
    const principais = ver.ruas === 'principais';
    const prioridade = { expressa: 0, arterial: 1, coletora: 2, local: 3 };
    // os trechos de cada rua são unidos (pelas pontas) numa linha contínua — trecho a trecho, a maioria era curta demais
    // para caber o nome e as ruas ficavam sem nome
    const unir = (lista) => { const porNome = new Map();
      for (const f of lista) { const k = String(f.attributes.nm || ''); if (!k) continue; if (!porNome.has(k)) porNome.set(k, []); for (const p of f.geometry.paths || []) if (p.length > 1) porNome.get(k).push({ p: p.slice(), hie: f.attributes.in_hie }); }
      const out = [], perto = (a, b) => Math.abs(a[0] - b[0]) < 3 && Math.abs(a[1] - b[1]) < 3;
      for (const [nm, ps] of porNome) {
        const usados = new Set();
        for (let i = 0; i < ps.length; i++) { if (usados.has(i)) continue; usados.add(i); let linha = ps[i].p, cresceu = true;
          while (cresceu) { cresceu = false;
            for (let j = 0; j < ps.length; j++) { if (usados.has(j)) continue; const q2 = ps[j].p, a = linha[0], z = linha[linha.length - 1];
              if (perto(z, q2[0])) linha = linha.concat(q2.slice(1)); else if (perto(z, q2[q2.length - 1])) linha = linha.concat(q2.slice(0, -1).reverse());
              else if (perto(a, q2[q2.length - 1])) linha = q2.slice(0, -1).concat(linha); else if (perto(a, q2[0])) linha = q2.slice(1).reverse().concat(linha); else continue;
              usados.add(j); cresceu = true; } }
          out.push({ geometry: { paths: [linha] }, attributes: { nm, in_hie: ps[i].hie } }); } }
      return out; };
    const ordenadas = unir(nomeadas).sort((a, b) => (prioridade[classeVia(a.attributes.in_hie)] ?? 3) - (prioridade[classeVia(b.attributes.in_hie)] ?? 3));
    for (const f of ordenadas) {
      const t = nomeVia(f.attributes.nm);
      if (!t || nivel < (BASE.ligado ? 11 : 14)) continue;
      const classe = classeVia(f.attributes.in_hie);
      // 1.86: um tamanho só para todos os nomes — 11 px na tela (dentro do limite de 10 a 12), mesmo peso de letra
      const naTela = 11;
      const px = (naTela * escalaBloco).toFixed(1);
      const fonteR = `600 ${px}px system-ui, "Segoe UI", Roboto, sans-serif`;
      g.font = fonteR;
      const larg = g.measureText(t).width;
      const m0 = meioDaLinha(q, f.geometry.paths);
      if (!m0 || m0.total < larg + 10) continue;
      const vezes = Math.max(1, Math.min(8, Math.floor(m0.total / (larg * 2.6))));
      for (let n = 0; n < vezes; n++) {
        const m = meioDaLinha(q, f.geometry.paths, (n + 0.5) / vezes);
        if (!m) continue;
        const meia = larg / 2 + 4; // fora da borda do bloco (o nome cortado colidiria com o do bloco vizinho)
        if (m.x - meia < 0 || m.x + meia > T || m.y - meia < 0 || m.y + meia > T) continue;
        r.texto(t, m.x, m.y, { ang: m.ang, fonte: fonteR, cor: e.texto, halo: e.halo, distanciaNome: larg * 1.7 });
      }
    }
    // Número da quadra: camada própria por cima de tudo (ProvedorQuadras), com marcador preto e número amarelo.
    // Número de todos os lotes, por cima da quadra: nenhum é escondido; a fonte se ajusta ao lote.
    // Dentro dos bairros da Associação (painel aberto com "Lotes por finalidade"), o número do lote sai só do levantamento.
    // Número predial de cada lote (o lote que contém o número oficial): fica logo abaixo do número do lote (1.54).
    const predialDoLote = new Map();
    if (npo.length && lotes.length) {
      for (const f of npo) {
        const a = f.geometry?.rings?.[0], t = String(f.attributes?.nm_npo ?? '').trim();
        if (!a || !t) continue;
        const [cx, cy] = centroDoAnel(a);
        const lote = lotes.find((l) => l.geometry?.rings && dentroAneis(l.geometry.rings, cx, cy));
        const k = lote || { _solto: [cx, cy] };
        if (!predialDoLote.has(k)) predialDoLote.set(k, []);
        if (!predialDoLote.get(k).includes(t)) predialDoLote.get(k).push(t);
      }
    }
    // 1.55: no mapa, só dois números — o mais baixo e o mais alto do lote; a lista completa fica na ficha do lote
    const doisNumeros = (ts) => {
      const ord = [...ts].sort((a, b) => (parseInt(a, 10) || 0) - (parseInt(b, 10) || 0) || String(a).localeCompare(String(b)));
      return ord.length <= 1 ? (ord[0] || '') : `${ord[0]} / ${ord[ord.length - 1]}`;
    };
    // 1.67: número predial branco com contorno preto, sem quadro; a fonte encolhe para não passar da largura do lote
    const etiquetaPredial = (t, x, y, largura = Infinity) => {
      let tam = nivel >= 19 ? 11 : 9;
      g.save(); g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
      g.font = `700 ${tam}px system-ui, sans-serif`;
      const w = g.measureText(t).width;
      if (w > largura * 0.92) { tam = Math.max(5, tam * (largura * 0.92) / w); g.font = `700 ${tam}px system-ui, sans-serif`; }
      if (g.measureText(t).width <= Math.max(largura * 0.98, 6)) {
        g.lineWidth = Math.max(2, tam / 3.5); g.strokeStyle = '#FFFFFF'; g.strokeText(t, x, y); // 1.73: preto com contorno branco
        g.fillStyle = '#000000'; g.fillText(t, x, y);
      }
      g.restore();
      return tam + 6;
    };
    const larguraDoAnel = (anel) => { let a = Infinity, b = -Infinity; for (const p of anel) { const v = q.x(p[0]); if (v < a) a = v; if (v > b) b = v; } return b - a; };
    const comNumeroLote = ver.numeroLote && lotes.length && !FILTRO_BAIRROS.semNumeroDeLote;
    if (!comNumeroLote && predialDoLote.size) {
      // sem os números dos lotes: o número predial fica no centro do lote
      for (const [k, ts] of predialDoLote) {
        if (k._solto) { etiquetaPredial(doisNumeros(ts), q.x(k._solto[0]), q.y(k._solto[1])); continue; }
        const anel = k.geometry.rings[0], [cx, cy] = centroDoAnel(anel);
        numerosNoLote(g, anel.map(([a, b]) => [q.x(a), q.y(b)]), q.x(cx), q.y(cy), null, doisNumeros(ts), nivel >= 20 ? 26 : nivel >= 19 ? 22 : nivel >= 18 ? 18 : nivel >= 17 ? 14 : 11);
      }
    }
    if (comNumeroLote) {
      const max = nivel >= 20 ? 26 : nivel >= 19 ? 22 : nivel >= 18 ? 18 : nivel >= 17 ? 14 : 11; // teto por altura (1.78)
      for (const f of lotes) {
        const nm = String(f.attributes.nm_lot || '').trim();
        const anel = f.geometry?.rings?.[0];
        if (!nm || !anel) continue;
        let sx = 0, sy = 0; for (const [a, b] of anel) { sx += a; sy += b; }
        const anelPx = anel.map(([a, b]) => [q.x(a), q.y(b)]);
        const predial = predialDoLote.get(f);
        // lote em cima e predial embaixo, centralizados e do tamanho que cabe no lote
        numerosNoLote(g, anelPx, q.x(sx / anel.length), q.y(sy / anel.length), nm, predial ? doisNumeros(predial) : null, max);
        if (predial) predialDoLote.delete(f);
      }
      for (const [k, ts] of predialDoLote) {
        if (k._solto) { etiquetaPredial(doisNumeros(ts), q.x(k._solto[0]), q.y(k._solto[1])); continue; }
        const anel = k.geometry.rings[0], [cx, cy] = centroDoAnel(anel);
        numerosNoLote(g, anel.map(([a, b]) => [q.x(a), q.y(b)]), q.x(cx), q.y(cy), null, doisNumeros(ts), nivel >= 20 ? 26 : nivel >= 19 ? 22 : nivel >= 18 ? 18 : nivel >= 17 ? 14 : 11);
      }
    }
    return tela;
  }
}

// ------------------------------------------------------------------- lotes
export class ProvedorLotes extends ProvedorCanvas {
  constructor({ lotes, retangulo, borda = '#ffd54a', credito = 'Lotes: Prefeitura de Goiânia', nivelMinimo = 12, rotulos = () => true, estiloRotulo = () => 'mapa', padraoBase = false, soCor = false }) {
    super({ retangulo, credito, nivelMinimo });
    this.rotulos = rotulos; // false quando o mapa de baixo já escreve o número do lote (evita número duplicado)
    this.estiloRotulo = estiloRotulo; // 'sobre' (número branco sobre a foto) ou 'mapa' (número escuro)
    this.lotes = lotes; // [{ aneis: [[[x,y]…]], ext: [o,s,l,n], nm, cor }]
    Object.assign(this, { padraoBase, soCor }); // divisas como em Base Cadastral → Lotes; soCor: só o preenchimento (camada que pisca)
    this.borda = borda; // cor da divisa, ou null para usar a cor de cada lote
  }
  async requestImage(x, y, nivel) {
    const ret = this._grade.tileXYToNativeRectangle(x, y, nivel);
    const T = this._T, q = new Quadro(ret, T);
    const tela = this._tela(), g = tela.getContext('2d');
    if (!mostraNaAltura('lotes', nivel)) return tela; // lotes a partir de 5 km de altura
    const dentro = this.lotes.filter((l) => l.ext[0] < ret.east && l.ext[2] > ret.west && l.ext[1] < ret.north && l.ext[3] > ret.south);
    if (!dentro.length) return tela;
    for (const l of dentro) {
      if (l.pisca && !this.soCor) continue; // a cor deste lote está na camada que pisca
      g.beginPath(); q.caminho(g, l.aneis);
      g.fillStyle = l.cor; g.fill('evenodd');
    }
    if (this.soCor) return tela;
    g.beginPath();
    for (const l of dentro) q.caminho(g, l.aneis);
    g.lineJoin = 'round';
    if (this.padraoBase) { g.strokeStyle = this.estiloRotulo() === 'sobre' ? '#FFFFFF' : '#000000'; g.lineWidth = nivel >= 19 ? 1.1 : 0.8; g.stroke(); }
    else { g.strokeStyle = 'rgba(20,24,28,.55)'; g.lineWidth = nivel >= 17 ? 2.6 : 1.8; g.stroke(); }
    if (this.borda && !this.padraoBase) { g.strokeStyle = this.borda; g.lineWidth = nivel >= 17 ? 1.3 : 0.8; g.stroke(); }
    if (mostraNaAltura('numeroLote', nivel) && this.rotulos()) {
      const max = nivel >= 20 ? 14 : nivel >= 19 ? 12.5 : nivel >= 18 ? 11 : 9.5;
      // Marcadores de número da quadra (no centro exato de cada quadra): o número de lote que cair embaixo de um
      // deles vai um pouco para o lado — os dois ficam legíveis, sem sobreposição.
      let marcas = [];
      if (BASE.ligado && BASE.quadras) {
        const folga = (ret.east - ret.west) * 0.15;
        try {
          const qs = await consultar(1, { geometry: [ret.west - folga, ret.south - folga, ret.east + folga, ret.north + folga].join(','),
            geometryType: 'esriGeometryEnvelope', inSR: '3857', outSR: '3857', spatialRel: 'esriSpatialRelIntersects', returnGeometry: 'true',
            geometryPrecision: '1', outFields: 'nm_qdr', where: '1=1', maxAllowableOffset: String(Math.max(0.3, q.mpp * 0.7)) });
          marcas = marcasDeQuadra(qs.filter(passaFiltro), q, pxMarcadorQuadra(ALTURA.camera) * 1.3);
        } catch { marcas = []; }
      }
      const sobre = this.estiloRotulo() === 'sobre';
      const estilo = sobre ? { cor: 'rgba(255,255,255,.95)', halo: 'rgba(0,0,0,.85)', max } : { cor: '#1f2226', halo: 'rgba(255,255,255,.9)', max };
      for (const l of dentro) {
        if (!l.nm) continue;
        let px = q.x(l.centro[0]);
        const py = q.y(l.centro[1]);
        const meia = (String(l.nm).length * max * 0.3) + 2, alt = max * 0.6;
        const m = marcas.find((c) => Math.abs(px - c.x) < c.w + meia && Math.abs(py - c.y) < c.h + alt);
        if (m) px = px <= m.x ? m.x - m.w - meia - 1 : m.x + m.w + meia + 1;
        numeroNoLote(g, String(l.nm), px, py, q.x(l.ext[2]) - q.x(l.ext[0]), q.y(l.ext[1]) - q.y(l.ext[3]), estilo);
      }
    }
    return tela;
  }
}

/**
 * Desenho livre por cima do mapa (usado nos locais de votação): polígonos com preenchimento e borda
 * próprios e linhas (tracejadas ou não). Tudo em imagem, sem custo de geometria 3D, e visível
 * desde a vista da cidade: polígono pequeno demais vira um quadrado de 7 px.
 */
export class ProvedorDesenho extends ProvedorCanvas {
  constructor({ poligonos = [], linhas = [], divisas = [], retangulo, credito = 'Levantamento da Associação', nivelMinimo = 10 }) {
    super({ retangulo, credito, nivelMinimo });
    this.poligonos = poligonos; // [{ aneis (mercator), ext, cor, borda, largura }]
    this.linhas = linhas;       // [{ de: [x,y], para: [x,y], cor, contorno, largura, tracejado }]
    // Divisas em três faixas da mesma largura — preta, vermelha e preta (#000000, #FF0000, #000000) —, desenhadas por
    // caminho inteiro: primeiro todo o preto, depois todo o vermelho (sem o preto de um trecho cobrir o vermelho do outro).
    this.divisas = divisas.map((d) => {
      let o = Infinity, s = Infinity, l = -Infinity, n = -Infinity;
      for (const [x, y] of d.pontos) { o = Math.min(o, x); l = Math.max(l, x); s = Math.min(s, y); n = Math.max(n, y); }
      return { ...d, ext: [o, s, l, n] };
    });
  }
  async requestImage(x, y, nivel) {
    const ret = this._grade.tileXYToNativeRectangle(x, y, nivel);
    const T = this._T, q = new Quadro(ret, T);
    const tela = this._tela(), g = tela.getContext('2d');
    const folga = (ret.east - ret.west) * 0.05;
    const toca = (o, s, l, n) => o < ret.east + folga && l > ret.west - folga && s < ret.north + folga && n > ret.south - folga;
    g.lineCap = 'round'; g.lineJoin = 'round';
    const escala = nivel >= 17 ? 1 : nivel >= 15 ? 0.8 : 0.6;
    for (const ln of this.linhas) {
      const [ax, ay] = ln.de, [bx, by] = ln.para;
      if (!toca(Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by))) continue;
      const w = (ln.largura || 3) * escala;
      g.setLineDash(ln.tracejado ? [w * 4, w * 2.5] : []);
      g.beginPath(); g.moveTo(q.x(ax), q.y(ay)); g.lineTo(q.x(bx), q.y(by));
      if (ln.contorno) { g.strokeStyle = ln.contorno; g.lineWidth = w + 2.5; g.stroke(); }
      g.strokeStyle = ln.cor; g.lineWidth = w; g.stroke();
    }
    g.setLineDash([]);
    for (const p of this.poligonos) {
      if (!toca(...p.ext)) continue;
      const lado = Math.max(q.x(p.ext[2]) - q.x(p.ext[0]), q.y(p.ext[1]) - q.y(p.ext[3]));
      g.beginPath();
      if (lado < 7) { const cx = q.x(p.centro[0]), cy = q.y(p.centro[1]); g.rect(cx - 3.5, cy - 3.5, 7, 7); }
      else q.caminho(g, p.aneis);
      g.fillStyle = p.cor; g.fill('evenodd');
      const w = (p.largura || 3) * escala;
      g.strokeStyle = 'rgba(0,0,0,.55)'; g.lineWidth = w + 2; g.stroke();
      g.strokeStyle = p.borda; g.lineWidth = w; g.stroke();
    }
    // Divisas por último, por cima do preenchimento (o preenchimento escurecia o vermelho): três faixas iguais,
    // preta, vermelha #FF0000 e preta, largas o bastante para o vermelho aparecer também na vista da cidade.
    const divisas = this.divisas.filter((d) => toca(...d.ext));
    if (divisas.length) {
      const w = nivel >= 16 ? 5 : nivel >= 13 ? 4.5 : 4;
      g.beginPath();
      for (const d of divisas) q.caminho(g, [d.pontos]);
      g.strokeStyle = '#000000'; g.lineWidth = w * 3.6; g.stroke(); // preta | vermelha | preta: as pretas com folga
      g.strokeStyle = '#FF0000'; g.lineWidth = w; g.stroke();          // para não sumirem ao reduzir o bloco
    }
    return Promise.resolve(tela);
  }
}


/**
 * Número de todas as quadras, sem esconder nenhum: marcador retangular de cantos arredondados, preto, com o número
 * em amarelo (#FFFF00). Fica numa camada própria acima dos lotes, dos condomínios e dos temas (só a máscara de fora
 * do município vai por cima). Aparece a partir de 4 km de altura, sempre no meio da quadra.
 */
export class ProvedorQuadras extends ProvedorCanvas {
  constructor({ retangulo }) {
    super({ retangulo, credito: 'Quadras: Prefeitura de Goiânia (Mapa Fácil), banco local', nivelMinimo: 12 });
  }
  async requestImage(x, y, nivel) {
    const tela = this._tela();
    if (!mostraNaAltura('numeroQuadra', nivel)) return tela;
    const ret = this._grade.tileXYToNativeRectangle(x, y, nivel);
    if (!blocoNoFiltro(ret)) return tela;
    const T = this._T, q = new Quadro(ret, T);
    const folga = (ret.east - ret.west) * 0.15;
    const env = [ret.west - folga, ret.south - folga, ret.east + folga, ret.north + folga].join(',');
    let quadras = [];
    try {
      quadras = await consultar(1, { geometry: env, geometryType: 'esriGeometryEnvelope', inSR: '3857', outSR: '3857',
        spatialRel: 'esriSpatialRelIntersects', returnGeometry: 'true', geometryPrecision: '1', outFields: 'nm_qdr', where: '1=1',
        maxAllowableOffset: String(Math.max(0.3, q.mpp * 0.7)) });
    } catch { return tela; }
    const comLotes = mostraNaAltura('numeroLote', nivel);
    const px = comLotes ? (nivel >= 20 ? 14 : nivel >= 19 ? 12.5 : nivel >= 18 ? 11 : 9.5) : (nivel >= 16 ? 11 : 10);
    const g = tela.getContext('2d');
    g.font = `800 ${px}px system-ui, "Segoe UI", Roboto, sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const f of quadras) {
      const nm = String(f.attributes.nm_qdr || '').trim();
      const anel = f.geometry?.rings?.[0];
      if (!nm || !anel || !passaFiltro(f)) continue; // com o painel Bairros aberto, só as quadras dos bairros marcados
      const pts = anel.map(([a, b]) => [q.x(a), q.y(b)]);
      let cx = 0, cy = 0;
      for (const [a, b] of pts) { cx += a; cy += b; }
      cx /= pts.length; cy /= pts.length;
      // No meio da quadra, sempre (também de perto).
      const px0 = cx, py0 = cy, ang = 0;
      const texto = nm;
      const w = g.measureText(texto).width + px * 0.9, h = px * 1.45;
      if (px0 < -w || px0 > T + w || py0 < -w || py0 > T + w) continue;
      g.save();
      g.translate(px0, py0); g.rotate(ang);
      g.beginPath();
      if (g.roundRect) g.roundRect(-w / 2, -h / 2, w, h, h * 0.35); else g.rect(-w / 2, -h / 2, w, h);
      g.fillStyle = '#000000'; g.fill();
      g.lineWidth = 1; g.strokeStyle = 'rgba(255,255,0,.55)'; g.stroke();
      g.fillStyle = '#FFFF00'; g.fillText(texto, 0, h * 0.04);
      g.restore();
    }
    return tela;
  }
}
