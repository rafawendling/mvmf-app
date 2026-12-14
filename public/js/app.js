/* App MVMF — navegação, login (celular + PIN) e área do administrador */

async function API(metodo, url, dados) {
  const r = await fetch(url, {
    method: metodo, credentials: "same-origin",
    headers: dados ? { "content-type": "application/json" } : {},
    body: dados ? JSON.stringify(dados) : undefined,
  });
  let j = {};
  try { j = await r.json(); } catch (e) {}
  if (!r.ok) { const e = new Error(j.erro || `Erro ${r.status}`); e.status = r.status; throw e; }
  return j;
}

let EU = null;                    // quem entrou (null = visitante)
let PERMS = new Set();            // permissões do perfil (ou do perfil Visitante)
const temPerm = (...ks) => !!(EU && EU.admin) || ks.some(k => PERMS.has(k));
const ESTATISTICAS = ["classif", "goleiros", "completo", "destaques", "jogos", "hoje"];
const ABAS = ["inicio", ...ESTATISTICAS, "cards", "votar", "presenca", "lista", "placar", "fin", "conta", "entrar", "admin"];
const ABAS_STATS = [["classif", "🏆 Classificação"], ["destaques", "📊 Destaques"], ["jogos", "🗓️ Jogos"], ["completo", "📋 Ranking"], ["goleiros", "🧤 Goleiros"]];
const TITULOS = { classif: "Classificação", goleiros: "Goleiros", completo: "Ranking completo", destaques: "Destaques", jogos: "Jogos",
  hoje: "Times do dia", cards: "Cards", votar: "Votar", lista: "Lista do próximo jogo", placar: "Placar ao vivo", fin: "Financeiro", conta: "Minha conta", entrar: "Entrar", admin: "Administração" };

/* ---------------------------------------------------------------- navegação */
function podeAba(t) {
  if (ESTATISTICAS.includes(t)) return temPerm("estatisticas");
  if (t === "cards") return temPerm("cards_todos") || (temPerm("cards") && !!DADOS?.config?.cards_publicos);
  if (t === "votar") return !!EU && temPerm("votar") && EU.tipo === "Fixo";
  if (t === "conta") return !!EU;
  if (t === "presenca") return presencaLigada();
  if (t === "lista") return podeOrganizar();
  if (t === "fin") return finLigado();
  if (t === "placar") return !!botaoPlacar();
  if (t === "admin") return !!EU && abasAdmin().length > 0;
  return true;
}
function abrirAba(t, sub) {
  if (!ABAS.includes(t)) t = "inicio";
  if (t !== "inicio" && t !== "entrar" && !podeAba(t)) t = EU ? "inicio" : (DADOS || t === "inicio" ? "inicio" : "entrar");
  document.querySelectorAll("section.tab").forEach(s => s.classList.toggle("on", s.id === "t-" + t));
  document.body.classList.toggle("em-inicio", t === "inicio");
  document.body.classList.toggle("com-kpis", t === "classif");
  const stats = ESTATISTICAS.includes(t) && t !== "hoje";
  document.body.classList.toggle("em-stats", stats);
  if (stats) $("#abas-stats").innerHTML = ABAS_STATS.map(([k, n]) => `<button class="${k === t ? "on" : ""}" onclick="abrirAba('${k}')">${n}</button>`).join("");
  if (t !== "inicio") $("#topo-pres").innerHTML = "";
  history.replaceState(null, "", "#" + t);
  scrollTo(0, 0);
  if (t === "inicio") renderInicio();
  if (t === "entrar") renderEntrar();
  if (t === "admin") renderAdmin(sub);
  if (t === "cards") renderCards();
  if (t === "votar") renderVotar();
  if (t === "conta") renderConta();
  if (t === "presenca") renderPresencaApp();
  if (t === "lista") renderListaOrg();
  if (t === "fin") renderFin();
  if (t === "placar") renderPlacar(); else if (typeof pararPlacar === "function") pararPlacar();
}

/* ---------------------------------------------------------------- conta */
async function carregarEu() {
  try { const r = await API("GET", "/api/eu"); EU = r.id ? r : null; PERMS = new Set(r.perms || []); } catch (e) { EU = null; PERMS = new Set(); }
  await Promise.all([carregarPresenca(), carregarFin(), carregarPrevisao()]);
  atualizarSelo();
  $("#conta").innerHTML = EU
    ? `<div class="quem">Olá,<b>${esc(EU.nome)}</b><small>${esc(EU.perfil || "")}</small></div><button class="btn-claro" onclick="sair()">Sair</button>`
    : `<button class="btn-claro" onclick="abrirAba('entrar')">Entrar</button>`;
}
async function sair() {
  await API("POST", "/api/auth/sair").catch(() => {});
  await carregarEu();
  abrirAba("inicio");
}

/* ---------------------------------------------------------------- início: botões por perfil */
function placarJogo(jg) {
  const ps = DADOS.participacoes.filter(p => p.jogo_id === jg.id);
  const g = t => ps.filter(p => p.time === t).reduce((a, p) => a + (p.gols || 0), 0) + ps.filter(p => p.time !== t).reduce((a, p) => a + (p.gols_contra || 0), 0);
  return [g("Azul"), g("Verde")];
}
function renderInicio() {
  const D = DADOS, jogos = D ? D.jogos : [];
  const escalado = jogos.filter(j => j.status === "escalado").sort((a, b) => b.data.localeCompare(a.data))[0];
  const ultimo = jogos.filter(j => j.status === "finalizado").sort((a, b) => b.data.localeCompare(a.data))[0];
  const pl = ultimo ? placarJogo(ultimo) : null;
  // bloco de presença acima de tudo (só na tela inicial)
  $("#topo-pres").innerHTML = topoPresenca();
  // faixa no cabeçalho: times publicados ou último jogo
  $("#hero-info").innerHTML = escalado ? `<div class="hi"><span>PRÓXIMO JOGO</span><b>${dm(escalado.data)} · times publicados</b></div>`
    : ultimo ? `<div class="hi"><span>ÚLTIMO JOGO · ${dm(ultimo.data)}</span><b>Azul ${pl[0]} × ${pl[1]} Verde</b></div>` : "";
  const pend = VT.pend || 0;
  const bt = (icone, titulo, sub, acao, cls = "", selo = 0) => `<button class="bt-ini ${cls}" onclick="${acao}">${selo ? `<span class="bd">${selo}</span>` : ""}
    <span class="i">${icone}</span><span class="tx"><b>${titulo}</b>${sub ? `<span class="s">${sub}</span>` : ""}</span></button>`;
  const pq = (icone, titulo, acao, selo = "") => `<button class="bt-ini sm" onclick="${acao}">${selo ? `<span class="bd">${selo}</span>` : ""}<span class="i">${icone}</span><b>${titulo}</b></button>`;
  const secao = (t, itens, cls = "grade-ini") => itens.length ? `<div class="ini-sec">${t}</div><div class="${cls}">${itens.join("")}</div>` : "";
  const bp = botaoPlacar();
  // organização
  const org = [];
  if (podeOrganizar()) org.push(bt("📋", "Lista do próximo jogo", resumoLista(), PR.dados.lista.situacao === "nao_aberta" ? "prAbrirAgora()" : "abrirAba('lista')", "org largo"));
  if (abasAdmin().some(a => a[0] === "sorteio")) org.push(bt("🎲", "Sorteio", podeOrganizar() ? "Leva a lista junto" : "Sortear e publicar os times", "abrirAba('admin','sorteio')"));
  if (bp && podeMarcar()) org.push(bt("⏱️", "Placar ao vivo", DADOS?.ao_vivo ? "Jogo em andamento" : bp.s, "abrirAba('placar')", DADOS?.ao_vivo ? "vivo" : ""));
  // agora
  const agora = [];
  if (DADOS?.ao_vivo && bp && !podeMarcar()) agora.push(bt("🔴", "Ao vivo", "Acompanhe o placar do jogo", "abrirAba('placar')", "vivo largo"));
  if (podeAba("votar")) agora.push(bt("🗳️", "Votar", pend ? `${pend} votação pendente${pend > 1 ? "s" : ""}` : VT.dados?.jogos?.length || VT.dados?.ciclo ? "Notas da rodada e atributos" : "Nada aberto agora", "abrirAba('votar')", pend ? "dk" : "", pend));
  if (temPerm("estatisticas")) agora.push(bt("⚽", "Times do dia", escalado ? `Jogo de ${dm(escalado.data)} publicado` : "Saem depois do sorteio", "abrirAba('hoje')", escalado ? "vd" : ""));
  // estatísticas e meu
  const fin = finLigado() ? resumoFin() : null;
  const meu = [];
  if (podeAba("cards")) meu.push(pq("🃏", "Cards", "abrirAba('cards')"));
  if (fin) meu.push(pq("💰", "Financeiro", "abrirAba('fin')", fin.cls === "rv" ? "!" : ""));
  const adm = ADMIN_BOTOES.filter(([k]) => k !== "sorteio" && abasAdmin().some(a => a[0] === k)).map(([k, icone, titulo]) => pq(icone, titulo === "Configurações" ? "Config." : titulo === "Acessos e perfis" ? "Acessos" : titulo, `abrirAba('admin','${k}')`));
  let h = secao("ORGANIZAÇÃO", org) + secao("AGORA", agora);
  if (org.length || adm.length) {
    // quem organiza: estatísticas compactas junto de "meu"; minha conta no fim
    const linha = temPerm("estatisticas") ? [pq("📊", "Estatísticas", "abrirAba('classif')"), ...meu] : meu;
    h += secao(temPerm("estatisticas") ? "ESTATÍSTICAS E MEU" : "MEU", linha, "grade-sm");
    h += secao("ADMINISTRAÇÃO", [...adm, ...(EU ? [pq("👤", "Minha conta", "abrirAba('conta')")] : [])], "grade-sm");
  } else {
    if (temPerm("estatisticas")) h += secao("ESTATÍSTICAS", [bt("📊", "Estatísticas do grupo", "Classificação, destaques, jogos, ranking e goleiros", "abrirAba('classif')", "largo")]);
    h += secao("MEU", [...meu, ...(EU ? [pq("👤", "Minha conta", "abrirAba('conta')")] : [])], "grade-sm");
  }
  $("#inicio").innerHTML = h + (EU ? "" : `<div class="card ini-entrar"><p class="note">É do grupo? Entre com seu celular e PIN para votar, ver seu card e muito mais.</p>
    <button class="btn" onclick="abrirAba('entrar')">Entrar</button></div>`);
}

