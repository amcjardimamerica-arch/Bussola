// Vias e Mobilidade (1.37): desenho próprio, sem as escalas nem os rótulos do Mapa Fácil.
//  - Rotas de ônibus: vias com in_onibus = 1 (Mapa_RedeViaria/8).
//  - Pontos e paradas de ônibus: Mapa_Acessibilidade/41.
//  - Vias sem asfalto: in_pavim = 'TER' (terra), em vermelho piscando.
//  - Vias propostas: Mapa_RedeViaria/16 — ruas ainda não abertas (sem sequer rua de terra), tracejadas.
// As linhas da cidade são montadas para a área vista (até ~9 km de altura); as vias propostas, de uma vez.
import { consultarOuServidor } from './banco.js';
import { noChao } from './globo.js';
import { ProvedorCanvas, Quadro } from './mapavetorial.js';

/**
 * 1.51: as linhas (rotas de ônibus, vias sem asfalto e vias propostas) são desenhadas nos blocos do mapa, como as ruas —
 * linhas coladas ao relevo uma a uma travavam o navegador por vários segundos.
 */
class ProvedorVias extends ProvedorCanvas {
  constructor(tipo, retangulo) { super({ retangulo, nivelMinimo: 11 }); this.tipo = tipo; }
  async requestImage(x, y, nivel) {
    const ret = this._grade.tileXYToNativeRectangle(x, y, nivel);
    const T = this._T, q = new Quadro(ret, T), tela = this._tela(), g = tela.getContext('2d');
    const env = [ret.west, ret.south, ret.east, ret.north].join(',');
    const consulta = (S, id, onde) => consultarOuServidor(S, id, { f: 'json', where: onde, outFields: 'OBJECTID', geometry: env, geometryType: 'esriGeometryEnvelope',
      inSR: '102100', outSR: '102100', spatialRel: 'esriSpatialRelIntersects', returnGeometry: 'true' }).then((r) => r.features || []).catch(() => []);
    g.lineCap = 'round'; g.lineJoin = 'round';
    const tracar = (lista, cor, w, tracejado) => {
      if (!lista.length) return;
      g.beginPath(); for (const f of lista) if (f.geometry?.paths) q.caminho(g, f.geometry.paths);
      g.setLineDash(tracejado ? [10, 7] : []); g.strokeStyle = cor; g.lineWidth = w; g.stroke(); g.setLineDash([]);
    };
    const w = nivel >= 17 ? 5 : nivel >= 15 ? 3.5 : 2.5;
    if (this.tipo === 'rotas') tracar(await consulta('Mapa_RedeViaria', 8, 'in_onibus = 1'), '#7c4dff', w);
    else if (this.tipo === 'terra') tracar(await consulta('Mapa_RedeViaria', 8, "in_pavim = 'TER'"), '#ff1744', w + 1);
    else if (this.tipo === 'propostas') tracar(await consulta('Mapa_RedeViaria', 16, '1=1'), '#ff9800', w, true);
    return tela;
  }
}

const Cesium = window.Cesium;
const ALTURA_MAX = 9000;
const RAIO = 0.04;

let iconeParada = null;
function paradaIcone() {
  if (iconeParada) return iconeParada;
  const c = document.createElement('canvas'); c.width = c.height = 40;
  const g = c.getContext('2d');
  g.fillStyle = '#1565c0'; g.strokeStyle = '#ffffff'; g.lineWidth = 3;
  g.beginPath(); g.roundRect ? g.roundRect(4, 4, 32, 32, 7) : g.rect(4, 4, 32, 32); g.fill(); g.stroke();
  g.fillStyle = '#ffffff'; g.fillRect(11, 11, 18, 14); g.fillStyle = '#1565c0'; g.fillRect(13, 13, 14, 6);
  g.fillStyle = '#ffffff'; g.beginPath(); g.arc(14, 28, 2.6, 0, 7); g.arc(26, 28, 2.6, 0, 7); g.fill();
  iconeParada = c;
  return c;
}

export class Vias {
  constructor({ globo }) {
    this.globo = globo;
    this.fonte = new Cesium.CustomDataSource('vias-mobilidade');
    globo.viewer.dataSources.add(this.fonte);
    this.fontePisca = new Cesium.CustomDataSource('vias-sem-asfalto');
    globo.viewer.dataSources.add(this.fontePisca);
    this.op = { rotas: false, paradas: false, semAsfalto: false, propostas: false };
    this._vez = 0;
    globo.camera.moveEnd.addEventListener(() => this.atualizar());
    // vermelho piscando (vias sem asfalto)
    this._pisca = new Cesium.CallbackProperty(() => Cesium.Color.fromCssColorString('#ff1744').withAlpha(0.35 + 0.65 * Math.abs(Math.sin(Date.now() / 450))), false);
  }

