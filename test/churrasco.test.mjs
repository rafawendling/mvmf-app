import test from "node:test";
import assert from "node:assert/strict";
import worker, { calcularChurrasco } from "../src/index.js";
import { criarD1 } from "./d1-local.mjs";

test("churrasco: divisão geral + bebida, convidados e acerto", () => {
  const ps = [{ id: 1, jogador_id: 10, vai: 1, bebe: 1, pago: 0 }, { id: 2, nome: "Marcos", trazido_por: 10, vai: 1, bebe: 1, pago: 0 },
    { id: 3, jogador_id: 11, vai: 1, bebe: 0, pago: 2 }, { id: 4, nome: "Paulo", vai: 1, bebe: 0, pago: 0 }, { id: 5, jogador_id: 12, vai: 0, bebe: 1, pago: 0 }];
  const gs = [{ valor: 300, tipo: "geral", pago_por: 10 }, { valor: 100, tipo: "bebida", pago_por: 11 }];
  const c = calcularChurrasco({ modo: "rateio" }, ps, gs, { 10: "Rafael", 11: "Sandro", 12: "Léo" });
  assert.equal(c.n, 4); assert.equal(c.nb, 2);
  assert.equal(c.pp_geral, 75); assert.equal(c.pp_bebida, 50);
  const raf = c.grupos.find(g => g.jogador_id === 10);
  assert.equal(raf.valor, 250);              // ele + Marcos, os dois bebem
  assert.equal(c.grupos.find(g => g.nome === "Paulo").valor, 75);
  assert.equal(c.arrecadar, 400);
  assert.deepEqual(c.acerto.map(a => [a.nome, a.saldo]), [["Rafael", 50], ["Sandro", 25]]);
  const f = calcularChurrasco({ modo: "fixo", valor_fixo: 50 }, ps, gs, { 10: "Rafael", 11: "Sandro" });
  assert.equal(f.grupos.find(g => g.jogador_id === 10).valor, 100);
});

test("churrasco: desligado por padrão; marcar, responder, levar convidado, gastos, fechar no caixa", async () => {
  const DB = criarD1();
  const env = { DB, ADMIN_CELULARES: "51 99999-0000", SEGREDO: "t", ASSETS: { fetch: () => new Response("") } };
  const chamar = async (m, c, d, ck = "") => {
    const r = await worker.fetch(new Request("http://x" + c, { method: m, headers: { "content-type": "application/json", cookie: ck }, body: d ? JSON.stringify(d) : undefined }), env, { waitUntil() {} });
    const sc = r.headers.get("set-cookie"); return { status: r.status, corpo: await r.json().catch(() => null), cookie: sc ? sc.split(";")[0] : null };
  };
  const livres = (await chamar("POST", "/api/auth/celular", { celular: "51999990000" })).corpo.jogadores;
  await chamar("POST", "/api/auth/vincular", { celular: "51999990000", jogador_id: livres.find(j => j.nome === "Rafael").id });
  const adm = (await chamar("POST", "/api/auth/criar-pin", { celular: "51999990000", pin: "1234" })).cookie;
  assert.equal((await chamar("GET", "/api/churrasco", null, adm)).status, 404);
  await chamar("PUT", "/api/admin/config", { modulo_churrasco: "1" }, adm);
  let r = await chamar("GET", "/api/churrasco", null, adm);
  assert.equal(r.corpo.churrasco, null); assert.equal(r.corpo.gestao, true);
  r = await chamar("POST", "/api/churrasco/admin", { data: "2030-03-02", local: "Arena", horas: 4, modo: "rateio", pix: "pix@x" }, adm);
  const id = r.corpo.churrasco.id, A = "/api/churrasco/admin/" + id;
  r = await chamar("POST", "/api/churrasco/eu", { vai: true, bebe: true, convidados: [{ nome: "Marcos", bebe: true }] }, adm);
  assert.equal(r.corpo.eu.convidados.length, 1);
  const jog = (await chamar("GET", "/api/admin/jogadores", null, adm)).corpo.jogadores;
  const sandro = jog.find(j => j.nome === "Sandro").id;
  r = await chamar("POST", A + "/pessoa", { jogador_id: sandro, bebe: false }, adm);
  r = await chamar("POST", A + "/pessoa", { nome: "Paulo (vizinho)", bebe: false }, adm);
  assert.equal(r.corpo.pessoas.length, 4);
  r = await chamar("POST", A + "/gasto", { descricao: "Carne", valor: "300", tipo: "geral", pago_por: r.corpo.pessoas[0].jogador_id }, adm);
  r = await chamar("POST", A + "/gasto", { descricao: "Cerveja", valor: "100,00", tipo: "bebida", pago_por: sandro }, adm);
  assert.equal(r.corpo.calc.total, 400);
  assert.equal(r.corpo.eu.grupo.valor, 250);
  // o jogador avisa que pagou; quem organiza confirma
  r = await chamar("POST", "/api/churrasco/eu/paguei", {}, adm);
  assert.equal(r.corpo.eu.grupo.pago, 1);
  r = await chamar("PUT", A + "/pago", { chave: "j" + sandro, pago: true }, adm);
  r = await chamar("POST", A + "/fechar", { destino: "caixa" }, adm);
  assert.equal(r.corpo.churrasco.status, "fechado");
  assert.equal((await chamar("POST", A + "/gasto", { descricao: "Gelo", valor: 10 }, adm)).status, 409);
  let fin = (await DB.prepare("SELECT tipo, valor FROM fin_lancamentos WHERE cancelado_em IS NULL ORDER BY id").all()).results;
  assert.deepEqual(fin.map(f => [f.tipo, f.valor]), [["despesa", 300], ["despesa", 100], ["receita", 75]]);
  // pagamento confirmado depois de fechar também entra no caixa
  r = await chamar("PUT", A + "/pago", { chave: r.corpo.calc.grupos.find(g => g.valor === 250).chave, pago: true }, adm);
  fin = (await DB.prepare("SELECT valor FROM fin_lancamentos WHERE cancelado_em IS NULL AND tipo = 'receita'").all()).results;
  assert.equal(fin.reduce((a, f) => a + f.valor, 0), 325);
  // reabrir tira tudo do caixa
  await chamar("POST", A + "/reabrir", {}, adm);
  assert.equal((await DB.prepare("SELECT COUNT(*) AS n FROM fin_lancamentos WHERE cancelado_em IS NULL").first()).n, 0);
});
