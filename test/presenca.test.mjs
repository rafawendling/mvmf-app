import test from "node:test";
import assert from "node:assert/strict";
import worker, { proximaDataJogo, dataDoProximoJogo, instanteLocal, montarLista } from "../src/index.js";
import { criarD1 } from "./d1-local.mjs";

test("próximo jogo e prazos no fuso de Brasília", () => {
  const cfg = { jogo_dia: 6, jogo_hora: "08:00", jogo_duracao: 2, fuso_horas: -3 };
  // segunda 14/12/2026 → sábado 19/12
  assert.equal(proximaDataJogo(cfg, Date.parse("2026-12-14T12:00:00Z")), "2026-12-19");
  // sábado 19/12 às 9h (local) ainda é o jogo de hoje; às 10h30 já é o próximo
  assert.equal(proximaDataJogo(cfg, Date.parse("2026-12-19T12:00:00Z")), "2026-12-19");
  assert.equal(proximaDataJogo(cfg, Date.parse("2026-12-19T13:30:00Z")), "2026-12-26");
  assert.equal(instanteLocal("2026-12-19", 1, "20:00", -3), "2026-12-18T23:00:00.000Z");
});

test("jogo já lançado como finalizado passa o próximo jogo para a semana seguinte", async () => {
  const env = { DB: criarD1() };
  const cfg = { jogo_dia: 6, jogo_hora: "08:00", jogo_duracao: 2, fuso_horas: -3 };
  // o jogo de 05/12/2026 está lançado: mesmo durante o horário dele, o próximo é 12/12
  assert.equal(await dataDoProximoJogo(env, cfg, Date.parse("2026-12-05T12:00:00Z")), "2026-12-12");
  // sem jogo lançado naquele sábado, continua o de hoje
  assert.equal(await dataDoProximoJogo(env, cfg, Date.parse("2026-12-12T12:00:00Z")), "2026-12-12");
  assert.equal(await dataDoProximoJogo(env, cfg, Date.parse("2026-12-08T13:00:00Z")), "2026-12-12");
});

test("lista: prioridade dos fixos, vagas e fila", () => {
  const R = { vagas_linha: 2, vagas_gol: 1, prioridade_ate: "2026-12-17T23:00:00.000Z" };
  const p = (id, tipo, quando, extra = {}) => ({ jogador_id: id, nome: "J" + id, tipo, vai: 1, no_gol: 0, quando, ...extra });
  const L = montarLista(R, [
    p(1, "Convidado", "2026-12-14T15:00:00Z"), p(2, "Fixo", "2026-12-16T15:00:00Z"), p(3, "Fixo", "2026-12-18T10:00:00Z"),
    p(4, "Fixo", "2026-12-15T10:00:00Z"), p(5, "Fixo", "2026-12-14T15:00:00Z", { no_gol: 1 }), p(6, "Fixo", "2026-12-15T15:00:00Z", { no_gol: 1 }),
    p(7, "Fixo", "2026-12-14T15:00:00Z", { vai: 0 }),
  ]);
  assert.deepEqual(L.linha.map(x => x.id), [4, 2], "fixos dentro da prioridade vêm antes do convidado");
  assert.deepEqual(L.fila.map(x => x.id), [1, 3], "fixo depois do prazo entra na ordem de chegada com o convidado");
  assert.deepEqual(L.goleiros.map(x => x.id), [5]);
  assert.deepEqual(L.filaGol.map(x => x.id), [6]);
  assert.deepEqual(L.naoVao.map(x => x.id), [7]);
});

