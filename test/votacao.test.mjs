// Votação depois do jogo, atributos, nota geral, fotos e cards
import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";
import { criarD1 } from "./d1-local.mjs";
import { calcularNotas, craquesDasRodadas, mediaVotos, para99, faixaDe } from "../src/nota.js";

function ambiente() {
  const DB = criarD1();
  const env = { DB, ADMIN_CELULARES: "51 99999-0000", SEGREDO: "teste", ASSETS: { fetch: () => new Response("estático") } };
  const chamar = async (metodo, caminho, dados, ck = "") => {
    const r = await worker.fetch(new Request("https://mvmf.test" + caminho, {
      method: metodo, headers: { "content-type": "application/json", cookie: ck }, body: dados ? JSON.stringify(dados) : undefined,
    }), env);
    const sc = r.headers.get("set-cookie");
    const tipo = r.headers.get("content-type") || "";
    const corpo = tipo.includes("json") ? await r.json() : await r.arrayBuffer();
    return { status: r.status, corpo, cookie: sc ? sc.split(";")[0] : null, tipo };
  };
  return { env, DB, chamar };
}
async function entrarAdmin(chamar) {
  const livres = (await chamar("POST", "/api/auth/celular", { celular: "51999990000" })).corpo.jogadores;
  await chamar("POST", "/api/auth/vincular", { celular: "51999990000", jogador_id: livres.find(j => j.nome === "Rafael").id });
  return (await chamar("POST", "/api/auth/criar-pin", { celular: "51999990000", pin: "1234" })).cookie;
}
async function entrarJogador(chamar, ckAdm, nome, cel) {
  const { jogadores } = (await chamar("GET", "/api/admin/jogadores", null, ckAdm)).corpo;
  const j = jogadores.find(x => x.nome === nome);
  await chamar("PUT", "/api/admin/jogadores/" + j.id, { ...j, celular: cel }, ckAdm);
  await chamar("POST", "/api/auth/criar-pin", { celular: cel, pin: "1111" });
  await chamar("POST", `/api/admin/acessos/${j.id}/aprovar`, null, ckAdm);
  return { id: j.id, ck: (await chamar("POST", "/api/auth/entrar", { celular: cel, pin: "1111" })).cookie };
}

test("cálculo: média com descarte, escala e faixas", () => {
  assert.equal(mediaVotos([1, 3, 3, 3, 5], { descartar_extremos: 1, descartar_extremos_min: 5 }), 3);
  assert.equal(mediaVotos([1, 5], { descartar_extremos: 1, descartar_extremos_min: 5 }), 3);
  assert.equal(para99(1), 40); assert.equal(para99(5), 99);
  assert.equal(faixaDe(64, {}), "padrao"); assert.equal(faixaDe(90, {}), "destaque");
  const f = { cards_faixas: 1 };
  assert.equal(faixaDe(64, f), "bronze"); assert.equal(faixaDe(65, f), "prata"); assert.equal(faixaDe(80, f), "ouro"); assert.equal(faixaDe(90, f), "destaque");
  // sem votos e sem jogos: usa a nota inicial do administrador
  const r = calcularNotas({ jogadores: [{ id: 1, nome: "A", pos_principal: "Atacante", nota_ajuste: 3 }], jogos: [], participacoes: [], votos: [], atributos: [], config: {} });
  assert.equal(r.jogadores[0].overall, 70);
  // variação máxima por rodada
  const jogos = [{ id: 1, data: "2026-01-01" }, { id: 2, data: "2026-01-08" }];
  const ps = [1, 2].flatMap(g => [{ jogo_id: g, jogador_id: 1, time: "Azul", gols: 5 }, { jogo_id: g, jogador_id: 2, time: "Verde", gols: 0 }]);
  const votos = [{ jogo_id: 2, avaliado_id: 1, nota: 5 }, { jogo_id: 2, avaliado_id: 1, nota: 5 }, { jogo_id: 2, avaliado_id: 1, nota: 5 }];
  const n = calcularNotas({ jogadores: [{ id: 1, pos_principal: "Atacante", nota_ajuste: 1 }, { id: 2, pos_principal: "Defesa", nota_ajuste: 1 }], jogos, participacoes: ps, votos, atributos: [], config: { variacao_max_rodada: 3 } });
  const s = n.jogadores[0].serie;
  assert.equal(s.length, 2);
  assert.ok(s[1].overall - s[0].overall <= 3, "subiu no máximo 3 pontos");
  assert.equal(n.craque.jogador_id, 1);
  // craques acumulados, com empate
  const cq = craquesDasRodadas({ jogos, participacoes: ps, config: {}, votos: [
    ...[5, 5, 4].map(nota => ({ jogo_id: 1, avaliado_id: 1, nota })), ...[5, 4, 5].map(nota => ({ jogo_id: 1, avaliado_id: 2, nota })),
    ...[4, 4, 4].map(nota => ({ jogo_id: 2, avaliado_id: 1, nota })), ...[3, 3, 3].map(nota => ({ jogo_id: 2, avaliado_id: 2, nota })) ] });
  assert.deepEqual(cq.map(c => [c.jogo_id, c.jogador_id]), [[1, 1], [1, 2], [2, 1]]);
  assert.equal(cq[2].placar, "5×0"); assert.equal(cq[2].time, "Azul"); assert.equal(cq[2].gols, 5);
  // menos votos que o mínimo: a rodada não conta
  const n2 = calcularNotas({ jogadores: [{ id: 1, pos_principal: "Atacante" }, { id: 2, pos_principal: "Defesa" }], jogos, participacoes: ps, votos: votos.slice(0, 2), atributos: [], config: { votos_min: 3 } });
  assert.equal(n2.jogadores[0].rodadas.length, 0);
});

