/* Cards dos jogadores (estilo FIFA): frente, verso, aba "Cards" */
const CARDS = { dados: null, filtro: "todos", carregando: null };
const SIGLAS_NOME = { FIN: "Finalização", PAS: "Passe", DRI: "Drible", DEF: "Defesa", VEL: "Velocidade", FIS: "Físico",
  REF: "Reflexo", ELA: "Elasticidade", POS: "Posicionamento", SAI: "Saída do gol", REP: "Reposição", PES: "Jogo com os pés" };
const ORDEM_LINHA = ["FIN", "DRI", "PAS", "DEF", "VEL", "FIS"], ORDEM_GOL = ["REF", "ELA", "POS", "SAI", "REP", "PES"];
const ABREV_POS = { "Goleiro": "GOL", "Defesa": "DEF", "Ala": "ALA", "Meio defensivo": "MD", "Meio ofensivo": "MO", "Atacante": "ATA" };
const n1c = x => (Math.round(x * 10) / 10).toFixed(1).replace(".", ",");
const iniciais = nome => nome.split(/\s+/).slice(0, 2).map(p => p[0]).join("").toUpperCase();

function fotoHTML(c, cls) {
  return c.foto ? `<div class="${cls}" style="background-image:url('${esc(c.foto)}')"></div>`
    : `<div class="${cls} sem-foto"><span>${esc(iniciais(c.nome))}</span></div>`;
}

function statsDoSite(c) {
  if (typeof S === "undefined" || !S) return null;
  const p = S.players.find(x => x.nome === c.nome);
  if (!p) return null;
  const pos = (lista, sorter, ok) => { if (!ok) return "—"; const i = lista().sort(sorter).findIndex(x => x.nome === c.nome); return i < 0 ? "—" : (i + 1) + "º"; };
  if (c.goleiro) {
    const G = p.G;
    return [[G.j, "Jogos no gol"], [G.gs, "Gols sofridos"], [G.j ? dec(G.media, 1) : "—", "Média GS"],
      [G.j ? pct(G.aprov) : "—", "Aproveit."], [G.pts, "Pontos"], [pct(p.jt / S.total), "Presença"],
      [`${G.v}-${G.e}-${G.d}`, "V-E-D"], [pos(gks, RANK.gpts, G.ok), "Pontos"], [pos(gks, RANK.gvaz, G.ok), "Menos vazado"]];
  }
  const L = p.L;
  return [[L.j, "Jogos"], [L.gols, "Gols"], [L.j ? dec(L.gpj, 2) : "—", "Gols/jogo"],
    [L.j ? pct(L.aprov) : "—", "Aproveit."], [L.pts, "Pontos"], [pct(p.jt / S.total), "Presença"],
    [`${L.v}-${L.e}-${L.d}`, "V-E-D"], [pos(linha, RANK.gols, L.ok), "Artilharia"], [pos(linha, RANK.pts, L.ok), "Pontos"]];
}

function frenteCard(c) {
  const ordem = c.goleiro ? ORDEM_GOL : ORDEM_LINHA;
  const attrs = ordem.map(s => `<div title="${SIGLAS_NOME[s]}"><b>${c.atributos && c.atributos[s] != null ? c.atributos[s] : "–"}</b><span>${s === "PES" ? "PÉS" : s}</span></div>`).join("");
  const pos = [c.pos1, c.pos2].filter(Boolean).map(p => p.toUpperCase()).join(" · ");
  return `<div class="cd-face cd-frente">
    <div class="cd-brilho"></div>
    ${fotoHTML(c, "cd-foto")}
    <div class="cd-topo"><div class="cd-ovr">${c.overall ?? "–"}</div><div class="cd-pos">${ABREV_POS[c.pos1] || "—"}</div></div>
    <img class="cd-esc" src="/escudo.png" alt="">
    ${c.craque ? `<div class="cd-craque">⭐ Craque da rodada</div>` : ""}
    ${c.faixa === "destaque" ? `<div class="cd-selo">★ DESTAQUE ★</div>` : ""}
    <div class="cd-nome ${c.nome.length > 11 ? "longo" : ""}">${esc(c.nome)}</div>
    <div class="cd-sub">${esc(pos || "POSIÇÃO A DEFINIR")}</div>
    <div class="cd-linha"></div>
    <div class="cd-attrs">${attrs}</div>
    <div class="cd-rod">MVMF · ${new Date().getFullYear()}</div>
  </div>`;
}

