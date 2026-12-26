import { chavesVapid, enviarPush } from "./push.js";
import { situacao, primeiroMesCobrado, somaMes } from "./financeiro.js";
import { paredoesDasRodadas, calcularNotas, craquesDasRodadas, atributosDe, para5, ATRIBUTOS_LINHA, ATRIBUTOS_GOL } from "./nota.js";

/**
 * MVMF — Worker da Cloudflare (API + arquivos do app)
 *
 * Rotas públicas:   GET  /api/publico/dados
 * Login:            POST /api/auth/{celular|vincular|criar-pin|entrar|sair},  GET /api/eu
 * Administrador:    /api/admin/...  (exige papel = admin)
 */

const DIAS_SESSAO = 180;
const MAX_TENTATIVAS = 5;
const MINUTOS_TRAVA = 15;
const POSICOES = ["Goleiro", "Defesa", "Ala", "Meio defensivo", "Meio ofensivo", "Atacante"];
const COOKIE = "mvmf_sessao";

/* Permissões que um perfil pode ter: [chave, descrição, grupo]. O administrador tem todas. */
export const PERMISSOES = [
  ["estatisticas", "Ver estatísticas (classificação, ranking, destaques, jogos, times do dia)", "Geral"],
  ["cards", "Ver os cards quando estiverem liberados", "Geral"],
  ["foto_propria", "Enviar a própria foto", "Geral"],
  ["presenca_confirmar", "Confirmar a própria presença", "Jogo da semana"],
  ["presenca_gerenciar", "Gerenciar a lista de presença", "Jogo da semana"],
  ["sorteio", "Fazer o sorteio e publicar os times", "Jogo da semana"],
  ["placar_vivo", "Placar ao vivo", "Jogo da semana"],
  ["lancar_jogos", "Lançar e editar jogos", "Jogo da semana"],
  ["foto_jogo", "Enviar a foto do grupo antes do jogo", "Jogo da semana"],
  ["churrasco", "Organizar o churrasco (lista, convidados, gastos e acerto)", "Jogo da semana"],
  ["votar", "Votar nas rodadas e nos atributos (fixos que jogaram)", "Votação e cards"],
  ["votacoes", "Abrir e encerrar votações e avaliações", "Votação e cards"],
  ["craque_aviso", "Enviar o aviso do craque da rodada", "Votação e cards"],
  ["cards_todos", "Ver todos os cards, mesmo antes de liberar", "Votação e cards"],
  ["fin_propria", "Ver a própria situação financeira", "Financeiro"],
  ["fin_caixa", "Ver a situação do caixa", "Financeiro"],
  ["fin_todos", "Ver a situação de todos e os atrasados", "Financeiro"],
  ["fin_lancar", "Lançar pagamentos e despesas", "Financeiro"],
  ["jogadores", "Cadastro de jogadores, fotos e notas", "Administração"],
  ["config", "Regras do sorteio e configurações", "Administração"],
  ["acessos", "Acessos, perfis e registro", "Administração"],
  ["avisos", "Enviar avisos (notificação) para o grupo", "Administração"],
];
const CHAVES_PERM = new Set(PERMISSOES.map(p => p[0]));
const PERM_VISITANTE = new Set(["estatisticas", "cards"]);
const lerPerms = txt => { try { return JSON.parse(txt || "[]").filter(k => CHAVES_PERM.has(k)); } catch { return []; } };

export default {
  async scheduled(evento, env, ctx) {
    ctx.waitUntil(tarefasAgendadas(env).catch(e => console.error("agendadas", e)));
  },
  async fetch(req, env, ctx) {
    env.__ctx = ctx;  // para enviar notificações depois de responder
    const url = new URL(req.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(req);
    try {
      return await rotear(req, env, url);
    } catch (e) {
      if (e instanceof ErroHttp) return json({ erro: e.message }, e.status);
      console.error(e);
      return json({ erro: "Erro interno. Tente de novo." }, 500);
    }
  },
};

/* ------------------------------------------------------------------ utilidades */
class ErroHttp extends Error {
  constructor(status, msg) { super(msg); this.status = status; }
}
const falha = (status, msg) => { throw new ErroHttp(status, msg); };
const json = (dados, status = 200, headers = {}) =>
  new Response(JSON.stringify(dados), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers } });
const agora = () => new Date().toISOString();
const emMinutos = m => new Date(Date.now() + m * 60000).toISOString();