/* ---------------------------------------------------------------- minha conta */
function renderConta() {
  if (!EU) return abrirAba("entrar");
  const foto = EU.foto ? `<div class="ft-img" style="background-image:url('${esc(EU.foto)}')"></div>` : `<div class="ft-img vazio">${esc(iniciais(EU.nome))}</div>`;
  $("#conta-corpo").innerHTML = `<div class="card conta-card">${foto}<div><h3>${esc(EU.nome)}</h3><p class="note">${esc(EU.tipo)} · perfil ${esc(EU.perfil || "")}</p></div></div>
    ${temPerm("foto_propria") ? `<div class="card"><h3>📸 Minha foto</h3><p class="note">A foto aparece no seu card. Dica: fundo liso, do peito para cima, de frente. Você ajusta o zoom e a posição vendo o card.</p>
      <input type="file" id="ft-arq" accept="image/*" hidden onchange="ftArquivo(this)">
      <button class="btn ok" onclick="ftMinha()">${EU.foto ? "Trocar foto" : "Enviar foto"}</button></div><div id="ft-editor"></div>` : ""}
    <div id="notif-corpo"></div>
    <div class="card"><button class="btn sec" onclick="sair()">Sair do app</button></div>`;
  renderNotificacoes();
}
async function ftMinha() {
  let cd = {};
  try { cd = await API("GET", "/api/cards"); } catch (e) {}
  FT.cards = Object.fromEntries((cd.cards || []).map(x => [x.id, x]));
  FT.jogadores = [{ id: EU.id, nome: EU.nome, tipo: EU.tipo, foto: EU.foto, pos_principal: null }];
  FT.proprio = true;
  ftEscolher(EU.id);
}

/* ---------------------------------------------------------------- entrar */
const LOGIN = { etapa: "celular", celular: localStorage.getItem("mvmf-celular") || "", nome: "", jogadores: [], msg: "" };

function renderEntrar() {
  const L = LOGIN, msg = L.msg ? `<div class="msg ${L.msgTipo || "err"}">${esc(L.msg)}</div>` : "";
  const trocar = `<button class="link" onclick="LOGIN.etapa='celular';LOGIN.msg='';renderEntrar()">Usar outro celular</button>`;
  let h = "";
  if (L.etapa === "celular") {
    h = `<h2>Entrar</h2><p class="note">Use o celular cadastrado no grupo.</p>
      <label class="campo"><span>Celular com DDD</span><input id="in-cel" type="tel" inputmode="tel" autocomplete="tel" placeholder="51 99999-8888" value="${esc(L.celular)}"></label>
      <button class="btn" id="bt-go" onclick="loginCelular()">Continuar</button>${msg}`;
  } else if (L.etapa === "vincular") {
    h = `<h2>Primeiro acesso do administrador</h2><p class="note">Este celular é de administrador e ainda não está ligado a um jogador. Quem é você?</p>
      <label class="campo"><span>Jogador</span><select id="in-jog">${L.jogadores.map(j => `<option value="${j.id}">${esc(j.nome)}</option>`).join("")}</select></label>
      <button class="btn" onclick="loginVincular()">Confirmar</button>${trocar}${msg}`;
  } else if (L.etapa === "criar_pin") {
    h = `<h2>Olá, ${esc(L.nome)}!</h2><p class="note">Crie um PIN de 4 números. Você vai usá-lo para entrar.</p>
      <label class="campo"><span>PIN</span><input id="in-pin" class="pin" type="password" inputmode="numeric" maxlength="4" autocomplete="new-password"></label>
      <label class="campo"><span>Repita o PIN</span><input id="in-pin2" class="pin" type="password" inputmode="numeric" maxlength="4" autocomplete="new-password"></label>
      <button class="btn" onclick="loginCriarPin()">Criar PIN</button>${trocar}${msg}`;
  } else if (L.etapa === "pin") {
    h = `<h2>Olá, ${esc(L.nome)}!</h2>
      <label class="campo"><span>Seu PIN</span><input id="in-pin" class="pin" type="password" inputmode="numeric" maxlength="4" autocomplete="current-password"></label>
      <button class="btn" onclick="loginEntrar()">Entrar</button>${trocar}
      <p class="note">Esqueceu o PIN? Peça ao administrador para resetar o seu acesso.</p>${msg}`;
  } else if (L.etapa === "aguardando") {
    h = `<h2>Quase lá, ${esc(L.nome)}!</h2>
      <div class="msg info">Seu acesso foi enviado para aprovação do administrador. Quando ele aprovar, entre com o seu celular e o PIN.</div>
      <button class="btn sec" style="margin-top:12px" onclick="LOGIN.etapa='pin';LOGIN.msg='';renderEntrar()">Já fui aprovado, quero entrar</button>${trocar}`;
  }
  $("#entrar").innerHTML = h;
  const foco = $("#in-pin") || $("#in-cel");
  if (foco) { foco.focus(); foco.addEventListener("keydown", e => { if (e.key === "Enter") foco.closest(".entrar").querySelector(".btn").click(); }); }
}
async function etapaLogin(promessa) {
  try {
    const r = await promessa;
    Object.assign(LOGIN, { etapa: r.etapa, nome: r.nome || LOGIN.nome, jogadores: r.jogadores || [], msg: "" });
    if (r.etapa === "ok") { await carregarEu(); await iniciarEstatisticas(); abrirAba("inicio"); return; }
  } catch (e) { LOGIN.msg = e.message; LOGIN.msgTipo = "err"; }
  renderEntrar();
}
function loginCelular() {
  LOGIN.celular = $("#in-cel").value.trim();
  localStorage.setItem("mvmf-celular", LOGIN.celular);
  etapaLogin(API("POST", "/api/auth/celular", { celular: LOGIN.celular }));
}
const loginVincular = () => etapaLogin(API("POST", "/api/auth/vincular", { celular: LOGIN.celular, jogador_id: $("#in-jog").value }));
function loginCriarPin() {
  const p1 = $("#in-pin").value, p2 = $("#in-pin2").value;
  if (!/^\d{4}$/.test(p1)) { LOGIN.msg = "O PIN deve ter 4 números."; return renderEntrar(); }
  if (p1 !== p2) { LOGIN.msg = "Os dois PINs não são iguais."; return renderEntrar(); }
  etapaLogin(API("POST", "/api/auth/criar-pin", { celular: LOGIN.celular, pin: p1 }));
}
const loginEntrar = () => etapaLogin(API("POST", "/api/auth/entrar", { celular: LOGIN.celular, pin: $("#in-pin").value }));

/* ---------------------------------------------------------------- administração */
const ADM = { aba: "sorteio" };
const POSICOES = ["Goleiro", "Defesa", "Ala", "Meio defensivo", "Meio ofensivo", "Atacante"];
const dataHora = s => s ? new Date(s.replace(" ", "T") + (s.includes("T") ? "" : "Z")).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "—";
const formatarCel = c => c ? c.replace(/^(\d{2})(\d{4,5})(\d{4})$/, "($1) $2-$3") : "";

/* abas da administração e a permissão de cada uma */
const ABAS_ADMIN = [["sorteio", "🎲 Sorteio", "sorteio"], ["lancar", "🗓️ Lançar jogo", "lancar_jogos"], ["votacoes", "🗳️ Votações", "votacoes"],
  ["jogadores", "👥 Jogadores", "jogadores"], ["fotos", "📸 Fotos", "jogadores"], ["notas", "⭐ Notas", "jogadores"],
  ["acessos", "🔑 Acessos", "acessos"], ["perfis", "🔐 Perfis", "acessos"], ["regras", "🔀 Regras do sorteio", "config"],
  ["config", "⚙️ Configurações", "config"], ["log", "📜 Registro", "acessos"]];
const ADMIN_BOTOES = [["sorteio", "🎲", "Sorteio", "Sortear e publicar os times"], ["lancar", "📝", "Lançar jogo", "Resultado e gols"],
  ["votacoes", "🗳️", "Votações", "Rodadas, atributos e cards"], ["jogadores", "👥", "Jogadores", "Cadastro, fotos e notas"],
  ["acessos", "🔐", "Acessos e perfis", "Aprovar e dar permissões"], ["config", "⚙️", "Configurações", "Regras e ajustes"]];
const abasAdmin = () => ABAS_ADMIN.filter(a => temPerm(a[2]));
/* cada botão da tela inicial abre só as abas do seu assunto (mesma divisão da tela inicial) */
const GRUPOS_ADMIN = [["Sorteio", ["sorteio", "regras"]], ["Lançar jogo", ["lancar"]], ["Votações", ["votacoes"]],
  ["Jogadores", ["jogadores", "fotos", "notas"]], ["Acessos e perfis", ["acessos", "perfis", "log"]], ["Configurações", ["config", "regras"]]];