test("presença pela API: confirmar, desistir, organizador marca e o sorteio recebe a lista", async () => {
  const DB = criarD1();
  const env = { DB, ADMIN_CELULARES: "51 99999-0000", SEGREDO: "t", ASSETS: { fetch: () => new Response("") } };
  const chamar = async (m, c, d, ck = "") => {
    const r = await worker.fetch(new Request("http://x" + c, { method: m, headers: { "content-type": "application/json", cookie: ck }, body: d ? JSON.stringify(d) : undefined }), env);
    const sc = r.headers.get("set-cookie"); return { status: r.status, corpo: await r.json().catch(() => null), cookie: sc ? sc.split(";")[0] : null };
  };
  const livres = (await chamar("POST", "/api/auth/celular", { celular: "51999990000" })).corpo.jogadores;
  await chamar("POST", "/api/auth/vincular", { celular: "51999990000", jogador_id: livres.find(j => j.nome === "Rafael").id });
  const adm = (await chamar("POST", "/api/auth/criar-pin", { celular: "51999990000", pin: "1234" })).cookie;
  // lista aberta agora para a data de teste
  const data = "2030-01-05";
  await chamar("PUT", "/api/admin/listas/" + data, { abrirAgora: true }, adm);
  let r = await chamar("PUT", "/api/presenca", { data, vai: true }, adm);
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.equal(r.corpo.eu.vai, true); assert.equal(r.corpo.eu.posicao, 1);
  const { jogadores } = (await chamar("GET", "/api/admin/jogadores", null, adm)).corpo;
  const id = n => jogadores.find(j => j.nome === n).id;
  await chamar("PUT", "/api/admin/presenca/" + data, { jogador_id: id("Rodrigo"), vai: true, no_gol: true }, adm);
  r = await chamar("PUT", "/api/admin/presenca/" + data, { jogador_id: id("Yuri"), vai: true }, adm);
  assert.deepEqual(r.corpo.linha.map(x => x.nome), ["Rafael", "Yuri"]);
  assert.deepEqual(r.corpo.goleiros.map(x => x.nome), ["Rodrigo"]);
  // desistir
  r = await chamar("PUT", "/api/presenca", { data, vai: false }, adm);
  assert.deepEqual(r.corpo.linha.map(x => x.nome), ["Yuri"]);
  assert.deepEqual(r.corpo.naoVao.map(x => x.nome), ["Rafael"]);
  // o sorteio daquela data recebe os confirmados
  r = await chamar("GET", "/api/admin/sorteio?data=" + data, null, adm);
  assert.deepEqual(r.corpo.lista.linha, [id("Yuri")]);
  assert.deepEqual(r.corpo.lista.goleiros, [id("Rodrigo")]);
  // quem organiza vê quem falta responder (com id, para marcar com um toque)
  r = await chamar("GET", "/api/presenca?data=" + data, null, adm);
  assert.ok(r.corpo.semResposta.length > 0 && r.corpo.semResposta[0].id && r.corpo.faltam === r.corpo.semResposta.length);
  // lembrete manual para quem não respondeu: sem celular cadastrado, todos aparecem como "sem notificação"
  let lb = await chamar("POST", `/api/admin/listas/${data}/lembrar`, {}, adm);
  assert.equal(lb.status, 200, JSON.stringify(lb.corpo));
  assert.equal(lb.corpo.pessoas, r.corpo.semResposta.length);
  assert.equal(lb.corpo.semApp.length, r.corpo.semResposta.length);
  // jogador comum não vê "não vão" nem "faltam responder", só a contagem
  await chamar("PUT", "/api/admin/jogadores/" + id("Yuri"), { ...jogadores.find(j => j.nome === "Yuri"), celular: "51988887777" }, adm);
  await chamar("POST", "/api/auth/criar-pin", { celular: "51988887777", pin: "1111" });
  await chamar("POST", `/api/admin/acessos/${id("Yuri")}/aprovar`, null, adm);
  const yuri = (await chamar("POST", "/api/auth/entrar", { celular: "51988887777", pin: "1111" })).cookie;
  r = await chamar("GET", "/api/presenca?data=" + data, null, yuri);
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.deepEqual(r.corpo.naoVao, []); assert.deepEqual(r.corpo.semResposta, []); assert.ok(r.corpo.faltam > 0);
  assert.equal(r.corpo.gerenciar, false);
  // fechar agora: ninguém confirma mais
  await chamar("PUT", "/api/admin/listas/" + data, { fecharAgora: true }, adm);
  assert.equal((await chamar("POST", `/api/admin/listas/${data}/lembrar`, {}, adm)).status, 409, "lista fechada não lembra");
  assert.equal((await chamar("POST", `/api/admin/listas/${data}/lembrar`, {}, yuri)).status, 403, "jogador não manda lembrete");
  r = await chamar("PUT", "/api/presenca", { data, vai: true }, adm);
  assert.equal(r.status, 400);
  // lista fechada pelos prazos: não confirma mais
  await chamar("PUT", "/api/admin/listas/" + data, { abre_em: "2020-01-01T00:00:00Z", fecha_em: "2020-01-02T00:00:00Z" }, adm);
  r = await chamar("PUT", "/api/presenca", { data, vai: true }, adm);
  assert.equal(r.status, 400);
});