  _camada(tipo, ligar) {
    this._camadas ||= {};
    const atual = this._camadas[tipo];
    if (ligar && !atual) {
      this._camadas[tipo] = this.globo.viewer.imageryLayers.addImageryProvider(new ProvedorVias(tipo, this.globo.ret));
      this.globo.organizarPilha?.();
    } else if (!ligar && atual) { this.globo.viewer.imageryLayers.remove(atual, true); this._camadas[tipo] = null; }
  }

  definir(op) {
    Object.assign(this.op, op);
    this._camada('rotas', !!this.op.rotas); this._camada('terra', !!this.op.semAsfalto); this._camada('propostas', !!this.op.propostas);
    clearInterval(this._animando); this._animando = null;
    if (this.op.semAsfalto) this._animando = setInterval(() => { const c = this._camadas?.terra; if (c) { c.show = !c.show; this.globo.cena.requestRender(); } }, 700);
    this.globo.redesenhar();
    this._chave = null;
    this.atualizar();
  }

  async atualizar() {
    const vez = ++this._vez, op = this.op;
    const algum = op.paradas;
    const h = this.globo.camera.positionCartographic.height;
    if (!algum) { this.fonte.entities.removeAll(); this.fontePisca.entities.removeAll(); this._chave = null; this.globo.redesenhar(); return; }
    const c = this.globo.camera.positionCartographic;
    const lon = Cesium.Math.toDegrees(c.longitude), lat = Cesium.Math.toDegrees(c.latitude);
    const perto = h <= ALTURA_MAX;
    const chave = `${perto ? `${Math.round(lon / (RAIO / 2))}:${Math.round(lat / (RAIO / 2))}` : 'longe'}:${JSON.stringify(op)}`;
    if (chave === this._chave) return;
    const env = [lon - RAIO, lat - RAIO, lon + RAIO, lat + RAIO].join(',');
    const q = (S, id, onde, campos, comArea = true) => consultarOuServidor(S, id, { f: 'json', where: onde, outFields: campos, outSR: '4326', returnGeometry: 'true',
      ...(comArea ? { geometry: env, geometryType: 'esriGeometryEnvelope', inSR: '4326', spatialRel: 'esriSpatialRelIntersects' } : {}) })
      .then((r) => r.features || []).catch(() => []);
    const [vias, paradas, propostas] = await Promise.all([
      [], // linhas: nos blocos do mapa (ProvedorVias)
      perto && op.paradas ? q('Mapa_Acessibilidade', 41, '1=1', 'Name') : [],
      [],
    ]);
    if (vez !== this._vez) return;
    this.fonte.entities.suspendEvents();
    this.fonte.entities.removeAll();
    // vias sem asfalto numa fonte à parte, com cor fixa: o piscar só mostra e esconde a fonte (1.51: sem redesenhar a
    // cada quadro, que travava o mapa)
    this.fontePisca.entities.suspendEvents(); this.fontePisca.entities.removeAll();
    const linhaPisca = (paths) => { for (const p of paths || []) if (p.length > 1) this.fontePisca.entities.add({ polyline: { positions: Cesium.Cartesian3.fromDegreesArray(p.flat()), clampToGround: true, width: 5, material: Cesium.Color.fromCssColorString('#ff1744'), zIndex: 3 } }); };
    const linha = (paths, props) => { for (const p of paths || []) if (p.length > 1) this.fonte.entities.add({ polyline: { positions: Cesium.Cartesian3.fromDegreesArray(p.flat()), clampToGround: true, ...props } }); };
    for (const f of vias) {
      const a = f.attributes;
      if (op.semAsfalto && a.in_pavim === 'TER') linhaPisca(f.geometry?.paths);
      else if (op.rotas && Number(a.in_onibus) === 1) linha(f.geometry?.paths, { width: 3.5, material: Cesium.Color.fromCssColorString('#7c4dff'), zIndex: 2 });
    }
    for (const f of propostas) linha(f.geometry?.paths, { width: 3, zIndex: 1,
      material: new Cesium.PolylineDashMaterialProperty({ color: Cesium.Color.fromCssColorString('#ff9800'), dashLength: 14 }) });
    for (const f of paradas) {
      if (f.geometry?.x == null) continue;
      const ent = this.fonte.entities.add({ position: noChao(f.geometry.x, f.geometry.y),
        billboard: { image: paradaIcone(), width: 20, height: 20, disableDepthTestDistance: Number.POSITIVE_INFINITY,
          distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, ALTURA_MAX) } });
      ent.parada = { nome: f.attributes.Name };
    }
    this.fonte.entities.resumeEvents(); this.fontePisca.entities.resumeEvents();
    this._chave = chave;
    this.globo.redesenhar();
  }
}
