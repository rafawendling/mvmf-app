// Testes da API:  node --test test/
import test from "node:test";
import assert from "node:assert/strict";
import worker, { normalizarCelular } from "../src/index.js";
import { criarD1 } from "./d1-local.mjs";

function ambiente() {
  const DB = criarD1();
  const env = { DB, ADMIN_CELULARES: "51 99999-0000", SEGREDO: "teste", ASSETS: { fetch: () => new Response("estático") } };
  let cookie = "";
  const chamar = async (metodo, caminho, dados, ck = cookie) => {
    const r = await worker.fetch(new Request("https://mvmf.test" + caminho, {
      method: metodo, headers: { "content-type": "application/json", cookie: ck }, body: dados ? JSON.stringify(dados) : undefined,
    }), env);
    const sc = r.headers.get("set-cookie");
    const corpo = await r.json();
    return { status: r.status, corpo, cookie: sc ? sc.split(";")[0] : null };
  };
  return { env, DB, chamar, setCookie: c => (cookie = c) };
}

test("normaliza celular", () => {
  assert.equal(normalizarCelular("(51) 99999-8888"), "51999998888");
  assert.equal(normalizarCelular("+55 51 99999-8888"), "51999998888");
  assert.equal(normalizarCelular("051 3333-4444"), "5133334444");
  assert.equal(normalizarCelular("9999"), null);
});

test("dados públicos trazem os jogos importados", async () => {
  const { chamar } = ambiente();
  const r = await chamar("GET", "/api/publico/dados");
  assert.equal(r.status, 200);
  assert.equal(r.corpo.jogadores.length, 43);
  assert.equal(r.corpo.jogos.length, 28);
  assert.equal(r.corpo.participacoes.length, 498);
  assert.equal(r.corpo.config.min_presenca, 0.3);
  assert.ok(!("celular" in r.corpo.jogadores[0]), "celular não pode ser público");
});