test("dia sem jogo: pula para o seguinte, bloqueia a lista, avisa só se pedir e desfaz", async () => {
  const DB = criarD1();
  const env = { DB, ADMIN_CELULARES: "51 99999-0000", SEGREDO: "t", ASSETS: { fetch: () => new Response("") } };
  const chamar = async (m, c, d, ck = "") => {
    const r = await worker.fetch(new Request("http://x" + c, { method: m, headers: { "content-type": "application/json", cookie: ck }, body: d ? JSON.stringify(d) : undefined }), env, { waitUntil() {} });
    const sc = r.headers.get("set-cookie"), txt = await r.text(); let corpo = txt; try { corpo = JSON.parse(txt); } catch (e) {}
    return { status: r.status, corpo, cookie: sc ? sc.split(";")[0] : null };
  };
  const livres = (await chamar("POST", "/api/auth/celular", { celular: "51999990000" })).corpo.jogadores, eu = livres.find(j => j.nome === "Rafael").id;
  await chamar("POST", "/api/auth/vincular", { celular: "51999990000", jogador_id: eu });
  const adm = (await chamar("POST", "/api/auth/criar-pin", { celular: "51999990000", pin: "1234" })).cookie;
  const mais = (d, n) => new Date(Date.parse(d + "T00:00:00Z") + n * 86400000).toISOString().slice(0, 10);
  const ver = async () => (await chamar("GET", "/api/presenca", null, adm)).corpo;
  const d1 = (await ver()).lista.data, d2 = mais(d1, 7), d3 = mais(d1, 14);
  await chamar("PUT", "/api/admin/presenca/" + d1, { jogador_id: eu, vai: true }, adm);
  assert.equal((await chamar("PUT", "/api/admin/sem-jogo/" + d1, {})).status, 401);
  assert.equal((await chamar("PUT", "/api/admin/sem-jogo/" + mais(d1, 1), {}, adm)).status, 400, "só no dia do jogo");
  assert.equal((await chamar("PUT", "/api/admin/sem-jogo/2020-01-04", {}, adm)).status, 400, "não vale no passado");
  // times publicados: pede confirmação e somem dos dados públicos
  await chamar("PUT", "/api/admin/jogos/" + d1, { status: "escalado", azul: [{ nome: "Rafael" }], verde: [{ nome: "Yuri" }] }, adm);
  assert.ok((await chamar("PUT", "/api/admin/sem-jogo/" + d1, {}, adm)).corpo.confirmar);
  assert.equal((await ver()).lista.data, d1);
  await DB.prepare("UPDATE config SET valor = '1' WHERE chave = 'modulo_notificacoes'").run();
  await DB.prepare("INSERT INTO push_inscricoes (jogador_id, endpoint, p256dh, auth, criado_em) VALUES (?, 'https://push.exemplo/1', 'x', 'x', '2030-01-01')").bind(eu).run();
  const r = await chamar("PUT", "/api/admin/sem-jogo/" + d1, { motivo: "Ano Novo", confirmar: true }, adm);
  assert.equal(r.corpo.aparelhos, 0, "sem avisar, ninguém recebe");
  let v = await ver();
  assert.equal(v.lista.data, d2); assert.deepEqual(v.sem_jogo, [{ data: d1, motivo: "Ano Novo" }]);
  const temJogo = async () => (await chamar("GET", "/api/publico/dados", null, adm)).corpo.jogos.some(j => j.data === d1);
  assert.equal(await temJogo(), false);
  // a lista desse dia não aceita mais nada
  assert.equal((await chamar("PUT", "/api/presenca", { data: d1, vai: true }, adm)).status, 409);
  assert.equal((await chamar("PUT", "/api/admin/listas/" + d1, { abrirAgora: true }, adm)).status, 409);
  // dois seguidos, com aviso; o calendário começa no jogo seguinte e pula os marcados
  assert.equal((await chamar("PUT", "/api/admin/sem-jogo/" + d2, { avisar: true }, adm)).corpo.aparelhos, 1);
  assert.equal((await ver()).lista.data, d3);
  await chamar("PUT", "/api/admin/sem-jogo/" + mais(d3, 7), {}, adm);
  assert.match((await chamar("GET", "/api/agenda.ics", null, adm)).corpo, new RegExp("EXDATE:" + mais(d3, 7).replace(/-/g, "")));
  // desfazer devolve o dia com a confirmação guardada
  await chamar("DELETE", "/api/admin/sem-jogo/" + d1, null, adm);
  v = await ver();
  assert.equal(v.lista.data, d1); assert.equal(v.eu.vai, true); assert.equal(await temJogo(), true);
  // publicar os times num dia marcado tira a marca
  await chamar("PUT", "/api/admin/jogos/" + d2, { status: "escalado", azul: [{ nome: "Rafael" }], verde: [{ nome: "Yuri" }] }, adm);
  assert.equal((await ver()).sem_jogo.some(x => x.data === d2), false);
  // jogo finalizado não pode virar dia sem jogo
  await chamar("PUT", "/api/admin/jogos/" + d2, { status: "finalizado", azul: [{ nome: "Rafael" }], verde: [{ nome: "Yuri" }] }, adm);
  assert.equal((await chamar("PUT", "/api/admin/sem-jogo/" + d2, { confirmar: true }, adm)).status, 409);
});
