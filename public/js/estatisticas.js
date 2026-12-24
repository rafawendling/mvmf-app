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
const juntar = l => l.length > 1 ? l.slice(0, -1).join(", ") + " e " + l[l.length - 1] : l.join("");
const cmpNome = (a, b) => a.nome.localeCompare(b.nome, "pt-BR", { sensitivity: "base" });
const R6 = x => Math.round(x * 1e6);

/* =====================================================================
   Carregar e calcular
   ===================================================================== */
let S = null;  // estatísticas do período escolhido (rankings, destaques, ficha)
let SA = null; // estatísticas de todos os jogos (Jogos, conquistas)
let S12 = null; // últimos 12 meses (verso dos cards)
/* hoje no fuso de Brasília (pode ser trocado nos testes) */
let HOJE_STATS = null;
const hojeISO = () => HOJE_STATS || new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
/* período: tudo, ano (2026), sem (2026-2) ou mes (2026-12) */
const PER = { tipo: "ano", val: null };
const NOMES_MES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const noPeriodo = (iso, per) => !per || per.tipo === "tudo" ? true : per.tipo === "12m" ? iso > per.val : per.tipo === "ano" ? iso.startsWith(per.val)
  : per.tipo === "mes" ? iso.startsWith(per.val) : iso.slice(0, 4) === per.val.slice(0, 4) && (+iso.slice(5, 7) <= 6 ? "1" : "2") === per.val.slice(5);
const valoresPeriodo = tipo => {
  const datas = (DADOS?.jogos || []).filter(j => j.status === "finalizado").map(j => j.data);
  const f = { ano: d => d.slice(0, 4), sem: d => d.slice(0, 4) + "-" + (+d.slice(5, 7) <= 6 ? 1 : 2), mes: d => d.slice(0, 7) }[tipo];
  // o período atual (ano vigente etc.) sempre aparece, mesmo antes do primeiro jogo dele
  return f ? [...new Set([f(hojeISO()), ...datas.map(f)])].sort().reverse() : [];
};
const nomePeriodo = (per = PER) => per.tipo === "tudo" ? "todos os jogos" : per.tipo === "ano" ? per.val
  : per.tipo === "mes" ? `${NOMES_MES[+per.val.slice(5) - 1]} de ${per.val.slice(0, 4)}` : `${per.val.slice(5)}º semestre de ${per.val.slice(0, 4)}`;

