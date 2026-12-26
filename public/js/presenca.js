/* Presença pelo app: cada um confirma; o organizador ajusta vagas, prazos e leva os confirmados para o sorteio */
const PR = { dados: null };
const DIAS_SEMANA = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
const quandoTxt = iso => {
  if (!iso) return "—";
  const d = new Date(iso);
  return `${DIAS_SEMANA[d.getDay()].slice(0, 3)} ${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}, ${d.getHours()}h${d.getMinutes() ? String(d.getMinutes()).padStart(2, "0") : ""}`;
};
const diaJogoTxt = (data, hora) => {
  const [y, m, d] = data.split("-").map(Number), dt = new Date(y, m - 1, d);
  const h = String(hora || "").replace(/^0/, "").replace(":00", "h").replace(":", "h");
  return `${DIAS_SEMANA[dt.getDay()][0].toUpperCase()}${DIAS_SEMANA[dt.getDay()].slice(1)}, ${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}${h ? " · " + h : ""}`;
};

async function carregarPresenca() {
  if (!EU || !temPerm("presenca_confirmar", "presenca_gerenciar")) { PR.dados = null; return; }
  try { PR.dados = await API("GET", "/api/presenca"); } catch (e) { PR.dados = null; }
  if (PR.dados && !PR.dados.modulo) PR.dados = { ...PR.dados, desligado: true };
}
const presencaLigada = () => !!PR.dados && !PR.dados.desligado;

/* resumo para o botão da tela inicial */
function resumoPresenca() {
  const d = PR.dados, L = d.lista;
  const cont = `${d.linha.length}/${L.vagas_linha} na linha`;
  if (L.situacao === "nao_aberta") return { txt: L.abre_em ? `Abre ${quandoTxt(L.abre_em)}` : "Lista ainda não aberta", cls: "" };
  if (d.eu.vai === true) return { txt: d.eu.fila ? `Você está na fila (${d.eu.fila}º)` : `Você confirmou · ${cont}`, cls: d.eu.fila ? "az" : "vd" };
  if (d.eu.vai === false) return { txt: `Você não vai · ${cont}`, cls: "" };
  if (L.situacao === "aberta" && temPerm("presenca_confirmar")) return { txt: `Confirme até ${quandoTxt(L.fecha_em)} · ${cont}`, cls: "ou" };
  return { txt: cont, cls: "" };
}

