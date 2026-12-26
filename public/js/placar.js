/* Placar ao vivo: quem organiza marca gols (e, se ligado, assistências e defesas difíceis) na hora; os outros acompanham */
const PLV = { d: null, data: null, base: 0, rel: null, poll: null, sheet: null, audio: null, silencio: null, tela: null, telaErro: 0, desf: null, desfUrl: null, som: "", somFim: null, somMsg: null };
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
  PLV.rel = setInterval(() => { if (!$("#placar")?.isConnected || !$("#t-placar").classList.contains("on")) return pararPlacar(); plTique(); }, 1000);
  PLV.poll = setInterval(() => { if (!PLV.sheet && document.visibilityState === "visible") atualizarPlacar(); }, PLV.data ? 6000 : 10000);
}
function pararPlacar() { clearInterval(PLV.rel); clearInterval(PLV.poll); plTelaAcesa(false); plDesfFechar(); }
async function atualizarPlacar(resp) {
  try {
    PLV.d = resp || await API("GET", PLV.data ? "/api/admin/placar/" + PLV.data : "/api/placar");
    PLV.base = Date.now();
  } catch (e) { $("#placar").innerHTML = `<div class="msg err">${esc(e.message)}</div>`; return; }
  desenharPlacar();
}
const ROT_ETAPA = { "1T": "1º TEMPO", INT: "INTERVALO", "2T": "2º TEMPO", FIM: "FIM DO 2º T" };
const tempoMin = l => `${l.tempo === 2 ? "2ºT" : "1ºT"} ${l.minuto}'`;
const selo = p => p.capitao ? `<span class="cc" title="Capitão">C</span>` : "";
function desenharPlacar() {
  const D = PLV.d, el = $("#placar");
  if (!D.jogo) { el.innerHTML = `<div class="card"><p class="note">Nenhum jogo em andamento agora.</p></div>`; return; }
  const J = D.jogo, gestao = !!D.gestao && J.status === "escalado", subs = !!D.opcoes.substituicao, et = J.etapa || "1T";
  const marcas = p => `${"⚽".repeat(Math.min(p.gols, 6))}${p.gols > 6 ? "×" + p.gols : ""}${p.gols_contra ? `<i class="gc">${p.gols_contra > 1 ? p.gols_contra + "×" : ""}GC</i>` : ""}${
    D.opcoes.assistencias ? "🅰️".repeat(Math.min(p.assistencias, 4)) : ""}${D.opcoes.defesas ? "🧤".repeat(Math.min(p.defesas, 4)) : ""}`;
  const bt = p => `<button class="pl-j ${p.goleiro ? "gl" : ""} ${subs && !p.em_campo ? "banco" : ""}" ${gestao && (!subs || p.em_campo) ? `data-j="${p.id}"` : "disabled"}><span>${p.goleiro ? "🧤 " : ""}${esc(p.nome)}${selo(p)}</span><span class="mc">${marcas(p)}</span></button>`;
  const doTime = t => D.jogadores.filter(p => p.time === t).sort((a, b) => b.goleiro - a.goleiro || porPosicao(a, b));
  const lista = t => {
    const js = doTime(t);
    if (!subs) return `<div class="pl-sec">RELACIONADOS (${js.length})</div>${js.map(bt).join("")}`;
    const banco = js.filter(p => !p.em_campo);
    return `<div class="pl-sec">EM CAMPO</div>${js.filter(p => p.em_campo).map(bt).join("")}
      <div class="pl-sec">BANCO</div>${banco.map(bt).join("") || `<p class="note">Ninguém no banco.</p>`}
      ${gestao && banco.length ? `<button class="pl-sub" onclick="plSubstituir('${t}')">🔁 Substituir</button>` : ""}`;
  };
  const rotulo = { gol: "⚽ Gol", gol_contra: "↩️ Gol contra", assistencia: "🅰️ Assistência", defesa: "🧤 Defesa difícil" };
  const itens = [
    ...D.lances.filter(l => l.tipo !== "assistencia").map(l => ({ ...l, k: "l" })),
    ...(D.substituicoes || []).map(s => ({ ...s, k: "s" })),
  ].sort((a, b) => (b.criado_em || "").localeCompare(a.criado_em || "") || b.id - a.id);
  let intervalo = false;
  const lances = itens.map(l => {
    let sep = "";
    if (!intervalo && l.tempo === 1 && itens.some(x => x.tempo === 2)) { intervalo = true; sep = `<div class="pl-int">— INTERVALO · 1º TEMPO ${J.primeiro.azul} × ${J.primeiro.verde} —</div>`; }
    const t = `<span class="min">${tempoMin(l)}</span><span class="t ${l.time === "Azul" ? "az" : "vd"}"></span>`;
    if (l.k === "s") return sep + `<div class="pl-l">${t}<span>🔁 Sai <b>${esc(l.sai)}</b> · entra <b>${esc(l.entra)}</b></span>
      ${gestao ? `<button class="x" onclick="plDesfazerSub(${l.id})" title="Desfazer">×</button>` : ""}</div>`;
    const ast = D.lances.find(x => x.ref_id === l.id);
    return sep + `<div class="pl-l">${t}
      <span>${rotulo[l.tipo]} · <b>${esc(l.nome)}</b>${l.tipo === "gol_contra" ? ` <i>(conta para o ${l.time === "Azul" ? "Verde" : "Azul"})</i>` : ""}${ast ? ` <i>assist. ${esc(ast.nome)}</i>` : ""}</span>
      ${gestao ? `<button class="x" onclick="plDesfazer(${l.id})" title="Desfazer">×</button>` : ""}</div>`;
  }).join("");
  const dica = "Toque no jogador para marcar o lance.";
  const parado = et === "INT" || et === "FIM";
  const ctrl = gestao ? "" : `<small>${parado ? "" : J.rodando ? "🔴 ao vivo" : "pausado"}</small>`;
  const fim = !gestao ? "" : et !== "FIM" ? plControles(J, et)
    : `<div class="card pl-conf"><h3>🏁 Encerrar o jogo?</h3>
        <div class="pl-res"><span class="az">${J.azul}</span>×<span class="vd">${J.verde}</span></div>
        <p class="note">1º tempo ${J.primeiro.azul} × ${J.primeiro.verde} · 2º tempo ${J.azul - J.primeiro.azul} × ${J.verde - J.primeiro.verde}${(D.substituicoes || []).length ? ` · ${D.substituicoes.length} substituiç${D.substituicoes.length === 1 ? "ão" : "ões"}` : ""}</p>
        <p class="note">Confirmando, o jogo é lançado com esses números e a votação da rodada abre.</p>
        <button class="btn ok pl-fim" onclick="plEncerrar()">✅ Confirmar e lançar o jogo</button>
        <button class="btn sec pl-volta" onclick="plEtapa('voltar')">↩ Voltar ao 2º tempo</button></div>`;
  el.innerHTML = `<div class="pl-topo"><div class="pl-t az"><span>AZUL</span><b>${J.azul}</b></div>
      <div class="pl-rel"><span class="pl-etapa ${et === "INT" ? "int" : et === "FIM" ? "fim" : ""}">${ROT_ETAPA[et]}</span><span class="pl-dur-t">${parado ? "" : `tempo de ${J.tempo_min} min`}</span><b id="pl-tempo">${mmss(segAgora())}</b>${ctrl}</div>
      <div class="pl-t vd"><span>VERDE</span><b>${J.verde}</b></div></div>
    <p class="note">${gestao ? (parado ? (et === "INT" ? "Intervalo. Ainda dá para marcar um lance esquecido do 1º tempo." : "Fim do 2º tempo. Confira e confirme o jogo.") : dica) : `Jogo de ${dm(J.data)}. Atualiza sozinho.`}</p>
    ${gestao ? fim : ""}<div id="pl-alarme"></div>
    <div class="pl-times"><div class="card pl-col az"><h3>Azul</h3>${lista("Azul")}</div><div class="card pl-col vd"><h3>Verde</h3>${lista("Verde")}</div></div>
    <div class="card"><h3>Lances</h3>${lances || `<p class="note">Nenhum lance ainda.</p>`}</div>
    ${gestao ? `<div class="pl-bts"><button class="btn sec" onclick="plChegou()">➕ Jogador</button><button class="btn sec" onclick="plMenu()">⋯ Mais opções</button></div>` : ""}
    <div id="pl-sheet"></div>`;
  if (gestao) el.querySelectorAll(".pl-j[data-j]").forEach(b => b.addEventListener("click", () => plToque(+b.dataset.j)));
  plTique();
}
async function plEtapa(acao) {
  const et = PLV.d.jogo.etapa;
  if (acao === "fim_tempo" && !confirm(`Encerrar o ${et === "2T" ? "2º" : "1º"} tempo?`)) return;
  try { await atualizarPlacar(await API("POST", `/api/admin/placar/${PLV.data}/relogio`, { acao })); } catch (e) { alert(e.message); }
  if (PLV.d?.jogo?.etapa === "FIM") window.scrollTo({ top: 0, behavior: "smooth" });
}
/* substituição: escolhe quem sai (em campo) e quem entra (banco) */
const PSUB = { time: null, sai: null, entra: null };
function plSubstituir(time) { Object.assign(PSUB, { time, sai: null, entra: null }); plSubSheet(); }
function plSubSheet() {
  const js = PLV.d.jogadores.filter(p => p.time === PSUB.time).sort((a, b) => b.goleiro - a.goleiro || porPosicao(a, b));
  const op = (p, k) => `<button class="pl-op ${PSUB[k] === p.id ? "on" : ""}" onclick="PSUB.${k}=${p.id};plSubSheet()">${p.goleiro ? "🧤 " : ""}${esc(p.nome)}${selo(p)}</button>`;
  const nome = id => PLV.d.jogadores.find(p => p.id === id)?.nome;
  plSheet(`<small>${tempoMin({ tempo: PLV.d.jogo.etapa === "2T" ? 2 : 1, minuto: Math.floor(segAgora() / 60) + 1 })}</small><h3>🔁 Substituição no ${PSUB.time}</h3>
    <div class="pl-sec">QUEM SAI</div><div class="pl-ops">${js.filter(p => p.em_campo).map(p => op(p, "sai")).join("")}</div>
    <div class="pl-sec">QUEM ENTRA</div><div class="pl-ops">${js.filter(p => !p.em_campo).map(p => op(p, "entra")).join("")}</div>
    ${PSUB.sai && PSUB.entra ? `<p class="note">Sai <b>${esc(nome(PSUB.sai))}</b> · entra <b>${esc(nome(PSUB.entra))}</b></p>` : ""}
    <div class="pl-dois"><button class="btn sec" onclick="plSheet('')">Cancelar</button><button class="btn ok" ${PSUB.sai && PSUB.entra ? "" : "disabled"} onclick="plConfSub()">Confirmar</button></div>`);
}
async function plConfSub() {
  try {
    const r = await API("POST", `/api/admin/placar/${PLV.data}/substituicao`, { sai_id: PSUB.sai, entra_id: PSUB.entra }); plSheet(""); await atualizarPlacar(r);
    const s = r.substituicoes.reduce((m, x) => x.id > m.id ? x : m, { id: 0 });
    if (s.id) plDesfBar(`🔁 Sai ${s.sai}, entra ${s.entra}`, `/api/admin/placar/${PLV.data}/substituicao/${s.id}`);
  }
  catch (e) { alert(e.message); }
}
async function plDesfazerSub(id) {
  try { await atualizarPlacar(await API("DELETE", `/api/admin/placar/${PLV.data}/substituicao/${id}`)); } catch (e) { alert(e.message); }
}
function plSheet(html) {
  PLV.sheet = !!html;
  $("#pl-sheet").innerHTML = html ? `<div class="pl-fundo" onclick="plSheet('')"></div><div class="pl-sh">${html}</div>` : "";
}
function plToque(id) {
  const D = PLV.d, p = D.jogadores.find(x => x.id === id);
  plSheet(`<small>${tempoMin({ tempo: D.jogo.etapa === "2T" ? 2 : 1, minuto: Math.floor(segAgora() / 60) + 1 })} · ${p.time.toUpperCase()}</small><h3>${esc(p.nome)}</h3>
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
    const novo = r.lances.reduce((m, l) => l.id > m.id ? l : m, { id: 0 });
    const ROT = { gol: "⚽ Gol de", gol_contra: "↩️ Gol contra de", assistencia: "🅰️ Assistência de", defesa: "🧤 Defesa difícil de" };
    if (novo.id) plDesfBar(`${ROT[tipo]} ${novo.nome}`, `/api/admin/placar/${PLV.data}/lance/${novo.id}`);
    if (tipo === "gol" && r.opcoes.assistencias) {
      const p = r.jogadores.find(x => x.id === id), gol = r.lances[r.lances.length - 1];
      const colegas = r.jogadores.filter(x => x.time === p.time && x.id !== id && (!r.opcoes.substituicao || x.em_campo)).sort((a, b) => a.goleiro - b.goleiro || porPosicao(a, b));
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
  try {
    await API("POST", `/api/admin/placar/${PLV.data}/encerrar`, {});
    pararPlacar();
    await iniciarEstatisticas();
    abrirAba("jogos");
  } catch (e) { alert(e.message); }
}

/* ---- cronômetro: um botão principal que segue o jogo ---- */
function plControles(J, et) {
  const n = et === "2T" ? "2º" : "1º";
  const mais = `<button class="pl-mais" onclick="plMenu()" aria-label="Mais opções">⋯</button>`;
  if (et === "INT") return `<div class="pl-ctrl"><button class="btn ok" onclick="plEtapa('iniciar_2t')">▶ Iniciar 2º tempo</button>${mais}</div>`;
  if (J.rodando) return `<div class="pl-ctrl"><button class="btn pl-pausa" onclick="plRelogio('pausar')">⏸ Pausar</button>${mais}</div>`;
  if (!J.segundos && et === "1T") {
    const ops = [...new Set([5, 10, 15, 20, 25, 30, 35, 40, 45, J.tempo_min])].sort((a, b) => a - b);
    return `<div class="pl-dur"><label>Cada tempo <select onchange="plDuracao(this.value)">${ops.map(m => `<option value="${m}" ${m === J.tempo_min ? "selected" : ""}>${m} min</option>`).join("")}</select></label><button class="btn sec peq" onclick="plTestarSom()">🔔 Testar som</button></div>
      <p class="note" id="pl-som">${PLV.som}</p>
      <div class="pl-ctrl"><button class="btn ok" onclick="plRelogio('iniciar')">▶ Iniciar 1º tempo</button>${mais}</div>`;
  }
  return `<div class="pl-ctrl"><button class="btn ok" onclick="plRelogio('iniciar')">▶ ${J.segundos ? "Continuar" : "Iniciar"}</button>${mais}</div>
    <button class="btn pl-fimt" onclick="plEtapa('fim_tempo')">${et === "2T" ? "🏁 Encerrar jogo" : `⏹ Encerrar ${n} tempo`}</button>`;
}
function plMenu() {
  const J = PLV.d.jogo, et = J.etapa;
  plSheet(`<h3>Mais opções</h3>
    ${et === "1T" || et === "2T" ? `<button class="btn sec pl-op-m" onclick="plDuracao()">⏱ Duração do tempo (${J.tempo_min} min)</button>
      <button class="btn sec pl-op-m" onclick="plSheet('');plRelogio('zerar')">↺ Zerar o relógio</button>` : ""}
    ${et === "INT" ? `<button class="btn sec pl-op-m" onclick="plSheet('');plEtapa('voltar')">↩ Voltar ao 1º tempo</button>` : ""}
    <button class="btn sec pl-op-m" onclick="plSheet('');plDesfazer()">↩ Desfazer o último lance</button>
    <button class="btn sec pl-op-m" onclick="plSheet('')">Fechar</button>`);
}
async function plDuracao(v) {
  if (v == null) { v = prompt("Duração de cada tempo neste jogo (minutos):", PLV.d.jogo.tempo_min); if (v == null) return; plSheet(""); }
  try { await atualizarPlacar(await API("POST", `/api/admin/placar/${PLV.data}/relogio`, { acao: "duracao", minutos: +v })); } catch (e) { alert(e.message); }
}
async function plMaisTempo() {
  try { await atualizarPlacar(await API("POST", `/api/admin/placar/${PLV.data}/relogio`, { acao: "mais_tempo" })); } catch (e) { alert(e.message); }
}
/* ---- a cada segundo: relógio, alarme de fim de tempo e tela acesa ---- */
function plTique() {
  const t = $("#pl-tempo"); if (t) t.textContent = mmss(segAgora());
  const J = PLV.d?.jogo, gestao = !!PLV.d?.gestao;
  const emJogo = !!J && J.status === "escalado" && (J.etapa === "1T" || J.etapa === "2T");
  const chave = J ? `${J.id}:${J.etapa}:${J.aviso}` : "";
  const tocando = emJogo && J.rodando && J.aviso >= 0 && segAgora() >= J.aviso;
  const soando = tocando && PLV.silencio !== chave;
  const box = $("#pl-alarme");
  if (box && box.dataset.e !== `${tocando}:${soando}:${chave}`) {
    box.dataset.e = `${tocando}:${soando}:${chave}`;
    box.innerHTML = !tocando ? "" : `<div class="pl-alarme ${soando ? "on" : ""}"><b>⏰ Fim do ${J.etapa === "2T" ? "2º" : "1º"} tempo!</b>
      <span>${J.aviso > J.tempo_min * 60 ? "Acabou o tempo extra." : `Passou de ${J.tempo_min} min.`} O relógio continua até alguém pausar.</span>
      <div class="pl-dois">${gestao ? `<button class="btn" onclick="plRelogio('pausar')">⏸ Pausar</button><button class="btn sec" onclick="plMaisTempo()">+5 min</button>`
        : soando ? `<button class="btn sec" onclick="PLV.silencio='${chave}';plTique()">🔕 Silenciar</button>` : `<span class="note">Silenciado neste celular.</span>`}</div></div>`;
  }
  if (soando) plBip();
  plTelaAcesa(!!J && J.ativo && J.status === "escalado" && J.etapa !== "FIM");
}
/* som: o iPhone só libera quando o dedo solta (touchend/click; pointerdown não vale) e o cala ao bloquear a tela ou
   trocar de app (estado "interrupted"), por isso todo toque e a volta ao app tentam religar */
function plAudio() {
  if (!$("#t-placar")?.classList.contains("on")) return;
  try {
    if (!PLV.audio || PLV.audio.state === "closed") PLV.audio = new (window.AudioContext || window.webkitAudioContext)();
    if (PLV.audio.state !== "running") PLV.audio.resume().catch(() => {});
  } catch (e) {}
}
["touchend", "click"].forEach(e => document.addEventListener(e, plAudio, { passive: true }));
document.addEventListener("visibilitychange", () => { if (PLV.audio && document.visibilityState === "visible") plAudio(); });
/* no iPhone (iOS 17+), "playback" toca mesmo no silencioso; só durante o alarme, para não parar a música de ninguém */
function plSomAlto(sim) {
  try { const t = sim ? "playback" : "auto"; if (navigator.audioSession && navigator.audioSession.type !== t) navigator.audioSession.type = t; } catch (e) {}
}
function plBip() {
  const a = PLV.audio;
  if (a && a.state === "running") {
    plSomAlto(true);
    clearTimeout(PLV.somFim); PLV.somFim = setTimeout(() => plSomAlto(false), 2500);
    [0, 0.35].forEach(d => {
      const o = a.createOscillator(), g = a.createGain();
      o.type = "square"; o.frequency.value = 880; g.gain.value = 0.2;
      o.connect(g).connect(a.destination); o.start(a.currentTime + d); o.stop(a.currentTime + d + 0.2);
    });
  }
  if (navigator.vibrate) navigator.vibrate([300, 150, 300]);
}
/* botão "Testar som": toca o mesmo alarme três vezes e diz se o celular liberou */
async function plTestarSom() {
  plAudio();
  for (let i = 0; i < 10 && PLV.audio?.state !== "running"; i++) await new Promise(r => setTimeout(r, 100));
  const ok = PLV.audio?.state === "running";
  PLV.som = ok ? "🔔 Tocando. Se não ouviu, aumente o volume e tire o celular do silencioso." : "🔇 O celular não liberou o som. Toque em Testar som de novo.";
  const m = $("#pl-som"); if (m) m.textContent = PLV.som;
  if (ok) [0, 1000, 2000].forEach(t => setTimeout(plBip, t));
  clearTimeout(PLV.somMsg); PLV.somMsg = setTimeout(() => { PLV.som = ""; const x = $("#pl-som"); if (x) x.textContent = ""; }, 8000);
}
/* mantém a tela acesa durante o jogo (o navegador solta sozinho ao sair do app; pede de novo ao voltar) */
async function plTelaAcesa(quer) {
  if (!("wakeLock" in navigator)) return;
  if (quer && !PLV.tela && document.visibilityState === "visible" && Date.now() - PLV.telaErro > 30000) {
    PLV.tela = "pedindo";
    try { const w = await navigator.wakeLock.request("screen"); PLV.tela = w; w.addEventListener("release", () => { if (PLV.tela === w) PLV.tela = null; }); }
    catch (e) { PLV.tela = null; PLV.telaErro = Date.now(); }
  } else if (!quer && PLV.tela && PLV.tela !== "pedindo") { const w = PLV.tela; PLV.tela = null; w.release().catch(() => {}); }
}
/* ---- barra "Desfazer" por 5 segundos depois de cada lance ---- */
function plDesfBar(texto, url) {
  clearTimeout(PLV.desf);
  let b = $("#pl-desf");
  if (!b) { b = document.createElement("div"); b.id = "pl-desf"; document.body.appendChild(b); }
  b.innerHTML = `<span>${esc(texto)}</span><button onclick="plDesfAgora()">↩ Desfazer</button>`;
  b.className = "on"; PLV.desfUrl = url;
  PLV.desf = setTimeout(plDesfFechar, 5000);
}
function plDesfFechar() { clearTimeout(PLV.desf); const b = $("#pl-desf"); if (b) b.className = ""; PLV.desfUrl = null; }
async function plDesfAgora() {
  const u = PLV.desfUrl; plDesfFechar();
  if (!u) return;
  try { await atualizarPlacar(await API("DELETE", u)); } catch (e) { alert(e.message); }
}
