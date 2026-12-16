import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";
import { criarD1 } from "./d1-local.mjs";

test("foto do jogo: só quem tem foto_jogo envia; todos veem; trocar e remover", async () => {
  const DB = criarD1();
  const env = { DB, ADMIN_CELULARES: "51 99999-0000", SEGREDO: "t", ASSETS: { fetch: () => new Response("") } };
  const chamar = async (m, c, d, ck = "") => {
    const r = await worker.fetch(new Request("http://x" + c, { method: m, headers: { "content-type": "application/json", cookie: ck }, body: d ? JSON.stringify(d) : undefined }), env, { waitUntil() {} });
    const sc = r.headers.get("set-cookie"); const tipo = r.headers.get("content-type") || "";
    return { status: r.status, tipo, corpo: tipo.includes("json") ? await r.json() : await r.arrayBuffer(), cookie: sc ? sc.split(";")[0] : null };
  };
  const livres = (await chamar("POST", "/api/auth/celular", { celular: "51999990000" })).corpo.jogadores;
  await chamar("POST", "/api/auth/vincular", { celular: "51999990000", jogador_id: livres.find(j => j.nome === "Rafael").id });
  const adm = (await chamar("POST", "/api/auth/criar-pin", { celular: "51999990000", pin: "1234" })).cookie;
  await chamar("PUT", "/api/admin/jogos/2030-01-05", { status: "finalizado", azul: [{ nome: "Rafael", gols: 1 }], verde: [{ nome: "Yuri" }] }, adm);
  let d = (await chamar("GET", "/api/publico/dados")).corpo;
  const jogo = d.jogos.find(j => j.data === "2030-01-05").id;
  assert.deepEqual(d.fotos_jogo, []);
  const png = "data:image/jpeg;base64," + Buffer.from("foto-teste").toString("base64");
  // sem login não envia
  assert.equal((await chamar("PUT", "/api/foto-jogo/" + jogo, { dados: png })).status, 401);
  // formato inválido
  assert.equal((await chamar("PUT", "/api/foto-jogo/" + jogo, { dados: "data:text/html;base64,AAAA" }, adm)).status, 400);
  assert.equal((await chamar("PUT", "/api/foto-jogo/" + jogo, { dados: png }, adm)).status, 200);
  d = (await chamar("GET", "/api/publico/dados")).corpo;
  assert.equal(d.fotos_jogo.length, 1);
  assert.equal(d.fotos_jogo[0].por, "Rafael");
  const img = await chamar("GET", d.fotos_jogo[0].url);
  assert.equal(img.status, 200); assert.equal(img.tipo, "image/jpeg");
  assert.equal(Buffer.from(img.corpo).toString(), "foto-teste");
  assert.equal((await chamar("DELETE", "/api/foto-jogo/" + jogo, null, adm)).status, 200);
  assert.equal((await chamar("GET", "/api/foto-jogo/" + jogo)).status, 404);
  // o perfil Organizador já vem com a permissão
  const org = (await DB.prepare("SELECT permissoes FROM perfis WHERE sistema = 'organizador'").first());
  if (org) assert.ok(JSON.parse(org.permissoes).includes("foto_jogo"));
});
