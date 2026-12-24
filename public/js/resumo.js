/* Previsão do tempo do próximo jogo, botão do calendário e imagem "Resumo da rodada" */
const PV = { d: null };
async function carregarPrevisao() {
  if (!EU) { PV.d = null; return; }
  try { PV.d = await API("GET", "/api/previsao"); } catch (e) { PV.d = null; }
}
/* quadro da previsão (usado na presença e em Times do dia); data = dia do jogo mostrado na tela */
function blocoPrevisao(data) {
  const d = PV.d; if (!d || !d.modulo && !d.agenda) return "";
  const p = d.modulo ? d.previsao : null;
  const mesmo = !data || !p || p.data === data;
  const clima = p && !p.cedo && !p.erro && mesmo ? `<div class="pv"><span class="pv-i">${p.icone}</span><div><b>${p.temp}°</b>
      <span>${esc(p.texto)} · chuva ${p.chuva}% · vento ${p.vento} km/h</span><small>previsão para o horário do jogo${d.local ? " · " + esc(d.local.split(",")[0]) : ""}</small></div></div>`
    : p && p.cedo && mesmo ? `<p class="note">🌤️ A previsão do tempo aparece a partir de ${d.previsao_dias || "alguns"} dias antes do jogo.</p>` : "";
  const cal = d.agenda ? `<a class="btn sec pv-cal" href="/api/agenda.ics">📅 Adicionar ao calendário</a>` : "";
  return clima || cal ? `<div class="card pv-card">${clima}${cal}</div>` : "";
}

