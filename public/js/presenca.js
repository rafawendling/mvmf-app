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
  PR.dados = null;
  if (!EU || !temPerm("presenca_confirmar", "presenca_gerenciar")) return;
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

async function renderPresencaApp(msg = "") {
  const alvo = $("#presenca");
  alvo.innerHTML = `<p class="note">Carregando…</p>`;
  await carregarPresenca();
  const d = PR.dados;
  if (!d) { alvo.innerHTML = `<div class="msg err">Não consegui carregar a lista.</div>`; return; }
  if (d.desligado) { alvo.innerHTML = `<div class="card"><p class="note">A presença pelo app está desligada. O organizador marca quem vai no sorteio.</p></div>`; return; }
  const L = d.lista, eu = d.eu, confirma = temPerm("presenca_confirmar");
  const sitTxt = {
    nao_aberta: L.abre_em ? `A lista abre ${quandoTxt(L.abre_em)}.` : "A lista ainda não foi aberta pelo organizador.",
    aberta: `Confirme até ${quandoTxt(L.fecha_em)} · fixos têm prioridade até ${quandoTxt(L.prioridade_ate)}.`,
    fechada: "A lista fechou. Dá para desistir até o jogo; para entrar, fale com o organizador.",
    encerrada: "Este jogo já começou.",
  }[L.situacao];
  const meu = eu.vai === true ? (eu.fila ? `<div class="pr-st az">Você está na <b>fila de espera</b> · ${eu.fila}º. Se alguém desistir, você entra.</div>`
      : `<div class="pr-st vd">✅ Você está confirmado${eu.no_gol ? " <b>no gol</b>" : ""} · nº ${eu.posicao} da lista</div>`)
    : eu.vai === false ? `<div class="pr-st">Você marcou que <b>não vai</b>.</div>` : "";
  const pode = confirma && (L.situacao === "aberta" || (L.situacao === "fechada" && eu.vai));
  const botoes = pode ? `<div class="pr-bts">
      <button class="pr-bt ${eu.vai === true ? "sim" : ""}" onclick="prConfirmar(true)" ${L.situacao !== "aberta" ? "disabled" : ""}>✅ Vou</button>
      <button class="pr-bt ${eu.vai === false ? "nao" : ""}" onclick="prConfirmar(false)">❌ Não vou</button></div>
    ${eu.podeGol && eu.vai ? `<label class="pr-gol"><input type="checkbox" ${eu.no_gol ? "checked" : ""} onchange="prConfirmar(true, this.checked)"> 🧤 Vou jogar no gol</label>` : ""}` : "";
  const item = (x, i, fila) => `<div class="pr-li"><span><span class="n">${i + 1}</span><span class="${x.tipo === "Convidado" ? "conv" : ""}">${esc(x.nome)}</span>
      ${x.por_admin ? '<small class="note"> · pelo organizador</small>' : ""}</span>
      <span class="pr-dir"><i>${quandoTxt(x.quando)}</i>${d.gerenciar ? `<button class="x" title="Tirar da lista" onclick="prMarcar(${x.id}, null)">×</button>` : ""}</span></div>`;
  const bloco = (t, lista, fila) => lista.length ? `<div class="pr-tag">${t}</div>${lista.map((x, i) => item(x, i, fila)).join("")}` : "";
  const cont = `<div class="pr-cont"><div><b>${d.linha.length}/${L.vagas_linha}</b><span>LINHA</span></div><div><b>${d.goleiros.length}/${L.vagas_gol}</b><span>GOLEIROS</span></div>
    <div><b>${d.fila.length + d.filaGol.length}</b><span>NA FILA</span></div></div>`;
  let h = `${msg}<div class="card"><h3>${diaJogoTxt(L.data, L.hora)}</h3><p class="note">${sitTxt}</p>${L.obs ? `<div class="msg info">${esc(L.obs)}</div>` : ""}
      ${botoes}${meu}${cont}</div>
    ${blocoPrevisao(L.data)}
    <div class="card">${bloco("Goleiros", d.goleiros)}${bloco(`Linha · ${d.linha.length} de ${L.vagas_linha}`, d.linha)}
      ${bloco("Fila de espera · goleiros", d.filaGol, true)}${bloco("Fila de espera", d.fila, true)}
      ${d.naoVao.length ? `<div class="pr-tag">Não vão</div><p class="note">${d.naoVao.map(x => esc(x.nome)).join(", ")}</p>` : ""}
      ${d.semResposta.length ? `<div class="pr-tag">Ainda não responderam</div><p class="note">${esc(d.semResposta.join(", "))}</p>` : ""}
      ${!d.goleiros.length && !d.linha.length ? `<p class="note">Ninguém confirmou ainda.</p>` : ""}</div>`;
  if (d.gerenciar) h += await painelOrganizador(d);
  alvo.innerHTML = h;
}
async function prConfirmar(vai, noGol) {
  const d = PR.dados;
  if (noGol === undefined) noGol = vai && (d.eu.vai ? d.eu.no_gol : d.eu.goleiroPadrao);
  try { await API("PUT", "/api/presenca", { data: d.lista.data, vai, no_gol: !!noGol }); renderPresencaApp(); }
  catch (e) { renderPresencaApp(`<div class="msg err">${esc(e.message)}</div>`); }
}