test("votação depois do jogo, atributos, cards e fotos", async () => {
  const { chamar, DB } = ambiente();
  const ckAdm = await entrarAdmin(chamar);
  const jair = await entrarJogador(chamar, ckAdm, "Jair", "51988887777");
  const diego = await entrarJogador(chamar, ckAdm, "Diego", "51977776666");
  const hoje = new Date().toISOString().slice(0, 10);
  await chamar("PUT", "/api/admin/config", { votos_min: 1 }, ckAdm); // poucos votantes no teste
  const jogo = { azul: [{ nome: "Jair", gols: 2 }, { nome: "Rodrigo", goleiro: true }, { nome: "Marcos" }], verde: [{ nome: "Diego", gols: 1 }, { nome: "Gabriel", goleiro: true }] };

  // escalado: ainda sem votação
  await chamar("PUT", "/api/admin/jogos/" + hoje, { ...jogo, status: "escalado" }, ckAdm);
  let r = await chamar("GET", "/api/votacao", null, jair.ck);
  assert.equal(r.corpo.jogos.length, 0);
  // finalizado: abre sozinha
  await chamar("PUT", "/api/admin/jogos/" + hoje, { ...jogo, status: "finalizado" }, ckAdm);
  r = await chamar("GET", "/api/votacao", null, jair.ck);
  assert.equal(r.corpo.podeVotar, true);
  assert.equal(r.corpo.jogos.length, 1);
  const jg = r.corpo.jogos[0];
  assert.ok(!jg.jogadores.some(p => p.id === jair.id), "não aparece para votar em si");
  const marcos = jg.jogadores.find(p => p.nome === "Marcos");

  // regras
  r = await chamar("PUT", `/api/votacao/jogo/${jg.id}`, { notas: [{ id: jair.id, nota: 5 }] }, jair.ck);
  assert.equal(r.status, 400, "não vota em si");
  r = await chamar("PUT", `/api/votacao/jogo/${jg.id}`, { notas: [{ id: marcos.id, nota: 7 }] }, jair.ck);
  assert.equal(r.status, 400, "nota fora de 1 a 5");
  const yuri = (await chamar("GET", "/api/admin/jogadores", null, ckAdm)).corpo.jogadores.find(j => j.nome === "Yuri");
  r = await chamar("PUT", `/api/votacao/jogo/${jg.id}`, { notas: [{ id: yuri.id, nota: 3 }] }, jair.ck);
  assert.equal(r.status, 400, "só em quem jogou");
  const ckYuri = (await entrarJogador(chamar, ckAdm, "Yuri", "51966665555")).ck;
  r = await chamar("PUT", `/api/votacao/jogo/${jg.id}`, { notas: [{ id: marcos.id, nota: 3 }] }, ckYuri);
  assert.equal(r.status, 403, "só vota quem jogou");

  // votos válidos; o envio é definitivo (não dá para mandar de novo)
  r = await chamar("PUT", `/api/votacao/jogo/${jg.id}`, { notas: [] }, jair.ck);
  assert.equal(r.status, 400, "envio vazio");
  r = await chamar("PUT", `/api/votacao/jogo/${jg.id}`, { notas: jg.jogadores.map(p => ({ id: p.id, nota: 4 })) }, jair.ck);
  assert.equal(r.status, 200);
  r = await chamar("PUT", `/api/votacao/jogo/${jg.id}`, { notas: jg.jogadores.map(p => ({ id: p.id, nota: 5 })) }, jair.ck);
  assert.equal(r.status, 400, "já enviou");
  assert.ok((await chamar("GET", "/api/votacao", null, jair.ck)).corpo.jogos[0].enviado);
  const qtd = (await DB.prepare("SELECT COUNT(*) AS n FROM votos").first()).n;
  assert.equal(qtd, jg.jogadores.length);
  await chamar("PUT", `/api/votacao/jogo/${jg.id}`, { notas: [{ id: jair.id, nota: 2 }, { id: marcos.id, nota: 5 }] }, diego.ck);

  // admin acompanha
  r = await chamar("GET", "/api/admin/votacoes", null, ckAdm);
  const v = r.corpo.jogos[0];
  assert.equal(v.situacao, "aberta");
  assert.equal(v.votaram, 2);
  assert.ok(Array.isArray(v.faltam));

  // cards: privados até publicar
  r = await chamar("GET", "/api/cards", null, jair.ck);
  assert.equal(r.corpo.publico, false);
  r = await chamar("GET", "/api/cards", null, ckAdm);
  assert.ok(r.corpo.cards.length > 15);
  assert.ok(r.corpo.cards.every(c => c.tipo === "Fixo"), "só fixos têm card por padrão");
  // convidado frequente marcado ganha card
  const idMarcos = (await chamar("GET", "/api/admin/jogadores", null, ckAdm)).corpo.jogadores.find(j => j.nome === "Marcos").id;
  await chamar("PUT", `/api/admin/jogadores/${idMarcos}/card`, { card: 1 }, ckAdm);
  r = await chamar("GET", "/api/cards", null, ckAdm);
  let cMarcos = r.corpo.cards.find(c => c.nome === "Marcos");
  assert.equal(cMarcos.rodadas.filter(x => x.data === hoje).length, 0, "votação aberta não entra na nota");

  // encerra: votos entram
  await chamar("POST", `/api/admin/votacoes/${jg.id}/encerrar`, null, ckAdm);
  r = await chamar("PUT", `/api/votacao/jogo/${jg.id}`, { notas: [{ id: marcos.id, nota: 1 }] }, jair.ck);
  assert.equal(r.status, 400, "encerrada");
  await chamar("PUT", "/api/admin/config", { cards_publicos: 1 }, ckAdm);
  r = await chamar("GET", "/api/cards", null, "");
  assert.equal(r.corpo.publico, false, "visitante sem a permissão de cards");
  r = await chamar("GET", "/api/cards", null, jair.ck);
  assert.equal(r.corpo.publico, true);
  cMarcos = r.corpo.cards.find(c => c.nome === "Marcos");
  assert.equal(cMarcos.rodadas.at(-1).media, 4.5, "4 do Jair (primeiro envio vale) e 5 do Diego");
  assert.ok(!("partes" in cMarcos), "detalhe da nota só para o admin");
  assert.equal(r.corpo.craque, null, "craque exige 3 votos");
  assert.deepEqual((await chamar("GET", "/api/publico/dados")).corpo.craques, []);

  // ciclo de atributos
  r = await chamar("POST", "/api/admin/ciclos", { fim: "2020-01-01T00:00:00Z" }, ckAdm);
  assert.equal(r.status, 400, "prazo no passado");
  r = await chamar("POST", "/api/admin/ciclos", { semPrazo: true }, ckAdm);
  assert.equal(r.status, 200);
  assert.ok(r.corpo.fim.startsWith("9999"));
  const fimNovo = new Date(Date.now() + 3 * 86400000).toISOString();
  const idCiclo = (await chamar("GET", "/api/admin/votacoes", null, ckAdm)).corpo.ciclos[0].id;
  r = await chamar("POST", `/api/admin/ciclos/${idCiclo}/prazo`, { fim: fimNovo }, ckAdm);
  assert.equal(r.corpo.fim, fimNovo);
  r = await chamar("POST", "/api/admin/ciclos", null, ckAdm);
  assert.equal(r.status, 409);
  r = await chamar("GET", "/api/votacao", null, jair.ck);
  assert.ok(r.corpo.ciclo.jogadores.every(j => j.tipo === "Fixo" || j.nome === "Marcos"), "avaliação só de quem tem card");
  const alvo = r.corpo.ciclo.jogadores.find(j => j.nome === "Rodrigo");
  assert.deepEqual(alvo.atributos.map(a => a[0]), ["REF", "ELA", "POS", "SAI", "REP", "PES"], "goleiro tem atributos de goleiro");
  r = await chamar("PUT", `/api/votacao/atributos/${alvo.id}`, { notas: { FIN: 3 } }, jair.ck);
  assert.equal(r.status, 400, "atributo de linha em goleiro");
  r = await chamar("PUT", `/api/votacao/atributos/${alvo.id}`, { notas: { REF: 5, ELA: 4, POS: 4, SAI: 3, REP: 3, PES: 2 } }, jair.ck);
  assert.equal(r.status, 200);
  r = await chamar("PUT", `/api/votacao/atributos/${jair.id}`, { notas: { FIN: 5 } }, jair.ck);
  assert.equal(r.status, 400, "não avalia a si mesmo");
  const ciclo = (await chamar("GET", "/api/admin/votacoes", null, ckAdm)).corpo.ciclos[0];
  assert.equal(ciclo.votantes, 1);
  await chamar("POST", `/api/admin/ciclos/${ciclo.id}/encerrar`, null, ckAdm);
  r = await chamar("GET", "/api/cards", null, ckAdm);
  const cRod = r.corpo.cards.find(c => c.nome === "Rodrigo");
  assert.equal(cRod.atributos.REF, 99);
  assert.ok(cRod.partes.atributos > 0);

  // reabrir: mantém as notas, cards ficam com o resultado do encerramento até encerrar de novo
  r = await chamar("POST", `/api/admin/ciclos/${ciclo.id}/reabrir`, { semPrazo: true }, ckAdm);
  assert.equal(r.status, 200);
  r = await chamar("POST", `/api/admin/ciclos/${ciclo.id}/reabrir`, { semPrazo: true }, ckAdm);
  assert.equal(r.status, 409, "já está aberta");
  r = await chamar("GET", "/api/votacao", null, jair.ck);
  assert.equal(r.corpo.ciclo.jogadores.find(j => j.id === alvo.id).minhas.REF, 5, "notas antigas continuam");
  await chamar("PUT", `/api/votacao/atributos/${alvo.id}`, { notas: { REF: 1, ELA: 4, POS: 4, SAI: 3, REP: 3, PES: 2 } }, jair.ck);
  r = await chamar("GET", "/api/cards", null, ckAdm);
  assert.equal(r.corpo.cards.find(c => c.nome === "Rodrigo").atributos.REF, 99, "reaberta: vale o resultado anterior");
  await chamar("POST", `/api/admin/ciclos/${ciclo.id}/encerrar`, null, ckAdm);
  r = await chamar("GET", "/api/cards", null, ckAdm);
  assert.equal(r.corpo.cards.find(c => c.nome === "Rodrigo").atributos.REF, 40, "encerrada de novo: vale a nota nova");

  // sorteio usa a nota geral
  r = await chamar("GET", "/api/admin/sorteio?data=2026-12-19", null, ckAdm);
  const s = r.corpo.jogadores.find(j => j.nome === "Rodrigo");
  assert.ok(s.nota_sorteio >= 1 && s.nota_sorteio <= 5);

  // fotos
  const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
  r = await chamar("PUT", `/api/admin/fotos/${jair.id}`, { dados: png }, ckAdm);
  assert.equal(r.status, 200);
  r = await chamar("GET", r.corpo.foto);
  assert.equal(r.status, 200);
  assert.equal(r.tipo, "image/png");
  r = await chamar("PUT", `/api/admin/fotos/${jair.id}`, { dados: "data:text/html;base64,AAAA" }, ckAdm);
  assert.equal(r.status, 400);
  r = await chamar("PUT", `/api/admin/fotos/${jair.id}`, { dados: png }, jair.ck);
  assert.equal(r.status, 403);
});

