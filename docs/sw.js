// Service worker da Bússola: guarda no aparelho os arquivos do banco local e dos dados, para o mapa
// abrir de imediato nas próximas vezes e continuar funcionando com a internet fraca.
//
// - banco/, vendor/ e relevo/: mostra o que já está guardado e atualiza por trás (mudam só a cada nova extração).
// - Páginas: sempre conferidas com o servidor. Junto com cada uma, confere a versão publicada (js/config.js).
// - js/, css/, img/ e data/ (1.93.0): mostra o que já está guardado e atualiza por trás. Versão nova publicada apaga
//   tudo isso antes de a página abrir, então código e dados nunca ficam de uma versão anterior.
// - Cadastros que mudam sem versão nova (AO_VIVO): sempre do servidor primeiro; a cópia só é usada sem internet.
// - O login (acesso/) segue direto para a rede.
const CACHE = 'bussola-dados-v2'; // (o nome do cache não muda: os dados guardados continuam valendo)
const CODIGO = 'bussola-codigo'; // código, imagens e dados da versão publicada
const AO_VIVO = /^data\/(associacoes\.json|lotes_classificacao\.json|zonas_eleitorais\.geojson|conselho_regioes\.geojson|bairros\/cadastros\/[^/]+\.json)$/;
const VERSAO_SW = '1.101.0'; // muda a cada troca de regra, para o navegador instalar este arquivo de novo

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('bussola-') && k !== CACHE && k !== CODIGO) await caches.delete(k);
  await self.clients.claim();
})()));

/** Versão publicada diferente da guardada: apaga código e dados guardados. Sem rede, segue com o que há. */
async function conferirVersao() {
  try {
    const r = await fetch('js/config.js', { cache: 'no-cache' });
    const nova = r.ok && ((await r.text()).match(/VERSAO = '([^']+)'/) || [])[1];
    if (!nova) return;
    const guardada = await (await (await caches.open(CODIGO)).match('versao-guardada'))?.text();
    if (guardada === nova) return;
    await caches.delete(CODIGO);
    await (await caches.open(CODIGO)).put('versao-guardada', new Response(nova));
  } catch { /* sem rede */ }
}

/** Mostra a cópia guardada e atualiza por trás; sem cópia, busca (com uma segunda tentativa se a rede falhar). */
async function guardadoPrimeiro(e, nome, opcoes, espera = 0) {
  // aparelho sem espaço (ou cache indisponível): segue com o que veio do servidor
  const cache = await caches.open(nome).catch(() => null), guardado = await cache?.match(e.request).catch(() => null);
  const buscar = () => fetch(e.request, opcoes).catch(() => new Promise((ok) => setTimeout(ok, 500)).then(() => fetch(e.request, opcoes)));
  const rede = () => buscar().then(async (r) => { if (r.ok) cache?.put(e.request, r.clone()).catch(() => {}); return r; }).catch(() => null);
  // `espera`: a atualização por trás não disputa a internet com a abertura do sistema
  if (guardado) { e.waitUntil(new Promise((ok) => setTimeout(ok, espera)).then(rede)); return guardado; }
  return (await rede()) || new Response('', { status: 504 });
}

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  const caminho = url.pathname.slice(new URL(self.registration.scope).pathname.length);
  if (AO_VIVO.test(caminho)) {
    e.respondWith((async () => {
      const cache = await caches.open(CACHE);
      try { const r = await fetch(e.request, { cache: 'no-cache' }); if (r.ok) cache.put(e.request, r.clone()); return r; }
      catch { return (await cache.match(e.request)) || new Response('', { status: 504 }); }
    })());
    return;
  }
  if (/^(js|css|img|data)\//.test(caminho) && !url.searchParams.has('nc')) { e.respondWith(guardadoPrimeiro(e, CODIGO, { cache: 'no-cache' }, 8000)); return; }
  if (!/^(banco|vendor|relevo)\//.test(caminho)) {
    if (/^acesso\//.test(caminho)) return; // o login segue direto para a rede
    // Páginas: sem esperar o cache de 10 min do GitHub Pages expirar.
    const pagina = fetch(e.request, { cache: 'no-cache' });
    pagina.catch(() => {});
    e.respondWith((e.request.mode === 'navigate' ? conferirVersao() : Promise.resolve()).then(() => pagina).catch(() => caches.match(e.request).then((r) => r || Response.error())));
    return;
  }
  if (caminho.endsWith('manifesto.json')) return;
  e.respondWith(guardadoPrimeiro(e, CACHE));
});
