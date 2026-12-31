// Vias e Mobilidade (1.37): desenho próprio, sem as escalas nem os rótulos do Mapa Fácil.
//  - Rotas de ônibus: vias com in_onibus = 1 (Mapa_RedeViaria/8).
//  - Pontos e paradas de ônibus: pontos oficiais da RMTC (número, endereço e linhas), só os de Goiânia.
//  - Vias sem asfalto: in_pavim = 'TER' (terra), em vermelho piscando.
//  - Vias propostas: Mapa_RedeViaria/16 — ruas ainda não abertas (sem sequer rua de terra), tracejadas.
// As linhas da cidade são montadas para a área vista (até ~9 km de altura); as vias propostas, de uma vez.
import { consultarOuServidor } from './banco.js';
import { CFG } from './config.js';
import { el, imagemUnica } from './util.js';
import { noChao } from './globo.js';
import { ProvedorCanvas, Quadro } from './mapavetorial.js';

/**
 * 1.51: as linhas (rotas de ônibus, vias sem asfalto e vias propostas) são desenhadas nos blocos do mapa, como as ruas —
 * linhas coladas ao relevo uma a uma travavam o navegador por vários segundos.
 */
class ProvedorVias extends ProvedorCanvas {
  constructor(tipo, retangulo, vias) { super({ retangulo, nivelMinimo: tipo === 'eixos' ? 0 : tipo === 'corredores' ? 9 : 11 }); this.tipo = tipo; this.vias = vias; }
  async requestImage(x, y, nivel) {
    const ret = this._grade.tileXYToNativeRectangle(x, y, nivel);
    const T = this._T, q = new Quadro(ret, T), tela = this._tela(), g = tela.getContext('2d');
    const env = [ret.west, ret.south, ret.east, ret.north].join(',');
    const consulta = (S, id, onde) => consultarOuServidor(S, id, { f: 'json', where: onde, outFields: 'OBJECTID', geometry: env, geometryType: 'esriGeometryEnvelope',
      inSR: '102100', outSR: '102100', spatialRel: 'esriSpatialRelIntersects', returnGeometry: 'true' }).then((r) => r.features || []).catch(() => []);
    g.lineCap = 'round'; g.lineJoin = 'round';
    if (this.tipo === 'eixos') {
      // Avenidas e Eixos Principais (1.59): faixa azul #0000FF em qualquer altura, a partir do arquivo de eixos
      const lista = await this.vias.eixos();
      const f = (ret.east - ret.west) * 0.03;
      g.beginPath();
      for (const e of lista) if (e.b[2] >= ret.west - f && e.b[0] <= ret.east + f && e.b[3] >= ret.south - f && e.b[1] <= ret.north + f) q.caminho(g, [e.m]);
      g.strokeStyle = '#0000FF'; g.lineWidth = nivel >= 16 ? 6 : nivel >= 14 ? 4 : nivel >= 12 ? 3 : 2; g.stroke();
      return tela;
    }
    if (this.tipo === 'corredores') {
      // Faixas e corredores exclusivos de ônibus (BRT e corredores preferenciais), desenhados nos blocos do mapa (1.63)
      const lista = await this.vias.corredores();
      const f = (ret.east - ret.west) * 0.03;
      g.beginPath();
      for (const e of lista) if (e.b[2] >= ret.west - f && e.b[0] <= ret.east + f && e.b[3] >= ret.south - f && e.b[1] <= ret.north + f) q.caminho(g, [e.m]);
      g.strokeStyle = '#2962FF'; g.lineWidth = nivel >= 16 ? 5 : nivel >= 14 ? 3.5 : 2.5; g.stroke();
      return tela;
    }
    const tracar = (lista, cor, w, tracejado) => {
      if (!lista.length) return;
      g.beginPath(); for (const f of lista) if (f.geometry?.paths) q.caminho(g, f.geometry.paths);
      g.setLineDash(tracejado ? [10, 7] : []); g.strokeStyle = cor; g.lineWidth = w; g.stroke(); g.setLineDash([]);
    };
    const w = nivel >= 17 ? 5 : nivel >= 15 ? 3.5 : 2.5;
    if (this.tipo === 'rotas') {
      // 1.61: uma linha fina por rota oficial da RMTC, cada uma na sua faixa (paralelas, sem sobrepor): as mais longas ao
      // centro. Vermelho = entre terminais; amarelo = leva a um terminal; verde = não passa por terminal.
      const linhas = await this.vias.linhasOnibus();
      const mpp = (ret.east - ret.west) / T, passo = Math.max(1.6, 3.2 / mpp), esp = nivel >= 16 ? 1.6 : 1.2;
      const fol = (ret.east - ret.west) * 0.25;
      const COR = { terminais: '#FF0000', alimenta: '#FFD600', sem: '#00C853' };
      for (const l of linhas) {
        const k = l.faixa, desl = (k % 2 ? 1 : -1) * Math.ceil(k / 2) * passo;
        g.beginPath();
        let algum = false;
        for (const parte of l.partes) {
          if (parte.b[2] < ret.west - fol || parte.b[0] > ret.east + fol || parte.b[3] < ret.south - fol || parte.b[1] > ret.north + fol) continue;
          const px = parte.m.map((v) => [q.x(v[0]), q.y(v[1])]);
          for (let i = 0; i < px.length; i++) {
            // normal média dos trechos vizinhos, para a linha deslocada acompanhar as curvas
            const a = px[Math.max(0, i - 1)], b = px[Math.min(px.length - 1, i + 1)];
            const dx = b[0] - a[0], dy = b[1] - a[1], n = Math.hypot(dx, dy) || 1;
            const x = px[i][0] - (dy / n) * desl, y = px[i][1] + (dx / n) * desl;
            if (i) g.lineTo(x, y); else g.moveTo(x, y);
          }
          algum = true;
        }
        if (algum) { g.strokeStyle = COR[l.classe] || COR.sem; g.lineWidth = esp; g.stroke(); }
      }
    }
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

const URL_RMTC = 'https://www.rmtcgoiania.com.br';

let iconeTerminal = null;
function terminalIcone() {
  if (iconeTerminal) return iconeTerminal;
  const c = document.createElement('canvas'); c.width = c.height = 48;
  const g = c.getContext('2d');
  g.fillStyle = '#D50000'; g.strokeStyle = '#ffffff'; g.lineWidth = 4; g.beginPath(); g.arc(24, 24, 20, 0, 7); g.fill(); g.stroke();
  g.fillStyle = '#ffffff'; g.font = '800 26px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('T', 24, 25);
  iconeTerminal = c;
  return c;
}

export class Vias {
  /** Faixas e corredores exclusivos de ônibus (dados/transito/faixas_onibus.json), em coordenadas do mapa. */
  corredores() {
    const R = 6378137, mx = (lon) => (lon * Math.PI / 180) * R, my = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI / 180) / 2)) * R;
    return (this._corredores ||= fetch(new URL('../dados/transito/faixas_onibus.json', import.meta.url)).then((r) => r.json()).then((d) => d.itens.map((e) => {
      const m = e.c.map(([x, y]) => [mx(x), my(y)]); const xs = m.map((v) => v[0]), ys = m.map((v) => v[1]);
      return { m, nome: e.p[0], b: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
    })).catch(() => []));
  }

