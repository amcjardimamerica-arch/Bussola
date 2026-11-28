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
    this.lista = [];
    globo.camera.moveEnd.addEventListener(() => this.atualizar());
  }

  definir(ligado) { this.ligado = ligado; this._chave = null; this.atualizar(); }

  /** Só guarda os segmentos da área vista (para o clique); o desenho é feito nos blocos do mapa (mapavetorial.js). */
  async atualizar() {
    const vez = ++this._vez;
    const c = this.globo.camera.positionCartographic;
    if (!this.ligado || c.height > ALTURA_MAX) { this.lista = []; this._chave = null; return; }
    const lon = Cesium.Math.toDegrees(c.longitude), lat = Cesium.Math.toDegrees(c.latitude);
    const chave = `${Math.round(lon / (RAIO / 2))}:${Math.round(lat / (RAIO / 2))}`;
    if (chave === this._chave) return;
    const r = await consultarOuServidor('Feature_Base', 7, { f: 'json', where: '1=1', outFields: 'id,id_log,tp_log,nm_log,nm,logbai,in_pavim,in_hie',
      geometry: [lon - RAIO, lat - RAIO, lon + RAIO, lat + RAIO].join(','), geometryType: 'esriGeometryEnvelope', inSR: '4326', outSR: '4326',
      spatialRel: 'esriSpatialRelIntersects', returnGeometry: 'true' }).catch(() => ({ features: [] }));
    if (vez !== this._vez) return;
    this.lista = (r.features || []).map((f) => ({ a: f.attributes, paths: f.geometry?.paths || [] }));
    this._chave = chave;
  }

  /** Clique no mapa: o segmento mais perto (até ~8 m) abre a ficha. */
  aoClicarPonto(ponto) {
    if (!this.ligado || !ponto || !this.lista?.length) return false;
    const kx = Math.cos((ponto.lat * Math.PI) / 180);
    let melhor = null, dm = (0.00008) ** 2;
    for (const s of this.lista) for (const p of s.paths) for (let i = 1; i < p.length; i++) {
      const ax = (p[i - 1][0] - ponto.lon) * kx, ay = p[i - 1][1] - ponto.lat, bx = (p[i][0] - ponto.lon) * kx, by = p[i][1] - ponto.lat;
      const vx = bx - ax, vy = by - ay, l2 = vx * vx + vy * vy || 1e-18, t = Math.max(0, Math.min(1, -(ax * vx + ay * vy) / l2));
      const d = (ax + t * vx) ** 2 + (ay + t * vy) ** 2;
      if (d < dm) { dm = d; melhor = s; }
    }
    if (!melhor) return false;
    this.abrir(melhor);
    return true;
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