async function corpo(req) {
  try { return await req.json(); } catch { falha(400, "Dados inválidos."); }
}
export function normalizarCelular(v) {
  let d = String(v ?? "").replace(/\D/g, "").replace(/^0+/, "");
  if ((d.length === 12 || d.length === 13) && d.startsWith("55")) d = d.slice(2);
  return d.length === 10 || d.length === 11 ? d : null;
}
async function sha256(texto) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texto));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("");
}
function aleatorio(bytes = 32) {
  const a = crypto.getRandomValues(new Uint8Array(bytes));
  return btoa(String.fromCharCode(...a)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
const hashPin = (pin, sal, env) => sha256(`${sal}:${pin}:${env.SEGREDO || "mvmf"}`);
const ehAdminCelular = (cel, env) =>
  String(env.ADMIN_CELULARES || "").split(",").map(normalizarCelular).filter(Boolean).includes(cel);
const lerCookie = (req, nome) =>
  (req.headers.get("cookie") || "").split(";").map(s => s.trim()).find(s => s.startsWith(nome + "="))?.slice(nome.length + 1);

async function logar(env, jogadorId, evento) {
  await env.DB.prepare("INSERT INTO log_acessos (jogador_id, evento, quando) VALUES (?, ?, ?)").bind(jogadorId, evento, agora()).run();
}

/* ------------------------------------------------------------------ sessão */
async function usuarioDaSessao(req, env) {
  const token = lerCookie(req, COOKIE);
  if (!token) return null;
  const u = await env.DB.prepare(
    `SELECT j.id, j.nome, j.tipo, j.foto, a.papel, a.status, p.id AS perfil_id, p.nome AS perfil, p.sistema, p.permissoes
       FROM sessoes s JOIN jogadores j ON j.id = s.jogador_id JOIN acessos a ON a.jogador_id = j.id
       LEFT JOIN perfis p ON p.id = COALESCE(a.perfil_id, (SELECT id FROM perfis WHERE sistema = 'jogador'))
      WHERE s.token_hash = ? AND s.expira_em > ? AND j.ativo = 1`
  ).bind(await sha256(token), agora()).first();
  if (!u || u.status !== "aprovado") return null;
  u.admin = u.papel === "admin" || u.sistema === "admin";
  u.perms = new Set(u.admin ? CHAVES_PERM : lerPerms(u.permissoes));
  return u;
}
/* permissões de quem não entrou no app (perfil Visitante) */
async function permsVisitante(env) {
  const v = await env.DB.prepare("SELECT permissoes FROM perfis WHERE sistema = 'visitante'").first();
  return new Set(lerPerms(v?.permissoes).filter(k => PERM_VISITANTE.has(k)));
}
const pode = (u, ...ps) => !!u && (u.admin || ps.some(p => u.perms.has(p)));
async function exigir(req, env, ...ps) {
  const u = await usuarioDaSessao(req, env);
  if (!u) falha(401, "Entre no app para continuar.");
  if (!pode(u, ...ps)) falha(403, "Seu perfil não tem acesso a isso.");
  return u;
}
async function criarSessao(env, jogadorId) {
  const token = aleatorio();
  const expira = new Date(Date.now() + DIAS_SESSAO * 86400000).toISOString();
  await env.DB.batch([
    env.DB.prepare("DELETE FROM sessoes WHERE expira_em <= ?").bind(agora()),
    env.DB.prepare("INSERT INTO sessoes (token_hash, jogador_id, criado_em, expira_em) VALUES (?, ?, ?, ?)").bind(await sha256(token), jogadorId, agora(), expira),
    env.DB.prepare("UPDATE acessos SET ultimo_acesso = ?, tentativas = 0, travado_ate = NULL WHERE jogador_id = ?").bind(agora(), jogadorId),
  ]);
  return `${COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${DIAS_SESSAO * 86400}`;
}
/* permissão exigida por cada recurso de /api/admin (GET pode aceitar mais de uma) */
const PERM_ADMIN = {
  acessos: ["acessos"], perfis: ["acessos"], log: ["acessos"],
  jogadores: ["jogadores"], notas: ["jogadores"], fotos: ["jogadores"],
  jogos: ["lancar_jogos"], sorteio: ["sorteio"], avisos: ["avisos"], fin: ["fin_lancar"], local: ["config"], placar: ["placar_vivo", "lancar_jogos"], presenca: ["presenca_gerenciar"], listas: ["presenca_gerenciar"], "sem-jogo": ["presenca_gerenciar"],
  config: ["config"], regras: ["config"],
  votacoes: ["votacoes"], ciclos: ["votacoes"],
};
const PERM_ADMIN_LEITURA = {
  jogadores: ["jogadores", "sorteio", "lancar_jogos", "votacoes", "config", "acessos", "presenca_gerenciar", "fin_todos", "fin_lancar"],
  config: ["config", "votacoes", "sorteio"], regras: ["config", "sorteio"], jogos: ["lancar_jogos", "sorteio", "placar_vivo"],
};

/* ------------------------------------------------------------------ roteador */
async function rotear(req, env, url) {
  const m = req.method, p = url.pathname;
  const seg = p.split("/").filter(Boolean); // ["api", ...]

  if (m === "GET" && p === "/api/publico/dados") return dadosPublicos(req, env);
  if (m === "GET" && p === "/api/eu") {
    const u = await usuarioDaSessao(req, env);
    return json(u ? { id: u.id, nome: u.nome, tipo: u.tipo, foto: u.foto, admin: u.admin, papel: u.admin ? "admin" : "jogador", perfil: u.perfil, perms: [...u.perms] }
      : { id: null, perms: [...await permsVisitante(env)] });
  }
  if (seg[1] === "presenca") {
    const u = await exigir(req, env, "presenca_confirmar", "presenca_gerenciar");
    if (m === "GET") return verPresenca(env, u, url.searchParams.get("data"));
    if (m === "PUT") return confirmarPresenca(env, u, await corpo(req));
  }
  if (seg[1] === "push") {
    const u = await usuarioDaSessao(req, env);
    if (!u) falha(401, "Entre no app para continuar.");
    if (m === "GET" && seg[2] === "chave") return json({ publica: (await chavesVapid(env)).publica });
    if (m === "POST" && seg[2] === "inscrever") return pushInscrever(env, u, await corpo(req), url.origin, req.headers.get("user-agent"));
    if (m === "POST" && seg[2] === "sair") return pushSair(env, u, await corpo(req));
    if (m === "GET" && seg[2] === "prefs") return pushPrefs(env, u);
    if (m === "PUT" && seg[2] === "prefs") return pushSalvarPrefs(env, u, await corpo(req));
    if (m === "POST" && seg[2] === "teste") return pushTeste(env, u);
  }
  if (m === "GET" && p === "/api/previsao") { const u = await usuarioDaSessao(req, env); if (!u) falha(401, "Entre no app para continuar."); return verPrevisao(env); }
  if (m === "GET" && p === "/api/agenda.ics") return agendaIcs(env);
  if (m === "GET" && p === "/api/placar") { await exigir(req, env, "estatisticas"); return verPlacar(env, null, false); }
  if (seg[1] === "fin" && m === "GET") return finPainel(env, await exigir(req, env, "fin_propria", "fin_caixa", "fin_todos", "fin_lancar"));
  if (seg[1] === "minha" && seg[2] === "foto") {
    const u = await exigir(req, env, "foto_propria");
    if (m === "PUT") return adminSalvarFoto(env, u.id, await corpo(req));
    if (m === "DELETE") return adminExcluirFoto(env, u.id);
  }
  if (m === "GET" && seg[1] === "foto" && seg[2]) return lerFoto(env, +seg[2]);
  if (seg[1] === "foto-jogo" && seg[2]) {
    if (m === "GET") return lerFotoJogo(env, +seg[2]);
    const u = await exigir(req, env, "foto_jogo");
    if (m === "PUT") return salvarFotoJogo(env, u, +seg[2], await corpo(req));
    if (m === "DELETE") return excluirFotoJogo(env, u, +seg[2]);
  }
  if (seg[1] === "churrasco") return rotaChurrasco(req, env, m, seg);
  if (m === "GET" && p === "/api/cards") return cards(req, env);
  if (seg[1] === "votacao") {
    const u = await exigir(req, env, "votar");
    if (m === "GET" && !seg[2]) return minhaVotacao(env, u);
    if (m === "PUT" && seg[2] === "jogo" && seg[3]) return votarJogo(env, u, +seg[3], await corpo(req));
    if (m === "PUT" && seg[2] === "atributos" && seg[3]) return votarAtributos(env, u, +seg[3], await corpo(req));
  }
  if (seg[1] === "auth" && m === "POST") {
    const acao = seg[2];
    if (acao === "celular") return authCelular(req, env);
    if (acao === "vincular") return authVincular(req, env);
    if (acao === "criar-pin") return authCriarPin(req, env);
    if (acao === "entrar") return authEntrar(req, env);
    if (acao === "sair") return authSair(req, env);
  }
  if (seg[1] === "admin") {
    const rec = seg[2], id = seg[3], acao = seg[4];
    let perms = (m === "GET" && PERM_ADMIN_LEITURA[rec]) || PERM_ADMIN[rec] || ["acessos"];
    if (rec === "jogos" && m === "PUT") perms = ["lancar_jogos", "sorteio", "placar_vivo"];   // o sorteio publica a escalação
    if (rec === "config" && m === "PUT") perms = ["config", "votacoes"];                     // votações liga/desliga os cards
    if (rec === "votacoes" && m === "GET") perms = ["votacoes", "craque_aviso"];
    if (rec === "votacoes" && acao === "avisar-craque") perms = ["craque_aviso"];
    const adm = await exigir(req, env, ...perms);
    if (rec === "jogos" && m === "PUT" && !pode(adm, "lancar_jogos")) {
      const b = await req.clone().json().catch(() => ({}));
      if (b.status !== "escalado" && !pode(adm, "placar_vivo")) falha(403, "Seu perfil só pode publicar a escalação.");
    }
    if (rec === "config" && m === "PUT" && !pode(adm, "config")) {
      const b = await req.clone().json().catch(() => ({}));
      if (Object.keys(b).some(k => k !== "cards_publicos")) falha(403, "Seu perfil não pode mudar essas configurações.");
    }
    if (rec === "avisos" && m === "POST") return adminAviso(env, adm, await corpo(req));
    if (rec === "placar") return adminPlacar(env, adm, m, id, acao, seg[5], req);
    if (rec === "local" && m === "GET") return buscarLocal(url.searchParams.get("q"));
    if (rec === "local" && m === "PUT") return adminSalvarLocal(env, await corpo(req));
    if (rec === "fin") return adminFin(env, adm, m, id, acao, url, req);
    if (rec === "presenca" && m === "PUT" && id) return adminMarcarPresenca(env, adm, id, await corpo(req));
    if (rec === "listas" && m === "PUT" && id) return adminSalvarLista(env, id, await corpo(req));
    if (rec === "listas" && m === "POST" && id && acao === "lembrar") return adminLembrarLista(env, adm, id);
    if (rec === "sem-jogo" && m === "PUT" && id) return adminMarcarSemJogo(env, adm, id, await corpo(req));
    if (rec === "sem-jogo" && m === "DELETE" && id) return adminDesfazerSemJogo(env, adm, id);
    if (rec === "perfis" && m === "GET") return adminListarPerfis(env);
    if (rec === "perfis" && m === "POST" && !id) return adminSalvarPerfil(env, adm, null, await corpo(req));
    if (rec === "perfis" && m === "PUT" && id) return adminSalvarPerfil(env, adm, +id, await corpo(req));
    if (rec === "perfis" && m === "DELETE" && id) return adminExcluirPerfil(env, +id);
    if (rec === "acessos" && m === "PUT" && id && acao === "perfil") return adminPerfilDoAcesso(env, adm, +id, await corpo(req));
    if (rec === "acessos" && m === "GET" && !id) return adminListarAcessos(env);
    if (rec === "acessos" && m === "POST" && id && acao) return adminAcaoAcesso(env, adm, +id, acao);
    if (rec === "jogadores" && m === "GET" && !id) return adminListarJogadores(env, pode(adm, "jogadores", "acessos"));
    if (rec === "jogadores" && m === "POST" && !id) return adminSalvarJogador(env, adm, null, await corpo(req));
    if (rec === "jogadores" && m === "PUT" && id && acao === "card") return adminMarcarCard(env, +id, await corpo(req));
    if (rec === "jogadores" && m === "PUT" && id && acao === "pe") return adminMarcarPe(env, +id, await corpo(req));
    if (rec === "jogadores" && m === "PUT" && id) return adminSalvarJogador(env, adm, +id, await corpo(req));
    if (rec === "jogos" && m === "GET" && id) return adminLerJogo(env, id);
    if (rec === "jogos" && m === "PUT" && id) return adminSalvarJogo(env, adm, id, await corpo(req));
    if (rec === "jogos" && m === "DELETE" && id) return adminExcluirJogo(env, adm, id);
    if (rec === "notas" && m === "PUT") return adminSalvarNotas(env, await corpo(req));
    if (rec === "sorteio" && m === "GET") return adminDadosSorteio(env, url.searchParams.get("data"));
    if (rec === "config" && m === "GET") return adminLerConfig(env);
    if (rec === "config" && m === "PUT") return adminSalvarConfig(env, await corpo(req));
    if (rec === "regras" && m === "GET") return adminListarRegras(env);
    if (rec === "regras" && m === "POST") return adminCriarRegra(env, await corpo(req));
    if (rec === "regras" && m === "DELETE" && id) return adminExcluirRegra(env, +id);
    if (rec === "log" && m === "GET") return adminLog(env);
    if (rec === "votacoes" && m === "GET") return adminVotacoes(env);
    if (rec === "votacoes" && m === "POST" && id && acao === "avisar-craque") return adminAvisarCraque(env, +id);
    if (rec === "votacoes" && m === "POST" && id && acao) return adminAcaoVotacao(env, +id, acao);
    if (rec === "ciclos" && m === "POST" && !id) return adminAbrirCiclo(env, await req.json().catch(() => ({})));
    if (rec === "ciclos" && m === "POST" && id && acao === "prazo") return adminPrazoCiclo(env, +id, await corpo(req));
    if (rec === "ciclos" && m === "POST" && id && acao === "encerrar") return adminEncerrarCiclo(env, +id);
    if (rec === "ciclos" && m === "POST" && id && acao === "reabrir") return adminReabrirCiclo(env, +id, await req.json().catch(() => ({})));
    if (rec === "fotos" && m === "PUT" && id) return adminSalvarFoto(env, +id, await corpo(req));
    if (rec === "fotos" && m === "DELETE" && id) return adminExcluirFoto(env, +id);
  }
  falha(404, "Rota não encontrada.");
}

/* ------------------------------------------------------------------ dados públicos */
async function dadosPublicos(req, env) {
  const u = await usuarioDaSessao(req, env);
  if (u ? !pode(u, "estatisticas") : !(await permsVisitante(env)).has("estatisticas")) falha(u ? 403 : 401, "Entre no app para ver as estatísticas.");
  const [jog, jogos, part, cfg, votos, lances, vivo, fotosJogo] = await env.DB.batch([
    env.DB.prepare("SELECT id, nome, tipo, pos_principal, pos_secundaria, joga_no_gol, foto, ativo FROM jogadores ORDER BY nome"),
    env.DB.prepare(// times publicados de um dia que ficou sem jogo não aparecem
      "SELECT id, data, status, obs FROM jogos WHERE NOT (status = 'escalado' AND data IN (SELECT data FROM dias_sem_jogo)) ORDER BY data"),
    env.DB.prepare("SELECT jogo_id, jogador_id, time, goleiro, titular, capitao, camisa, gols, gols_contra, advertencia, ordem, assistencias, defesas FROM participacoes"),
    env.DB.prepare("SELECT chave, valor FROM config WHERE chave IN ('min_presenca','votos_min','descartar_extremos','descartar_extremos_min','cards_publicos','modulo_destaques','modulo_recordes','modulo_placar','modulo_churrasco')"),
    env.DB.prepare("SELECT v.jogo_id, v.avaliado_id, v.nota FROM votos v JOIN jogos j ON j.id = v.jogo_id WHERE j.votacao_ate IS NOT NULL AND j.votacao_ate <= ?").bind(agora()),
    env.DB.prepare("SELECT l.jogo_id, l.tipo, l.jogador_id, l.time, l.minuto, l.tempo, l.ref_id, l.id FROM lances l JOIN jogos j ON j.id = l.jogo_id WHERE j.status = 'finalizado' ORDER BY l.id"),
    env.DB.prepare("SELECT id, data FROM jogos WHERE status = 'escalado' AND vivo_ativo = 1"),
    env.DB.prepare("SELECT f.jogo_id, f.atualizado_em, j.nome AS por FROM fotos_jogo f LEFT JOIN jogadores j ON j.id = f.por_id"),
  ]);
  const config = Object.fromEntries(cfg.results.map(c => [c.chave, Number(c.valor)]));
  const craques = craquesDasRodadas({ jogos: jogos.results.filter(j => j.status === "finalizado"), participacoes: part.results, votos: votos.results, config })
    .map(c => ({ jogo_id: c.jogo_id, jogador_id: c.jogador_id, media: c.media }));
  const destaques = (config.modulo_destaques ?? 1) === 1;
  const paredoes = destaques ? paredoesDasRodadas({ jogos: jogos.results.filter(j => j.status === "finalizado"), participacoes: part.results, votos: votos.results, config })
    .map(c => ({ jogo_id: c.jogo_id, jogador_id: c.jogador_id, media: c.media })) : [];
  return json({
    jogadores: jog.results, jogos: jogos.results, participacoes: part.results, craques, paredoes, lances: lances.results,
    fotos_jogo: fotosJogo.results.map(f => ({ jogo_id: f.jogo_id, url: `/api/foto-jogo/${f.jogo_id}?v=${Date.parse(f.atualizado_em) || 0}`, por: f.por || "" })),
    ao_vivo: (config.modulo_placar ?? 1) === 1 ? vivo.results[0] || null : null,
    config: { min_presenca: config.min_presenca ?? 0.3, cards_publicos: config.cards_publicos ?? 0,
      modulo_destaques: destaques ? 1 : 0, modulo_recordes: config.modulo_recordes ?? 1, modulo_churrasco: config.modulo_churrasco ?? 0 },
  });
}

/* ------------------------------------------------------------------ login */
async function buscarPorCelular(env, cel) {
  return env.DB.prepare(
    `SELECT j.id, j.nome, j.ativo, a.status, a.papel, a.pin_hash, a.pin_sal, a.tentativas, a.travado_ate
       FROM jogadores j LEFT JOIN acessos a ON a.jogador_id = j.id WHERE j.celular = ?`
  ).bind(cel).first();
}

async function authCelular(req, env) {
  const cel = normalizarCelular((await corpo(req)).celular);
  if (!cel) falha(400, "Digite o celular com DDD, ex.: 51 99999-8888.");
  const j = await buscarPorCelular(env, cel);
  if (!j) {
    if (ehAdminCelular(cel, env)) {
      const livres = await env.DB.prepare("SELECT id, nome FROM jogadores WHERE celular IS NULL AND ativo = 1 ORDER BY nome").all();
      return json({ etapa: "vincular", jogadores: livres.results });
    }
    falha(404, "Celular não cadastrado. Fale com o administrador do grupo.");
  }
  if (!j.ativo) falha(403, "Cadastro inativo. Fale com o administrador.");
  if (j.status === "bloqueado") falha(403, "Acesso bloqueado. Fale com o administrador.");
  if (!j.pin_hash) return json({ etapa: "criar_pin", nome: j.nome });
  if (j.status === "pendente") return json({ etapa: "aguardando", nome: j.nome });
  return json({ etapa: "pin", nome: j.nome });
}

async function authVincular(req, env) {
  const b = await corpo(req);
  const cel = normalizarCelular(b.celular);
  if (!cel || !ehAdminCelular(cel, env)) falha(403, "Este celular não é de administrador.");
  if (await buscarPorCelular(env, cel)) falha(409, "Este celular já está vinculado.");
  const r = await env.DB.prepare("UPDATE jogadores SET celular = ? WHERE id = ? AND celular IS NULL").bind(cel, +b.jogador_id).run();
  if (!r.meta.changes) falha(409, "Esse jogador já tem celular cadastrado.");
  const j = await env.DB.prepare("SELECT nome FROM jogadores WHERE id = ?").bind(+b.jogador_id).first();
  return json({ etapa: "criar_pin", nome: j.nome });
}

async function authCriarPin(req, env) {
  const b = await corpo(req);
  const cel = normalizarCelular(b.celular);
  const pin = String(b.pin ?? "");
  if (!/^\d{4}$/.test(pin)) falha(400, "O PIN deve ter 4 números.");
  const j = cel && await buscarPorCelular(env, cel);
  if (!j) falha(404, "Celular não cadastrado.");
  if (!j.ativo) falha(403, "Cadastro inativo. Fale com o administrador.");
  if (j.pin_hash) falha(409, "Este acesso já tem PIN. Use Entrar, ou peça ao administrador para resetar.");
  if (j.status === "bloqueado") falha(403, "Acesso bloqueado. Fale com o administrador.");
  const admin = ehAdminCelular(cel, env);
  const sal = aleatorio(16);
  const status = admin ? "aprovado" : "pendente";
  await env.DB.prepare(
    `INSERT INTO acessos (jogador_id, pin_hash, pin_sal, status, papel, solicitado_em, aprovado_em, perfil_id)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, (SELECT id FROM perfis WHERE sistema = ?5))
     ON CONFLICT(jogador_id) DO UPDATE SET pin_hash = ?2, pin_sal = ?3, status = ?4,
       papel = CASE WHEN ?5 = 'admin' THEN 'admin' ELSE acessos.papel END,
       perfil_id = CASE WHEN ?5 = 'admin' THEN (SELECT id FROM perfis WHERE sistema = 'admin')
                        ELSE COALESCE(acessos.perfil_id, (SELECT id FROM perfis WHERE sistema = 'jogador')) END,
       solicitado_em = ?6, aprovado_em = COALESCE(?7, acessos.aprovado_em), tentativas = 0, travado_ate = NULL`
  ).bind(j.id, await hashPin(pin, sal, env), sal, status, admin ? "admin" : "jogador", agora(), admin ? agora() : null).run();
  await logar(env, j.id, "pin_criado");
  if (!admin && j.status !== "aprovado") return json({ etapa: "aguardando", nome: j.nome });
  // já aprovado antes (PIN resetado) ou administrador: entra direto
  if (!admin) await env.DB.prepare("UPDATE acessos SET status = 'aprovado' WHERE jogador_id = ?").bind(j.id).run();
  return json({ etapa: "ok", nome: j.nome }, 200, { "set-cookie": await criarSessao(env, j.id) });
}

async function authEntrar(req, env) {
  const b = await corpo(req);
  const cel = normalizarCelular(b.celular);
  const j = cel && await buscarPorCelular(env, cel);
  if (!j || !j.pin_hash) falha(404, "Celular não cadastrado ou sem PIN.");
  if (!j.ativo) falha(403, "Cadastro inativo. Fale com o administrador.");
  if (j.status === "bloqueado") falha(403, "Acesso bloqueado. Fale com o administrador.");
  if (j.travado_ate && j.travado_ate > agora()) falha(429, "Muitas tentativas erradas. Tente de novo em alguns minutos.");
  if (await hashPin(String(b.pin ?? ""), j.pin_sal, env) !== j.pin_hash) {
    const t = (j.tentativas || 0) + 1;
    await env.DB.prepare("UPDATE acessos SET tentativas = ?, travado_ate = ? WHERE jogador_id = ?")
      .bind(t >= MAX_TENTATIVAS ? 0 : t, t >= MAX_TENTATIVAS ? emMinutos(MINUTOS_TRAVA) : null, j.id).run();
    await logar(env, j.id, "pin_errado");
    falha(401, t >= MAX_TENTATIVAS ? `PIN errado. Acesso travado por ${MINUTOS_TRAVA} minutos.` : `PIN errado. Restam ${MAX_TENTATIVAS - t} tentativas.`);
  }
  if (j.status === "pendente") return json({ etapa: "aguardando", nome: j.nome });
  await logar(env, j.id, "entrou");
  return json({ etapa: "ok", nome: j.nome }, 200, { "set-cookie": await criarSessao(env, j.id) });
}

async function authSair(req, env) {
  const token = lerCookie(req, COOKIE);
  if (token) await env.DB.prepare("DELETE FROM sessoes WHERE token_hash = ?").bind(await sha256(token)).run();
  return json({ ok: true }, 200, { "set-cookie": `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0` });
}

/* ------------------------------------------------------------------ admin: acessos */
async function adminListarAcessos(env) {
  const r = await env.DB.prepare(
    `SELECT j.id, j.nome, j.tipo, j.celular, a.status, a.papel, a.perfil_id, a.solicitado_em, a.aprovado_em, a.ultimo_acesso,
            CASE WHEN a.pin_hash IS NULL THEN 0 ELSE 1 END AS tem_pin
       FROM jogadores j LEFT JOIN acessos a ON a.jogador_id = j.id
      WHERE j.ativo = 1 ORDER BY CASE a.status WHEN 'pendente' THEN 0 ELSE 1 END, j.nome`
  ).all();
  return json({ acessos: r.results });
}

const acessoDeAdmin = (env, id) => env.DB.prepare(
  "SELECT 1 AS x FROM acessos a LEFT JOIN perfis p ON p.id = a.perfil_id WHERE a.jogador_id = ? AND (a.papel = 'admin' OR p.sistema = 'admin')").bind(id).first();
/* quem não é administrador não mexe no acesso de um administrador nem dá esse perfil a ninguém */
async function protegerAdmin(env, adm, id) {
  if (!adm.admin && await acessoDeAdmin(env, id)) falha(403, "Só um administrador pode mudar o acesso de um administrador.");
}
async function adminAcaoAcesso(env, adm, id, acao) {
  const sql = {
    aprovar: "UPDATE acessos SET status = 'aprovado', aprovado_em = ?2 WHERE jogador_id = ?1",
    bloquear: "UPDATE acessos SET status = 'bloqueado' WHERE jogador_id = ?1",
    desbloquear: "UPDATE acessos SET status = CASE WHEN pin_hash IS NULL THEN 'pendente' ELSE 'aprovado' END, tentativas = 0, travado_ate = NULL WHERE jogador_id = ?1",
    resetar: "UPDATE acessos SET status = CASE WHEN status = 'bloqueado' THEN status ELSE 'pendente' END, pin_hash = NULL, pin_sal = NULL, tentativas = 0, travado_ate = NULL WHERE jogador_id = ?1",
    "tornar-admin": "UPDATE acessos SET papel = 'admin', perfil_id = (SELECT id FROM perfis WHERE sistema = 'admin') WHERE jogador_id = ?1",
    "tornar-jogador": "UPDATE acessos SET papel = 'jogador', perfil_id = (SELECT id FROM perfis WHERE sistema = 'jogador') WHERE jogador_id = ?1",
  }[acao];
  if (!sql) falha(404, "Ação desconhecida.");
  if (!adm.admin && acao === "tornar-admin") falha(403, "Só um administrador pode dar o perfil de administrador.");
  await protegerAdmin(env, adm, id);
  // sem PIN criado ainda, aprovar deixaria qualquer um com o número entrar
  if (acao === "aprovar" && await env.DB.prepare("SELECT 1 AS x FROM acessos WHERE jogador_id = ? AND pin_hash IS NULL").bind(id).first())
    falha(409, "Essa pessoa ainda não criou o PIN. Aprove depois que ela criar.");
  if (id === adm.id && ["bloquear", "tornar-jogador"].includes(acao)) falha(400, "Você não pode fazer isso com o seu próprio acesso.");
  const stmts = [acao === "aprovar" ? env.DB.prepare(sql).bind(id, agora()) : env.DB.prepare(sql).bind(id)];
  if (["bloquear", "resetar"].includes(acao)) stmts.push(env.DB.prepare("DELETE FROM sessoes WHERE jogador_id = ?").bind(id));
  await env.DB.batch(stmts);
  await logar(env, id, acao);
  return json({ ok: true });
}

/* ------------------------------------------------------------------ presença pelo app */
async function lerConfigTexto(env) {
  const r = await env.DB.prepare("SELECT chave, valor FROM config").all();
  return Object.fromEntries(r.results.map(c => [c.chave, c.valor]));
}
const num = (v, pad) => { const n = Number(v); return Number.isFinite(n) ? n : pad; };
/* hora local "HH:MM" do dia (ISO) menos N dias → instante em UTC (ISO) */
export function instanteLocal(dataIso, diasAntes, hora, fuso = -3) {
  const [y, mo, d] = dataIso.split("-").map(Number);
  const [h, mi] = String(hora || "00:00").split(":").map(Number);
  return new Date(Date.UTC(y, mo - 1, d - (diasAntes || 0), (h || 0) - fuso, mi || 0)).toISOString();
}
/* próximo dia de jogo (que ainda não terminou), no fuso do grupo */
export function proximaDataJogo(cfg, agoraMs = Date.now()) {
  const fuso = num(cfg.fuso_horas, -3), dia = num(cfg.jogo_dia, 6);
  const local = new Date(agoraMs + fuso * 3600000);
  const alvo = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + ((dia - local.getUTCDay() + 7) % 7)));
  let iso = alvo.toISOString().slice(0, 10);
  const fim = new Date(instanteLocal(iso, 0, cfg.jogo_hora || "08:00", fuso)).getTime() + num(cfg.jogo_duracao, 2) * 3600000;
  if (fim <= agoraMs) iso = new Date(alvo.getTime() + 7 * 86400000).toISOString().slice(0, 10);
  return iso;
}
/* próximo jogo: pula o dia já lançado (finalizado), sem esperar a duração passar, e os dias marcados como sem jogo */
export async function dataDoProximoJogo(env, cfg, agoraMs = Date.now()) {
  let iso = proximaDataJogo(cfg, agoraMs);
  const r = await env.DB.prepare("SELECT data FROM jogos WHERE data = ?1 AND status = 'finalizado' UNION SELECT data FROM dias_sem_jogo WHERE data >= ?1").bind(iso).all();
  const pular = new Set(r.results.map(x => x.data));
  while (pular.has(iso)) iso = new Date(Date.parse(iso + "T00:00:00Z") + 7 * 86400000).toISOString().slice(0, 10);
  return iso;
}
const hojeLocal = cfg => new Date(Date.now() + num(cfg.fuso_horas, -3) * 3600000).toISOString().slice(0, 10);
const exigirDiaComJogo = async (env, data) => {
  if (await env.DB.prepare("SELECT 1 FROM dias_sem_jogo WHERE data = ?").bind(data).first()) falha(409, `Não vai ter jogo em ${dataCurta(data)}.`);
};
/* marca um dia sem jogo; com os times já publicados, só depois de confirmar */
async function adminMarcarSemJogo(env, adm, data, b) {
  dataValida(data);
  const cfg = await lerConfigTexto(env), dia = num(cfg.jogo_dia, 6);
  if (data < hojeLocal(cfg)) falha(400, "Essa data já passou.");
  if (new Date(data + "T00:00:00Z").getUTCDay() !== dia) falha(400, `Escolha ${["um domingo", "uma segunda", "uma terça", "uma quarta", "uma quinta", "uma sexta", "um sábado"][dia]}, que é o dia do jogo.`);
  const g = await env.DB.prepare("SELECT status, vivo_ativo FROM jogos WHERE data = ?").bind(data).first();
  if (g?.status === "finalizado") falha(409, "O jogo desse dia já foi lançado.");
  if (g?.vivo_ativo) falha(409, "O placar desse jogo já começou.");
  if (g && !b.confirmar) return json({ ok: false, confirmar: `Os times de ${dataCurta(data)} já foram publicados. Marcar como sem jogo mesmo assim? Os times deixam de aparecer.` });
  const motivo = String(b.motivo || "").trim().slice(0, 60) || null;
  await env.DB.prepare(`INSERT INTO dias_sem_jogo (data, motivo, por_id, criado_em) VALUES (?1, ?2, ?3, ?4)
    ON CONFLICT(data) DO UPDATE SET motivo = ?2, por_id = ?3`).bind(data, motivo, adm.id, agora()).run();
  await logar(env, adm.id, "sem-jogo:marcou:" + data);
  let aparelhos = 0;
  if (b.avisar === true) {
    const prox = await dataDoProximoJogo(env, cfg);
    aparelhos = await notificar(env, null, "avisos", { titulo: `🚫 Sem jogo em ${dataCurta(data)}`, corpo: `${motivo ? motivo + ". " : ""}Próximo jogo: ${dataCurta(prox)}.`, url: "/#presenca" });
  }
  return json({ ok: true, aparelhos });
}
async function adminDesfazerSemJogo(env, adm, data) {
  dataValida(data);
  const r = await env.DB.prepare("DELETE FROM dias_sem_jogo WHERE data = ?").bind(data).run();
  if (r.meta.changes) await logar(env, adm.id, "sem-jogo:desfez:" + data);
  return json({ ok: true });
}
function regrasDaLista(cfg, data, linha) {
  const fuso = num(cfg.fuso_horas, -3), L = linha || {};
  const auto = num(cfg.presenca_auto, 1) === 1;
  return {
    data, fuso,
    vagas_linha: L.vagas_linha ?? num(cfg.presenca_vagas_linha, 16),
    vagas_gol: L.vagas_gol ?? num(cfg.presenca_vagas_gol, 2),
    abre_em: L.abre_em || (auto ? instanteLocal(data, num(cfg.presenca_abre_dias, 5), cfg.presenca_abre_hora || "12:00", fuso) : null),
    prioridade_ate: L.prioridade_ate || instanteLocal(data, num(cfg.presenca_prioridade_dias, 2), cfg.presenca_prioridade_hora || "20:00", fuso),
    fecha_em: L.fecha_em || instanteLocal(data, num(cfg.presenca_fecha_dias, 1), cfg.presenca_fecha_hora || "20:00", fuso),
    inicio: instanteLocal(data, 0, cfg.jogo_hora || "08:00", fuso),
    obs: L.obs || "",
  };
}
const situacaoLista = (R, t = agora()) => !R.abre_em || t < R.abre_em ? "nao_aberta" : t < R.fecha_em ? "aberta" : t < R.inicio ? "fechada" : "encerrada";
/* monta a lista: goleiros e linha por ordem (fixos dentro da prioridade primeiro), vagas e fila */
export function montarLista(R, linhas) {
  const ordem = (a, b) => a.grupo - b.grupo || a.quando.localeCompare(b.quando) || a.nome.localeCompare(b.nome);
  const vao = linhas.filter(x => x.vai).map(x => ({ ...x, grupo: x.tipo === "Fixo" && x.quando <= R.prioridade_ate ? 0 : 1 }));
  const gks = vao.filter(x => x.no_gol).sort(ordem), lin = vao.filter(x => !x.no_gol).sort(ordem);
  const limpa = x => ({ id: x.jogador_id, nome: x.nome, tipo: x.tipo, pos: x.pos_principal, quando: x.quando, por_admin: !!x.por_id && x.por_id !== x.jogador_id });
  return {
    goleiros: gks.slice(0, R.vagas_gol).map(limpa), filaGol: gks.slice(R.vagas_gol).map(limpa),
    linha: lin.slice(0, R.vagas_linha).map(limpa), fila: lin.slice(R.vagas_linha).map(limpa),
    naoVao: linhas.filter(x => !x.vai).map(limpa),
  };
}
async function dadosLista(env, data) {
  const cfg = await lerConfigTexto(env);
  if (!data) data = await dataDoProximoJogo(env, cfg); else dataValida(data);
  const [lst, pres, fixos] = await env.DB.batch([
    env.DB.prepare("SELECT * FROM listas_presenca WHERE data = ?").bind(data),
    env.DB.prepare(`SELECT p.jogador_id, p.vai, p.no_gol, p.quando, p.por_id, j.nome, j.tipo, j.pos_principal
                      FROM presencas p JOIN jogadores j ON j.id = p.jogador_id WHERE p.data = ?`).bind(data),
    env.DB.prepare("SELECT id, nome, pos_principal, joga_no_gol FROM jogadores WHERE ativo = 1 AND tipo = 'Fixo' ORDER BY nome"),
  ]);
  const R = regrasDaLista(cfg, data, lst.results[0]);
  const L = montarLista(R, pres.results);
  const responderam = new Set(pres.results.map(x => x.jogador_id));
  const semResposta = fixos.results.filter(j => !responderam.has(j.id))
    .map(j => ({ id: j.id, nome: j.nome, gol: j.pos_principal === "Goleiro" || !!j.joga_no_gol }));
  return { cfg, R, L, pres: pres.results, semResposta };
}
async function verPresenca(env, u, data) {
  const { cfg, R, L, pres, semResposta } = await dadosLista(env, data);
  const minha = pres.find(x => x.jogador_id === u.id);
  const eu = await env.DB.prepare("SELECT pos_principal, joga_no_gol FROM jogadores WHERE id = ?").bind(u.id).first();
  const pos = lista => lista.findIndex(x => x.id === u.id) + 1;
  const sem = (await env.DB.prepare("SELECT data, motivo FROM dias_sem_jogo WHERE data >= ? ORDER BY data").bind(hojeLocal(cfg)).all()).results;
  return json({
    modulo: num(cfg.modulo_presenca, 1) === 1, gerenciar: pode(u, "presenca_gerenciar"),
    lista: { ...R, situacao: situacaoLista(R), hora: cfg.jogo_hora || "08:00", duracao: num(cfg.jogo_duracao, 2) },
    eu: { vai: minha ? !!minha.vai : null, no_gol: !!minha?.no_gol, podeGol: eu?.pos_principal === "Goleiro" || !!eu?.joga_no_gol,
      goleiroPadrao: eu?.pos_principal === "Goleiro",
      posicao: pos(L.linha) || pos(L.goleiros) || 0, fila: pos(L.fila) || pos(L.filaGol) || 0 },
    // quem organiza vê todos os dias marcados; os outros, só os que vêm antes do próximo jogo
    sem_jogo: pode(u, "presenca_gerenciar") ? sem : sem.filter(x => x.data < R.data),
    ...L,
    // quem não vai e quem não respondeu: só para quem organiza (a tela do jogador fica simples)
    naoVao: pode(u, "presenca_gerenciar") ? L.naoVao : [],
    semResposta: pode(u, "presenca_gerenciar") ? semResposta : [], faltam: semResposta.length,
  });
}
async function gravarPresenca(env, data, jogadorId, vai, noGol, porId) {
  if (vai === null) return env.DB.prepare("DELETE FROM presencas WHERE data = ? AND jogador_id = ?").bind(data, jogadorId).run();
  // quem passa de "não vou" para "vou" vai para o fim da ordem; trocar só linha/gol mantém o lugar
  return env.DB.prepare(
    `INSERT INTO presencas (data, jogador_id, vai, no_gol, quando, por_id) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
     ON CONFLICT(data, jogador_id) DO UPDATE SET no_gol = ?4, por_id = ?6,
       quando = CASE WHEN presencas.vai = ?3 THEN presencas.quando ELSE ?5 END, vai = ?3`
  ).bind(data, jogadorId, vai ? 1 : 0, noGol ? 1 : 0, agora(), porId).run();
}
async function confirmarPresenca(env, u, b) {
  if (!pode(u, "presenca_confirmar")) falha(403, "Seu perfil não confirma presença.");
  const { cfg, R } = await dadosLista(env, b.data || null);
  if (num(cfg.modulo_presenca, 1) !== 1) falha(400, "A presença pelo app está desligada.");
  await exigirDiaComJogo(env, R.data);
  const sit = situacaoLista(R);
  if (sit === "nao_aberta") falha(400, "A lista deste jogo ainda não abriu.");
  if (sit === "encerrada") falha(400, "Este jogo já começou.");
  if (b.vai && sit === "fechada") falha(400, "A lista já fechou. Fale com o organizador.");
  const eu = await env.DB.prepare("SELECT pos_principal, joga_no_gol FROM jogadores WHERE id = ?").bind(u.id).first();
  const noGol = !!b.no_gol && (eu.pos_principal === "Goleiro" || !!eu.joga_no_gol);
  await comAvisoDaFila(env, R.data, u.id, () => gravarPresenca(env, R.data, u.id, !!b.vai, noGol, u.id));
  return verPresenca(env, u, R.data);
}
async function adminMarcarPresenca(env, adm, data, b) {
  dataValida(data);
  const j = await env.DB.prepare("SELECT id, pos_principal, joga_no_gol FROM jogadores WHERE id = ?").bind(+b.jogador_id).first();
  if (!j) falha(404, "Jogador não encontrado.");
  await exigirDiaComJogo(env, data);
  await comAvisoDaFila(env, data, j.id, () => gravarPresenca(env, data, j.id, b.vai === null || b.vai === undefined ? null : !!b.vai, !!b.no_gol, adm.id));
  return verPresenca(env, adm, data);
}
/* lembrete manual: notificação para os fixos que ainda não responderam a lista */
async function adminLembrarLista(env, adm, data) {
  const { R, semResposta } = await dadosLista(env, data);
  await exigirDiaComJogo(env, R.data);
  if (situacaoLista(R) !== "aberta") falha(409, "A lista não está aberta.");
  if (!semResposta.length) return json({ ok: true, pessoas: 0, aparelhos: 0, semApp: [] });
  const ids = semResposta.map(x => x.id);
  const ins = await env.DB.prepare("SELECT DISTINCT jogador_id FROM push_inscricoes WHERE jogador_id IN (SELECT value FROM json_each(?))").bind(JSON.stringify(ids)).all();
  const comApp = new Set(ins.results.map(x => x.jogador_id));
  // no máximo um lembrete manual a cada 10 minutos (evita toque duplo)
  const janela = Math.floor(Date.now() / 600000);
  const aparelhos = await notificar(env, ids, "lembrete_presenca", { titulo: "✋ Falta você responder a lista",
    corpo: `Jogo de ${dataCurta(R.data)}. Toque para dizer se vai. A lista fecha ${new Date(R.fecha_em).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", weekday: "long", hour: "2-digit", minute: "2-digit" })}.`,
    url: "/#presenca" }, `lembrete-manual:${R.data}:${janela}`);
  await logar(env, adm.id, "lembrete-lista:" + R.data);
  return json({ ok: true, pessoas: ids.length, aparelhos, semApp: semResposta.filter(x => !comApp.has(x.id)).map(x => x.nome) });
}
async function adminSalvarLista(env, data, b) {
  dataValida(data);
  const iso = v => { if (!v) return null; const d = new Date(v); if (isNaN(d)) falha(400, "Data ou hora inválida."); return d.toISOString(); };
  if (b.fecharAgora) {
    await env.DB.prepare("INSERT INTO listas_presenca (data, fecha_em) VALUES (?1, ?2) ON CONFLICT(data) DO UPDATE SET fecha_em = ?2").bind(data, agora()).run();
  } else if (b.abrirAgora) {
    // abre ou reabre: se o prazo já passou, volta ao padrão da semana ou, se ele também passou, fica aberta até o jogo
    const cfg = await lerConfigTexto(env), t = agora();
    const linha = await env.DB.prepare("SELECT * FROM listas_presenca WHERE data = ?").bind(data).first();
    const R = regrasDaLista(cfg, data, linha), padrao = regrasDaLista(cfg, data, null);
    if (t >= R.inicio) falha(400, "Este jogo já começou.");
    await exigirDiaComJogo(env, data);
    const abre = R.abre_em && R.abre_em <= t ? R.abre_em : t;
    const fecha = R.fecha_em > t ? linha?.fecha_em ?? null : padrao.fecha_em > t ? null : R.inicio;
    await env.DB.prepare("INSERT INTO listas_presenca (data, abre_em, fecha_em) VALUES (?1, ?2, ?3) ON CONFLICT(data) DO UPDATE SET abre_em = ?2, fecha_em = ?3").bind(data, abre, fecha).run();
  } else {
    const vl = b.vagas_linha === "" || b.vagas_linha == null ? null : Math.max(0, Math.min(40, +b.vagas_linha | 0));
    const vg = b.vagas_gol === "" || b.vagas_gol == null ? null : Math.max(0, Math.min(4, +b.vagas_gol | 0));
    if (b.abre_em && b.fecha_em && iso(b.fecha_em) <= iso(b.abre_em)) falha(400, "A lista precisa fechar depois de abrir.");
    await env.DB.prepare(
      `INSERT INTO listas_presenca (data, vagas_linha, vagas_gol, abre_em, prioridade_ate, fecha_em, obs) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
       ON CONFLICT(data) DO UPDATE SET vagas_linha = ?2, vagas_gol = ?3, abre_em = ?4, prioridade_ate = ?5, fecha_em = ?6, obs = ?7`
    ).bind(data, vl, vg, iso(b.abre_em), iso(b.prioridade_ate), iso(b.fecha_em), String(b.obs || "").slice(0, 200) || null).run();
  }
  return json({ ok: true });
}

