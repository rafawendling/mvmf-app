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

let EU = null;
const ABAS = ["hoje", "classif", "goleiros", "completo", "destaques", "jogos", "entrar", "admin"];

/* ---------------------------------------------------------------- navegação */
function abrirAba(t) {
  if (!ABAS.includes(t)) t = "classif";
  if (t === "admin" && !(EU && EU.papel === "admin")) t = EU ? "classif" : "entrar";
  document.querySelectorAll("#tabs button").forEach(b => b.classList.toggle("on", b.dataset.t === t));
  document.querySelectorAll("section.tab").forEach(s => s.classList.toggle("on", s.id === "t-" + t));
  history.replaceState(null, "", "#" + t);
  if (t === "entrar") renderEntrar();
  if (t === "admin") renderAdmin();
}
$("#tabs").addEventListener("click", e => { const b = e.target.closest("button"); if (b) abrirAba(b.dataset.t); });

/* ---------------------------------------------------------------- conta */
async function carregarEu() {
  try { const r = await API("GET", "/api/eu"); EU = r.id ? r : null; } catch (e) { EU = null; }
  $("#tab-admin").hidden = !(EU && EU.papel === "admin");
  $("#conta").innerHTML = EU
    ? `<div class="quem">Olá,<b>${esc(EU.nome)}</b></div><button class="btn-claro" onclick="sair()">Sair</button>`
    : `<button class="btn-claro" onclick="abrirAba('entrar')">Entrar</button>`;
}
async function sair() {
  await API("POST", "/api/auth/sair").catch(() => {});
  await carregarEu();
  abrirAba("classif");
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
    if (r.etapa === "ok") { await carregarEu(); abrirAba(EU && EU.papel === "admin" ? "admin" : "classif"); return; }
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

async function renderAdmin(aba) {
  if (aba) ADM.aba = aba;
  let pend = 0;
  try { pend = (await API("GET", "/api/admin/acessos")).acessos.filter(a => a.status === "pendente").length; } catch (e) {}
  const sub = [["sorteio", "🎲 Sorteio"], ["lancar", "🗓️ Lançar jogo"], ["acessos", "🔑 Acessos" + (pend ? `<span class="cnt">${pend}</span>` : "")], ["jogadores", "👥 Jogadores"], ["notas", "⭐ Notas"],
    ["regras", "🔀 Regras do sorteio"], ["config", "⚙️ Configurações"], ["log", "📜 Registro"]];
  $("#admin").innerHTML = `<h2>Administração</h2>
    <div class="subtabs">${sub.map(([k, t]) => `<button class="${ADM.aba === k ? "on" : ""}" onclick="renderAdmin('${k}')">${t}</button>`).join("")}</div>
    <div id="adm-corpo"><div class="note">Carregando…</div></div>`;
  const c = $("#adm-corpo");
  try {
    if (ADM.aba === "sorteio") await SR.montar(c, API);
    if (ADM.aba === "lancar") await LC.montar(c, API);
    if (ADM.aba === "notas") await admNotas(c);
    if (ADM.aba === "acessos") await admAcessos(c);
    if (ADM.aba === "jogadores") await admJogadores(c);
    if (ADM.aba === "regras") await admRegras(c);
    if (ADM.aba === "config") await admConfig(c);
    if (ADM.aba === "log") await admLog(c);
  } catch (e) { c.innerHTML = `<div class="msg err">${esc(e.message)}</div>`; }
}

async function admAcessos(c) {
  const { acessos } = await API("GET", "/api/admin/acessos");
  const st = a => !a.status ? `<span class="pill">sem acesso</span>`
    : `<span class="pill ${a.status}">${a.status}</span>${a.papel === "admin" ? ' <span class="pill admin">admin</span>' : ""}${a.status !== "bloqueado" && !a.tem_pin ? ' <span class="pill">PIN resetado</span>' : ""}`;
  const bt = (id, acao, txt, cls = "sec") => `<button class="btn ${cls} peq" onclick="admAcesso(${id},'${acao}','${txt}')">${txt}</button>`;
  const acoes = a => !a.status ? "" : [
    a.status === "pendente" && bt(a.id, "aprovar", "Aprovar", "ok"),
    a.status === "aprovado" && a.tem_pin && bt(a.id, "resetar", "Resetar PIN"),
    a.status === "bloqueado" ? bt(a.id, "desbloquear", "Desbloquear") : bt(a.id, "bloquear", "Bloquear", "perigo"),
    a.status === "aprovado" && (a.papel === "admin" ? bt(a.id, "tornar-jogador", "Tirar admin") : bt(a.id, "tornar-admin", "Tornar admin")),
  ].filter(Boolean).join(" ");
  const semCel = acessos.filter(a => !a.celular).length;
  c.innerHTML = `<div class="card">
    <p class="note">Jogadores entram com o celular cadastrado e um PIN de 4 números. Novos acessos ficam <b>pendentes</b> até você aprovar.
      ${semCel ? `<br>${semCel} jogadores ainda não têm celular cadastrado (aba Jogadores).` : ""}</p>
    <div class="tbl"><table class="lista-adm"><thead><tr><th>Jogador</th><th>Celular</th><th>Status</th><th>Último acesso</th><th></th></tr></thead><tbody>
    ${acessos.map(a => `<tr><td><b class="${a.tipo === "Convidado" ? "conv" : ""}">${esc(a.nome)}</b></td><td>${formatarCel(a.celular) || '<span class="note">—</span>'}</td>
      <td>${st(a)}</td><td>${dataHora(a.ultimo_acesso)}</td><td class="acoes">${acoes(a)}</td></tr>`).join("")}
    </tbody></table></div></div>`;
}
async function admAcesso(id, acao, txt) {
  if (["bloquear", "resetar", "tornar-admin"].includes(acao) && !confirm(`${txt}?`)) return;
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
        <label class="campo"><span>Também joga no gol?</span><select id="fj-gol"><option value="0">Não</option><option value="1" ${j?.joga_no_gol ? "selected" : ""}>Sim</option></select></label>
        <label class="campo"><span>Situação</span><select id="fj-ativo"><option value="1">Ativo</option><option value="0" ${j && !j.ativo ? "selected" : ""}>Inativo</option></select></label>
      </div>
      <div style="margin-top:12px;display:flex;gap:8px">
        <button class="btn ok" onclick="admSalvarJogador(${j ? j.id : "null"})">Salvar</button>
        ${j ? `<button class="btn sec" onclick="renderAdmin('jogadores')">Cancelar</button>` : ""}
      </div><div id="fj-msg"></div>
    </div>
    <div class="card" style="margin-top:14px"><div class="tbl"><table class="lista-adm">
      <thead><tr><th>Jogador</th><th>Tipo</th><th>Celular</th><th>Posições</th><th>Jogos</th><th></th></tr></thead><tbody>
      ${jogadores.map(x => `<tr style="${x.ativo ? "" : "opacity:.5"}"><td><b class="${x.tipo === "Convidado" ? "conv" : ""}">${esc(x.nome)}</b></td><td>${x.tipo}</td>
        <td>${formatarCel(x.celular) || '<span class="note">—</span>'}</td><td>${[x.pos_principal, x.pos_secundaria].filter(Boolean).join(" / ") || '<span class="note">—</span>'}${x.joga_no_gol && x.pos_principal !== "Goleiro" ? " · 🧤" : ""}</td>
        <td>${x.jogos}</td><td class="acoes"><button class="btn sec peq" onclick="admJogadores($('#adm-corpo'),${x.id});scrollTo(0,0)">Editar</button></td></tr>`).join("")}
      </tbody></table></div></div>`;
}
async function admSalvarJogador(id) {
  const b = { nome: $("#fj-nome").value, tipo: $("#fj-tipo").value, celular: $("#fj-cel").value, pos_principal: $("#fj-p1").value,
    pos_secundaria: $("#fj-p2").value, joga_no_gol: $("#fj-gol").value === "1", ativo: $("#fj-ativo").value === "1" };
  try {
    await API(id ? "PUT" : "POST", "/api/admin/jogadores" + (id ? "/" + id : ""), b);
    await renderAdmin("jogadores");
    $("#fj-msg").innerHTML = `<div class="msg ok">Salvo.</div>`;
  } catch (e) { $("#fj-msg").innerHTML = `<div class="msg err">${esc(e.message)}</div>`; }
}

async function admNotas(c) {
  const { jogadores } = await API("GET", "/api/admin/jogadores");
  const ativos = jogadores.filter(j => j.ativo);
  const opts = v => ["", 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5].map(n => `<option value="${n}" ${String(v ?? "") === String(n) ? "selected" : ""}>${n === "" ? "—" : String(n).replace(".", ",")}</option>`).join("");
  const comNota = ativos.filter(j => j.nota_ajuste != null);
  c.innerHTML = `<div class="card">
    <p class="note">Nota de 1 a 5 de cada jogador, usada no sorteio até começar a votação do grupo. Só você vê estas notas.
      Quem estiver sem nota entra no sorteio com a média dos presentes. ${comNota.length} de ${ativos.length} com nota.</p>
    <div class="tbl"><table class="lista-adm"><thead><tr><th>Jogador</th><th>Posições</th><th>Jogos</th><th>Nota</th></tr></thead><tbody>
      ${ativos.map(j => `<tr><td><b class="${j.tipo === "Convidado" ? "conv" : ""}">${esc(j.nome)}</b></td>
        <td>${[j.pos_principal, j.pos_secundaria].filter(Boolean).join(" / ") || '<span class="note">—</span>'}</td><td>${j.jogos}</td>
        <td><select class="nota-sel" data-id="${j.id}">${opts(j.nota_ajuste)}</select></td></tr>`).join("")}
    </tbody></table></div>
    <button class="btn ok" style="margin-top:12px" onclick="admSalvarNotas()">Salvar notas</button><div id="nt-msg"></div></div>`;
}
async function admSalvarNotas() {
  const notas = [...document.querySelectorAll(".nota-sel")].map(s => ({ id: +s.dataset.id, nota: s.value }));
  try { const r = await API("PUT", "/api/admin/notas", { notas }); $("#nt-msg").innerHTML = `<div class="msg ok">Notas salvas.</div>`; }
  catch (e) { $("#nt-msg").innerHTML = `<div class="msg err">${esc(e.message)}</div>`; }
}

/* ---------------------------------------------------------------- times do dia (público) */
function renderTimesDoDia() {
  if (!DADOS) return;
  const esc_ = DADOS.jogos.filter(j => j.status === "escalado").sort((a, b) => b.data.localeCompare(a.data))[0];
  const alvo = $("#times-dia");
  if (esc_ && !location.hash && !renderTimesDoDia.jaAbriu) { renderTimesDoDia.jaAbriu = true; abrirAba("hoje"); }
  if (!esc_) { alvo.innerHTML = `<div class="card"><p class="note">Os times do próximo jogo aparecem aqui assim que forem sorteados.</p></div>`; return; }
  const nome = Object.fromEntries(DADOS.jogadores.map(j => [j.id, j]));
  const ps = DADOS.participacoes.filter(p => p.jogo_id === esc_.id);
  const [y, m, d] = esc_.data.split("-");
  const time = (t, k) => {
    const lt = ps.filter(p => p.time === t).sort((a, b) => a.ordem - b.ordem);
    const li = p => { const j = nome[p.jogador_id] || {}; return `<li><span class="${j.tipo === "Convidado" ? "conv" : ""}">${esc(j.nome)}</span><span class="num">${p.camisa ?? ""}</span></li>`; };
    const gol = lt.filter(p => p.goleiro), tit = lt.filter(p => !p.goleiro && p.titular !== 0), res = lt.filter(p => !p.goleiro && p.titular === 0);
    return `<div class="card time-card ${k}"><h3>${t}</h3>
      <div class="papel">🧤 Goleiro</div><ul class="tl">${gol.map(li).join("") || "<li>—</li>"}</ul>
      <div class="papel">Titulares</div><ul class="tl">${tit.map(li).join("")}</ul>
      ${res.length ? `<div class="papel">Reservas</div><ul class="tl">${res.map(li).join("")}</ul>` : ""}</div>`;
  };
  alvo.innerHTML = `<p class="note">Jogo de ${d}/${m}/${y}. Convidados em <span class="conv">laranja</span>.</p>
    <div class="times">${time("Azul", "azul")}${time("Verde", "verde")}</div>`;
}

async function admRegras(c) {
  const [{ regras }, { jogadores }] = await Promise.all([API("GET", "/api/admin/regras"), API("GET", "/api/admin/jogadores")]);
  const opts = jogadores.filter(j => j.ativo).map(j => `<option value="${j.id}">${esc(j.nome)}</option>`).join("");
  c.innerHTML = `<div class="card">
    <p class="note">Regras que o sorteio dos times vai respeitar.</p>
    <div class="form-grid">
      <label class="campo"><span>Jogador 1</span><select id="rg-1">${opts}</select></label>
      <label class="campo"><span>Jogador 2</span><select id="rg-2">${opts}</select></label>
      <label class="campo"><span>Regra</span><select id="rg-r"><option value="nunca_juntos">Nunca juntos</option><option value="sempre_juntos">Sempre juntos</option></select></label>
      <button class="btn ok" onclick="admCriarRegra()">Adicionar</button>
    </div><div id="rg-msg"></div>
    <div class="tbl" style="margin-top:14px"><table class="lista-adm"><thead><tr><th>Jogadores</th><th>Regra</th><th></th></tr></thead><tbody>
      ${regras.map(r => `<tr><td><b>${esc(r.jogador1)}</b> e <b>${esc(r.jogador2)}</b></td><td>${r.regra === "nunca_juntos" ? "Nunca juntos" : "Sempre juntos"}</td>
        <td class="acoes"><button class="btn perigo peq" onclick="admExcluirRegra(${r.id})">Excluir</button></td></tr>`).join("") || `<tr><td colspan="3" class="note">Nenhuma regra.</td></tr>`}
    </tbody></table></div></div>`;
}
async function admCriarRegra() {
  try { await API("POST", "/api/admin/regras", { jogador1_id: $("#rg-1").value, jogador2_id: $("#rg-2").value, regra: $("#rg-r").value }); renderAdmin("regras"); }
  catch (e) { $("#rg-msg").innerHTML = `<div class="msg err">${esc(e.message)}</div>`; }
}
async function admExcluirRegra(id) { if (confirm("Excluir esta regra?")) { await API("DELETE", "/api/admin/regras/" + id); renderAdmin("regras"); } }

async function admConfig(c) {
  const { config } = await API("GET", "/api/admin/config");
  c.innerHTML = `<div class="card">
    <p class="note">Valores usados nos rankings, na nota dos jogadores e no sorteio. Frações: 0,30 = 30%.</p>
    ${config.map(x => `<div class="cfg-row"><div><b>${esc(x.descricao || x.chave)}</b><small>${esc(x.chave)}</small></div>
      <input data-k="${esc(x.chave)}" value="${esc(x.valor)}" inputmode="decimal"></div>`).join("")}
    <button class="btn ok" style="margin-top:12px" onclick="admSalvarConfig()">Salvar configurações</button><div id="cfg-msg"></div></div>`;
}
async function admSalvarConfig() {
  const b = {};
  document.querySelectorAll(".cfg-row input").forEach(i => b[i.dataset.k] = i.value.replace(",", "."));
  try { await API("PUT", "/api/admin/config", b); $("#cfg-msg").innerHTML = `<div class="msg ok">Salvo.</div>`; iniciarEstatisticas(); }
  catch (e) { $("#cfg-msg").innerHTML = `<div class="msg err">${esc(e.message)}</div>`; }
}

async function admLog(c) {
  const { log } = await API("GET", "/api/admin/log");
  const nomes = { pin_criado: "criou o PIN", entrou: "entrou", pin_errado: "errou o PIN", aprovar: "foi aprovado", bloquear: "foi bloqueado",
    desbloquear: "foi desbloqueado", resetar: "teve o PIN resetado", "tornar-admin": "virou administrador", "tornar-jogador": "deixou de ser administrador" };
  c.innerHTML = `<div class="card"><div class="tbl"><table class="lista-adm"><thead><tr><th>Quando</th><th>Jogador</th><th>Evento</th></tr></thead><tbody>
    ${log.map(l => `<tr><td>${dataHora(l.quando)}</td><td>${esc(l.nome || "—")}</td><td>${nomes[l.evento] || esc(l.evento)}</td></tr>`).join("") || `<tr><td colspan="3" class="note">Nada registrado ainda.</td></tr>`}
    </tbody></table></div></div>`;
}

/* ---------------------------------------------------------------- início */
(async () => {
  await carregarEu();
  const inicial = location.hash.slice(1) || "classif";
  abrirAba(inicial);
  iniciarEstatisticas();
})();