test("atributos pesam conforme a posição", () => {
  const atr = (id, notas) => Object.entries(notas).flatMap(([a, n]) => [n, n, n].map(nota => ({ avaliado_id: id, atributo: a, nota })));
  const notas = { FIN: 5, PAS: 5, DRI: 5, DEF: 1, VEL: 3, FIS: 3 };
  const jogadores = [{ id: 1, pos_principal: "Atacante" }, { id: 2, pos_principal: "Defesa" }];
  const base = { jogadores, jogos: [], participacoes: [], votos: [], atributos: [...atr(1, notas), ...atr(2, notas)] };
  const r = calcularNotas({ ...base, config: {} });
  const ata = r.jogadores.find(x => x.id === 1).overall, def = r.jogadores.find(x => x.id === 2).overall;
  assert.ok(ata > def + 10, `atacante ${ata} × defensor ${def}`);
  const igual = calcularNotas({ ...base, config: { atributos_por_posicao: 0 } });
  assert.equal(igual.jogadores[0].overall, igual.jogadores[1].overall);
});

test("pesos configuráveis: números do ano e atributos por posição", () => {
  const jogos = [1, 2, 3, 4].map(i => ({ id: i, data: `2026-01-0${i}` }));
  // jogador 1 só ganha; jogador 2 faz muitos gols e só perde
  const ps = jogos.flatMap(g => [{ jogo_id: g.id, jogador_id: 1, time: "Azul", gols: 0 }, { jogo_id: g.id, jogador_id: 3, time: "Azul", gols: 3 },
    { jogo_id: g.id, jogador_id: 2, time: "Verde", gols: 2 }]);
  const jogadores = [1, 2, 3].map(id => ({ id, pos_principal: "Atacante" }));
  const nota = (cfg, id) => calcularNotas({ jogadores, jogos, participacoes: ps, votos: [], atributos: [], config: { variacao_max_rodada: 0, ...cfg } }).jogadores.find(x => x.id === id).overall;
  assert.ok(nota({ num_peso_aproveitamento: 1, num_peso_gols: 0 }, 1) > nota({ num_peso_aproveitamento: 1, num_peso_gols: 0 }, 2));
  assert.ok(nota({ num_peso_aproveitamento: 0, num_peso_gols: 1 }, 2) > nota({ num_peso_aproveitamento: 0, num_peso_gols: 1 }, 1));
  // peso de atributo vindo da configuração
  const atr = [5, 5, 5].flatMap(n => [{ avaliado_id: 1, atributo: "FIN", nota: 5 }, { avaliado_id: 1, atributo: "DEF", nota: 1 }]);
  const so = cfg => calcularNotas({ jogadores: [{ id: 1, pos_principal: "Atacante" }], jogos: [], participacoes: [], votos: [], atributos: atr, config: cfg }).jogadores[0].overall;
  assert.ok(so({ pp_ata_DEF: 10, pp_ata_FIN: 0 }) < so({}), "DEF pesando mais derruba a nota");
});