/* ------------------------------------------------------------------ notificações (Web Push) */
export const TIPOS_NOTIF = [
  ["lista_aberta", "Lista de presença aberta", true], ["lembrete_presenca", "Lembrete se eu não responder a lista", true],
  ["fila", "Entrei na lista (saí da fila)", true], ["times", "Times publicados", true], ["votacao", "Votação aberta", true],
  ["lembrete_voto", "Lembrete de votar antes de fechar", true], ["craque", "Craque e resumo da rodada", true],
  ["atributos", "Avaliação de atributos aberta", false], ["avisos", "Avisos do organizador", true],
  ["churrasco", "Churrasco pós-jogo", true], ["fim_tempo", "Fim do tempo no placar ao vivo (se o celular estiver bloqueado)", false],
];
const dataCurta = iso => iso.slice(8, 10) + "/" + iso.slice(5, 7);
/* "fim do tempo" já vem ligado para quem marca o placar; para os outros, segue o padrão da lista */
const PERM_MARCAR = ["placar_vivo", "lancar_jogos"];
const prefAtiva = (prefs, tipo, marca) => { const p = JSON.parse(prefs || "{}");
  return tipo in p ? !!p[tipo] : (tipo === "fim_tempo" && marca) || (TIPOS_NOTIF.find(t => t[0] === tipo)?.[2] ?? true); };