/* ---------------------------------------------------------------- resumo da rodada (PNG) */
async function compartilharArquivo(blob, nomeArq, texto) {
  const arq = new File([blob], nomeArq, { type: "image/png" });
  try { if (navigator.canShare && navigator.canShare({ files: [arq] })) { await navigator.share({ files: [arq], text: texto }); return; } }
  catch (e) { if (e.name === "AbortError") return; }
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = nomeArq; document.body.appendChild(a); a.click(); a.remove();
}
function dadosResumo(serial) {
  const g = SA.jogos.find(x => x.d === serial); if (!g) return null;
  const ano = g.iso.slice(0, 4);
  const ate = SA.jogos.filter(x => x.iso.startsWith(ano) && x.d <= g.d);
  const gols = {};
  for (const x of ate) for (const l of x.linhas) if (l.nome && l.gols) gols[l.nome] = (gols[l.nome] || 0) + l.gols;
  const art = Object.entries(gols).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 5);
  const vA = ate.filter(x => x.venc === "Azul").length, vV = ate.filter(x => x.venc === "Verde").length;
  const marc = t => g.linhas.filter(l => l.time === t && l.gols && l.nome).sort((a, b) => b.gols - a.gols).map(l => l.nome + (l.gols > 1 ? " " + l.gols : ""));
  return { g, ano, art, vA, vV, emp: ate.length - vA - vV, marcA: marc("Azul"), marcV: marc("Verde") };
}
async function imagemResumo(R, comFoto = false) {
  const { g } = R, K = 3, W = 360, H = 560;
  const cv = document.createElement("canvas"); cv.width = W * K; cv.height = H * K;
  const c = cv.getContext("2d"); c.scale(K, K);
  const fonte = (peso, tam) => `${peso} ${tam}px system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif`;
  const espaco = v => { try { c.letterSpacing = v; } catch (e) {} };
  const ouro = "#f4cf63";
  retArred(c, 0, 0, W, H, 22); c.save(); c.clip();
  c.fillStyle = "#1d2026"; c.fillRect(0, 0, W, H);
  c.fillStyle = "#2f6fb5"; c.fillRect(0, H - 6, W / 2, 6); c.fillStyle = "#3f8f3a"; c.fillRect(W / 2, H - 6, W / 2, 6);
  // cabeçalho
  try { const e = await carregarImg("/escudo.png"); c.beginPath(); c.arc(38, 38, 20, 0, 7); c.fillStyle = "#fff"; c.fill();
    c.save(); c.beginPath(); c.arc(38, 38, 19, 0, 7); c.clip(); c.drawImage(e, 19, 19, 38, 38); c.restore(); } catch (e) {}
  const dia = g.date.toLocaleDateString("pt-BR", { timeZone: "UTC", weekday: "long" });
  c.fillStyle = "#fff"; c.textAlign = "left"; c.font = fonte(900, 15); espaco("2px"); c.fillText("RESUMO DA RODADA", 68, 34);
  c.fillStyle = "#aab1bd"; c.font = fonte(600, 11); espaco("1.5px"); c.fillText(`${dia.toUpperCase()} · ${fmtData(g.date)}`, 68, 51);
  // placar
  const y = 74;
  retArred(c, 18, y, W - 36, 104, 16); c.save(); c.clip();
  c.fillStyle = "#2f6fb5"; c.fillRect(18, y, (W - 36) / 2, 104); c.fillStyle = "#3f8f3a"; c.fillRect(W / 2, y, (W - 36) / 2, 104); c.restore();
  c.textAlign = "center"; c.fillStyle = "rgba(255,255,255,.85)"; c.font = fonte(800, 11); espaco("2.5px");
  c.fillText("AZUL", W / 4 + 9, y + 24); c.fillText("VERDE", W * 3 / 4 - 9, y + 24);
  c.fillStyle = "#fff"; c.font = fonte(900, 54); espaco("-2px"); c.fillText(g.gA, W / 4 + 9, y + 82); c.fillText(g.gV, W * 3 / 4 - 9, y + 82);
  // marcadores
  const quebra = (txt, x, y0, larg, alin) => {
    c.textAlign = alin; const pal = txt.split(" · "); let l = "", yy = y0;
    for (const p of pal) { const t = l ? l + " · " + p : p; if (c.measureText(t).width > larg && l) { c.fillText(l, x, yy); yy += 14; l = p; } else l = t; }
    if (l) c.fillText(l, x, yy); return yy;
  };
  c.fillStyle = "#d5d9e0"; c.font = fonte(500, 11); espaco("0px");
  const y1 = quebra(R.marcA.length ? "⚽ " + R.marcA.join(" · ") : "", 20, y + 124, W / 2 - 26, "left");
  const y2 = quebra(R.marcV.length ? "⚽ " + R.marcV.join(" · ") : "", W - 20, y + 124, W / 2 - 26, "right");
  // destaques
  let yd = Math.max(y1, y2) + 16;
  const dq = [];
  if (g.craques.length) dq.push(["⭐", g.craques.map(x => x.nome).join(" e "), `CRAQUE · ${n1c(g.craques[0].media)}`]);
  if (destaquesLigados() && g.artilheiros.length) dq.push(["⚽", g.artilheiros.map(x => x.nome).join(" e "), `ARTILHEIRO · ${g.artilheiros[0].gols}`]);
  if (destaquesLigados() && g.paredoes.length) dq.push(["🧤", g.paredoes.map(x => x.nome).join(" e "), `PAREDÃO · ${n1c(g.paredoes[0].media)}`]);
  if (dq.length) {
    const gap = 8, lw = (W - 36 - gap * (dq.length - 1)) / dq.length;
    dq.forEach(([ic, nome, rot], i) => {
      const x = 18 + i * (lw + gap);
      retArred(c, x, yd, lw, 74, 12); c.fillStyle = "rgba(244,207,99,.08)"; c.fill(); c.strokeStyle = "rgba(244,207,99,.6)"; c.lineWidth = 1; c.stroke();
      c.textAlign = "center"; c.fillStyle = "#fff"; c.font = fonte(400, 20); c.fillText(ic, x + lw / 2, yd + 26);
      c.fillStyle = "#fff"; let tam = 13; c.font = fonte(800, tam); while (c.measureText(nome).width > lw - 10 && tam > 8) c.font = fonte(800, --tam);
      c.fillText(nome, x + lw / 2, yd + 47);
      c.fillStyle = ouro; c.font = fonte(800, 8.5); espaco("1px"); c.fillText(rot, x + lw / 2, yd + 63); espaco("0px");
    });
    yd += 74 + 14;
  }
  // artilharia do ano
  const caixa = (titulo, linhas) => {
    const h = 30 + linhas.length * 20 + 6;
    retArred(c, 18, yd, W - 36, h, 12); c.fillStyle = "#2a2e36"; c.fill();
    c.textAlign = "left"; c.fillStyle = ouro; c.font = fonte(800, 10); espaco("2px"); c.fillText(titulo, 32, yd + 22); espaco("0px");
    linhas.forEach(([a, b], i) => { c.fillStyle = "#e7eaef"; c.font = fonte(500, 12.5); c.textAlign = "left"; c.fillText(a, 32, yd + 44 + i * 20);
      c.textAlign = "right"; c.font = fonte(800, 12.5); c.fillText(b, W - 32, yd + 44 + i * 20); });
    yd += h + 10;
  };
  if (R.art.length) caixa(`ARTILHARIA ${R.ano}`, R.art.map(([n, v], i) => [`${i + 1}. ${n}`, String(v)]));
  caixa("NA TEMPORADA", [["Azul × Verde", `${R.vA} × ${R.vV} · ${R.emp} empate${R.emp === 1 ? "" : "s"}`]]);
  c.textAlign = "center"; c.fillStyle = "rgba(255,255,255,.45)"; c.font = fonte(700, 9.5); espaco("2px");
  c.fillText("MENOS VELOZES MAIS FURIOSOS", W / 2, H - 18);
  c.restore();
  // recorta a altura que sobrou; com a foto do jogo, ela vai em cima (recorte "cover")
  const alt = Math.min(H, Math.max(yd + 34, 380));
  let foto = null;
  if (comFoto) { const f = fotoDoJogo(g.id); if (f) try { foto = await carregarImg(f.url); } catch (e) { foto = null; } }
  const FH = foto ? Math.round(Math.min(300, Math.max(200, W * foto.height / foto.width))) : 0;
  const out = document.createElement("canvas"); out.width = W * K; out.height = (alt + FH) * K;
  const o = out.getContext("2d");
  if (foto) {
    o.save(); o.scale(K, K); retArred(o, 0, 0, W, alt + FH, 22); o.clip();
    o.fillStyle = "#1d2026"; o.fillRect(0, 0, W, alt + FH);
    const k = Math.max(W / foto.width, FH / foto.height), fw = foto.width * k, fh = foto.height * k;
    o.drawImage(foto, (W - fw) / 2, (FH - fh) / 2, fw, fh);
    const gr = o.createLinearGradient(0, FH - 50, 0, FH); gr.addColorStop(0, "rgba(29,32,38,0)"); gr.addColorStop(1, "#1d2026");
    o.fillStyle = gr; o.fillRect(0, FH - 50, W, 50);
    o.restore();
    o.drawImage(cv, 0, 0, W * K, alt * K, 0, FH * K, W * K, alt * K);
  } else o.drawImage(cv, 0, 0);
  o.scale(K, K); o.translate(0, FH); o.fillStyle = "#1d2026"; o.fillRect(0, alt - 30, W, 30);
  o.fillStyle = "#2f6fb5"; o.fillRect(0, alt - 5, W / 2, 5); o.fillStyle = "#3f8f3a"; o.fillRect(W / 2, alt - 5, W / 2, 5);
  o.textAlign = "center"; o.fillStyle = "rgba(255,255,255,.45)"; o.font = fonte(700, 9.5); try { o.letterSpacing = "2px"; } catch (e) {}
  o.fillText("MENOS VELOZES MAIS FURIOSOS", W / 2, alt - 13);
  return new Promise(ok => out.toBlob(ok, "image/png"));
}
async function compartilharResumo(serial, bt, comFoto = false) {
  const R = dadosResumo(serial); if (!R) return;
  const rot = bt ? bt.textContent : "";
  if (bt) { bt.disabled = true; bt.textContent = "Gerando…"; }
  try {
    const blob = await imagemResumo(R, comFoto);
    await compartilharArquivo(blob, `resumo-da-rodada-${R.g.iso}.png`, `⚽ Resumo da rodada de ${fmtData(R.g.date)}: Azul ${R.g.gA} × ${R.g.gV} Verde`);
  } finally { if (bt) { bt.disabled = false; bt.textContent = rot; } }
}