test("fluxo do administrador e do jogador", async () => {
  const { chamar, DB } = ambiente();
  // admin: celular ainda não vinculado
  let r = await chamar("POST", "/api/auth/celular", { celular: "51999990000" });
  assert.equal(r.corpo.etapa, "vincular");
  const rafael = r.corpo.jogadores.find(j => j.nome === "Rafael");
  r = await chamar("POST", "/api/auth/vincular", { celular: "51999990000", jogador_id: rafael.id });
  assert.equal(r.corpo.etapa, "criar_pin");
  r = await chamar("POST", "/api/auth/criar-pin", { celular: "51999990000", pin: "1234" });
  assert.equal(r.corpo.etapa, "ok");
  const ckAdm = r.cookie;
  r = await chamar("GET", "/api/eu", null, ckAdm);
  assert.equal(r.corpo.papel, "admin");

  // jogador comum sem celular cadastrado
  r = await chamar("POST", "/api/auth/celular", { celular: "51988887777" });
  assert.equal(r.status, 404);
  // admin cadastra celular do Jair
  const { corpo: { jogadores } } = await chamar("GET", "/api/admin/jogadores", null, ckAdm);
  const jair = jogadores.find(j => j.nome === "Jair");
  r = await chamar("PUT", "/api/admin/jogadores/" + jair.id, { ...jair, celular: "(51) 98888-7777" }, ckAdm);
  assert.equal(r.status, 200);
  // celular duplicado é recusado
  const yuri = jogadores.find(j => j.nome === "Yuri");
  r = await chamar("PUT", "/api/admin/jogadores/" + yuri.id, { ...yuri, celular: "51988887777" }, ckAdm);
  assert.equal(r.status, 409);

  // Jair cria PIN -> pendente
  r = await chamar("POST", "/api/auth/celular", { celular: "51988887777" });
  assert.equal(r.corpo.etapa, "criar_pin");
  r = await chamar("POST", "/api/auth/criar-pin", { celular: "51988887777", pin: "4321" });
  assert.equal(r.corpo.etapa, "aguardando");
  r = await chamar("POST", "/api/auth/entrar", { celular: "51988887777", pin: "4321" });
  assert.equal(r.corpo.etapa, "aguardando");
  assert.equal(r.cookie, null);
  // jogador não acessa área de admin
  r = await chamar("GET", "/api/admin/acessos", null, "");
  assert.equal(r.status, 401);

  // admin aprova
  r = await chamar("POST", `/api/admin/acessos/${jair.id}/aprovar`, null, ckAdm);
  assert.equal(r.status, 200);
  // PIN errado conta tentativas
  r = await chamar("POST", "/api/auth/entrar", { celular: "51988887777", pin: "0000" });
  assert.equal(r.status, 401);
  assert.match(r.corpo.erro, /Restam 4/);
  r = await chamar("POST", "/api/auth/entrar", { celular: "51988887777", pin: "4321" });
  assert.equal(r.corpo.etapa, "ok");
  const ckJair = r.cookie;
  r = await chamar("GET", "/api/eu", null, ckJair);
  assert.equal(r.corpo.nome, "Jair");
  assert.equal(r.corpo.papel, "jogador");
  r = await chamar("GET", "/api/admin/acessos", null, ckJair);
  assert.equal(r.status, 403);

  // resetar PIN derruba a sessão; novo PIN espera a aprovação de novo
  await chamar("POST", `/api/admin/acessos/${jair.id}/resetar`, null, ckAdm);
  r = await chamar("GET", "/api/eu", null, ckJair);
  assert.equal(r.corpo.id, null);
  r = await chamar("POST", "/api/auth/celular", { celular: "51988887777" });
  assert.equal(r.corpo.etapa, "criar_pin");
  r = await chamar("POST", "/api/auth/criar-pin", { celular: "51988887777", pin: "5555" });
  assert.equal(r.corpo.etapa, "aguardando");
  await chamar("POST", `/api/admin/acessos/${jair.id}/aprovar`, null, ckAdm);

  // trava após 5 erros
  for (let i = 0; i < 5; i++) r = await chamar("POST", "/api/auth/entrar", { celular: "51988887777", pin: "9999" });
  assert.match(r.corpo.erro, /travado/);
  r = await chamar("POST", "/api/auth/entrar", { celular: "51988887777", pin: "5555" });
  assert.equal(r.status, 429);

  // admin não se bloqueia
  r = await chamar("POST", `/api/admin/acessos/${rafael.id}/bloquear`, null, ckAdm);
  assert.equal(r.status, 400);
  const log = await chamar("GET", "/api/admin/log", null, ckAdm);
  assert.ok(log.corpo.log.length >= 5);
});