/** Põe a mensagem na fila para os aparelhos de quem quer receber esse tipo (ids = null → todos com acesso). */
async function notificar(env, ids, tipo, msg, chave, marcam) {
  const ligado = await env.DB.prepare("SELECT valor FROM config WHERE chave = 'modulo_notificacoes'").first();
  if (Number(ligado?.valor ?? 0) !== 1) return 0;
  if (chave) {
    const r = await env.DB.prepare("INSERT OR IGNORE INTO notif_enviadas (chave, quando) VALUES (?, ?)").bind(chave, agora()).run();
    if (!r.meta.changes) return 0;
  }
  const alvos = await env.DB.prepare(
    `SELECT i.id, i.jogador_id, p.prefs FROM push_inscricoes i JOIN acessos a ON a.jogador_id = i.jogador_id AND a.status = 'aprovado'
       JOIN jogadores j ON j.id = i.jogador_id AND j.ativo = 1
       LEFT JOIN notif_prefs p ON p.jogador_id = i.jogador_id
      WHERE ?1 IS NULL OR i.jogador_id IN (SELECT value FROM json_each(?1))`
  ).bind(ids ? JSON.stringify(ids) : null).all();
  const insc = alvos.results.filter(x => prefAtiva(x.prefs, tipo, marcam?.has(x.jogador_id))).map(x => x.id);
  if (!insc.length) return 0;
  await env.DB.prepare("INSERT INTO notif_fila (inscricao_id, mensagem, criado_em) SELECT value, ?1, ?2 FROM json_each(?3)")
    .bind(JSON.stringify({ ...msg, tipo }), agora(), JSON.stringify(insc)).run();
  env.__ctx?.waitUntil?.(processarFila(env, 8).catch(e => console.error("push", e)));
  return insc.length;
}
/** Uma mensagem diferente para cada pessoa ({id, msg, chave}), com o mesmo número de consultas para 1 ou 40 pessoas. */
async function notificarCada(env, tipo, itens) {
  const ligado = await env.DB.prepare("SELECT valor FROM config WHERE chave = 'modulo_notificacoes'").first();
  if (Number(ligado?.valor ?? 0) !== 1 || !itens.length) return 0;
  const novas = await env.DB.prepare("INSERT OR IGNORE INTO notif_enviadas (chave, quando) SELECT value, ?1 FROM json_each(?2) WHERE 1 RETURNING chave")
    .bind(agora(), JSON.stringify(itens.map(x => x.chave))).all();
  const ok = new Set(novas.results.map(x => x.chave)), envia = new Map(itens.filter(x => ok.has(x.chave)).map(x => [x.id, x.msg]));
  const alvos = await env.DB.prepare(
    `SELECT i.id, i.jogador_id, p.prefs FROM push_inscricoes i JOIN acessos a ON a.jogador_id = i.jogador_id AND a.status = 'aprovado'
       JOIN jogadores j ON j.id = i.jogador_id AND j.ativo = 1 LEFT JOIN notif_prefs p ON p.jogador_id = i.jogador_id
      WHERE i.jogador_id IN (SELECT value FROM json_each(?))`).bind(JSON.stringify([...envia.keys()])).all();
  const fila = alvos.results.filter(x => prefAtiva(x.prefs, tipo)).map(x => ({ i: x.id, m: JSON.stringify({ ...envia.get(x.jogador_id), tipo }) }));
  if (!fila.length) return 0;
  await env.DB.prepare("INSERT INTO notif_fila (inscricao_id, mensagem, criado_em) SELECT value->>'i', value->>'m', ?1 FROM json_each(?2)").bind(agora(), JSON.stringify(fila)).run();
  env.__ctx?.waitUntil?.(processarFila(env, 8).catch(e => console.error("push", e)));
  return fila.length;
}
/** Envia o que está na fila (poucos por vez, por causa do limite de CPU do plano gratuito). */
async function processarFila(env, max = 10) {
  const r = await env.DB.prepare(
    `SELECT f.id, f.mensagem, f.tentativas, i.id AS insc, i.endpoint, i.p256dh, i.auth FROM notif_fila f
       JOIN push_inscricoes i ON i.id = f.inscricao_id ORDER BY f.id LIMIT ?`).bind(max).all();
  if (!r.results.length) return 0;
  // tira da fila antes de enviar, para dois envios ao mesmo tempo não repetirem a mensagem
  await env.DB.prepare("DELETE FROM notif_fila WHERE id IN (SELECT value FROM json_each(?))").bind(JSON.stringify(r.results.map(x => x.id))).run();
  const chaves = await chavesVapid(env);
  const url = await env.DB.prepare("SELECT valor FROM config WHERE chave = 'app_url'").first();
  const contato = url?.valor || "https://mvmf-app.workers.dev";
  const ok = [], mortas = [], repetir = [];
  for (const x of r.results) {
    let st = 0;
    try { st = await enviarPush(x, JSON.parse(x.mensagem), chaves, contato); } catch (e) { console.error("push", e); }
    if (st >= 200 && st < 300) ok.push(x.insc);
    else if (st === 404 || st === 410) mortas.push(x.insc);
    else if (x.tentativas < 3) repetir.push(x);
  }
  const st = [];
  if (ok.length) st.push(env.DB.prepare("UPDATE push_inscricoes SET ultimo_ok = ? WHERE id IN (SELECT value FROM json_each(?))").bind(agora(), JSON.stringify(ok)));
  if (mortas.length) st.push(env.DB.prepare("DELETE FROM push_inscricoes WHERE id IN (SELECT value FROM json_each(?))").bind(JSON.stringify(mortas)));
  for (const x of repetir) st.push(env.DB.prepare("INSERT INTO notif_fila (inscricao_id, mensagem, criado_em, tentativas) VALUES (?, ?, ?, ?)").bind(x.insc, x.mensagem, agora(), x.tentativas + 1));
  if (st.length) await env.DB.batch(st);
  return r.results.length;
}
const avisarCraque = (env, g) => notificar(env, null, "craque", { titulo: `⭐ Saiu o craque da rodada de ${dataCurta(g.data)}`, corpo: "Veja o card, o artilheiro, o paredão e o resumo da rodada.", url: "/#jogos" }, "craque:" + g.id);
/** Quais destes jogos (votação já encerrada) têm craque da rodada. */
async function jogosComCraque(env, ids) {
  const lista = JSON.stringify(ids);
  const [jogos, part, votos] = await env.DB.batch([
    env.DB.prepare("SELECT id, data FROM jogos WHERE id IN (SELECT value FROM json_each(?))").bind(lista),
    env.DB.prepare("SELECT jogo_id, jogador_id, time, goleiro, gols, gols_contra FROM participacoes WHERE jogo_id IN (SELECT value FROM json_each(?))").bind(lista),
    env.DB.prepare("SELECT jogo_id, avaliado_id, nota FROM votos WHERE jogo_id IN (SELECT value FROM json_each(?))").bind(lista),
  ]);
  const config = await lerConfigObj(env);
  return new Set(craquesDasRodadas({ jogos: jogos.results, participacoes: part.results, votos: votos.results, config }).map(c => c.jogo_id));
}
async function adminAvisarCraque(env, jogoId) {
  const g = await env.DB.prepare("SELECT id, data, votacao_ate FROM jogos WHERE id = ? AND status = 'finalizado'").bind(jogoId).first();
  if (!g) falha(404, "Jogo finalizado não encontrado.");
  if (!g.votacao_ate || g.votacao_ate > agora()) falha(400, "A votação deste jogo ainda não encerrou.");
  if (!(await jogosComCraque(env, [g.id])).has(g.id)) falha(400, "Este jogo não tem craque: ninguém recebeu o mínimo de votos.");
  const ligado = await env.DB.prepare("SELECT valor FROM config WHERE chave = 'modulo_notificacoes'").first();
  if (Number(ligado?.valor ?? 0) !== 1) falha(400, "As notificações estão desligadas nas Configurações.");
  if (await env.DB.prepare("SELECT 1 AS x FROM notif_enviadas WHERE chave = ?").bind("craque:" + g.id).first()) falha(409, "O aviso deste jogo já foi enviado.");
  const aparelhos = await avisarCraque(env, g);
  return json({ ok: true, aparelhos });
}
/** Roda a cada minuto (cron): lista aberta, lembretes, craque e o envio da fila. */
async function tarefasAgendadas(env) {
  const cfg = await lerConfigTexto(env);
  if (num(cfg.modulo_notificacoes, 0) === 1) {
    const t = agora();
    if (num(cfg.modulo_presenca, 0) === 1) {
      const { R, pres } = await dadosLista(env, null);
      if (situacaoLista(R, t) === "aberta") {
        await notificar(env, null, "lista_aberta", { titulo: `✋ Lista de ${dataCurta(R.data)} aberta`, corpo: "Confirme se você vai jogar.", url: "/#presenca" }, "lista:" + R.data);
        const h = num(cfg.notif_lembrete_presenca_horas, 26);
        if (Date.now() >= Date.parse(R.fecha_em) - h * 3600000) {
          const responderam = new Set(pres.map(x => x.jogador_id));
          const fixos = await env.DB.prepare("SELECT id FROM jogadores WHERE ativo = 1 AND tipo = 'Fixo'").all();
          await notificar(env, fixos.results.map(x => x.id).filter(id => !responderam.has(id)), "lembrete_presenca",
            { titulo: "✋ Você ainda não respondeu a lista", corpo: `Jogo de ${dataCurta(R.data)}. A lista fecha ${new Date(R.fecha_em).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", weekday: "long", hour: "2-digit", minute: "2-digit" })}.`, url: "/#presenca" },
            "lembrete-lista:" + R.data);
        }
      }
    }
    const hv = num(cfg.notif_lembrete_voto_horas, 12);
    const limite = new Date(Date.now() + hv * 3600000).toISOString(), ontem = new Date(Date.now() - 86400000).toISOString();
    const [abertas, fechadas] = await env.DB.batch([
      env.DB.prepare("SELECT id, data FROM jogos WHERE status = 'finalizado' AND votacao_ate > ?1 AND votacao_ate <= ?2").bind(t, limite),
      env.DB.prepare("SELECT id, data FROM jogos WHERE status = 'finalizado' AND votacao_ate <= ?1 AND votacao_ate > ?2").bind(t, ontem),
    ]);
    for (const g of abertas.results) {
      const falta = await env.DB.prepare(
        `SELECT p.jogador_id FROM participacoes p JOIN jogadores j ON j.id = p.jogador_id
          WHERE p.jogo_id = ?1 AND j.tipo = 'Fixo' AND NOT EXISTS (SELECT 1 FROM votos v WHERE v.jogo_id = ?1 AND v.votante_id = p.jogador_id)`).bind(g.id).all();
      await notificar(env, falta.results.map(x => x.jogador_id), "lembrete_voto",
        { titulo: "🗳️ Falta o seu voto", corpo: `A votação do jogo de ${dataCurta(g.data)} fecha em breve.`, url: "/#votar" }, "lembrete-voto:" + g.id);
    }
    if (num(cfg.modulo_placar, 1) === 1) await avisarFimDoTempo(env, cfg);
    // automático desligado (padrão): o aviso só sai pelo botão em Administração › Votações
    if (num(cfg.notif_craque_automatico, 0) === 1 && fechadas.results.length) {
      const comCraque = await jogosComCraque(env, fechadas.results.map(g => g.id));
      for (const g of fechadas.results) if (comCraque.has(g.id)) await avisarCraque(env, g);
    }
  }
  await alertaChuva(env, cfg).catch(e => console.error("chuva", e));
  await processarFila(env, 10);
}
/* placar ao vivo: avisa por push que o tempo acabou (reserva do alarme da tela; o cron roda a cada minuto) */
async function avisarFimDoTempo(env, cfg) {
  const jogos = await env.DB.prepare(`SELECT id, vivo_inicio, vivo_acumulado, vivo_etapa, vivo_tempo_min, vivo_aviso FROM jogos
    WHERE status = 'escalado' AND vivo_inicio IS NOT NULL AND COALESCE(vivo_etapa, '1T') IN ('1T', '2T') AND COALESCE(vivo_aviso, 0) >= 0`).all();
  const fim = jogos.results.filter(g => segundosJogo(g) >= avisoJogo(g, cfg.placar_tempo_min));
  if (!fim.length) return;
  const ac = await env.DB.prepare(`SELECT a.jogador_id, a.papel, p.sistema, p.permissoes FROM acessos a
    LEFT JOIN perfis p ON p.id = COALESCE(a.perfil_id, (SELECT id FROM perfis WHERE sistema = 'jogador')) WHERE a.status = 'aprovado'`).all();
  const marcam = new Set(ac.results.filter(x => x.papel === "admin" || x.sistema === "admin" || lerPerms(x.permissoes).some(k => PERM_MARCAR.includes(k))).map(x => x.jogador_id));
  for (const g of fim) {
    const aviso = avisoJogo(g, cfg.placar_tempo_min), et = g.vivo_etapa === "2T" ? "2º" : "1º";
    await notificar(env, null, "fim_tempo", { titulo: `⏰ Fim do ${et} tempo`, corpo: `Passou de ${Math.floor(aviso / 60)} min. O relógio continua correndo até alguém pausar.`, url: "/#placar" },
      `fim-tempo:${g.id}:${g.vivo_etapa || "1T"}:${aviso}`, marcam);
  }
}
/* avisa quem saiu da fila e entrou na lista por causa desta mudança */
async function comAvisoDaFila(env, data, quemMudou, mudar) {
  const confirmados = async () => { const { L } = await dadosLista(env, data); return new Set([...L.linha, ...L.goleiros].map(x => x.id)); };
  const antes = await confirmados();
  await mudar();
  const depois = await confirmados();
  const entraram = [...depois].filter(id => !antes.has(id) && id !== quemMudou);
  if (entraram.length) await notificar(env, entraram, "fila", { titulo: "🎉 Abriu vaga!", corpo: `Você saiu da fila e está na lista do jogo de ${dataCurta(data)}.`, url: "/#presenca" });
}
async function pushInscrever(env, u, b, origem, ua) {
  const e = String(b.endpoint || ""), k = b.keys || {};
  if (!/^https:\/\//.test(e) || !k.p256dh || !k.auth) falha(400, "Inscrição inválida.");
  const aparelho = /iPhone|iPad/.test(ua || "") ? "iPhone" : /Android/.test(ua || "") ? "Android" : "Computador";
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO push_inscricoes (jogador_id, endpoint, p256dh, auth, aparelho, criado_em) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
      ON CONFLICT(endpoint) DO UPDATE SET jogador_id = ?1, p256dh = ?3, auth = ?4, aparelho = ?5`).bind(u.id, e, k.p256dh, k.auth, aparelho, agora()),
    env.DB.prepare("INSERT INTO config (chave, valor, descricao) VALUES ('app_url', ?1, 'Endereço do app (contato das notificações)') ON CONFLICT(chave) DO UPDATE SET valor = ?1").bind(origem),
  ]);
  return json({ ok: true });
}
async function pushSair(env, u, b) {
  await env.DB.prepare("DELETE FROM push_inscricoes WHERE endpoint = ? AND jogador_id = ?").bind(String(b.endpoint || ""), u.id).run();
  return json({ ok: true });
}
async function pushPrefs(env, u) {
  const [p, n, cfg] = await env.DB.batch([
    env.DB.prepare("SELECT prefs FROM notif_prefs WHERE jogador_id = ?").bind(u.id),
    env.DB.prepare("SELECT aparelho FROM push_inscricoes WHERE jogador_id = ?").bind(u.id),
    env.DB.prepare("SELECT valor FROM config WHERE chave = 'modulo_notificacoes'"),
  ]);
  const prefs = p.results[0]?.prefs;
  return json({ modulo: Number(cfg.results[0]?.valor ?? 0) === 1, aparelhos: n.results.map(x => x.aparelho),
    tipos: TIPOS_NOTIF.map(([k, t]) => ({ k, t, on: prefAtiva(prefs, k, pode(u, ...PERM_MARCAR)) })) });
}
async function pushSalvarPrefs(env, u, b) {
  const p = Object.fromEntries(TIPOS_NOTIF.filter(([k]) => k in (b || {})).map(([k]) => [k, !!b[k]]));
  await env.DB.prepare("INSERT INTO notif_prefs (jogador_id, prefs) VALUES (?1, ?2) ON CONFLICT(jogador_id) DO UPDATE SET prefs = ?2").bind(u.id, JSON.stringify(p)).run();
  return json({ ok: true });
}
async function pushTeste(env, u) {
  const insc = await env.DB.prepare("SELECT id FROM push_inscricoes WHERE jogador_id = ?").bind(u.id).all();
  if (!insc.results.length) falha(400, "Este celular ainda não ativou as notificações.");
  await env.DB.prepare("INSERT INTO notif_fila (inscricao_id, mensagem, criado_em) SELECT value, ?1, ?2 FROM json_each(?3)")
    .bind(JSON.stringify({ titulo: "🔔 Teste do MVMF", corpo: "As notificações estão funcionando neste celular.", url: "/" }), agora(), JSON.stringify(insc.results.map(x => x.id))).run();
  const n = await processarFila(env, 8);
  return json({ ok: true, enviados: n });
}
async function adminAviso(env, adm, b) {
  const titulo = String(b.titulo || "").trim().slice(0, 60), corpoTxt = String(b.corpo || "").trim().slice(0, 240);
  if (!titulo && !corpoTxt) falha(400, "Escreva o aviso.");
  const n = await notificar(env, null, "avisos", { titulo: "📣 " + (titulo || "Aviso do MVMF"), corpo: corpoTxt, url: "/" });
  await logar(env, adm.id, "aviso");
  return json({ ok: true, aparelhos: n });
}

/* ------------------------------------------------------------------ placar ao vivo */
const COL_LANCE = { gol: "gols", gol_contra: "gols_contra", assistencia: "assistencias", defesa: "defesas" };
const segundosJogo = g => (g.vivo_acumulado || 0) + (g.vivo_inicio ? Math.max(0, Math.floor((Date.now() - Date.parse(g.vivo_inicio)) / 1000)) : 0);
const ETAPAS = ["1T", "INT", "2T", "FIM"];
/* duração do tempo (min) e segundo em que o alarme toca no tempo atual (-1 = sem alarme) */
const tempoMinJogo = (g, padrao) => Math.max(1, Math.min(90, g.vivo_tempo_min || num(padrao, 20)));
const avisoJogo = (g, padrao) => g.vivo_aviso == null ? tempoMinJogo(g, padrao) * 60 : g.vivo_aviso;
const tempoDaEtapa = e => e === "2T" || e === "FIM" ? 2 : 1;
async function verPlacar(env, data, gestao) {
  const cols = "id, data, status, vivo_inicio, vivo_acumulado, vivo_ativo, vivo_etapa, vivo_seg1, vivo_tempo_min, vivo_aviso";
  const g = data
    ? await env.DB.prepare(`SELECT ${cols} FROM jogos WHERE data = ?`).bind(data).first()
    : await env.DB.prepare(`SELECT ${cols} FROM jogos WHERE status = 'escalado' AND vivo_ativo = 1 ORDER BY data DESC LIMIT 1`).first();
  if (!g) return json({ jogo: null });
  const [ps, ls, subs, cfg] = await env.DB.batch([
    env.DB.prepare(`SELECT p.jogador_id AS id, j.nome, j.tipo, j.pos_principal, p.time, p.goleiro, p.titular, p.capitao,
        COALESCE(p.em_campo, CASE WHEN p.goleiro = 1 OR p.titular IS NULL OR p.titular <> 0 THEN 1 ELSE 0 END) AS em_campo,
        p.gols, p.gols_contra, p.assistencias, p.defesas
      FROM participacoes p JOIN jogadores j ON j.id = p.jogador_id WHERE p.jogo_id = ? ORDER BY p.goleiro DESC, p.ordem`).bind(g.id),
    env.DB.prepare("SELECT l.id, l.tipo, l.jogador_id, l.time, l.minuto, l.tempo, l.ref_id, l.criado_em, j.nome FROM lances l JOIN jogadores j ON j.id = l.jogador_id WHERE l.jogo_id = ? ORDER BY l.id").bind(g.id),
    env.DB.prepare(`SELECT s.id, s.time, s.sai_id, s.entra_id, s.tempo, s.minuto, s.criado_em, a.nome AS sai, b.nome AS entra FROM substituicoes s
      JOIN jogadores a ON a.id = s.sai_id JOIN jogadores b ON b.id = s.entra_id WHERE s.jogo_id = ? ORDER BY s.id`).bind(g.id),
    env.DB.prepare("SELECT chave, valor FROM config WHERE chave IN ('placar_assistencias', 'placar_defesas', 'placar_substituicao', 'placar_tempo_min')"),
  ]);
  const c = Object.fromEntries(cfg.results.map(x => [x.chave, x.valor]));
  const pl = t => ps.results.filter(p => p.time === t).reduce((a, p) => a + p.gols, 0) + ps.results.filter(p => p.time !== t).reduce((a, p) => a + p.gols_contra, 0);
  // placar do 1º tempo: gols e gols contra marcados no 1º tempo
  const l1 = ls.results.filter(l => l.tempo === 1);
  const p1 = t => l1.filter(l => l.tipo === "gol" && l.time === t).length + l1.filter(l => l.tipo === "gol_contra" && l.time !== t).length;
  return json({ jogo: { id: g.id, data: g.data, status: g.status, ativo: !!g.vivo_ativo, rodando: !!g.vivo_inicio, segundos: segundosJogo(g),
      etapa: ETAPAS.includes(g.vivo_etapa) ? g.vivo_etapa : "1T", seg1: g.vivo_seg1 || 0, azul: pl("Azul"), verde: pl("Verde"),
      primeiro: { azul: p1("Azul"), verde: p1("Verde") }, tempo_min: tempoMinJogo(g, c.placar_tempo_min), aviso: avisoJogo(g, c.placar_tempo_min) },
    jogadores: ps.results, lances: ls.results, substituicoes: subs.results, gestao,
    opcoes: { assistencias: num(c.placar_assistencias, 1) === 1, defesas: num(c.placar_defesas, 0) === 1, substituicao: num(c.placar_substituicao, 0) === 1 } });
}
async function desfazerSubstituicao(env, jogoId, s) {
  await env.DB.batch([
    env.DB.prepare("UPDATE participacoes SET em_campo = CASE jogador_id WHEN ? THEN 1 ELSE 0 END WHERE jogo_id = ? AND jogador_id IN (?, ?)")
      .bind(s.sai_id, jogoId, s.sai_id, s.entra_id),
    env.DB.prepare("DELETE FROM substituicoes WHERE id = ?").bind(s.id),
  ]);
}
async function adminPlacar(env, adm, m, data, acao, lanceId, req) {
  dataValida(data);
  const g = await env.DB.prepare("SELECT id, data, status, vivo_inicio, vivo_acumulado, vivo_etapa, vivo_tempo_min, vivo_aviso FROM jogos WHERE data = ?").bind(data).first();
  if (!g) falha(404, "Esse jogo ainda não tem times publicados.");
  const etapa = ETAPAS.includes(g.vivo_etapa) ? g.vivo_etapa : "1T";
  if (m === "GET") return verPlacar(env, data, true);
  if (g.status !== "escalado") falha(409, "Esse jogo já foi encerrado. Para corrigir, use Lançar jogo.");
  const b = m === "DELETE" ? {} : await req.json().catch(() => ({}));
  if (acao === "relogio") {
    const seg = segundosJogo(g);
    const U = (sql, ...v) => env.DB.prepare(sql).bind(...v, g.id);
    const padrao = (await env.DB.prepare("SELECT valor FROM config WHERE chave = 'placar_tempo_min'").first())?.valor;
    const aviso = avisoJogo(g, padrao), minutos = Math.round(+b.minutos);
    // pausar depois do fim do tempo desliga o alarme desse tempo
    const avisoPausa = aviso >= 0 && seg >= aviso ? -1 : g.vivo_aviso;
    const st = b.acao === "iniciar" ? (etapa === "INT" || etapa === "FIM" ? null : U("UPDATE jogos SET vivo_inicio = COALESCE(vivo_inicio, ?), vivo_ativo = 1 WHERE id = ?", agora()))
      : b.acao === "pausar" ? U("UPDATE jogos SET vivo_acumulado = ?, vivo_inicio = NULL, vivo_aviso = ? WHERE id = ?", seg, avisoPausa)
      : b.acao === "zerar" ? U("UPDATE jogos SET vivo_acumulado = 0, vivo_inicio = NULL, vivo_aviso = NULL WHERE id = ?")
      // duração do tempo neste jogo (o alarme volta a contar pela nova duração)
      : b.acao === "duracao" && minutos >= 1 && minutos <= 90 ? U("UPDATE jogos SET vivo_tempo_min = ?, vivo_aviso = NULL WHERE id = ?", minutos)
      // mais tempo: cala o alarme e avisa de novo daqui a 5 minutos
      : b.acao === "mais_tempo" && (etapa === "1T" || etapa === "2T") ? U("UPDATE jogos SET vivo_aviso = ? WHERE id = ?", Math.max(seg, aviso) + 300)
      // encerrar o tempo: 1º → intervalo; 2º → fim (falta confirmar o jogo)
      : b.acao === "fim_tempo" && etapa === "1T" ? U("UPDATE jogos SET vivo_etapa = 'INT', vivo_seg1 = ?, vivo_acumulado = ?, vivo_inicio = NULL, vivo_ativo = 1 WHERE id = ?", seg, seg)
      : b.acao === "fim_tempo" && etapa === "2T" ? U("UPDATE jogos SET vivo_etapa = 'FIM', vivo_acumulado = ?, vivo_inicio = NULL WHERE id = ?", seg)
      // 2º tempo começa do zero
      : b.acao === "iniciar_2t" && etapa === "INT" ? U("UPDATE jogos SET vivo_etapa = '2T', vivo_acumulado = 0, vivo_inicio = ?, vivo_ativo = 1, vivo_aviso = NULL WHERE id = ?", agora())
      // voltar: intervalo → 1º tempo, fim → 2º tempo (pausado, continua de onde parou)
      : b.acao === "voltar" && etapa === "INT" ? U("UPDATE jogos SET vivo_etapa = '1T', vivo_aviso = -1 WHERE id = ?")
      : b.acao === "voltar" && etapa === "FIM" ? U("UPDATE jogos SET vivo_etapa = '2T', vivo_aviso = -1 WHERE id = ?") : null;
    if (!st) falha(400, "Ação inválida agora.");
    await st.run();
    return verPlacar(env, data, true);
  }
  if (acao === "substituicao" && m === "POST") {
    const [sai, entra] = await Promise.all([+b.sai_id || 0, +b.entra_id || 0].map(id => env.DB.prepare(
      `SELECT jogador_id, time, COALESCE(em_campo, CASE WHEN goleiro = 1 OR titular IS NULL OR titular <> 0 THEN 1 ELSE 0 END) AS campo
       FROM participacoes WHERE jogo_id = ? AND jogador_id = ?`).bind(g.id, id).first()));
    if (!sai || !entra || sai.time !== entra.time) falha(400, "Escolha quem sai e quem entra no mesmo time.");
    if (!sai.campo || entra.campo) falha(400, "Quem sai precisa estar em campo e quem entra, no banco.");
    await env.DB.batch([
      env.DB.prepare("INSERT INTO substituicoes (jogo_id, time, sai_id, entra_id, tempo, minuto, por_id, criado_em) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
        .bind(g.id, sai.time, sai.jogador_id, entra.jogador_id, tempoDaEtapa(etapa), Math.floor(segundosJogo(g) / 60) + 1, adm.id, agora()),
      env.DB.prepare("UPDATE participacoes SET em_campo = CASE jogador_id WHEN ? THEN 0 ELSE 1 END WHERE jogo_id = ? AND jogador_id IN (?, ?)")
        .bind(sai.jogador_id, g.id, sai.jogador_id, entra.jogador_id),
      env.DB.prepare("UPDATE jogos SET vivo_ativo = 1 WHERE id = ?").bind(g.id),
    ]);
    return verPlacar(env, data, true);
  }
  if (acao === "substituicao" && m === "DELETE") {
    const s = await env.DB.prepare("SELECT * FROM substituicoes WHERE id = ? AND jogo_id = ?").bind(+lanceId || 0, g.id).first();
    if (!s) falha(404, "Substituição não encontrada.");
    await desfazerSubstituicao(env, g.id, s);
    return verPlacar(env, data, true);
  }
  if (acao === "lance" && m === "POST") {
    const col = COL_LANCE[b.tipo];
    if (!col) falha(400, "Lance inválido.");
    const p = await env.DB.prepare("SELECT time FROM participacoes WHERE jogo_id = ? AND jogador_id = ?").bind(g.id, +b.jogador_id || 0).first();
    if (!p) falha(400, "Esse jogador não está no jogo.");
    const minuto = Math.floor(segundosJogo(g) / 60) + 1;
    await env.DB.batch([
      env.DB.prepare("INSERT INTO lances (jogo_id, tipo, jogador_id, time, minuto, tempo, ref_id, por_id, criado_em) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .bind(g.id, b.tipo, +b.jogador_id, p.time, minuto, tempoDaEtapa(etapa), b.ref_id ? +b.ref_id : null, adm.id, agora()),
      env.DB.prepare(`UPDATE participacoes SET ${col} = ${col} + 1 WHERE jogo_id = ? AND jogador_id = ?`).bind(g.id, +b.jogador_id),
      env.DB.prepare("UPDATE jogos SET vivo_ativo = 1 WHERE id = ?").bind(g.id),
    ]);
    return verPlacar(env, data, true);
  }
  if (acao === "lance" && m === "DELETE") {
    const alvo = lanceId ? await env.DB.prepare("SELECT * FROM lances WHERE id = ? AND jogo_id = ?").bind(+lanceId, g.id).first()
      : await env.DB.prepare("SELECT * FROM lances WHERE jogo_id = ? ORDER BY id DESC LIMIT 1").bind(g.id).first();
    // "desfazer último": se a última coisa foi uma substituição, desfaz ela
    if (!lanceId) {
      const s = await env.DB.prepare("SELECT * FROM substituicoes WHERE jogo_id = ? ORDER BY id DESC LIMIT 1").bind(g.id).first();
      if (s && (!alvo || s.criado_em > alvo.criado_em)) { await desfazerSubstituicao(env, g.id, s); return verPlacar(env, data, true); }
    }
    if (!alvo) falha(404, "Nenhum lance para desfazer.");
    // desfaz o lance e a assistência ligada a ele
    const ligados = (await env.DB.prepare("SELECT * FROM lances WHERE ref_id = ?").bind(alvo.id).all()).results;
    const sts = [];
    for (const l of [alvo, ...ligados]) {
      sts.push(env.DB.prepare(`UPDATE participacoes SET ${COL_LANCE[l.tipo]} = MAX(0, ${COL_LANCE[l.tipo]} - 1) WHERE jogo_id = ? AND jogador_id = ?`).bind(g.id, l.jogador_id));
      sts.push(env.DB.prepare("DELETE FROM lances WHERE id = ?").bind(l.id));
    }
    await env.DB.batch(sts);
    return verPlacar(env, data, true);
  }
  if (acao === "jogador" && m === "POST") {
    const j = await env.DB.prepare("SELECT id FROM jogadores WHERE id = ?").bind(+b.jogador_id || 0).first();
    if (!j || !["Azul", "Verde"].includes(b.time)) falha(400, "Escolha o jogador e o time.");
    await env.DB.prepare(`INSERT INTO participacoes (jogo_id, jogador_id, time, goleiro, titular, ordem)
      VALUES (?1, ?2, ?3, 0, 0, (SELECT COALESCE(MAX(ordem), 0) + 1 FROM participacoes WHERE jogo_id = ?1))
      ON CONFLICT DO NOTHING`).bind(g.id, j.id, b.time).run();
    return verPlacar(env, data, true);
  }
  if (acao === "encerrar" && m === "POST") {
    await env.DB.prepare("UPDATE jogos SET status = 'finalizado', vivo_etapa = 'FIM', vivo_acumulado = ?, vivo_inicio = NULL, atualizado_em = datetime('now') WHERE id = ?").bind(segundosJogo(g), g.id).run();
    await abrirVotacaoAuto(env, data);
    await logar(env, adm.id, "placar:encerrou:" + data);
    return json({ ok: true });
  }
  falha(404, "Rota não encontrada.");
}

/* ------------------------------------------------------------------ previsão do tempo e agenda */
const CLIMA = [[0, "☀️", "Céu limpo"], [1, "🌤️", "Poucas nuvens"], [2, "⛅", "Parcialmente nublado"], [3, "☁️", "Nublado"], [45, "🌫️", "Neblina"], [48, "🌫️", "Neblina"],
  [51, "🌦️", "Garoa fraca"], [53, "🌦️", "Garoa"], [55, "🌧️", "Garoa forte"], [56, "🌧️", "Garoa congelante"], [57, "🌧️", "Garoa congelante"],
  [61, "🌦️", "Chuva fraca"], [63, "🌧️", "Chuva"], [65, "🌧️", "Chuva forte"], [66, "🌧️", "Chuva congelante"], [67, "🌧️", "Chuva congelante"],
  [71, "🌨️", "Neve"], [73, "🌨️", "Neve"], [75, "🌨️", "Neve"], [77, "🌨️", "Neve"], [80, "🌦️", "Pancadas de chuva"], [81, "🌧️", "Pancadas de chuva"],
  [82, "⛈️", "Pancadas fortes"], [85, "🌨️", "Neve"], [86, "🌨️", "Neve"], [95, "⛈️", "Trovoadas"], [96, "⛈️", "Trovoadas com granizo"], [99, "⛈️", "Trovoadas com granizo"]];
const clima = c => { const x = CLIMA.find(k => k[0] === c) || [c, "🌡️", ""]; return { icone: x[1], texto: x[2] }; };
async function buscaJson(u, ttl = 1800) {
  const cache = typeof caches !== "undefined" ? caches.default : null;
  const chave = new Request(u);
  if (cache) { const r = await cache.match(chave); if (r) return r.json(); }
  const r = await fetch(u, { headers: { "user-agent": "MVMF-app (futebol semanal)", "accept-language": "pt-BR" } });
  if (!r.ok) throw new ErroHttp(502, "O serviço de previsão não respondeu. Tente de novo mais tarde.");
  const dados = await r.json();
  if (cache) await cache.put(chave, new Response(JSON.stringify(dados), { headers: { "content-type": "application/json", "cache-control": `max-age=${ttl}` } })).catch(() => {});
  return dados;
}
/* procura o local pelo nome ou endereço (OpenStreetMap; se nada vier, o geocoding do Open-Meteo) */
async function buscarLocal(q) {
  q = String(q || "").trim();
  if (q.length < 3) falha(400, "Digite o nome ou o endereço do local.");
  let r = [];
  try {
    const os = await buscaJson(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&accept-language=pt-BR&q=${encodeURIComponent(q)}`, 86400);
    r = os.map(x => ({ nome: x.display_name, lat: +x.lat, lon: +x.lon }));
  } catch (e) {}
  if (!r.length) {
    const om = await buscaJson(`https://geocoding-api.open-meteo.com/v1/search?count=6&language=pt&name=${encodeURIComponent(q)}`, 86400).catch(() => ({}));
    r = (om.results || []).map(x => ({ nome: [x.name, x.admin2, x.admin1, x.country].filter(Boolean).join(", "), lat: x.latitude, lon: x.longitude }));
  }
  return json({ locais: r });
}
async function adminSalvarLocal(env, b) {
  const nome = String(b.nome || "").trim().slice(0, 160), lat = Number(b.lat), lon = Number(b.lon);
  if (nome && (!isFinite(lat) || !isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180)) falha(400, "Escolha um dos locais encontrados.");
  await env.DB.prepare(`UPDATE config SET valor = CASE chave WHEN 'jogo_local' THEN ?1 WHEN 'jogo_lat' THEN ?2 ELSE ?3 END WHERE chave IN ('jogo_local', 'jogo_lat', 'jogo_lon')`)
    .bind(nome, nome ? String(lat) : "", nome ? String(lon) : "").run();
  return json({ ok: true });
}
/* previsão para o horário do próximo jogo (null fora da janela de dias ou sem local) */
async function previsaoDoJogo(env, cfg) {
  if (num(cfg.modulo_previsao, 0) !== 1 || cfg.jogo_lat === "" || cfg.jogo_lat == null) return null;
  const data = await dataDoProximoJogo(env, cfg), fuso = num(cfg.fuso_horas, -3);
  const inicio = Date.parse(instanteLocal(data, 0, cfg.jogo_hora || "08:00", fuso));
  if (inicio - Date.now() > num(cfg.previsao_dias, 3) * 86400000) return { data, cedo: true };
  const f = await buscaJson(`https://api.open-meteo.com/v1/forecast?latitude=${cfg.jogo_lat}&longitude=${cfg.jogo_lon}` +
    `&hourly=temperature_2m,precipitation_probability,weather_code,wind_speed_10m&timezone=America%2FSao_Paulo&start_date=${data}&end_date=${data}`);
  const hora = Number(String(cfg.jogo_hora || "08:00").split(":")[0]), dur = Math.max(1, Math.round(num(cfg.jogo_duracao, 2)));
  const idx = [...Array(dur).keys()].map(i => hora + i).filter(h => h < 24);
  const H = f.hourly || {};
  if (!H.time || !idx.length) return null;
  const mx = k => Math.max(...idx.map(i => H[k]?.[i] ?? 0));
  const c = clima(H.weather_code?.[idx[0]]);
  return { data, hora: cfg.jogo_hora, temp: Math.round(H.temperature_2m?.[idx[0]]), chuva: mx("precipitation_probability"), vento: Math.round(mx("wind_speed_10m")), ...c };
}
async function verPrevisao(env) {
  const cfg = await lerConfigTexto(env);
  const p = await previsaoDoJogo(env, cfg).catch(e => ({ erro: e.message }));
  return json({ modulo: num(cfg.modulo_previsao, 0) === 1, agenda: num(cfg.modulo_agenda, 0) === 1, local: cfg.jogo_local || "", previsao_dias: num(cfg.previsao_dias, 3), previsao: p });
}
/* evento semanal do jogo para o calendário do celular */
async function agendaIcs(env) {
  const cfg = await lerConfigTexto(env);
  const data = await dataDoProximoJogo(env, cfg), fuso = num(cfg.fuso_horas, -3);
  const ini = new Date(instanteLocal(data, 0, cfg.jogo_hora || "08:00", fuso)), fim = new Date(ini.getTime() + num(cfg.jogo_duracao, 2) * 3600000);
  const f = d => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const sem = (await env.DB.prepare("SELECT data FROM dias_sem_jogo WHERE data > ? ORDER BY data").bind(data).all()).results;
  const dias = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
  const txt = t => String(t).replace(/[\\;,]/g, m => "\\" + m).replace(/\n/g, "\\n");
  const ics = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//MVMF//Futebol//PT", "CALSCALE:GREGORIAN", "BEGIN:VEVENT",
    `UID:mvmf-jogo-semanal@mvmf`, `DTSTAMP:${f(new Date())}`, `DTSTART:${f(ini)}`, `DTEND:${f(fim)}`,
    `RRULE:FREQ=WEEKLY;BYDAY=${dias[num(cfg.jogo_dia, 6)]}`, "SUMMARY:⚽ Futebol MVMF",
    ...sem.map(x => `EXDATE:${f(new Date(instanteLocal(x.data, 0, cfg.jogo_hora || "08:00", fuso)))}`),
    cfg.jogo_local ? `LOCATION:${txt(cfg.jogo_local)}` : null, "DESCRIPTION:Confirme presença no app do MVMF.",
    "BEGIN:VALARM", "TRIGGER:-PT2H", "ACTION:DISPLAY", "DESCRIPTION:Futebol MVMF", "END:VALARM", "END:VEVENT", "END:VCALENDAR"].filter(Boolean).join("\r\n");
  return new Response(ics, { headers: { "content-type": "text/calendar; charset=utf-8", "content-disposition": 'attachment; filename="futebol-mvmf.ics"', "cache-control": "no-store" } });
}
/* no cron: avisa quem organiza se a chance de chuva no horário do jogo passar do limite (uma vez por jogo) */
async function alertaChuva(env, cfg) {
  const lim = num(cfg.previsao_alerta_chuva, 0);
  if (!lim || num(cfg.modulo_previsao, 0) !== 1 || !cfg.jogo_lat) return;
  const data = await dataDoProximoJogo(env, cfg);
  const ini = Date.parse(instanteLocal(data, 0, cfg.jogo_hora || "08:00", num(cfg.fuso_horas, -3)));
  if (ini - Date.now() > 36 * 3600000) return;
  const ja = await env.DB.prepare("SELECT 1 FROM notif_enviadas WHERE chave = ?").bind("chuva:" + data).first();
  if (ja) return;
  const p = await previsaoDoJogo(env, cfg).catch(() => null);
  if (!p || p.cedo || p.chuva < lim) return;
  const r = await env.DB.prepare(`SELECT a.jogador_id, a.papel, p.sistema, p.permissoes FROM acessos a LEFT JOIN perfis p ON p.id = a.perfil_id WHERE a.status = 'aprovado'`).all();
  const ids = r.results.filter(x => x.papel === "admin" || x.sistema === "admin" || lerPerms(x.permissoes).some(k => ["avisos", "sorteio", "presenca_gerenciar"].includes(k))).map(x => x.jogador_id);
  await notificar(env, ids, "avisos", { titulo: `🌧️ ${p.chuva}% de chance de chuva no jogo`, corpo: `${p.texto} · ${p.temp}° no horário do jogo de ${dataCurta(data)}. Se for cancelar, avise o grupo.`, url: "/#presenca" }, "chuva:" + data);
}

