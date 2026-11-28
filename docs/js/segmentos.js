// Segmentos de Logradouro (1.49), na Base Cadastral: cada trecho de rua entre dois cruzamentos, do começo ao fim,
// com cor alternada entre vizinhos e um marcador em cada ponta (onde um segmento termina e o outro começa).
// O clique abre a ficha: logradouro, bairro, extensão e — a informar, se faltar no cadastro — sentido (mão única ou
// dupla), largura da via (de margem a margem) e largura da calçada. O que for informado é gravado no banco de dados.
import { consultarOuServidor } from './banco.js';
import { el, aviso, fmtNum } from './util.js';
import { gravacaoAberta, lerDado, gravarDado } from './gravacao.js';

const Cesium = window.Cesium;
const ALTURA_MAX = 3000;
const RAIO = 0.01;
const CORES = ['#ffd600', '#ff6d00'];
const guardado = (k) => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } };

function extensao(paths) {
  let m = 0;
  for (const p of paths || []) for (let i = 1; i < p.length; i++) {
    const [x1, y1] = p[i - 1], [x2, y2] = p[i];
    const kx = 111320 * Math.cos(((y1 + y2) / 2) * Math.PI / 180);
    m += Math.hypot((x2 - x1) * kx, (y2 - y1) * 110570);
  }
  return m;
}

export class Segmentos {
  constructor({ globo, identificar }) {
    Object.assign(this, { globo, identificar, ligado: false, _vez: 0 });
    this.fonte = new Cesium.CustomDataSource('segmentos-logradouro');
    this.pontas = globo.cena.primitives.add(new Cesium.PointPrimitiveCollection());
    globo.viewer.dataSources.add(this.fonte);
    globo.camera.moveEnd.addEventListener(() => this.atualizar());
  }

  definir(ligado) { this.ligado = ligado; this._chave = null; this.atualizar(); }

  async atualizar() {
    const vez = ++this._vez;
    const c = this.globo.camera.positionCartographic;
    if (!this.ligado || c.height > ALTURA_MAX) { this.fonte.entities.removeAll(); this.pontas.removeAll(); this._chave = null; this.globo.redesenhar(); return; }
    const lon = Cesium.Math.toDegrees(c.longitude), lat = Cesium.Math.toDegrees(c.latitude);
    const chave = `${Math.round(lon / (RAIO / 2))}:${Math.round(lat / (RAIO / 2))}`;
    if (chave === this._chave) return;
    const r = await consultarOuServidor('Feature_Base', 7, { f: 'json', where: '1=1', outFields: 'id,id_log,tp_log,nm_log,nm,logbai,in_pavim,in_hie',
      geometry: [lon - RAIO, lat - RAIO, lon + RAIO, lat + RAIO].join(','), geometryType: 'esriGeometryEnvelope', inSR: '4326', outSR: '4326',
      spatialRel: 'esriSpatialRelIntersects', returnGeometry: 'true' }).catch(() => ({ features: [] }));
    if (vez !== this._vez) return;
    this.fonte.entities.suspendEvents();
    this.fonte.entities.removeAll(); this.pontas.removeAll();
    // cor alternada entre segmentos vizinhos do mesmo logradouro (pela ordem do cadastro) para não se confundirem
    const contagem = new Map();
    for (const f of r.features || []) {
      const a = f.attributes, paths = f.geometry?.paths || [];
      const k = a.id_log ?? a.nm_log;
      const n = (contagem.get(k) || 0); contagem.set(k, n + 1);
      const cor = Cesium.Color.fromCssColorString(CORES[n % 2]);
      for (const p of paths) {
        if (p.length < 2) continue;
        const ent = this.fonte.entities.add({ polyline: { positions: Cesium.Cartesian3.fromDegreesArray(p.flat()), width: 5, clampToGround: true, material: cor } });
        ent.segmento = { a, paths };
        for (const q of [p[0], p[p.length - 1]]) {
          this.pontas.add({ position: Cesium.Cartesian3.fromDegrees(q[0], q[1], 780), pixelSize: 7, color: Cesium.Color.WHITE,
            outlineColor: Cesium.Color.BLACK, outlineWidth: 2, disableDepthTestDistance: Number.POSITIVE_INFINITY });
        }
      }
    }
    this.fonte.entities.resumeEvents();
    this._chave = chave;
    this.globo.redesenhar();
  }

  aoClicar(pego) {
    const s = pego?.id?.segmento;
    if (!s) return false;
    this.abrir(s);
    return true;
  }

  async abrir({ a, paths }) {
    const id = this.identificar;
    const nome = [a.tp_log, a.nm_log || a.nm].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim() || 'Logradouro';
    const p0 = paths[0] || [];
    const meio = p0[Math.floor(p0.length / 2)] || [0, 0];
    id.abrir({ titulo: nome, subtitulo: `Segmento de logradouro · ${a.logbai || 'Goiânia'}`, ponto: { lon: meio[0], lat: meio[1], alt: NaN } });
    id.corpo.textContent = '';
    const chave = `segmentos/${a.id || `${a.id_log}-${meio[0].toFixed(5)}-${meio[1].toFixed(5)}`}.json`;
    const local = `bussola:${chave}`;
    let d = guardado(local) || {};
    if (gravacaoAberta()) { try { d = { ...d, ...((await lerDado(chave)) || {}) }; } catch { /* */ } }
    id.corpo.append(id.tabela([
      ['Logradouro', nome],
      ['Bairro', a.logbai || '—'],
      ['Extensão do segmento', `${fmtNum(Math.round(extensao(paths)))} m`],
      ['Pavimentação', { ASF: 'Asfalto', TER: 'Terra' }[a.in_pavim] || '—'],
    ]));
    const campo = (k, rot, opcoes) => {
      const inp = opcoes
        ? el('select', { class: 'campo' }, el('option', { value: '' }, '— a informar —'), ...opcoes.map((o) => el('option', { value: o, selected: d[k] === o }, o)))
        : el('input', { class: 'campo', value: d[k] || '', placeholder: 'a informar (m)', inputmode: 'decimal' });
      inp.addEventListener('change', () => {
        d[k] = inp.value;
        try { localStorage.setItem(local, JSON.stringify(d)); } catch { /* */ }
        if (gravacaoAberta()) gravarDado(chave, (atual) => ({ ...(atual || {}), [k]: inp.value, logradouro: nome }), `Segmento ${nome}: ${rot.toLowerCase()}`)
          .then(() => aviso(`${rot} gravado.`), () => aviso(`${rot} guardado só neste aparelho.`, 'alerta'));
      });
      return el('label', { class: 'rotulo-faixa bloco' }, el('span', {}, rot), inp);
    };
    id.corpo.append(campo('sentido', 'Sentido', ['Mão única', 'Mão dupla']), campo('largura', 'Largura da via (margem a margem)'),
      campo('calcada', 'Largura da calçada'));
  }
}