async function renderAdmin(aba) {
  const abas = abasAdmin();
  if (aba) ADM.aba = aba;
  if (!abas.some(a => a[0] === ADM.aba)) ADM.aba = abas[0]?.[0];
  let pend = 0;
  if (temPerm("acessos")) try { pend = (await API("GET", "/api/admin/acessos")).acessos.filter(a => a.status === "pendente").length; } catch (e) {}
  // fica no grupo atual se ele tiver a aba (ex.: Regras do sorteio aberta a partir de Configurações)
  if (!ADM.grupo || !ADM.grupo[1].includes(ADM.aba)) ADM.grupo = GRUPOS_ADMIN.find(g => g[1].includes(ADM.aba));
  const grupo = ADM.grupo || ["Administração", abas.map(a => a[0])];
  const sub = abas.filter(([k]) => grupo[1].includes(k)).map(([k, t]) => [k, t + (k === "acessos" && pend ? `<span class="cnt">${pend}</span>` : "")]);
  $("#admin").innerHTML = `<h2>${grupo[0]}</h2>
    ${sub.length > 1 ? `<div class="subtabs">${sub.map(([k, t]) => `<button class="${ADM.aba === k ? "on" : ""}" onclick="renderAdmin('${k}')">${t}</button>`).join("")}</div>` : ""}
    <div id="adm-corpo"><div class="note">Carregando…</div></div>`;
  const c = $("#adm-corpo");
  try {
    if (ADM.aba === "sorteio") await SR.montar(c, API);
    if (ADM.aba === "lancar") await LC.montar(c, API);
    if (ADM.aba === "notas") await admNotas(c);
    if (ADM.aba === "votacoes") await admVotacoes(c);
    if (ADM.aba === "fotos") await admFotos(c);
    if (ADM.aba === "acessos") await admAcessos(c);
    if (ADM.aba === "perfis") await admPerfis(c);
    if (ADM.aba === "jogadores") await admJogadores(c);
    if (ADM.aba === "regras") await admRegras(c);
    if (ADM.aba === "config") await admConfig(c);
    if (ADM.aba === "log") await admLog(c);
  } catch (e) { c.innerHTML = `<div class="msg err">${esc(e.message)}</div>`; }
}

async function admAcessos(c) {
  const [{ acessos }, { perfis }] = await Promise.all([API("GET", "/api/admin/acessos"), API("GET", "/api/admin/perfis")]);
  const escolhiveis = perfis.filter(p => p.sistema !== "visitante" && (EU.admin || p.sistema !== "admin"));
  const selPerfil = a => !a.status || a.status === "bloqueado" ? "" : `<select class="perfil-sel" onchange="admPerfilAcesso(${a.id}, this)" ${a.id === EU.id ? "disabled" : ""}>
    ${escolhiveis.map(p => `<option value="${p.id}" ${p.id === a.perfil_id ? "selected" : ""}>${p.icone || ""} ${esc(p.nome)}</option>`).join("")}</select>`;
  const st = a => !a.status ? `<span class="pill">sem acesso</span>`
    : `<span class="pill ${a.status}">${a.status}</span>${a.status !== "bloqueado" && !a.tem_pin ? ' <span class="pill">PIN resetado</span>' : ""}`;
  const bt = (id, acao, txt, cls = "sec") => `<button class="btn ${cls} peq" onclick="admAcesso(${id},'${acao}','${txt}')">${txt}</button>`;
  const acoes = a => !a.status ? "" : [
    a.status === "pendente" && bt(a.id, "aprovar", "Aprovar", "ok"),
    a.status === "aprovado" && a.tem_pin && bt(a.id, "resetar", "Resetar PIN"),
    a.status === "bloqueado" ? bt(a.id, "desbloquear", "Desbloquear") : bt(a.id, "bloquear", "Bloquear", "perigo"),
  ].filter(Boolean).join(" ");
  const semCel = acessos.filter(a => !a.celular).length;
  c.innerHTML = `<div class="card">
    <p class="note">Jogadores entram com o celular cadastrado e um PIN de 4 números. Novos acessos ficam <b>pendentes</b> até você aprovar.
      ${semCel ? `<br>${semCel} jogadores ainda não têm celular cadastrado (aba Jogadores).` : ""}</p>
    <div class="tbl"><table class="lista-adm"><thead><tr><th>Jogador</th><th>Celular</th><th>Status</th><th>Perfil</th><th>Último acesso</th><th></th></tr></thead><tbody>
    ${acessos.map(a => `<tr><td><b class="${a.tipo === "Convidado" ? "conv" : ""}">${esc(a.nome)}</b></td><td>${formatarCel(a.celular) || '<span class="note">—</span>'}</td>
      <td>${st(a)}</td><td>${selPerfil(a)}</td><td>${dataHora(a.ultimo_acesso)}</td><td class="acoes">${acoes(a)}</td></tr>`).join("")}
    </tbody></table></div></div>`;
}
async function admPerfilAcesso(id, sel) {
  try { await API("PUT", `/api/admin/acessos/${id}/perfil`, { perfil_id: +sel.value }); sel.classList.add("salvo"); setTimeout(() => sel.classList.remove("salvo"), 900); }
  catch (e) { alert(e.message); renderAdmin("acessos"); }
}

/* ---------------------------------------------------------------- perfis de acesso */
const PF = { editar: null };
async function admPerfis(c) {
  const d = await API("GET", "/api/admin/perfis");
  PF.dados = d;
  const p = PF.editar === "novo" ? { id: null, nome: "", icone: "🔑", permissoes: ["estatisticas", "cards", "foto_propria", "presenca_confirmar", "votar", "fin_propria"] }
    : d.perfis.find(x => x.id === PF.editar);
  const desc = x => x.sistema === "admin" ? "Pode tudo, inclusive perfis" : x.sistema === "visitante" ? "Quem abre o app sem entrar"
    : `${x.permissoes.length} permissõ${x.permissoes.length === 1 ? "ão" : "es"}`;
  const lista = `<div class="card"><h3>Perfis</h3>
    <p class="note">Cada pessoa com acesso tem um perfil, escolhido na aba Acessos. Novos acessos entram como <b>Jogador</b>. O botão de cada área só aparece para quem tem a permissão e se o recurso estiver ligado.</p>
    ${d.perfis.map(x => `<div class="pf-linha"><span class="pf-ic">${x.icone || "🔑"}</span><div><b>${esc(x.nome)}</b>${x.sistema ? "" : ' <span class="pill">criado por você</span>'}
      <small>${desc(x)}${x.pessoas ? ` · ${x.pessoas} pessoa${x.pessoas > 1 ? "s" : ""}: ${esc(x.nomes || "")}` : ""}</small></div>
      ${x.sistema === "admin" ? "" : `<button class="btn sec peq" onclick="PF.editar=${x.id};renderAdmin('perfis')">Editar</button>`}</div>`).join("")}
    <button class="btn ok" style="margin-top:10px" onclick="PF.editar='novo';renderAdmin('perfis')">➕ Criar perfil</button></div>`;
  let form = "";
  if (p) {
    const vis = p.sistema === "visitante";
    const grupos = [...new Set(d.permissoes.map(x => x[2]))];
    form = `<div class="card" id="pf-form"><h3>${p.id ? "Editar " + esc(p.nome) : "Novo perfil"}</h3>
      <div class="form-grid"><label class="campo"><span>Nome</span><input id="pf-nome" value="${esc(p.nome)}" ${p.sistema ? "" : ""}></label>
        <label class="campo"><span>Ícone (emoji)</span><input id="pf-ic" value="${esc(p.icone || "")}" maxlength="4"></label></div>
      ${vis ? `<p class="note">Para quem não entrou no app, só estas duas opções fazem sentido.</p>` : ""}
      ${grupos.map(g => { const ks = d.permissoes.filter(x => x[2] === g && (!vis || d.visitante.includes(x[0])));
        return ks.length ? `<div class="pf-grupo">${g}</div>${ks.map(([k, t]) => `<label class="pf-ck"><input type="checkbox" value="${k}" ${p.permissoes.includes(k) ? "checked" : ""}> ${t}</label>`).join("")}` : ""; }).join("")}
      <div style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap"><button class="btn ok" onclick="admSalvarPerfil(${p.id || "null"})">Salvar perfil</button>
        <button class="btn sec" onclick="PF.editar=null;renderAdmin('perfis')">Cancelar</button>
        ${p.id && !p.sistema ? `<button class="btn perigo" onclick="admExcluirPerfil(${p.id})">Excluir perfil</button>` : ""}</div><div id="pf-msg"></div></div>`;
  }
  c.innerHTML = form + lista;
  if (p) $("#pf-form").scrollIntoView({ block: "start" });
}
async function admSalvarPerfil(id) {
  const b = { nome: $("#pf-nome").value, icone: $("#pf-ic").value, permissoes: [...document.querySelectorAll("#pf-form input[type=checkbox]:checked")].map(i => i.value) };
  try { await API(id ? "PUT" : "POST", "/api/admin/perfis" + (id ? "/" + id : ""), b); PF.editar = null; await renderAdmin("perfis"); await carregarEu(); }
  catch (e) { $("#pf-msg").innerHTML = `<div class="msg err">${esc(e.message)}</div>`; }
}
async function admExcluirPerfil(id) {
  if (!confirm("Excluir este perfil? Quem estiver nele passa para Jogador.")) return;
  try { await API("DELETE", "/api/admin/perfis/" + id); PF.editar = null; renderAdmin("perfis"); } catch (e) { alert(e.message); }
}
async function admAcesso(id, acao, txt) {
  if (["bloquear", "resetar"].includes(acao) && !confirm(`${txt}?`)) return;
  try { await API("POST", `/api/admin/acessos/${id}/${acao}`); } catch (e) { alert(e.message); }
  renderAdmin("acessos");
}

