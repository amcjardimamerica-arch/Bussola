// Chave de gravação do cofre (1.97.1): permite acrescentar dados ao cofre sem que a senha saia do navegador de quem a digita.
//
// Com o cofre aberto, o navegador cria um par de chaves (ECDH P-256). A parte que lê é cifrada com a chave do cofre; a
// parte que só grava é pública. O código juntado das duas vai para acesso/cofre-bairros.json: com ele, scripts/cofre_gravar.py
// cifra arquivos novos, e só quem abre o cofre com a senha consegue lê-los.
import { chaveAtual } from './banco-nucleo.js';

const paraB64 = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const deB64 = (t) => Uint8Array.from(atob(t.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const CURVA = { name: 'ECDH', namedCurve: 'P-256' };
const ARQ = 'acesso/cofre-bairros.json';

/** Código já cadastrado no sistema (ou null). */
export async function codigoCadastrado() {
  try { const r = await fetch(new URL(ARQ, document.baseURI), { cache: 'no-cache' }); return r.ok ? (await r.json()).codigo || null : null; } catch { return null; }
}

/** Cria o código, com o cofre aberto, e confere que ele abre de volta. */
export async function criarCodigo() {
  const bruta = await crypto.subtle.exportKey('raw', chaveAtual());
  const cofre = await crypto.subtle.importKey('raw', bruta, 'AES-GCM', false, ['encrypt']);
  const par = await crypto.subtle.generateKey(CURVA, true, ['deriveBits']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cifra = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, cofre, await crypto.subtle.exportKey('pkcs8', par.privateKey)));
  const codigo = ['BUSSOLA1', paraB64(await crypto.subtle.exportKey('raw', par.publicKey)), paraB64(new Uint8Array([...iv, ...cifra]))].join('.');
  await chaveDeLeitura(codigo);
  return codigo;
}

/** Parte que lê, aberta com a chave do cofre. */
async function chaveDeLeitura(codigo) {
  const [, , priv] = codigo.split('.'), b = deB64(priv);
  const claro = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(0, 12) }, chaveAtual(), b.slice(12));
  return crypto.subtle.importKey('pkcs8', claro, CURVA, false, ['deriveBits']);
}

/** Abre um arquivo gravado por scripts/cofre_gravar.py: chave pública do envio (65 bytes), IV (12) e gzip(JSON) cifrado. */
export async function abrirArquivo(bytes, codigo) {
  const pub = await crypto.subtle.importKey('raw', bytes.slice(0, 65), CURVA, false, []);
  const segredo = await crypto.subtle.deriveBits({ name: 'ECDH', public: pub }, await chaveDeLeitura(codigo), 256);
  const base = await crypto.subtle.importKey('raw', segredo, 'HKDF', false, ['deriveKey']);
  const chave = await crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: bytes.slice(0, 65), info: new TextEncoder().encode('bussola-cofre-bairros') },
    base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  const claro = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(65, 77) }, chave, bytes.slice(77));
  return JSON.parse(await new Response(new Blob([claro]).stream().pipeThrough(new DecompressionStream('gzip'))).text());
}
