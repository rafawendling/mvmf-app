import test from "node:test";
import assert from "node:assert/strict";
import { criptografar, gerarChavesVapid, cabecalhoVapid, b64u, deB64u } from "../src/push.js";

const enc = new TextEncoder();
async function hkdf(salt, ikm, info, bits) {
  const k = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, k, bits));
}
test("web push: o navegador consegue abrir a mensagem (RFC 8291)", async () => {
  // lado do navegador: par de chaves e segredo
  const ua = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const uaPub = new Uint8Array(await crypto.subtle.exportKey("raw", ua.publicKey));
  const auth = crypto.getRandomValues(new Uint8Array(16));
  const corpo = await criptografar(JSON.stringify({ titulo: "Olá", corpo: "Times publicados" }), b64u(uaPub), b64u(auth));
  // abre como o navegador faria
  const salt = corpo.slice(0, 16), idlen = corpo[20], asPub = corpo.slice(21, 21 + idlen), cifrado = corpo.slice(21 + idlen);
  const asChave = await crypto.subtle.importKey("raw", asPub, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const comp = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: asChave }, ua.privateKey, 256));
  const info = new Uint8Array([...enc.encode("WebPush: info\0"), ...uaPub, ...asPub]);
  const ikm = await hkdf(auth, comp, info, 256);
  const cek = await hkdf(salt, ikm, enc.encode("Content-Encoding: aes128gcm\0"), 128);
  const nonce = await hkdf(salt, ikm, enc.encode("Content-Encoding: nonce\0"), 96);
  const k = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["decrypt"]);
  const claro = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: nonce }, k, cifrado));
  assert.equal(claro.at(-1), 2);
  assert.deepEqual(JSON.parse(new TextDecoder().decode(claro.slice(0, -1))), { titulo: "Olá", corpo: "Times publicados" });
});
test("web push: assinatura VAPID confere com a chave pública", async () => {
  const ch = await gerarChavesVapid();
  const h = await cabecalhoVapid("https://fcm.googleapis.com/fcm/send/abc", ch, "https://mvmf.exemplo");
  const [, jwt, k] = /^vapid t=([^,]+), k=(.+)$/.exec(h);
  assert.equal(k, ch.publica);
  const [a, b, s] = jwt.split(".");
  assert.equal(JSON.parse(new TextDecoder().decode(deB64u(b))).aud, "https://fcm.googleapis.com");
  const pub = await crypto.subtle.importKey("raw", deB64u(ch.publica), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
  assert.ok(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, pub, deB64u(s), enc.encode(`${a}.${b}`)));
});

import worker from "../src/index.js";
import { criarD1 } from "./d1-local.mjs";
test("notificações: inscrever, preferências, times publicados e fila enviada pelo cron", async () => {
  const DB = criarD1(), pend = [];
  const env = { DB, ADMIN_CELULARES: "51 99999-0000", SEGREDO: "t", ASSETS: { fetch: () => new Response("") } };
  const chamar = async (m, c, d, ck = "") => {
    const r = await worker.fetch(new Request("http://x" + c, { method: m, headers: { "content-type": "application/json", cookie: ck }, body: d ? JSON.stringify(d) : undefined }), env, { waitUntil: p => pend.push(p) });
    const sc = r.headers.get("set-cookie"); return { status: r.status, corpo: await r.json().catch(() => null), cookie: sc ? sc.split(";")[0] : null };
  };
  // presença desligada: a lista abrindo (depende do dia em que o teste roda) não pode mandar aviso aqui
  await DB.prepare("UPDATE config SET valor = '0' WHERE chave = 'modulo_presenca'").run();
  const livres = (await chamar("POST", "/api/auth/celular", { celular: "51999990000" })).corpo.jogadores;
  await chamar("POST", "/api/auth/vincular", { celular: "51999990000", jogador_id: livres.find(j => j.nome === "Rafael").id });
  const ck = (await chamar("POST", "/api/auth/criar-pin", { celular: "51999990000", pin: "1234" })).cookie;
  assert.ok((await chamar("GET", "/api/push/chave", null, ck)).corpo.publica.length > 80);
  const ua = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const p256dh = b64u(new Uint8Array(await crypto.subtle.exportKey("raw", ua.publicKey))), auth = b64u(crypto.getRandomValues(new Uint8Array(16)));
  assert.equal((await chamar("POST", "/api/push/inscrever", { endpoint: "https://push.exemplo/abc", keys: { p256dh, auth } }, ck)).status, 200);
  let r = await chamar("GET", "/api/push/prefs", null, ck);
  assert.equal(r.corpo.tipos.find(t => t.k === "atributos").on, false);
  await chamar("PUT", "/api/push/prefs", { votacao: false }, ck);
  const enviados = [];
  const fetchOrig = globalThis.fetch;
  globalThis.fetch = async (u, o) => { enviados.push({ u, o }); return new Response(null, { status: 201 }); };
  try {
    await chamar("PUT", "/api/admin/jogos/2030-01-05", { status: "escalado", azul: [{ nome: "Rafael" }], verde: [{ nome: "Yuri" }] }, ck);
    await chamar("PUT", "/api/admin/jogos/2030-01-05", { status: "finalizado", azul: [{ nome: "Rafael", gols: 1 }], verde: [{ nome: "Yuri" }] }, ck);
    await Promise.all(pend);
    const tarefas = [];
    await worker.scheduled({}, env, { waitUntil: p => tarefas.push(p) });
    await Promise.all(tarefas);
    assert.equal(enviados.length, 1, "só 'times'; votação desligada nas preferências");
    assert.equal(enviados[0].u, "https://push.exemplo/abc");
    assert.match(enviados[0].o.headers.Authorization, /^vapid t=/);
    assert.equal(enviados[0].o.headers["Content-Encoding"], "aes128gcm");
    // aviso do organizador
    r = await chamar("POST", "/api/admin/avisos", { titulo: "Jogo cancelado", corpo: "Chuva" }, ck);
    assert.equal(r.corpo.aparelhos, 1);
    await Promise.all(pend);
    assert.equal(enviados.length, 2);
    await chamar("POST", "/api/admin/avisos", { titulo: "Outro" }, ck);
    // aparelho que sumiu (410) é apagado
    globalThis.fetch = async () => new Response(null, { status: 410 });
    await Promise.all(pend);
    await worker.scheduled({}, env, { waitUntil: p => tarefas.push(p) }); await Promise.all(tarefas);
    assert.equal((await DB.prepare("SELECT COUNT(*) n FROM push_inscricoes").first()).n, 0);
  } finally { globalThis.fetch = fetchOrig; }
});
