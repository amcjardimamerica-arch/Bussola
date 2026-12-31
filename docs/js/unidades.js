// Unidades Territoriais do Simplifica Goiânia (Mapa_Simplifica_Goiania_UsoDoSolo, camada 3), 1.72: desenhadas a partir do
// arquivo trazido pelo pacote de pendências (o serviço não estava no banco do sistema), em Regulação e Arrecadação.
import { ProvedorCanvas, Quadro } from './mapavetorial.js';
import { CFG } from './config.js';

const R = 6378137, mx = (lon) => (lon * Math.PI / 180) * R, my = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI / 180) / 2)) * R;
const dentro = (aneis, x, y) => { let d = false; for (const a of aneis) for (let i = 0, j = a.length - 1; i < a.length; j = i++) if ((a[i][1] > y) !== (a[j][1] > y) && x < ((a[j][0] - a[i][0]) * (y - a[i][1])) / (a[j][1] - a[i][1]) + a[i][0]) d = !d; return d; };

class ProvedorUT extends ProvedorCanvas {
  constructor(lista, retangulo) { super({ retangulo, nivelMinimo: 10 }); this.lista = lista; }
  async requestImage(x, y, nivel) {
    const ret = this._grade.tileXYToNativeRectangle(x, y, nivel), T = this._T, q = new Quadro(ret, T), tela = this._tela(), g = tela.getContext('2d');
    const vis = this.lista.filter((e) => !(e.b[2] < ret.west || e.b[0] > ret.east || e.b[3] < ret.south || e.b[1] > ret.north));
    g.beginPath(); for (const e of vis) q.caminho(g, e.m);
    g.globalAlpha = 0.45; g.fillStyle = 'rgb(252,236,204)'; g.fill('evenodd');
    g.globalAlpha = 1; g.strokeStyle = 'rgb(110,110,110)'; g.lineWidth = nivel >= 15 ? 1.2 : 0.7; g.stroke();
    if (nivel >= 15) {
      g.font = '700 11px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
      for (const e of vis) { if (!e.sigla) continue; const cx = q.x((e.b[0] + e.b[2]) / 2), cy = q.y((e.b[1] + e.b[3]) / 2);
        g.lineWidth = 3; g.strokeStyle = '#fff'; g.strokeText(e.sigla, cx, cy); g.fillStyle = '#5d4037'; g.fillText(e.sigla, cx, cy); }
    }
    return tela;
  }
}

export class UnidadesTerritoriais {
  constructor({ globo, identificar }) { Object.assign(this, { globo, identificar, ligado: false }); }
  _carregar() {
    return (this._p ||= fetch(`${CFG.dados}cadastro/unidades_territoriais.geojson`).then((r) => r.json()).then((d) => d.features.map((f) => {
      const aneis = (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates).flat();
      const m = aneis.map((a) => a.map(([lon, lat]) => [mx(lon), my(lat)])); const xs = m.flat().map((v) => v[0]), ys = m.flat().map((v) => v[1]);
      return { ll: aneis, m, p: f.properties, sigla: f.properties.sigla, b: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
    })).catch(() => []));
  }
  async definir(ligado) {
    this.ligado = ligado;
    if (this.camada) { this.globo.viewer.imageryLayers.remove(this.camada, true); this.camada = null; }
    if (!ligado) { this.globo.redesenhar(); return; }
    this.lista = await this._carregar();
    if (!this.ligado) return;
    this.camada = this.globo.viewer.imageryLayers.addImageryProvider(new ProvedorUT(this.lista, this.globo.ret));
    this.globo.organizarPilha?.(); this.globo.redesenhar();
  }
  aoClicarPonto(ponto) {
    if (!this.ligado || !ponto || !this.lista) return false;
    const e = this.lista.find((x) => dentro(x.ll, ponto.lon, ponto.lat));
    if (!e) return false;
    const id = this.identificar, p = e.p;
    id.abrir({ titulo: [p.sigla, p.nm_des || p.nm].filter(Boolean).join(' — ') || 'Unidade territorial', subtitulo: 'Unidades Territoriais · Simplifica Goiânia', ponto });
    id.corpo.textContent = '';
    id.corpo.append(id.tabela([['Sigla', p.sigla], ['Descrição', p.nm_des], ['Nome', p.nm], ['Tipo', p.tp_des], ['Tipo de AEIS', p.tp_aeis], ['Decreto', p.nr_decr], ['Processo', p.nr_proc]]
      .filter(([, v]) => v != null && String(v).trim() !== '').map(([k, v]) => [k, String(v)])));
    return true;
  }
}
