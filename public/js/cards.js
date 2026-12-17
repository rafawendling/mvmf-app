/* Cards dos jogadores (estilo FIFA): frente, verso, aba "Cards" */
const CARDS = { dados: null, filtro: "todos", carregando: null };
const SIGLAS_NOME = { FIN: "Finalização", PAS: "Passe", DRI: "Drible", DEF: "Defesa", VEL: "Velocidade", FIS: "Físico",
  REF: "Reflexo", ELA: "Elasticidade", POS: "Posicionamento", SAI: "Saída do gol", REP: "Reposição", PES: "Jogo com os pés" };
const ORDEM_LINHA = ["FIN", "DRI", "PAS", "DEF", "VEL", "FIS"], ORDEM_GOL = ["REF", "ELA", "POS", "SAI", "REP", "PES"];
const ABREV_POS = { "Goleiro": "GOL", "Defesa": "DEF", "Ala": "ALA", "Meio defensivo": "MD", "Meio ofensivo": "MO", "Atacante": "ATA" };
/* quadros do card de craque: gols (ou gols sofridos do goleiro), placar e votos */
function quadrosCraque(cr) {
  const [pro, contra] = String(cr.placar || "0×0").split("×").map(Number);
  const res = pro > contra ? "VENCEU" : pro < contra ? "PERDEU" : "EMPATOU";
  return [
    cr.goleiro ? [contra, contra === 1 ? "SOFRIDO" : "SOFRIDOS"] : [cr.gols || 0, cr.gols === 1 ? "GOL" : "GOLS"],
    [cr.placar, `${cr.time.toUpperCase()} ${res}`],
    [cr.votos ?? "–", cr.votos === 1 ? "VOTO" : "VOTOS"],
  ];
}
const n1c = x => (Math.round(x * 10) / 10).toFixed(1).replace(".", ",");
/* nome do card: até 11 letras grande; até 14 menor; mais que isso em duas linhas (quebra no espaço mais ao meio) */
function linhasNome(nome) {
  const n = nome.trim();
  if (n.length <= 14 || !n.includes(" ")) return [n];
  const partes = n.split(/\s+/);
  let melhor = null;
  for (let i = 1; i < partes.length; i++) {
    const a = partes.slice(0, i).join(" "), b = partes.slice(i).join(" ");
    if (!melhor || Math.max(a.length, b.length) < Math.max(melhor[0].length, melhor[1].length)) melhor = [a, b];
  }
  return melhor;
}
function nomeCardHTML(nome) {
  const l = linhasNome(nome);
  if (l.length === 2) return `<div class="cd-nome duas">${esc(l[0])}<br>${esc(l[1])}</div>`;
  return `<div class="cd-nome ${nome.length > 11 ? "longo" : ""}">${esc(nome)}</div>`;
}
const dm = iso => iso.slice(8, 10) + "/" + iso.slice(5, 7);
const iniciais = nome => nome.split(/\s+/).slice(0, 2).map(p => p[0]).join("").toUpperCase();

function fotoHTML(c, cls) {
  return c.foto ? `<div class="${cls}" style="background-image:url('${esc(c.foto)}')"></div>`
    : `<div class="${cls} sem-foto"><span>${esc(iniciais(c.nome))}</span></div>`;
}