test("perfis de acesso: permissões por perfil e perfil visitante", async () => {
  const { chamar } = ambiente();
  const ckAdm = await entrarAdmin(chamar);
  const jair = await entrarJogador(chamar, ckAdm, "Jair", "51988887777");
  let r = await chamar("GET", "/api/eu", null, jair.ck);
  assert.equal(r.corpo.perfil, "Jogador");
  assert.ok(r.corpo.perms.includes("votar") && !r.corpo.perms.includes("sorteio"));
  assert.equal((await chamar("GET", "/api/admin/sorteio", null, jair.ck)).status, 403);
  // vira organizador: pode sortear, mas não mexe em configurações
  const { perfis } = (await chamar("GET", "/api/admin/perfis", null, ckAdm)).corpo;
  const org = perfis.find(p => p.sistema === "organizador");
  assert.equal((await chamar("PUT", `/api/admin/acessos/${jair.id}/perfil`, { perfil_id: org.id }, ckAdm)).status, 200);
  assert.equal((await chamar("GET", "/api/admin/sorteio", null, jair.ck)).status, 200);
  assert.equal((await chamar("PUT", "/api/admin/config", { qtd_potes: 3 }, jair.ck)).status, 403);
  r = await chamar("GET", "/api/admin/jogadores", null, jair.ck);
  assert.equal(r.status, 200);
  assert.ok(r.corpo.jogadores.every(j => !("celular" in j)), "sem celular para quem não cuida do cadastro");
  // organizador só publica escalação se não puder lançar
  const visit = perfis.find(p => p.sistema === "visitante");
  // perfil criado: só placar
  assert.equal((await chamar("POST", "/api/admin/perfis", { nome: "Mesário", permissoes: ["placar_vivo", "estatisticas", "x"] }, ckAdm)).status, 200);
  const mes = (await chamar("GET", "/api/admin/perfis", null, ckAdm)).corpo.perfis.find(p => p.nome === "Mesário");
  assert.deepEqual(mes.permissoes, ["placar_vivo", "estatisticas"]);
  // visitante sem estatísticas: dados públicos pedem login
  assert.equal((await chamar("GET", "/api/publico/dados")).status, 200);
  await chamar("PUT", `/api/admin/perfis/${visit.id}`, { nome: "Visitante", permissoes: ["sorteio"] }, ckAdm);
  assert.equal((await chamar("GET", "/api/publico/dados")).status, 401);
  assert.deepEqual((await chamar("GET", "/api/eu")).corpo.perms, []);
  // admin não perde o próprio perfil; perfil do app não pode ser excluído
  const adm = (await chamar("GET", "/api/eu", null, ckAdm)).corpo;
  assert.equal((await chamar("PUT", `/api/admin/acessos/${adm.id}/perfil`, { perfil_id: org.id }, ckAdm)).status, 400);
  assert.equal((await chamar("DELETE", `/api/admin/perfis/${org.id}`, null, ckAdm)).status, 400);
  assert.equal((await chamar("DELETE", `/api/admin/perfis/${mes.id}`, null, ckAdm)).status, 200);
  // foto própria
  const foto = "data:image/jpeg;base64,/9j/4AAQSkZJRg==";
  assert.equal((await chamar("PUT", "/api/minha/foto", { dados: foto }, jair.ck)).status, 200);
});

