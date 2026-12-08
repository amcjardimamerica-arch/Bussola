// Segmentos de Logradouro (1.49), na Base Cadastral: cada trecho de rua entre dois cruzamentos, do começo ao fim,
// com cor alternada entre vizinhos e um marcador em cada ponta (onde um segmento termina e o outro começa).
// O clique abre a ficha: logradouro, bairro, extensão e — a informar, se faltar no cadastro — sentido (mão única ou
// dupla), largura da via (de margem a margem) e largura da calçada. O que for informado é gravado no banco de dados.
import { consultarOuServidor } from './banco.js';
import { carregarSegmentos } from './mapavetorial.js';
import { CFG } from './config.js';
import { el, aviso, fmtNum } from './util.js';
import { gravacaoAberta, lerDado, gravarDado } from './gravacao.js';

const Cesium = window.Cesium;
const ALTURA_MAX = 5000; // aparecem e são selecionáveis até 5 km (1.67)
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
    const raio = Math.max(RAIO, (c.height / 111000) * 0.9);
    const chave = `${Math.round(lon / (raio / 2))}:${Math.round(lat / (raio / 2))}:${Math.round(raio * 1000)}`;
    if (chave === this._chave) return;
    // 1.80: os mesmos segmentos do desenho (pistas duplas sem canteiro unificadas), para a seleção mostrar uma linha só
    const todos = await carregarSegmentos();
    if (vez !== this._vez) return;
    if (todos) {
      this.lista = todos.filter((x) => { const p = x.ll.flat(); return p.some(([a, b]) => Math.abs(a - lon) < raio && Math.abs(b - lat) < raio); }).map((x) => ({ a: x.a, paths: x.ll }));
    } else {
      const r = await consultarOuServidor('Feature_Base', 7, { f: 'json', where: '1=1', outFields: 'id,id_log,tp_log,nm_log,nm,logbai,in_pavim,in_hie',
        geometry: [lon - raio, lat - raio, lon + raio, lat + raio].join(','), geometryType: 'esriGeometryEnvelope', inSR: '4326', outSR: '4326',
        spatialRel: 'esriSpatialRelIntersects', returnGeometry: 'true' }).catch(() => ({ features: [] }));
      if (vez !== this._vez) return;
      this.lista = (r.features || []).map((f) => ({ a: f.attributes, paths: f.geometry?.paths || [] }));
    }
    this._chave = chave;
  }

  /** Clique no mapa: o segmento mais perto (até ~8 m) abre a ficha. */
  aoClicarPonto(ponto) {
    if (!this.ligado || !ponto || !this.lista?.length) return false;
    const kx = Math.cos((ponto.lat * Math.PI) / 180);
    // tolerância do clique cresce com a altura (de ~8 m de perto a ~40 m a 5 km)
    const tol = 0.00008 * Math.max(1, this.globo.camera.positionCartographic.height / 1000);
    let melhor = null, dm = tol ** 2;
    for (const s of this.lista) for (const p of s.paths) for (let i = 1; i < p.length; i++) {
      const ax = (p[i - 1][0] - ponto.lon) * kx, ay = p[i - 1][1] - ponto.lat, bx = (p[i][0] - ponto.lon) * kx, by = p[i][1] - ponto.lat;
      const vx = bx - ax, vy = by - ay, l2 = vx * vx + vy * vy || 1e-18, t = Math.max(0, Math.min(1, -(ax * vx + ay * vy) / l2));
      const d = (ax + t * vx) ** 2 + (ay + t * vy) ** 2;
      if (d < dm) { dm = d; melhor = s; }
    }
    // cruzamento: clique perto de uma ponta (até ~6 m) abre as ruas que se encontram ali
    let ponta = null, dp = (tol * 0.75) ** 2;
    for (const s of this.lista) for (const p of s.paths) for (const v of [p[0], p[p.length - 1]]) {
      const d = ((v[0] - ponto.lon) * kx) ** 2 + (v[1] - ponto.lat) ** 2;
      if (d < dp) { dp = d; ponta = v; }
    }
    if (ponta) { this.abrirCruzamento(ponta); return true; }
    if (!melhor) return false;
    this.abrir(melhor);
    return true;
  }

  /** Ruas que se cruzam num ponto (pontas de segmentos a até ~5 m). */
  abrirCruzamento(v) {
    const kx = Math.cos((v[1] * Math.PI) / 180), perto = (q) => Math.hypot((q[0] - v[0]) * kx, q[1] - v[1]) < 0.00005;
    const ruas = new Map();
    for (const s of this.lista) if (s.paths.some((p) => perto(p[0]) || perto(p[p.length - 1]))) {
      const nome = [s.a.tp_log, s.a.nm_log || s.a.nm].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
      if (nome) ruas.set(nome, (ruas.get(nome) || 0) + 1);
    }
    const id = this.identificar, nomes = [...ruas.keys()];
    id.abrir({ titulo: nomes.length > 1 ? `${nomes[0]} × ${nomes[1]}` : (nomes[0] || 'Cruzamento'), subtitulo: 'Cruzamento de logradouros', ponto: { lon: v[0], lat: v[1], alt: NaN } });
    id.corpo.textContent = '';
    id.corpo.append(id.tabela(nomes.map((n, i) => [`Logradouro ${i + 1}`, n]).concat([['Segmentos que chegam ao ponto', String([...ruas.values()].reduce((a, b) => a + b, 0))]])));
    this._piscar([]);
  }

  /** Destaca, piscando, todos os segmentos do logradouro escolhido (a sua extensão inteira na área vista). */
  _piscar(segs) {
    if (!this.fontePisca) { this.fontePisca = new Cesium.CustomDataSource('segmento-escolhido'); this.globo.viewer.dataSources.add(this.fontePisca); }
    clearInterval(this._tPisca);
    this.fontePisca.entities.removeAll();
    if (!segs.length) { this.globo.redesenhar(); return; }
    for (const s of segs) for (const p of s.paths) if (p.length > 1) this.fontePisca.entities.add({ polyline: { positions: Cesium.Cartesian3.fromDegreesArray(p.flat()), clampToGround: true, width: 7, material: Cesium.Color.fromCssColorString('#00E5FF') } });
    this.fontePisca.show = true; // 1.66: fica aceso, sem piscar; apaga quando a janela fecha
    this._tPisca = setInterval(() => { if (document.querySelector('#ficha')?.hidden) this._piscar([]); }, 800);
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
    id.abrir({ titulo: nome, subtitulo: 'Segmento de logradouro · Goiânia', ponto: { lon: meio[0], lat: meio[1], alt: NaN } });
    id.corpo.textContent = '';
    // extensão do logradouro inteiro na cidade, sem contar duas vezes as pistas paralelas (data/logradouros_extensao.json)
    const tabela = await (this._extensoes ||= fetch(`${CFG.dados}logradouros_extensao.json`).then((r) => r.json()).then((d) => d.logradouros).catch(() => ({})));
    const ext = tabela[String(a.id_log ?? `n:${a.nm_log}`)];
    // 1.87: acende o logradouro INTEIRO (todos os segmentos dele na cidade), não só os da área vista
    carregarSegmentos().then((todos) => {
      const mesmo = (x) => (a.id_log != null ? x.id_log === a.id_log : x.nm_log === a.nm_log);
      const lista = todos ? todos.filter((x) => mesmo(x.a)).map((x) => ({ a: x.a, paths: x.ll })) : this.lista.filter((x) => mesmo(x.a));
      this._piscar(lista);
    });
    const chave = `segmentos/${a.id || `${a.id_log}-${meio[0].toFixed(5)}-${meio[1].toFixed(5)}`}.json`;
    const local = `bussola:${chave}`;
    let d = guardado(local) || {};
    if (gravacaoAberta()) { try { d = { ...d, ...((await lerDado(chave)) || {}) }; } catch { /* */ } }
    id.corpo.append(id.tabela([
      ['Logradouro', nome],
      ...(a.logbai && !/^\d+$/.test(String(a.logbai).trim()) ? [['Bairro', a.logbai]] : []), // o cadastro traz só um código; não é mostrado
      ['Extensão do logradouro', ext ? `${fmtNum(ext[1])} m` : '—'],
      ['Segmentos do logradouro', ext ? String(ext[3]) : '—'],
      ['Extensão deste segmento', `${fmtNum(Math.round(extensao(paths)))} m`],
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
