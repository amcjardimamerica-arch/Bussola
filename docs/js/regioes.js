// Regiões de visita do Jardim América e Nova Suíça (Associação → projetos), 1.89.
// Do KML "09 - Visitas": 21 regiões, cada uma com a contagem de quadras e lotes (lotes do levantamento da Associação).
// Selecionar uma ou mais regiões: "Unir selecionadas" junta numa só; "Dividir região" corta a região selecionada por uma
// linha de dois cliques; "Editar pontos" move os vértices como nos mapas de Eleição e Conselho Tutelar (ponto de divisa
// compartilhado move as duas regiões; ponto do meio cria vértice; botão direito ou Delete apaga). Fica no aparelho e,
// com a gravação liberada, no banco (associacao/regioes_visitas.json).
import { el, aviso, fmtNum } from './util.js';
import { noChao } from './globo.js';
import { CFG } from './config.js';
import { gravacaoAberta, lerDado, gravarDado } from './gravacao.js';

const Cesium = window.Cesium;
const LOCAL = 'bussola:regioes-visita', ARQ = 'associacao/regioes_visitas.json';
const R = 6378137, mx = (lon) => (lon * Math.PI / 180) * R, my = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI / 180) / 2)) * R;
const CORES = ['#E53935', '#1E88E5', '#43A047', '#FB8C00', '#8E24AA', '#00ACC1', '#FDD835', '#6D4C41', '#D81B60', '#3949AB', '#7CB342', '#F4511E', '#5E35B1', '#00897B', '#C0CA33', '#546E7A', '#EC407A', '#26A69A', '#FFA726', '#AB47BC', '#9CCC65'];
const chave = (p) => `${p[0].toFixed(7)},${p[1].toFixed(7)}`;
const dentro = (aneis, x, y) => { let d = false; for (const a of aneis) for (let i = 0, j = a.length - 1; i < a.length; j = i++) if ((a[i][1] > y) !== (a[j][1] > y) && x < ((a[j][0] - a[i][0]) * (y - a[i][1])) / (a[j][1] - a[i][1]) + a[i][0]) d = !d; return d; };

export class RegioesVisita {
  constructor({ globo, identificar, levantamento }) {
    Object.assign(this, { globo, identificar, levantamento, ligado: false, regioes: null, sel: new Set(), modo: '' });
    this.fonte = new Cesium.CustomDataSource('regioes-visita'); globo.viewer.dataSources.add(this.fonte);
    this.alcas = new Cesium.CustomDataSource('regioes-alcas'); globo.viewer.dataSources.add(this.alcas);
  }

  async carregar(original = false) {
    if (this.regioes) return this.regioes;
    let salvo = null;
    if (!original) {
    try { salvo = JSON.parse(localStorage.getItem(LOCAL) || 'null'); } catch { /* */ }
    if (gravacaoAberta()) salvo = (await lerDado(ARQ).catch(() => null)) || salvo;
    }
    if (salvo?.regioes?.length) this.regioes = salvo.regioes;
    else {
      const d = await fetch(`${CFG.dados}associacao/regioes_visitas.geojson`).then((r) => r.json());
      this.regioes = d.features.map((f, i) => ({ id: f.properties.id, nome: f.properties.nome, cor: CORES[i % CORES.length],
        partes: [f.geometry.coordinates] }));
    }
    return this.regioes;
  }

  /** Quadras e lotes (levantamento da Associação) cujo centro cai na região. */
  contar(r) {
    const lotes = this.levantamento?.dados?.lotes || [];
    const aneisM = r.partes.map((pol) => pol.map((anel) => anel.map(([lon, lat]) => [mx(lon), my(lat)])));
    const quadras = new Set(); let n = 0;
    for (const l of lotes) {
      if (!l.ext) continue;
      const x = (l.ext[0] + l.ext[2]) / 2, y = (l.ext[1] + l.ext[3]) / 2;
      if (aneisM.some((pol) => dentro(pol, x, y))) { n++; quadras.add(`${l.b}|${l.q}`); }
    }
    return { lotes: n, quadras: quadras.size };
  }

  async definir(ligado) {
    this.ligado = ligado;
    if (!ligado) { this.pararEdicao(); this.fonte.entities.removeAll(); this.globo.redesenhar(); this._painel?.(); return; }
    await this.carregar();
    if (this.levantamento && !this.levantamento.dados) await this.levantamento.carregar?.().catch(() => {});
    this.desenhar(); this._painel?.();
  }

