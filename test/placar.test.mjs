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

test("placar: 1º e 2º tempo, substituição, desfazer e capitão preservado", async () => {
  const DB = criarD1();
  const env = { DB, ADMIN_CELULARES: "51 99999-0000", SEGREDO: "t", ASSETS: { fetch: () => new Response("") } };
  const chamar = async (m, c, d, ck = "") => {
    const r = await worker.fetch(new Request("http://x" + c, { method: m, headers: { "content-type": "application/json", cookie: ck }, body: d ? JSON.stringify(d) : undefined }), env, { waitUntil() {} });
    const sc = r.headers.get("set-cookie"); return { status: r.status, corpo: await r.json().catch(() => null), cookie: sc ? sc.split(";")[0] : null };
  };
  const livres = (await chamar("POST", "/api/auth/celular", { celular: "51999990000" })).corpo.jogadores;
  await chamar("POST", "/api/auth/vincular", { celular: "51999990000", jogador_id: livres.find(j => j.nome === "Rafael").id });
  const adm = (await chamar("POST", "/api/auth/criar-pin", { celular: "51999990000", pin: "1234" })).cookie;
  const data = "2030-02-02", U = "/api/admin/placar/" + data;
  await chamar("PUT", "/api/admin/jogos/" + data, { status: "escalado",
    azul: [{ nome: "Rodrigo", goleiro: true }, { nome: "Rafael", titular: true, capitao: true }, { nome: "Yuri", titular: false }],
    verde: [{ nome: "Gabriel", goleiro: true }, { nome: "Cristian", titular: true }, { nome: "Jair", titular: true }] }, adm);
  let r = await chamar("GET", U, null, adm);
  const id = n => r.corpo.jogadores.find(j => j.nome === n).id;
  assert.equal(r.corpo.jogo.etapa, "1T");
  assert.equal(r.corpo.jogadores.find(j => j.nome === "Rafael").capitao, 1);
  assert.equal(r.corpo.jogadores.find(j => j.nome === "Yuri").em_campo, 0);
  await chamar("POST", U + "/relogio", { acao: "iniciar" }, adm);
  r = await chamar("POST", U + "/lance", { tipo: "gol", jogador_id: id("Rafael") }, adm);
  // substituição: banco não pode sair, em campo não pode entrar
  assert.equal((await chamar("POST", U + "/substituicao", { sai_id: id("Yuri"), entra_id: id("Rafael") }, adm)).status, 400);
  r = await chamar("POST", U + "/substituicao", { sai_id: id("Rafael"), entra_id: id("Yuri") }, adm);
  assert.equal(r.corpo.substituicoes.length, 1);
  assert.equal(r.corpo.jogadores.find(j => j.nome === "Yuri").em_campo, 1);
  // desfazer último desfaz a substituição (mais recente que o gol)
  r = await chamar("DELETE", U + "/lance", null, adm);
  assert.equal(r.corpo.substituicoes.length, 0); assert.equal(r.corpo.lances.length, 1);
  assert.equal(r.corpo.jogadores.find(j => j.nome === "Rafael").em_campo, 1);
  // fim do 1º tempo → intervalo; 2º tempo zera o relógio; lance no 2º tempo
  r = await chamar("POST", U + "/relogio", { acao: "fim_tempo" }, adm);
  assert.equal(r.corpo.jogo.etapa, "INT"); assert.equal(r.corpo.jogo.rodando, false);
  assert.equal((await chamar("POST", U + "/relogio", { acao: "iniciar" }, adm)).status, 400);
  r = await chamar("POST", U + "/relogio", { acao: "iniciar_2t" }, adm);
  assert.equal(r.corpo.jogo.etapa, "2T"); assert.ok(r.corpo.jogo.segundos < 5);
  r = await chamar("POST", U + "/lance", { tipo: "gol", jogador_id: id("Cristian") }, adm);
  assert.equal(r.corpo.lances.at(-1).tempo, 2);
  assert.deepEqual(r.corpo.jogo.primeiro, { azul: 1, verde: 0 });
  r = await chamar("POST", U + "/relogio", { acao: "fim_tempo" }, adm);
  assert.equal(r.corpo.jogo.etapa, "FIM");
  r = await chamar("POST", U + "/relogio", { acao: "voltar" }, adm);
  assert.equal(r.corpo.jogo.etapa, "2T");
  await chamar("POST", U + "/relogio", { acao: "fim_tempo" }, adm);
  // republicar a escalação sem mandar capitão preserva o capitão
  const lido = (await chamar("GET", "/api/admin/jogos/" + data, null, adm)).corpo.jogo;
  assert.equal(lido.azul.find(x => x.nome === "Rafael").capitao, true);
  assert.equal((await chamar("POST", U + "/encerrar", {}, adm)).status, 200);
  const d = (await chamar("GET", "/api/publico/dados", null, adm)).corpo;
  const jg = d.jogos.find(j => j.data === data);
  assert.equal(d.participacoes.find(p => p.jogo_id === jg.id && p.capitao).jogador_id, id("Rafael"));
  assert.equal(d.lances.filter(l => l.jogo_id === jg.id && l.tempo === 2).length, 1);
});