function graficoSerie(serie) {
  if (!serie || serie.length < 2) return `<div class="cd-vazio">A evolução aparece depois de algumas rodadas.</div>`;
  const pts = serie.slice(-20), vs = pts.map(p => p.overall);
  const mn = Math.min(...vs) - 2, mx = Math.max(...vs) + 2, W = 256, H = 46;
  const xy = pts.map((p, i) => [4 + i * (W - 8) / (pts.length - 1), 4 + (H - 8) * (1 - (p.overall - mn) / (mx - mn || 1))]);
  const mes = iso => ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"][+iso.slice(5, 7) - 1];
  return `<svg class="cd-graf" viewBox="0 0 ${W} ${H + 14}">
    <polyline points="${xy.map(p => p.map(n => n.toFixed(1)).join(",")).join(" ")}" fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>
    <circle cx="${xy[0][0]}" cy="${xy[0][1]}" r="3.5" fill="currentColor"/><circle cx="${xy.at(-1)[0]}" cy="${xy.at(-1)[1]}" r="4.5" fill="currentColor"/>
    <text x="4" y="${H + 12}" font-size="9" font-weight="700" fill="currentColor">${mes(pts[0].data)} ${pts[0].overall}</text>
    <text x="${W - 4}" y="${H + 12}" font-size="9" font-weight="700" fill="currentColor" text-anchor="end">${mes(pts.at(-1).data)} ${pts.at(-1).overall}</text></svg>`;
}

function versoCard(c) {
  const st = statsDoSite(c);
  const dm = iso => iso.slice(8, 10) + "/" + iso.slice(5, 7);
  const rod = c.rodadas.length
    ? `<div class="vs-ult">${c.rodadas.map(r => `<div class="${r.time === "Azul" ? "a" : "v"}" title="${r.resultado === "V" ? "Vitória" : r.resultado === "E" ? "Empate" : "Derrota"} ${r.placar}">
        <i class="res-${r.resultado}">${r.resultado}</i><small class="d">${dm(r.data)}</small>${n1c(r.media)}<small>${r.placar}</small></div>`).join("")}</div>`
    : `<div class="vs-vazio">Sem votações encerradas ainda.</div>`;
  return `<div class="cd-face cd-verso vs">
    <div class="vs-topo">${fotoHTML(c, "cd-mini")}<div><b>${esc(c.nome)}</b><small>${esc((() => { const ps = [c.pos1, c.pos2].filter(Boolean); const t = ps.join(" / "); return !ps.length ? "Posição a definir" : t.length > 16 ? ps.map(p => ABREV_POS[p]).join(" / ") : t; })())}</small></div><div class="cd-ov">${c.overall ?? "–"}</div></div>
    <div class="vs-st">${st ? st.map(([v, r]) => `<div><b>${v}</b><span>${r}</span></div>`).join("") : ""}</div>
    <div class="vs-sec">Últimas rodadas · nota do grupo</div>${rod}
    <div class="vs-sec">Evolução da nota geral</div><div class="vs-graf">${graficoSerie(c.serie)}</div>
    <div class="vs-rod">TOQUE PARA VOLTAR</div>
  </div>`;
}

function cardHTML(c, escala = 1) {
  return `<div class="cd-wrap" style="width:${300 * escala}px;height:${430 * escala}px">
    <div class="cd faixa-${c.faixa}" style="transform:scale(${escala})" onclick="this.classList.toggle('virado')">
      <div class="cd-giro">${frenteCard(c)}${versoCard(c)}</div>
    </div></div>`;
}