/* ---------- dias sem jogo ---------- */
/* faixa para todos: dias marcados que vêm antes do próximo jogo */
function faixaSemJogo() {
  const d = PR.dados, prox = d.lista.data, sem = (d.sem_jogo || []).filter(x => x.data < prox);
  if (!sem.length) return "";
  const motivos = [...new Set(sem.map(x => x.motivo).filter(Boolean))].map(esc).join(" · ");
  return `<div class="tp-faixa lj" onclick="abrirAba('presenca')"><span class="ic">🚫</span><div><b>Sem jogo em ${sem.map(x => dm(x.data)).join(" e ")}</b>
    <small>${motivos ? motivos + " · " : ""}Próximo jogo: ${dm(prox)}</small></div></div>`;
}
function cardSemJogo(sem) {
  return `<div class="card"><h3>🗓️ Dias sem jogo</h3>${sem.length ? sem.map(x => `<div class="pz-li"><span><b>${diaJogoTxt(x.data)}</b>${x.motivo ? `<br><small class="note">${esc(x.motivo)}</small>` : ""}</span>
      <button class="btn sec peq" onclick="prDesfazerSemJogo('${x.data}')">Desfazer</button></div>`).join("") : `<p class="note">Nenhum dia marcado. Dá para marcar datas mais à frente.</p>`}
    <button class="btn sec pz-larg" onclick="prSemJogo()">➕ Adicionar data</button></div>`;
}
function prSemJogo(data = "") {
  $("#pz-sheet").innerHTML = `<div class="pl-fundo" onclick="$('#pz-sheet').innerHTML=''"></div><div class="pl-sh"><h3>🚫 Dia sem jogo</h3>
    <label class="campo"><span>Data</span><input id="sj-data" type="date" value="${data}"></label>
    <label class="campo"><span>Motivo (opcional)</span><input id="sj-mot" maxlength="60" placeholder="ex.: feriado"></label>
    <label class="nt-linha"><span><b>Avisar todos</b><br><span class="note">Manda uma notificação agora</span></span><input id="sj-av" type="checkbox" class="tog-in"></label>
    <div id="sj-msg"></div>
    <button class="btn ok pz-larg" style="margin-top:12px" onclick="prSalvarSemJogo(this)">Confirmar</button>
    <button class="btn sec pz-larg" onclick="$('#pz-sheet').innerHTML=''">Cancelar</button></div>`;
}
async function prSalvarSemJogo(bt) {
  const data = $("#sj-data").value, b = { motivo: $("#sj-mot").value, avisar: $("#sj-av").checked };
  if (!data) { $("#sj-msg").innerHTML = `<div class="msg err">Escolha a data.</div>`; return; }
  bt.disabled = true;
  try {
    let r = await API("PUT", "/api/admin/sem-jogo/" + data, b);
    if (r.confirmar) { if (!confirm(r.confirmar)) { bt.disabled = false; return; } r = await API("PUT", "/api/admin/sem-jogo/" + data, { ...b, confirmar: true }); }
    if (typeof iniciarEstatisticas === "function") await iniciarEstatisticas();
    renderListaOrg(`<div class="msg ok">Sem jogo em ${dm(data)}.${b.avisar ? ` Aviso enviado para ${r.aparelhos} celular${r.aparelhos === 1 ? "" : "es"}.` : ""}</div>`);
  } catch (e) { $("#sj-msg").innerHTML = `<div class="msg err">${esc(e.message)}</div>`; bt.disabled = false; }
}
async function prDesfazerSemJogo(data) {
  if (!confirm(`Voltar a ter jogo em ${dm(data)}? A lista abre no prazo normal.`)) return;
  try { await API("DELETE", "/api/admin/sem-jogo/" + data); } catch (e) { return alert(e.message); }
  if (typeof iniciarEstatisticas === "function") await iniciarEstatisticas();
  renderListaOrg(`<div class="msg ok">${dm(data)} voltou a ter jogo.</div>`);
}

/* ---------- bloco no topo da tela inicial: responder a lista com um toque ---------- */
function topoPresenca() {
  if (!presencaLigada() || !temPerm("presenca_confirmar")) return "";
  return faixaSemJogo() + topoLista();
}
function topoLista() {
  const d = PR.dados, L = d.lista, eu = d.eu, dia = diaJogoTxt(L.data, L.hora);
  const sobra = `${d.linha.length} de ${L.vagas_linha} vagas`;
  const faixa = (cls, ic, t, sub, mudar) => `<div class="tp-faixa ${cls}" onclick="abrirAba('presenca')"><span class="ic">${ic}</span>
    <div><b>${t}</b><small>${sub}</small></div>${mudar ? `<button onclick="event.stopPropagation();abrirAba('presenca')">Mudar</button>` : ""}</div>`;
  if (L.situacao === "encerrada") return "";
  if (L.situacao === "nao_aberta") return ""; // nada na tela inicial até a lista abrir
  if (eu.vai === true) return eu.fila ? faixa("az", "⏳", `Você está na fila · ${eu.fila}º`, `${dia} · se alguém desistir, você entra`, true)
    : faixa("vd", "✅", `Você vai${eu.no_gol ? " no gol" : ""} · nº ${eu.posicao} da lista`, `${dia} · ${sobra}`, true);
  if (eu.vai === false) return faixa("cz", "❌", "Você não vai", dia, L.situacao === "aberta");
  if (L.situacao === "fechada") return faixa("cz", "🔒", "A lista fechou", `${dia} · para entrar, fale com o organizador`);
  const pct = Math.min(100, Math.round(d.linha.length / Math.max(1, L.vagas_linha) * 100));
  return `<div class="tp-bloco"><div class="t"><b>✋ ${dia}</b><small>fecha ${quandoTxt(L.fecha_em)}</small></div>
    <h3>Você vai?</h3>
    <div class="bts"><button class="s" onclick="prConfirmar(true)">✅ Vou</button><button onclick="prConfirmar(false)">❌ Não vou</button></div>
    <div class="bar"><i style="width:${pct}%"></i></div>
    <div class="rod"><span>${d.linha.length} de ${L.vagas_linha} vagas na linha</span><a href="#presenca" onclick="abrirAba('presenca');return false">Ver lista ›</a></div></div>`;
}