import { paredoesDasRodadas } from "../src/nota.js";
test("paredão: goleiro com a maior nota da rodada", () => {
  const jogos = [{ id: 1, data: "2026-12-05" }];
  const participacoes = [{ jogo_id: 1, jogador_id: 1, time: "Azul", goleiro: 1 }, { jogo_id: 1, jogador_id: 2, time: "Verde", goleiro: 1 },
    { jogo_id: 1, jogador_id: 3, time: "Azul", goleiro: 0 }];
  const v = (id, ns) => ns.map(nota => ({ jogo_id: 1, avaliado_id: id, nota }));
  const votos = [...v(1, [4, 4, 4]), ...v(2, [3, 4, 3]), ...v(3, [5, 5, 5])];
  const r = paredoesDasRodadas({ jogos, participacoes, votos, config: {} });
  assert.deepEqual(r.map(x => x.jogador_id), [1], "o jogador de linha com nota maior não conta");
});


test("nota geral: números dos jogos só dos últimos 12 meses (não zera na virada do ano)", () => {
  const jogadores = [1, 2, 3, 4].map(id => ({ id, nome: "J" + id, tipo: "Fixo", pos_principal: "Atacante", ativo: 1 }));
  const jogos = [], participacoes = [];
  // 2025: o jogador 1 faz muitos gols; 2026-2027: o jogador 2 é quem faz
  const datas = ["2025-06-07", "2025-06-14", "2025-06-21", "2026-12-05", "2026-12-12", "2027-01-09", "2027-01-16"];
  datas.forEach((data, i) => {
    jogos.push({ id: i + 1, data });
    const antigo = data < "2026";
    participacoes.push({ jogo_id: i + 1, jogador_id: 1, time: "Azul", goleiro: 0, gols: antigo ? 5 : 0, gols_contra: 0 },
      { jogo_id: i + 1, jogador_id: 2, time: "Azul", goleiro: 0, gols: antigo ? 0 : 3, gols_contra: 0 },
      { jogo_id: i + 1, jogador_id: 3, time: "Verde", goleiro: 0, gols: 1, gols_contra: 0 },
      { jogo_id: i + 1, jogador_id: 4, time: "Verde", goleiro: 0, gols: 1, gols_contra: 0 });
  });
  const config = { peso_votacao: 0, peso_numeros: 1, variacao_max_rodada: 0, min_presenca: 0 };
  const r = calcularNotas({ jogadores, jogos, participacoes, votos: [], atributos: [], config });
  const nota = id => r.jogadores.find(x => x.id === id).overall;
  assert.ok(nota(2) > nota(1), `os gols de 2025 (mais de 12 meses) não contam: J1 ${nota(1)} × J2 ${nota(2)}`);
});

