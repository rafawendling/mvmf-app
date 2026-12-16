/* Times do dia em campo: formação 1-3-2-1 (goleiro, defesa + 2 alas, 2 meias, 1 atacante), sempre 7 em campo,
   banco na lateral; formação alternativa quando as posições não fecham. Tela por time e imagem (PNG) com os dois times. */
const TIPO_POS = { "Defesa": "DEF", "Ala": "ALA", "Meio defensivo": "MEIO", "Meio ofensivo": "MEIO", "Atacante": "ATA" };
/* linhas da defesa para o ataque; a primeira é a padrão */
const FORMACOES = [
  ["1-3-2-1", [["ALA", "DEF", "ALA"], ["MEIO", "MEIO"], ["ATA"]]],
  ["1-2-3-1", [["DEF", "DEF"], ["MEIO", "MEIO", "MEIO"], ["ATA"]]],
  ["1-3-1-2", [["ALA", "DEF", "ALA"], ["MEIO"], ["ATA", "ATA"]]],
  ["1-2-2-2", [["DEF", "DEF"], ["MEIO", "MEIO"], ["ATA", "ATA"]]],
  ["1-4-1-1", [["ALA", "DEF", "DEF", "ALA"], ["MEIO"], ["ATA"]]],
  ["1-3-3", [["ALA", "DEF", "ALA"], ["MEIO", "MEIO", "ATA"]]],
];
/* custo de um jogador numa vaga: 0 posição principal, 1 secundária, 2 sem posição cadastrada, 3 fora de posição */
function custoVaga(j, tipo) {
  if (!j.pos1) return 2;
  if (TIPO_POS[j.pos1] === tipo) return 0;
  if (j.pos2 && TIPO_POS[j.pos2] === tipo) return 1;
  return 3;
}
/* melhor encaixe de até 6 jogadores nas vagas (busca completa: são poucos) */
function encaixar(jogs, vagas) {
  let melhor = { c: Infinity, a: null };
  const usado = new Array(jogs.length).fill(false), a = new Array(vagas.length).fill(-1);
  const faltam = Math.max(0, vagas.length - jogs.length);
  (function rec(v, c, vazias) {
    if (c >= melhor.c) return;
    if (v === vagas.length) { melhor = { c, a: [...a] }; return; }
    for (let i = 0; i < jogs.length; i++) if (!usado[i]) { usado[i] = true; a[v] = i; rec(v + 1, c + custoVaga(jogs[i], vagas[v]), vazias); usado[i] = false; }
    if (vazias < faltam) { a[v] = -1; rec(v + 1, c + 3, vazias + 1); }
  })(0, 0, 0);
  return melhor;
}
/* escolhe a formação: 1-3-2-1 se todos couberem sem ninguém fora de posição; senão a de menor custo */
function montarFormacao(linha) {
  const res = FORMACOES.map(([nome, linhas], i) => {
    const vagas = linhas.flat(), e = encaixar(linha, vagas);
    const foraPos = e.a.some((ji, k) => ji >= 0 && custoVaga(linha[ji], vagas[k]) === 3);
    return { nome, linhas, vagas, ...e, foraPos, i };
  });
  const padrao = res[0];
  const esc_ = !padrao.foraPos ? padrao : res.slice().sort((x, y) => x.c - y.c || x.i - y.i)[0];
  const emCampo = new Set(esc_.a.filter(i => i >= 0));
  let k = 0;
  const filas = esc_.linhas.map(l => l.map(tipo => ({ tipo, j: esc_.a[k] >= 0 ? linha[esc_.a[k++]] : (k++, null) })));
  return { nome: esc_.nome, filas, sobra: linha.filter((_, i) => !emCampo.has(i)) };
}
/* dados de um time no jogo escalado: goleiro, 6 de linha em campo, banco */
function timeEmCampo(jogo, t) {
  const J = Object.fromEntries(DADOS.jogadores.map(j => [j.id, j]));
  const ps = DADOS.participacoes.filter(p => p.jogo_id === jogo.id && p.time === t);
  const pess = p => { const j = J[p.jogador_id] || {}; return { id: j.id, nome: j.nome || "?", pos1: j.pos_principal, pos2: j.pos_secundaria,
    foto: j.foto || null, conv: j.tipo === "Convidado", camisa: p.camisa ?? "", capitao: !!p.capitao }; };
  const gk = ps.filter(p => p.goleiro).map(pess);
  const tit = ps.filter(p => !p.goleiro && p.titular !== 0).map(pess), res = ps.filter(p => !p.goleiro && p.titular === 0).map(pess);
  const f = montarFormacao(tit);
  return { time: t, gol: gk[0] || null, formacao: f.nome, filas: f.filas, banco: [...gk.slice(1), ...f.sobra, ...res] };
}
/* posições (em %) — um time no campo inteiro (atacando para cima) ou os dois no mesmo campo */
function pontosTime(T, modo) {
  const ys = { 1: [50], 2: [58, 26], 3: [61, 37, 14] }[T.filas.length] || [61, 37, 14];
  const xs = n => ({ 1: [50], 2: [30, 70], 3: [16, 50, 84], 4: [12, 37, 63, 88] }[n]);
  const pts = [{ p: T.gol, x: 50, y: 88 }];
  T.filas.forEach((f, r) => f.forEach((v, i) => pts.push({ p: v.j, x: xs(f.length)[i], y: ys[r] + (f.length === 3 && i === 1 && r === 0 ? 5 : 0) })));
  if (modo === "um") return pts;
  // os dois: metade de baixo (Azul) ou de cima (Verde, espelhado)
  return pts.map(o => { const y = 50 + o.y * 0.47; return { ...o, y: T.time === "Verde" ? 100 - y : y }; });
}
const COR_TIME = { Azul: "#2f6fb5", Verde: "#3f8f3a" };
const iniciaisCampo = n => n.split(" ").slice(0, 2).map(s => s[0]).join("").toUpperCase();
function jogadorCampoHTML(p, cor, x, y) {
  if (!p) return `<div class="cp-pl vazio" style="left:${x}%;top:${y}%"><div class="av">?</div></div>`;
  return `<div class="cp-pl" style="--c:${cor};${x != null ? `left:${x}%;top:${y}%` : ""}">
    <div class="av" ${p.foto ? `style="background-image:url('${esc(p.foto)}')"` : ""}>${p.foto ? "" : esc(iniciaisCampo(p.nome))}</div>
    <div class="nm ${p.conv ? "conv" : ""}">${p.camisa !== "" ? `<i>${esc(String(p.camisa))}</i>` : ""}${esc(p.nome)}${p.capitao ? `<b class="c">C</b>` : ""}</div></div>`;
}
const linhasCampo = dois => dois
  ? `<div class="ln" style="inset:2% 3%"></div><div class="ln" style="left:3%;right:3%;top:50%;height:0;border-width:2px 0 0"></div>
     <div class="ln circ" style="left:50%;top:50%"></div><div class="ln" style="left:25%;right:25%;top:2%;height:11%;border-top:0"></div><div class="ln" style="left:25%;right:25%;bottom:2%;height:11%;border-bottom:0"></div>`
  : `<div class="ln" style="inset:2% 3%"></div><div class="ln meia" style="left:50%;top:2%"></div>
     <div class="ln" style="left:22%;right:22%;bottom:2%;height:15%;border-bottom:0"></div><div class="ln" style="left:36%;right:36%;bottom:2%;height:6%;border-bottom:0"></div>`;