test("lançamento de jogo: escalação, finalização, jogador novo e exclusão", async () => {
  const { chamar } = ambiente();
  await chamar("POST", "/api/auth/celular", { celular: "51999990000" });
  const livres = (await chamar("POST", "/api/auth/celular", { celular: "51999990000" })).corpo.jogadores;
  await chamar("POST", "/api/auth/vincular", { celular: "51999990000", jogador_id: livres[0].id });
  const ck = (await chamar("POST", "/api/auth/criar-pin", { celular: "51999990000", pin: "1234" })).cookie;

  const jogo = {
    obs: "teste",
    azul: [{ nome: "Jair", gols: 2, camisa: 13 }, { nome: "Rodrigo", goleiro: true }],
    verde: [{ nome: "Gabriel", goleiro: true }, { nome: "Rafael", gols: 1 }, { nome: "Novato da Silva", gc: 1 }],
    novos: [{ nome: "Novato da Silva", tipo: "Convidado" }],
  };
  let r = await chamar("PUT", "/api/admin/jogos/2026-12-12", { ...jogo, status: "escalado" }, ck);
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.deepEqual([r.corpo.azul, r.corpo.verde], [3, 1]);
  r = await chamar("GET", "/api/admin/jogos/2026-12-12", null, ck);
  assert.equal(r.corpo.jogo.status, "escalado");
  assert.equal(r.corpo.jogo.azul[0].nome, "Rodrigo", "goleiro vem primeiro");
  assert.equal(r.corpo.jogo.verde.length, 3);
  // finaliza
  r = await chamar("PUT", "/api/admin/jogos/2026-12-12", { ...jogo, status: "finalizado" }, ck);
  const pub = (await chamar("GET", "/api/publico/dados")).corpo;
  assert.equal(pub.jogos.length, 29);
  assert.equal(pub.jogadores.find(j => j.nome === "Novato da Silva").tipo, "Convidado");
  assert.equal(pub.participacoes.filter(p => p.jogo_id === pub.jogos.at(-1).id).length, 5);
  // duplicado e desconhecido recusados
  r = await chamar("PUT", "/api/admin/jogos/2026-12-12", { azul: [{ nome: "Jair" }], verde: [{ nome: "jair" }] }, ck);
  assert.equal(r.status, 400);
  r = await chamar("PUT", "/api/admin/jogos/2026-12-12", { azul: [{ nome: "Fulano" }], verde: [{ nome: "Jair" }] }, ck);
  assert.match(r.corpo.erro, /não está cadastrado/);
  // exclusão
  r = await chamar("DELETE", "/api/admin/jogos/2026-12-12", null, ck);
  assert.equal((await chamar("GET", "/api/publico/dados")).corpo.jogos.length, 28);
  // regras e config
  r = await chamar("GET", "/api/admin/regras", null, ck);
  assert.deepEqual(r.corpo.regras[0].nomes, ["Jair Misael", "Darci"]);
  const ids = (await chamar("GET", "/api/admin/jogadores", null, ck)).corpo.jogadores.slice(0, 3).map(j => j.id);
  r = await chamar("POST", "/api/admin/regras", { regra: "grupo_espalhado", jogadores: ids.slice(0, 2) }, ck);
  assert.equal(r.status, 400, "grupo precisa de 3");
  r = await chamar("POST", "/api/admin/regras", { regra: "grupo_espalhado", jogadores: ids }, ck);
  assert.equal(r.status, 200);
  r = await chamar("POST", "/api/admin/regras", { regra: "pref_azul", jogadores: [ids[0]] }, ck);
  assert.equal(r.status, 200);
  r = await chamar("GET", "/api/admin/sorteio?data=2026-12-19", null, ck);
  const grupo = r.corpo.regras.find(x => x.regra === "grupo_espalhado");
  assert.deepEqual(grupo.ids, ids);
  assert.equal(r.corpo.regras.find(x => x.regra === "pref_azul").b, null);
  // pé preferencial
  r = await chamar("PUT", `/api/admin/jogadores/${ids[0]}/pe`, { pe: "Canhoto" }, ck);
  assert.equal(r.status, 200);
  r = await chamar("PUT", `/api/admin/jogadores/${ids[0]}/pe`, { pe: "Esquerdo" }, ck);
  assert.equal(r.status, 400);
  r = await chamar("GET", "/api/admin/sorteio?data=2026-12-19", null, ck);
  assert.equal(r.corpo.jogadores.find(j => j.id === ids[0]).pe, "Canhoto");
  r = await chamar("PUT", "/api/admin/config", { min_presenca: "0.25" }, ck);
  assert.equal((await chamar("GET", "/api/publico/dados")).corpo.config.min_presenca, 0.25);
});