test("aviso do craque: desligado por padrão, envio pelo admin só com craque e uma vez", async () => {
  const { env, DB, chamar } = ambiente();
  const ckAdm = await entrarAdmin(chamar);
  assert.equal((await DB.prepare("SELECT valor FROM config WHERE chave = 'notif_craque_automatico'").first()).valor, "0");
  await DB.prepare("UPDATE config SET valor = '1' WHERE chave = 'modulo_notificacoes'").run();
  const jg = await DB.prepare("SELECT id FROM jogos WHERE status = 'finalizado' ORDER BY data DESC LIMIT 1").first();
  await DB.prepare("UPDATE jogos SET votacao_ate = ? WHERE id = ?").bind(new Date(Date.now() - 60000).toISOString(), jg.id).run();
  const enviados = async () => (await DB.prepare("SELECT COUNT(*) AS n FROM notif_enviadas WHERE chave = ?").bind("craque:" + jg.id).first()).n;
  const rodarCron = async () => { const p = []; await worker.scheduled({}, env, { waitUntil: x => p.push(x) }); await Promise.all(p); };
  const avisar = ck => chamar("POST", `/api/admin/votacoes/${jg.id}/avisar-craque`, null, ck);
  const doJogo = async () => (await chamar("GET", "/api/admin/votacoes", null, ckAdm)).corpo.jogos.find(j => j.id === jg.id);

  assert.equal((await avisar(ckAdm)).status, 400, "sem craque");
  const ps = (await DB.prepare("SELECT jogador_id FROM participacoes WHERE jogo_id = ? LIMIT 4").bind(jg.id).all()).results;
  for (const v of ps.slice(1)) await DB.prepare("INSERT INTO votos (jogo_id, votante_id, avaliado_id, nota) VALUES (?, ?, ?, 5)").bind(jg.id, v.jogador_id, ps[0].jogador_id).run();
  await rodarCron();
  assert.equal(await enviados(), 0, "automático desligado");
  assert.equal((await doJogo()).tem_craque, true);
  const yuri = await entrarJogador(chamar, ckAdm, "Yuri", "51966665555");
  assert.equal((await avisar(yuri.ck)).status, 403, "perfil sem a permissão");
  assert.equal((await avisar(ckAdm)).status, 200);
  assert.ok((await doJogo()).aviso_craque_em);
  assert.equal((await avisar(ckAdm)).status, 409, "uma vez só");

  await DB.prepare("DELETE FROM notif_enviadas").run();
  await DB.prepare("UPDATE config SET valor = '1' WHERE chave = 'notif_craque_automatico'").run();
  await rodarCron();
  assert.equal(await enviados(), 1, "automático ligado");
});