async function admJogadores(c, editar) {
  const { jogadores } = await API("GET", "/api/admin/jogadores");
  const j = editar ? jogadores.find(x => x.id === editar) : null;
  const opt = (v, lista, vazio = "—") => `<option value="">${vazio}</option>` + lista.map(x => `<option ${x === v ? "selected" : ""}>${x}</option>`).join("");
  c.innerHTML = `<div class="card" id="form-jog">
      <h3>${j ? "Editar " + esc(j.nome) : "Novo jogador"}</h3>
      <div class="form-grid">
        <label class="campo"><span>Nome</span><input id="fj-nome" value="${esc(j?.nome || "")}"></label>
        <label class="campo"><span>Tipo</span><select id="fj-tipo">${["Fixo", "Convidado"].map(t => `<option ${j?.tipo === t ? "selected" : ""}>${t}</option>`).join("")}</select></label>
        <label class="campo"><span>Celular com DDD</span><input id="fj-cel" type="tel" value="${esc(formatarCel(j?.celular))}" placeholder="51 99999-8888"></label>
        <label class="campo"><span>Posição principal</span><select id="fj-p1">${opt(j?.pos_principal, POSICOES)}</select></label>
        <label class="campo"><span>Posição secundária</span><select id="fj-p2">${opt(j?.pos_secundaria, POSICOES)}</select></label>
        <label class="campo"><span>Pé preferencial</span><select id="fj-pe">${opt(j?.pe, PES)}</select></label>
        <label class="campo"><span>Card (convidado frequente)?</span><select id="fj-card"><option value="0">Não</option><option value="1" ${j?.card_convidado ? "selected" : ""}>Sim</option></select></label>
        <label class="campo"><span>Também joga no gol?</span><select id="fj-gol"><option value="0">Não</option><option value="1" ${j?.joga_no_gol ? "selected" : ""}>Sim</option></select></label>
        <label class="campo"><span>Situação</span><select id="fj-ativo"><option value="1">Ativo</option><option value="0" ${j && !j.ativo ? "selected" : ""}>Inativo</option></select></label>
      </div>
      <div style="margin-top:12px;display:flex;gap:8px">
        <button class="btn ok" onclick="admSalvarJogador(${j ? j.id : "null"})">Salvar</button>
        ${j ? `<button class="btn sec" onclick="renderAdmin('jogadores')">Cancelar</button>` : ""}
      </div><div id="fj-msg"></div>
    </div>
    <div class="card" style="margin-top:14px"><div class="tbl"><table class="lista-adm">
      <thead><tr><th>Jogador</th><th>Tipo</th><th>Celular</th><th>Posições</th><th>Pé</th><th>Jogos</th><th></th></tr></thead><tbody>
      ${jogadores.map(x => `<tr style="${x.ativo ? "" : "opacity:.5"}"><td><b class="${x.tipo === "Convidado" ? "conv" : ""}">${esc(x.nome)}</b></td><td>${x.tipo}</td>
        <td>${formatarCel(x.celular) || '<span class="note">—</span>'}</td><td>${[x.pos_principal, x.pos_secundaria].filter(Boolean).join(" / ") || '<span class="note">—</span>'}${x.joga_no_gol && x.pos_principal !== "Goleiro" ? " · 🧤" : ""}</td>
        <td><select class="pe-sel" onchange="admPe(${x.id}, this)">${opt(x.pe, PES)}</select></td>
        <td>${x.jogos}</td><td class="acoes"><button class="btn sec peq" onclick="admJogadores($('#adm-corpo'),${x.id});scrollTo(0,0)">Editar</button></td></tr>`).join("")}
      </tbody></table></div></div>`;
}
const PES = ["Destro", "Canhoto", "Ambidestro"];
async function admPe(id, sel) {
  try { await API("PUT", `/api/admin/jogadores/${id}/pe`, { pe: sel.value }); sel.classList.add("salvo"); setTimeout(() => sel.classList.remove("salvo"), 900); CARDS.dados = null; }
  catch (e) { alert(e.message); }
}
async function admSalvarJogador(id) {
  const b = { nome: $("#fj-nome").value, tipo: $("#fj-tipo").value, celular: $("#fj-cel").value, pos_principal: $("#fj-p1").value,
    pos_secundaria: $("#fj-p2").value, joga_no_gol: $("#fj-gol").value === "1", card_convidado: $("#fj-card").value === "1", pe: $("#fj-pe").value, ativo: $("#fj-ativo").value === "1" };
  try {
    await API(id ? "PUT" : "POST", "/api/admin/jogadores" + (id ? "/" + id : ""), b);
    await renderAdmin("jogadores");
    $("#fj-msg").innerHTML = `<div class="msg ok">Salvo.</div>`;
  } catch (e) { $("#fj-msg").innerHTML = `<div class="msg err">${esc(e.message)}</div>`; }
}

async function admNotas(c) {
  const [{ jogadores }, cd] = await Promise.all([API("GET", "/api/admin/jogadores"), API("GET", "/api/cards")]);
  const geral = Object.fromEntries((cd.cards || []).map(x => [x.id, x]));
  const ativos = jogadores.filter(j => j.ativo);
  const opts = v => ["", 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5].map(n => `<option value="${n}" ${String(v ?? "") === String(n) ? "selected" : ""}>${n === "" ? "—" : String(n).replace(".", ",")}</option>`).join("");
  const comNota = ativos.filter(j => j.nota_ajuste != null);
  c.innerHTML = `<div class="card">
    <p class="note"><b>Nota inicial</b> (1 a 5): ponto de partida de cada jogador. Só você vê. Ela é usada enquanto o jogador não tem
      atributos avaliados nem votos das rodadas; depois disso a <b>nota geral</b> (0 a 99) passa a vir da votação do grupo (60%) e dos números dos jogos.
      O sorteio usa a nota geral. ${comNota.length} de ${ativos.length} com nota inicial.</p>
    <div class="tbl"><table class="lista-adm"><thead><tr><th>Jogador</th><th>Posições</th><th>Jogos</th><th>Nota inicial</th><th>Nota geral</th></tr></thead><tbody>
      ${ativos.map(j => `<tr><td><b class="${j.tipo === "Convidado" ? "conv" : ""}">${esc(j.nome)}</b></td>
        <td>${[j.pos_principal, j.pos_secundaria].filter(Boolean).join(" / ") || '<span class="note">—</span>'}</td><td>${j.jogos}</td>
        <td><select class="nota-sel" data-id="${j.id}">${opts(j.nota_ajuste)}</select></td>
        <td>${geral[j.id] ? `<span class="pill-faixa ${geral[j.id].faixa}">${geral[j.id].overall ?? "–"}</span>` : "–"}</td></tr>`).join("")}
    </tbody></table></div>
    <button class="btn ok" style="margin-top:12px" onclick="admSalvarNotas()">Salvar notas</button><div id="nt-msg"></div></div>`;
}
async function admSalvarNotas() {
  const notas = [...document.querySelectorAll(".nota-sel")].map(s => ({ id: +s.dataset.id, nota: s.value }));
  try { await API("PUT", "/api/admin/notas", { notas }); CARDS.dados = null; await renderAdmin("notas"); $("#nt-msg").innerHTML = `<div class="msg ok">Notas salvas.</div>`; }
  catch (e) { $("#nt-msg").innerHTML = `<div class="msg err">${esc(e.message)}</div>`; }
}

