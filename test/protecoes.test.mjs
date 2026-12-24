// Proteções: não perder resultado já marcado, acesso de inativos e de quem não é administrador
import test from "node:test";
import assert from "node:assert/strict";
import worker, { valorOk } from "../src/index.js";
import { criarD1 } from "./d1-local.mjs";

export async function montar() {
  const DB = criarD1();
  const env = { DB, ADMIN_CELULARES: "51 99999-0000", SEGREDO: "t", ASSETS: { fetch: () => new Response("") } };
  const sql = (q, ...a) => DB._db.prepare(q).all(...a);
  const chamar = async (m, c, d, ck = "") => {
    const r = await worker.fetch(new Request("http://x" + c, { method: m, headers: { "content-type": "application/json", cookie: ck }, body: d ? JSON.stringify(d) : undefined }), env, { waitUntil() {} });
    const sc = r.headers.get("set-cookie"); return { status: r.status, corpo: await r.json().catch(() => null), cookie: sc ? sc.split(";")[0] : null };
  };
  const livres = (await chamar("POST", "/api/auth/celular", { celular: "51999990000" })).corpo.jogadores;
  const rafael = livres.find(j => j.nome === "Rafael").id;
  await chamar("POST", "/api/auth/vincular", { celular: "51999990000", jogador_id: rafael });
  const adm = (await chamar("POST", "/api/auth/criar-pin", { celular: "51999990000", pin: "1234" })).cookie;
  const fixos = sql("SELECT id, nome FROM jogadores WHERE ativo = 1 AND tipo = 'Fixo' AND id <> ? ORDER BY id", rafael);
  let n = 0;
  const entrar = async j => {
    j.cel = "5198888" + (1000 + n++);
    sql("UPDATE jogadores SET celular = ? WHERE id = ?", j.cel, j.id);
    await chamar("POST", "/api/auth/criar-pin", { celular: j.cel, pin: "1111" });
    await chamar("POST", `/api/admin/acessos/${j.id}/aprovar`, {}, adm);
    return (await chamar("POST", "/api/auth/entrar", { celular: j.cel, pin: "1111" })).cookie;
  };
  const time = l => l.map((j, i) => ({ nome: j.nome, goleiro: i === 0, titular: i < 7, gols: 0, gc: 0 }));
  return { DB, env, sql, chamar, rafael, adm, fixos, entrar, time };
}
const DIA = "2026-12-26";

test("jogo: tela antiga não apaga gols, sorteio não mexe em jogo finalizado e mantém gols do jogo em andamento", async () => {
  const { chamar, adm, fixos, time, sql } = await montar();
  const az = fixos.slice(0, 8), vd = fixos.slice(8, 16), url = "/api/admin/jogos/" + DIA;
  const times = { azul: time(az), verde: time(vd) };
  await chamar("PUT", url, { status: "escalado", sorteio: true, ...times }, adm);
  const velha = (await chamar("GET", url, null, adm)).corpo.jogo;       // tela aberta antes do jogo
  for (const j of [az[2], az[2], vd[3]]) await chamar("POST", `/api/admin/placar/${DIA}/lance`, { tipo: "gol", jogador_id: j.id }, adm);
  let r = await chamar("PUT", url, { status: "escalado", sorteio: true, ...times }, adm);
  assert.deepEqual([r.corpo.azul, r.corpo.verde], [2, 1]);              // sorteio publicado de novo mantém os gols
  r = await chamar("PUT", url, { status: "escalado", sorteio: true, azul: times.azul.filter(x => x.nome !== az[2].nome), verde: times.verde }, adm);
  assert.equal(r.status, 409); assert.match(r.corpo.erro, new RegExp(az[2].nome));
  await chamar("POST", `/api/admin/placar/${DIA}/encerrar`, {}, adm);
  r = await chamar("PUT", url, { ...velha, status: "finalizado" }, adm);
  assert.equal(r.status, 409);                                          // rascunho antigo é recusado
  r = await chamar("PUT", url, { status: "escalado", sorteio: true, ...times }, adm);
  assert.equal(r.status, 409);
  assert.equal(sql("SELECT SUM(gols) AS g FROM participacoes p JOIN jogos j ON j.id = p.jogo_id WHERE j.data = ?", DIA)[0].g, 3);
  // correção com a versão atual: a lista de lances acompanha
  const nova = (await chamar("GET", url, null, adm)).corpo.jogo;
  nova.azul.find(x => x.nome === az[2].nome).gols = 1;
  r = await chamar("PUT", url, { ...nova, verde: nova.verde.filter(x => x.nome !== vd[3].nome), status: "finalizado" }, adm);
  assert.equal(r.status, 200); assert.deepEqual([r.corpo.azul, r.corpo.verde], [1, 0]);
  assert.deepEqual(sql("SELECT jogador_id FROM lances").map(l => l.jogador_id), [az[2].id]);
  assert.equal((await chamar("PUT", "/api/admin/jogos/2026-02-31", { status: "finalizado", ...times }, adm)).status, 400);
  assert.ok(sql("SELECT evento FROM log_acessos").some(l => l.evento === `jogo:alterou:finalizado:${DIA}`));
});