/* ------------------------------------------------------------------ financeiro */
const FORMAS = ["Pix", "Dinheiro", "Outro"];
const cent = v => Math.round(v * 100) / 100;
async function finCarregar(env) {
  const [cfg, regras, saldos, lanc, cats, jog] = await env.DB.batch([
    env.DB.prepare("SELECT chave, valor FROM config WHERE chave LIKE 'fin\\_%' ESCAPE '\\' OR chave IN ('modulo_financeiro', 'fuso_horas')"),
    env.DB.prepare("SELECT id, jogador_id, desde, valor, status FROM fin_mensalidades ORDER BY jogador_id, desde"),
    env.DB.prepare("SELECT jogador_id, valor FROM fin_saldos_iniciais"),
    env.DB.prepare("SELECT * FROM fin_lancamentos WHERE cancelado_em IS NULL ORDER BY data DESC, id DESC"),
    env.DB.prepare("SELECT id, nome, tipo, ativo FROM fin_categorias ORDER BY tipo, nome"),
    env.DB.prepare("SELECT id, nome, tipo, ativo FROM jogadores"),
  ]);
  const c = Object.fromEntries(cfg.results.map(x => [x.chave, x.valor]));
  const local = new Date(Date.now() + num(c.fuso_horas, -3) * 3600000).toISOString();
  const F = { c, regras: regras.results, saldos: Object.fromEntries(saldos.results.map(x => [x.jogador_id, x.valor])),
    lanc: lanc.results, cats: cats.results, jog: Object.fromEntries(jog.results.map(j => [j.id, j])),
    hoje: local.slice(0, 10), mesAtual: local.slice(0, 7), corte: c.fin_data_corte || "" };
  F.primeiroMes = primeiroMesCobrado(F.corte);
  F.catNome = Object.fromEntries(F.cats.map(x => [x.id, x.nome]));
  return F;
}
function finSituacao(F, jid, extra = 0) {
  const regras = F.regras.filter(r => r.jogador_id === jid);
  const pago = F.lanc.filter(l => l.tipo === "mensalidade" && l.jogador_id === jid).reduce((a, l) => a + l.valor, 0) + extra;
  return situacao({ regras, saldoInicial: Number(F.saldos[jid] || 0), pago, primeiroMes: F.primeiroMes, mesAtual: F.mesAtual });
}
function finMensalistas(F) {
  const ids = new Set([...F.regras.map(r => r.jogador_id), ...Object.keys(F.saldos).map(Number)]);
  return [...ids].filter(id => F.jog[id]).map(id => {
    const s = finSituacao(F, id);
    return { id, nome: F.jog[id].nome, tipo: F.jog[id].tipo, ...s, meses: s.meses.slice(-6) };
  }).filter(x => x.statusAtual !== "encerrada" || x.emAtraso > 0 || x.doMes > 0)
    .sort((a, b) => b.emAtraso - a.emAtraso || b.doMes - a.doMes || a.nome.localeCompare(b.nome));
}
function finCaixa(F, mensalistas) {
  const entra = l => l.tipo !== "despesa", pagoD = l => l.tipo === "despesa" && l.pago;
  const entradas = cent(F.lanc.filter(entra).reduce((a, l) => a + l.valor, 0));
  const saidas = cent(F.lanc.filter(pagoD).reduce((a, l) => a + l.valor, 0));
  const abertas = F.lanc.filter(l => l.tipo === "despesa" && !l.pago)
    .map(l => ({ id: l.id, valor: l.valor, descricao: l.descricao, categoria: F.catNome[l.categoria_id] || "", vencimento: l.vencimento }));
  const nomeCat = l => l.tipo === "mensalidade" ? "Mensalidades" : l.tipo === "convidado" ? "Convidados" : F.catNome[l.categoria_id] || "Outros";
  const meses = []; for (let i = 11; i >= 0; i--) meses.push(somaMes(F.mesAtual, -i));
  const porMes = meses.map(mes => {
    const doMes = F.lanc.filter(l => l.data.slice(0, 7) === mes && (entra(l) || pagoD(l)));
    const cats = {};
    for (const l of doMes) { const k = (entra(l) ? "+" : "-") + nomeCat(l); cats[k] = cent((cats[k] || 0) + l.valor); }
    return { mes, entradas: cent(doMes.filter(entra).reduce((a, l) => a + l.valor, 0)), saidas: cent(doMes.filter(pagoD).reduce((a, l) => a + l.valor, 0)),
      categorias: Object.entries(cats).map(([k, v]) => ({ tipo: k[0] === "+" ? "receita" : "despesa", nome: k.slice(1), valor: v })).sort((a, b) => b.valor - a.valor) };
  });
  const ano = F.mesAtual.slice(0, 4), gastosAno = {};
  for (const l of F.lanc) if (pagoD(l) && l.data.startsWith(ano)) gastosAno[nomeCat(l)] = cent((gastosAno[nomeCat(l)] || 0) + l.valor);
  return {
    saldo: cent(num(F.c.fin_caixa_inicial, 0) + entradas - saidas), inicial: num(F.c.fin_caixa_inicial, 0),
    aReceber: cent(mensalistas.reduce((a, x) => a + x.emAtraso, 0)),
    abertas, totalAbertas: cent(abertas.reduce((a, x) => a + x.valor, 0)), porMes,
    gastosAno: Object.entries(gastosAno).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([nome, valor]) => ({ nome, valor })),
  };
}
async function finPainel(env, u) {
  const F = await finCarregar(env);
  if (num(F.c.modulo_financeiro, 0) !== 1) return json({ modulo: false });
  const r = { modulo: true, configurado: !!F.corte, corte: F.corte, mesAtual: F.mesAtual, hoje: F.hoje,
    pix: { chave: F.c.fin_pix_chave || "", nome: F.c.fin_pix_nome || "" } };
  if (pode(u, "fin_propria")) {
    const tem = F.regras.some(x => x.jogador_id === u.id) || u.id in F.saldos;
    r.eu = { mensalista: tem, situacao: tem && F.corte ? finSituacao(F, u.id) : null,
      pagamentos: F.lanc.filter(l => l.jogador_id === u.id && l.tipo !== "despesa").slice(0, 24).map(l => ({ data: l.data, valor: l.valor, forma: l.forma, tipo: l.tipo })) };
  }
  if (pode(u, "fin_caixa", "fin_todos", "fin_lancar")) {
    const ms = F.corte ? finMensalistas(F) : [];
    if (pode(u, "fin_caixa", "fin_lancar")) r.caixa = finCaixa(F, ms);
    if (pode(u, "fin_todos", "fin_lancar")) r.todos = ms.map(x => ({ id: x.id, nome: x.nome, emAtraso: x.emAtraso, desde: x.desde, mesesAtraso: x.mesesAtraso,
      doMes: x.doMes, credito: x.credito, valorAtual: x.valorAtual, statusAtual: x.statusAtual, meses: x.meses }));
  }
  return json(r);
}
const dataOk = d => dataReal(d);
const mesOk = d => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(d || ""));
/* "70,50", "70.50", "1.200", "1.200,00" e "R$ 70" (mesma regra de valorDigitado no app) */
export function valorOk(v) {
  if (typeof v === "number") return isFinite(v) ? cent(v) : NaN;
  let t = String(v ?? "").replace(/R\$|\s/g, "").replace(/[−–]/g, "-");
  if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
  else if (/^-?\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, "");
  return /^-?(\d+\.?\d*|\.\d+)$/.test(t) ? cent(Number(t)) : NaN;
}
async function adminFin(env, adm, m, id, acao, url, req) {
  if (m === "GET" && !id) {
    const F = await finCarregar(env);
    const nome = i => F.jog[i]?.nome || "";
    return json({
      corte: F.corte, primeiroMes: F.primeiroMes, mesAtual: F.mesAtual, hoje: F.hoje, caixaInicial: num(F.c.fin_caixa_inicial, 0),
      pix: { chave: F.c.fin_pix_chave || "", nome: F.c.fin_pix_nome || "" }, categorias: F.cats,
      jogadores: Object.values(F.jog).filter(j => j.ativo).map(j => ({ id: j.id, nome: j.nome, tipo: j.tipo })).sort((a, b) => a.nome.localeCompare(b.nome)),
      regras: F.regras.map(r => ({ ...r, nome: nome(r.jogador_id) })), saldos: F.saldos,
      lancamentos: F.lanc.slice(0, 300).map(l => ({ id: l.id, tipo: l.tipo, data: l.data, valor: l.valor, forma: l.forma, descricao: l.descricao,
        pago: l.pago, vencimento: l.vencimento, nome: nome(l.jogador_id), categoria: F.catNome[l.categoria_id] || "", por: nome(l.por_id) })),
    });
  }
  if (m === "GET" && id === "previa") {
    const F = await finCarregar(env);
    const jid = +url.searchParams.get("jogador"), v = valorOk(url.searchParams.get("valor"));
    if (!F.jog[jid] || !(v > 0) || !F.corte) return json({ itens: [] });
    const a = finSituacao(F, jid), d = finSituacao(F, jid, v);
    const itens = [];
    d.meses.forEach((x, i) => { const dif = cent(x.pago - a.meses[i].pago); if (dif > 0) itens.push({ mes: x.mes, valor: dif, quita: x.falta === 0, vencido: x.vencido }); });
    d.adiantados.forEach(x => { const antes = a.adiantados.find(y => y.mes === x.mes)?.pago || 0; const dif = cent(x.pago - antes); if (dif > 0) itens.push({ mes: x.mes, valor: dif, quita: x.pago === x.valor, adianta: true }); });
    const resto = cent(d.credito - d.adiantados.reduce((s, x) => s + x.pago, 0) - (a.credito - a.adiantados.reduce((s, x) => s + x.pago, 0)));
    return json({ itens, resto, depois: { emAtraso: d.emAtraso, doMes: d.doMes, credito: d.credito } });
  }
  const b = m === "DELETE" ? {} : await corpo(req);
  if (id === "lancamentos" && m === "POST") {
    const tipo = b.tipo, v = valorOk(b.valor);
    if (!["mensalidade", "convidado", "receita", "despesa"].includes(tipo)) falha(400, "Tipo inválido.");
    if (!(v > 0)) falha(400, "Digite um valor maior que zero.");
    if (!dataOk(b.data)) falha(400, "Data inválida.");
    let jid = null, cat = null;
    if (tipo === "mensalidade" || tipo === "convidado") {
      const j = await env.DB.prepare("SELECT id FROM jogadores WHERE id = ?").bind(+b.jogador_id || 0).first();
      if (!j) falha(400, tipo === "convidado" ? "Escolha o convidado." : "Escolha quem pagou.");
      jid = j.id;
    } else {
      const c = await env.DB.prepare("SELECT id FROM fin_categorias WHERE id = ? AND tipo = ?").bind(+b.categoria_id || 0, tipo).first();
      if (!c) falha(400, "Escolha a categoria.");
      cat = c.id;
    }
    const corte = (await env.DB.prepare("SELECT valor FROM config WHERE chave = 'fin_data_corte'").first())?.valor;
    if (corte && b.data <= corte) falha(400, `Essa data já está no saldo inicial (corte em ${dataCurta(corte)}). Use uma data depois do corte.`);
    const pago = tipo === "despesa" ? (b.pago === false || b.pago === 0 ? 0 : 1) : 1;
    if (!pago && b.vencimento && !dataOk(b.vencimento)) falha(400, "Vencimento inválido.");
    await env.DB.prepare(`INSERT INTO fin_lancamentos (tipo, data, valor, jogador_id, categoria_id, forma, descricao, pago, vencimento, por_id, criado_em)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(tipo, b.data, v, jid, cat, FORMAS.includes(b.forma) ? b.forma : null,
      b.descricao ? String(b.descricao).trim().slice(0, 120) : null, pago, !pago && b.vencimento ? b.vencimento : null, adm.id, agora()).run();
    return json({ ok: true });
  }
  if (id === "lancamentos" && acao && m === "PUT") {
    if (!dataOk(b.data)) falha(400, "Data inválida.");
    const r = await env.DB.prepare("UPDATE fin_lancamentos SET pago = 1, data = ?, forma = COALESCE(?, forma) WHERE id = ? AND tipo = 'despesa' AND pago = 0 AND cancelado_em IS NULL")
      .bind(b.data, FORMAS.includes(b.forma) ? b.forma : null, +acao).run();
    if (!r.meta.changes) falha(404, "Despesa em aberto não encontrada.");
    return json({ ok: true });
  }
  if (id === "lancamentos" && acao && m === "DELETE") {
    const r = await env.DB.prepare("UPDATE fin_lancamentos SET cancelado_em = ?, cancelado_por = ? WHERE id = ? AND cancelado_em IS NULL").bind(agora(), adm.id, +acao).run();
    if (!r.meta.changes) falha(404, "Lançamento não encontrado.");
    await logar(env, adm.id, "fin:cancelou:" + acao);
    return json({ ok: true });
  }
  if (id === "categorias" && m === "POST") {
    const nome = String(b.nome || "").trim().replace(/\s+/g, " ").slice(0, 40);
    if (!nome || !["receita", "despesa"].includes(b.tipo)) falha(400, "Digite o nome e o tipo.");
    await env.DB.prepare("INSERT INTO fin_categorias (nome, tipo) VALUES (?, ?) ON CONFLICT(nome, tipo) DO UPDATE SET ativo = 1").bind(nome, b.tipo).run();
    return json({ ok: true });
  }
  if (id === "categorias" && acao && m === "PUT") {
    await env.DB.prepare("UPDATE fin_categorias SET ativo = ? WHERE id = ?").bind(b.ativo ? 1 : 0, +acao).run();
    return json({ ok: true });
  }
  if (id === "mensalidades" && acao && m === "PUT") {
    const j = await env.DB.prepare("SELECT id FROM jogadores WHERE id = ?").bind(+acao).first();
    if (!j) falha(404, "Jogador não encontrado.");
    if (!mesOk(b.desde)) falha(400, "Escolha o mês.");
    const status = ["ativa", "suspensa", "encerrada"].includes(b.status) ? b.status : "ativa";
    const v = status === "ativa" ? valorOk(b.valor) : 0;
    if (status === "ativa" && !(v > 0)) falha(400, "Digite o valor da mensalidade.");
    await env.DB.prepare("INSERT INTO fin_mensalidades (jogador_id, desde, valor, status) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(jogador_id, desde) DO UPDATE SET valor = ?3, status = ?4")
      .bind(j.id, b.desde, v, status).run();
    return json({ ok: true });
  }
  if (id === "regras" && acao && m === "DELETE") {
    await env.DB.prepare("DELETE FROM fin_mensalidades WHERE id = ?").bind(+acao).run();
    return json({ ok: true });
  }
  if (id === "pix" && m === "PUT") {
    await env.DB.prepare(`UPDATE config SET valor = CASE chave WHEN 'fin_pix_chave' THEN ?1 ELSE ?2 END WHERE chave IN ('fin_pix_chave', 'fin_pix_nome')`)
      .bind(String(b.chave || "").trim().slice(0, 120), String(b.nome || "").trim().slice(0, 80)).run();
    await logar(env, adm.id, "fin:pix");
    return json({ ok: true });
  }
  if (id === "inicio" && m === "PUT") {
    if (!dataOk(b.data_corte)) falha(400, "Digite a data de corte.");
    const caixa = valorOk(b.caixa_inicial);
    if (isNaN(caixa)) falha(400, "Digite o saldo do caixa.");
    const primeiro = primeiroMesCobrado(b.data_corte);
    const lista = (b.mensalistas || []).map(x => ({ j: +x.jogador_id, v: valorOk(x.valor || 0), s: valorOk(x.saldo || 0) }))
      .filter(x => x.j && !isNaN(x.v) && !isNaN(x.s) && x.v >= 0);
    // mudou a data de corte: as mensalidades da situação inicial acompanham o novo primeiro mês
    const antigo = primeiroMesCobrado((await env.DB.prepare("SELECT valor FROM config WHERE chave = 'fin_data_corte'").first())?.valor);
    await env.DB.batch([
      ...(antigo && antigo !== primeiro ? [env.DB.prepare("DELETE FROM fin_mensalidades WHERE desde = ? AND jogador_id IN (SELECT value->>'j' FROM json_each(?))").bind(antigo, JSON.stringify(lista))] : []),
      env.DB.prepare(`UPDATE config SET valor = CASE chave WHEN 'fin_data_corte' THEN ?1 ELSE ?2 END WHERE chave IN ('fin_data_corte', 'fin_caixa_inicial')`).bind(b.data_corte, String(caixa)),
      env.DB.prepare(`INSERT INTO fin_saldos_iniciais (jogador_id, valor) SELECT value->>'j', value->>'s' FROM json_each(?1)
        WHERE value->>'s' <> 0 OR value->>'v' > 0 ON CONFLICT(jogador_id) DO UPDATE SET valor = excluded.valor`).bind(JSON.stringify(lista)),
      env.DB.prepare(`DELETE FROM fin_saldos_iniciais WHERE jogador_id IN (SELECT value->>'j' FROM json_each(?1) WHERE value->>'s' = 0 AND value->>'v' = 0)`).bind(JSON.stringify(lista)),
      env.DB.prepare(`INSERT INTO fin_mensalidades (jogador_id, desde, valor, status) SELECT value->>'j', ?2, value->>'v', 'ativa' FROM json_each(?1)
        WHERE value->>'v' > 0 ON CONFLICT(jogador_id, desde) DO UPDATE SET valor = excluded.valor, status = 'ativa'`).bind(JSON.stringify(lista), primeiro),
      env.DB.prepare(`DELETE FROM fin_mensalidades WHERE desde = ?2 AND jogador_id IN (SELECT value->>'j' FROM json_each(?1) WHERE value->>'v' = 0)`).bind(JSON.stringify(lista), primeiro),
    ]);
    await logar(env, adm.id, "fin:inicio");
    return json({ ok: true, primeiroMes: primeiro });
  }
  falha(404, "Rota não encontrada.");
}

/* ------------------------------------------------------------------ admin: perfis de acesso */
async function adminListarPerfis(env) {
  const r = await env.DB.prepare(
    `SELECT p.id, p.nome, p.icone, p.sistema, p.permissoes, p.ordem,
            (SELECT COUNT(*) FROM acessos a WHERE a.perfil_id = p.id AND a.status = 'aprovado') AS pessoas,
            (SELECT group_concat(j.nome, ', ') FROM acessos a JOIN jogadores j ON j.id = a.jogador_id WHERE a.perfil_id = p.id AND a.status = 'aprovado') AS nomes
       FROM perfis p ORDER BY p.ordem, p.nome`
  ).all();
  return json({ permissoes: PERMISSOES, visitante: [...PERM_VISITANTE],
    perfis: r.results.map(p => ({ ...p, permissoes: p.sistema === "admin" ? [...CHAVES_PERM] : lerPerms(p.permissoes) })) });
}
async function adminSalvarPerfil(env, adm, id, b) {
  const nome = String(b.nome ?? "").trim().slice(0, 40);
  if (!nome) falha(400, "Dê um nome ao perfil.");
  const atual = id ? await env.DB.prepare("SELECT sistema, permissoes FROM perfis WHERE id = ?").bind(id).first() : null;
  if (id && !atual) falha(404, "Perfil não encontrado.");
  if (atual?.sistema === "admin") falha(400, "O perfil Administrador sempre pode tudo.");
  let perms = (Array.isArray(b.permissoes) ? b.permissoes : []).filter(k => CHAVES_PERM.has(k));
  if (atual?.sistema === "visitante") perms = perms.filter(k => PERM_VISITANTE.has(k));
  // quem não é administrador só dá permissões que ele mesmo tem (as que o perfil já tinha continuam)
  if (!adm.admin) { const tinha = new Set(lerPerms(atual?.permissoes)); if (perms.some(k => !adm.perms.has(k) && !tinha.has(k))) falha(403, "Você só pode dar permissões que o seu perfil tem."); }
  const icone = String(b.icone ?? "").trim().slice(0, 4) || "🔑";
  if (id) await env.DB.prepare("UPDATE perfis SET nome = ?, icone = ?, permissoes = ? WHERE id = ?").bind(nome, icone, JSON.stringify(perms), id).run();
  else await env.DB.prepare("INSERT INTO perfis (nome, icone, permissoes, ordem) VALUES (?, ?, ?, 50)").bind(nome, icone, JSON.stringify(perms)).run();
  return json({ ok: true });
}
async function adminExcluirPerfil(env, id) {
  const p = await env.DB.prepare("SELECT sistema FROM perfis WHERE id = ?").bind(id).first();
  if (!p) falha(404, "Perfil não encontrado.");
  if (p.sistema) falha(400, "Os perfis do app não podem ser excluídos; edite as permissões.");
  await env.DB.batch([
    env.DB.prepare("UPDATE acessos SET perfil_id = (SELECT id FROM perfis WHERE sistema = 'jogador') WHERE perfil_id = ?").bind(id),
    env.DB.prepare("DELETE FROM perfis WHERE id = ?").bind(id),
  ]);
  return json({ ok: true });
}
async function adminPerfilDoAcesso(env, adm, id, b) {
  const p = await env.DB.prepare("SELECT id, sistema FROM perfis WHERE id = ?").bind(+b.perfil_id).first();
  if (!p || p.sistema === "visitante") falha(400, "Perfil inválido.");
  if (id === adm.id && p.sistema !== "admin" && adm.admin) falha(400, "Você não pode tirar o seu próprio perfil de administrador.");
  if (id === adm.id && !adm.admin) falha(403, "Você não pode mudar o seu próprio perfil.");
  await protegerAdmin(env, adm, id);
  if (p.sistema === "admin" && !adm.admin) falha(403, "Só um administrador pode dar o perfil de administrador.");
  const r = await env.DB.prepare("UPDATE acessos SET perfil_id = ?, papel = ? WHERE jogador_id = ?").bind(p.id, p.sistema === "admin" ? "admin" : "jogador", id).run();
  if (!r.meta.changes) falha(404, "Esse jogador ainda não tem acesso ao app.");
  await logar(env, id, "perfil:" + p.id);
  return json({ ok: true });
}

async function adminLog(env) {
  const r = await env.DB.prepare(
    "SELECT l.quando, l.evento, j.nome FROM log_acessos l LEFT JOIN jogadores j ON j.id = l.jogador_id ORDER BY l.id DESC LIMIT 300"
  ).all();
  return json({ log: r.results });
}

/* ------------------------------------------------------------------ admin: jogadores */
async function adminListarJogadores(env, comCelular = true) {
  const r = await env.DB.prepare(
    `SELECT j.*, a.status AS acesso, a.perfil_id, (SELECT COUNT(*) FROM participacoes p WHERE p.jogador_id = j.id) AS jogos
       FROM jogadores j LEFT JOIN acessos a ON a.jogador_id = j.id ORDER BY j.nome`
  ).all();
  // celular só para quem cuida do cadastro ou dos acessos
  return json({ jogadores: comCelular ? r.results : r.results.map(({ celular, ...j }) => ({ ...j, tem_celular: !!celular })) });
}

async function adminSalvarJogador(env, adm, id, b) {
  const nome = String(b.nome ?? "").trim().replace(/\s+/g, " ");
  if (!nome) falha(400, "Informe o nome.");
  const tipo = b.tipo === "Convidado" ? "Convidado" : "Fixo";
  let celular = null;
  if (b.celular) { celular = normalizarCelular(b.celular); if (!celular) falha(400, "Celular inválido. Use DDD + número."); }
  const pos = v => (v ? (POSICOES.includes(v) ? v : falha(400, `Posição inválida: ${v}`)) : null);
  const p1 = pos(b.pos_principal);
  // a nota do administrador é gravada só pela rota /api/admin/notas
  const pe = b.pe ? (PES.includes(b.pe) ? b.pe : falha(400, `Pé inválido: ${b.pe}`)) : null;
  const inativar = !!id && (b.ativo === false || b.ativo === 0);
  if (inativar && id === adm.id) falha(400, "Você não pode inativar o seu próprio cadastro.");
  if (id && !adm.admin && await acessoDeAdmin(env, id)) falha(403, "Só um administrador pode mudar o cadastro de um administrador.");
  const vals = [nome, tipo, celular, p1, pos(b.pos_secundaria), b.ativo === false || b.ativo === 0 ? 0 : 1, b.joga_no_gol || p1 === "Goleiro" ? 1 : 0, b.card_convidado ? 1 : 0, pe];
  try {
    if (id) {
      await env.DB.prepare(
        "UPDATE jogadores SET nome=?, tipo=?, celular=?, pos_principal=?, pos_secundaria=?, ativo=?, joga_no_gol=?, card_convidado=?, pe=? WHERE id=?"
      ).bind(...vals, id).run();
      // inativo sai do app na hora e não recebe mais avisos
      if (inativar) await env.DB.batch([
        env.DB.prepare("DELETE FROM sessoes WHERE jogador_id = ?").bind(id),
        env.DB.prepare("DELETE FROM push_inscricoes WHERE jogador_id = ?").bind(id),
      ]);
    } else {
      const r = await env.DB.prepare(
        "INSERT INTO jogadores (nome, tipo, celular, pos_principal, pos_secundaria, ativo, joga_no_gol, card_convidado, pe) VALUES (?,?,?,?,?,?,?,?,?)"
      ).bind(...vals).run();
      id = r.meta.last_row_id;
    }
  } catch (e) {
    if (/UNIQUE/i.test(String(e.message))) falha(409, /celular/i.test(String(e.message)) ? "Esse celular já está em outro jogador." : "Já existe um jogador com esse nome.");
    throw e;
  }
  return json({ ok: true, id });
}

const PES = ["Destro", "Canhoto", "Ambidestro"];
async function adminMarcarPe(env, id, b) {
  const pe = b.pe ? (PES.includes(b.pe) ? b.pe : falha(400, "Pé inválido.")) : null;
  await env.DB.prepare("UPDATE jogadores SET pe = ? WHERE id = ?").bind(pe, id).run();
  return json({ ok: true });
}
async function adminMarcarCard(env, id, b) {
  await env.DB.prepare("UPDATE jogadores SET card_convidado = ? WHERE id = ?").bind(b.card ? 1 : 0, id).run();
  return json({ ok: true });
}
const TEM_CARD = "(tipo = 'Fixo' OR card_convidado = 1)";

/* ------------------------------------------------------------------ admin: jogos */
const dataReal = d => { const t = /^\d{4}-\d{2}-\d{2}$/.test(String(d || "")) ? new Date(d + "T00:00:00Z") : null; return !!t && !isNaN(t) && t.toISOString().slice(0, 10) === d; };
const dataValida = d => dataReal(d) || falha(400, "Data inválida.");

/* impressão digital do jogo no banco: muda com qualquer lance, troca ou edição (protege de salvar por cima com uma tela antiga) */
async function versaoJogo(env, data) {
  const r = await env.DB.prepare(
    `SELECT g.status, (SELECT group_concat(x, ';') FROM (SELECT p.jogador_id || ':' || p.time || ':' || p.goleiro || ':' || COALESCE(p.titular, '') || ':' || p.gols || ':' || p.gols_contra || ':' ||
        p.advertencia || ':' || p.assistencias || ':' || p.defesas AS x FROM participacoes p WHERE p.jogo_id = g.id ORDER BY p.jogador_id)) AS ps FROM jogos g WHERE g.data = ?`).bind(data).first();
  return r ? (await sha256(`${r.status}|${r.ps || ""}`)).slice(0, 16) : null;
}
async function adminLerJogo(env, data) {
  dataValida(data);
  const jogo = await env.DB.prepare("SELECT id, data, status, obs FROM jogos WHERE data = ?").bind(data).first();
  if (!jogo) return json({ jogo: null });
  const p = await env.DB.prepare(
    `SELECT j.nome, p.time, p.goleiro, p.titular, p.capitao, p.camisa, p.gols, p.gols_contra, p.advertencia FROM participacoes p
       JOIN jogadores j ON j.id = p.jogador_id WHERE p.jogo_id = ? ORDER BY p.ordem`
  ).bind(jogo.id).all();
  const conv = x => ({ nome: x.nome, goleiro: !!x.goleiro, titular: x.titular, capitao: !!x.capitao, camisa: x.camisa ?? "", gols: x.gols, gc: x.gols_contra, adv: !!x.advertencia });
  return json({ jogo: { ...jogo, versao: await versaoJogo(env, data), azul: p.results.filter(x => x.time === "Azul").map(conv), verde: p.results.filter(x => x.time === "Verde").map(conv) } });
}

/* a lista de lances e trocas acompanha a correção do jogo: tira o que sobrou (os últimos) e corrige o time.
   Gol a mais que os lances aparece em Jogos como "sem minuto". */
const acertarLances = (env, jogoId) => [
  env.DB.prepare(`DELETE FROM lances WHERE id IN (SELECT id FROM (
      SELECT l.id, ROW_NUMBER() OVER (PARTITION BY l.jogador_id, l.tipo ORDER BY l.id) AS n,
             COALESCE(CASE l.tipo WHEN 'gol' THEN p.gols WHEN 'gol_contra' THEN p.gols_contra WHEN 'assistencia' THEN p.assistencias ELSE p.defesas END, 0) AS q
        FROM lances l LEFT JOIN participacoes p ON p.jogo_id = l.jogo_id AND p.jogador_id = l.jogador_id WHERE l.jogo_id = ?) WHERE n > q)`).bind(jogoId),
  env.DB.prepare("UPDATE lances SET time = (SELECT p.time FROM participacoes p WHERE p.jogo_id = lances.jogo_id AND p.jogador_id = lances.jogador_id) WHERE jogo_id = ?").bind(jogoId),
  env.DB.prepare(`DELETE FROM substituicoes WHERE jogo_id = ?1 AND (sai_id NOT IN (SELECT jogador_id FROM participacoes WHERE jogo_id = ?1)
      OR entra_id NOT IN (SELECT jogador_id FROM participacoes WHERE jogo_id = ?1))`).bind(jogoId),
];
async function adminSalvarJogo(env, adm, data, b) {
  dataValida(data);
  const status = b.status === "escalado" ? "escalado" : "finalizado";
  const novos = (b.novos || []).map(n => ({ nome: String(n.nome || "").trim().replace(/\s+/g, " "), tipo: n.tipo === "Fixo" ? "Fixo" : "Convidado" })).filter(n => n.nome);
  const vistos = new Set();
  const parts = [];
  for (const [chave, time] of [["azul", "Azul"], ["verde", "Verde"]]) {
    const lista = [...(b[chave] || [])].sort((x, y) => (y.goleiro ? 1 : 0) - (x.goleiro ? 1 : 0));
    for (const x of lista) {
      const nome = String(x.nome || "").trim();
      if (!nome) continue;
      if (vistos.has(nome.toLowerCase())) falha(400, `${nome} está escalado duas vezes.`);
      vistos.add(nome.toLowerCase());
      const int = v => Math.max(0, Math.min(99, parseInt(v, 10) || 0));
      parts.push({ nome, time, goleiro: x.goleiro ? 1 : 0, titular: x.titular == null || x.titular === "" ? null : (x.titular ? 1 : 0), camisa: x.camisa === "" || x.camisa == null ? null : int(x.camisa),
        gols: int(x.gols), gc: int(x.gc), adv: x.adv ? 1 : 0, ordem: parts.length + 1, cap: "capitao" in x ? (x.capitao ? 1 : 0) : null });
    }
  }
  if (!parts.some(x => x.time === "Azul") || !parts.some(x => x.time === "Verde")) falha(400, "Os dois times precisam ter jogadores.");

  const atual = await env.DB.prepare("SELECT id, status FROM jogos WHERE data = ?").bind(data).first();
  if (atual?.status === "finalizado" && status === "escalado") falha(409, "Este jogo já foi finalizado. Para corrigir, use Lançar jogo.");
  if (b.versao && b.versao !== await versaoJogo(env, data)) falha(409, "O jogo mudou depois que esta tela foi aberta (gols marcados no placar ou outra pessoa editou). Abra a versão atual antes de salvar.");

  // todos os nomes precisam existir (ou estar entre os novos)
  const existentes = await env.DB.prepare("SELECT nome FROM jogadores").all();
  const conhecidos = new Set([...existentes.results.map(r => r.nome.toLowerCase()), ...novos.map(n => n.nome.toLowerCase())]);
  const desconhecido = parts.find(x => !conhecidos.has(x.nome.toLowerCase()));
  if (desconhecido) falha(400, `${desconhecido.nome} não está cadastrado.`);

  const ant = await env.DB.prepare(
    `SELECT j.nome, p.gols, p.gols_contra, p.advertencia, p.assistencias, p.defesas, p.capitao, p.em_campo FROM participacoes p JOIN jogadores j ON j.id = p.jogador_id JOIN jogos g ON g.id = p.jogo_id WHERE g.data = ?`).bind(data).all();
  const antes = Object.fromEntries(ant.results.map(x => [x.nome.toLowerCase(), x]));
  // times publicados de novo pelo sorteio com o jogo em andamento: mantém o que já foi marcado
  if (b.sorteio) {
    const fora = ant.results.filter(a => (a.gols || a.gols_contra || a.assistencias || a.defesas) && !vistos.has(a.nome.toLowerCase())).map(a => a.nome);
    if (fora.length) falha(409, `${fora.join(", ")} já tem lance marcado neste jogo e não pode sair dos times. Desfaça o lance no placar antes.`);
    for (const x of parts) { const a = antes[x.nome.toLowerCase()]; if (a) { x.gols = a.gols; x.gc = a.gols_contra; x.adv = a.advertencia; } }
  }
  for (const x of parts) { const a = antes[x.nome.toLowerCase()]; x.ast = a?.assistencias || 0; x.def = a?.defesas || 0;
    if (x.cap == null) x.cap = a?.capitao || 0; x.campo = status === "escalado" && a ? a.em_campo : null; }
  // um capitão por time, no máximo
  for (const t of ["Azul", "Verde"]) parts.filter(x => x.time === t && x.cap).slice(1).forEach(x => { x.cap = 0; });
  await env.DB.batch([
    env.DB.prepare(
      `INSERT OR IGNORE INTO jogadores (nome, tipo)
       SELECT json_extract(value, '$.nome'), json_extract(value, '$.tipo') FROM json_each(?)`
    ).bind(JSON.stringify(novos)),
    env.DB.prepare(
      `INSERT INTO jogos (data, status, obs) VALUES (?1, ?2, ?3)
       ON CONFLICT(data) DO UPDATE SET status = ?2, obs = ?3, atualizado_em = datetime('now')`
    ).bind(data, status, b.obs ? String(b.obs).slice(0, 300) : null),
    env.DB.prepare("DELETE FROM participacoes WHERE jogo_id = (SELECT id FROM jogos WHERE data = ?)").bind(data),
    env.DB.prepare(
      `INSERT INTO participacoes (jogo_id, jogador_id, time, goleiro, titular, camisa, gols, gols_contra, advertencia, ordem, assistencias, defesas, capitao, em_campo)
       SELECT (SELECT id FROM jogos WHERE data = ?1),
              (SELECT id FROM jogadores WHERE nome = json_extract(value, '$.nome') COLLATE NOCASE),
              json_extract(value, '$.time'), json_extract(value, '$.goleiro'), json_extract(value, '$.titular'), json_extract(value, '$.camisa'),
              json_extract(value, '$.gols'), json_extract(value, '$.gc'), json_extract(value, '$.adv'), json_extract(value, '$.ordem'),
              json_extract(value, '$.ast'), json_extract(value, '$.def'), json_extract(value, '$.cap'), json_extract(value, '$.campo')
         FROM json_each(?2)`
    ).bind(data, JSON.stringify(parts)),
    ...(atual ? acertarLances(env, atual.id) : []),
    env.DB.prepare("DELETE FROM dias_sem_jogo WHERE data = ?").bind(data),   // publicou times ou resultado: teve jogo
  ]);
  if (status === "finalizado") await abrirVotacaoAuto(env, data);
  if (status === "escalado") {
    const r = await env.DB.prepare("SELECT p.jogador_id, p.time FROM participacoes p JOIN jogos g ON g.id = p.jogo_id WHERE g.data = ?").bind(data).all();
    const ids = t => r.results.filter(p => p.time === t).map(p => p.jogador_id);
    for (const t of ["Azul", "Verde"]) await notificar(env, ids(t), "times",
      { titulo: `⚽ Times de ${dataCurta(data)} publicados`, corpo: `Você está no ${t === "Azul" ? "🔵 Azul" : "🟢 Verde"}. Toque para ver os times.`, url: "/#hoje" });
  }
  const placar = t => parts.filter(x => x.time === t).reduce((s, x) => s + x.gols, 0) + parts.filter(x => x.time !== t).reduce((s, x) => s + x.gc, 0);
  await logar(env, adm.id, `jogo:${atual ? "alterou" : "lancou"}:${status}:${data}`);
  return json({ ok: true, status, versao: await versaoJogo(env, data), jogadores: parts.length, azul: placar("Azul"), verde: placar("Verde") });
}

async function adminExcluirJogo(env, adm, data) {
  dataValida(data);
  await logar(env, adm.id, "jogo:excluiu:" + data);
  await env.DB.batch([
    env.DB.prepare("DELETE FROM participacoes WHERE jogo_id = (SELECT id FROM jogos WHERE data = ?)").bind(data),
    env.DB.prepare("DELETE FROM jogos WHERE data = ?").bind(data),
  ]);
  return json({ ok: true });
}

/* ------------------------------------------------------------------ admin: config e regras */
async function adminLerConfig(env) {
  const r = await env.DB.prepare("SELECT chave, valor, descricao FROM config WHERE chave NOT LIKE 'fin\\_%' ESCAPE '\\' AND chave NOT IN ('app_url', 'jogo_lat', 'jogo_lon') ORDER BY chave").all();
  return json({ config: r.results });
}
async function adminSalvarConfig(env, b) {
  const hora = v => /^([01]?\d|2[0-3])(:[0-5]\d)?$/.test(String(v).trim());
  // "9" → "09:00", "9:30" → "09:30"
  const horaHHMM = v => { const [h, m = "00"] = String(v).trim().split(":"); return `${String(+h).padStart(2, "0")}:${m.padStart(2, "0")}`; };
  for (const [k, v] of Object.entries(b || {})) {
    if (k.endsWith("_hora") && v !== "" && v != null && !hora(v)) falha(400, "Horário inválido. Use o formato 09:00.");
    if (k === "jogo_dia" && !(Number.isInteger(Number(v)) && +v >= 0 && +v <= 6)) falha(400, "Dia do jogo inválido.");
    if (k !== "fuso_horas" && Number(v) < 0) falha(400, "Os valores não podem ser negativos.");
  }
  const itens = Object.entries(b || {}).filter(([k, v]) => !k.startsWith("fin_") && !k.startsWith("jogo_l") && v !== "" && v != null && (!isNaN(Number(v)) || k.endsWith("_hora") && hora(v)))
    .map(([k, v]) => ({ k, v: k.endsWith("_hora") ? horaHHMM(v) : String(Number(v)) }));
  if (!itens.length) falha(400, "Nada para salvar.");
  // uma consulta só, qualquer que seja o número de chaves (limite de consultas do plano gratuito)
  await env.DB.prepare(
    `UPDATE config SET valor = (SELECT value->>'v' FROM json_each(?1) WHERE value->>'k' = config.chave)
      WHERE chave IN (SELECT value->>'k' FROM json_each(?1))`
  ).bind(JSON.stringify(itens)).run();
  return json({ ok: true });
}
async function adminListarRegras(env) {
  const [r, jog] = await env.DB.batch([
    env.DB.prepare("SELECT id, regra, obs, jogador1_id, jogador2_id, extra FROM regras_sorteio ORDER BY id"),
    env.DB.prepare("SELECT id, nome FROM jogadores"),
  ]);
  const nome = Object.fromEntries(jog.results.map(j => [j.id, j.nome]));
  return json({ regras: r.results.map(x => ({ id: x.id, regra: x.regra, obs: x.obs, nomes: idsDaRegra(x).map(id => nome[id] || "?") })) });
}
const REGRAS_PAR = ["nunca_juntos", "sempre_juntos", "sp_separados", "pref_separados", "pref_juntos"];
const REGRAS_TIME = ["sempre_azul", "sempre_verde", "pref_azul", "pref_verde"];
const idsDaRegra = x => [x.jogador1_id, x.jogador2_id, ...JSON.parse(x.extra || "[]")].filter(v => v != null);
async function adminCriarRegra(env, b) {
  const regra = b.regra;
  const ids = [...new Set((b.jogadores || [b.jogador1_id, b.jogador2_id]).filter(v => v != null && v !== "").map(Number))];
  if (REGRAS_PAR.includes(regra)) { if (ids.length !== 2) falha(400, "Escolha dois jogadores diferentes."); }
  else if (REGRAS_TIME.includes(regra)) { if (ids.length < 1) falha(400, "Escolha o jogador."); ids.length = 1; }
  else if (regra === "grupo_espalhado") { if (ids.length < 3) falha(400, "Escolha pelo menos 3 jogadores diferentes para o grupo."); }
  else falha(400, "Regra desconhecida.");
  await env.DB.prepare("INSERT INTO regras_sorteio (jogador1_id, jogador2_id, extra, regra, obs) VALUES (?, ?, ?, ?, ?)")
    .bind(ids[0], ids[1] ?? null, ids.length > 2 ? JSON.stringify(ids.slice(2)) : null, regra, b.obs || null).run();
  return json({ ok: true });
}
async function adminExcluirRegra(env, id) {
  await env.DB.prepare("DELETE FROM regras_sorteio WHERE id = ?").bind(id).run();
  return json({ ok: true });
}

/* ------------------------------------------------------------------ admin: notas e sorteio */
async function adminSalvarNotas(env, b) {
  const notas = (b.notas || []).map(x => ({ id: +x.id, nota: x.nota === "" || x.nota == null ? null : Number(String(x.nota).replace(",", ".")) }));
  const ruim = notas.find(x => x.nota != null && (isNaN(x.nota) || x.nota < 1 || x.nota > 5));
  if (ruim) falha(400, "As notas vão de 1 a 5.");
  await env.DB.prepare(
    `UPDATE jogadores SET nota_ajuste = (SELECT value->>'nota' FROM json_each(?1) WHERE CAST(value->>'id' AS INTEGER) = jogadores.id)
      WHERE id IN (SELECT CAST(value->>'id' AS INTEGER) FROM json_each(?1))`
  ).bind(JSON.stringify(notas)).run();
  return json({ ok: true, salvas: notas.length });
}

/** Tudo o que a tela do sorteio precisa: jogadores (com nota), regras, config e o jogo anterior à data. */
async function adminDadosSorteio(env, data) {
  if (data) dataValida(data);
  const dia = data || new Date().toISOString().slice(0, 10);
  const [jog, regras, cfg, ant] = await env.DB.batch([
    env.DB.prepare("SELECT id, nome, tipo, pos_principal, pos_secundaria, joga_no_gol, nota_ajuste, ativo, pe FROM jogadores WHERE ativo = 1 ORDER BY nome"),
    env.DB.prepare("SELECT jogador1_id, jogador2_id, extra, regra FROM regras_sorteio"),
    env.DB.prepare("SELECT chave, valor FROM config"),
    env.DB.prepare(
      `SELECT p.jogador_id, p.time, p.goleiro, p.titular FROM participacoes p
        WHERE p.jogo_id = (SELECT id FROM jogos WHERE data < ? AND status = 'finalizado' ORDER BY data DESC LIMIT 1)`
    ).bind(dia),
  ]);
  const atual = await env.DB.prepare("SELECT id, status FROM jogos WHERE data = ?").bind(dia).first();
  const notas = new Map((await notasAtuais(env)).jogadores.map(n => [n.id, n]));
  for (const j of jog.results) {
    const n = notas.get(j.id);
    j.overall = n?.overall ?? null;
    j.atributos = n?.atributos && j.pos_principal !== "Goleiro"
      ? Object.fromEntries(Object.entries(n.atributos).filter(([, v]) => v != null).map(([k, v]) => [k, Math.round(para5(v) * 100) / 100])) : null;
    j.nota_sorteio = n?.overall != null ? Math.round(para5(n.overall) * 100) / 100 : (j.nota_ajuste ?? null);
  }
  let lista = null;
  if (Number((await env.DB.prepare("SELECT valor FROM config WHERE chave = 'modulo_presenca'").first())?.valor ?? 0) === 1) {
    const { L } = await dadosLista(env, dia);
    lista = { goleiros: L.goleiros.map(x => x.id), linha: L.linha.map(x => x.id), fila: L.fila.length + L.filaGol.length };
  }
  return json({
    data: dia, jogadores: jog.results, anterior: ant.results, jogoNaData: atual, lista,
    regras: regras.results.map(x => { const ids = idsDaRegra(x); return { a: ids[0], b: ids[1] ?? null, ids, regra: x.regra }; }),
    config: Object.fromEntries(cfg.results.map(c => [c.chave, Number(c.valor)])),
  });
}

/* ------------------------------------------------------------------ nota geral */
async function lerConfigObj(env) {
  const r = await env.DB.prepare("SELECT chave, valor FROM config").all();
  return Object.fromEntries(r.results.map(c => [c.chave, Number(c.valor)]));
}

/** Lê tudo do banco e calcula a nota geral de cada jogador (só com votações já encerradas). */
async function notasAtuais(env) {
  const agoraIso = agora();
  const [jog, jogos, part, votos, ciclo, cfg] = await env.DB.batch([
    env.DB.prepare("SELECT id, nome, tipo, pos_principal, pos_secundaria, nota_ajuste, foto, ativo, card_convidado, pe FROM jogadores"),
    env.DB.prepare("SELECT id, data FROM jogos WHERE status = 'finalizado' ORDER BY data"),
    env.DB.prepare("SELECT p.jogo_id, p.jogador_id, p.time, p.goleiro, p.gols, p.gols_contra FROM participacoes p JOIN jogos j ON j.id = p.jogo_id WHERE j.status = 'finalizado'"),
    env.DB.prepare("SELECT v.jogo_id, v.avaliado_id, v.nota FROM votos v JOIN jogos j ON j.id = v.jogo_id WHERE j.votacao_ate IS NOT NULL AND j.votacao_ate <= ?").bind(agoraIso),
    // resultado de atributos: o ciclo mais recente que já foi encerrado. Se ele foi reaberto, vale a foto do encerramento.
    env.DB.prepare(
      `WITH ult AS (
         SELECT c.id, (c.status = 'fechado' OR c.fim <= ?1) AS fechado FROM ciclos_atributos c
          WHERE c.status = 'fechado' OR c.fim <= ?1 OR EXISTS (SELECT 1 FROM atributos_encerrados e WHERE e.ciclo_id = c.id)
          ORDER BY c.id DESC LIMIT 1)
       SELECT a.avaliado_id, a.atributo, a.nota FROM avaliacoes_atributos a, ult WHERE ult.fechado AND a.ciclo_id = ult.id
       UNION ALL
       SELECT e.avaliado_id, e.atributo, e.nota FROM atributos_encerrados e, ult WHERE NOT ult.fechado AND e.ciclo_id = ult.id`
    ).bind(agoraIso),
    env.DB.prepare("SELECT chave, valor FROM config"),
  ]);
  const config = Object.fromEntries(cfg.results.map(c => [c.chave, Number(c.valor)]));
  const r = calcularNotas({ jogadores: jog.results, jogos: jogos.results, participacoes: part.results, votos: votos.results, atributos: ciclo.results, config });
  r.config = config; r.cadastro = jog.results;
  return r;
}

async function cards(req, env) {
  const u = await usuarioDaSessao(req, env);
  const adm = pode(u, "cards_todos");
  const podeVer = u ? pode(u, "cards") : (await permsVisitante(env)).has("cards");
  const n = await notasAtuais(env);
  // cards_publicos: 0 = só o administrador; 1 = todos veem todos; 2 = cada um vê só o seu (o craque da rodada aparece para todos)
  const modo = adm ? 1 : !podeVer ? 0 : n.config.cards_publicos === 1 ? 1 : n.config.cards_publicos === 2 && u ? 2 : 0;
  if (!modo) return json({ publico: false, modo: n.config.cards_publicos === 2 && !u ? "entrar" : undefined });
  const cad = new Map(n.cadastro.map(j => [j.id, j]));
  const temCard = j => j.ativo && (j.tipo === "Fixo" || j.card_convidado);
  const craqueIds = new Set((n.craques || []).map(c => c.jogador_id));
  const visivel = x => modo === 1 || x.id === u.id;
  const lista = n.jogadores.filter(x => temCard(cad.get(x.id)) && (visivel(x) || craqueIds.has(x.id))).map(x => {
    const j = cad.get(x.id);
    // de outro jogador, no modo "cada um o seu", vai só o necessário para o card de craque (sem nota, atributos e rodadas)
    if (!visivel(x)) return { id: j.id, nome: j.nome, tipo: j.tipo, pos1: j.pos_principal, pos2: j.pos_secundaria, pe: j.pe, foto: j.foto,
      goleiro: j.pos_principal === "Goleiro", overall: null, faixa: null, atributos: null, rodadas: [], serie: [], soCraque: true };
    const c = { id: j.id, nome: j.nome, tipo: j.tipo, pos1: j.pos_principal, pos2: j.pos_secundaria, pe: j.pe, foto: j.foto,
      goleiro: j.pos_principal === "Goleiro", overall: x.overall, faixa: x.faixa, atributos: x.atributos,
      votantesAtributos: x.votantesAtributos,
      rodadas: x.rodadas.map(r => ({ data: r.data, media: Math.round(r.media * 10) / 10, time: r.time, resultado: r.resultado, placar: r.placar })),
      serie: x.serie, craque: n.craque?.jogador_id === j.id };
    if (adm) c.partes = x.partes;
    return c;
  });
  return json({
    publico: !!n.config.cards_publicos, modo: modo === 2 ? "meu" : "todos", cards: lista, craque: n.craque, craquesUltima: n.craquesUltima, craques: n.craques,
    faixas: { modo: n.config.cards_faixas ? "faixas" : "destaque", prata: n.config.faixa_prata ?? 65, ouro: n.config.faixa_ouro ?? 75, destaque: n.config.faixa_destaque ?? 85 },
    siglas: { linha: ATRIBUTOS_LINHA, gol: ATRIBUTOS_GOL },
  });
}

/* ------------------------------------------------------------------ fotos */
async function lerFoto(env, id) {
  const f = await env.DB.prepare("SELECT mime, dados FROM fotos WHERE jogador_id = ?").bind(id).first();
  if (!f) return new Response("Sem foto", { status: 404 });
  const bin = Uint8Array.from(atob(f.dados), c => c.charCodeAt(0));
  return new Response(bin, { headers: { "content-type": f.mime, "cache-control": "public, max-age=31536000, immutable" } });
}
/* foto do grupo antes do jogo (maior que a do card: até ~1600 px) */
async function lerFotoJogo(env, id) {
  const f = await env.DB.prepare("SELECT mime, dados FROM fotos_jogo WHERE jogo_id = ?").bind(id).first();
  if (!f) return new Response("Sem foto", { status: 404 });
  const bin = Uint8Array.from(atob(f.dados), c => c.charCodeAt(0));
  return new Response(bin, { headers: { "content-type": f.mime, "cache-control": "public, max-age=31536000, immutable" } });
}
async function salvarFotoJogo(env, u, id, b) {
  const g = await env.DB.prepare("SELECT id FROM jogos WHERE id = ?").bind(id).first();
  if (!g) falha(404, "Jogo não encontrado.");
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(b.dados || ""));
  if (!m) falha(400, "Imagem inválida.");
  if (m[2].length > 1400000) falha(400, "Imagem grande demais.");
  await env.DB.prepare(`INSERT INTO fotos_jogo (jogo_id, mime, dados, por_id, atualizado_em) VALUES (?1, ?2, ?3, ?4, ?5)
    ON CONFLICT(jogo_id) DO UPDATE SET mime = ?2, dados = ?3, por_id = ?4, atualizado_em = ?5`).bind(id, m[1], m[2], u.id, agora()).run();
  await logar(env, u.id, "foto-jogo:" + id);
  return json({ ok: true });
}
async function excluirFotoJogo(env, u, id) {
  await env.DB.prepare("DELETE FROM fotos_jogo WHERE jogo_id = ?").bind(id).run();
  await logar(env, u.id, "foto-jogo-excluida:" + id);
  return json({ ok: true });
}
async function adminSalvarFoto(env, id, b) {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(b.dados || ""));
  if (!m) falha(400, "Imagem inválida.");
  if (m[2].length > 400000) falha(400, "Imagem grande demais.");
  const ts = Date.now();
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO fotos (jogador_id, mime, dados, atualizado_em) VALUES (?1, ?2, ?3, ?4)
       ON CONFLICT(jogador_id) DO UPDATE SET mime = ?2, dados = ?3, atualizado_em = ?4`
    ).bind(id, m[1], m[2], agora()),
    env.DB.prepare("UPDATE jogadores SET foto = ? WHERE id = ?").bind(`/api/foto/${id}?v=${ts}`, id),
  ]);
  return json({ ok: true, foto: `/api/foto/${id}?v=${ts}` });
}
async function adminExcluirFoto(env, id) {
  await env.DB.batch([
    env.DB.prepare("DELETE FROM fotos WHERE jogador_id = ?").bind(id),
    env.DB.prepare("UPDATE jogadores SET foto = NULL WHERE id = ?").bind(id),
  ]);
  return json({ ok: true });
}