/* ---------------------------------------------------------------- votações (admin) */
async function admVotacoes(c) {
  const [v, cfg, jg] = await Promise.all([API("GET", "/api/admin/votacoes"), API("GET", "/api/admin/config"), API("GET", "/api/admin/jogadores")]);
  const total = typeof S !== "undefined" && S ? S.total : 0;
  const convs = jg.jogadores.filter(j => j.ativo && j.tipo === "Convidado").sort((a, b) => b.jogos - a.jogos || a.nome.localeCompare(b.nome, "pt-BR"));
  const fixos = jg.jogadores.filter(j => j.ativo && j.tipo === "Fixo").length;
  const conf = Object.fromEntries(cfg.config.map(x => [x.chave, x.valor]));
  const publico = conf.cards_publicos === "1";
  const fmt = iso => iso ? new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "";
  const dt = d => d.split("-").reverse().join("/");
  const sit = { aberta: '<span class="pill ok">aberta</span>', encerrada: '<span class="pill">encerrada</span>', sem: '<span class="pill">sem votação</span>' };
  const ciclo = v.ciclos[0];
  c.innerHTML = `
  <div class="card"><h3>Cards</h3>
    <p class="note">${publico ? "Os cards estão <b>liberados para todos</b>." : "Os cards estão <b>visíveis só para você</b>. Confira as notas e as fotos antes de liberar."}</p>
    <button class="btn ${publico ? "sec" : "ok"}" onclick="admCardsPublicos(${publico ? 0 : 1})">${publico ? "Esconder cards" : "Liberar cards para todos"}</button>
    <button class="btn sec" onclick="abrirAba('cards')">Ver cards</button>
    <h4>Quem tem card</h4>
    <p class="note">Os ${fixos} fixos têm card. Marque os convidados que jogam com frequência para eles terem card também
      (e entrarem na avaliação de atributos). Os outros convidados continuam recebendo notas das rodadas e entrando no sorteio.</p>
    <div class="cv-lista">${convs.map(j => `<label class="cv-item ${j.card_convidado ? "on" : ""}"><input type="checkbox" ${j.card_convidado ? "checked" : ""} onchange="admCardConvidado(${j.id}, this.checked)">
      <span class="conv">${esc(j.nome)}</span><small>${j.jogos} jogo${j.jogos === 1 ? "" : "s"}${total ? ` · ${Math.round(100 * j.jogos / total)}%` : ""}</small></label>`).join("")}</div></div>
  <div class="card"><h3>Notas das rodadas</h3>
    <p class="note">Ao finalizar um jogo em “Lançar jogo”, a votação abre sozinha por ${v.config.votacao_prazo_horas} horas. Só os fixos que jogaram votam.
      A nota só conta depois que a votação encerra. Você vê quem falta votar, nunca o voto de ninguém.</p>
    <div class="tbl"><table class="lista-adm"><thead><tr><th>Jogo</th><th>Situação</th><th>Votaram</th><th>Faltam</th><th></th></tr></thead><tbody>
    ${v.jogos.map(j => `<tr><td><b>${dt(j.data)}</b></td><td>${sit[j.situacao]}${j.situacao === "aberta" ? `<br><small class="note">até ${fmt(j.votacao_ate)}</small>` : ""}</td>
      <td>${j.votaram} de ${j.eleitores}</td><td><small>${j.situacao === "aberta" ? esc(j.faltam.join(", ")) || "ninguém 🎉" : ""}</small></td>
      <td class="acoes">${j.situacao === "aberta"
        ? `<button class="btn sec peq" onclick="admVotacao(${j.id},'encerrar')">Encerrar</button> <button class="btn sec peq" onclick="admAvisoWhats('${j.data}','${j.votacao_ate}')">📋 Aviso</button>`
        : `<button class="btn sec peq" onclick="admVotacao(${j.id},'abrir')">${j.situacao === "sem" ? "Abrir votação" : "Reabrir"}</button>`}</td></tr>`).join("")}
    </tbody></table></div></div>
  <div class="card"><h3>Avaliação de atributos</h3>
    <p class="note">Os fixos avaliam os 6 atributos de cada jogador (1 a 5). O resultado vira os atributos do card e entra na nota geral quando a avaliação encerra.
      Você escolhe até quando fica aberta (ou deixa sem prazo e encerra quando quiser); a ideia é repetir a cada ${v.config.revisao_atributos_meses} meses.</p>
    ${ciclo ? `<p><b>${ciclo.situacao === "aberto" ? "Aberta" : "Última"}:</b> ${fmt(ciclo.inicio)} a ${ciclo.fim.startsWith("9999") ? "quando você encerrar" : fmt(ciclo.fim)} · ${ciclo.votantes} votante(s) · ${ciclo.avaliacoes} avaliações de jogador</p>
      ${ciclo.situacao === "aberto" ? `<p class="note">Ainda não avaliaram ninguém: ${esc(ciclo.faltam.join(", ")) || "todos já começaram 🎉"}</p>` : ""}` : `<p class="note">Nenhuma avaliação feita ainda. A primeira define o ponto de partida dos cards.</p>`}
    ${ciclo && ciclo.situacao === "aberto"
      ? `${campoPrazo(ciclo.fim)}
         <button class="btn sec" onclick="admCiclo('prazo', ${ciclo.id})">Mudar prazo</button>
         <button class="btn sec" onclick="admCiclo('encerrar', ${ciclo.id})">Encerrar avaliação agora</button>
         <button class="btn sec" onclick="admAvisoCiclo('${ciclo.fim}')">📋 Aviso para o WhatsApp</button>`
      : `${campoPrazo(null)}
         ${ciclo ? `<button class="btn ok" onclick="admCiclo('reabrir', ${ciclo.id})">Reabrir a última avaliação</button>
           <button class="btn sec" onclick="admCiclo('abrir')">Abrir avaliação nova (do zero)</button>
           <p class="note">Reabrir mantém todas as notas já dadas: quem faltou pode avaliar e quem já avaliou pode mudar.
             Enquanto estiver reaberta, os cards continuam com o resultado do último encerramento.</p>`
         : `<button class="btn ok" onclick="admCiclo('abrir')">Abrir avaliação de atributos</button>`}`}
    <div id="vt-adm-msg"></div></div>`;
}
async function admCardConvidado(id, on) {
  try { await API("PUT", `/api/admin/jogadores/${id}/card`, { card: on ? 1 : 0 }); CARDS.dados = null; renderAdmin("votacoes"); } catch (e) { alert(e.message); }
}
async function admCardsPublicos(v) { await API("PUT", "/api/admin/config", { cards_publicos: v }); CARDS.dados = null; renderAdmin("votacoes"); }
async function admVotacao(id, acao) {
  if (acao === "encerrar" && !confirm("Encerrar a votação agora? As notas passam a contar e ninguém mais vota neste jogo.")) return;
  try {
    await API("POST", `/api/admin/votacoes/${id}/${acao}`); CARDS.dados = null; renderAdmin("votacoes");
    if (acao === "encerrar" && typeof iniciarEstatisticas === "function") iniciarEstatisticas();
  } catch (e) { alert(e.message); }
}
function campoPrazo(fimAtual) {
  const sem = fimAtual && fimAtual.startsWith("9999");
  let dia = "";
  if (fimAtual && !sem) { const d = new Date(fimAtual); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); dia = d.toISOString().slice(0, 10); }
  if (!fimAtual) { const d = new Date(Date.now() + 7 * 86400000); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); dia = d.toISOString().slice(0, 10); }
  return `<div class="form-grid" style="margin:8px 0">
    <label class="campo"><span>Aberta até (fim do dia)</span><input type="date" id="ci-fim" value="${dia}" ${sem ? "disabled" : ""}></label>
    <label class="campo"><span>&nbsp;</span><span class="chk"><input type="checkbox" id="ci-sem" ${sem ? "checked" : ""} onchange="$('#ci-fim').disabled=this.checked"> Sem prazo — eu encerro quando quiser</span></label></div>`;
}
function prazoEscolhido() {
  if ($("#ci-sem").checked) return { semPrazo: true };
  const v = $("#ci-fim").value;
  if (!v) throw new Error("Escolha a data ou marque “sem prazo”.");
  const [y, m, d] = v.split("-").map(Number);
  return { fim: new Date(y, m - 1, d, 23, 59, 0).toISOString() };
}
async function admCiclo(acao, id) {
  try {
    if (acao === "abrir") { const p = prazoEscolhido(); if (!confirm(document.querySelector("[onclick*=reabrir]") ? "Abrir uma avaliação NOVA, do zero? Todos vão ter que avaliar de novo. Para continuar a anterior, use “Reabrir”." : "Abrir a avaliação de atributos para todos os fixos?")) return; await API("POST", "/api/admin/ciclos", p); }
    else if (acao === "prazo") { await API("POST", `/api/admin/ciclos/${id}/prazo`, prazoEscolhido()); }
    else if (acao === "reabrir") { const p = prazoEscolhido(); if (!confirm("Reabrir a última avaliação de atributos? As notas já dadas continuam valendo.")) return; await API("POST", `/api/admin/ciclos/${id}/reabrir`, p); }
    else { if (!confirm("Encerrar a avaliação agora? Os atributos passam a valer nos cards.")) return; await API("POST", `/api/admin/ciclos/${id}/encerrar`); }
    CARDS.dados = null; renderAdmin("votacoes");
  } catch (e) { $("#vt-adm-msg").innerHTML = `<div class="msg err">${esc(e.message)}</div>`; }
}
async function copiarTexto(t) { try { await navigator.clipboard.writeText(t); alert("Texto copiado. Cole no grupo do WhatsApp."); } catch (e) { prompt("Copie o texto:", t); } }
function admAvisoWhats(data, ate) {
  const d = data.split("-").reverse().join("/"), f = new Date(ate).toLocaleString("pt-BR", { weekday: "long", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  copiarTexto(`🗳️ *Votação do jogo de ${d} aberta!*\nQuem jogou dá nota de 1 a 5 para os outros (anônimo).\nVale até ${f}.\n👉 ${location.origin}/#votar`);
}
function admAvisoCiclo(ate) {
  const f = ate.startsWith("9999") ? "o fim da avaliação (vou avisar)" : new Date(ate).toLocaleString("pt-BR", { weekday: "long", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  copiarTexto(`🃏 *Avaliação de atributos aberta!*\nAvalie Finalização, Passe, Drible, Defesa, Velocidade e Físico (goleiros têm os deles) de quem você conhece, de 1 a 5. É anônimo e vira o card de cada um.\nVale até ${f}.\n👉 ${location.origin}/#votar`);
}

/* ---------------------------------------------------------------- fotos (admin) */
const FT = { img: null, id: null, zoom: 1, x: 0, y: 0, cards: {}, verso: false };
async function admFotos(c) {
  FT.proprio = false;
  const [{ jogadores }, cd] = await Promise.all([API("GET", "/api/admin/jogadores"), API("GET", "/api/cards").catch(() => ({}))]);
  FT.cards = Object.fromEntries((cd.cards || []).map(x => [x.id, x]));
  const ativos = jogadores.filter(j => j.ativo);
  c.innerHTML = `<div class="card"><p class="note">Toque em um jogador para tirar ou escolher a foto. Você ajusta o zoom e a posição vendo o card.
    Dica: fundo liso, do peito para cima, de frente. ${ativos.filter(j => j.foto).length} de ${ativos.length} com foto.</p>
    <input type="file" id="ft-arq" accept="image/*" hidden onchange="ftArquivo(this)">
    <div class="ft-grade">${ativos.map(j => `<button class="ft-item" onclick="ftEscolher(${j.id})">
      ${j.foto ? `<div class="ft-img" style="background-image:url('${esc(j.foto)}')"></div>` : `<div class="ft-img vazio">${esc(iniciais(j.nome))}</div>`}
      <span class="${j.tipo === "Convidado" ? "conv" : ""}">${esc(j.nome)}</span></button>`).join("")}</div></div>
    <div id="ft-editor"></div>`;
  FT.jogadores = ativos;
}
function ftEscolher(id) { FT.id = id; const i = $("#ft-arq"); i.value = ""; i.click(); }
function ftArquivo(inp) {
  const f = inp.files[0]; if (!f) return;
  const img = new Image();
  img.onload = () => { FT.img = img; FT.zoom = 1; FT.x = 0; FT.y = 0; FT.verso = false; ftEditor(); };
  img.onerror = () => alert("Não consegui abrir essa imagem. Tente uma foto JPG ou PNG.");
  img.src = URL.createObjectURL(f);
}
function ftCardBase() {
  const j = FT.jogadores.find(x => x.id === FT.id);
  return FT.cards[j.id] || { id: j.id, nome: j.nome, tipo: j.tipo, pos1: j.pos_principal, pos2: j.pos_secundaria, goleiro: j.pos_principal === "Goleiro",
    overall: null, faixa: "padrao", atributos: null, rodadas: [], serie: [] };
}
function ftEditor() {
  const j = FT.jogadores.find(x => x.id === FT.id);
  $("#ft-editor").innerHTML = `<div class="card"><h3>Foto de ${esc(j.nome)}</h3>
    <p class="note">Arraste a foto no card ou use os controles. O que aparece aqui é exatamente como vai ficar.</p>
    <div class="ft-prev" id="ft-prev"></div>
    <canvas id="ft-canvas" width="480" height="507" hidden></canvas>
    <label class="campo"><span>Zoom</span><input type="range" id="ft-zoom" min="1" max="3" step="0.02" value="${FT.zoom}" oninput="FT.zoom=+this.value;ftDesenhar()"></label>
    <label class="campo"><span>Esquerda ↔ direita</span><input type="range" id="ft-x" min="-1" max="1" step="0.01" value="${FT.x}" oninput="FT.x=+this.value;ftDesenhar()"></label>
    <label class="campo"><span>Cima ↕ baixo</span><input type="range" id="ft-y" min="-1" max="1" step="0.01" value="${FT.y}" oninput="FT.y=+this.value;ftDesenhar()"></label>
    <div class="form-grid"><button class="btn sec" id="ft-virar" onclick="FT.verso=!FT.verso;this.textContent=FT.verso?'↻ Ver frente':'↻ Ver verso';ftDesenhar()">↻ Ver verso</button>
      <button class="btn sec" onclick="$('#ft-editor').innerHTML=''">Cancelar</button>
      ${j.foto ? `<button class="btn sec" onclick="ftExcluir()">Remover foto</button>` : ""}
      <button class="btn ok" onclick="ftSalvar()">Salvar foto</button></div><div id="ft-msg"></div></div>`;
  ftDesenhar();
  ftArrastar();
  $("#ft-editor").scrollIntoView({ behavior: "smooth" });
}
let ftQuadro = 0;
function ftDesenhar() {
  const cv = $("#ft-canvas"), g = cv.getContext("2d"), im = FT.img;
  const base = Math.max(cv.width / im.width, cv.height / im.height) * FT.zoom;
  const w = im.width * base, h = im.height * base;
  const dx = (cv.width - w) / 2 - FT.x * Math.max(0, (w - cv.width) / 2);
  const dy = (cv.height - h) / 2 - FT.y * Math.max(0, (h - cv.height) / 2);
  g.fillStyle = "#fff"; g.fillRect(0, 0, cv.width, cv.height);
  g.drawImage(im, dx, dy, w, h);
  cancelAnimationFrame(ftQuadro);
  ftQuadro = requestAnimationFrame(() => {
    const c = { ...ftCardBase(), foto: cv.toDataURL("image/jpeg", 0.8) };
    const escala = Math.min(1, (window.innerWidth - 60) / 300);
    $("#ft-prev").innerHTML = cardHTML(c, escala).replace("onclick=\"this.classList.toggle('virado')\"", "");
    if (FT.verso) $("#ft-prev .cd").classList.add("virado");
  });
}
function ftArrastar() {
  const alvo = $("#ft-prev");
  let ini = null;
  alvo.onpointerdown = e => { ini = { px: e.clientX, py: e.clientY, x: FT.x, y: FT.y }; alvo.setPointerCapture(e.pointerId); };
  alvo.onpointermove = e => {
    if (!ini || FT.verso) return;
    const k = 1 / (110 * FT.zoom);
    FT.x = Math.max(-1, Math.min(1, ini.x - (e.clientX - ini.px) * k));
    FT.y = Math.max(-1, Math.min(1, ini.y - (e.clientY - ini.py) * k));
    $("#ft-x").value = FT.x; $("#ft-y").value = FT.y;
    ftDesenhar();
  };
  alvo.onpointerup = alvo.onpointercancel = () => { ini = null; };
}
async function ftSalvar() {
  const dados = $("#ft-canvas").toDataURL("image/jpeg", 0.82);
  try {
    if (FT.proprio) { const r = await API("PUT", "/api/minha/foto", { dados }); EU.foto = r.foto; CARDS.dados = null; renderConta(); return; }
    await API("PUT", `/api/admin/fotos/${FT.id}`, { dados }); CARDS.dados = null; await renderAdmin("fotos");
  } catch (e) { $("#ft-msg").innerHTML = `<div class="msg err">${esc(e.message)}</div>`; }
}
async function ftExcluir() {
  if (!confirm("Remover a foto?")) return;
  if (FT.proprio) { await API("DELETE", "/api/minha/foto"); EU.foto = null; CARDS.dados = null; return renderConta(); }
  await API("DELETE", `/api/admin/fotos/${FT.id}`); CARDS.dados = null; renderAdmin("fotos");
}

/* ---------------------------------------------------------------- times do dia (público) */
function renderTimesDoDia() {
  if (!DADOS) return;
  const esc_ = DADOS.jogos.filter(j => j.status === "escalado").sort((a, b) => b.data.localeCompare(a.data))[0];
  const alvo = $("#times-dia");
  if (!esc_) { alvo.innerHTML = `<div class="card"><p class="note">Os times do próximo jogo aparecem aqui assim que forem sorteados.</p></div>`; return; }
  const nome = Object.fromEntries(DADOS.jogadores.map(j => [j.id, j]));
  const ps = DADOS.participacoes.filter(p => p.jogo_id === esc_.id);
  const [y, m, d] = esc_.data.split("-");
  const time = (t, k) => {
    const lt = ps.filter(p => p.time === t).sort((a, b) => porPosicao(nome[a.jogador_id], nome[b.jogador_id]));
    const li = p => { const j = nome[p.jogador_id] || {}; return `<li><span class="${j.tipo === "Convidado" ? "conv" : ""}">${esc(j.nome)}</span></li>`; };
    const gol = lt.filter(p => p.goleiro), tit = lt.filter(p => !p.goleiro && p.titular !== 0), res = lt.filter(p => !p.goleiro && p.titular === 0);
    return `<div class="card time-card ${k}"><h3>${t}</h3>
      <div class="papel">🧤 Goleiro</div><ul class="tl">${gol.map(li).join("") || "<li>—</li>"}</ul>
      <div class="papel">Titulares</div><ul class="tl">${tit.map(li).join("")}</ul>
      ${res.length ? `<div class="papel">Reservas</div><ul class="tl">${res.map(li).join("")}</ul>` : ""}</div>`;
  };
  alvo.innerHTML = `<p class="note">Jogo de ${d}/${m}/${y}. Convidados em <span class="conv">laranja</span>.</p>
    ${blocoPrevisao(esc_.data)}<div class="times">${time("Azul", "azul")}${time("Verde", "verde")}</div>`;
}

const TIPOS_REGRA = {
  nunca_juntos: ["Nunca juntos", 2], sempre_juntos: ["Sempre juntos", 2],
  sp_separados: ["Sempre que possível separados", 2],
  pref_separados: ["Preferencialmente separados", 2], pref_juntos: ["Preferencialmente juntos", 2],
  sempre_azul: ["Sempre no Azul", 1], sempre_verde: ["Sempre no Verde", 1],
  pref_azul: ["Preferencialmente no Azul", 1], pref_verde: ["Preferencialmente no Verde", 1],
  grupo_espalhado: ["Grupo: nunca todos no mesmo time", 4],
};
const OPCOES_SORTEIO = [
  ["rodizio_banco", "Rodízio do banco", "Quem foi reserva no jogo anterior começa como titular."],
  ["dividir_convidados", "Espalhar convidados", "Os convidados ficam divididos entre os dois times."],
  ["equilibrar_atributos", "Equilibrar atributos", "Além da nota geral, equilibra cada atributo (velocidade, defesa...). Só faz efeito depois da avaliação de atributos."],
];
async function admRegras(c) {
  const [{ regras }, { jogadores }, { config }] = await Promise.all([API("GET", "/api/admin/regras"), API("GET", "/api/admin/jogadores"), API("GET", "/api/admin/config")]);
  const conf = Object.fromEntries(config.map(x => [x.chave, x.valor]));
  const opts = `<option value="">—</option>` + jogadores.filter(j => j.ativo).map(j => `<option value="${j.id}">${esc(j.nome)}</option>`).join("");
  const desc = r => { const n = r.nomes.map(x => `<b>${esc(x)}</b>`); return TIPOS_REGRA[r.regra][1] === 1 ? n[0] : r.regra === "grupo_espalhado" ? n.join(", ") : `${n[0]} e ${n[1]}`; };
  c.innerHTML = `<div class="card"><h3>Regras entre jogadores</h3>
    <p class="note"><b>Obrigatórias</b> (nunca, sempre, grupo): só são quebradas se for impossível cumprir.
      <b>Sempre que possível separados</b>: o equilíbrio nunca separa a dupla; só fica junta se não houver outro jeito por causa de outras regras.
      <b>Preferenciais</b>: o sorteio segue, mas abre mão quando deixariam os times desequilibrados. Em todos os casos aparece um aviso.</p>
    <div class="form-grid">
      <label class="campo"><span>Regra</span><select id="rg-r" onchange="rgCampos()">${Object.entries(TIPOS_REGRA).map(([k, [t]]) => `<option value="${k}">${t}</option>`).join("")}</select></label>
      ${[1, 2, 3, 4].map(n => `<label class="campo rg-j" data-n="${n}"><span>Jogador ${n}</span><select id="rg-${n}">${opts}</select></label>`).join("")}
      <button class="btn ok" onclick="admCriarRegra()">Adicionar</button>
    </div><div id="rg-msg"></div>
    <div class="tbl" style="margin-top:14px"><table class="lista-adm"><thead><tr><th>Jogadores</th><th>Regra</th><th></th></tr></thead><tbody>
      ${regras.map(r => `<tr><td>${desc(r)}</td><td>${TIPOS_REGRA[r.regra][0]}</td>
        <td class="acoes"><button class="btn perigo peq" onclick="admExcluirRegra(${r.id})">Excluir</button></td></tr>`).join("") || `<tr><td colspan="3" class="note">Nenhuma regra.</td></tr>`}
    </tbody></table></div></div>
  <div class="card"><h3>Opções do sorteio</h3>
    ${OPCOES_SORTEIO.map(([k, t, d]) => `<label class="cv-item ${conf[k] !== "0" ? "on" : ""}" style="margin-bottom:6px"><input type="checkbox" ${conf[k] !== "0" ? "checked" : ""} onchange="admOpcaoSorteio('${k}', this.checked)">
      <span>${t}</span><small>${d}</small></label>`).join("")}
  </div>`;
  rgCampos();
}
function rgCampos() {
  const qtd = TIPOS_REGRA[$("#rg-r").value][1];
  document.querySelectorAll(".rg-j").forEach(l => { l.style.display = +l.dataset.n > qtd ? "none" : ""; });
  $(".rg-j[data-n='1'] span").textContent = qtd === 1 ? "Jogador" : "Jogador 1";
}
async function admOpcaoSorteio(k, on) { await API("PUT", "/api/admin/config", { [k]: on ? 1 : 0 }); renderAdmin("regras"); }
async function admCriarRegra() {
  const qtd = TIPOS_REGRA[$("#rg-r").value][1];
  const jogadores = [1, 2, 3, 4].filter(n => n <= qtd).map(n => $("#rg-" + n).value).filter(Boolean);
  try { await API("POST", "/api/admin/regras", { regra: $("#rg-r").value, jogadores }); renderAdmin("regras"); }
  catch (e) { $("#rg-msg").innerHTML = `<div class="msg err">${esc(e.message)}</div>`; }
}
async function admExcluirRegra(id) { if (confirm("Excluir esta regra?")) { await API("DELETE", "/api/admin/regras/" + id); renderAdmin("regras"); } }

/* Configurações agrupadas, com uma explicação curta por grupo */
const GRUPOS_CONFIG = [
  { t: "🧩 Módulos", d: "Liga e desliga recursos do app. Recurso desligado não aparece para ninguém.",
    k: [["modulo_presenca", "Presença pelo app", "Não = o organizador marca a presença no sorteio, como antes", "simnao"],
        ["modulo_notificacoes", "Notificações no celular", "cada um escolhe as suas em Minha conta", "simnao"],
        ["modulo_destaques", "Artilheiro e paredão da rodada", "aparecem em Jogos, Destaques e na ficha", "simnao"],
        ["modulo_recordes", "Recordes e conquistas", "quadro de recordes nos Destaques e selos na ficha", "simnao"],
        ["modulo_placar", "Placar ao vivo", "marcar os lances durante o jogo; todos acompanham", "simnao"],
        ["placar_assistencias", "Placar ao vivo: assistências", "depois do gol, pergunta quem deu o passe", "simnao"],
        ["placar_defesas", "Placar ao vivo: defesas difíceis", "", "simnao"],
        ["modulo_financeiro", "Financeiro", "mensalidades, caixa e Pix; quem vê o quê é definido nos perfis", "simnao"]] },
  { t: "🔔 Notificações", d: "Quando o app manda os lembretes automáticos. Cada pessoa liga ou desliga cada tipo em Minha conta.",
    k: [["notif_lembrete_presenca_horas", "Lembrete da lista", "horas antes de a lista fechar (26 = quinta 18h para lista que fecha sexta 20h)"],
        ["notif_lembrete_voto_horas", "Lembrete de votar", "horas antes de a votação fechar"]] },
  { t: "📅 Jogo da semana", d: "Dia e horário do jogo. Servem para a lista de presença, a previsão do tempo e o calendário.",
    k: [["jogo_dia", "Dia da semana", "", "lista", [["0", "Domingo"], ["1", "Segunda"], ["2", "Terça"], ["3", "Quarta"], ["4", "Quinta"], ["5", "Sexta"], ["6", "Sábado"]]],
        ["jogo_hora", "Horário de início", "ex.: 08:00"], ["jogo_duracao", "Duração", "em horas"]], local: true },
  { t: "🌤️ Previsão e calendário", d: "Previsão do tempo (Open-Meteo) para o horário do jogo, no local cadastrado em Jogo da semana.",
    k: [["modulo_previsao", "Mostrar a previsão do tempo", "na presença e em Times do dia", "simnao"], ["previsao_dias", "Mostrar a partir de", "dias antes do jogo (máx. 14)"],
        ["previsao_alerta_chuva", "Avisar com chuva acima de", "% de chance no horário do jogo; vai para quem organiza (0 = não avisa)"],
        ["modulo_agenda", "Botão Adicionar ao calendário", "evento semanal no celular, com lembrete 2h antes", "simnao"]] },
  { t: "✋ Presença", d: "Padrão de toda semana. Os prazos contam em dias antes do jogo (ex.: jogo no sábado, 5 dias antes = segunda). Dá para mudar só um jogo na tela da lista.",
    k: [["presenca_auto", "Abrir a lista sozinha", "Não = o organizador abre", "simnao"], ["presenca_vagas_linha", "Vagas na linha", ""], ["presenca_vagas_gol", "Vagas de goleiro", ""],
        ["presenca_abre_dias", "Abre quantos dias antes", ""], ["presenca_abre_hora", "…a que horas", "ex.: 12:00"],
        ["presenca_prioridade_dias", "Prioridade dos fixos até quantos dias antes", "até lá, fixo passa na frente de convidado"], ["presenca_prioridade_hora", "…a que horas", ""],
        ["presenca_fecha_dias", "Fecha quantos dias antes", ""], ["presenca_fecha_hora", "…a que horas", ""]] },
  { t: "📊 Rankings", d: "Quem aparece normalmente nos rankings. Quem joga menos que o mínimo vai para o fim, em cinza.",
    k: [["min_presenca", "Presença mínima", "fração dos jogos do ano (0,30 = 30%)"]] },
  { t: "⭐ Nota geral: como é composta", d: "A nota de 0 a 99 de cada jogador junta a votação do grupo e os números do ano. É ela que define a cor do card e os potes do sorteio.",
    k: [["peso_votacao", "Peso da votação", "atributos + notas das rodadas"], ["peso_numeros", "Peso dos números do ano", "aproveitamento e gols"],
        ["peso_atributos", "Dentro da votação: peso dos atributos", "o resto são as notas das rodadas (0,5 = metade)"],
        ["rodadas_media", "Rodadas que contam", "as últimas N rodadas, as recentes pesam mais"],
        ["variacao_max_rodada", "Variação máxima por rodada", "quantos pontos a nota pode mudar de um jogo para o outro"]] },
  { t: "📈 Nota geral: números do ano", d: "Como os números entram na nota. Cada jogador é comparado com o resto do grupo; os pesos dizem o que conta mais.",
    k: [["num_peso_aproveitamento", "Linha: peso do aproveitamento", ""], ["num_peso_gols", "Linha: peso dos gols por jogo", ""],
        ["num_gol_peso_aproveitamento", "Goleiro: peso do aproveitamento no gol", ""], ["num_gol_peso_sofridos", "Goleiro: peso dos gols sofridos", "menos gols sofridos = melhor"]] },
  { t: "🧩 Atributos por posição", d: "Quanto cada atributo pesa na nota geral, conforme a posição principal. Número maior = conta mais; 0 = não conta. Os cards continuam mostrando todos os atributos.",
    k: [["atributos_por_posicao", "Usar pesos por posição", "Não = todos os atributos pesam igual", "simnao"]], grade: true },
  { t: "🗳️ Votação da rodada", d: "Notas de 1 a 5 que os fixos que jogaram dão depois de cada jogo. Voto anônimo; a nota só conta com o mínimo de votos.",
    k: [["votacao_automatica", "Abrir sozinha ao finalizar o jogo", "", "simnao"], ["votacao_prazo_horas", "Prazo para votar", "em horas"],
        ["votos_min", "Votos mínimos para uma nota contar", "protege o anonimato"],
        ["descartar_extremos", "Descartar a maior e a menor nota", "", "simnao"], ["descartar_extremos_min", "…a partir de quantos votos", ""]] },
  { t: "🧪 Avaliação de atributos", d: "Avaliação dos 6 atributos de cada jogador pelos fixos. O prazo de cada avaliação você escolhe ao abrir.",
    k: [["ciclo_prazo_dias", "Prazo sugerido", "em dias"], ["revisao_atributos_meses", "Repetir a cada", "em meses (lembrete)"]] },
  { t: "🃏 Cards", d: "Quem vê os cards e as cores. No modo destaque, quem tem nota acima do mínimo ganha o card preto e dourado; os demais ficam azul e verde.",
    k: [["cards_publicos", "Cards visíveis para todos", "Não = só o administrador vê", "simnao"],
        ["cards_faixas", "Cores", "", "lista", [["0", "Padrão + destaque"], ["1", "Bronze, prata, ouro e destaque"]]],
        ["faixa_destaque", "Nota mínima do destaque", ""], ["faixa_prata", "Nota mínima do prata", "só no modo de 4 cores"], ["faixa_ouro", "Nota mínima do ouro", "só no modo de 4 cores"]] },
  { t: "🎲 Sorteio", d: "Como os times são montados. Os pesos dizem quanto de diferença de nota o sorteio aceita para cumprir cada critério (em pontos de nota de 1 a 5).",
    k: [["jogadores_linha", "Jogadores de linha por time", "fora o goleiro"], ["qtd_potes", "Potes", "divisão dos presentes por nota"],
        ["peso_posicao", "Peso do equilíbrio de posições", "cada jogador sobrando numa posição"],
        ["peso_regra_preferencial", "Peso das regras preferenciais", ""], ["peso_pe", "Peso do pé (canhotos divididos)", "0 = ignorar"],
        ["rodizio_banco", "Rodízio do banco", "quem foi reserva começa titular", "simnao"],
        ["dividir_convidados", "Espalhar convidados", "0 = não; 1 = peso normal"], ["equilibrar_atributos", "Equilibrar cada atributo", "0 = não; 1 = peso normal"]] },
];
const POS_GRADE = [["Atacante", "ata", ["FIN", "PAS", "DRI", "DEF", "VEL", "FIS"]], ["Meio ofensivo", "mo", ["FIN", "PAS", "DRI", "DEF", "VEL", "FIS"]],
  ["Meio defensivo", "md", ["FIN", "PAS", "DRI", "DEF", "VEL", "FIS"]], ["Ala", "ala", ["FIN", "PAS", "DRI", "DEF", "VEL", "FIS"]],
  ["Defesa", "def", ["FIN", "PAS", "DRI", "DEF", "VEL", "FIS"]], ["Goleiro", "gol", ["REF", "ELA", "POS", "SAI", "REP", "PES"]]];
async function admConfig(c) {
  const { config } = await API("GET", "/api/admin/config");
  const v = Object.fromEntries(config.map(x => [x.chave, x.valor]));
  const usadas = new Set();
  const fmt = x => String(x ?? "").replace(".", ",");
  const campo = ([k, rot, dica, tipo, ops]) => {
    usadas.add(k);
    if (v[k] == null) return "";
    const ctl = tipo === "simnao" ? `<select data-k="${k}"><option value="1" ${v[k] !== "0" ? "selected" : ""}>Sim</option><option value="0" ${v[k] === "0" ? "selected" : ""}>Não</option></select>`
      : tipo === "lista" ? `<select data-k="${k}">${ops.map(([o, t]) => `<option value="${o}" ${v[k] === o ? "selected" : ""}>${t}</option>`).join("")}</select>`
      : `<input data-k="${k}" value="${esc(fmt(v[k]))}" inputmode="decimal">`;
    return `<div class="cfg-row"><div><b>${esc(rot)}</b>${dica ? `<small>${esc(dica)}</small>` : ""}</div>${ctl}</div>`;
  };
  const grade = () => `<div class="tbl" style="margin-top:10px"><table class="cfg-grade"><thead><tr><th>Posição</th><th colspan="6">Pesos</th></tr></thead><tbody>
    ${POS_GRADE.map(([pos, cod, sigs]) => `<tr><td><b>${pos}</b></td>${sigs.map(sg => { const k = `pp_${cod}_${sg}`; usadas.add(k);
      return `<td><label><span>${sg}</span><input data-k="${k}" value="${esc(fmt(v[k]))}" inputmode="decimal"></label></td>`; }).join("")}</tr>`).join("")}
    </tbody></table></div>`;
  const html = GRUPOS_CONFIG.map(g => `<details class="card cfg-grupo"><summary><h3>${g.t}</h3><p class="note">${g.d}</p></summary>
    ${g.k.map(campo).join("")}${g.grade ? grade() : ""}${g.local ? campoLocal(v.jogo_local) : ""}</details>`).join("");
  const outras = config.filter(x => !usadas.has(x.chave));
  c.innerHTML = `<p class="note">Toque em um grupo para abrir. Números com vírgula ou ponto (0,30 = 30%). Só o que você mudar é salvo.</p>
    ${html}
    ${outras.length ? `<details class="card cfg-grupo"><summary><h3>⚙️ Outras</h3></summary>${outras.map(x => campo([x.chave, x.descricao || x.chave, x.chave])).join("")}</details>` : ""}
    <div class="cfg-barra"><button class="btn ok" onclick="admSalvarConfig()">Salvar configurações</button><span id="cfg-msg"></span></div>`;
  c.querySelectorAll("[data-k]").forEach(e => { e.dataset.orig = e.value; });
}
function campoLocal(atual) {
  return `<div class="cfg-local"><div><b>Local do jogo</b><small>Digite o nome do campo ou o endereço e escolha na lista. Usado na previsão e no calendário.</small>
    <div class="loc-atual">${atual ? "📍 " + esc(atual) : "Nenhum local cadastrado."}</div>
    <div class="loc-busca"><input id="loc-q" placeholder="ex.: Arena Society, Canoas"><button class="btn sec" onclick="admBuscarLocal()">Buscar</button></div>
    <div id="loc-res"></div></div></div>`;
}
async function admBuscarLocal() {
  const alvo = $("#loc-res"); alvo.innerHTML = `<p class="note">Procurando…</p>`;
  try {
    const { locais } = await API("GET", "/api/admin/local?q=" + encodeURIComponent($("#loc-q").value));
    ADM.locais = locais;
    alvo.innerHTML = locais.length ? locais.map((l, i) => `<button class="loc-op" onclick="admEscolherLocal(${i})">📍 ${esc(l.nome)}</button>`).join("")
      : `<p class="note">Nada encontrado. Tente o bairro e a cidade.</p>`;
  } catch (e) { alvo.innerHTML = `<div class="msg err">${esc(e.message)}</div>`; }
}
async function admEscolherLocal(i) {
  const l = ADM.locais[i];
  const nome = prompt("Nome que vai aparecer (pode encurtar):", l.nome.split(",").slice(0, 3).join(",").trim());
  if (nome === null) return;
  await API("PUT", "/api/admin/local", { nome: nome || l.nome, lat: l.lat, lon: l.lon });
  $(".loc-atual").textContent = "📍 " + (nome || l.nome); $("#loc-res").innerHTML = `<div class="msg ok">Local salvo.</div>`;
  carregarPrevisao();
}
async function admSalvarConfig() {
  const b = {};
  document.querySelectorAll(".cfg-grupo [data-k]").forEach(i => { if (i.value !== i.dataset.orig) b[i.dataset.k] = i.value.replace(",", "."); });
  if (!Object.keys(b).length) { $("#cfg-msg").innerHTML = `<span class="note">Nada mudou.</span>`; return; }
  try {
    await API("PUT", "/api/admin/config", b);
    document.querySelectorAll(".cfg-grupo [data-k]").forEach(i => { i.dataset.orig = i.value; });
    $("#cfg-msg").innerHTML = `<span class="msg ok">Salvo (${Object.keys(b).length} ${Object.keys(b).length === 1 ? "item" : "itens"}).</span>`;
    CARDS.dados = null; iniciarEstatisticas();
  } catch (e) { $("#cfg-msg").innerHTML = `<span class="msg err">${esc(e.message)}</span>`; }
}

async function admLog(c) {
  const { log } = await API("GET", "/api/admin/log");
  const nomes = { pin_criado: "criou o PIN", entrou: "entrou", pin_errado: "errou o PIN", aprovar: "foi aprovado", bloquear: "foi bloqueado",
    desbloquear: "foi desbloqueado", resetar: "teve o PIN resetado", "tornar-admin": "virou administrador", "tornar-jogador": "deixou de ser administrador" };
  c.innerHTML = `<div class="card"><div class="tbl"><table class="lista-adm"><thead><tr><th>Quando</th><th>Jogador</th><th>Evento</th></tr></thead><tbody>
    ${log.map(l => `<tr><td>${dataHora(l.quando)}</td><td>${esc(l.nome || "—")}</td><td>${nomes[l.evento] || (l.evento.startsWith("perfil:") ? "mudou de perfil" : esc(l.evento))}</td></tr>`).join("") || `<tr><td colspan="3" class="note">Nada registrado ainda.</td></tr>`}
    </tbody></table></div></div>`;
}

/* ---------------------------------------------------------------- início */
(async () => {
  await carregarEu();   // já traz a lista de presença
  await iniciarEstatisticas();
  abrirAba(location.hash.slice(1) || "inicio");
})();
