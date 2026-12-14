import test from "node:test";
import assert from "node:assert/strict";
import { situacao, mesesEntre, primeiroMesCobrado, somaMes } from "../src/financeiro.js";

test("meses e primeiro mês cobrado", () => {
  assert.deepEqual(mesesEntre("2026-11", "2027-01"), ["2026-11", "2026-12", "2027-01"]);
  assert.equal(primeiroMesCobrado("2026-11-30"), "2026-12");
  assert.equal(somaMes("2026-12", 1), "2027-01");
});
test("pagamento quita o mais antigo e a sobra vira crédito", () => {
  const regras = [{ desde: "2026-07", valor: 70, status: "ativa" }];
  // jul..dez = 6 meses x 70 = 420; pagou 250 → faltam 30 de out (parcial), nov e dez
  let s = situacao({ regras, pago: 250, primeiroMes: "2026-07", mesAtual: "2026-12" });
  assert.equal(s.emAtraso, 100);
  assert.equal(s.desde, "2026-10");
  assert.equal(s.meses.find(m => m.mes === "2026-10").situacao, "parcial");
  assert.equal(s.doMes, 70);
  // paga 150: quita out e nov, adianta 50 de dez
  s = situacao({ regras, pago: 400, primeiroMes: "2026-07", mesAtual: "2026-12" });
  assert.equal(s.emAtraso, 0); assert.equal(s.doMes, 20); assert.equal(s.credito, 0);
  s = situacao({ regras, pago: 520, primeiroMes: "2026-07", mesAtual: "2026-12" });
  assert.equal(s.credito, 100); assert.deepEqual(s.adiantados.map(a => [a.mes, a.pago]), [["2027-01", 70], ["2027-02", 30]]);
});
test("situação inicial, mudança de valor, suspensão e encerramento", () => {
  const regras = [{ desde: "2026-12", valor: 70, status: "ativa" }, { desde: "2027-02", valor: 0, status: "suspensa" },
    { desde: "2027-04", valor: 80, status: "ativa" }, { desde: "2027-06", valor: 0, status: "encerrada" }];
  let s = situacao({ regras, saldoInicial: -140, pago: 100, primeiroMes: "2026-12", mesAtual: "2027-05" });
  // dívida anterior 140 + dez 70 + jan 70 + abr 80 + mai 80 = 440; pagou 100 → anterior parcial
  assert.equal(s.meses[0].mes, "anterior"); assert.equal(s.meses[0].pago, 100);
  assert.equal(s.emAtraso, 40 + 70 + 70 + 80); assert.equal(s.doMes, 80); assert.equal(s.desde, "anterior");
  assert.equal(s.meses.find(m => m.mes === "2027-02").situacao, "suspensa");
  s = situacao({ regras, saldoInicial: 50, pago: 0, primeiroMes: "2026-12", mesAtual: "2026-12" });
  assert.equal(s.doMes, 20); assert.equal(s.emAtraso, 0);
  s = situacao({ regras, saldoInicial: 1000, pago: 0, primeiroMes: "2026-12", mesAtual: "2027-05" });
  assert.equal(s.adiantados.length, 0, "encerrada não adianta");
});