/* ------------------------------------------------------------------ votação depois do jogo */
async function abrirVotacaoAuto(env, data) {
  const cfg = await lerConfigObj(env);
  if (!cfg.votacao_automatica) return;
  const limite = new Date(Date.now() - 4 * 86400000).toISOString().slice(0, 10);
  if (data < limite) return; // jogo antigo lançado agora: não abre sozinho
  const ate = new Date(Date.now() + (cfg.votacao_prazo_horas || 48) * 3600000).toISOString();
  const r = await env.DB.prepare("UPDATE jogos SET votacao_ate = ? WHERE data = ? AND votacao_ate IS NULL").bind(ate, data).run();
  if (r.meta.changes) await avisarVotacao(env, data);
}
async function avisarVotacao(env, data) {
  const r = await env.DB.prepare(
    `SELECT p.jogador_id FROM participacoes p JOIN jogos g ON g.id = p.jogo_id JOIN jogadores j ON j.id = p.jogador_id
      WHERE g.data = ? AND j.tipo = 'Fixo'`).bind(data).all();
  await notificar(env, r.results.map(x => x.jogador_id), "votacao",
    { titulo: `🗳️ Votação do jogo de ${dataCurta(data)} aberta`, corpo: "Dê suas notas de 1 a 5 para quem jogou. É anônimo.", url: "/#votar" }, "votacao:" + data);
}