let textoDados = "";
/* devolve false se nada mudou desde a última vez (atualização silenciosa ao voltar para o app) */
async function carregar(soSeMudou){
  const resp = await fetch("/api/publico/dados", { cache: "no-store" });
  if (!resp.ok) throw new Error("Não consegui carregar os dados (erro " + resp.status + ").");
  const txt = await resp.text();
  if (soSeMudou && txt === textoDados) return false;
  textoDados = txt;
  const D = JSON.parse(txt);
  DADOS = D;
  // base: o ano vigente; os anteriores ficam no seletor
  if (PER.tipo !== "tudo" && !valoresPeriodo(PER.tipo).includes(PER.val)) PER.val = valoresPeriodo(PER.tipo)[0] || null;
  if (!PER.val) PER.tipo = "tudo";
  SA = calcular(D, null);
  S = PER.tipo === "tudo" ? SA : calcular(D, PER);
  const corte = new Date(Date.parse(hojeISO()) - 365 * 86400000).toISOString().slice(0, 10);
  S12 = calcular(D, { tipo: "12m", val: corte });
}
function calcular(D, per){
  const nomeDe = Object.fromEntries(D.jogadores.map(j => [j.id, j.nome]));
  const tipo = Object.fromEntries(D.jogadores.map(j => [j.nome, j.tipo]));
  const jogoPor = Object.fromEntries(D.jogos.filter(j => j.status === "finalizado" && noPeriodo(j.data, per)).map(j => [j.id, j]));
  const serial = iso => { const [y, m, d] = iso.split("-").map(Number); return (Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 86400000; };
  const linhas = D.participacoes.filter(p => jogoPor[p.jogo_id])
    .sort((a, b) => jogoPor[a.jogo_id].data.localeCompare(jogoPor[b.jogo_id].data) || a.ordem - b.ordem)
    .map((p, i) => ({
      r: i + 1, data: serial(jogoPor[p.jogo_id].data), time: p.time, nome: nomeDe[p.jogador_id] || "",
      gol: !!p.goleiro, resGol: !!p.goleiro && p.titular === 0, cam: p.camisa ?? "", gols: p.gols || 0, og: p.gols_contra || 0, adv: !!p.advertencia, ast: p.assistencias || 0, def: p.defesas || 0,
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
    const paredoes = (D.paredoes || []).filter(c => jg && c.jogo_id === jg.id).map(c => ({ ...c, nome: nomeDe[c.jogador_id] }));
    const maxG = Math.max(0, ...ls.map(l => l.gols));
    const artilheiros = maxG ? ls.filter(l => l.gols === maxG && l.nome).map(l => ({ nome: l.nome, gols: maxG })) : [];
    return { n: i + 1, d, id: jg?.id, iso: jg?.data, date: serialToDate(d), gA, gV, venc: gA > gV ? "Azul" : gV > gA ? "Verde" : "Empate", linhas: ls, craques, paredoes, artilheiros };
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
    p.og += l.og; if (l.adv) p.adv++; p.ast = (p.ast || 0) + l.ast; p.def = (p.def || 0) + l.def;
    p.hist.push({ jogo: jg, time: l.time, gol: l.gol, gols: l.gols, og: l.og, res, cam: l.cam });
  }
  for (const jg of jogos) {
    for (const t of ["Azul", "Verde"]) {
      const gk = jg.linhas.filter(l => l.time === t && l.gol && !l.resGol).length;
      if (gk === 0) avisos.push(`${fmtData(jg.date)}: time ${t} sem goleiro marcado. Os jogos do goleiro estão contando como linha.`);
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
    p.craques = jogos.reduce((a, g) => a + g.craques.filter(c => c.nome === p.nome).length, 0);
    p.artilheiro = jogos.reduce((a, g) => a + g.artilheiros.filter(c => c.nome === p.nome).length, 0);
    p.paredao = jogos.reduce((a, g) => a + g.paredoes.filter(c => c.nome === p.nome).length, 0);
    return p;
  });
  return { linhas, jogos, total, minPct, minJogos, players, avisos: [...new Set(avisos)] };
}

/* =====================================================================
   Recordes do grupo e conquistas de cada jogador
   ===================================================================== */
function sequencias(p, jogos) {
  const linhaH = p.hist.filter(h => !h.gol);
  const maxSeq = (lista, ok) => { let m = 0, c = 0; for (const x of lista) { c = ok(x) ? c + 1 : 0; m = Math.max(m, c); } return m; };
  const jogou = new Set(p.hist.map(h => h.jogo.d));
  return {
    golsJogo: Math.max(0, ...linhaH.map(h => h.gols)), hattricks: linhaH.filter(h => h.gols >= 3).length,
    seqGols: maxSeq(linhaH, h => h.gols > 0), seqVit: maxSeq(p.hist, h => h.res === "v"), invicto: maxSeq(p.hist, h => h.res !== "d"),
    seqPres: maxSeq(jogos, g => jogou.has(g.d)),
  };
}
const RECORDES = [
  ["golsJogo", "🎯", "Mais gols num jogo", v => v], ["hattricks", "🎩", "Mais hat-tricks", v => v],
  ["seqGols", "⚽", "Jogos seguidos marcando", v => v], ["seqPres", "📅", "Presença seguida", v => v],
  ["invicto", "🛡️", "Maior invencibilidade", v => `${v} jogos`], ["seqVit", "🔥", "Mais vitórias seguidas", v => v],
];
function recordes(St) {
  const seq = St.players.filter(p => p.hist.length).map(p => ({ p, s: sequencias(p, St.jogos) }));
  const out = RECORDES.map(([k, ico, t, fmt]) => {
    const max = Math.max(0, ...seq.map(x => x.s[k]));
    const quem = max > (k === "golsJogo" || k === "hattricks" ? 0 : 1) ? seq.filter(x => x.s[k] === max).map(x => x.p) : [];
    return { k, ico, t, max, quem, txt: quem.length ? `${quem.length > 3 ? quem.length + " jogadores" : juntar(quem.map(p => p.nome))} · ${fmt(max)}` : "—" };
  });
  const goleada = [...St.jogos].sort((a, b) => Math.abs(b.gA - b.gV) - Math.abs(a.gA - a.gV) || (b.gA + b.gV) - (a.gA + a.gV))[0];
  const maisGols = [...St.jogos].sort((a, b) => (b.gA + b.gV) - (a.gA + a.gV))[0];
  return { lista: out, goleada, maisGols, seq };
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
  /* o navegador pode restaurar um valor antigo e deixar o select sem opção marcada (value ""): volta para Pontos */
  if (!$("#f-ord").value) $("#f-ord").value = "pts";
  if (!$("#f-dir").value) $("#f-dir").value = "desc";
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
    (destaquesLigados() && S.players.some(p => p.artilheiro) ? top5("Mais vezes artilheiro", "⚽", S.players.filter(p => p.artilheiro).sort(by(desc(p => p.artilheiro), desc(p => p.L.gols))), p => p.artilheiro) : "") +
    (destaquesLigados() && S.players.some(p => p.paredao) ? top5("Mais vezes paredão", "🧤", S.players.filter(p => p.paredao).sort(by(desc(p => p.paredao), desc(p => p.G.aprov))), p => p.paredao) : "") +
    (S.players.some(p => p.ast) ? top5("Mais assistências", "🅰️", S.players.filter(p => p.ast).sort(by(desc(p => p.ast))), p => p.ast) : "") +
    (S.players.some(p => p.def) ? top5("Mais defesas difíceis", "🧤", S.players.filter(p => p.def).sort(by(desc(p => p.def))), p => p.def) : "") +
    top5("Mais presentes", "📅", S.players.filter(p => p.jt).sort(by(desc(p => p.jt))), p => `${p.jt} de ${S.total}`) +
    (recordesLigados() ? cardRecordes() : `<div class="card top5"><h3><span class="ico">📌</span>Recordes</h3><ol style="list-style:none;padding:0">
      ${maiorGoleada ? `<li class="rec"><span>Maior diferença</span><b>${j(maiorGoleada)}</b></li>` : ""}
      ${maisGols ? `<li class="rec"><span>Jogo com mais gols</span><b>${j(maisGols)}</b></li>` : ""}
      <li><span>Média de gols por jogo</span><b>${S.total ? dec(S.jogos.reduce((s, g) => s + g.gA + g.gV, 0) / S.total, 1) : "-"}</b></li></ol></div>`);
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

const destaquesLigados = () => Number(DADOS?.config?.modulo_destaques ?? 1) === 1;
const recordesLigados = () => Number(DADOS?.config?.modulo_recordes ?? 1) === 1;
function cardRecordes() {
  const R = recordes(S), j = g => `${g.gA}×${g.gV} · ${fmtData(g.date).slice(0, 5)}`;
  return `<div class="card top5 recs"><h3><span class="ico">🏆</span>Recordes · ${esc(nomePeriodo())}</h3><ol style="list-style:none;padding:0">
    ${R.lista.map(r => `<li><span>${r.ico} ${r.t}</span><b>${esc(r.txt)}</b></li>`).join("")}
    ${R.goleada ? `<li><span>💥 Maior goleada</span><b>${j(R.goleada)}</b></li>` : ""}
    ${R.maisGols ? `<li><span>🥅 Jogo com mais gols</span><b>${j(R.maisGols)}</b></li>` : ""}
    <li><span>📈 Média de gols por jogo</span><b>${S.total ? dec(S.jogos.reduce((s, g) => s + g.gA + g.gV, 0) / S.total, 1) : "-"}</b></li></ol></div>`;
}
/* conquistas da carreira (todos os jogos) para a ficha */
function conquistas(nome) {
  const R = recordes(SA), x = R.seq.find(q => q.p.nome === nome); if (!x) return [];
  const p = x.p, s = x.s, out = [];
  for (const r of R.lista) if (r.quem.some(q => q.nome === nome)) out.push(["👑", `Recorde do grupo`, `${r.t.toLowerCase()}: ${r.max}`, "ouro"]);
  if (s.golsJogo >= 3) out.push(["🎯", `${s.golsJogo} gols num jogo`, "melhor marca"]);
  if (s.hattricks) out.push(["🎩", `${s.hattricks} hat-trick${s.hattricks > 1 ? "s" : ""}`, "3+ gols no jogo"]);
  if (p.craques) out.push(["⭐", `${p.craques}× craque`, "da rodada"]);
  if (p.artilheiro) out.push(["⚽", `${p.artilheiro}× artilheiro`, "da rodada"]);
  if (p.paredao) out.push(["🧤", `${p.paredao}× paredão`, "da rodada"]);
  if (s.seqGols >= 2) out.push(["🔥", `${s.seqGols} jogos seguidos`, "marcando gol"]);
  if (s.seqVit >= 2) out.push(["🏆", `${s.seqVit} vitórias seguidas`, "melhor sequência"]);
  if (s.invicto >= 3) out.push(["🛡️", `${s.invicto} jogos invicto`, "sem perder"]);
  if (s.seqPres >= 3) out.push(["📅", `${s.seqPres} jogos seguidos`, "de presença"]);
  return out;
}

/* ---------- Período (mês, semestre, ano) ---------- */
function renderPeriodo() {
  const tipos = [["mes", "Mês"], ["sem", "Semestre"], ["ano", "Ano"], ["tudo", "Tudo"]];
  const vals = valoresPeriodo(PER.tipo);
  const h = `<div class="per"><div class="fn-seg">${tipos.map(([k, t]) => `<button class="${PER.tipo === k ? "on" : ""}" onclick="mudarPeriodo('${k}')">${t}</button>`).join("")}</div>
    ${PER.tipo !== "tudo" ? `<select onchange="mudarPeriodo(PER.tipo, this.value)">${vals.map(v => `<option value="${v}" ${v === PER.val ? "selected" : ""}>${esc(nomePeriodo({ tipo: PER.tipo, val: v }))}</option>`).join("")}</select>` : ""}
    <span class="note">${S.total ? `${S.total} jogo${S.total === 1 ? "" : "s"} no período · presença mínima: ${Math.ceil(S.minJogos - 1e-9)} jogo${Math.ceil(S.minJogos - 1e-9) === 1 ? "" : "s"}`
      : `Nenhum jogo em ${esc(nomePeriodo())} ainda. Os anteriores estão no seletor acima.`}</span></div>`;
  document.querySelectorAll(".periodo").forEach(e => e.innerHTML = h);
}
function mudarPeriodo(tipo, val) {
  PER.tipo = tipo;
  PER.val = tipo === "tudo" ? null : val || valoresPeriodo(tipo)[0] || null;
  if (!PER.val) PER.tipo = "tudo";
  S = PER.tipo === "tudo" ? SA : calcular(DADOS, PER);
  renderPeriodo(); renderKPIs(); renderClassif(); renderCompleto(); renderDestaques();
}

/* ---------- Jogos ---------- */
function lancesJogo(id) {
  const ls = (DADOS.lances || []).filter(l => l.jogo_id === id); if (!ls.length) return "";
  const nome = Object.fromEntries(DADOS.jogadores.map(j => [j.id, j.nome]));
  const ic = { gol: "⚽", gol_contra: "↩️", defesa: "🧤" };
  // gol corrigido depois em Lançar jogo não tem minuto: aparece no fim
  const semMin = DADOS.participacoes.filter(p => p.jogo_id === id).flatMap(p => [["gol", "gols"], ["gol_contra", "gols_contra"]].map(([t, k]) => {
    const n = (p[k] || 0) - ls.filter(l => l.tipo === t && l.jogador_id === p.jogador_id).length;
    return n > 0 ? `${ic[t]} ${esc(nome[p.jogador_id])}${t === "gol_contra" ? " (contra)" : ""}${n > 1 ? " ×" + n : ""} <i>(sem minuto)</i>` : "";
  })).filter(Boolean);
  return `<div class="jogo-lances"><b>Lances</b> · ${ls.filter(l => l.tipo !== "assistencia").map(l => {
    const a = ls.find(x => x.ref_id === l.id);
    return `${l.tempo === 2 ? "2ºT " : l.tempo === 1 && ls.some(x => x.tempo === 2) ? "1ºT " : ""}${l.minuto}' ${ic[l.tipo]} ${esc(nome[l.jogador_id])}${l.tipo === "gol_contra" ? " (contra)" : ""}${a ? ` <i>(${esc(nome[a.jogador_id])})</i>` : ""}`;
  }).concat(semMin).join(" · ")}</div>`;
}
/* foto do grupo antes do jogo: todos veem; quem tem foto_jogo envia, troca ou remove */
const fotoDoJogo = id => (DADOS.fotos_jogo || []).find(f => f.jogo_id === id);
function blocoFotoJogo(g) {
  const f = fotoDoJogo(g.id), pode = temPerm("foto_jogo");
  const input = pode ? `<input type="file" id="fj-arq-${g.id}" class="ft-arq" accept="image/*" onchange="fjArquivo(this, ${g.id})">` : "";
  if (f) return `<div class="fj"><img src="${f.url}" alt="Foto do grupo antes do jogo" loading="lazy" onclick="fjVer('${f.url}')">
      <div class="fj-leg">📷 Foto antes do jogo${f.por ? ` · enviada por ${esc(f.por)}` : ""}</div>
      <div class="fj-acoes"><button class="btn sec" onclick="fjVer('${f.url}')">🔍 Ver inteira</button>
        <button class="btn sec" onclick="fjCompartilhar('${f.url}', '${g.iso}', this)">📤 Compartilhar</button>
        ${pode ? `${input}<label for="fj-arq-${g.id}" class="btn sec">🔄 Trocar</label><button class="btn sec" onclick="fjRemover(${g.id}, this)">🗑️ Remover</button>` : ""}</div>
      <div class="fj-msg" id="fj-msg-${g.id}"></div></div>`;
  if (!pode) return "";
  return `<div class="fj">${input}<label for="fj-arq-${g.id}" class="fj-vazio">📷 <b>Enviar foto do jogo</b><small>A foto do grupo antes do jogo fica visível para todos</small></label>
    <div class="fj-msg" id="fj-msg-${g.id}"></div></div>`;
}
function fjReduzir(arq, max = 1600) {
  return new Promise((ok, erro) => {
    const url = URL.createObjectURL(arq), im = new Image();
    im.onload = () => { const k = Math.min(1, max / Math.max(im.width, im.height));
      const cv = document.createElement("canvas"); cv.width = Math.round(im.width * k); cv.height = Math.round(im.height * k);
      cv.getContext("2d").drawImage(im, 0, 0, cv.width, cv.height); URL.revokeObjectURL(url);
      let q = 0.82, d = cv.toDataURL("image/jpeg", q);
      while (d.length > 1350000 && q > 0.4) d = cv.toDataURL("image/jpeg", q -= 0.1);
      ok(d); };
    im.onerror = () => { URL.revokeObjectURL(url); erro(new Error("Não consegui abrir essa imagem.")); };
    im.src = url;
  });
}
async function fjArquivo(inp, id) {
  const arq = inp.files && inp.files[0]; if (!arq) return;
  const msg = $("#fj-msg-" + id); if (msg) msg.textContent = "Enviando foto…";
  try { await API("PUT", `/api/foto-jogo/${id}`, { dados: await fjReduzir(arq) }); await fjRecarregar(id); }
  catch (e) { if (msg) msg.textContent = "⚠️ " + e.message; }
}
async function fjRemover(id, bt) {
  if (!confirm("Remover a foto deste jogo?")) return;
  bt.disabled = true;
  try { await API("DELETE", `/api/foto-jogo/${id}`); await fjRecarregar(id); } catch (e) { bt.disabled = false; alert(e.message); }
}
async function fjRecarregar(id) {
  await carregar(); renderJogos();
  const d = [...document.querySelectorAll("#lista-jogos details.game")].find(x => x.querySelector(`#fj-msg-${id}`));
  if (d) { d.open = true; d.querySelector(".fj").scrollIntoView({ block: "center" }); }
}
function abrirJogo(id) {
  abrirAba("jogos");
  const d = document.querySelector(`#lista-jogos details.game[data-jogo="${id}"]`);
  if (d) { d.open = true; d.scrollIntoView({ block: "start" }); scrollBy(0, -70); }
}
function fjVer(url) {
  const o = document.createElement("div"); o.className = "fj-cheia";
  o.innerHTML = `<img src="${url}" alt="Foto do jogo"><button class="fj-x" aria-label="Fechar">✕</button>`;
  o.onclick = () => o.remove(); document.body.appendChild(o);
}
async function fjCompartilhar(url, iso, bt) {
  bt.disabled = true;
  try { const b = await (await fetch(url)).blob();
    const arq = new File([b], `foto-do-jogo-${iso}.jpg`, { type: b.type || "image/jpeg" });
    try { if (navigator.canShare && navigator.canShare({ files: [arq] })) { await navigator.share({ files: [arq], text: "📷 Foto do jogo" }); return; } }
    catch (e) { if (e.name === "AbortError") return; }
    const a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = arq.name; document.body.appendChild(a); a.click(); a.remove();
  } finally { bt.disabled = false; }
}
function renderJogos(){
  const li = l => `<li><span><span class="num">${l.cam || ""}</span>${l.nome ? nomeHTML(S.players.find(p => p.nome === l.nome) || { nome: l.nome }) : "<i>sem nome</i>"}${l.gol ? " 🧤" : ""}</span>
    <span>${"⚽".repeat(Math.min(l.gols, 8))}${l.gols > 8 ? "×" + l.gols : ""}${l.og ? ` <span class="og">${l.og} contra</span>` : ""}</span></li>`;
  $("#lista-jogos").innerHTML = [...SA.jogos].reverse().map(g => {
    const a = g.linhas.filter(l => l.time === "Azul").sort((x, y) => y.gol - x.gol);
    const v = g.linhas.filter(l => l.time === "Verde").sort((x, y) => y.gol - x.gol);
    const nomes = l => juntar(l.map(c => `<b>${esc(c.nome)}</b>`));
    const dq = [g.craques.length ? `⭐ Craque: ${nomes(g.craques)}` : "",
      destaquesLigados() && g.artilheiros.length ? `⚽ Artilheiro: ${nomes(g.artilheiros)} (${g.artilheiros[0].gols})` : "",
      destaquesLigados() && g.paredoes.length ? `🧤 Paredão: ${nomes(g.paredoes)}` : ""].filter(Boolean);
    const cq = dq.length ? `<div class="cq">${dq.join(" · ")}</div>` : "";
    return `<details class="game" data-jogo="${g.id}" ${g.craques.length ? `ontoggle="if(this.open)mostrarCraqueJogo(this, ${g.id})"` : ""}><summary><div class="d">Jogo ${g.n} · ${fmtDia(g.date)} ${fmtData(g.date)}${fotoDoJogo(g.id) ? ` <span class="tem-foto" title="Tem foto do jogo">📷</span>` : ""}</div>
      <div class="team a ${g.venc === "Azul" ? "win" : ""}">Azul</div><div class="score">${g.gA} x ${g.gV}</div><div class="team v ${g.venc === "Verde" ? "win" : ""}">Verde</div>
      ${cq}</summary>
      <div class="lineups"><ul class="a">${a.map(li).join("")}</ul><ul class="v">${v.map(li).join("")}</ul></div>${lancesJogo(g.id)}<div class="jogo-craque"></div>
      ${blocoFotoJogo(g)}
      <div class="jogo-acoes"><button class="btn sec" onclick="compartilharResumo(${g.d}, this)">🖼️ Resumo da rodada</button>${fotoDoJogo(g.id) ? `<button class="btn sec" onclick="compartilharResumo(${g.d}, this, true)">🖼️ Resumo com a foto</button>` : ""}</div></details>`;
  }).join("");
}

/* ---------- KPIs ---------- */
function renderKPIs(){
  const vA = S.jogos.filter(g => g.venc === "Azul").length, vV = S.jogos.filter(g => g.venc === "Verde").length;
  const emp = S.total - vA - vV, gA = S.jogos.reduce((s, g) => s + g.gA, 0), gV = S.jogos.reduce((s, g) => s + g.gV, 0);
  const ult = S.jogos[S.jogos.length - 1];
  const ultA = SA.jogos[SA.jogos.length - 1];
  $("#atualizado").textContent = ultA ? `Até ${fmtData(ultA.date).slice(0, 5)} · ${SA.total} jogo${SA.total === 1 ? "" : "s"}` : "Sem jogos lançados";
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
    ${m(`${p.L.v}-${p.L.e}-${p.L.d}`, "V-E-D")}${m(dec(p.L.gpj), "gols/jogo")}${m(pct(p.L.pres), "presença")}${m(p.og, "gols contra")}${p.craques ? m("⭐ " + p.craques, "craque da rodada") : ""}${p.artilheiro ? m("⚽ " + p.artilheiro, "artilheiro da rodada") : ""}${p.ast ? m(p.ast, "assistências") : ""}</div>`;
  if (p.G.j) h += `<h3>No gol 🧤</h3><div class="mini">${m(p.G.j, "jogos")}${m(p.G.pts, "pontos")}${m(pct(p.G.aprov), "aproveit.")}${m(dec(p.G.media), "gols sofr./jogo")}${p.paredao ? m("🧤 " + p.paredao, "paredão da rodada") : ""}${p.def ? m(p.def, "defesas difíceis") : ""}</div>`;
  if (PER.tipo !== "tudo") h = `<p class="note">Números de ${esc(nomePeriodo())}.</p>` + h;
  if (recordesLigados()) { const cq = conquistas(nome);
    if (cq.length) h += `<h3>🏅 Conquistas</h3><div class="conq">${cq.map(([i, t, s, c]) => `<div class="${c || ""}"><span>${i}</span><b>${esc(t)}</b><small>${esc(s)}</small></div>`).join("")}</div>`; }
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
async function iniciarEstatisticas(silencioso){
  if (typeof temPerm === "function" && !temPerm("estatisticas")) { DADOS = null; return; }
  if (!silencioso) $("#loading").style.display = "block";
  try {
    if (await carregar(silencioso) === false) return;
    $("#err").style.display = "none";
    renderPeriodo(); renderKPIs(); renderClassif(); renderCompleto(); renderDestaques(); renderJogos();
    $("#avisos").innerHTML = S.avisos.length && temPerm("lancar_jogos") ? `<div class="warn"><b>⚠ Conferir nos lançamentos:</b><ul>${S.avisos.map(a => `<li>${esc(a)}</li>`).join("")}</ul></div>` : "";
    if (!eventosLigados) { ligarEventos(); eventosLigados = true; }
    if (typeof renderTimesDoDia === "function") renderTimesDoDia();
  } catch (e) {
    if (silencioso) return;
    console.error(e);
    $("#err").style.display = "block";
    $("#err").innerHTML = `<b>Não foi possível carregar os dados.</b><br>${esc(e.message)}`;
  } finally { $("#loading").style.display = "none"; }
}