import worker from "../src/index.js";
import { criarD1 } from "./d1-local.mjs";
test("API do financeiro: situação inicial, pagamento com prévia, despesas, caixa e quem vê o quê", async () => {
  const DB = criarD1();
  const env = { DB, ADMIN_CELULARES: "51 99999-0000", SEGREDO: "t", ASSETS: { fetch: () => new Response("") } };
  const chamar = async (m, c, d, ck = "") => {
    const r = await worker.fetch(new Request("http://x" + c, { method: m, headers: { "content-type": "application/json", cookie: ck }, body: d ? JSON.stringify(d) : undefined }), env, { waitUntil() {} });
    const sc = r.headers.get("set-cookie"); return { status: r.status, corpo: await r.json().catch(() => null), cookie: sc ? sc.split(";")[0] : null };
  };
  const livres = (await chamar("POST", "/api/auth/celular", { celular: "51999990000" })).corpo.jogadores;
  await chamar("POST", "/api/auth/vincular", { celular: "51999990000", jogador_id: livres.find(j => j.nome === "Rafael").id });
  const adm = (await chamar("POST", "/api/auth/criar-pin", { celular: "51999990000", pin: "1234" })).cookie;
  const { jogadores } = (await chamar("GET", "/api/admin/jogadores", null, adm)).corpo;
  const J = n => jogadores.find(j => j.nome === n);
  // jogador comum
  await chamar("PUT", "/api/admin/jogadores/" + J("Yuri").id, { ...J("Yuri"), celular: "51988887777" }, adm);
  await chamar("POST", "/api/auth/criar-pin", { celular: "51988887777", pin: "1111" });
  await chamar("POST", `/api/admin/acessos/${J("Yuri").id}/aprovar`, null, adm);
  const yuri = (await chamar("POST", "/api/auth/entrar", { celular: "51988887777", pin: "1111" })).cookie;

  let r = await chamar("GET", "/api/fin", null, yuri);
  assert.equal(r.corpo.configurado, false);
  // situação inicial: corte no fim do mês passado, Yuri devendo 100, Rafael com 30 de crédito
  const A = (await chamar("GET", "/api/admin/fin", null, adm)).corpo;
  const mesAnt = A.mesAtual === "2026-01" ? "2025-12" : null;
  const [a, mm] = A.mesAtual.split("-").map(Number);
  const corte = new Date(Date.UTC(a, mm - 1, 0)).toISOString().slice(0, 10);
  r = await chamar("PUT", "/api/admin/fin/inicio", { data_corte: corte, caixa_inicial: "1.020,00".replace(".", "").replace(",", "."),
    mensalistas: [{ jogador_id: J("Yuri").id, valor: 70, saldo: -100 }, { jogador_id: J("Rafael").id, valor: "70", saldo: 30 }] }, adm);
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.equal(r.corpo.primeiroMes, A.mesAtual);
  // prévia de 150 para o Yuri: quita os 100 anteriores e 50 do mês
  r = await chamar("GET", `/api/admin/fin/previa?jogador=${J("Yuri").id}&valor=150`, null, adm);
  assert.deepEqual(r.corpo.itens.map(i => [i.mes, i.valor]), [["anterior", 100], [A.mesAtual, 50]]);
  assert.equal(r.corpo.depois.doMes, 20);
  r = await chamar("POST", "/api/admin/fin/lancamentos", { tipo: "mensalidade", jogador_id: J("Yuri").id, valor: "150", data: A.hoje, forma: "Pix" }, adm);
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  const cat = t => A.categorias.find(c => c.tipo === t && c.nome === (t === "despesa" ? "Aluguel de quadra" : "Patrocínio")).id;
  await chamar("POST", "/api/admin/fin/lancamentos", { tipo: "despesa", categoria_id: cat("despesa"), valor: 480, data: A.hoje }, adm);
  await chamar("POST", "/api/admin/fin/lancamentos", { tipo: "despesa", categoria_id: cat("despesa"), valor: 350, data: A.hoje, pago: false, descricao: "Quadra de janeiro" }, adm);
  await chamar("POST", "/api/admin/fin/lancamentos", { tipo: "convidado", jogador_id: J("Gabriel").id, valor: 25, data: A.hoje }, adm);
  r = await chamar("POST", "/api/admin/fin/lancamentos", { tipo: "receita", categoria_id: cat("despesa"), valor: 5, data: A.hoje }, adm);
  assert.equal(r.status, 400, "categoria precisa ser do tipo certo");
  // jogador vê a própria situação e o caixa, sem a lista de todos
  r = await chamar("GET", "/api/fin", null, yuri);
  assert.equal(r.corpo.eu.situacao.emAtraso, 0); assert.equal(r.corpo.eu.situacao.doMes, 20);
  assert.equal(r.corpo.caixa.saldo, 1020 + 150 + 25 - 480);
  assert.equal(r.corpo.caixa.totalAbertas, 350);
  assert.equal(r.corpo.todos, undefined);
  // administrador vê todos
  r = await chamar("GET", "/api/fin", null, adm);
  assert.deepEqual(r.corpo.todos.map(x => x.nome).sort(), ["Rafael", "Yuri"]);
  assert.equal(r.corpo.todos.find(x => x.nome === "Rafael").doMes, 40);
  // pagar a despesa em aberto e cancelar o pagamento do convidado
  const L = (await chamar("GET", "/api/admin/fin", null, adm)).corpo.lancamentos;
  await chamar("PUT", "/api/admin/fin/lancamentos/" + L.find(l => l.descricao === "Quadra de janeiro").id, { data: A.hoje }, adm);
  await chamar("DELETE", "/api/admin/fin/lancamentos/" + L.find(l => l.tipo === "convidado").id, null, adm);
  r = await chamar("GET", "/api/fin", null, yuri);
  assert.equal(r.corpo.caixa.saldo, 1020 + 150 - 480 - 350);
  // jogador não lança nem troca a chave Pix; mudar valor da mensalidade a partir do mês seguinte
  assert.equal((await chamar("PUT", "/api/admin/fin/pix", { chave: "x" }, yuri)).status, 403);
  await chamar("PUT", "/api/admin/fin/pix", { chave: "mvmf@pix.com", nome: "Rafael" }, adm);
  assert.equal((await chamar("GET", "/api/fin", null, yuri)).corpo.pix.chave, "mvmf@pix.com");
  r = await chamar("PUT", "/api/admin/fin/mensalidades/" + J("Yuri").id, { desde: "2099-01", status: "suspensa" }, adm);
  assert.equal(r.status, 200);
  // chaves do financeiro não aparecem nas configurações gerais
  r = await chamar("GET", "/api/admin/config", null, adm);
  assert.ok(!r.corpo.config.some(x => x.chave.startsWith("fin_")));
  assert.ok(r.corpo.config.some(x => x.chave === "modulo_financeiro"));
});