async function minhaVotacao(env, u) {
  const agoraIso = agora();
  const [jogos, ciclo] = await env.DB.batch([
    env.DB.prepare(
      `SELECT j.id, j.data, j.votacao_ate FROM jogos j JOIN participacoes p ON p.jogo_id = j.id AND p.jogador_id = ?1
        WHERE j.status = 'finalizado' AND j.votacao_ate > ?2 ORDER BY j.data`
    ).bind(u.id, agoraIso),
    env.DB.prepare("SELECT id, inicio, fim FROM ciclos_atributos WHERE status = 'aberto' AND fim > ? ORDER BY id DESC LIMIT 1").bind(agoraIso),
  ]);
  const podeVotar = u.tipo === "Fixo";
  const out = { podeVotar, jogos: [], ciclo: null };
  if (!podeVotar) return json(out);
  for (const jg of jogos.results) {
    const [ps, meus] = await env.DB.batch([
      env.DB.prepare(
        `SELECT j.id, j.nome, j.tipo, j.foto, j.pos_principal, p.time, p.goleiro, p.gols FROM participacoes p JOIN jogadores j ON j.id = p.jogador_id
          WHERE p.jogo_id = ? AND p.jogador_id <> ? ORDER BY p.time, p.goleiro DESC, j.nome`
      ).bind(jg.id, u.id),
      env.DB.prepare("SELECT avaliado_id, nota FROM votos WHERE jogo_id = ? AND votante_id = ?").bind(jg.id, u.id),
    ]);
    const m = Object.fromEntries(meus.results.map(v => [v.avaliado_id, v.nota]));
    out.jogos.push({ ...jg, enviado: meus.results.length > 0, jogadores: ps.results.map(p => ({ ...p, minha: m[p.id] ?? null })) });
  }
  const c = ciclo.results[0];
  if (c) {
    const [jog, minhas] = await env.DB.batch([
      env.DB.prepare(`SELECT id, nome, tipo, foto, pos_principal, pos_secundaria FROM jogadores WHERE ativo = 1 AND ${TEM_CARD} AND id <> ? ORDER BY nome`).bind(u.id),
      env.DB.prepare("SELECT avaliado_id, atributo, nota FROM avaliacoes_atributos WHERE ciclo_id = ? AND votante_id = ?").bind(c.id, u.id),
    ]);
    const m = {};
    for (const a of minhas.results) (m[a.avaliado_id] ||= {})[a.atributo] = a.nota;
    out.ciclo = { ...c, jogadores: jog.results.map(j => ({ ...j, atributos: atributosDe(j), minhas: m[j.id] || null })) };
  }
  return json(out);
}

async function votarJogo(env, u, jogoId, b) {
  if (u.tipo !== "Fixo") falha(403, "Só jogadores fixos votam.");
  const [jg, ps, ja] = await env.DB.batch([
    env.DB.prepare("SELECT id, votacao_ate FROM jogos WHERE id = ? AND status = 'finalizado'").bind(jogoId),
    env.DB.prepare("SELECT jogador_id FROM participacoes WHERE jogo_id = ?").bind(jogoId),
    env.DB.prepare("SELECT 1 FROM votos WHERE jogo_id = ? AND votante_id = ? LIMIT 1").bind(jogoId, u.id),
  ]);
  const jogo = jg.results[0];
  if (!jogo || !jogo.votacao_ate || jogo.votacao_ate <= agora()) falha(400, "A votação deste jogo está encerrada.");
  // o envio é definitivo: quem já mandou as notas não muda mais
  if (ja.results.length) falha(400, "Você já enviou suas notas desta rodada.");
  const ids = new Set(ps.results.map(p => p.jogador_id));
  if (!ids.has(u.id)) falha(403, "Só vota quem jogou.");
  const notas = (b.notas || []).filter(x => x.nota != null && x.nota !== "").map(x => ({ id: +x.id, nota: +x.nota }));
  for (const x of notas) {
    if (x.id === u.id) falha(400, "Ninguém vota em si mesmo.");
    if (!ids.has(x.id)) falha(400, "Só dá para votar em quem jogou.");
    if (!Number.isInteger(x.nota) || x.nota < 1 || x.nota > 5) falha(400, "As notas vão de 1 a 5.");
  }
  if (!notas.length) falha(400, "Dê nota para pelo menos um jogador.");
  // INSERT simples: o UNIQUE (jogo, votante, avaliado) barra um segundo envio que chegue ao mesmo tempo
  await env.DB.prepare(
    `INSERT INTO votos (jogo_id, votante_id, avaliado_id, nota, criado_em)
     SELECT ?1, ?2, CAST(value->>'id' AS INTEGER), CAST(value->>'nota' AS INTEGER), ?3 FROM json_each(?4)`
  ).bind(jogoId, u.id, agora(), JSON.stringify(notas)).run();
  return json({ ok: true, votos: notas.length });
}

async function votarAtributos(env, u, avaliadoId, b) {
  if (u.tipo !== "Fixo") falha(403, "Só jogadores fixos avaliam.");
  if (avaliadoId === u.id) falha(400, "Ninguém avalia a si mesmo.");
  const [ciclo, jog] = await env.DB.batch([
    env.DB.prepare("SELECT id FROM ciclos_atributos WHERE status = 'aberto' AND fim > ? ORDER BY id DESC LIMIT 1").bind(agora()),
    env.DB.prepare(`SELECT id, pos_principal FROM jogadores WHERE id = ? AND ativo = 1 AND ${TEM_CARD}`).bind(avaliadoId),
  ]);
  const c = ciclo.results[0], j = jog.results[0];
  if (!c) falha(400, "Não há avaliação de atributos aberta.");
  if (!j) falha(404, "Esse jogador não tem card para avaliar.");
  const validos = new Set(atributosDe(j).map(a => a[0]));
  const itens = Object.entries(b.notas || {}).filter(([, v]) => v != null && v !== "").map(([k, v]) => ({ a: k, nota: +v }));
  for (const x of itens) {
    if (!validos.has(x.a)) falha(400, `Atributo inválido: ${x.a}`);
    if (!Number.isInteger(x.nota) || x.nota < 1 || x.nota > 5) falha(400, "As notas vão de 1 a 5.");
  }
  await env.DB.batch([
    env.DB.prepare("DELETE FROM avaliacoes_atributos WHERE ciclo_id = ? AND votante_id = ? AND avaliado_id = ?").bind(c.id, u.id, avaliadoId),
    env.DB.prepare(
      `INSERT INTO avaliacoes_atributos (ciclo_id, votante_id, avaliado_id, atributo, nota)
       SELECT ?1, ?2, ?3, value->>'a', CAST(value->>'nota' AS INTEGER) FROM json_each(?4)`
    ).bind(c.id, u.id, avaliadoId, JSON.stringify(itens)),
  ]);
  return json({ ok: true });
}

/* ------------------------------------------------------------------ admin: votações e ciclos */
async function adminVotacoes(env) {
  const agoraIso = agora();
  const [jogos, ciclos, cfg] = await env.DB.batch([
    env.DB.prepare(
      `SELECT j.id, j.data, j.votacao_ate,
              (SELECT COUNT(*) FROM participacoes p JOIN jogadores x ON x.id = p.jogador_id WHERE p.jogo_id = j.id AND x.tipo = 'Fixo') AS eleitores,
              (SELECT COUNT(DISTINCT votante_id) FROM votos v WHERE v.jogo_id = j.id) AS votaram,
              (SELECT json_group_array(x.nome) FROM participacoes p JOIN jogadores x ON x.id = p.jogador_id
                 WHERE p.jogo_id = j.id AND x.tipo = 'Fixo' AND p.jogador_id NOT IN (SELECT votante_id FROM votos v WHERE v.jogo_id = j.id)) AS faltam
         FROM jogos j WHERE j.status = 'finalizado' ORDER BY j.data DESC LIMIT 6`
    ),
    env.DB.prepare(
      `SELECT c.id, c.inicio, c.fim, c.status,
              (SELECT COUNT(DISTINCT votante_id) FROM avaliacoes_atributos a WHERE a.ciclo_id = c.id) AS votantes,
              (SELECT COUNT(DISTINCT votante_id || ':' || avaliado_id) FROM avaliacoes_atributos a WHERE a.ciclo_id = c.id) AS avaliacoes,
              (SELECT json_group_array(nome) FROM (SELECT x.nome, COUNT(DISTINCT a.avaliado_id) AS n FROM jogadores x
                  LEFT JOIN avaliacoes_atributos a ON a.votante_id = x.id AND a.ciclo_id = c.id
                 WHERE x.tipo = 'Fixo' AND x.ativo = 1 GROUP BY x.id HAVING n = 0 ORDER BY x.nome)) AS faltam
         FROM ciclos_atributos c ORDER BY c.id DESC LIMIT 3`
    ),
    env.DB.prepare("SELECT chave, valor FROM config WHERE chave IN ('votacao_prazo_horas','ciclo_prazo_dias','revisao_atributos_meses')"),
  ]);
  const st = ate => (!ate ? "sem" : ate > agoraIso ? "aberta" : "encerrada");
  const ids = jogos.results.map(j => j.id);
  const comCraque = await jogosComCraque(env, ids);
  const enviados = await env.DB.prepare("SELECT chave, quando FROM notif_enviadas WHERE chave IN (SELECT 'craque:' || value FROM json_each(?))").bind(JSON.stringify(ids)).all();
  const avisoEm = new Map(enviados.results.map(x => [x.chave, x.quando]));
  return json({
    agora: agoraIso,
    jogos: jogos.results.map(j => ({ ...j, situacao: st(j.votacao_ate), faltam: JSON.parse(j.faltam || "[]"),
      tem_craque: st(j.votacao_ate) === "encerrada" && comCraque.has(j.id), aviso_craque_em: avisoEm.get("craque:" + j.id) || null })),
    ciclos: ciclos.results.map(c => ({ ...c, situacao: c.status === "aberto" && c.fim > agoraIso ? "aberto" : "encerrado", faltam: JSON.parse(c.faltam || "[]") })),
    config: Object.fromEntries(cfg.results.map(c => [c.chave, Number(c.valor)])),
  });
}

async function adminAcaoVotacao(env, jogoId, acao) {
  const cfg = await lerConfigObj(env);
  let ate;
  if (acao === "abrir") ate = new Date(Date.now() + (cfg.votacao_prazo_horas || 48) * 3600000).toISOString();
  else if (acao === "encerrar") ate = agora();
  else falha(404, "Ação desconhecida.");
  const r = await env.DB.prepare("UPDATE jogos SET votacao_ate = ? WHERE id = ? AND status = 'finalizado'").bind(ate, jogoId).run();
  if (!r.meta.changes) falha(404, "Jogo finalizado não encontrado.");
  if (acao === "abrir") { const g = await env.DB.prepare("SELECT data FROM jogos WHERE id = ?").bind(jogoId).first(); await avisarVotacao(env, g.data); }
  return json({ ok: true, votacao_ate: ate });
}

const SEM_PRAZO = "9999-12-31T23:59:59.000Z";
/** Prazo escolhido pelo administrador: {fim: ISO} ou {semPrazo: true}; sem nada, usa ciclo_prazo_dias. */
async function prazoCiclo(env, b) {
  if (b && b.semPrazo) return SEM_PRAZO;
  if (b && b.fim) {
    const d = new Date(b.fim);
    if (isNaN(d)) falha(400, "Data inválida.");
    if (d.getTime() <= Date.now()) falha(400, "O prazo precisa ser depois de agora.");
    return d.toISOString();
  }
  const cfg = await lerConfigObj(env);
  return new Date(Date.now() + (cfg.ciclo_prazo_dias || 7) * 86400000).toISOString();
}
async function adminPrazoCiclo(env, id, b) {
  const fim = await prazoCiclo(env, b);
  const r = await env.DB.prepare("UPDATE ciclos_atributos SET fim = ? WHERE id = ? AND status = 'aberto'").bind(fim, id).run();
  if (!r.meta.changes) falha(404, "Avaliação aberta não encontrada.");
  return json({ ok: true, fim });
}
async function adminAbrirCiclo(env, b) {
  const aberto = await env.DB.prepare("SELECT id FROM ciclos_atributos WHERE status = 'aberto' AND fim > ?").bind(agora()).first();
  if (aberto) falha(409, "Já existe uma avaliação de atributos aberta.");
  const fim = await prazoCiclo(env, b);
  await env.DB.batch([
    env.DB.prepare("UPDATE ciclos_atributos SET status = 'fechado' WHERE status = 'aberto'"),
    env.DB.prepare("INSERT INTO ciclos_atributos (inicio, fim, status) VALUES (?, ?, 'aberto')").bind(agora(), fim),
  ]);
  await avisarAtributos(env);
  return json({ ok: true, fim });
}
async function adminEncerrarCiclo(env, id) {
  await env.DB.batch([
    env.DB.prepare("UPDATE ciclos_atributos SET status = 'fechado', fim = MIN(fim, ?) WHERE id = ?").bind(agora(), id),
    ...fotografarCiclo(env, id),
  ]);
  return json({ ok: true });
}
/** Guarda as notas do ciclo como estão agora (resultado que vale enquanto ele estiver reaberto). */
const fotografarCiclo = (env, id) => [
  env.DB.prepare("DELETE FROM atributos_encerrados WHERE ciclo_id = ?").bind(id),
  env.DB.prepare(
    `INSERT INTO atributos_encerrados (ciclo_id, votante_id, avaliado_id, atributo, nota)
     SELECT ciclo_id, votante_id, avaliado_id, atributo, nota FROM avaliacoes_atributos WHERE ciclo_id = ?`
  ).bind(id),
];
async function adminReabrirCiclo(env, id, b) {
  const agoraIso = agora();
  const [ciclo, aberto, foto] = await env.DB.batch([
    env.DB.prepare("SELECT id, status, fim FROM ciclos_atributos WHERE id = ?").bind(id),
    env.DB.prepare("SELECT id FROM ciclos_atributos WHERE status = 'aberto' AND fim > ? AND id <> ?").bind(agoraIso, id),
    env.DB.prepare("SELECT COUNT(*) AS n FROM atributos_encerrados WHERE ciclo_id = ?").bind(id),
  ]);
  const c = ciclo.results[0];
  if (!c) falha(404, "Avaliação não encontrada.");
  if (c.status === "aberto" && c.fim > agoraIso) falha(409, "Essa avaliação já está aberta.");
  if (aberto.results.length) falha(409, "Já existe outra avaliação de atributos aberta.");
  const fim = await prazoCiclo(env, b);
  await env.DB.batch([
    ...(foto.results[0].n ? [] : fotografarCiclo(env, id)), // encerrada pelo prazo: guarda o resultado antes de reabrir
    env.DB.prepare("UPDATE ciclos_atributos SET status = 'aberto', fim = ? WHERE id = ?").bind(fim, id),
  ]);
  await avisarAtributos(env);
  return json({ ok: true, fim });
}
async function avisarAtributos(env) {
  const f = await env.DB.prepare("SELECT id FROM jogadores WHERE ativo = 1 AND tipo = 'Fixo'").all();
  await notificar(env, f.results.map(x => x.id), "atributos", { titulo: "🃏 Avaliação de atributos aberta", corpo: "Avalie os atributos de quem você conhece. Vira o card de cada um.", url: "/#votar" });
}


