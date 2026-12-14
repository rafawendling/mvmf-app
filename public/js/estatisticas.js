/* Estatísticas, rankings e histórico de jogos (portado do site de 2026) */
/* ordem de exibição dos times: defesa, ala, meio defensivo, meio ofensivo, atacante; sem posição no fim */
const ORDEM_POS = ["Goleiro", "Defesa", "Ala", "Meio defensivo", "Meio ofensivo", "Atacante"];
function porPosicao(a, b) {
  const i = x => { const k = ORDEM_POS.indexOf(x?.pos_principal); return k < 0 ? 99 : k; };
  return i(a) - i(b) || String(a?.nome ?? "").localeCompare(String(b?.nome ?? ""), "pt-BR");
}
let DADOS = null; // resposta bruta de /api/publico/dados (usada também em "Times do dia")
/* =====================================================================
   Utilidades
   ===================================================================== */
const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));
const pct = (x, d = 0) => (x * 100).toFixed(d).replace(".", ",") + "%";
const dec = (x, d = 2) => x.toFixed(d).replace(".", ",");
const serialToDate = n => new Date(Math.round((n - 25569) * 86400000));
const fmtData = d => d.toLocaleDateString("pt-BR", { timeZone: "UTC", day: "2-digit", month: "2-digit", year: "numeric" });
const fmtDia = d => d.toLocaleDateString("pt-BR", { timeZone: "UTC", weekday: "short" }).replace(".", "");
const norm = s => String(s ?? "").trim();
const cmpNome = (a, b) => a.nome.localeCompare(b.nome, "pt-BR", { sensitivity: "base" });
const R6 = x => Math.round(x * 1e6);

/* =====================================================================
   Carregar e calcular
   ===================================================================== */
let S = null; // estado global com os dados calculados