test("inativo sai do app e não entra mais", async () => {
  const { chamar, adm, fixos, entrar } = await montar();
  const j = fixos[0], ck = await entrar(j);
  assert.equal((await chamar("GET", "/api/eu", null, ck)).corpo.id, j.id);
  const r = await chamar("PUT", "/api/admin/jogadores/" + j.id, { nome: j.nome, tipo: "Fixo", celular: j.cel, ativo: false }, adm);
  assert.equal(r.status, 200);
  assert.equal((await chamar("GET", "/api/eu", null, ck)).corpo.id, null);
  assert.equal((await chamar("POST", "/api/auth/entrar", { celular: j.cel, pin: "1111" })).status, 403);
});

test("permissão de acessos não vira administrador nem mexe no administrador", async () => {
  const { chamar, adm, rafael, fixos, entrar, sql } = await montar();
  const j = fixos[0], ck = await entrar(j);
  await chamar("POST", "/api/admin/perfis", { nome: "Porteiro", permissoes: ["acessos"] }, adm);
  const p = sql("SELECT id FROM perfis WHERE nome = 'Porteiro'")[0].id;
  await chamar("PUT", `/api/admin/acessos/${j.id}/perfil`, { perfil_id: p }, adm);
  const org = sql("SELECT id FROM perfis WHERE sistema = 'organizador'")[0].id;
  assert.equal((await chamar("POST", `/api/admin/acessos/${j.id}/tornar-admin`, {}, ck)).status, 403);
  assert.equal((await chamar("PUT", `/api/admin/acessos/${j.id}/perfil`, { perfil_id: org }, ck)).status, 403);
  for (const a of ["bloquear", "resetar", "tornar-jogador"]) assert.equal((await chamar("POST", `/api/admin/acessos/${rafael}/${a}`, {}, ck)).status, 403);
  assert.equal((await chamar("PUT", "/api/admin/perfis/" + p, { nome: "Porteiro", permissoes: ["acessos", "config"] }, ck)).status, 403);
  assert.equal((await chamar("PUT", "/api/admin/perfis/" + p, { nome: "Portaria", permissoes: ["acessos"] }, ck)).status, 200);
});

test("PIN resetado: não dá para aprovar antes de criar o novo PIN", async () => {
  const { chamar, adm, fixos, entrar } = await montar();
  const j = fixos[0]; await entrar(j);
  await chamar("POST", `/api/admin/acessos/${j.id}/resetar`, {}, adm);
  assert.equal((await chamar("POST", `/api/admin/acessos/${j.id}/aprovar`, {}, adm)).status, 409);
  const r = await chamar("POST", "/api/auth/criar-pin", { celular: j.cel, pin: "9999" });
  assert.equal(r.corpo.etapa, "aguardando"); assert.equal(r.cookie, null);
});

test("lista: reabrir depois de fechada e prazos inválidos", async () => {
  const { chamar, adm, sql } = await montar();
  sql("UPDATE config SET valor = '1' WHERE chave = 'modulo_presenca'");
  const ver = async () => (await chamar("GET", "/api/presenca", null, adm)).corpo.lista;
  const L = await ver(), url = "/api/admin/listas/" + L.data;
  if (L.situacao === "encerrada") return;
  await chamar("PUT", url, { abrirAgora: true }, adm);
  await chamar("PUT", url, { fecharAgora: true }, adm);
  assert.equal((await ver()).situacao, "fechada");
  await chamar("PUT", url, { abrirAgora: true }, adm);
  assert.equal((await ver()).situacao, "aberta");
  assert.equal((await chamar("PUT", url, { abre_em: "xx" }, adm)).status, 400);
  assert.equal((await chamar("PUT", url, { abre_em: "2026-01-02T00:00", fecha_em: "2026-01-01T00:00" }, adm)).status, 400);
  for (const b of [{ jogo_hora: "99" }, { jogo_hora: "930" }, { jogo_dia: "9" }, { min_presenca: "-3" }]) assert.equal((await chamar("PUT", "/api/admin/config", b, adm)).status, 400, JSON.stringify(b));
});

