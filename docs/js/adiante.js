// Imagem da chegada pedida antes (1.103.0). Logo que a página abre — ainda na tela de carregamento —, o satélite do lugar
// onde a animação termina já começa a baixar, do geral para o detalhe. Quando o globo pede esses blocos, recebe os que já
// chegaram. A lista de blocos sai da mesma conta que o Cesium faz para a câmera do fim da animação.
import { CFG } from './config.js';

const Cesium = window.Cesium;
const rad = (g) => (g * Math.PI) / 180;
const JUNTOS = 12; // pedidos ao mesmo tempo
const LIMITE = 220; // blocos, para telas muito grandes

/** Câmera (posição, direção e topo) que olha `alvo` de `distancia`, ou que está em `alvo` quando a distância é zero. */
function camera({ lon, lat, alt, rumo, inclinacao, distancia = 0 }) {
  const m = Cesium.Transforms.eastNorthUpToFixedFrame(Cesium.Cartesian3.fromDegrees(lon, lat, alt));
  const h = rad(rumo), p = rad(inclinacao), V = (x, y, z) => new Cesium.Cartesian3(x, y, z);
  const local = V(Math.sin(h) * Math.cos(p), Math.cos(h) * Math.cos(p), Math.sin(p));
  const giro = (v) => Cesium.Matrix4.multiplyByPointAsVector(m, v, V(0, 0, 0));
  return { direcao: giro(local), topo: giro(V(-Math.sin(h) * Math.sin(p), -Math.cos(h) * Math.sin(p), Math.cos(p))),
    posicao: Cesium.Matrix4.multiplyByPoint(m, Cesium.Cartesian3.multiplyByScalar(local, -distancia, V(0, 0, 0)), V(0, 0, 0)) };
}

/** Blocos do satélite que o globo usa nesta câmera, com os maiores que os contêm, do geral para o detalhe. */
export function blocosDaVista(vista, { largura, altura, erroMaximo, nivelMaximo }) {
  const { posicao, direcao, topo } = camera(vista);
  const f = new Cesium.PerspectiveFrustum({ fov: rad(60), aspectRatio: largura / altura, near: 1, far: 5e8 });
  const visivel = f.computeCullingVolume(posicao, direcao, topo);
  const olho = Cesium.Cartographic.fromCartesian(posicao), terra = new Cesium.GeographicTilingScheme(), mapa = new Cesium.WebMercatorTilingScheme();
  const prende = (v, a, b) => Math.min(b, Math.max(a, v)), blocos = new Map(), chao = 760;
  const erroNoNivel0 = (2 * Math.PI * 6378137 * 0.25) / (32 * 2); // relevo em grade de 32 pontos (globo.js)
  const por = (r, nivel) => {
    const a = mapa.positionToTileXY(new Cesium.Cartographic(r.west + 1e-9, r.north - 1e-9), nivel), b = mapa.positionToTileXY(new Cesium.Cartographic(r.east - 1e-9, r.south + 1e-9), nivel);
    if (a && b) for (let x = a.x; x <= b.x; x++) for (let y = a.y; y <= b.y; y++) blocos.set(`${nivel}/${x}/${y}`, [nivel, x, y]);
  };
  const descer = (x, y, nivel) => {
    const r = terra.tileXYToRectangle(x, y, nivel);
    const perto = new Cesium.Cartographic(prende(olho.longitude, r.west, r.east), prende(olho.latitude, r.south, r.north), chao);
    const esfera = Cesium.BoundingSphere.fromRectangle3D(r, undefined, chao);
    if (nivel > 5 && visivel.computeVisibility(esfera) === Cesium.Intersect.OUTSIDE) return;
    if (nivel <= 5 && !Cesium.Rectangle.contains(r, olho)) return;
    por(r, Math.min(nivel, nivelMaximo));
    const d = Cesium.Cartesian3.distance(posicao, Cesium.Cartographic.toCartesian(perto));
    if (nivel >= 20 || (erroNoNivel0 / 2 ** nivel) * altura / (d * f.sseDenominator) < erroMaximo) return;
    for (const i of [0, 1]) for (const j of [0, 1]) descer(x * 2 + i, y * 2 + j, nivel + 1);
  };
  descer(0, 0, 0); descer(1, 0, 0);
  return [...blocos.values()].sort((a, b) => a[0] - b[0]);
}

/**
 * Começa a baixar o satélite da vista onde o mapa vai abrir. Devolve o provedor já com os blocos adiantados. Eles ficam à mão
 * até `soltarAdiantados`: se o relevo chegar no meio da animação, o globo se refaz sem baixar nada de novo.
 */
export function adiantarSatelite(provedor, vista, retangulo) {
  const guardados = new Map(), pedir = provedor.requestImage.bind(provedor);
  provedor.requestImage = (x, y, nivel, pedido) => {
    const k = `${nivel}/${x}/${y}`, b = guardados.get(k);
    if (!b) return pedir(x, y, nivel, pedido);
    b.promessa ||= Promise.resolve(pedir(x, y, nivel)); // ainda na fila: passa na frente
    return b.promessa.catch(() => pedir(x, y, nivel));
  };
  provedor.soltarAdiantados = () => guardados.clear();
  try {
    const tela = { largura: window.innerWidth, altura: window.innerHeight, erroMaximo: 1.5, nivelMaximo: CFG.satelite.nivelMaximo };
    const dentro = ([n, x, y]) => Cesium.Rectangle.intersection(provedor.tilingScheme.tileXYToRectangle(x, y, n), retangulo);
    const fila = blocosDaVista(vista, tela).filter(dentro).slice(0, LIMITE).map(([nivel, x, y]) => {
      const b = { nivel, x, y }; guardados.set(`${nivel}/${x}/${y}`, b); return b;
    });
    const proximo = async () => {
      for (let b = fila.shift(); b; b = fila.shift()) {
        b.promessa ||= Promise.resolve(pedir(b.x, b.y, b.nivel));
        await b.promessa.catch(() => {});
      }
    };
    provedor.chegaram = Promise.all(Array.from({ length: JUNTOS }, proximo));
  } catch (e) { console.warn('satélite adiantado:', e); }
  return provedor;
}