/* ---------- tela de presença do jogador (simples) ---------- */
async function renderPresencaApp(msg = "") {
  const alvo = $("#presenca");
  if (!PR.dados) alvo.innerHTML = `<p class="note">Carregando…</p>`;
  await carregarPresenca();
  const d = PR.dados;
  if (!d) { alvo.innerHTML = `<div class="msg err">Não consegui carregar a lista.</div>`; return; }
  if (d.desligado) { alvo.innerHTML = `<div class="card"><p class="note">A presença pelo app está desligada. O organizador marca quem vai no sorteio.</p></div>`; return; }
  const L = d.lista, eu = d.eu, confirma = temPerm("presenca_confirmar");
  const p = PV.d?.modulo && PV.d.previsao && !PV.d.previsao.cedo && !PV.d.previsao.erro && PV.d.previsao.data === L.data ? PV.d.previsao : null;
  const linhaInfo = [PV.d?.local ? "📍 " + esc(PV.d.local.split(",")[0]) : "", p ? `${p.icone} ${p.temp}° · chuva ${p.chuva}%` : ""].filter(Boolean).join(" · ");
  const pode = confirma && (L.situacao === "aberta" || (L.situacao === "fechada" && eu.vai));
  let topo;
  if (L.situacao === "nao_aberta") topo = `<div class="pz-fech"><span>🗓️</span><b>${L.abre_em ? `A lista abre ${quandoTxt(L.abre_em)}` : "A lista ainda não abriu"}</b>
      <p class="note">${L.prioridade_ate ? `Fixos têm prioridade até ${quandoTxt(L.prioridade_ate)}.<br>` : ""}Você recebe um aviso quando abrir.</p></div>`;
  else {
    const st = eu.vai === true ? (eu.fila ? `<div class="pz-st az">⏳ Você está na fila · ${eu.fila}º<small>Se alguém desistir, você entra e recebe um aviso</small></div>`
        : `<div class="pz-st vd">Você está confirmado${eu.no_gol ? " no gol" : ""} · nº ${eu.posicao}</div>`)
      : eu.vai === false ? `<div class="pz-st">Você marcou que não vai</div>` : "";
    const prazo = L.situacao === "aberta" ? `Pode mudar até ${quandoTxt(L.fecha_em)}` : L.situacao === "fechada" ? "A lista fechou. Dá para desistir até o jogo." : "O jogo já começou.";
    topo = `${pode ? `<div class="pz-vou"><button class="${eu.vai === true ? "s" : ""}" onclick="prConfirmar(true)" ${L.situacao !== "aberta" ? "disabled" : ""}>✅ Vou</button>
        <button class="${eu.vai === false ? "n" : ""}" onclick="prConfirmar(false)">❌ Não vou</button></div>` : ""}
      ${pode && eu.podeGol && eu.vai ? `<div class="pz-sw"><button class="${eu.no_gol ? "" : "on"}" onclick="prConfirmar(true, false)">⚽ Na linha</button><button class="${eu.no_gol ? "on" : ""}" onclick="prConfirmar(true, true)">🧤 No gol</button></div>` : ""}
      ${st}<p class="note pz-prazo">${prazo}</p>`;
  }
  const nomes = (lista, ini = 1) => `<div class="pz-nomes">${lista.map((x, i) => `<span class="${x.id === EU?.id ? "eu" : ""}"><i>${i + ini}</i>${esc(x.nome)}${x.id === EU?.id ? " (você)" : ""}</span>`).join("")}</div>`;
  const prog = (t, n, v) => `<div class="pz-prog"><span>${t}</span><span>${n} de ${v}${v > n ? ` · sobram ${v - n}` : " · completo"}</span></div><div class="pz-bar"><i style="width:${Math.min(100, n / Math.max(1, v) * 100)}%"></i></div>`;
  const fila = [...d.filaGol, ...d.fila];
  alvo.innerHTML = `${msg}${faixaSemJogo()}<div class="card pz-jogo"><div class="d">${diaJogoTxt(L.data, L.hora)}</div>${linhaInfo ? `<div class="l">${linhaInfo}</div>` : ""}
      ${L.obs ? `<div class="msg info">${esc(L.obs)}</div>` : ""}${topo}</div>
    ${L.situacao !== "nao_aberta" ? `<div class="card">${prog("Linha", d.linha.length, L.vagas_linha)}${d.linha.length ? nomes(d.linha) : `<p class="note">Ninguém confirmou ainda.</p>`}
      <div style="margin-top:14px">${prog("🧤 Goleiros", d.goleiros.length, L.vagas_gol)}</div>${nomes(d.goleiros)}
      <p class="note" style="margin-top:12px">Fila de espera: ${fila.length ? "" : "ninguém"}</p>${fila.length ? nomes(fila) : ""}</div>` : ""}
    ${PV.d?.agenda ? `<a class="card pz-cal" href="/api/agenda.ics">📅 Adicionar ao calendário</a>` : ""}
    ${d.gerenciar ? `<button class="btn dk pz-org" onclick="abrirAba('lista')">📋 Organizar a lista</button>` : ""}`;
}
async function prConfirmar(vai, noGol) {
  const d = PR.dados;
  if (noGol === undefined) noGol = vai && (d.eu.vai ? d.eu.no_gol : d.eu.goleiroPadrao);
  const naInicio = document.body.classList.contains("em-inicio");
  try {
    await API("PUT", "/api/presenca", { data: d.lista.data, vai, no_gol: !!noGol });
    if (naInicio) { await carregarPresenca(); renderInicio(); } else renderPresencaApp();
  } catch (e) { if (naInicio) alert(e.message); else renderPresencaApp(`<div class="msg err">${esc(e.message)}</div>`); }
}

