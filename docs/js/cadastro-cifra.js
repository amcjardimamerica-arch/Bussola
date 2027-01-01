// Cifra do cadastro dos lotes (docs/data/bairros/cadastros/<login>.json).
//
// Cada conta tem uma chave aleatória, entregue pelo script do Google Drive só a quem entra com a senha dela. Cada registro é
// cifrado no navegador com essa chave antes de sair do aparelho; o Drive e a Bússola só recebem o texto cifrado. A mesma chave
// vai também cifrada para o cofre (código de cofre-chave.js): com o cofre aberto, o cadastro de todas as contas pode ser lido.
const paraB64 = (b) => { let s = ''; for (const x of new Uint8Array(b)) s += String.fromCharCode(x); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
export const deB64 = (t) => Uint8Array.from(atob(t.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const texto = new TextEncoder();
const passar = async (bytes, fluxo) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(fluxo)).arrayBuffer());
const chaveAES = (k) => crypto.subtle.importKey('raw', deB64(k), 'AES-GCM', false, ['encrypt', 'decrypt']);
// conta, lote e data entram na conferência: um texto cifrado não serve em outro lugar
const selo = (login, lote, em) => texto.encode(`${login}|${lote}|${em}`);

/** Registro -> texto cifrado (base64url de IV + gzip(JSON) cifrado). */
export async function cifrarRegistro(k, login, lote, dados) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const claro = await passar(texto.encode(JSON.stringify(dados)), new CompressionStream('gzip'));
  const c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: selo(login, lote, dados.em) }, await chaveAES(k), claro));
  return paraB64(new Uint8Array([...iv, ...c]));
}

/** Vários registros cifrados ({ lote: { em, c } }) -> { lote: registro }; o que não abrir fica de fora. */
export async function abrirRegistros(k, login, lotes) {
  const chave = await chaveAES(k), saida = {};
  await Promise.all(Object.entries(lotes || {}).map(async ([lote, { em, c }]) => {
    try {
      const b = deB64(c), claro = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(0, 12), additionalData: selo(login, lote, em) }, chave, b.slice(12));
      saida[lote] = JSON.parse(new TextDecoder().decode(await passar(claro, new DecompressionStream('gzip'))));
    } catch { console.warn('cadastro: registro que não abre', lote); }
  }));
  return saida;
}

/** A chave da conta, cifrada para o cofre: o mesmo formato de scripts/cofre_gravar.py, lido por abrirArquivo (cofre-chave.js). */
export async function chaveParaCofre(k, codigo) {
  const CURVA = { name: 'ECDH', namedCurve: 'P-256' };
  const destino = await crypto.subtle.importKey('raw', deB64(codigo.split('.')[1]), CURVA, false, []);
  const envio = await crypto.subtle.generateKey(CURVA, true, ['deriveBits']);
  const p = new Uint8Array(await crypto.subtle.exportKey('raw', envio.publicKey)), iv = crypto.getRandomValues(new Uint8Array(12));
  const base = await crypto.subtle.importKey('raw', await crypto.subtle.deriveBits({ name: 'ECDH', public: destino }, envio.privateKey, 256), 'HKDF', false, ['deriveKey']);
  const chave = await crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: p, info: texto.encode('bussola-cofre-bairros') }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
  const c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, chave, await passar(texto.encode(JSON.stringify({ k })), new CompressionStream('gzip'))));
  return paraB64(new Uint8Array([...p, ...iv, ...c]));
}