  desenhar() {
    this.fonte.entities.removeAll();
    if (!this.ligado) return;
    for (const r of this.regioes) {
      r.conta = this.contar(r);
      const escolhida = this.sel.has(r.id);
      for (const pol of r.partes) {
        const anel = pol[0];
        this.fonte.entities.add({ regiao: r, polygon: { hierarchy: Cesium.Cartesian3.fromDegreesArray(anel.flat()),
          material: Cesium.Color.fromCssColorString(r.cor).withAlpha(escolhida ? 0.42 : 0.22), classificationType: Cesium.ClassificationType.TERRAIN } });
        this.fonte.entities.add({ regiao: r, polyline: { positions: Cesium.Cartesian3.fromDegreesArray(anel.flat()), clampToGround: true,
          width: escolhida ? 4 : 2, material: escolhida ? Cesium.Color.YELLOW : Cesium.Color.fromCssColorString(r.cor) } });
      }
      const pts = r.partes[0][0]; const lon = pts.reduce((s, p) => s + p[0], 0) / pts.length, lat = pts.reduce((s, p) => s + p[1], 0) / pts.length;
      this.fonte.entities.add({ regiao: r, position: noChao(lon, lat), label: { text: `${r.nome}\n${fmtNum(r.conta.quadras)} quadras · ${fmtNum(r.conta.lotes)} lotes`,
        font: '600 12px system-ui, sans-serif', fillColor: Cesium.Color.WHITE, outlineColor: Cesium.Color.BLACK, outlineWidth: 3, style: Cesium.LabelStyle.FILL_AND_OUTLINE,
        horizontalOrigin: Cesium.HorizontalOrigin.CENTER, disableDepthTestDistance: Number.POSITIVE_INFINITY, distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 3500) } }); // nomes só de perto (de longe se encavalam)
    }
    this.globo.redesenhar();
  }

  _gravar(msg) {
    const dados = { regioes: this.regioes };
    try { localStorage.setItem(LOCAL, JSON.stringify(dados)); } catch { /* */ }
    if (gravacaoAberta()) gravarDado(ARQ, () => dados, msg).then(() => aviso('Regiões de visita salvas no sistema.'), () => aviso('Guardadas só neste aparelho.', 'alerta'));
    else aviso('Guardadas neste aparelho. Libere a gravação para salvar no sistema.');
  }

  /** Une as regiões selecionadas numa só (o nome e a cor da primeira; os nomes das outras ficam na descrição). */
  unir() {
    const sel = this.regioes.filter((r) => this.sel.has(r.id));
    if (sel.length < 2) { aviso('Selecione duas ou mais regiões para unir.', 'alerta'); return; }
    const pc = window.polygonClipping;
    const uniao = pc.union(...sel.map((r) => r.partes));
    const nova = { id: `r${Date.now()}`, nome: sel.map((r) => r.nome.replace(/^Áre?a\s*/i, '')).join(' + '), cor: sel[0].cor, partes: uniao };
    this.regioes = this.regioes.filter((r) => !this.sel.has(r.id)).concat(nova);
    this.sel = new Set([nova.id]);
    this.desenhar(); this._painel?.(); this._gravar('Regiões de visita: união');
  }

  /** Corta a região selecionada pela linha entre dois cliques no mapa. */
  dividir() {
    const sel = this.regioes.filter((r) => this.sel.has(r.id));
    if (sel.length !== 1) { aviso('Selecione uma região para dividir.', 'alerta'); return; }
    this.modo = 'dividir'; this._corte = [];
    aviso('Clique em dois pontos do mapa: a linha entre eles corta a região.');
  }

  aoClicarPonto(ponto) {
    if (this.modo !== 'dividir' || !ponto) return false;
    this._corte.push([ponto.lon, ponto.lat]);
    if (this._corte.length < 2) return true;
    const [a, b] = this._corte; this.modo = '';
    const r = this.regioes.find((x) => this.sel.has(x.id));
    // dois semiplanos grandes, um de cada lado da linha
    const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1, ux = dx / L, uy = dy / L, nx = -uy, ny = ux, G = 0.2;
    const p1 = [a[0] - ux * G, a[1] - uy * G], p2 = [b[0] + ux * G, b[1] + uy * G];
    const lado = (s) => [[p1, p2, [p2[0] + nx * G * s, p2[1] + ny * G * s], [p1[0] + nx * G * s, p1[1] + ny * G * s], p1]];
    const pc = window.polygonClipping;
    const A = pc.intersection(r.partes, lado(1)), B = pc.intersection(r.partes, lado(-1));
    if (!A.length || !B.length) { aviso('A linha não atravessa a região. Tente de novo.', 'alerta'); return true; }
    const i = this.regioes.indexOf(r), cor2 = CORES[(CORES.indexOf(r.cor) + 7) % CORES.length];
    this.regioes.splice(i, 1, { ...r, id: `${r.id}a`, nome: `${r.nome} (A)`, partes: A }, { id: `${r.id}b`, nome: `${r.nome} (B)`, cor: cor2, partes: B });
    this.sel = new Set();
    this.desenhar(); this._painel?.(); this._gravar('Regiões de visita: divisão');
    return true;
  }

  aoClicar(pego) {
    const r = pego?.id?.regiao; if (!r || this.modo) return false;
    this.sel.has(r.id) ? this.sel.delete(r.id) : this.sel.add(r.id);
    this.desenhar(); this._painel?.();
    const id = this.identificar, c = r.conta || this.contar(r);
    id.abrir({ titulo: r.nome, subtitulo: 'Região de visita · A.M.C. Jardim América' });
    id.corpo.textContent = '';
    const nome = el('input', { class: 'campo', value: r.nome });
    id.corpo.append(id.tabela([['Quadras', fmtNum(c.quadras)], ['Lotes', fmtNum(c.lotes)], ['Selecionada', this.sel.has(r.id) ? 'Sim' : 'Não']]),
      el('label', { class: 'rotulo-faixa bloco' }, el('span', {}, 'Nome da região'), nome),
      el('div', { class: 'linha-botoes centro' }, el('button', { class: 'botao', onclick: () => { r.nome = nome.value.trim() || r.nome; this.desenhar(); this._painel?.(); this._gravar('Regiões de visita: nome'); } }, 'Salvar nome')));
    return true;
  }

  // ------------------------------------------------------------ edição dos pontos (como Eleição e Conselho Tutelar)
  iniciarEdicao() {
    if (this._h) return;
    const cena = this.globo.cena, ctrl = cena.screenSpaceCameraController;
    this._h = new Cesium.ScreenSpaceEventHandler(cena.canvas);
    const ll = (pos) => { const p = this.globo.pontoNaTela?.(pos); return p ? [p.lon, p.lat] : null; };
    let arrasto = null;
    this._h.setInputAction((m) => {
      const pk = cena.pick(m.position);
      if (pk?.id?.meioR) { const { segs, lon, lat } = pk.id.meioR, pontos = [];
        for (const sg of segs) { const k = sg.anel.indexOf(sg.b); if (k < 0) continue; const novo = [lon, lat]; sg.anel.splice(k, 0, novo); pontos.push(novo); }
        arrasto = { pontos, ent: pk.id }; ctrl.enableInputs = false; return; }
      if (pk?.id?.verticeR) { arrasto = { pontos: pk.id.verticeR, ent: pk.id }; this._ultimo = pk.id.verticeR; ctrl.enableInputs = false; }
    }, Cesium.ScreenSpaceEventType.LEFT_DOWN);
    this._h.setInputAction((m) => { if (!arrasto) return; const p = ll(m.endPosition); if (!p) return;
      for (const q of arrasto.pontos) { q[0] = p[0]; q[1] = p[1]; } arrasto.ent.position = noChao(p[0], p[1]); this.globo.redesenhar(); }, Cesium.ScreenSpaceEventType.MOUSE_MOVE);
    this._h.setInputAction(() => { if (!arrasto) return; arrasto = null; ctrl.enableInputs = true; this._fecharAneis(); this.desenhar(); this._alcas(); }, Cesium.ScreenSpaceEventType.LEFT_UP);
    const apagar = (pontos) => { for (const r of this.regioes) for (const pol of r.partes) for (const anel of pol) {
      if (anel.length <= 4) continue; for (const p of pontos) { const k = anel.indexOf(p); if (k >= 0) anel.splice(k, 1); } }
      this._fecharAneis(); this.desenhar(); this._alcas(); };
    this._h.setInputAction((m) => { const pk = cena.pick(m.position); if (pk?.id?.verticeR) apagar(pk.id.verticeR); }, Cesium.ScreenSpaceEventType.RIGHT_CLICK);
    this._tecla = (ev) => { if ((ev.key === 'Delete' || ev.key === 'Backspace') && this._ultimo && !/INPUT|TEXTAREA/.test(document.activeElement?.tagName || '')) { ev.preventDefault(); apagar(this._ultimo); } };
    document.addEventListener('keydown', this._tecla);
    this._alcas();
    aviso('Arraste os pontos; ponto pequeno cria um novo; botão direito apaga. Clique em "Salvar regiões" ao terminar.');
  }

  /** Mantém cada anel fechado (primeiro ponto = último) depois de mover ou apagar. */
  _fecharAneis() { for (const r of this.regioes) for (const pol of r.partes) for (const anel of pol) { const a = anel[0], z = anel[anel.length - 1]; if (a !== z) { if (a[0] === z[0] && a[1] === z[1]) anel[anel.length - 1] = a; else anel.push(a); } } }

  _alcas() {
    this.alcas.entities.removeAll();
    if (!this._h) return;
    // vértices: pontos com as mesmas coordenadas em regiões vizinhas são o mesmo ponto (movem juntos)
    const grupos = new Map();
    for (const r of this.regioes) for (const pol of r.partes) for (const anel of pol) for (let i = 0; i < anel.length - 1; i++) {
      const k = chave(anel[i]); if (!grupos.has(k)) grupos.set(k, []); grupos.get(k).push(anel[i]);
      const p = anel[i], q = anel[i + 1], km = [chave(p), chave(q)].sort().join('|');
      if (!grupos.has(`m:${km}`)) grupos.set(`m:${km}`, { lon: (p[0] + q[0]) / 2, lat: (p[1] + q[1]) / 2, segs: [] });
      grupos.get(`m:${km}`).segs.push({ anel, b: q });
    }
    for (const [k, v] of grupos) {
      if (k.startsWith('m:')) this.alcas.entities.add({ meioR: v, position: noChao(v.lon, v.lat), point: { pixelSize: 6, color: Cesium.Color.WHITE.withAlpha(0.55), outlineColor: Cesium.Color.BLACK.withAlpha(0.6), outlineWidth: 1, disableDepthTestDistance: Number.POSITIVE_INFINITY } });
      else this.alcas.entities.add({ verticeR: v, position: noChao(v[0][0], v[0][1]), point: { pixelSize: v.length > 1 ? 11 : 8, color: v.length > 1 ? Cesium.Color.RED : Cesium.Color.WHITE, outlineColor: Cesium.Color.BLACK, outlineWidth: 2, disableDepthTestDistance: Number.POSITIVE_INFINITY } });
    }
    this.globo.redesenhar();
  }

  pararEdicao() {
    this._h?.destroy(); this._h = null; this.alcas.entities.removeAll();
    if (this._tecla) document.removeEventListener('keydown', this._tecla);
    this.globo.cena.screenSpaceCameraController.enableInputs = true;
  }

  /** Seção do painel da Associação (projetos). */
  montarEm(caixa) {
    const corpo = el('div', { class: 'lv-regioes' });
    const liga = el('input', { type: 'checkbox', checked: this.ligado, onchange: (e) => this.definir(e.target.checked) });
    caixa.append(el('li', { class: 'lv-grupo-fin' }, el('label', {}, liga, el('span', { class: 'lv-cor', style: 'background:#E53935' }),
      el('span', {}, el('strong', {}, 'Regiões de visita')), el('small', {}, this.regioes ? fmtNum(this.regioes.length) : '21')), corpo));
    this._painel = () => {
      corpo.textContent = ''; liga.checked = this.ligado;
      if (!this.ligado || !this.regioes) return;
      let tq = 0, tl = 0;
      const lista = el('ul', { class: 'lv-sub' });
      for (const r of this.regioes) {
        const c = r.conta || this.contar(r); tq += c.quadras; tl += c.lotes;
        lista.append(el('li', {}, el('label', {}, el('input', { type: 'checkbox', checked: this.sel.has(r.id), onchange: (e) => { e.target.checked ? this.sel.add(r.id) : this.sel.delete(r.id); this.desenhar(); } }),
          el('span', { class: 'lv-cor', style: `background:${r.cor}` }), el('span', {}, r.nome), el('small', {}, `${fmtNum(c.quadras)} qd · ${fmtNum(c.lotes)} lt`))));
      }
      corpo.append(lista, el('p', { class: 'nota' }, `Total: ${fmtNum(tq)} quadras e ${fmtNum(tl)} lotes (lotes do levantamento da Associação).`),
        el('div', { class: 'linha-botoes' },
          el('button', { class: 'botao-texto', onclick: () => this.unir() }, 'Unir selecionadas'),
          el('button', { class: 'botao-texto', onclick: () => this.dividir() }, 'Dividir região'),
          el('button', { class: 'botao-texto', onclick: () => (this._h ? (this.pararEdicao(), this.desenhar()) : this.iniciarEdicao()) }, this._h ? 'Parar edição' : 'Editar pontos'),
          el('button', { class: 'botao', onclick: () => this._gravar('Regiões de visita') }, 'Salvar regiões'),
          el('button', { class: 'botao-texto', onclick: async () => { localStorage.removeItem(LOCAL); this.regioes = null; this.sel = new Set(); await this.carregar(true); this.desenhar(); this._painel(); } }, 'Voltar ao KML original')));
    };
    this._painel();
  }
}