test("placar ao vivo: duração do tempo, alarme (mais tempo, pausar) e aviso push de fim de tempo", async () => {
  const DB = criarD1();
  const env = { DB, ADMIN_CELULARES: "51 99999-0000", SEGREDO: "t", ASSETS: { fetch: () => new Response("") } };
  const chamar = async (m, c, d, ck = "") => {
    const r = await worker.fetch(new Request("http://x" + c, { method: m, headers: { "content-type": "application/json", cookie: ck }, body: d ? JSON.stringify(d) : undefined }), env, { waitUntil() {} });
    const sc = r.headers.get("set-cookie"); return { status: r.status, corpo: await r.json().catch(() => null), cookie: sc ? sc.split(";")[0] : null };
  };
  const livres = (await chamar("POST", "/api/auth/celular", { celular: "51999990000" })).corpo.jogadores;
  await chamar("POST", "/api/auth/vincular", { celular: "51999990000", jogador_id: livres.find(j => j.nome === "Rafael").id });
  const adm = (await chamar("POST", "/api/auth/criar-pin", { celular: "51999990000", pin: "1234" })).cookie;
  const data = "2030-03-02", U = "/api/admin/placar/" + data, R = acao => chamar("POST", U + "/relogio", acao, adm);
  await chamar("PUT", "/api/admin/jogos/" + data, { status: "escalado", azul: [{ nome: "Rafael" }], verde: [{ nome: "Yuri" }] }, adm);
  let r = await chamar("GET", U, null, adm);
  assert.equal(r.corpo.jogo.tempo_min, 20); assert.equal(r.corpo.jogo.aviso, 1200);
  // duração só deste jogo
  r = await R({ acao: "duracao", minutos: 15 });
  assert.equal(r.corpo.jogo.tempo_min, 15); assert.equal(r.corpo.jogo.aviso, 900);
  assert.equal((await R({ acao: "duracao", minutos: 0 })).status, 400);
  await R({ acao: "iniciar" });
  // simula 16 minutos rodando
  const atras = s => new Date(Date.now() - s * 1000).toISOString();
  await DB.prepare("UPDATE jogos SET vivo_inicio = ? WHERE data = ?").bind(atras(960), data).run();
  r = await chamar("GET", U, null, adm);
  assert.ok(r.corpo.jogo.segundos >= r.corpo.jogo.aviso, "alarme tocando");
  // aviso push pelo cron (uma vez só)
  await DB.prepare("UPDATE config SET valor = '1' WHERE chave = 'modulo_notificacoes'").run();
  const cron = async () => { const p = []; await worker.scheduled({}, env, { waitUntil: x => p.push(x) }); await Promise.all(p); };
  await cron(); await cron();
  assert.equal((await DB.prepare("SELECT COUNT(*) n FROM notif_enviadas WHERE chave LIKE 'fim-tempo:%'").first()).n, 1);
  // mais tempo: alarme volta em +5 min
  r = await R({ acao: "mais_tempo" });
  assert.ok(r.corpo.jogo.aviso >= 960 + 300 && r.corpo.jogo.aviso < 960 + 310);
  // pausar depois do fim do tempo desliga o alarme deste tempo
  await DB.prepare("UPDATE jogos SET vivo_inicio = ? WHERE data = ?").bind(atras(1300), data).run();
  await cron();
  r = await R({ acao: "pausar" });
  assert.equal(r.corpo.jogo.aviso, -1);
  await R({ acao: "iniciar" }); await cron();
  assert.equal((await DB.prepare("SELECT COUNT(*) n FROM notif_enviadas WHERE chave LIKE 'fim-tempo:%'").first()).n, 2, "só o aviso do mais tempo");
  // 2º tempo volta a ter alarme pela duração do jogo
  await R({ acao: "fim_tempo" });
  r = await R({ acao: "iniciar_2t" });
  assert.equal(r.corpo.jogo.aviso, 900); assert.equal(r.corpo.jogo.etapa, "2T");
});

