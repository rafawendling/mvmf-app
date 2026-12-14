/* Placar ao vivo: quem organiza marca gols (e, se ligado, assistências e defesas difíceis) na hora; os outros acompanham */
const PLV = { d: null, data: null, base: 0, rel: null, poll: null, sheet: null, segura: null };
const placarLigado = () => Number(DADOS?.config?.modulo_placar ?? 1) === 1;
const podeMarcar = () => temPerm("placar_vivo", "lancar_jogos");
/* jogo com times publicados (o mais recente) */
const jogoEscalado = () => (DADOS?.jogos || []).filter(j => j.status === "escalado").sort((a, b) => b.data.localeCompare(a.data))[0];
function botaoPlacar() {
  if (!placarLigado() || !DADOS) return null;
  const esc = jogoEscalado(), vivo = DADOS.ao_vivo;
  if (podeMarcar() && esc) return { t: vivo ? "🔴 Placar ao vivo" : "⏱️ Placar ao vivo", s: vivo ? "Jogo em andamento · marcar lances" : `Marcar os gols do jogo de ${dm(esc.data)}`, cls: vivo ? "vivo largo" : "" };
  if (vivo && temPerm("estatisticas")) return { t: "🔴 Ao vivo", s: "Acompanhe o placar do jogo", cls: "vivo largo" };
  return null;
}
const mmss = s => String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0");
const segAgora = () => PLV.d?.jogo ? PLV.d.jogo.segundos + (PLV.d.jogo.rodando ? Math.floor((Date.now() - PLV.base) / 1000) : 0) : 0;