test("financeiro: valores com ponto ou vírgula e data de corte", async () => {
  const { chamar, adm, rafael, sql } = await montar();
  for (const [v, e] of [["70,50", 70.5], ["70.50", 70.5], ["1.200", 1200], ["1.200,00", 1200], ["R$ 70", 70], ["−100", -100], ["", NaN], ["abc", NaN], ["1e3", NaN], [70.5, 70.5]]) assert.equal(valorOk(v), e, String(v));
  sql("UPDATE config SET valor = '1' WHERE chave = 'modulo_financeiro'");
  const inicio = (d, valor) => chamar("PUT", "/api/admin/fin/inicio", { data_corte: d, caixa_inicial: 500, mensalistas: [{ jogador_id: rafael, valor, saldo: -100 }] }, adm);
  await inicio("2026-10-31", 70);
  assert.equal((await chamar("POST", "/api/admin/fin/lancamentos", { tipo: "mensalidade", jogador_id: rafael, valor: 70, data: "2026-10-31" }, adm)).status, 400);
  assert.equal((await chamar("POST", "/api/admin/fin/lancamentos", { tipo: "mensalidade", jogador_id: rafael, valor: 70, data: "2026-11-05" }, adm)).status, 200);
  await inicio("2026-11-30", 80);
  assert.deepEqual(sql("SELECT desde, valor FROM fin_mensalidades").map(x => [x.desde, x.valor]), [["2026-12", 80]]);
});

test("churrasco: centavos fecham, poucas consultas ao fechar e pagamentos certos no caixa", async () => {
  const T = await montar(), { chamar, adm, rafael, fixos, sql, DB } = T;
  sql("UPDATE config SET valor = '1' WHERE chave IN ('modulo_churrasco', 'modulo_notificacoes', 'modulo_financeiro')");
  const id = (await chamar("POST", "/api/churrasco/admin", { data: DIA }, adm)).corpo.churrasco.id, base = `/api/churrasco/admin/${id}`;
  const vao = fixos.slice(0, 18);
  for (const j of vao) {
    await chamar("POST", base + "/pessoa", { jogador_id: j.id, bebe: true }, adm);
    sql("INSERT INTO acessos (jogador_id, status) VALUES (?, 'aprovado')", j.id);
    sql("INSERT INTO push_inscricoes (jogador_id, endpoint, p256dh, auth, criado_em) VALUES (?, ?, 'x', 'y', '2026')", j.id, "https://e/" + j.id);
  }
  await chamar("POST", base + "/gasto", { descricao: "Carne", valor: 400, pago_por: rafael }, adm);
  await chamar("POST", base + "/gasto", { descricao: "Carvão", valor: 33.35, pago_por: rafael }, adm);
  let r = await chamar("GET", "/api/churrasco", null, adm);
  assert.equal(r.corpo.calc.arrecadar, 433.35);
  assert.equal((await chamar("POST", base + "/pessoa", { nome: "Zé", trazido_por: 99999 }, adm)).status, 400);
  for (const j of vao.slice(0, 5)) await chamar("PUT", base + "/pago", { chave: "j" + j.id, pago: true }, adm);
  // conta as consultas do fechamento (limite gratuito: 50), sem o envio das notificações
  let n = 0; const prep = DB.prepare; T.env.DB = { ...DB, prepare: q => { if (!/notif_fila f/.test(q)) n++; return prep(q); } };
  r = await chamar("POST", base + "/fechar", { destino: "caixa" }, adm);
  T.env.DB = DB;
  assert.equal(r.status, 200); assert.ok(n < 40, n + " consultas");
  const fin = sql("SELECT id, tipo, valor, jogador_id FROM fin_lancamentos WHERE cancelado_em IS NULL ORDER BY id");
  assert.deepEqual(fin.filter(f => f.tipo === "despesa").map(f => f.valor), [400, 33.35]);
  assert.deepEqual(fin.filter(f => f.tipo === "receita").map(f => f.jogador_id).sort(), vao.slice(0, 5).map(j => j.id).sort());
  assert.deepEqual((await chamar("GET", "/api/fin", null, adm)).corpo.eu.pagamentos, []);   // a compra da carne não é pagamento
  await chamar("PUT", base + "/pago", { chave: "j" + vao[0].id, pago: false }, adm);         // desmarcar cancela a receita certa
  assert.equal(sql("SELECT COUNT(*) AS n FROM fin_lancamentos WHERE tipo = 'receita' AND cancelado_em IS NULL")[0].n, 4);
  await chamar("POST", base + "/reabrir", {}, adm);
  assert.equal(sql("SELECT COUNT(*) AS n FROM fin_lancamentos WHERE cancelado_em IS NULL")[0].n, 0);
  await chamar("POST", base + "/fechar", { destino: "caixa" }, adm);
  assert.equal(sql("SELECT COUNT(*) AS n FROM fin_lancamentos WHERE cancelado_em IS NULL")[0].n, 6);
});