async function carregarCards(forcar) {
  if (CARDS.dados && !forcar) return CARDS.dados;
  CARDS.dados = await API("GET", "/api/cards");
  return CARDS.dados;
}

async function renderCards() {
  const alvo = $("#cards");
  alvo.innerHTML = `<p class="note">Carregando…</p>`;
  let d;
  try { d = await carregarCards(true); } catch (e) { alvo.innerHTML = `<div class="msg err">${esc(e.message)}</div>`; return; }
  if (!d.cards) { alvo.innerHTML = `<div class="card"><p class="note">Os cards ainda não foram liberados pelo administrador. Em breve!</p></div>`; return; }
  const f = CARDS.filtro;
  let lista = d.cards.filter(c => f === "todos" || (f === "fixos" && c.tipo === "Fixo") || (f === "convidados" && c.tipo === "Convidado") || (f === "goleiros" && c.goleiro));
  lista.sort((a, b) => (b.overall ?? -1) - (a.overall ?? -1) || a.nome.localeCompare(b.nome, "pt-BR"));
  const esc_ = window.innerWidth < 520 ? 0.52 : 0.62;
  const bt = (k, t) => `<button class="pill ${f === k ? "on" : ""}" onclick="CARDS.filtro='${k}';renderCards()">${t}</button>`;
  alvo.innerHTML = `
    ${!d.publico ? `<div class="msg info">Só você (administrador) está vendo os cards. Para liberar para todos: Administração → Votações → Liberar cards.</div>` : ""}
    <div class="filtros">${bt("todos", "Todos")}${bt("fixos", "Fixos")}${d.cards.some(c => c.tipo === "Convidado") ? bt("convidados", "Convidados") : ""}${bt("goleiros", "Goleiros")}</div>
    <p class="note">Toque em um card para ampliar. No card ampliado, toque para ver o verso.
      ${d.faixas.modo === "faixas" ? `Cores: bronze até ${d.faixas.prata - 1} · prata ${d.faixas.prata}–${d.faixas.ouro - 1} · ouro ${d.faixas.ouro}–${d.faixas.destaque - 1} · destaque ${d.faixas.destaque}+.`
        : `Card preto e dourado: destaque (nota geral ${d.faixas.destaque} ou mais).`}</p>
    <div class="cd-grade">${lista.map(c => `<div class="cd-item" onclick="abrirCard(${c.id})">${cardHTML(c, esc_).replace("onclick=\"this.classList.toggle('virado')\"", "")}</div>`).join("")}</div>`;
}

function abrirCard(id) {
  const c = CARDS.dados.cards.find(x => x.id === id);
  const escala = Math.min(1.25, (window.innerWidth - 40) / 300, (window.innerHeight - 110) / 430);
  const partes = c.partes ? `<div class="cd-partes">Nota geral ${c.overall ?? "–"} = votação ${c.partes.votacao ?? "–"}
    (atributos ${c.partes.atributos ?? "–"} · rodadas ${c.partes.rodadas ?? "–"} · inicial ${c.partes.inicial ?? "–"}) e números ${c.partes.numeros ?? "–"}
    ${c.votantesAtributos ? ` · ${c.votantesAtributos} avaliaram os atributos` : ""}<br><small>Só o administrador vê este detalhe.</small></div>` : "";
  const m = document.createElement("div");
  m.className = "cd-modal";
  m.innerHTML = `<div class="cd-fundo" onclick="this.parentNode.remove()"></div><div class="cd-caixa">${cardHTML(c, escala)}
    <div class="cd-acoes"><button class="btn sec peq" onclick="this.closest('.cd-modal').querySelector('.cd').classList.toggle('virado')">↻ Virar</button>
    <button class="btn sec peq" onclick="this.closest('.cd-modal').remove()">Fechar</button></div>${partes}</div>`;
  document.body.appendChild(m);
}