const CP = { time: "Azul" };
function campoTimeHTML(T) {
  const cor = COR_TIME[T.time];
  return `<div class="cp-arte ${T.time === "Verde" ? "vd" : ""}"><div class="cp-hd"><img src="/escudo.png" alt=""><div><b>ESCALAÇÃO ${T.time.toUpperCase()}</b></div><span>${T.formacao}</span></div>
    <div class="cp-wrap"><div class="cp-campo">${linhasCampo(false)}${pontosTime(T, "um").map(o => jogadorCampoHTML(o.p, cor, o.x, o.y)).join("")}</div>
      <div class="cp-banco"><div class="t">BANCO</div>${T.banco.map(p => jogadorCampoHTML(p, cor)).join("") || `<small>—</small>`}</div></div></div>`;
}
function renderCampoDia(jogo) {
  const A = timeEmCampo(jogo, "Azul"), V = timeEmCampo(jogo, "Verde"), T = CP.time === "Verde" ? V : A;
  return `<div class="cp-tabs"><button class="${CP.time === "Azul" ? "on az" : ""}" onclick="CP.time='Azul';renderTimesDoDia()">🔵 Azul</button>
      <button class="${CP.time === "Verde" ? "on vd" : ""}" onclick="CP.time='Verde';renderTimesDoDia()">🟢 Verde</button></div>
    ${campoTimeHTML(T)}
    <div class="cp-bts"><button class="btn" onclick="compartilharCampo('dois', this)">📤 Imagem dos dois times</button>
      <button class="btn sec" onclick="compartilharCampo('${T.time}', this)">Imagem do ${T.time}</button></div>`;
}