  /** Rotas oficiais da RMTC (dados/transporte/linhas_onibus.json), em coordenadas do mapa. */
  linhasOnibus() {
    const R = 6378137, mx = (lon) => (lon * Math.PI / 180) * R, my = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI / 180) / 2)) * R;
    return (this._linhas ||= fetch(`${CFG.dados}transporte/linhas_onibus.json`).then((r) => r.json()).then((d) => d.linhas.map((l) => ({ ...l,
      partes: l.p.map((p) => { const m = p.map(([x, y]) => [mx(x), my(y)]); const xs = m.map((v) => v[0]), ys = m.map((v) => v[1]);
        return { ll: p, m, b: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] }; }) }))).catch(() => []));
  }

  /** Clique no mapa com as rotas ligadas: as linhas que passam a até ~15 m do ponto, com os dados oficiais. */
  aoClicarPonto(ponto) {
    if (!this.op.rotas || !ponto || !this._linhasProntas) return false;
    const kx = Math.cos((ponto.lat * Math.PI) / 180), lim = 0.00014 ** 2, achadas = [];
    for (const l of this._linhasProntas) {
      let perto = false;
      for (const parte of l.partes) { const p = parte.ll;
        for (let i = 1; i < p.length && !perto; i++) {
          const ax = (p[i - 1][0] - ponto.lon) * kx, ay = p[i - 1][1] - ponto.lat, bx = (p[i][0] - ponto.lon) * kx, by = p[i][1] - ponto.lat;
          const vx = bx - ax, vy = by - ay, l2 = vx * vx + vy * vy || 1e-18, t = Math.max(0, Math.min(1, -(ax * vx + ay * vy) / l2));
          if ((ax + t * vx) ** 2 + (ay + t * vy) ** 2 < lim) perto = true;
        }
        if (perto) break; }
      if (perto) achadas.push(l);
    }
    if (!achadas.length) return false;
    const id = this.identificar, CL = { terminais: 'Entre terminais', alimenta: 'Leva a um terminal', sem: 'Não passa por terminal' };
    const horarios = this._horarios || {};
    if (!this._horariosP) this._horariosP = fetch(`${CFG.dados}transporte/linhas_horarios.json`).then((r) => r.json()).then((d) => { this._horarios = d.linhas; }).catch(() => {});
    id.abrir({ titulo: achadas.length === 1 ? `Linha ${achadas[0].n}` : `${achadas.length} linhas de ônibus`, subtitulo: 'Transporte Coletivo · RMTC', ponto });
    id.corpo.textContent = '';
    for (const l of achadas.sort((a, b) => a.n.localeCompare(b.n))) {
      id.corpo.append(el('h4', { class: 'subtitulo' }, `${l.n} — ${l.nome}`),
        id.tabela([['Classificação', CL[l.classe]], ['Tipo (RMTC)', l.tipo || '—'], ['Extensão (ida e volta)', `${String(l.km).replace('.', ',')} km`],
          // quadro de frequência da RMTC (1.72): primeiro e último horário e intervalos por faixa, por tipo de dia
          ...((horarios[l.n]?.dias || []).map((d) => [d.dia, `${d.primeiro || '—'} às ${d.ultimo || '—'}${d.faixas?.length ? ' · ' + d.faixas.map((f) => `${f.faixa}: ${f.intervalo}`).join('; ') : ''}`]))]),
        el('div', { class: 'linha-botoes centro' }, el('a', { class: 'botao-texto', href: `${URL_RMTC}/linhas-e-trajetos/toda-a-rede?buscar=${l.n}`, target: '_blank', rel: 'noopener' }, 'Itinerário e horários (RMTC)')));
    }
    return true;
  }

  /** Eixos principais (arteriais e expressas) em coordenadas do mapa, com a caixa de cada trecho. */
  eixos() {
    const R = 6378137, mx = (lon) => (lon * Math.PI / 180) * R, my = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI / 180) / 2)) * R;
    return (this._eixos ||= fetch(`${CFG.dados}transporte/eixos.json`).then((r) => r.json()).then((d) => d.eixos.map((e) => {
      const m = e.p.map(([x, y]) => [mx(x), my(y)]);
      const xs = m.map((v) => v[0]), ys = m.map((v) => v[1]);
      return { m, b: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
    })).catch(() => []));
  }

  /** Pontos de ônibus oficiais da RMTC (número, endereço e linhas), só os de Goiânia (dados/transporte/pontos_onibus.json). */
  async _paradasRmtc(o, s, l, n) {
    if (!this._rmtc) {
      this._rmtc = fetch(`${CFG.dados}transporte/pontos_onibus.json`).then((r) => r.json()).then((d) => {
        const C = Object.fromEntries(d.colunas.map((c, i) => [c, i]));
        return d.pontos.map((x) => ({ n: x[C.numero], lon: x[C.lon], lat: x[C.lat], endereco: x[C.endereco], linhas: x[C.linhas] }));
      }).catch(() => []);
    }
    return (await this._rmtc).filter((p) => p.lon >= o && p.lon <= l && p.lat >= s && p.lat <= n);
  }

  /** Clique no ponto de ônibus: número, endereço e linhas que passam, com o link dos horários na RMTC. */
  aoClicar(pego) {
    const t = pego?.id?.terminal;
    if (t && this.identificar) {
      const nome = t.a.Name || t.a.nome || t.a.NOME || t.a.nm || 'Terminal de ônibus';
      this.identificar.abrir({ titulo: String(nome), subtitulo: 'Terminal de ônibus · Goiânia', ponto: { lon: t.lon, lat: t.lat, alt: NaN } });
      this.identificar.corpo.textContent = '';
      this.identificar.corpo.append(this.identificar.tabela(Object.entries(t.a).filter(([k, v]) => v != null && String(v).trim() !== '' && !/^(OBJECTID|FID|Shape)/i.test(k)).map(([k, v]) => [k, String(v)])));
      return true;
    }
    const p = pego?.id?.parada;
    if (!p || !this.identificar) return false;
    const id = this.identificar;
    id.abrir({ titulo: `Ponto ${p.n}`, subtitulo: `Ponto de ônibus · ${p.endereco || 'Goiânia'}`, ponto: { lon: p.lon, lat: p.lat, alt: NaN } });
    id.corpo.textContent = '';
    id.corpo.append(id.tabela([['Número do ponto (RMTC)', String(p.n)], ['Endereço', p.endereco || '—'],
      ['Linhas que passam', p.linhas?.length ? p.linhas.join(', ') : '—'], ['Quantidade de linhas', String(p.linhas?.length || 0)]]));
    const horarios = `${URL_RMTC}/index.php?option=com_rmtclinhas&view=pedhorarios&format=raw&ponto=${p.n}`;
    id.corpo.append(el('div', { class: 'linha-botoes centro' }, el('a', { class: 'botao-texto', href: horarios, target: '_blank', rel: 'noopener' }, 'Próximos horários (RMTC)')));
    return true;
  }

  constructor({ globo, identificar }) {
    this.identificar = identificar;
    this.globo = globo;
    this.fonte = new Cesium.CustomDataSource('vias-mobilidade');
    globo.viewer.dataSources.add(this.fonte);
    this.fontePisca = new Cesium.CustomDataSource('vias-sem-asfalto');
    globo.viewer.dataSources.add(this.fontePisca);
    this.op = { rotas: false, paradas: false, semAsfalto: false, propostas: false, eixos: false, terminais: false };
    this._vez = 0;
    globo.camera.moveEnd.addEventListener(() => this.atualizar());
    // vermelho piscando (vias sem asfalto)
    this._pisca = new Cesium.CallbackProperty(() => Cesium.Color.fromCssColorString('#ff1744').withAlpha(0.35 + 0.65 * Math.abs(Math.sin(Date.now() / 450))), false);
  }

  _camada(tipo, ligar) {
    this._camadas ||= {};
    const atual = this._camadas[tipo];
    if (ligar && !atual) {
      this._camadas[tipo] = this.globo.viewer.imageryLayers.addImageryProvider(new ProvedorVias(tipo, this.globo.ret, this));
      this.globo.organizarPilha?.();
    } else if (!ligar && atual) { this.globo.viewer.imageryLayers.remove(atual, true); this._camadas[tipo] = null; }
  }

  definir(op) {
    Object.assign(this.op, op);
    this._camada('eixos', !!this.op.eixos);
    this._camada('corredores', !!this.op.corredores);
    this._camada('rotas', !!this.op.rotas);
    if (this.op.rotas && !this._linhasProntas) this.linhasOnibus().then((l) => { this._linhasProntas = l; }); this._camada('terra', !!this.op.semAsfalto); this._camada('propostas', !!this.op.propostas);
    clearInterval(this._animando); this._animando = null;
    if (this.op.semAsfalto) this._animando = setInterval(() => { if (document.hidden) return; const c = this._camadas?.terra; if (c) { c.alpha = c.alpha ? 0 : 1; this.globo.cena.requestRender(); } }, 1000);
    this.globo.redesenhar();
    this._chave = null;
    this.atualizar();
  }

  async atualizar() {
    const vez = ++this._vez, op = this.op;
    const algum = op.paradas || op.terminais;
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
      perto && op.paradas ? this._paradasRmtc(lon - RAIO, lat - RAIO, lon + RAIO, lat + RAIO) : [],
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
    if (op.terminais) {
      this._terminais ||= consultarOuServidor('Mapa_Acessibilidade', 40, { f: 'json', where: '1=1', outFields: '*', outSR: '4326', returnGeometry: 'true',
        geometry: '-49.5,-16.9,-49.0,-16.4', geometryType: 'esriGeometryEnvelope', inSR: '4326' }).then((r) => r.features || []).catch(() => []);
      for (const f of await this._terminais) {
        if (f.geometry?.x == null) continue;
        const ent = this.fonte.entities.add({ position: noChao(f.geometry.x, f.geometry.y),
          billboard: { image: imagemUnica(terminalIcone()), width: 30, height: 30, disableDepthTestDistance: Number.POSITIVE_INFINITY } });
        ent.terminal = { a: f.attributes, lon: f.geometry.x, lat: f.geometry.y };
      }
    }
    for (const p of paradas) {
      const ent = this.fonte.entities.add({ position: noChao(p.lon, p.lat),
        billboard: { image: imagemUnica(paradaIcone()), width: 20, height: 20, disableDepthTestDistance: Number.POSITIVE_INFINITY,
          distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, ALTURA_MAX) } });
      ent.parada = p;
    }
    this.fonte.entities.resumeEvents(); this.fontePisca.entities.resumeEvents();
    this._chave = chave;
    this.globo.redesenhar();
  }
}
