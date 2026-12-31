// Blocos de passagem (1.94.0). Antes de desenhar a tela, o Cesium pede também os blocos grandes que contêm a cidade
// inteira e que quase nunca aparecem: só servem de caminho até os blocos pequenos. Ler os dados deles era o maior gasto
// dos filtros pesados. Aqui eles saem vazios; se, com tudo carregado, um deles estiver mesmo na tela (câmera longe, fundo do
// mapa inclinado), ele passa a ser desenhado e a camada é pedida de novo — o desenho anterior fica até o novo chegar.
const Cesium = window.Cesium;

export class Passagem {
  /** `ateNivel`: do nível seguinte em diante, todo bloco é desenhado. */
  constructor(provedor, cena, ateNivel) {
    Object.assign(this, { cena, ateNivel, vazios: new Set(), usados: new Set(), pedido: false });
    const parar = cena.postRender.addEventListener(() => {
      if (!provedor._reload) { if (this.pedido) parar(); return; } // camada retirada do mapa
      if (!this.vazios.size || !cena.globe.tilesLoaded) return;
      let novo = false;
      for (const bloco of cena.globe._surface._tilesToRender) for (const { readyImagery: m, loadingImagery: vindo } of bloco.data?.imagery || []) {
        if (vindo) continue; // enquanto o bloco certo não chega, o Cesium mostra um maior no lugar
        const k = m && `${m.level}/${m.x}/${m.y}`;
        if (m?.imageryLayer.imageryProvider === provedor && this.vazios.delete(k)) { this.usados.add(k); novo = true; }
      }
      if (novo) { provedor._reload(); cena.requestRender(); }
    });
  }
  /** O bloco sai vazio? `ret`: retângulo do bloco em metros (Web Mercator). */
  vazio(x, y, nivel, ret) {
    this.pedido = true;
    if (nivel > this.ateNivel) return false;
    const k = `${nivel}/${x}/${y}`;
    if (this.usados.has(k)) return false;
    if (this._deveAparecer(nivel, ret)) { this.usados.add(k); this.vazios.delete(k); return false; }
    this.vazios.add(k);
    return true;
  }
  /** Palpite, para a vista de longe não esperar a segunda passada: a conta de erro na tela do Cesium, com 15% de folga. */
  _deveAparecer(nivel, ret) {
    const { camera, frameState, globe } = this.cena, c = camera.positionCartographic, k = Math.cos(c.latitude), R = 6378137;
    const x = c.longitude * R, y = Math.log(Math.tan(Math.PI / 4 + c.latitude / 2)) * R;
    const d = Math.hypot(Math.max(ret.west - x, 0, x - ret.east) * k, Math.max(ret.south - y, 0, y - ret.north) * k, c.height);
    const erro = ((2 * Math.PI * R) / 512 / 2 ** nivel) * this.cena.drawingBufferHeight / (d * camera.frustum.sseDenominator * (frameState.pixelRatio || 1));
    const nevoa = frameState.fog?.enabled ? Cesium.Math.fog(d, frameState.fog.density) * frameState.fog.sse : 0;
    return erro < (globe.maximumScreenSpaceError + (nevoa || 0)) * 1.15;
  }
}