/* ------------------------------------------------------------------ churrasco pós-jogo */
const centavos = v => Math.round(v * 100) / 100;
/* divisão: geral para todos e bebida só para quem bebe (ou valor fixo por pessoa); cada um paga a própria parte e a dos convidados que levou */
export function calcularChurrasco(ch, pessoas, gastos, nomes = {}) {
  const vao = pessoas.filter(p => p.vai);
  const n = vao.length, nb = vao.filter(p => p.bebe).length;
  const soma = l => centavos(l.reduce((a, g) => a + g.valor, 0));
  const geral = soma(gastos.filter(g => g.tipo !== "bebida")), bebida = soma(gastos.filter(g => g.tipo === "bebida"));
  const fixo = ch.modo === "fixo";
  const ppGeral = fixo ? 0 : n ? (geral + (nb ? 0 : bebida)) / n : 0, ppBeb = fixo ? 0 : nb ? bebida / nb : 0;
  const parte = p => fixo ? (ch.valor_fixo || 0) : ppGeral + (p.bebe && nb ? ppBeb : 0);
  const grupos = new Map();
  for (const p of vao) {
    const resp = p.trazido_por || p.jogador_id || null, chave = resp ? "j" + resp : "p" + p.id;
    if (!grupos.has(chave)) grupos.set(chave, { chave, jogador_id: resp, nome: resp ? nomes[resp] || "?" : p.nome, ids: [], valor: 0, pagos: [] });
    const g = grupos.get(chave); g.ids.push(p.id); g.valor += parte(p); g.pagos.push(p.pago);
  }
  // rateio em centavos: a soma das partes fecha com o total (as sobras de 1 centavo vão para as maiores frações)
  const gr = [...grupos.values()];
  if (!fixo && gr.length) {
    const exato = gr.map(g => g.valor * 100), base = exato.map(x => Math.floor(x + 1e-6));
    let sobra = Math.round((geral + bebida) * 100) - base.reduce((a, x) => a + x, 0);
    exato.map((x, i) => [x - base[i], i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).forEach(([, i]) => { if (sobra > 0) { base[i]++; sobra--; } });
    gr.forEach((g, i) => { g.valor = base[i] / 100; });
  }
  const lista = gr.map(g => ({ ...g, valor: centavos(g.valor),
    pago: g.pagos.every(x => x === 2) ? 2 : g.pagos.some(x => x >= 1) ? 1 : 0, pagos: undefined }));
  // acerto do rateio: quem comprou recebe o que pagou menos a própria parte
  const pagou = {};
  for (const g of gastos) if (g.pago_por) pagou[g.pago_por] = (pagou[g.pago_por] || 0) + g.valor;
  const acerto = Object.entries(pagou).map(([id, v]) => {
    const deve = lista.find(g => g.jogador_id === +id)?.valor || 0;
    return { jogador_id: +id, nome: nomes[id] || "?", pagou: centavos(v), parte: deve, saldo: centavos(v - deve) };
  }).sort((a, b) => b.saldo - a.saldo);
  const total = centavos(geral + bebida), arrecadar = centavos(lista.reduce((a, g) => a + g.valor, 0));
  return { n, nb, geral, bebida, total, arrecadar, pp_geral: centavos(ppGeral), pp_bebida: centavos(ppBeb),
    quem_bebe: centavos(fixo ? ch.valor_fixo || 0 : ppGeral + (nb ? ppBeb : 0)), nao_bebe: centavos(fixo ? ch.valor_fixo || 0 : ppGeral), grupos: lista, acerto };
}
async function churrascoAtual(env, id) {
  return id ? env.DB.prepare("SELECT * FROM churrascos WHERE id = ?").bind(id).first()
    : env.DB.prepare("SELECT * FROM churrascos WHERE status = 'aberto' OR data >= date('now', '-4 day') ORDER BY data DESC LIMIT 1").first();
}
async function verChurrasco(env, u, id) {
  const gestao = pode(u, "churrasco");
  const ch = await churrascoAtual(env, id);
  if (!ch) return json({ churrasco: null, gestao });
  const [ps, gs, js] = await env.DB.batch([
    env.DB.prepare("SELECT * FROM churrasco_pessoas WHERE churrasco_id = ? ORDER BY id").bind(ch.id),
    env.DB.prepare("SELECT * FROM churrasco_gastos WHERE churrasco_id = ? ORDER BY id").bind(ch.id),
    env.DB.prepare("SELECT id, nome FROM jogadores"),
  ]);
  const nomes = Object.fromEntries(js.results.map(j => [j.id, j.nome]));
  const calc = calcularChurrasco(ch, ps.results, gs.results, nomes);
  const pessoa = p => ({ id: p.id, jogador_id: p.jogador_id, nome: p.jogador_id ? nomes[p.jogador_id] : p.nome, trazido_por: p.trazido_por,
    trazido_nome: p.trazido_por ? nomes[p.trazido_por] : null, vai: p.vai, bebe: p.bebe, ...(gestao ? { pago: p.pago } : {}) });
  const meu = calc.grupos.find(g => g.jogador_id === u.id) || null;
  const eu = ps.results.find(p => p.jogador_id === u.id);
  return json({ gestao, churrasco: { ...ch, por_id: undefined }, calc: gestao ? calc : { ...calc, grupos: undefined, acerto: ch.status === "fechado" ? calc.acerto : [] },
    pessoas: ps.results.filter(p => gestao || p.vai).map(pessoa),
    gastos: gs.results.map(g => ({ id: g.id, descricao: g.descricao, valor: g.valor, tipo: g.tipo, pago_por: g.pago_por, pago_por_nome: g.pago_por ? nomes[g.pago_por] : null })),
    eu: { respondeu: !!eu, vai: eu ? !!eu.vai : null, bebe: eu ? !!eu.bebe : true, grupo: meu,
      convidados: ps.results.filter(p => p.trazido_por === u.id && !p.jogador_id).map(p => ({ id: p.id, nome: p.nome, bebe: !!p.bebe })) } });
}
async function rotaChurrasco(req, env, m, seg) {
  const u = await usuarioDaSessao(req, env);
  if (!u) falha(401, "Entre no app para continuar.");
  const lig = await env.DB.prepare("SELECT valor FROM config WHERE chave = 'modulo_churrasco'").first();
  if (Number(lig?.valor ?? 0) !== 1) falha(404, "O churrasco está desligado.");
  if (m === "GET" && !seg[2]) return verChurrasco(env, u);
  if (seg[2] === "eu") {
    const ch = await churrascoAtual(env);
    if (!ch) falha(404, "Nenhum churrasco marcado.");
    if (m === "POST" && seg[3] === "paguei") {
      await env.DB.prepare("UPDATE churrasco_pessoas SET pago = 1 WHERE churrasco_id = ? AND pago = 0 AND (jogador_id = ?2 OR trazido_por = ?2)").bind(ch.id, u.id).run();
      return verChurrasco(env, u, ch.id);
    }
    if (m === "POST") {
      if (ch.status !== "aberto") falha(409, "A conta do churrasco já foi fechada. Fale com quem organiza.");
      const b = await corpo(req);
      const conv = (Array.isArray(b.convidados) ? b.convidados : []).map(c => ({ nome: String(c.nome || "").trim().slice(0, 40), bebe: c.bebe ? 1 : 0 })).filter(c => c.nome).slice(0, 5);
      await env.DB.batch([
        env.DB.prepare(`INSERT INTO churrasco_pessoas (churrasco_id, jogador_id, vai, bebe, criado_em) VALUES (?1, ?2, ?3, ?4, ?5)
          ON CONFLICT (churrasco_id, jogador_id) WHERE jogador_id IS NOT NULL DO UPDATE SET vai = ?3, bebe = ?4`).bind(ch.id, u.id, b.vai ? 1 : 0, b.bebe ? 1 : 0, agora()),
        env.DB.prepare("DELETE FROM churrasco_pessoas WHERE churrasco_id = ? AND trazido_por = ? AND jogador_id IS NULL").bind(ch.id, u.id),
        env.DB.prepare(`INSERT INTO churrasco_pessoas (churrasco_id, nome, trazido_por, vai, bebe, criado_em)
          SELECT ?1, value->>'nome', ?2, 1, value->>'bebe', ?3 FROM json_each(?4)`).bind(ch.id, u.id, agora(), JSON.stringify(b.vai ? conv : [])),
      ]);
      return verChurrasco(env, u, ch.id);
    }
  }
  if (seg[2] !== "admin") falha(404, "Rota não encontrada.");
  if (!pode(u, "churrasco")) falha(403, "Seu perfil não organiza o churrasco.");
  const id = +seg[3] || 0, acao = seg[4], sub = +seg[5] || 0;
  if (!id && m === "POST") {
    const b = await corpo(req);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(b.data || "")) falha(400, "Escolha a data.");
    if (await env.DB.prepare("SELECT id FROM churrascos WHERE data = ?").bind(b.data).first()) falha(409, "Já tem churrasco nesse dia.");
    const r = await env.DB.prepare("INSERT INTO churrascos (data, local, horas, modo, valor_fixo, pix, por_id, criado_em) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(b.data, String(b.local || "").slice(0, 80) || null, Math.max(1, Math.min(12, +b.horas || 4)), b.modo === "fixo" ? "fixo" : "rateio",
        b.modo === "fixo" ? Math.max(0, +b.valor_fixo || 0) : null, String(b.pix || "").slice(0, 120) || null, u.id, agora()).run();
    await logar(env, u.id, "churrasco:marcou:" + b.data);
    await notificar(env, null, "churrasco", { titulo: `🍖 Churrasco pós-jogo ${dataCurta(b.data)}`, corpo: "Vai no churrasco? Toque para responder.", url: "/#churrasco" }, "churrasco:" + b.data);
    return verChurrasco(env, u, r.meta.last_row_id);
  }
  const ch = await churrascoAtual(env, id);
  if (!ch) falha(404, "Churrasco não encontrado.");
  const aberto = () => { if (ch.status !== "aberto") falha(409, "A conta já foi fechada. Reabra para mudar."); };
  if (!acao && m === "PUT") {
    aberto();
    const b = await corpo(req);
    await env.DB.prepare("UPDATE churrascos SET local = ?, horas = ?, modo = ?, valor_fixo = ?, pix = ? WHERE id = ?")
      .bind(String(b.local || "").slice(0, 80) || null, Math.max(1, Math.min(12, +b.horas || 4)), b.modo === "fixo" ? "fixo" : "rateio",
        b.modo === "fixo" ? Math.max(0, +b.valor_fixo || 0) : null, String(b.pix || "").slice(0, 120) || null, ch.id).run();
    return verChurrasco(env, u, ch.id);
  }
  if (!acao && m === "DELETE") {
    await cancelarFinChurrasco(env, u, ch.id);
    await env.DB.batch([
      env.DB.prepare("DELETE FROM churrasco_pessoas WHERE churrasco_id = ?").bind(ch.id),
      env.DB.prepare("DELETE FROM churrasco_gastos WHERE churrasco_id = ?").bind(ch.id),
      env.DB.prepare("DELETE FROM churrascos WHERE id = ?").bind(ch.id),
    ]);
    return json({ ok: true });
  }
  if (acao === "pessoa") {
    aberto();
    const b = m === "DELETE" ? {} : await corpo(req);
    if (m === "POST") {
      const jid = +b.jogador_id || null, nome = String(b.nome || "").trim().slice(0, 40);
      if (!jid && !nome) falha(400, "Escolha o jogador ou escreva o nome do convidado.");
      if (jid) await env.DB.prepare(`INSERT INTO churrasco_pessoas (churrasco_id, jogador_id, vai, bebe, criado_em) VALUES (?1, ?2, 1, ?3, ?4)
          ON CONFLICT (churrasco_id, jogador_id) WHERE jogador_id IS NOT NULL DO UPDATE SET vai = 1, bebe = ?3`).bind(ch.id, jid, b.bebe ? 1 : 0, agora()).run();
      else if (+b.trazido_por && !await env.DB.prepare("SELECT 1 AS x FROM jogadores WHERE id = ?").bind(+b.trazido_por).first()) falha(400, "Escolha quem traz o convidado.");
      else await env.DB.prepare("INSERT INTO churrasco_pessoas (churrasco_id, nome, trazido_por, vai, bebe, criado_em) VALUES (?, ?, ?, 1, ?, ?)")
        .bind(ch.id, nome, +b.trazido_por || null, b.bebe ? 1 : 0, agora()).run();
    }
    if (m === "PUT" && sub) await env.DB.prepare("UPDATE churrasco_pessoas SET vai = COALESCE(?, vai), bebe = COALESCE(?, bebe) WHERE id = ? AND churrasco_id = ?")
      .bind(b.vai == null ? null : b.vai ? 1 : 0, b.bebe == null ? null : b.bebe ? 1 : 0, sub, ch.id).run();
    if (m === "DELETE" && sub) await env.DB.prepare("DELETE FROM churrasco_pessoas WHERE id = ? AND churrasco_id = ?").bind(sub, ch.id).run();
    return verChurrasco(env, u, ch.id);
  }
  if (acao === "gasto") {
    aberto();
    if (m === "POST") {
      const b = await corpo(req), valor = centavos(+String(b.valor).replace(",", "."));
      if (!String(b.descricao || "").trim() || !(valor > 0)) falha(400, "Escreva o que foi comprado e o valor.");
      await env.DB.prepare("INSERT INTO churrasco_gastos (churrasco_id, descricao, valor, tipo, pago_por, criado_em) VALUES (?, ?, ?, ?, ?, ?)")
        .bind(ch.id, String(b.descricao).trim().slice(0, 60), valor, b.tipo === "bebida" ? "bebida" : "geral", +b.pago_por || null, agora()).run();
    }
    if (m === "DELETE" && sub) await env.DB.prepare("DELETE FROM churrasco_gastos WHERE id = ? AND churrasco_id = ?").bind(sub, ch.id).run();
    return verChurrasco(env, u, ch.id);
  }
  if (acao === "pago" && m === "PUT") {
    const b = await corpo(req), pago = b.pago ? 2 : 0;
    const ps = (await env.DB.prepare("SELECT * FROM churrasco_pessoas WHERE churrasco_id = ? AND vai = 1").bind(ch.id).all()).results;
    const doGrupo = ps.filter(p => { const r = p.trazido_por || p.jogador_id; return (r ? "j" + r : "p" + p.id) === b.chave; });
    if (!doGrupo.length) falha(404, "Pessoa não encontrada.");
    await env.DB.prepare("UPDATE churrasco_pessoas SET pago = ? WHERE id IN (SELECT value FROM json_each(?))").bind(pago, JSON.stringify(doGrupo.map(p => p.id))).run();
    if (ch.status === "fechado" && ch.destino === "caixa") await receitaGrupoCaixa(env, u, ch, b.chave);
    return verChurrasco(env, u, ch.id);
  }
  if (acao === "fechar" && m === "POST") {
    aberto();
    const b = await corpo(req), destino = b.destino === "caixa" ? "caixa" : "rateio";
    await env.DB.prepare("UPDATE churrascos SET status = 'fechado', destino = ?, fechado_em = ? WHERE id = ?").bind(destino, agora(), ch.id).run();
    const ch2 = await churrascoAtual(env, ch.id);
    if (destino === "caixa") await lancarChurrascoNoCaixa(env, u, ch2);
    // cada um recebe a própria parte
    const v = JSON.parse(await (await verChurrasco(env, u, ch.id)).text());
    await notificarCada(env, "churrasco", v.calc.grupos.filter(g => g.jogador_id && g.valor > 0).map(g => ({ id: g.jogador_id, chave: `churrasco-conta:${ch.id}:${g.jogador_id}`,
      msg: { titulo: `🍖 Conta do churrasco ${dataCurta(ch.data)}`, corpo: `Sua parte: R$ ${g.valor.toFixed(2).replace(".", ",")}. Toque para ver o Pix.`, url: "/#churrasco" } })));
    await logar(env, u.id, "churrasco:fechou:" + ch.data + ":" + destino);
    return verChurrasco(env, u, ch.id);
  }
  if (acao === "reabrir" && m === "POST") {
    await cancelarFinChurrasco(env, u, ch.id);
    await env.DB.prepare("UPDATE churrascos SET status = 'aberto', destino = NULL, fechado_em = NULL WHERE id = ?").bind(ch.id).run();
    return verChurrasco(env, u, ch.id);
  }
  falha(404, "Rota não encontrada.");
}
/* fechar pelo caixa: todos os gastos e pagamentos confirmados de uma vez (número fixo de consultas) */
async function lancarChurrascoNoCaixa(env, u, ch) {
  const [cats, gs, ult] = await env.DB.batch([
    env.DB.prepare("SELECT id, tipo FROM fin_categorias WHERE nome = 'Churrasco'"),
    env.DB.prepare("SELECT * FROM churrasco_gastos WHERE churrasco_id = ? ORDER BY id").bind(ch.id),
    env.DB.prepare("SELECT MAX(COALESCE((SELECT MAX(id) FROM fin_lancamentos), 0), COALESCE((SELECT seq FROM sqlite_sequence WHERE name = 'fin_lancamentos'), 0)) AS n"),
  ]);
  const cat = t => cats.results.find(c => c.tipo === t)?.id ?? null, nome = `Churrasco ${dataCurta(ch.data)} · `;
  const v = JSON.parse(await (await verChurrasco(env, u, ch.id)).text());
  let id = ult.results[0].n;
  const desp = gs.results.map(g => ({ id: ++id, ref: g.id, tipo: "despesa", valor: g.valor, jog: g.pago_por, cat: cat("despesa"), txt: nome + g.descricao }));
  const rec = v.calc.grupos.filter(g => g.pago === 2 && g.valor > 0).map(g => ({ id: ++id, ref: g.ids[0], tipo: "receita", valor: g.valor, jog: g.jogador_id, cat: cat("receita"), txt: nome + g.nome }));
  if (!desp.length && !rec.length) return;
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO fin_lancamentos (id, tipo, data, valor, jogador_id, categoria_id, descricao, pago, por_id, criado_em)
      SELECT value->>'id', value->>'tipo', ?1, value->>'valor', value->>'jog', value->>'cat', value->>'txt', 1, ?2, ?3 FROM json_each(?4)`).bind(ch.data, u.id, agora(), JSON.stringify([...desp, ...rec])),
    env.DB.prepare("UPDATE churrasco_gastos SET fin_id = (SELECT value->>'id' FROM json_each(?1) WHERE value->>'ref' = churrasco_gastos.id) WHERE id IN (SELECT value->>'ref' FROM json_each(?1))").bind(JSON.stringify(desp)),
    env.DB.prepare("UPDATE churrasco_pessoas SET fin_id = (SELECT value->>'id' FROM json_each(?1) WHERE value->>'ref' = churrasco_pessoas.id) WHERE id IN (SELECT value->>'ref' FROM json_each(?1))").bind(JSON.stringify(rec)),
  ]);
}
/* caixa do time: o pagamento confirmado de um grupo vira receita (e sai se desmarcar) */
async function receitaGrupoCaixa(env, u, ch, chave) {
  const v = JSON.parse(await (await verChurrasco(env, u, ch.id)).text());
  const g = v.calc.grupos.find(x => x.chave === chave); if (!g) return;
  const dono = await env.DB.prepare("SELECT id, fin_id FROM churrasco_pessoas WHERE id = ?").bind(g.ids[0]).first();
  if (dono.fin_id) await env.DB.prepare("UPDATE fin_lancamentos SET cancelado_em = ?, cancelado_por = ? WHERE id = ? AND cancelado_em IS NULL").bind(agora(), u.id, dono.fin_id).run();
  let fin = null;
  if (g.pago === 2 && g.valor > 0) {
    const cat = await env.DB.prepare("SELECT id FROM fin_categorias WHERE nome = 'Churrasco' AND tipo = 'receita'").first();
    const r = await env.DB.prepare(`INSERT INTO fin_lancamentos (tipo, data, valor, jogador_id, categoria_id, descricao, pago, por_id, criado_em)
      VALUES ('receita', ?, ?, ?, ?, ?, 1, ?, ?)`).bind(ch.data, g.valor, g.jogador_id, cat?.id || null, `Churrasco ${dataCurta(ch.data)} · ${g.nome}`, u.id, agora()).run();
    fin = r.meta.last_row_id;
  }
  await env.DB.prepare("UPDATE churrasco_pessoas SET fin_id = ? WHERE id = ?").bind(fin, dono.id).run();
}
async function cancelarFinChurrasco(env, u, chId) {
  await env.DB.batch([
    env.DB.prepare(`UPDATE fin_lancamentos SET cancelado_em = ?1, cancelado_por = ?2 WHERE cancelado_em IS NULL AND id IN
      (SELECT fin_id FROM churrasco_gastos WHERE churrasco_id = ?3 AND fin_id IS NOT NULL UNION SELECT fin_id FROM churrasco_pessoas WHERE churrasco_id = ?3 AND fin_id IS NOT NULL)`).bind(agora(), u.id, chId),
    env.DB.prepare("UPDATE churrasco_gastos SET fin_id = NULL WHERE churrasco_id = ?").bind(chId),
    env.DB.prepare("UPDATE churrasco_pessoas SET fin_id = NULL WHERE churrasco_id = ?").bind(chId),
  ]);
}