test("fim do tempo: aviso já vem ligado para quem marca o placar e respeita quem desligou", async () => {
  const DB = criarD1();
  const env = { DB, ADMIN_CELULARES: "51 99999-0000", SEGREDO: "t", ASSETS: { fetch: () => new Response("") } };
  const chamar = async (m, c, d, ck = "") => {
    const r = await worker.fetch(new Request("http://x" + c, { method: m, headers: { "content-type": "application/json", cookie: ck }, body: d ? JSON.stringify(d) : undefined }), env, { waitUntil() {} });
    const sc = r.headers.get("set-cookie"); return { status: r.status, corpo: await r.json().catch(() => null), cookie: sc ? sc.split(";")[0] : null };
  };
  const id = async n => (await DB.prepare("SELECT id FROM jogadores WHERE nome = ?").bind(n).first()).id;
  const rafael = await id("Rafael"), yuri = await id("Yuri");
  await chamar("POST", "/api/auth/celular", { celular: "51999990000" });
  await chamar("POST", "/api/auth/vincular", { celular: "51999990000", jogador_id: rafael });
  const adm = (await chamar("POST", "/api/auth/criar-pin", { celular: "51999990000", pin: "1234" })).cookie;
  await DB.prepare("INSERT INTO acessos (jogador_id, papel, status) VALUES (?, 'jogador', 'aprovado')").bind(yuri).run();
  await DB.prepare("UPDATE config SET valor = '1' WHERE chave = 'modulo_notificacoes'").run();
  for (const j of [rafael, yuri]) await DB.prepare("INSERT INTO push_inscricoes (jogador_id, endpoint, p256dh, auth, criado_em) VALUES (?, ?, 'x', 'x', '2030-01-01')").bind(j, "https://push.exemplo/" + j).run();
  const ligado = async () => (await chamar("GET", "/api/push/prefs", null, adm)).corpo.tipos.find(t => t.k === "fim_tempo").on;
  assert.equal(await ligado(), true);
  const data = "2030-03-02", U = "/api/admin/placar/" + data;
  await chamar("PUT", "/api/admin/jogos/" + data, { status: "escalado", azul: [{ nome: "Rafael" }], verde: [{ nome: "Yuri" }] }, adm);
  await chamar("POST", U + "/relogio", { acao: "iniciar" }, adm);
  // guarda quem recebeu o aviso, sem depender do envio
  await DB.prepare("CREATE TABLE visto (jogador_id INTEGER)").run();
  await DB.prepare("CREATE TRIGGER t AFTER INSERT ON notif_fila WHEN NEW.mensagem LIKE '%fim_tempo%' AND NEW.tentativas = 0 BEGIN INSERT INTO visto SELECT jogador_id FROM push_inscricoes WHERE id = NEW.inscricao_id; END").run();
  const passar = async s => { await DB.prepare("UPDATE jogos SET vivo_inicio = ? WHERE data = ?").bind(new Date(Date.now() - s * 1000).toISOString(), data).run();
    const p = []; await worker.scheduled({}, env, { waitUntil: x => p.push(x) }); await Promise.all(p);
    return (await DB.prepare("SELECT jogador_id FROM visto").all()).results.map(x => x.jogador_id); };
  assert.deepEqual(await passar(1210), [rafael], "só quem marca o placar");
  await chamar("PUT", "/api/push/prefs", { fim_tempo: false }, adm);
  assert.equal(await ligado(), false);
  await chamar("POST", U + "/relogio", { acao: "mais_tempo" }, adm);
  assert.deepEqual(await passar(1600), [rafael], "quem desligou não recebe de novo");
});
