// Mapas de eleição (painel Camadas, cidade inteira): Zonas Eleitorais e Regiões do Conselho Tutelar.
//
// Cada mapa tem a sua finalidade: as zonas são do TSE; os 6 Conselhos Tutelares juntam, cada um, duas das 12 Regiões
// da SEPLAM (Resolução CMDCA 85/2023; data/conselho_regioes.geojson, gerado por scripts/regioes_conselho.py e levado
// até o limite do município por scripts/conselho_ate_limite.py). Dentro de cada Conselho não há divisa desenhada.
// As divisas são duas linhas pretas com uma vermelha (#FF0000) no meio, as três da mesma largura (1.26.0) — diferentes das divisas de
// bairro (preta, amarela, preta) — e cada área tem uma cor clara própria. Com um desses mapas ligado, o clique
// seleciona a zona/região inteira (ou o colégio de votação), nunca quadra ou lote.
import { noChao } from './globo.js';
import { gravacaoAberta, gravarDado, repoDoSite } from './gravacao.js';
import { CFG, VERSAO } from './config.js';
import { el, pedirJSON, fmtNum, aviso } from './util.js';
import { ProvedorDesenho } from './mapavetorial.js';

const Cesium = window.Cesium;
const CORES = ['#8ecae6', '#ffb4a2', '#b5e48c', '#cdb4db', '#ffd6a5', '#a0c4ff', '#caffbf', '#ffc6ff', '#fdffb6', '#bdb2ff'];

function dentro(aneis, x, y) {
  let d = false;
  for (const a of aneis) for (let i = 0, j = a.length - 1; i < a.length; j = i++) {
    if ((a[i][1] > y) !== (a[j][1] > y) && x < ((a[j][0] - a[i][0]) * (y - a[i][1])) / (a[j][1] - a[i][1]) + a[i][0]) d = !d;
  }
  return d;
}

export class Eleicoes {
  constructor({ globo, identificar }) {
    Object.assign(this, { globo, identificar });
    this.fonte = new Cesium.CustomDataSource('eleicoes');
    globo.viewer.dataSources.add(this.fonte);
    this.modo = '';          // '' | 'zonas' | 'conselho'
    this.areas = [];         // [{ nome, aneis (lon/lat), cor, info }]
  }

  async _zonas() {
    if (this._cacheZonas) return this._cacheZonas;
    // Zonas eleitorais com divisas editáveis (data/zonas_eleitorais.geojson: vértices compartilhados entre vizinhas).
    const d = await pedirJSON(`${CFG.dados}zonas_eleitorais.geojson?v=${VERSAO}`);
    this._geoZonas = d;
    const aneisDe = (f) => (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates).flat();
    const nomeZona = (z) => (/zona/i.test(z) ? z.replace(/^zona\s*/i, '').trim() : `Zona ${z}`);
    this._cacheZonas = (d.features || []).map((f, i) => ({ nome: nomeZona(String(f.properties.nm_zoe || f.properties.nm || f.properties.id)),
      aneis: aneisDe(f), cor: CORES[i % CORES.length], info: f.properties }));
    return this._cacheZonas;
  }

  async _regioes() {
    if (this._cacheReg) return this._cacheReg;
    const d = await pedirJSON(`${CFG.dados}conselho_regioes.geojson?v=${VERSAO}`);
    this._geoConselho = d; // as coordenadas são as mesmas listas usadas no desenho: o editor mexe direto nelas
    const aneisDe = (f) => (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates).flat();
    // Regiões administrativas da SEPLAM (duas por Conselho): só a divisa interna, tracejada.
    this._subregioes = d.features.filter((f) => f.properties.tipo === 'regiao_administrativa')
      .map((f) => ({ nome: `Região ${f.properties.regiao}`, conselho: f.properties.conselho, aneis: aneisDe(f) }));
    this._cacheReg = d.features.filter((f) => (f.properties.tipo || 'conselho') === 'conselho').map((f, i) => {
      const p = f.properties;
      const km2 = (v) => (v == null ? null : `${String(v).replace('.', ',')} km²`);
      const poligonos = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
      return { nome: `Conselho Tutelar ${p.regiao}`, aneis: aneisDe(f), poligonos, cor: CORES[(i + 3) % CORES.length], props: p,
        info: { 'Conselho Tutelar': p.regiao, 'Regiões administrativas': (p.regioes_administrativas || []).join(' + '),
          Área: km2(p.area_km2), 'População (Mapa Fácil)': p.populacao, Bairros: p.bairros_n,
          'Locais de votação (2023)': p.locais, Urnas: p.urnas, 'Eleitores aptos (2023)': p.eleitores,
          'Divisas nas áreas sem bairro': (p.referencias_divisa || []).join('; ') || null,
          Sede: p.sede, Telefone: p.telefone, Plantão: p.plantao, Fonte: d.nota } };
    });
    return this._cacheReg;
  }