/* ---------- organizador ---------- */
const paraLocalInput = iso => { if (!iso) return ""; const d = new Date(iso); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
async function painelOrganizador(d) {
  const L = d.lista;
  if (!PR.jogadores) try { PR.jogadores = (await API("GET", "/api/admin/jogadores")).jogadores.filter(j => j.ativo); } catch (e) { PR.jogadores = []; }
  const marcados = new Set([...d.goleiros, ...d.linha, ...d.fila, ...d.filaGol, ...d.naoVao].map(x => x.id));
  const opts = PR.jogadores.filter(j => !marcados.has(j.id)).map(j => `<option value="${j.id}">${esc(j.nome)}${j.tipo === "Convidado" ? " (convidado)" : ""}</option>`).join("");
  return `<div class="card"><h3>📋 Organizar a lista</h3>
    ${L.situacao === "nao_aberta" ? `<div class="msg info">A lista ainda não abriu para os jogadores. <button class="btn ok peq" onclick="prAbrirAgora()">Abrir agora</button></div>` : ""}
    <div class="form-grid">
      <label class="campo"><span>Marcar por alguém</span><select id="pr-quem"><option value="">Escolha…</option>${opts}</select></label>
      <label class="campo"><span>&nbsp;</span><span style="display:flex;gap:6px"><button class="btn ok peq" onclick="prMarcar(+$('#pr-quem').value, true)">Vai</button>
        <button class="btn sec peq" onclick="prMarcar(+$('#pr-quem').value, true, true)">Vai no gol</button>
        <button class="btn sec peq" onclick="prMarcar(+$('#pr-quem').value, false)">Não vai</button></span></label></div>
    <p class="note">Para quem não usa o app. O × ao lado do nome tira a pessoa da lista.</p>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px">
      ${temPerm("sorteio") ? `<button class="btn dk" onclick="SR.usarListaAoAbrir=true;abrirAba('admin','sorteio')">🎲 Levar para o sorteio</button>` : ""}
      <button class="btn sec" onclick="prWhats()">📋 Copiar lista para o WhatsApp</button></div></div>
  <details class="card cfg-grupo"><summary><h3>⚙️ Vagas e prazos deste jogo</h3><p class="note">Só para ${diaJogoTxt(L.data)}. O padrão de todas as semanas fica em Configurações › Presença.</p></summary>
    <div class="form-grid" style="padding:0 16px">
      <label class="campo"><span>Vagas na linha</span><input id="pr-vl" type="number" min="0" value="${L.vagas_linha}"></label>
      <label class="campo"><span>Vagas de goleiro</span><input id="pr-vg" type="number" min="0" value="${L.vagas_gol}"></label>
      <label class="campo"><span>Abre</span><input id="pr-ab" type="datetime-local" value="${paraLocalInput(L.abre_em)}"></label>
      <label class="campo"><span>Prioridade dos fixos até</span><input id="pr-pr" type="datetime-local" value="${paraLocalInput(L.prioridade_ate)}"></label>
      <label class="campo"><span>Fecha</span><input id="pr-fe" type="datetime-local" value="${paraLocalInput(L.fecha_em)}"></label>
      <label class="campo"><span>Aviso na lista (opcional)</span><input id="pr-obs" value="${esc(L.obs || "")}" placeholder="ex.: jogo no campo 2"></label>
    </div><div style="padding:0 16px"><button class="btn ok" onclick="prSalvarLista()">Salvar</button></div></details>`;
}
async function prMarcar(id, vai, noGol = false) {
  if (!id) return alert("Escolha o jogador.");
  try { await API("PUT", `/api/admin/presenca/${PR.dados.lista.data}`, { jogador_id: id, vai, no_gol: noGol }); renderPresencaApp(); }
  catch (e) { alert(e.message); }
}
async function prAbrirAgora() { await API("PUT", `/api/admin/listas/${PR.dados.lista.data}`, { abrirAgora: true }); renderPresencaApp(); }
async function prSalvarLista() {
  const v = s => $(s).value ? new Date($(s).value).toISOString() : null;
  try {
    await API("PUT", `/api/admin/listas/${PR.dados.lista.data}`, { vagas_linha: $("#pr-vl").value, vagas_gol: $("#pr-vg").value,
      abre_em: v("#pr-ab"), prioridade_ate: v("#pr-pr"), fecha_em: v("#pr-fe"), obs: $("#pr-obs").value });
    renderPresencaApp(`<div class="msg ok">Lista atualizada.</div>`);
  } catch (e) { alert(e.message); }
}
function prWhats() {
  const d = PR.dados, L = d.lista;
  const ls = (lista, ini = 1) => lista.map((x, i) => `${i + ini}. ${x.nome}`).join("\n");
  copiarTexto(`⚽ *${diaJogoTxt(L.data, L.hora)}*\n\n🧤 *Goleiros*\n${ls(d.goleiros) || "—"}\n\n*Linha (${d.linha.length}/${L.vagas_linha})*\n${ls(d.linha) || "—"}` +
    (d.fila.length + d.filaGol.length ? `\n\n*Fila de espera*\n${ls([...d.filaGol, ...d.fila])}` : "") +
    `\n\n👉 Confirme no app: ${location.origin}/#presenca`);
}