/* verso do card: últimos 12 meses de jogos, independente do ano */
function statsDoSite(c) {
  const S = typeof S12 !== "undefined" && S12 ? S12 : null;
  if (!S) return null;
  const linha = () => S.players.filter(p => p.L.j > 0), gks = () => S.players.filter(p => p.G.j > 0);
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
  const pos = [c.pos1, c.pe].filter(Boolean).map(p => p.toUpperCase()).join(" · ");
  const cr = c.especial;
  if (cr) return `<div class="cd-face cd-frente">
    <div class="cd-raios"></div>
    ${fotoHTML(c, "cd-foto")}
    <div class="cd-topo"><div class="cd-ovr cq">${n1c(cr.media)}</div><div class="cd-pos cq">NOTA</div></div>
    <img class="cd-esc" src="/escudo.png" alt="">
    <div class="cd-selo">★ CRAQUE DA RODADA · ${dm(cr.data)} ★</div>
    ${nomeCardHTML(c.nome)}
    <div class="cd-sub">${esc([cr.goleiro ? "GOLEIRO" : (c.pos1 || "").toUpperCase(), cr.time.toUpperCase()].filter(Boolean).join(" · "))}</div>
    <div class="cd-quadros">${quadrosCraque(cr).map(([v, t]) => `<div><b>${esc(v)}</b><span>${esc(t)}</span></div>`).join("")}</div>
    <div class="cd-rod">MVMF · RODADA ${cr.data.split("-").reverse().join("/")}</div>
  </div>`;
  return `<div class="cd-face cd-frente">
    <div class="cd-brilho"></div>${cr ? '<div class="cd-raios"></div>' : ""}
    ${fotoHTML(c, "cd-foto")}
    <div class="cd-topo"><div class="cd-ovr">${c.overall ?? "–"}</div><div class="cd-pos">${ABREV_POS[c.pos1] || "—"}</div></div>
    <img class="cd-esc" src="/escudo.png" alt="">
    ${cr ? `<div class="cd-selo">★ CRAQUE DA RODADA · ${dm(cr.data)} ★</div>` : c.faixa === "destaque" ? `<div class="cd-selo">★ DESTAQUE ★</div>` : ""}
    ${nomeCardHTML(c.nome)}
    <div class="cd-sub">${cr ? `<b>NOTA ${n1c(cr.media)}</b>${cr.gols ? ` · ${cr.gols} GO${cr.gols > 1 ? "LS" : "L"}` : ""} · ${cr.time.toUpperCase()} ${cr.placar}` : esc(pos || "POSIÇÃO A DEFINIR")}</div>
    <div class="cd-linha"></div>
    <div class="cd-attrs">${attrs}</div>
    <div class="cd-rod">${cr ? `MVMF · RODADA ${cr.data.split("-").reverse().join("/")}` : `MVMF · ${new Date().getFullYear()}`}</div>
  </div>`;
}

/* parcerias dos últimos 12 meses (jogos na linha; goleiro: jogos no gol); companheiros e adversários sem os goleiros */
function parceriasDoSite(c) {
  const S = typeof S12 !== "undefined" && S12 ? S12 : null;
  const p = S && S.players.find(x => x.nome === c.nome); if (!p) return null;
  const junto = {}, contra = {};
  for (const x of p.hist.filter(h => !!h.gol === !!c.goleiro)) for (const l of x.jogo.linhas) {
    if (!l.nome || l.nome === c.nome || l.gol) continue;
    const o = ((l.time === x.time ? junto : contra)[l.nome] ||= { j: 0, v: 0, d: 0 });
    o.j++; if (x.res === "v") o.v++; if (x.res === "d") o.d++;
  }
  const lst = m => Object.entries(m).map(([n, o]) => ({ n, ...o }));
  // melhor dupla = mais vitórias jogando junto; carrasco = mais derrotas contra (empate: em menos jogos)
  const melhor = lst(junto).filter(o => o.v > 0).sort((a, b) => b.v - a.v || a.j - b.j)[0];
  const carrasco = lst(contra).filter(o => o.d > 0).sort((a, b) => b.d - a.d || a.j - b.j)[0];
  return { melhor, mais: lst(junto).sort((a, b) => b.j - a.j || b.v - a.v)[0], carrasco };
}
function blocoParcerias(c) {
  const P = parceriasDoSite(c);
  if (!P || !P.mais) return `<div class="vs-vazio">Poucos jogos ainda.</div>`;
  const n = (q, um, varios) => `${q} ${q === 1 ? um : varios}`;
  const li = (ic, t, sub, o, val) => `<div title="${sub}"><span>${ic} ${t}</span><b>${o ? `<span class="vs-pn">${esc(o.n)}</span><span class="vs-pv">&nbsp;· ${val(o)}</span>` : "<i>—</i>"}</b></div>`;
  return `<div class="vs-par">
    ${li("🤝", "Melhor dupla", "mais vitórias jogando no mesmo time", P.melhor, o => n(o.v, "vitória", "vitórias"))}
    ${li("👥", "Mais jogou junto", "no mesmo time", P.mais, o => n(o.j, "jogo", "jogos"))}
    ${li("😈", "Carrasco", "mais derrotas jogando contra", P.carrasco, o => n(o.d, "derrota", "derrotas"))}</div>`;
}