test("notas do administrador, dados do sorteio e titulares salvos", async () => {
  const { chamar } = ambiente();
  const livres = (await chamar("POST", "/api/auth/celular", { celular: "51999990000" })).corpo.jogadores;
  await chamar("POST", "/api/auth/vincular", { celular: "51999990000", jogador_id: livres[0].id });
  const ck = (await chamar("POST", "/api/auth/criar-pin", { celular: "51999990000", pin: "1234" })).cookie;
  const { corpo: { jogadores } } = await chamar("GET", "/api/admin/jogadores", null, ck);
  const jair = jogadores.find(j => j.nome === "Jair"), yuri = jogadores.find(j => j.nome === "Yuri");
  let r = await chamar("PUT", "/api/admin/notas", { notas: [{ id: jair.id, nota: "4,5" }, { id: yuri.id, nota: 3 }] }, ck);
  assert.equal(r.status, 200);
  r = await chamar("PUT", "/api/admin/notas", { notas: [{ id: jair.id, nota: 7 }] }, ck);
  assert.equal(r.status, 400);
  r = await chamar("GET", "/api/admin/sorteio?data=2026-12-12", null, ck);
  assert.equal(r.corpo.jogadores.find(j => j.id === jair.id).nota_ajuste, 4.5);
  assert.equal(r.corpo.anterior.length, 18, "jogo de 05/12 é o anterior");
  assert.equal(r.corpo.config.jogadores_linha, 6);
  assert.equal(r.corpo.regras.length, 1);
  // notas não aparecem nos dados públicos
  const pub = (await chamar("GET", "/api/publico/dados")).corpo;
  assert.ok(!("nota_ajuste" in pub.jogadores[0]));
  // titular é guardado na escalação
  await chamar("PUT", "/api/admin/jogos/2026-12-12", { status: "escalado",
    azul: [{ nome: "Rodrigo", goleiro: true, titular: true }, { nome: "Jair", titular: true }, { nome: "Lucas", titular: false }],
    verde: [{ nome: "Marcos", goleiro: true, titular: true }, { nome: "Yuri", titular: true }] }, ck);
  r = await chamar("GET", "/api/admin/jogos/2026-12-12", null, ck);
  assert.equal(r.corpo.jogo.azul.find(x => x.nome === "Lucas").titular, 0);
  const pub2 = (await chamar("GET", "/api/publico/dados")).corpo;
  assert.equal(pub2.jogos.at(-1).status, "escalado");
  assert.ok(pub2.participacoes.some(p => p.titular === 0));
});

test("cards: só admin, cada um vê só o seu, todos veem todos", async () => {
  const { chamar } = ambiente();
  let r = await chamar("POST", "/api/auth/celular", { celular: "51999990000" });
  await chamar("POST", "/api/auth/vincular", { celular: "51999990000", jogador_id: r.corpo.jogadores.find(j => j.nome === "Rafael").id });
  const ckAdm = (await chamar("POST", "/api/auth/criar-pin", { celular: "51999990000", pin: "1234" })).cookie;
  const { corpo: { jogadores } } = await chamar("GET", "/api/admin/jogadores", null, ckAdm);
  const jair = jogadores.find(j => j.nome === "Jair");
  await chamar("PUT", "/api/admin/jogadores/" + jair.id, { ...jair, celular: "51988887777" }, ckAdm);
  await chamar("POST", "/api/auth/celular", { celular: "51988887777" });
  await chamar("POST", "/api/auth/criar-pin", { celular: "51988887777", pin: "4321" });
  await chamar("POST", `/api/admin/acessos/${jair.id}/aprovar`, null, ckAdm);
  const ckJair = (await chamar("POST", "/api/auth/entrar", { celular: "51988887777", pin: "4321" })).cookie;
  const ver = ck => chamar("GET", "/api/cards", null, ck).then(x => x.corpo);
  await chamar("PUT", "/api/admin/config", { cards_publicos: "0" }, ckAdm);
  assert.equal((await ver(ckJair)).cards, undefined);
  assert.ok((await ver(ckAdm)).cards.length > 5);
  await chamar("PUT", "/api/admin/config", { cards_publicos: "2" }, ckAdm);
  let d = await ver(ckJair);
  assert.equal(d.modo, "meu");
  const completos = d.cards.filter(c => !c.soCraque);
  assert.deepEqual(completos.map(c => c.nome), ["Jair"]);
  // os outros que aparecem são só craques, sem nota, faixa, atributos nem rodadas
  for (const c of d.cards.filter(c => c.soCraque)) {
    assert.equal(c.overall, null); assert.equal(c.faixa, null); assert.equal(c.atributos, null); assert.deepEqual(c.rodadas, []);
    assert.ok(d.craques.some(x => x.jogador_id === c.id));
  }
  assert.equal((await ver("")).cards, undefined);           // sem login não vê
  assert.equal((await ver(ckAdm)).modo, "todos");            // admin vê todos
  await chamar("PUT", "/api/admin/config", { cards_publicos: "1" }, ckAdm);
  d = await ver(ckJair);
  assert.equal(d.modo, "todos"); assert.ok(d.cards.filter(c => !c.soCraque).length > 5);
});