async function carregar(){
  const resp = await fetch("/api/publico/dados", { cache: "no-store" });
  if (!resp.ok) throw new Error("Não consegui carregar os dados (erro " + resp.status + ").");
  const D = await resp.json();
  DADOS = D;
  const nomeDe = Object.fromEntries(D.jogadores.map(j => [j.id, j.nome]));
  const tipo = Object.fromEntries(D.jogadores.map(j => [j.nome, j.tipo]));
  const jogoPor = Object.fromEntries(D.jogos.filter(j => j.status === "finalizado").map(j => [j.id, j]));
  const serial = iso => { const [y, m, d] = iso.split("-").map(Number); return (Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 86400000; };
  const linhas = D.participacoes.filter(p => jogoPor[p.jogo_id])
    .sort((a, b) => jogoPor[a.jogo_id].data.localeCompare(jogoPor[b.jogo_id].data) || a.ordem - b.ordem)
    .map((p, i) => ({
      r: i + 1, data: serial(jogoPor[p.jogo_id].data), time: p.time, nome: nomeDe[p.jogador_id] || "",
      gol: !!p.goleiro, cam: p.camisa ?? "", gols: p.gols || 0, og: p.gols_contra || 0, adv: !!p.advertencia,
    }));
  const minPct = Number(D.config?.min_presenca ?? 0.3);
  
  // --- Jogos
  const datas = [...new Set(linhas.map(l => l.data))].sort((a, b) => a - b);
  const jogos = datas.map((d, i) => {
    const ls = linhas.filter(l => l.data === d);
    const gA = ls.filter(l => l.time === "Azul").reduce((s, l) => s + l.gols, 0) + ls.filter(l => l.time === "Verde").reduce((s, l) => s + l.og, 0);
    const gV = ls.filter(l => l.time === "Verde").reduce((s, l) => s + l.gols, 0) + ls.filter(l => l.time === "Azul").reduce((s, l) => s + l.og, 0);
    const jg = D.jogos.find(x => x.status === "finalizado" && serial(x.data) === d);
    const craques = (D.craques || []).filter(c => jg && c.jogo_id === jg.id).map(c => ({ ...c, nome: nomeDe[c.jogador_id] }));
    return { n: i + 1, d, id: jg?.id, date: serialToDate(d), gA, gV, venc: gA > gV ? "Azul" : gV > gA ? "Verde" : "Empate", linhas: ls, craques };
  });
  const jogoDe = Object.fromEntries(jogos.map(j => [j.d, j]));
  const total = jogos.length;
  const minJogos = minPct * total;

  // --- Estatísticas por jogador
  const P = {};
  const get = nome => (P[nome] ||= { nome, tipo: tipo[nome] || "Fixo", hist: [],
    L: { j: 0, v: 0, e: 0, d: 0, gols: 0 }, G: { j: 0, v: 0, e: 0, d: 0, gs: 0 }, og: 0, adv: 0 });
  for (const nome of Object.keys(tipo)) get(nome);
  const avisos = [];
  for (const l of linhas) {
    const jg = jogoDe[l.data];
    const pro = l.time === "Azul" ? jg.gA : jg.gV, contra = l.time === "Azul" ? jg.gV : jg.gA;
    const res = pro > contra ? "v" : pro === contra ? "e" : "d";
    if (!l.nome) { if (l.gols || l.og) avisos.push(`${fmtData(jg.date)}: gol ou gol contra lançado sem jogador (linha ${l.r}).`); continue; }
    const p = get(l.nome);
    const b = l.gol ? p.G : p.L;
    b.j++; b[res]++;
    if (l.gol) p.G.gs += contra; else p.L.gols += l.gols;
    p.og += l.og; if (l.adv) p.adv++;
    p.hist.push({ jogo: jg, time: l.time, gol: l.gol, gols: l.gols, og: l.og, res, cam: l.cam });
  }
  for (const jg of jogos) {
    for (const t of ["Azul", "Verde"]) {
      const gk = jg.linhas.filter(l => l.time === t && l.gol).length;
      if (gk === 0) avisos.push(`${fmtData(jg.date)}: time ${t} sem goleiro marcado . Os jogos do goleiro estão contando como linha.`);
      if (gk > 1) avisos.push(`${fmtData(jg.date)}: time ${t} com ${gk} goleiros marcados.`);
    }
  }
  const players = Object.values(P).map(p => {
    const L_ = p.L, G_ = p.G;
    L_.pts = L_.v * 3 + L_.e; L_.aprov = L_.j ? L_.pts / (L_.j * 3) : 0; L_.gpj = L_.j ? L_.gols / L_.j : 0;
    L_.pres = total ? L_.j / total : 0; L_.ok = L_.j > 0 && L_.j >= minJogos - 1e-9;
    G_.pts = G_.v * 3 + G_.e; G_.aprov = G_.j ? G_.pts / (G_.j * 3) : 0; G_.media = G_.j ? G_.gs / G_.j : 0;
    G_.pres = total ? G_.j / total : 0; G_.ok = G_.j > 0 && G_.j >= minJogos - 1e-9;
    p.jt = L_.j + G_.j;
    p.craques = (D.craques || []).filter(c => nomeDe[c.jogador_id] === p.nome).length;
    return p;
  });
  S = { linhas, jogos, total, minPct, minJogos, players, avisos: [...new Set(avisos)] };
}

/* =====================================================================
   Rankings (mesmos critérios da planilha)
   ===================================================================== */
const by = (...fs) => (a, b) => { for (const f of fs) { const r = f(a, b); if (r) return r; } return cmpNome(a, b); };
const desc = f => (a, b) => f(b) - f(a);
const RANK = {
  aprov: by(desc(p => +p.L.ok), desc(p => R6(p.L.aprov)), desc(p => p.L.j), desc(p => p.L.gols)),
  pts:   by(desc(p => +p.L.ok), desc(p => p.L.pts), desc(p => R6(p.L.aprov)), desc(p => p.L.j)),
  gols:  by(desc(p => +p.L.ok), desc(p => p.L.gols), desc(p => R6(p.L.aprov)), desc(p => p.L.j)),
  gpts:  by(desc(p => +p.G.ok), desc(p => p.G.pts), desc(p => R6(p.G.aprov)), desc(p => p.G.j)),
  gaprov:by(desc(p => +p.G.ok), desc(p => R6(p.G.aprov)), desc(p => p.G.j), desc(p => -R6(p.G.media))),
  gvaz:  by(desc(p => +p.G.ok), desc(p => -R6(p.G.media)), desc(p => p.G.j)),
};
const linha = () => S.players.filter(p => p.L.j > 0);
const gks = () => S.players.filter(p => p.G.j > 0);
const nomeHTML = p => `<span class="pl ${p.tipo === "Convidado" ? "conv" : ""}" data-p="${esc(p.nome)}">${esc(p.nome)}</span>`;

function rankingCard(titulo, ico, lista, cols, okFn, limite = 10){
  const id = "rk" + Math.random().toString(36).slice(2, 8);
  const rows = lista.map((p, i) => {
    const ok = okFn(p), pos = i + 1;
    const cls = !ok ? "inel" : pos <= 3 ? "p" + pos : "";
    return `<tr class="${cls}" ${i >= limite ? 'data-extra hidden' : ""}><td><span class="pos">${pos}</span></td><td class="n">${nomeHTML(p)}</td>${
      cols.map((c, k) => `<td class="${k === 0 ? "main" : ""}">${c[1](p)}</td>`).join("")}</tr>`;
  }).join("");
  return `<div class="card"><h3><span class="ico">${ico}</span>${titulo}</h3><div class="tbl"><table id="${id}">
    <thead><tr><th>#</th><th class="n">Jogador</th>${cols.map(c => `<th>${c[0]}</th>`).join("")}</tr></thead><tbody>${rows}</tbody></table></div>
    ${lista.length > limite ? `<button class="more" data-tbl="${id}">Ver todos (${lista.length})</button>` : ""}</div>`;
}

function renderClassif(){
  const L = p => p.L, ok = p => p.L.ok;
  const base = [["J", p => L(p).j], ["V", p => L(p).v], ["E", p => L(p).e], ["D", p => L(p).d]];
  $("#classif").innerHTML =
    rankingCard("Aproveitamento", "🎯", linha().sort(RANK.aprov),
      [["Aprov.", p => pct(L(p).aprov, 1)], ...base, ["Pts", p => L(p).pts], ["Gols", p => L(p).gols]], ok) +
    rankingCard("Pontos", "🏅", linha().sort(RANK.pts),
      [["Pts", p => L(p).pts], ...base, ["Aprov.", p => pct(L(p).aprov)], ["Gols", p => L(p).gols]], ok) +
    rankingCard("Artilharia", "⚽", linha().sort(RANK.gols),
      [["Gols", p => L(p).gols], ["J", p => L(p).j], ["Média", p => dec(L(p).gpj)], ["Pts", p => L(p).pts], ["Aprov.", p => pct(L(p).aprov)]], ok);
  $("#nota-classif").innerHTML = `Considera só os jogos na linha. Mínimo de presença: <b>${pct(S.minPct)}</b> dos jogos (${Math.ceil(S.minJogos - 1e-9)} de ${S.total}). ` +
    `Quem não atingiu aparece no fim, em <i style="color:var(--cinza)">cinza</i>. Convidados em <span class="conv">laranja</span>.`;
  const G = p => p.G, okg = p => p.G.ok;
  const gb = [["J", p => G(p).j], ["V", p => G(p).v], ["E", p => G(p).e], ["D", p => G(p).d]];
  $("#goleiros").innerHTML =
    rankingCard("Pontos", "🏅", gks().sort(RANK.gpts), [["Pts", p => G(p).pts], ...gb, ["Aprov.", p => pct(G(p).aprov)], ["GS", p => G(p).gs]], okg) +
    rankingCard("Aproveitamento", "🎯", gks().sort(RANK.gaprov), [["Aprov.", p => pct(G(p).aprov, 1)], ...gb, ["Pts", p => G(p).pts], ["Média GS", p => dec(G(p).media)]], okg) +
    rankingCard("Menos vazados", "🧱", gks().sort(RANK.gvaz), [["Média GS", p => dec(G(p).media)], ["J", p => G(p).j], ["GS", p => G(p).gs], ["Pts", p => G(p).pts], ["Aprov.", p => pct(G(p).aprov)]], okg);
  $("#nota-gol").innerHTML = `Considera só os jogos no gol. GS = gols sofridos; Média GS = gols sofridos por jogo (menor é melhor). Mesmo mínimo de presença: ${pct(S.minPct)} dos jogos.`;
}

/* ---------- Ranking completo com filtros ---------- */
const COLS = [
  ["j", "J", p => p.L.j], ["pres", "Pres.", p => p.L.pres, pct], ["aprov", "Aprov.", p => p.L.aprov, x => pct(x, 1)],
  ["pts", "Pts", p => p.L.pts], ["gols", "Gols", p => p.L.gols], ["gpj", "Média", p => p.L.gpj, dec],
  ["v", "V", p => p.L.v], ["e", "E", p => p.L.e], ["d", "D", p => p.L.d],
];
function renderCompleto(){
  const busca = $("#f-busca").value.trim().toLowerCase(), ord = $("#f-ord").value, dir = $("#f-dir").value;
  const tp = $("#f-tipo").value, pmin = +$("#f-pres").value / 100;
  $("#f-pres-v").textContent = pct(pmin);
  let l = linha().filter(p => (!busca || p.nome.toLowerCase().includes(busca)) && (!tp || p.tipo === tp) && p.L.pres >= pmin - 1e-9);
  if (ord === "nome") l.sort(cmpNome);
  else { const f = COLS.find(c => c[0] === ord)[2]; l.sort(by(desc(f), desc(p => p.L.j))); }
  if (dir === "asc") l.reverse();
  $("#tbl-completo").innerHTML = `<thead><tr><th>#</th><th class="n sort" data-o="nome">Jogador</th>${
    COLS.map(c => `<th class="sort" data-o="${c[0]}">${c[1]}${ord === c[0] ? (dir === "desc" ? " ▼" : " ▲") : ""}</th>`).join("")}</tr></thead><tbody>${
    l.map((p, i) => `<tr class="${p.L.ok ? "" : "inel"}"><td><span class="pos">${i + 1}</span></td><td class="n">${nomeHTML(p)}</td>${
      COLS.map(c => `<td class="${c[0] === ord ? "main" : ""}">${(c[3] || (x => x))(c[2](p))}</td>`).join("")}</tr>`).join("") ||
      `<tr><td colspan="11">Nenhum jogador com esses filtros.</td></tr>`}</tbody>`;
}

/* ---------- Destaques ---------- */
function top5(titulo, ico, lista, val){
  return `<div class="card top5"><h3><span class="ico">${ico}</span>${titulo}</h3><ol>${
    lista.slice(0, 5).map(p => `<li>${nomeHTML(p)}<b>${val(p)}</b></li>`).join("")}</ol></div>`;
}
function bars(titulo, lista, val, fmt, cor, max){
  const m = max ?? Math.max(...lista.map(val), 1e-9);
  return `<div class="card"><h3>${titulo}</h3><div class="bars">${lista.map(p =>
    `<div class="row"><span class="n">${nomeHTML(p)}</span><span class="bar"><i style="width:${val(p) / m * 100}%;background:${cor}"></i></span><span class="v">${fmt(val(p))}</span></div>`).join("")}</div></div>`;
}
function renderDestaques(){
  const ok = linha().filter(p => p.L.ok);
  const maiorGoleada = [...S.jogos].sort((a, b) => Math.abs(b.gA - b.gV) - Math.abs(a.gA - a.gV))[0];
  const maisGols = [...S.jogos].sort((a, b) => (b.gA + b.gV) - (a.gA + a.gV))[0];
  const j = g => `${fmtData(g.date)} · Azul ${g.gA} x ${g.gV} Verde`;
  $("#top5").innerHTML =
    top5("Mais vitórias", "🏆", linha().sort(by(desc(p => p.L.v), desc(p => p.L.aprov))), p => p.L.v) +
    top5("Mais derrotas", "💥", linha().sort(by(desc(p => p.L.d))), p => p.L.d) +
    top5("Melhor média de gols", "🎯", ok.sort(by(desc(p => p.L.gpj))), p => dec(p.L.gpj)) +
    (S.players.some(p => p.craques) ? top5("Craque da rodada", "⭐", S.players.filter(p => p.craques).sort(by(desc(p => p.craques), desc(p => p.L.aprov))), p => p.craques) : "") +
    top5("Mais presentes", "📅", S.players.filter(p => p.jt).sort(by(desc(p => p.jt))), p => `${p.jt} de ${S.total}`) +
    `<div class="card top5"><h3><span class="ico">📌</span>Recordes</h3><ol style="list-style:none;padding:0">
      ${maiorGoleada ? `<li class="rec"><span>Maior diferença</span><b>${j(maiorGoleada)}</b></li>` : ""}
      ${maisGols ? `<li class="rec"><span>Jogo com mais gols</span><b>${j(maisGols)}</b></li>` : ""}
      <li><span>Média de gols por jogo</span><b>${S.total ? dec(S.jogos.reduce((s, g) => s + g.gA + g.gV, 0) / S.total, 1) : "-"}</b></li></ol></div>`;
  const pres = S.players.filter(p => p.jt).sort(by(desc(p => p.jt)));
  const vedHTML = `<div class="card"><h3>Vitórias, empates e derrotas (linha)</h3>
    <div class="legend"><span><i style="background:var(--verde)"></i>Vitórias</span><span><i style="background:var(--cinza)"></i>Empates</span><span><i style="background:var(--red)"></i>Derrotas</span></div>
    <div class="bars">${linha().sort(by(desc(p => p.L.j), desc(p => p.L.v))).map(p => {
      const t = Math.max(...linha().map(q => q.L.j));
      return `<div class="row"><span class="n">${nomeHTML(p)}</span><span class="bar">
        <i style="width:${p.L.v / t * 100}%;background:var(--verde)"></i><i style="width:${p.L.e / t * 100}%;background:var(--cinza)"></i><i style="width:${p.L.d / t * 100}%;background:var(--red)"></i></span>
        <span class="v">${p.L.v}-${p.L.e}-${p.L.d}</span></div>`; }).join("")}</div></div>`;
  $("#graficos").innerHTML =
    bars("Presença (todos os jogos)", pres, p => p.jt / S.total, x => pct(x), "var(--navy2)", 1) +
    bars("Aproveitamento (linha, com mínimo de presença)", ok.sort(RANK.aprov), p => p.L.aprov, x => pct(x), "var(--ouro)", 1) +
    bars("Artilharia", linha().filter(p => p.L.gols).sort(RANK.gols), p => p.L.gols, x => x, "var(--verde)") +
    vedHTML;
}

/* ---------- Jogos ---------- */
function renderJogos(){
  const li = l => `<li><span><span class="num">${l.cam || ""}</span>${l.nome ? nomeHTML(S.players.find(p => p.nome === l.nome) || { nome: l.nome }) : "<i>sem nome</i>"}${l.gol ? " 🧤" : ""}</span>
    <span>${"⚽".repeat(Math.min(l.gols, 8))}${l.gols > 8 ? "×" + l.gols : ""}${l.og ? ` <span class="og">${l.og} contra</span>` : ""}</span></li>`;
  $("#lista-jogos").innerHTML = [...S.jogos].reverse().map(g => {
    const a = g.linhas.filter(l => l.time === "Azul").sort((x, y) => y.gol - x.gol);
    const v = g.linhas.filter(l => l.time === "Verde").sort((x, y) => y.gol - x.gol);
    const cq = g.craques.length ? `<div class="cq">⭐ Craque da rodada: ${g.craques.map(c => `<b>${esc(c.nome)}</b>`).join(" e ")}</div>` : "";
    return `<details class="game" ${g.craques.length ? `ontoggle="if(this.open)mostrarCraqueJogo(this, ${g.id})"` : ""}><summary><div class="d">Jogo ${g.n} · ${fmtDia(g.date)} ${fmtData(g.date)}</div>
      <div class="team a ${g.venc === "Azul" ? "win" : ""}">Azul</div><div class="score">${g.gA} x ${g.gV}</div><div class="team v ${g.venc === "Verde" ? "win" : ""}">Verde</div>
      ${cq}</summary>
      <div class="lineups"><ul class="a">${a.map(li).join("")}</ul><ul class="v">${v.map(li).join("")}</ul></div><div class="jogo-craque"></div></details>`;
  }).join("");
}

/* ---------- KPIs ---------- */
function renderKPIs(){
  const vA = S.jogos.filter(g => g.venc === "Azul").length, vV = S.jogos.filter(g => g.venc === "Verde").length;
  const emp = S.total - vA - vV, gA = S.jogos.reduce((s, g) => s + g.gA, 0), gV = S.jogos.reduce((s, g) => s + g.gV, 0);
  const ult = S.jogos[S.jogos.length - 1];
  $("#atualizado").textContent = ult ? `Atualizado até ${fmtData(ult.date)} · ${S.total} jogos` : "Sem jogos lançados";
  const k = (l, v, s = "", c = "") => `<div class="kpi ${c}"><div class="l">${l}</div><div class="v">${v}</div><div class="s">${s}</div></div>`;
  $("#kpis").innerHTML = k("Jogos", S.total, `${S.players.filter(p => p.jt).length} jogadores diferentes`) +
    k("Vitórias Azul", vA, S.total ? pct(vA / S.total) : "", "azul") + k("Vitórias Verde", vV, S.total ? pct(vV / S.total) : "", "verde") +
    k("Empates", emp, S.total ? pct(emp / S.total) : "", "emp") + k("Gols", gA + gV, `Azul ${gA} · Verde ${gV}`) +
    (ult ? k("Último jogo", `${ult.gA} x ${ult.gV}`, `${fmtData(ult.date)} · ${ult.venc === "Empate" ? "Empate" : "Vitória " + ult.venc}`) : "");
}

/* ---------- Ficha do jogador ---------- */
function abrirJogador(nome){
  const p = S.players.find(x => x.nome === nome); if (!p) return;
  $("#dlg-t").innerHTML = `${esc(p.nome)} ${p.tipo === "Convidado" ? '<span class="badge">Convidado</span>' : ""}`;
  const m = (v, l) => `<div><b>${v}</b><span>${l}</span></div>`;
  let h = "";
  if (p.L.j) h += `<h3>Na linha</h3><div class="mini">${m(p.L.j, "jogos")}${m(p.L.gols, "gols")}${m(p.L.pts, "pontos")}${m(pct(p.L.aprov), "aproveit.")}
    ${m(`${p.L.v}-${p.L.e}-${p.L.d}`, "V-E-D")}${m(dec(p.L.gpj), "gols/jogo")}${m(pct(p.L.pres), "presença")}${m(p.og, "gols contra")}${p.craques ? m("⭐ " + p.craques, "craque da rodada") : ""}</div>`;
  if (p.G.j) h += `<h3>No gol 🧤</h3><div class="mini">${m(p.G.j, "jogos")}${m(p.G.pts, "pontos")}${m(pct(p.G.aprov), "aproveit.")}${m(dec(p.G.media), "gols sofr./jogo")}</div>`;
  h += `<h3>Jogos</h3><div class="tbl"><table><thead><tr><th>Data</th><th>Time</th><th>Placar</th><th>Res.</th><th>Gols</th></tr></thead><tbody>${
    [...p.hist].reverse().map(x => `<tr><td>${fmtData(x.jogo.date)}</td><td><span class="badge ${x.time === "Azul" ? "az" : "vd"}">${x.time}${x.gol ? " 🧤" : ""}</span></td>
      <td>${x.jogo.gA} x ${x.jogo.gV}</td><td class="res-${x.res.toUpperCase()}">${{ v: "V", e: "E", d: "D" }[x.res]}</td><td>${x.gols || ""}${x.og ? ` <span class="og">(${x.og} contra)</span>` : ""}</td></tr>`).join("")}</tbody></table></div>`;
  $("#dlg-b").innerHTML = h;
  dlg.showModal();
}

/* ---------- Eventos ---------- */
function ligarEventos(){
  document.body.addEventListener("click", e => {
    const pl = e.target.closest(".pl"); if (pl) { abrirJogador(pl.dataset.p); return; }
    const mo = e.target.closest(".more");
    if (mo) { const t = document.getElementById(mo.dataset.tbl); const show = mo.dataset.open !== "1";
      t.querySelectorAll("tr[data-extra]").forEach(r => r.hidden = !show); mo.dataset.open = show ? "1" : "0";
      mo.textContent = show ? "Mostrar menos" : `Ver todos (${t.tBodies[0].rows.length})`; }
    const th = e.target.closest("#tbl-completo th.sort");
    if (th) { const o = th.dataset.o; if ($("#f-ord").value === o) $("#f-dir").value = $("#f-dir").value === "desc" ? "asc" : "desc";
      else { $("#f-ord").value = o; $("#f-dir").value = o === "nome" ? "asc" : "desc"; } renderCompleto(); }
  });
  ["#f-busca", "#f-ord", "#f-dir", "#f-tipo", "#f-pres"].forEach(s => $(s).addEventListener("input", renderCompleto));
  $("#f-limpar").addEventListener("click", () => { $("#f-busca").value = ""; $("#f-ord").value = "pts"; $("#f-dir").value = "desc"; $("#f-tipo").value = ""; $("#f-pres").value = 0; renderCompleto(); });
}


/* ---------- Inicialização (chamada pelo app.js) ---------- */
let eventosLigados = false;
async function iniciarEstatisticas(){
  if (typeof temPerm === "function" && !temPerm("estatisticas")) { DADOS = null; return; }
  $("#loading").style.display = "block";
  try {
    await carregar();
    renderKPIs(); renderClassif(); renderCompleto(); renderDestaques(); renderJogos();
    $("#avisos").innerHTML = S.avisos.length ? `<div class="warn"><b>⚠ Conferir nos lançamentos:</b><ul>${S.avisos.map(a => `<li>${esc(a)}</li>`).join("")}</ul></div>` : "";
    if (!eventosLigados) { ligarEventos(); eventosLigados = true; }
    if (typeof renderTimesDoDia === "function") renderTimesDoDia();
  } catch (e) {
    console.error(e);
    $("#err").style.display = "block";
    $("#err").innerHTML = `<b>Não foi possível carregar os dados.</b><br>${esc(e.message)}`;
  } finally { $("#loading").style.display = "none"; }
}
