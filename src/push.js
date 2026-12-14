/**
 * Web Push sem bibliotecas: criptografia aes128gcm (RFC 8291) e assinatura VAPID (RFC 8292) com WebCrypto.
 * As chaves VAPID são geradas pelo próprio Worker na primeira vez e ficam no D1 (nunca no repositório).
 */
const enc = new TextEncoder();
export const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const deB64u = s => Uint8Array.from(atob(String(s).replace(/-/g, "+").replace(/_/g, "/") + "===".slice((String(s).length + 3) % 4)), c => c.charCodeAt(0));
const juntar = (...partes) => { const t = partes.reduce((a, p) => a + p.length, 0), o = new Uint8Array(t); let i = 0; for (const p of partes) { o.set(p, i); i += p.length; } return o; };

/* ---------- chaves VAPID ---------- */
export async function gerarChavesVapid() {
  const par = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const publica = new Uint8Array(await crypto.subtle.exportKey("raw", par.publicKey));
  const privada = await crypto.subtle.exportKey("jwk", par.privateKey);
  return { publica: b64u(publica), privada: JSON.stringify(privada) };
}
export async function chavesVapid(env) {
  let r = await env.DB.prepare("SELECT valor FROM chaves WHERE nome = 'vapid'").first();
  if (!r) {
    const k = await gerarChavesVapid();
    await env.DB.prepare("INSERT OR IGNORE INTO chaves (nome, valor) VALUES ('vapid', ?)").bind(JSON.stringify(k)).run();
    r = await env.DB.prepare("SELECT valor FROM chaves WHERE nome = 'vapid'").first();
  }
  return JSON.parse(r.valor);
}

/* ---------- JWT VAPID (ES256) ---------- */
export async function cabecalhoVapid(endpoint, chaves, contato) {
  const aud = new URL(endpoint).origin;
  const h = b64u(enc.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const p = b64u(enc.encode(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: contato })));
  const chave = await crypto.subtle.importKey("jwk", JSON.parse(chaves.privada), { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const ass = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, chave, enc.encode(`${h}.${p}`));
  return `vapid t=${h}.${p}.${b64u(ass)}, k=${chaves.publica}`;
}

/* ---------- criptografia da mensagem (aes128gcm) ---------- */
async function hkdf(salt, ikm, info, bits) {
  const k = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, k, bits));
}
export async function criptografar(texto, p256dh, auth) {
  const uaPub = deB64u(p256dh), segredo = deB64u(auth);
  const par = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const asPub = new Uint8Array(await crypto.subtle.exportKey("raw", par.publicKey));
  const uaChave = await crypto.subtle.importKey("raw", uaPub, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const compartilhado = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: uaChave }, par.privateKey, 256));
  const ikm = await hkdf(segredo, compartilhado, juntar(enc.encode("WebPush: info\0"), uaPub, asPub), 256);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc.encode("Content-Encoding: aes128gcm\0"), 128);
  const nonce = await hkdf(salt, ikm, enc.encode("Content-Encoding: nonce\0"), 96);
  const k = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const cifrado = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, k, juntar(enc.encode(texto), new Uint8Array([2]))));
  const rs = new Uint8Array([0, 0, 16, 0]); // 4096
  return juntar(salt, rs, new Uint8Array([asPub.length]), asPub, cifrado);
}

/* ---------- envio ---------- */
export async function enviarPush(insc, mensagem, chaves, contato) {
  const corpo = await criptografar(JSON.stringify(mensagem), insc.p256dh, insc.auth);
  const r = await fetch(insc.endpoint, {
    method: "POST",
    headers: { TTL: "86400", Urgency: "normal", "Content-Type": "application/octet-stream", "Content-Encoding": "aes128gcm",
      Authorization: await cabecalhoVapid(insc.endpoint, chaves, contato) },
    body: corpo,
  });
  return r.status;
}