function versoCard(c) {
  const st = statsDoSite(c);
  const rod = c.rodadas.length
    ? `<div class="vs-ult">${c.rodadas.map(r => `<div class="${r.time === "Azul" ? "a" : "v"}" title="${r.resultado === "V" ? "Vitória" : r.resultado === "E" ? "Empate" : "Derrota"} ${r.placar}">
        <i class="res-${r.resultado}">${r.resultado}</i><small class="d">${dm(r.data)}</small>${n1c(r.media)}<small>${r.placar}</small></div>`).join("")}</div>`
    : `<div class="vs-vazio">Sem votações encerradas ainda.</div>`;
  return `<div class="cd-face cd-verso vs">
    <div class="vs-topo">${fotoHTML(c, "cd-mini")}<div><b>${esc(c.nome)}</b><small>${esc([c.pos1 || "Posição a definir", c.pe].filter(Boolean).join(" · "))}</small></div><div class="cd-ov">${c.overall ?? "–"}</div></div>
    <div class="vs-sec">Últimos 12 meses</div>
    <div class="vs-st">${st ? st.map(([v, r]) => `<div><b>${v}</b><span>${r}</span></div>`).join("") : ""}</div>
    <div class="vs-sec">Últimas rodadas · nota do grupo</div>${rod}
    <div class="vs-sec">Parcerias</div>${blocoParcerias(c)}
    <div class="vs-rod">TOQUE PARA VOLTAR</div>
  </div>`;
}