/* ---------------- imagem (canvas) ---------------- */
async function imagemCampo(jogo, qual) {
  const times = qual === "dois" ? [timeEmCampo(jogo, "Azul"), timeEmCampo(jogo, "Verde")] : [timeEmCampo(jogo, qual)];
  const dois = times.length === 2, K = 3, W = 400, CW = 300, CH = dois ? 620 : 480, BX = dois ? 12 : 22 + CW + 8, FX = dois ? 84 : 14, TOP = 70;
  const H = TOP + CH + (dois ? 46 : 24);
  const cv = document.createElement("canvas"); cv.width = W * K; cv.height = H * K;
  const c = cv.getContext("2d"); c.scale(K, K);
  const fonte = (p, t) => `${p} ${t}px system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif`;
  const gr = c.createLinearGradient(0, 0, W, H); gr.addColorStop(0, "#16325c"); gr.addColorStop(1, "#0f2140");
  c.fillStyle = gr; c.fillRect(0, 0, W, H);
  // cabeçalho
  try { const e = await carregarImg("/escudo.png"); c.save(); c.beginPath(); c.arc(32, 34, 20, 0, 7); c.fillStyle = "#fff"; c.fill(); c.clip(); c.drawImage(e, 12, 14, 40, 40); c.restore(); } catch (e) {}
  const [y, m, d] = jogo.data.split("-");
  c.fillStyle = "#fff"; c.textAlign = "left"; c.font = fonte(900, 18);
  c.fillText(dois ? "AZUL × VERDE" : `ESCALAÇÃO ${qual.toUpperCase()}`, 62, 32);
  c.fillStyle = "rgba(255,255,255,.7)"; c.font = fonte(700, 10.5); c.fillText(`MENOS VELOZES MAIS FURIOSOS · ${d}/${m}/${y}`, 62, 49);
  if (!dois) { c.textAlign = "right"; c.fillStyle = "#f4cf63"; c.font = fonte(900, 18); c.fillText(times[0].formacao, W - 14, 40); }
  // campo
  const fw = dois ? W - FX - 12 : CW + 8;
  const r = (x, y, w, h, rr) => { c.beginPath(); c.roundRect ? c.roundRect(x, y, w, h, rr) : c.rect(x, y, w, h); };
  r(FX, TOP, fw, CH, 8); c.save(); c.clip();
  for (let i = 0; i < 12; i++) { c.fillStyle = i % 2 ? "#4aa844" : "#3f9a3a"; c.fillRect(FX, TOP + i * CH / 12, fw, CH / 12 + 1); }
  c.strokeStyle = "rgba(255,255,255,.75)"; c.lineWidth = 2;
  const px = v => FX + fw * v / 100, py = v => TOP + CH * v / 100;
  c.strokeRect(px(3), py(2), px(97) - px(3), py(98) - py(2));
  if (dois) {
    c.beginPath(); c.moveTo(px(3), py(50)); c.lineTo(px(97), py(50)); c.stroke();
    c.beginPath(); c.arc(px(50), py(50), 34, 0, 7); c.stroke();
    c.strokeRect(px(25), py(2), px(75) - px(25), py(13) - py(2)); c.strokeRect(px(25), py(87), px(75) - px(25), py(98) - py(87));
  } else {
    c.beginPath(); c.arc(px(50), py(2), 44, 0, Math.PI); c.stroke();
    c.strokeRect(px(22), py(83), px(78) - px(22), py(98) - py(83)); c.strokeRect(px(36), py(92), px(64) - px(36), py(98) - py(92));
  }
  c.restore();
  // fotos
  const fotos = {};
  await Promise.all(times.flatMap(T => [T.gol, ...T.filas.flat().map(v => v.j), ...T.banco]).filter(p => p && p.foto)
    .map(async p => { try { fotos[p.id] = await carregarImg(p.foto); } catch (e) {} }));
  const jogador = (p, cor, x, yy, R) => {
    c.save(); c.shadowColor = "rgba(0,0,0,.35)"; c.shadowBlur = 5; c.shadowOffsetY = 2;
    c.beginPath(); c.arc(x, yy, R, 0, 7); c.fillStyle = p ? cor : "rgba(255,255,255,.25)"; c.fill(); c.restore();
    if (p && fotos[p.id]) { const im = fotos[p.id], k = Math.max(2 * R / im.width, 2 * R / im.height);
      c.save(); c.beginPath(); c.arc(x, yy, R, 0, 7); c.clip(); c.drawImage(im, x - im.width * k / 2, yy - im.height * k / 2, im.width * k, im.height * k); c.restore(); }
    else { c.fillStyle = "#fff"; c.textAlign = "center"; c.font = fonte(900, R * 0.8); c.fillText(p ? iniciaisCampo(p.nome) : "?", x, yy + R * 0.28); }
    c.beginPath(); c.arc(x, yy, R, 0, 7); c.strokeStyle = "#fff"; c.lineWidth = 2; c.stroke();
    if (!p) return;
    // etiqueta com número e nome
    const tam = R > 16 ? 9.5 : 8; c.font = fonte(900, tam);
    const nome = p.nome.toUpperCase(), num = p.camisa !== "" ? String(p.camisa) : "";
    const wn = num ? c.measureText(num).width + 8 : 0, wt = c.measureText(nome).width + 8, lw = wn + wt, lx = x - lw / 2, ly = yy + R - 3;
    c.fillStyle = "#fff"; r(lx, ly, lw, tam + 6, 4); c.fill();
    if (num) { c.fillStyle = cor; r(lx, ly, wn, tam + 6, 4); c.fill(); c.fillStyle = "#fff"; c.textAlign = "center"; c.fillText(num, lx + wn / 2, ly + tam + 1.5); }
    c.fillStyle = p.conv ? "#c0661e" : "#1d2026"; c.textAlign = "left"; c.fillText(nome, lx + wn + 4, ly + tam + 1.5);
    if (p.capitao) { c.beginPath(); c.arc(lx + lw, ly, 7, 0, 7); c.fillStyle = "#f4cf63"; c.fill(); c.fillStyle = "#1d2026"; c.textAlign = "center"; c.font = fonte(900, 8.5); c.fillText("C", lx + lw, ly + 3); }
  };
  for (const T of times) for (const o of pontosTime(T, dois ? "dois" : "um")) jogador(o.p, COR_TIME[T.time], px(o.x), py(o.y), dois ? 17 : 21);
  // banco na lateral
  const banco = (T, y0, alto) => {
    const lista = T.banco; c.fillStyle = "rgba(255,255,255,.08)"; r(BX, y0, 64, alto, 8); c.fill();
    c.fillStyle = "rgba(255,255,255,.75)"; c.textAlign = "center"; c.font = fonte(900, 8.5); c.fillText("BANCO", BX + 32, y0 + 14);
    lista.slice(0, Math.floor((alto - 20) / 50)).forEach((p, i) => jogador(p, COR_TIME[T.time], BX + 32, y0 + 38 + i * 50, 13));
  };
  if (dois) { banco(times[1], TOP, CH / 2 - 4); banco(times[0], TOP + CH / 2 + 4, CH / 2 - 4);
    c.fillStyle = "rgba(255,255,255,.85)"; c.textAlign = "center"; c.font = fonte(800, 11);
    c.fillText(`🟢 VERDE ${times[1].formacao}  ·  🔵 AZUL ${times[0].formacao}`, W / 2, TOP + CH + 26);
  } else banco(times[0], TOP, CH);
  return new Promise(ok => cv.toBlob(ok, "image/png"));
}
async function compartilharCampo(qual, bt) {
  const jogo = DADOS.jogos.filter(j => j.status === "escalado").sort((a, b) => b.data.localeCompare(a.data))[0]; if (!jogo) return;
  const rot = bt.textContent; bt.disabled = true; bt.textContent = "Gerando…";
  try {
    const blob = await imagemCampo(jogo, qual);
    await compartilharArquivo(blob, `times-${jogo.data}${qual === "dois" ? "" : "-" + qual.toLowerCase()}.png`, `⚽ Times de ${jogo.data.split("-").reverse().join("/")}`);
  } finally { bt.disabled = false; bt.textContent = rot; }
}
