import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";
import { criarD1 } from "./d1-local.mjs";

test("placar ao vivo: relógio, gol com assistência, gol contra, desfazer, jogador que chegou e encerrar", async () => {
  const DB = criarD1();
  const env = { DB, ADMIN_CELULARES: "51 99999-0000", SEGREDO: "t", ASSETS: { fetch: () => new Response("") } };
  const chamar = async (m, c, d, ck = "") => {
    const r = await worker.fetch(new Request("http://x" + c, { method: m, headers: { "content-type": "application/json", cookie: ck }, body: d ? JSON.stringify(d) : undefined }), env, { waitUntil() {} });
    const sc = r.headers.get("set-cookie"); return { status: r.status, corpo: await r.json().catch(() => null), cookie: sc ? sc.split(";")[0] : null };
  };
  const livres = (await chamar("POST", "/api/auth/celular", { celular: "51999990000" })).corpo.jogadores;
  await chamar("POST", "/api/auth/vincular", { celular: "51999990000", jogador_id: livres.find(j => j.nome === "Rafael").id });
  const adm = (await chamar("POST", "/api/auth/criar-pin", { celular: "51999990000", pin: "1234" })).cookie;
  const data = "2030-01-05", U = "/api/admin/placar/" + data;
  await chamar("PUT", "/api/admin/jogos/" + data, { status: "escalado", azul: [{ nome: "Rodrigo", goleiro: true }, { nome: "Rafael" }, { nome: "Yuri" }],
    verde: [{ nome: "Gabriel", goleiro: true }, { nome: "Cristian" }, { nome: "Jair" }] }, adm);
  let r = await chamar("GET", U, null, adm);
  const ids = Object.fromEntries(r.corpo.jogadores.map(j => [j.nome, j.id])), id = n => ids[n];
  assert.equal(r.corpo.jogo.azul, 0); assert.equal(r.corpo.jogo.ativo, false);
  await chamar("POST", U + "/relogio", { acao: "iniciar" }, adm);
  r = await chamar("POST", U + "/lance", { tipo: "gol", jogador_id: id("Rafael") }, adm);
  const golId = r.corpo.lances.at(-1).id;
  r = await chamar("POST", U + "/lance", { tipo: "assistencia", jogador_id: id("Yuri"), ref_id: golId }, adm);
  r = await chamar("POST", U + "/lance", { tipo: "gol_contra", jogador_id: id("Yuri") }, adm);
  r = await chamar("POST", U + "/lance", { tipo: "defesa", jogador_id: id("Gabriel") }, adm);
  assert.equal(r.corpo.jogo.azul, 1); assert.equal(r.corpo.jogo.verde, 1);
  assert.equal(r.corpo.jogo.rodando, true); assert.equal(r.corpo.lances[0].minuto, 1);
  // ao vivo para todos
  const pub = await chamar("GET", "/api/placar", null, adm);
  assert.equal(pub.corpo.jogo.data, data);
  // desfazer o gol também tira a assistência ligada
  r = await chamar("DELETE", U + "/lance/" + golId, null, adm);
  assert.equal(r.corpo.jogo.azul, 0);
  assert.equal(r.corpo.jogadores.find(j => j.nome === "Yuri").assistencias, 0);
  assert.equal(r.corpo.lances.length, 2);
  // desfazer o último (defesa)
  r = await chamar("DELETE", U + "/lance", null, adm);
  assert.equal(r.corpo.lances.length, 1);
  // jogador que chegou depois
  const todos = (await chamar("GET", "/api/admin/jogadores", null, adm)).corpo.jogadores;
  r = await chamar("POST", U + "/jogador", { jogador_id: todos.find(j => j.nome === "Tigre").id, time: "Azul" }, adm);
  assert.ok(r.corpo.jogadores.some(j => j.nome === "Tigre" && j.time === "Azul"));
  r = await chamar("POST", U + "/lance", { tipo: "gol", jogador_id: todos.find(j => j.nome === "Tigre").id }, adm);
  r = await chamar("POST", U + "/lance", { tipo: "assistencia", jogador_id: id("Rafael"), ref_id: r.corpo.lances.at(-1).id }, adm);
  await chamar("POST", U + "/relogio", { acao: "pausar" }, adm);
  r = await chamar("POST", U + "/encerrar", {}, adm);
  assert.equal(r.status, 200);
  // jogo lançado com o placar e as assistências; a votação abre
  const d = (await chamar("GET", "/api/publico/dados", null, adm)).corpo;
  const jg = d.jogos.find(j => j.data === data);
  assert.equal(jg.status, "finalizado");
  const ps = d.participacoes.filter(p => p.jogo_id === jg.id);
  assert.equal(ps.find(p => p.jogador_id === id("Rafael")).assistencias, 1);
  assert.equal(ps.find(p => p.jogador_id === id("Yuri")).gols_contra, 1);
  assert.equal((await chamar("POST", U + "/lance", { tipo: "gol", jogador_id: id("Rafael") }, adm)).status, 409);
  // lançar jogo de novo pela tela antiga não apaga as assistências
  const lido = (await chamar("GET", "/api/admin/jogos/" + data, null, adm)).corpo.jogo;
  await chamar("PUT", "/api/admin/jogos/" + data, { status: "finalizado", azul: lido.azul, verde: lido.verde }, adm);
  const d2 = (await chamar("GET", "/api/publico/dados", null, adm)).corpo;
  assert.equal(d2.participacoes.find(p => p.jogo_id === jg.id && p.jogador_id === id("Rafael")).assistencias, 1);
});