async function renderPlacar() {
  clearInterval(PLV.rel); clearInterval(PLV.poll);
  const el = $("#placar");
  const esc = jogoEscalado();
  PLV.data = podeMarcar() && esc ? esc.data : null;
  el.innerHTML = `<p class="note">Carregando…</p>`;
  await atualizarPlacar();
  PLV.rel = setInterval(() => { const t = $("#pl-tempo"); if (t) t.textContent = mmss(segAgora()); if (!$("#placar")?.isConnected || !$("#t-placar").classList.contains("on")) pararPlacar(); }, 1000);
  PLV.poll = setInterval(() => { if (!PLV.sheet && document.visibilityState === "visible") atualizarPlacar(); }, PLV.data ? 6000 : 10000);
}
function pararPlacar() { clearInterval(PLV.rel); clearInterval(PLV.poll); }
async function atualizarPlacar(resp) {
  try {
    PLV.d = resp || await API("GET", PLV.data ? "/api/admin/placar/" + PLV.data : "/api/placar");
    PLV.base = Date.now();
  } catch (e) { $("#placar").innerHTML = `<div class="msg err">${esc(e.message)}</div>`; return; }
  desenharPlacar();
}
function desenharPlacar() {
  const D = PLV.d, el = $("#placar");
  if (!D.jogo) { el.innerHTML = `<div class="card"><p class="note">Nenhum jogo em andamento agora.</p></div>`; return; }
  const J = D.jogo, gestao = !!D.gestao && J.status === "escalado";
  const marcas = p => `${"⚽".repeat(Math.min(p.gols, 6))}${p.gols > 6 ? "×" + p.gols : ""}${p.gols_contra ? `<i class="gc">${p.gols_contra > 1 ? p.gols_contra + "×" : ""}GC</i>` : ""}${
    D.opcoes.assistencias ? "🅰️".repeat(Math.min(p.assistencias, 4)) : ""}${D.opcoes.defesas ? "🧤".repeat(Math.min(p.defesas, 4)) : ""}`;
  const lista = t => D.jogadores.filter(p => p.time === t).sort((a, b) => b.goleiro - a.goleiro || porPosicao(a, b)).map(p =>
    `<button class="pl-j ${p.goleiro ? "gl" : ""}" ${gestao ? `data-j="${p.id}"` : "disabled"}><span>${p.goleiro ? "🧤 " : ""}${esc(p.nome)}</span><span class="mc">${marcas(p)}</span></button>`).join("");
  const nome = id => D.jogadores.find(p => p.id === id)?.nome || "";
  const rotulo = { gol: "⚽ Gol", gol_contra: "↩️ Gol contra", assistencia: "🅰️ Assistência", defesa: "🧤 Defesa difícil" };
  const lances = [...D.lances].reverse().filter(l => l.tipo !== "assistencia").map(l => {
    const ast = D.lances.find(x => x.ref_id === l.id);
    return `<div class="pl-l"><span class="min">${l.minuto}'</span><span class="t ${l.time === "Azul" ? "az" : "vd"}"></span>
      <span>${rotulo[l.tipo]} · <b>${esc(l.nome)}</b>${l.tipo === "gol_contra" ? ` <i>(conta para o ${l.time === "Azul" ? "Verde" : "Azul"})</i>` : ""}${ast ? ` <i>assist. ${esc(ast.nome)}</i>` : ""}</span>
      ${gestao ? `<button class="x" onclick="plDesfazer(${l.id})" title="Desfazer">×</button>` : ""}</div>`;
  }).join("");
  const dica = !D.opcoes.assistencias && !D.opcoes.defesas ? "Toque no jogador para marcar gol. Segure para gol contra." : "Toque no jogador para marcar o lance.";
  el.innerHTML = `<div class="pl-topo"><div class="pl-t az"><span>AZUL</span><b>${J.azul}</b></div>
      <div class="pl-rel"><b id="pl-tempo">${mmss(segAgora())}</b>${gestao ? `<div><button onclick="plRelogio('${J.rodando ? "pausar" : "iniciar"}')">${J.rodando ? "⏸ Pausar" : J.segundos ? "▶ Continuar" : "▶ Iniciar"}</button>
        <button onclick="plRelogio('zerar')" title="Zerar o cronômetro">↺</button></div>` : `<small>${J.rodando ? "🔴 ao vivo" : "pausado"}</small>`}</div>
      <div class="pl-t vd"><span>VERDE</span><b>${J.verde}</b></div></div>
    <p class="note">${gestao ? dica : `Jogo de ${dm(J.data)}. Atualiza sozinho.`}</p>
    <div class="pl-times"><div class="card pl-col az"><h3>Azul</h3>${lista("Azul")}</div><div class="card pl-col vd"><h3>Verde</h3>${lista("Verde")}</div></div>
    <div class="card"><h3>Lances</h3>${lances || `<p class="note">Nenhum lance ainda.</p>`}</div>
    ${gestao ? `<div class="pl-bts"><button class="btn sec" onclick="plDesfazer()">↩ Desfazer último</button><button class="btn sec" onclick="plChegou()">➕ Jogador</button></div>
      <button class="btn ok pl-fim" onclick="plEncerrar()">🏁 Encerrar e lançar jogo</button>` : ""}
    <div id="pl-sheet"></div>`;
  if (gestao) el.querySelectorAll(".pl-j[data-j]").forEach(b => {
    const id = +b.dataset.j;
    b.addEventListener("pointerdown", () => { PLV.segura = setTimeout(() => { PLV.segura = "feito"; plLance("gol_contra", id); }, 650); });
    const sol = () => { if (PLV.segura !== "feito") clearTimeout(PLV.segura); };
    b.addEventListener("pointerup", sol); b.addEventListener("pointerleave", sol);
    b.addEventListener("click", () => { if (PLV.segura === "feito") { PLV.segura = null; return; } plToque(id); });
  });
}
function plSheet(html) {
  PLV.sheet = !!html;
  $("#pl-sheet").innerHTML = html ? `<div class="pl-fundo" onclick="plSheet('')"></div><div class="pl-sh">${html}</div>` : "";
}
function plToque(id) {
  const D = PLV.d, p = D.jogadores.find(x => x.id === id);
  if (!D.opcoes.assistencias && !D.opcoes.defesas) return plLance("gol", id);
  plSheet(`<small>${mmss(segAgora()).slice(0, 2)}' · ${p.time.toUpperCase()}</small><h3>${esc(p.nome)}</h3>
    <button class="btn pl-gol" onclick="plLance('gol', ${id})">⚽ Gol</button>
    <div class="pl-dois">${D.opcoes.assistencias ? `<button class="btn sec" onclick="plSoAssist(${id})">🅰️ Assistência</button>` : ""}
      ${D.opcoes.defesas ? `<button class="btn sec" onclick="plLance('defesa', ${id})">🧤 Defesa difícil</button>` : ""}
      <button class="btn sec rv" onclick="plLance('gol_contra', ${id})">↩️ Gol contra</button><button class="btn sec" onclick="plSheet('')">Cancelar</button></div>`);
}
/* assistência marcada antes: pergunta de quem foi o gol */
function plSoAssist(id) {
  const D = PLV.d, p = D.jogadores.find(x => x.id === id);
  const ultimoGol = [...D.lances].reverse().find(l => l.tipo === "gol" && l.time === p.time && !D.lances.some(x => x.ref_id === l.id));
  if (ultimoGol && ultimoGol.jogador_id !== id) return plLance("assistencia", id, ultimoGol.id);
  plLance("assistencia", id);
}
async function plLance(tipo, id, ref) {
  try {
    const r = await API("POST", `/api/admin/placar/${PLV.data}/lance`, { tipo, jogador_id: id, ref_id: ref || null });
    plSheet(""); await atualizarPlacar(r);
    if (navigator.vibrate) navigator.vibrate(tipo === "gol" ? 60 : 30);
    if (tipo === "gol" && r.opcoes.assistencias) {
      const p = r.jogadores.find(x => x.id === id), gol = r.lances[r.lances.length - 1];
      const colegas = r.jogadores.filter(x => x.time === p.time && x.id !== id).sort((a, b) => a.goleiro - b.goleiro || porPosicao(a, b));
      plSheet(`<small>GOL DE ${esc(p.nome.toUpperCase())}</small><h3>Quem deu a assistência?</h3>
        <div class="pl-col-sh">${colegas.map(c => `<button class="btn sec" onclick="plLance('assistencia', ${c.id}, ${gol.id})">${c.goleiro ? "🧤 " : ""}${esc(c.nome)}</button>`).join("")}</div>
        <button class="btn ok pl-gol" onclick="plSheet('')">Sem assistência</button>`);
    }
  } catch (e) { plSheet(""); alert(e.message); }
}
async function plDesfazer(id) {
  if (!id && !confirm("Desfazer o último lance?")) return;
  try { await atualizarPlacar(await API("DELETE", `/api/admin/placar/${PLV.data}/lance${id ? "/" + id : ""}`)); } catch (e) { alert(e.message); }
}
async function plRelogio(acao) {
  if (acao === "zerar" && !confirm("Zerar o cronômetro? Os lances continuam.")) return;
  try { await atualizarPlacar(await API("POST", `/api/admin/placar/${PLV.data}/relogio`, { acao })); } catch (e) { alert(e.message); }
}
function plChegou() {
  const em = new Set(PLV.d.jogadores.map(p => p.id));
  const fora = DADOS.jogadores.filter(j => j.ativo && !em.has(j.id)).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  plSheet(`<h3>Jogador que chegou depois</h3><label class="campo"><span>Quem</span><select id="pl-ch">${fora.map(j => `<option value="${j.id}">${esc(j.nome)}${j.tipo === "Convidado" ? " (convidado)" : ""}</option>`).join("")}</select></label>
    <div class="pl-dois"><button class="btn sec" onclick="plEntrar('Azul')">Entrar no Azul</button><button class="btn sec" onclick="plEntrar('Verde')">Entrar no Verde</button></div>
    <button class="btn sec pl-gol" onclick="plSheet('')">Cancelar</button>`);
}
async function plEntrar(time) {
  try { const r = await API("POST", `/api/admin/placar/${PLV.data}/jogador`, { jogador_id: +$("#pl-ch").value, time }); plSheet(""); await atualizarPlacar(r); } catch (e) { alert(e.message); }
}
async function plEncerrar() {
  const J = PLV.d.jogo;
  if (!confirm(`Encerrar o jogo com Azul ${J.azul} × ${J.verde} Verde e lançar? A votação abre em seguida.`)) return;
  try {
    await API("POST", `/api/admin/placar/${PLV.data}/encerrar`, {});
    pararPlacar();
    await iniciarEstatisticas();
    abrirAba("jogos");
  } catch (e) { alert(e.message); }
}