function cardHTML(c, escala = 1) {
  return `<div class="cd-wrap" style="width:${300 * escala}px;height:${430 * escala}px">
    <div class="cd faixa-${c.faixa}${c.especial ? " t-" + c.especial.time.toLowerCase() : ""}" style="transform:scale(${escala})"${c.especial ? "" : ` onclick="this.classList.toggle('virado')"`}>
      <div class="cd-giro">${frenteCard(c)}${c.especial ? "" : versoCard(c)}</div>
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
  if (!d.cards) { alvo.innerHTML = `<div class="card"><p class="note">${d.modo === "entrar" ? "Entre no app para ver o seu card." : "Os cards ainda não foram liberados pelo administrador. Em breve!"}</p></div>`; return; }
  if (d.modo === "meu") return renderMeuCard(d, alvo);
  const f = CARDS.filtro;
  let lista = d.cards.filter(c => !c.soCraque).filter(c => f === "todos" || (f === "fixos" && c.tipo === "Fixo") || (f === "convidados" && c.tipo === "Convidado") || (f === "goleiros" && c.goleiro));
  lista.sort((a, b) => (b.overall ?? -1) - (a.overall ?? -1) || a.nome.localeCompare(b.nome, "pt-BR"));
  const esc_ = window.innerWidth < 520 ? 0.52 : 0.62;
  const bt = (k, t) => `<button class="pill ${f === k ? "on" : ""}" onclick="CARDS.filtro='${k}';renderCards()">${t}</button>`;
  alvo.innerHTML = `
    ${!d.publico ? `<div class="msg info">Só você (administrador) está vendo os cards. Para liberar: Administração → Votações → Quem vê os cards.</div>`
      : Number(DADOS?.config?.cards_publicos) === 2 ? `<div class="msg info">Os jogadores estão vendo só o próprio card. Você (administrador) vê todos.</div>` : ""}
    ${craquesHTML(d, d.craquesUltima || [], window.innerWidth < 520 ? 0.9 : 0.85, "Craque da última rodada")}
    <div class="filtros">${bt("todos", "Todos")}${bt("fixos", "Fixos")}${d.cards.some(c => c.tipo === "Convidado") ? bt("convidados", "Convidados") : ""}${bt("goleiros", "Goleiros")}</div>
    <p class="note">Toque em um card para ampliar. No card ampliado, toque para ver o verso.
      ${d.faixas.modo === "faixas" ? `Cores: bronze até ${d.faixas.prata - 1} · prata ${d.faixas.prata}–${d.faixas.ouro - 1} · ouro ${d.faixas.ouro}–${d.faixas.destaque - 1} · destaque ${d.faixas.destaque}+.`
        : `Card preto e dourado: destaque (nota geral ${d.faixas.destaque} ou mais).`}</p>
    <div class="cd-grade">${lista.map(c => `<div class="cd-item" onclick="abrirCard(${c.id})">${cardHTML(c, esc_).replace("onclick=\"this.classList.toggle('virado')\"", "")}</div>`).join("")}</div>`;
}

/* modo "cada um vê só o seu": o próprio card grande (toque para virar) e o craque da rodada */
function renderMeuCard(d, alvo) {
  const meu = d.cards.find(c => !c.soCraque);
  const escala = Math.min(1.15, (window.innerWidth - 40) / 300);
  const cr = meu && (d.craques || []).filter(x => x.jogador_id === meu.id).sort((a, b) => b.data.localeCompare(a.data))[0];
  alvo.innerHTML = `${craquesHTML(d, d.craquesUltima || [], window.innerWidth < 520 ? 0.9 : 0.85, "Craque da última rodada")}
    ${meu ? `<div class="card meu-card"><h3>🃏 Seu card</h3><p class="note">Toque no card para ver o verso.</p>
      <div class="meu-card-box" id="meu-card-box">${cardHTML(meu, escala)}</div>
      ${cr ? `<button class="btn ok peq cd-ver-cq" onclick="alternarCraque(this, ${meu.id}, ${cr.jogo_id}, ${escala}, document.getElementById('meu-card-box'))">⭐ Card de craque</button>` : ""}</div>`
      : `<div class="card"><p class="note">Você ainda não tem card. Os cards são dos fixos e dos convidados escolhidos pelo administrador.</p></div>`}`;
}
function abrirCard(id) {
  const c = CARDS.dados.cards.find(x => x.id === id);
  const escala = Math.min(1.25, (window.innerWidth - 40) / 300, (window.innerHeight - 110) / 430);
  const partes = c.partes ? `<div class="cd-partes">Nota geral ${c.overall ?? "–"} = votação ${c.partes.votacao ?? "–"}
    (atributos ${c.partes.atributos ?? "–"} · rodadas ${c.partes.rodadas ?? "–"} · inicial ${c.partes.inicial ?? "–"}) e números ${c.partes.numeros ?? "–"}
    ${c.votantesAtributos ? ` · ${c.votantesAtributos} avaliaram os atributos` : ""}<br><small>Só o administrador vê este detalhe.</small></div>` : "";
  // última vez que foi craque da rodada: botão para ver o card de craque (em vez de um selo por cima da foto)
  const cr = (CARDS.dados.craques || []).filter(x => x.jogador_id === id).sort((a, b) => b.data.localeCompare(a.data))[0];
  const m = document.createElement("div");
  m.className = "cd-modal";
  m.innerHTML = `<div class="cd-fundo" onclick="this.parentNode.remove()"></div><div class="cd-caixa"><div class="cd-vista">${cardHTML(c, escala)}</div>
    <div class="cd-acoes"><button class="btn sec peq cd-virar" onclick="this.closest('.cd-modal').querySelector('.cd').classList.toggle('virado')">↻ Virar</button>
    ${cr ? `<button class="btn ok peq cd-ver-cq" onclick="alternarCraque(this, ${id}, ${cr.jogo_id}, ${escala})">⭐ Card de craque</button>` : ""}
    <button class="btn sec peq" onclick="this.closest('.cd-modal').remove()">Fechar</button></div>
    ${cr ? `<div class="cd-acoes cd-env" hidden><button class="btn ok peq" onclick="compartilharCraque(${id}, ${cr.jogo_id})">📲 Enviar imagem</button></div>` : ""}${partes}</div>`;
  document.body.appendChild(m);
}
/* troca, no card ampliado, entre o card normal e o de craque da rodada */
function alternarCraque(bt, id, jogoId, escala, caixa) {
  const m = bt.closest(".cd-modal"), d = CARDS.dados;
  const vendoCraque = bt.dataset.cq === "1";
  const c = d.cards.find(x => x.id === id);
  const cr = (d.craques || []).find(x => x.jogador_id === id && x.jogo_id === jogoId);
  (caixa || m.querySelector(".cd-vista")).innerHTML = vendoCraque ? cardHTML(c, escala) : cardHTML(cardCraque(d, cr), escala);
  bt.dataset.cq = vendoCraque ? "0" : "1";
  bt.textContent = vendoCraque ? "⭐ Card de craque" : "🃏 Card normal";
  if (m) { m.querySelector(".cd-virar").hidden = !vendoCraque; m.querySelector(".cd-env").hidden = vendoCraque; }
}

/* ---------- craque da rodada ---------- */
function cardCraque(d, cr) {
  const c = d.cards.find(x => x.id === cr.jogador_id);
  return c ? { ...c, faixa: "craque", especial: cr } : null;
}
function craquesHTML(d, lista, escala, titulo) {
  const itens = lista.map(cr => ({ cr, c: cardCraque(d, cr) })).filter(x => x.c);
  if (!itens.length) return "";
  return `<div class="cq-bloco">${titulo ? `<h3>⭐ ${titulo} · ${dm(itens[0].cr.data)}</h3>` : ""}
    <div class="cq-cards">${itens.map(({ cr, c }) => `<div class="cq-item">${cardHTML(c, escala)}
      <button class="btn ok peq" onclick="compartilharCraque(${cr.jogador_id}, ${cr.jogo_id})">📲 Enviar imagem</button></div>`).join("")}</div></div>`;
}
async function mostrarCraqueJogo(det, jogoId) {
  const alvo = det.querySelector(".jogo-craque");
  if (alvo.dataset.ok) return;
  alvo.dataset.ok = 1;
  try {
    const d = await carregarCards();
    if (!d.cards) return;
    alvo.innerHTML = craquesHTML(d, (d.craques || []).filter(c => c.jogo_id === jogoId), window.innerWidth < 520 ? 0.8 : 0.7, "");
  } catch (e) {}
}

/* Imagem (PNG) do card do craque, desenhada no canvas para funcionar em qualquer celular */
const carregarImg = src => new Promise((ok, erro) => { const i = new Image(); i.onload = () => ok(i); i.onerror = erro; i.src = src; });
function retArred(g, x, y, w, h, r) {
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}
async function imagemCraque(c) {
  const cr = c.especial, azul = cr.time === "Azul", K = 3;
  const cv = document.createElement("canvas"); cv.width = 300 * K; cv.height = 430 * K;
  const g = cv.getContext("2d"); g.scale(K, K);
  const fonte = (peso, tam) => `${peso} ${tam}px system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif`;
  const espaco = v => { try { g.letterSpacing = v; } catch (e) {} };
  const ouro = "#f4cf63";
  retArred(g, 0, 0, 300, 430, 24); g.save(); g.clip();
  const gr = g.createLinearGradient(0, 0, 300, 430);
  (azul ? [[0, "#0c2a50"], [.22, "#2f6fb5"], [.38, "#b9d5f3"], [.5, "#3b78bd"], [.7, "#0e2f5a"], [.88, "#7fa9da"], [1, "#1a4a85"]]
        : [[0, "#06331a"], [.22, "#1f7a3a"], [.38, "#9fe0a8"], [.5, "#2a8f45"], [.7, "#07391d"], [.88, "#6cc27c"], [1, "#14592b"]]).forEach(([o, cor]) => gr.addColorStop(o, cor));
  g.fillStyle = gr; g.fillRect(0, 0, 300, 430);
  g.fillStyle = "rgba(255,255,255,.17)";
  for (let a = 0; a < 360; a += 18) {
    const r1 = a * Math.PI / 180, r2 = (a + 7) * Math.PI / 180;
    g.beginPath(); g.moveTo(150, 129); g.lineTo(150 + 700 * Math.cos(r1), 129 + 700 * Math.sin(r1)); g.lineTo(150 + 700 * Math.cos(r2), 129 + 700 * Math.sin(r2)); g.closePath(); g.fill();
  }
  retArred(g, 8, 8, 284, 414, 16); g.strokeStyle = "rgba(244,207,99,.75)"; g.lineWidth = 1.5; g.stroke();
  // foto
  g.save(); retArred(g, 43, 18, 214, 226, 16); g.clip();
  try {
    const im = await carregarImg(c.foto);
    const k = Math.max(214 / im.width, 226 / im.height), w = im.width * k, h = im.height * k;
    g.drawImage(im, 43 + (214 - w) / 2, 18 + (226 - h) / 2, w, h);
  } catch (e) {
    g.fillStyle = "rgba(255,255,255,.2)"; g.fillRect(43, 18, 214, 226);
    g.fillStyle = "rgba(255,255,255,.5)"; g.font = fonte(900, 72); g.textAlign = "center"; g.fillText(iniciais(c.nome), 150, 155);
  }
  g.restore();
  retArred(g, 41.5, 16.5, 217, 229, 17); g.strokeStyle = ouro; g.lineWidth = 3; g.stroke();
  // nota e posição
  retArred(g, 14, 18, 62, 80, 12); g.fillStyle = azul ? "rgba(10,30,60,.6)" : "rgba(6,40,20,.6)"; g.fill(); g.strokeStyle = ouro; g.lineWidth = 1.5; g.stroke();
  g.fillStyle = "#fff"; g.textAlign = "center"; g.font = fonte(900, 34); espaco("-1px"); g.fillText(n1c(cr.media), 45, 60);
  g.font = fonte(800, 11); espaco("1px"); g.fillStyle = ouro; g.fillText("NOTA", 45, 86); g.fillStyle = "#fff";
  // escudo
  try {
    const esc_ = await carregarImg("/escudo.png");
    g.beginPath(); g.arc(260, 44, 22, 0, Math.PI * 2); g.fillStyle = "#fff"; g.fill();
    g.save(); g.beginPath(); g.arc(260, 44, 20, 0, Math.PI * 2); g.clip(); g.drawImage(esc_, 240, 24, 40, 40); g.restore();
    g.beginPath(); g.arc(260, 44, 22, 0, Math.PI * 2); g.strokeStyle = ouro; g.lineWidth = 2; g.stroke();
  } catch (e) {}
  // selo
  const selo = `★ CRAQUE DA RODADA · ${dm(cr.data)} ★`;
  g.font = fonte(900, 9.5); espaco("1.5px");
  const sw = g.measureText(selo).width + 22;
  const sg = g.createLinearGradient(150 - sw / 2, 0, 150 + sw / 2, 0); sg.addColorStop(0, "#e9bf4b"); sg.addColorStop(.5, "#fff0b8"); sg.addColorStop(1, "#e9bf4b");
  retArred(g, 150 - sw / 2, 236, sw, 18, 9); g.fillStyle = sg; g.fill();
  g.fillStyle = "#2b1d05"; g.fillText(selo, 150, 248.5);
  // nome, linha da rodada
  const ln = linhasNome(c.nome);
  g.fillStyle = "#fff"; espaco("1px");
  if (ln.length === 2) { g.font = fonte(900, 19); g.fillText(ln[0].toUpperCase(), 150, 272); g.fillText(ln[1].toUpperCase(), 150, 292); }
  else { g.font = fonte(900, c.nome.length > 11 ? 22 : 27); g.fillText(c.nome.toUpperCase(), 150, 284); }
  espaco(".5px"); g.font = fonte(700, 11); g.fillStyle = "rgba(255,255,255,.85)";
  g.fillText([cr.goleiro ? "GOLEIRO" : (c.pos1 || "").toUpperCase(), cr.time.toUpperCase()].filter(Boolean).join(" · "), 150, ln.length === 2 ? 308 : 304);
  // quadros do jogo
  const qs = quadrosCraque(cr), ws = [62, 86, 62], gap = 7, y0 = 320, hq = 52;
  let x = 150 - (ws.reduce((a, b) => a + b) + gap * 2) / 2;
  qs.forEach(([v, t], i) => {
    retArred(g, x, y0, ws[i], hq, 10); g.fillStyle = azul ? "rgba(8,24,48,.55)" : "rgba(5,32,16,.55)"; g.fill();
    g.strokeStyle = "rgba(244,207,99,.55)"; g.lineWidth = 1; g.stroke();
    g.textAlign = "center"; g.fillStyle = "#fff"; g.font = fonte(900, 21); espaco("0px"); g.fillText(String(v), x + ws[i] / 2, y0 + 26);
    g.fillStyle = ouro; g.font = fonte(800, t.length > 11 ? 7.5 : 8.5); espaco(".8px"); g.fillText(t, x + ws[i] / 2, y0 + 42);
    x += ws[i] + gap;
  });
  g.textAlign = "center"; g.font = fonte(800, 10); espaco("2px"); g.fillStyle = "rgba(255,255,255,.6)";
  g.fillText(`MVMF · RODADA ${cr.data.split("-").reverse().join("/")}`, 150, 412);
  g.restore();
  retArred(g, 1.5, 1.5, 297, 427, 23); g.strokeStyle = ouro; g.lineWidth = 3; g.stroke();
  return new Promise(ok => cv.toBlob(ok, "image/png"));
}
async function compartilharCraque(jogadorId, jogoId) {
  const d = await carregarCards();
  const cr = (d.craques || []).find(x => x.jogador_id === jogadorId && x.jogo_id === jogoId);
  const c = cr && cardCraque(d, cr);
  if (!c) return;
  const blob = await imagemCraque(c);
  const nomeArq = `craque-da-rodada-${cr.data}-${c.nome.toLowerCase().normalize("NFD").replace(/[^a-z0-9]+/g, "-")}.png`;
  const arq = new File([blob], nomeArq, { type: "image/png" });
  const texto = `⭐ Craque da rodada de ${dm(cr.data)}: ${c.nome} (nota ${n1c(cr.media)})`;
  try {
    if (navigator.canShare && navigator.canShare({ files: [arq] })) { await navigator.share({ files: [arq], text: texto }); return; }
  } catch (e) { if (e.name === "AbortError") return; }
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = nomeArq; document.body.appendChild(a); a.click(); a.remove();
}