/* ---------- lista do próximo jogo (quem organiza) ---------- */
const podeOrganizar = () => presencaLigada() && !!PR.dados.gerenciar;
function resumoLista() {
  const d = PR.dados, L = d.lista;
  if (L.situacao === "nao_aberta") return `${diaJogoTxt(L.data).split(",")[0].slice(0, 3)} ${dm(L.data)} · ${L.abre_em ? "abre " + quandoTxt(L.abre_em) : "ainda fechada"} · toque para abrir agora`;
  return `${dm(L.data)} · ${d.linha.length}/${L.vagas_linha} na linha · ${d.goleiros.length}/${L.vagas_gol} goleiros${d.faltam ? ` · ${d.faltam} sem resposta` : ""}`;
}
async function renderListaOrg(msg = "") {
  const alvo = $("#lista-org");
  if (!PR.dados) alvo.innerHTML = `<p class="note">Carregando…</p>`;
  await carregarPresenca();
  const d = PR.dados;
  if (!d || d.desligado || !d.gerenciar) { alvo.innerHTML = `<div class="msg err">Sem acesso à lista.</div>`; return; }
  const L = d.lista;
  const chip = { nao_aberta: `<span class="chip o">● AINDA FECHADA${L.abre_em ? " · abre " + quandoTxt(L.abre_em) : ""}</span>`,
    aberta: `<span class="chip g">● ABERTA · fecha ${quandoTxt(L.fecha_em)}</span>`, fechada: `<span class="chip">● FECHADA</span>`, encerrada: `<span class="chip">● JOGO JÁ COMEÇOU</span>` }[L.situacao];
  const acao = L.situacao === "nao_aberta" ? `<button class="btn ok pz-larg" onclick="prAbrirAgora()">✋ Abrir a lista agora</button><p class="note">Todos recebem a notificação “Lista aberta”.</p>`
    : L.situacao === "aberta" ? `<button class="btn sec peq" onclick="prFecharAgora()">Fechar agora</button>`
    : L.situacao === "fechada" ? `<button class="btn ok peq" onclick="prAbrirAgora()">Reabrir a lista</button>` : "";
  const item = (x, i) => `<div class="pz-li"><span>${i === null ? "🧤" : `<i>${i + 1}</i>`} ${esc(x.nome)}${x.por_admin ? ' <small class="note">· pelo organizador</small>' : ""}</span>
    <button class="x" title="Tirar da lista" onclick="prMarcar(${x.id}, null)">×</button></div>`;
  if (!PR.jogadores) try { PR.jogadores = (await API("GET", "/api/admin/jogadores")).jogadores.filter(j => j.ativo); } catch (e) { PR.jogadores = []; }
  const marcados = new Set([...d.goleiros, ...d.linha, ...d.fila, ...d.filaGol, ...d.naoVao, ...d.semResposta].map(x => x.id));
  const outros = PR.jogadores.filter(j => !marcados.has(j.id));
  alvo.innerHTML = `${msg}<div class="card"><div class="pz-cab">${chip}${L.situacao === "aberta" || L.situacao === "fechada" ? acao : ""}</div>
      ${L.situacao === "nao_aberta" ? acao : ""}
      ${L.situacao !== "encerrada" ? `<button class="btn pz-larg pz-sem" onclick="prSemJogo('${L.data}')">🚫 Não vai ter jogo em ${dm(L.data)}</button>` : ""}
      <div class="pr-cont"><div><b>${d.linha.length}/${L.vagas_linha}</b><span>LINHA</span></div><div><b>${d.goleiros.length}/${L.vagas_gol}</b><span>GOLEIROS</span></div>
      <div><b>${d.fila.length + d.filaGol.length}</b><span>FILA</span></div></div></div>
    ${d.semResposta.length ? `<div class="card"><h3>Faltam responder · ${d.semResposta.length}</h3><p class="note">Toque para marcar quem avisou por fora do app</p>
      <div class="pz-mk">${d.semResposta.map(x => `<button onclick="prPerguntar(${x.id})">${esc(x.nome)}</button>`).join("")}</div>
      ${L.situacao === "aberta" ? `<button class="btn ou pz-larg" onclick="prLembrar(this)">🔔 Lembrar quem não respondeu (${d.semResposta.length})</button>
        <div id="pz-lembrete"></div>` : ""}</div>` : ""}
    <div class="card"><h3>Confirmados</h3>
      ${d.goleiros.map(x => item(x, null)).join("")}${d.linha.map((x, i) => item(x, i)).join("")}
      ${!d.goleiros.length && !d.linha.length ? `<p class="note">Ninguém confirmou ainda.</p>` : ""}
      ${d.filaGol.length + d.fila.length ? `<div class="pr-tag">Fila de espera</div>${[...d.filaGol, ...d.fila].map((x, i) => item(x, i)).join("")}` : ""}
      ${d.naoVao.length ? `<div class="pr-tag">Não vão · ${d.naoVao.length}</div><div class="pz-nao">${d.naoVao.map((x, i) => `<div class="pz-li nao"><span><i>${i + 1}</i> ${esc(x.nome)}${x.por_admin ? ' <small class="note">· pelo organizador</small>' : ""}</span>
        <span class="pz-dir"><button class="pz-mudar" onclick="prPerguntar(${x.id})">Mudar</button><button class="x" title="Tirar da lista" onclick="prMarcar(${x.id}, null)">×</button></span></div>`).join("")}</div>` : ""}</div>
    ${outros.length ? `<details class="card cfg-grupo"><summary><h3>➕ Convidado ou outro jogador</h3><p class="note">Quem não é fixo ou não está na lista acima.</p></summary>
      <div style="padding:0 16px 8px"><div class="pz-mk">${outros.map(j => `<button onclick="prPerguntar(${j.id})">${esc(j.nome)}${j.tipo === "Convidado" ? " · conv." : ""}</button>`).join("")}</div></div></details>` : ""}
    ${cardSemJogo(d.sem_jogo || [])}
    <details class="card cfg-grupo"><summary><h3>⚙️ Vagas e prazos deste jogo</h3><p class="note">Só para ${diaJogoTxt(L.data)}. O padrão de todas as semanas fica em Configurações › Presença.</p></summary>
      <div class="form-grid" style="padding:0 16px">
        <label class="campo"><span>Vagas na linha</span><input id="pr-vl" type="number" min="0" value="${L.vagas_linha}"></label>
        <label class="campo"><span>Vagas de goleiro</span><input id="pr-vg" type="number" min="0" value="${L.vagas_gol}"></label>
        <label class="campo"><span>Abre</span><input id="pr-ab" type="datetime-local" value="${paraLocalInput(L.abre_em)}"></label>
        <label class="campo"><span>Prioridade dos fixos até</span><input id="pr-pr" type="datetime-local" value="${paraLocalInput(L.prioridade_ate)}"></label>
        <label class="campo"><span>Fecha</span><input id="pr-fe" type="datetime-local" value="${paraLocalInput(L.fecha_em)}"></label>
        <label class="campo"><span>Aviso na lista (opcional)</span><input id="pr-obs" value="${esc(L.obs || "")}" placeholder="ex.: jogo no campo 2"></label>
      </div><div style="padding:0 16px 14px"><button class="btn ok" onclick="prSalvarLista()">Salvar</button></div></details>
    <div class="pz-barra"><button class="btn sec" onclick="prWhats()">📋 WhatsApp</button>
      ${temPerm("sorteio") ? `<button class="btn dk" onclick="SR.usarListaAoAbrir=true;abrirAba('admin','sorteio')">🎲 Sortear</button>` : ""}</div>
    <div id="pz-sheet"></div>`;
}
async function prLembrar(bt) {
  const n = PR.dados.semResposta.length;
  if (!confirm(`Enviar um lembrete para os ${n} que ainda não responderam?`)) return;
  bt.disabled = true;
  try {
    const r = await API("POST", `/api/admin/listas/${PR.dados.lista.data}/lembrar`, {});
    const L = PR.dados.lista;
    const zap = `✋ *Lista de ${diaJogoTxt(L.data, L.hora)}*\nAinda não responderam: ${r.semApp.join(", ")}\n\n👉 Confirme no app: ${location.origin}/#presenca`;
    $("#pz-lembrete").innerHTML = `<div class="msg ok">Lembrete enviado para ${r.aparelhos} celular${r.aparelhos === 1 ? "" : "es"}.</div>
      ${r.semApp.length ? `<p class="note"><b>Sem notificação ativada (${r.semApp.length}):</b> ${esc(r.semApp.join(", "))}. Para esses, mande pelo WhatsApp.</p>
        <button class="btn sec pz-larg" onclick='copiarTexto(${JSON.stringify(zap).replace(/'/g, "&#39;")})'>📋 Copiar lembrete para o WhatsApp</button>` : ""}`;
  } catch (e) { $("#pz-lembrete").innerHTML = `<div class="msg err">${esc(e.message)}</div>`; }
  bt.disabled = false;
}
function prPerguntar(id) {
  const j = (PR.jogadores || []).find(x => x.id === id) || PR.dados.semResposta.find(x => x.id === id) || PR.dados.naoVao.find(x => x.id === id) || { nome: "" };
  const gol = j.gol || j.pos_principal === "Goleiro" || !!j.joga_no_gol;
  $("#pz-sheet").innerHTML = `<div class="pl-fundo" onclick="$('#pz-sheet').innerHTML=''"></div><div class="pl-sh"><small>MARCAR</small><h3>${esc(j.nome)}</h3>
    <button class="btn ok pz-larg" onclick="prMarcar(${id}, true)">✅ Vai</button>
    <div class="${gol ? "pl-dois" : ""}">${gol ? `<button class="btn sec" onclick="prMarcar(${id}, true, true)">🧤 Vai no gol</button>` : ""}
      <button class="btn sec ${gol ? "" : "pz-larg"}" onclick="prMarcar(${id}, false)">❌ Não vai</button></div>
    <button class="btn sec pz-larg" style="margin-top:8px" onclick="$('#pz-sheet').innerHTML=''">Cancelar</button></div>`;
}
/* ---------- organizador ---------- */
const paraLocalInput = iso => { if (!iso) return ""; const d = new Date(iso); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
async function prMarcar(id, vai, noGol = false) {
  if (!id) return alert("Escolha o jogador.");
  try { await API("PUT", `/api/admin/presenca/${PR.dados.lista.data}`, { jogador_id: id, vai, no_gol: noGol }); renderListaOrg(); }
  catch (e) { alert(e.message); }
}
async function prAbrirAgora() {
  const reabrir = PR.dados.lista.situacao === "fechada";
  if (!confirm(reabrir ? "Reabrir a lista? Quem ainda não respondeu volta a poder confirmar." : "Abrir a lista agora? Todos recebem a notificação.")) return;
  try { await API("PUT", `/api/admin/listas/${PR.dados.lista.data}`, { abrirAgora: true }); } catch (e) { return alert(e.message); }
  if (document.body.classList.contains("em-inicio")) { await carregarPresenca(); renderInicio(); } else renderListaOrg(`<div class="msg ok">${reabrir ? "Lista reaberta" : "Lista aberta"}.</div>`);
}
async function prFecharAgora() {
  if (!confirm("Fechar a lista agora? Ninguém mais consegue confirmar; desistir continua valendo até o jogo.")) return;
  await API("PUT", `/api/admin/listas/${PR.dados.lista.data}`, { fecharAgora: true }); renderListaOrg(`<div class="msg ok">Lista fechada.</div>`);
}
async function prSalvarLista() {
  const v = s => $(s).value ? new Date($(s).value).toISOString() : null;
  try {
    await API("PUT", `/api/admin/listas/${PR.dados.lista.data}`, { vagas_linha: $("#pr-vl").value, vagas_gol: $("#pr-vg").value,
      abre_em: v("#pr-ab"), prioridade_ate: v("#pr-pr"), fecha_em: v("#pr-fe"), obs: $("#pr-obs").value });
    renderListaOrg(`<div class="msg ok">Lista atualizada.</div>`);
  } catch (e) { alert(e.message); }
}
function prWhats() {
  const d = PR.dados, L = d.lista;
  const ls = (lista, ini = 1) => lista.map((x, i) => `${i + ini}. ${x.nome}`).join("\n");
  copiarTexto(`⚽ *${diaJogoTxt(L.data, L.hora)}*\n\n🧤 *Goleiros*\n${ls(d.goleiros) || "—"}\n\n*Linha (${d.linha.length}/${L.vagas_linha})*\n${ls(d.linha) || "—"}` +
    (d.fila.length + d.filaGol.length ? `\n\n*Fila de espera*\n${ls([...d.filaGol, ...d.fila])}` : "") +
    `\n\n👉 Confirme no app: ${location.origin}/#presenca`);
}