  /** Liga um dos mapas (ou nenhum). */
  async definir(modo) {
    this.modo = modo;
    this.fonte.entities.removeAll();
    if (this.camada) { this.globo.viewer.imageryLayers.remove(this.camada, true); this.camada = null; this.globo.camadaEleicao = null; }
    this.areas = modo === 'zonas' ? await this._zonas() : modo === 'conselho' ? await this._regioes() : [];
    if (this.modo !== modo) return;
    // Desligado: nenhuma camada (antes ficava uma camada vazia a cada vez que o mapa de eleição era desligado).
    if (!modo) { this.globo.redesenhar(); return; }
    // Cor de cada área e divisa preta-vermelha-preta desenhadas numa camada de imagem, como a divisa dos bairros no
    // mapa: não somem com a distância nem com o relevo (linhas grudadas no chão sumiam em parte das vistas).
    const R = 6378137, mx = (lon) => (lon * Math.PI / 180) * R, my = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) * R;
    const poligonos = [], divisas = [];
    for (const a of this.areas) {
      const aneis = a.aneis.map((r) => r.map(([lo, la]) => [mx(lo), my(la)]));
      let o = Infinity, s = Infinity, l = -Infinity, n = -Infinity;
      for (const r of aneis) for (const [x, y] of r) { o = Math.min(o, x); l = Math.max(l, x); s = Math.min(s, y); n = Math.max(n, y); }
      const cor = Cesium.Color.fromCssColorString(a.cor).withAlpha(0.24).toCssColorString();
      poligonos.push({ aneis, ext: [o, s, l, n], centro: [(o + l) / 2, (s + n) / 2], cor, borda: 'rgba(0,0,0,0)', largura: 0.01 });
      for (const r of aneis) divisas.push({ pontos: r });
    }
    this.camada = this.globo.viewer.imageryLayers.addImageryProvider(new ProvedorDesenho({ poligonos, divisas, retangulo: this.globo.ret, nivelMinimo: 8,
      credito: modo === 'zonas' ? 'Zonas eleitorais: TSE' : 'Conselho Tutelar: Resolução CMDCA 85/2023' }));
    this.globo.camadaEleicao = this.camada;
    this.globo.organizarPilha();
    for (const a of this.areas) {
      const maior = a.aneis.reduce((m, r) => (r.length > m.length ? r : m), a.aneis[0]);
      const c = a.props?.rotulo || maior.reduce((s, p) => [s[0] + p[0] / maior.length, s[1] + p[1] / maior.length], [0, 0]);
      this.fonte.entities.add({ position: Cesium.Cartesian3.fromDegrees(c[0], c[1]), label: { text: a.nome,
        font: '800 15px system-ui, "Segoe UI", Roboto, sans-serif', fillColor: Cesium.Color.WHITE, outlineColor: Cesium.Color.fromCssColorString('#7a0000'),
        outlineWidth: 4, style: Cesium.LabelStyle.FILL_AND_OUTLINE, heightReference: Cesium.HeightReference.CLAMP_TO_GROUND,
        disableDepthTestDistance: Number.POSITIVE_INFINITY, distanceDisplayCondition: new Cesium.DistanceDisplayCondition(1500, 120000) } });
    }
    // As 12 Regiões da SEPLAM não são desenhadas: dentro de cada Conselho não há divisa (só a ficha diz a Região).
    this.globo.redesenhar();
  }

  /** Clique: seleciona a zona/região inteira. */
  aoClicar(ponto) {
    if (!this.modo || !ponto) return false;
    const a = this.areas.find((x) => dentro(x.aneis, ponto.lon, ponto.lat));
    if (!a) return false;
    const id = this.identificar;
    id.limparDestaque();
    id.abrir({ titulo: a.nome, subtitulo: this.modo === 'zonas' ? 'Zona eleitoral · TSE' : 'Conselho Tutelar · Resolução CMDCA 85/2023', ponto });
    id.destacarLonLat(a.aneis, { fechado: true, cor: Cesium.Color.fromCssColorString(a.cor) });
    id.corpo.append(id.tabela(Object.entries(a.info).filter(([, v]) => v !== null && v !== '' && v !== undefined).map(([k, v]) => [k, typeof v === 'number' ? fmtNum(v) : String(v)])));
    if (this.modo === 'conselho' && a.props) {
      const sub = (this._subregioes || []).find((r) => r.conselho === a.props.regiao && dentro(r.aneis, ponto.lon, ponto.lat));
      if (sub) id.corpo.append(el('p', {}, `Ponto clicado: ${sub.nome} (SEPLAM).`));
      const lista = (titulo, itens) => (itens && itens.length
        ? el('details', { class: 'lv-lista' }, el('summary', {}, `${titulo} (${fmtNum(itens.length)})`), el('p', {}, itens.join('; '))) : null);
      for (const bloco of [lista('Locais de votação de 2023', a.props.locais_votacao), lista('Bairros', a.props.bairros),
        lista('Bairros divididos com outro Conselho', a.props.bairros_divididos), lista('Ajustes ao desenho da SEPLAM', a.props.ajustes)]) if (bloco) id.corpo.append(bloco);
      // Divisas com cada Conselho vizinho e as ruas, avenidas, rodovias e rios que elas seguem (scripts/conselho_divisas.py).
      pedirJSON(`${CFG.dados}conselho_divisas.json?v=${VERSAO}`).then((dv) => {
        const meus = (dv.divisas || []).filter((x) => x.conselhos.includes(a.props.regiao));
        if (!meus.length) return;
        const caixa = el('details', { class: 'lv-lista', open: true }, el('summary', {}, `Divisas com os Conselhos vizinhos (${meus.length})`));
        for (const x of meus) {
          const outro = x.conselhos.find((c) => c !== a.props.regiao);
          caixa.append(el('p', {}, el('strong', {}, `${outro} — ${fmtNum(Math.round(x.extensao_m / 100) / 10, 1)} km: `),
            x.referencias.slice(0, 12).map((r) => r.nome).join('; ') || 'divisas de bairro'));
        }
        id.corpo.append(caixa);
      }).catch(() => {});
      id.corpo.append(el('p', { class: 'nota' }, 'Delimitação oficial: Resolução CMDCA n.º 85/2023 — cada Conselho atende duas Regiões da SEPLAM. As áreas do município sem bairro vão até o limite de Goiânia, com divisas por rodovias, avenidas, estradas e cursos d\'água.'));
    }
    // 1.58: editar e salvar as divisas ficam aqui, no fim da ficha da zona (não mais no painel da esquerda).
    // A divisa é compartilhada: mover um ponto move a linha das duas áreas vizinhas juntas.
    if (CFG.conselhoEditavel) {
      const editar = el('button', { class: 'botao', onclick: async () => {
        if (this.editando) { this.pararEdicao(); editar.textContent = 'Editar divisas'; return; }
        await this.iniciarEdicao(); editar.textContent = 'Parar a edição'; } }, this.editando ? 'Parar a edição' : 'Editar divisas');
      setTimeout(() => id.corpo.append(el('div', { class: 'linha-botoes centro' }, editar, el('button', { class: 'botao-texto', onclick: () => this.salvarEdicao() }, 'Salvar divisas'))), 600);
    }
    return true;
  }

  // ------------------------------------------------------------------ edição das divisas (Conselho Tutelar)
  // Enquanto CFG.conselhoEditavel for verdadeiro, cada vértice das divisas dos Conselhos vira um ponto que se
  // arrasta com o mouse; os vértices dos Conselhos vizinhos no mesmo lugar (até ~3 m) andam juntos, para a divisa
  // não abrir nem sobrepor. "Salvar divisas" baixa o arquivo editado (conselho_regioes.geojson) para implantar.
  async iniciarEdicao() {
    if (!CFG.conselhoEditavel) return false;
    if (this.modo !== 'conselho' && this.modo !== 'zonas') await this.definir('conselho');
    if (this.editando) return true;
    this.editando = true;
    this._alcas = new Cesium.CustomDataSource('alcas-conselho');
    await this.globo.viewer.dataSources.add(this._alcas);
    const cena = this.globo.cena, ctrl = cena.screenSpaceCameraController;
    this._h = new Cesium.ScreenSpaceEventHandler(cena.canvas);
    // 1.64: o ponto segue o relevo (antes ficava na altura zero e, com o mapa inclinado, aparecia fora da linha);
    // ponto do meio da linha cria um vértice novo; botão direito (ou Delete) exclui o vértice — como no Google Earth.
    const lonLatDaTela = (pos) => {
      const pt = this.globo.pontoNaTela?.(pos);
      if (pt) return [pt.lon, pt.lat];
      const c = this.globo.camera.pickEllipsoid(pos); if (!c) return null;
      const g = Cesium.Cartographic.fromCartesian(c); return [Cesium.Math.toDegrees(g.longitude), Cesium.Math.toDegrees(g.latitude)];
    };
    let arrasto = null;
    this._h.setInputAction((m) => {
      const pk = cena.pick(m.position);
      if (pk?.id?.meio) { // ponto do meio: vira um vértice novo em todas as áreas que têm esse trecho
        const { segs, lon, lat } = pk.id.meio, pontos = [];
        for (const sg of segs) { const novo = [lon, lat]; const k = sg.anel.indexOf(sg.b); if (k < 0) continue; sg.anel.splice(k, 0, novo); pontos.push(novo); }
        if (!pontos.length) return;
        arrasto = { v: { pontos }, ent: pk.id }; this._ultimo = arrasto.v; ctrl.enableInputs = false;
        return;
      }
      const v = pk?.id?.vertice;
      if (!v) return;
      arrasto = { v, ent: pk.id }; this._ultimo = v;
      ctrl.enableInputs = false;
    }, Cesium.ScreenSpaceEventType.LEFT_DOWN);
    this._h.setInputAction((m) => {
      if (!arrasto) return;
      const ll = lonLatDaTela(m.endPosition);
      if (!ll) return;
      for (const p of arrasto.v.pontos) { p[0] = ll[0]; p[1] = ll[1]; }
      arrasto.ent.position = noChao(ll[0], ll[1]);
      this.globo.redesenhar();
    }, Cesium.ScreenSpaceEventType.MOUSE_MOVE);
    this._h.setInputAction(() => {
      if (!arrasto) return;
      arrasto = null;
      ctrl.enableInputs = true;
      this.alterado = true;
      this._redesenharDivisas();
    }, Cesium.ScreenSpaceEventType.LEFT_UP);
    const excluir = (v) => {
      if (!v) return;
      for (const a of this.areas) for (const r of a.aneis) {
        if (r.length <= 4) continue; // o anel precisa de ao menos 3 vértices
        for (const p of v.pontos) {
          const k = r.indexOf(p); if (k < 0) continue;
          const fechado = r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1];
          r.splice(k, 1);
          if (fechado && (k === 0 || k === r.length)) { if (k === 0) r.pop(); r.push([r[0][0], r[0][1]]); } // refaz o fechamento do anel
        }
      }
      this._ultimo = null; this.alterado = true; this._redesenharDivisas();
    };
    this._h.setInputAction((m) => { const pk = cena.pick(m.position); if (pk?.id?.vertice) excluir(pk.id.vertice); }, Cesium.ScreenSpaceEventType.RIGHT_CLICK);
    this._tecla = (ev) => { if ((ev.key === 'Delete' || ev.key === 'Backspace') && this._ultimo && !/INPUT|TEXTAREA/.test(document.activeElement?.tagName || '')) { ev.preventDefault(); excluir(this._ultimo); } };
    document.addEventListener('keydown', this._tecla);
    this._aoMover = () => this._mostrarAlcas();
    this.globo.camera.moveEnd.addEventListener(this._aoMover);
    this._mostrarAlcas();
    return true;
  }

  pararEdicao() {
    if (!this.editando) return;
    this.editando = false;
    this._h?.destroy(); this._h = null;
    if (this._tecla) document.removeEventListener('keydown', this._tecla);
    if (this._aoMover) this.globo.camera.moveEnd.removeEventListener(this._aoMover);
    if (this._alcas) this.globo.viewer.dataSources.remove(this._alcas, true);
    this._alcas = null;
    this.globo.cena.screenSpaceCameraController.enableInputs = true;
    this.globo.redesenhar();
  }

  /** Pontos arrastáveis dos vértices visíveis (até 900), com os vértices vizinhos (≤ ~3 m) agrupados. */
  _mostrarAlcas() {
    if (!this._alcas) return;
    this._alcas.entities.removeAll();
    const h = this.globo.camera.positionCartographic.height;
    const vista = this.globo.camera.computeViewRectangle();
    if (!vista || h > 9000) return; // de longe os pontos se amontoam: aproxime para editar
    const [o, s, l, n] = [vista.west, vista.south, vista.east, vista.north].map(Cesium.Math.toDegrees);
    const grupos = new Map();
    // Vértice compartilhado = mesma coordenada (scripts/divisas_topologia.py deixa as divisas vizinhas com os mesmos pontos).
    const chave = (p) => `${p[0].toFixed(7)}:${p[1].toFixed(7)}`;
    for (const a of this.areas) for (const r of a.aneis) for (const p of r) {
      if (p[0] < o || p[0] > l || p[1] < s || p[1] > n) continue;
      const k = chave(p);
      if (!grupos.has(k)) grupos.set(k, { pontos: [], areas: new Set() });
      const gr = grupos.get(k);
      if (!gr.pontos.includes(p)) gr.pontos.push(p);
      gr.areas.add(a);
    }
    const lista = [...grupos.values()];
    if (lista.length > 1500) { // muitos pontos na tela: aproxime (antes só parte dos pontos aparecia, fora da linha)
      aviso('Aproxime o mapa para editar: há pontos demais nesta vista.');
      this.globo.redesenhar();
      return;
    }
    for (const v of lista) {
      const [lon, lat] = v.pontos[0];
      const divisa = v.areas.size > 1;
      this._alcas.entities.add({ vertice: v, position: noChao(lon, lat),
        point: { pixelSize: divisa ? 11 : 8, color: divisa ? Cesium.Color.fromCssColorString('#FF0000') : Cesium.Color.WHITE,
          outlineColor: Cesium.Color.BLACK, outlineWidth: 2, disableDepthTestDistance: Number.POSITIVE_INFINITY } });
    }
    // pontos do meio de cada trecho (menores e translúcidos): arrastar um deles cria um vértice novo ali
    const meios = new Map();
    for (const a of this.areas) for (const r of a.aneis) for (let i = 0; i + 1 < r.length; i++) {
      const p = r[i], q2 = r[i + 1];
      const mx = (p[0] + q2[0]) / 2, my = (p[1] + q2[1]) / 2;
      if (mx < o || mx > l || my < s || my > n) continue;
      const k = [chave(p), chave(q2)].sort().join('|');
      if (!meios.has(k)) meios.set(k, { lon: mx, lat: my, segs: [] });
      meios.get(k).segs.push({ anel: r, b: q2 });
    }
    if (meios.size <= 2500) for (const m of meios.values()) {
      this._alcas.entities.add({ meio: m, position: noChao(m.lon, m.lat),
        point: { pixelSize: 6, color: Cesium.Color.WHITE.withAlpha(0.55), outlineColor: Cesium.Color.BLACK.withAlpha(0.6), outlineWidth: 1, disableDepthTestDistance: Number.POSITIVE_INFINITY } });
    }
    this.globo.redesenhar();
  }

  _redesenharDivisas() {
    const modo = this.modo;
    this.modo = '';
    this.definir(modo).then(() => this._mostrarAlcas());
  }

  /** Baixa o arquivo das divisas editadas (para implantar no sistema). */
  salvarEdicao() {
    const zonas = this.modo === 'zonas';
    const geo = zonas ? this._geoZonas : this._geoConselho;
    if (!geo) return;
    const arquivo = zonas ? 'zonas_eleitorais.geojson' : 'conselho_regioes.geojson';
    const texto = JSON.stringify(geo);
    // Com a gravação aberta, as divisas vão direto para o sistema (o site se atualiza em 1 a 2 minutos).
    if (gravacaoAberta()) {
      repoDoSite().then((repo) => gravarDado(`docs/data/${arquivo}`, texto, zonas ? 'Divisas das Zonas Eleitorais editadas' : 'Divisas dos Conselhos Tutelares editadas', { repo, texto: true }))
        .then(() => { this.alterado = false; aviso('Divisas gravadas no sistema. O site se atualiza em 1 a 2 minutos.'); },
          (e) => aviso(`Não gravou no sistema (${e.message}). Use o arquivo baixado.`, 'alerta'));
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([texto], { type: 'application/geo+json' }));
    a.download = arquivo;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    this.alterado = false;
  }

}
