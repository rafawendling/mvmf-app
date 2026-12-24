/* Financeiro: minha situação, caixa do time, mensalistas, lançamentos e ajustes (cada parte conforme a permissão) */
const FN = { dados: null, adm: null, aba: "resumo", tipo: "mensalidade", previaT: null, mesCat: null };
const MESES_CURTOS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const MESES_LONGOS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const brl = v => "R$ " + Number(v || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const brl0 = v => "R$ " + Number(v || 0).toLocaleString("pt-BR", { maximumFractionDigits: 2 });
const mesTxt = (m, longo) => m === "anterior" ? "saldo anterior" : (longo ? MESES_LONGOS : MESES_CURTOS)[+m.slice(5, 7) - 1] + (longo ? " de " + m.slice(0, 4) : "");
const desdeTxt = m => m === "anterior" ? "de antes do app" : "desde " + mesTxt(m);
const mesChip = m => m === "anterior" ? "ANT" : MESES_CURTOS[+m.slice(5, 7) - 1].toUpperCase();
const finPerm = () => temPerm("fin_propria", "fin_caixa", "fin_todos", "fin_lancar");
const finLigado = () => !!FN.dados?.modulo && finPerm();
/* aceita "70,50", "70.50", "1.200", "1.200,00" e "R$ 70" (mesma regra de valorOk no servidor); texto inválido vira NaN */
function valorDigitado(v) {
  let t = String(v ?? "").replace(/R\$|\s/g, "").replace(/[−–]/g, "-");
  if (!t) return 0;
  if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
  else if (/^-?\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, "");
  return /^-?(\d+\.?\d*|\.\d+)$/.test(t) ? Math.round(Number(t) * 100) / 100 : NaN;
}

async function carregarFin() {
  if (!EU || !finPerm()) { FN.dados = null; return; }
  try { FN.dados = await API("GET", "/api/fin"); } catch (e) { FN.dados = null; }
}
/* texto e cor do botão na tela inicial */
function resumoFin() {
  const D = FN.dados, s = D?.eu?.situacao;
  if (!D?.configurado) return { txt: temPerm("fin_lancar") ? "Falta digitar a situação inicial" : "Em preparação", cls: "" };
  if (s) {
    if (s.emAtraso > 0) return { txt: `${brl(s.emAtraso)} em atraso`, cls: "rv" };
    if (s.doMes > 0) return { txt: `Falta ${brl(s.doMes)} de ${mesTxt(D.mesAtual)}`, cls: "ou" };
    return { txt: s.credito > 0 ? `Em dia · ${brl(s.credito)} adiantado` : "Em dia", cls: "vd" };
  }
  if (D.caixa) return { txt: `Caixa ${brl(D.caixa.saldo)}`, cls: "" };
  return { txt: "Pagamentos e Pix do time", cls: "" };
}

async function renderFin(aba) {
  if (aba) FN.aba = aba;
  const el = $("#financeiro");
  el.innerHTML = `<div class="note">Carregando…</div>`;
  await carregarFin();
  const D = FN.dados;
  if (!D || !D.modulo) { el.innerHTML = `<div class="msg info">O financeiro está desligado.</div>`; return; }
  const abas = [["resumo", "💰 Resumo"]];
  if (temPerm("fin_todos", "fin_lancar")) abas.push(["mensalistas", "👥 Mensalistas"]);
  if (temPerm("fin_lancar")) abas.push(["lancar", "➕ Lançar"], ["ajustes", "⚙️ Ajustes"]);
  if (!abas.some(a => a[0] === FN.aba)) FN.aba = "resumo";
  el.innerHTML = `${abas.length > 1 ? `<div class="subtabs">${abas.map(([k, t]) => `<button class="${FN.aba === k ? "on" : ""}" onclick="renderFin('${k}')">${t}</button>`).join("")}</div>` : ""}
    <div id="fin-corpo"></div>`;
  const c = $("#fin-corpo");
  try {
    if (FN.aba === "resumo") finResumo(c);
    if (FN.aba === "mensalistas") finMensalistas(c);
    if (FN.aba === "lancar" || FN.aba === "ajustes") {
      FN.adm = await API("GET", "/api/admin/fin");
      if (FN.aba === "lancar") finLancar(c); else finAjustes(c);
    }
  } catch (e) { c.innerHTML = `<div class="msg err">${esc(e.message)}</div>`; }
}

/* ---------------------------------------------------------------- resumo: minha situação + caixa */
function chipsMeses(meses, adiantados = []) {
  const todos = [...meses.filter(m => m.situacao !== "sem"), ...adiantados.map(a => ({ mes: a.mes, situacao: a.pago >= a.valor ? "pago" : "parcial", adiantado: true, falta: a.valor - a.pago }))].slice(-7);
  return `<div class="fn-chips">${todos.map(m => {
    const cls = m.situacao === "pago" ? "ok" : m.situacao === "parcial" ? (m.vencido ? "parc" : "parc-f") : m.situacao === "aberto" ? (m.vencido ? "at" : "fut") : "sus";
    const tit = m.situacao === "parcial" ? `faltam ${brl(m.falta)}` : m.situacao === "suspensa" ? "suspensa" : m.situacao === "encerrada" ? "encerrada" : m.adiantado ? "adiantado" : m.situacao;
    return `<span class="fn-chip ${cls}" title="${tit}">${mesChip(m.mes)}</span>`;
  }).join("")}</div>`;
}
function textoSituacao(s, D) {
  const falt = s.meses.filter(m => m.vencido && m.falta > 0);
  if (s.emAtraso > 0) return { cls: "at", t: `${brl(s.emAtraso)} em atraso`, d: "Faltam " + falt.map(m => `${brl0(m.falta)} de ${mesTxt(m.mes, false).replace("saldo anterior", "antes do app")}`).join(" e ") };
  if (s.doMes > 0) return { cls: "fut", t: "Em dia", d: `Falta ${brl(s.doMes)} de ${mesTxt(D.mesAtual)} (vence no último dia do mês).` };
  if (s.credito > 0) return { cls: "ok", t: "Em dia", d: `${brl(s.credito)} adiantados${s.adiantados.length ? ` (até ${mesTxt(s.adiantados.at(-1).mes)})` : ""}.` };
  return { cls: "ok", t: "Em dia", d: s.valorAtual ? `Mensalidade de ${brl(s.valorAtual)}.` : "Sem mensalidade ativa." };
}
function blocoPix(D) {
  if (!D.pix.chave) return `<p class="note">A chave Pix do time ainda não foi cadastrada.</p>`;
  return `<button class="btn sec fn-pix" onclick="copiarPix()">📋 Copiar chave Pix do time</button>
    <p class="note" style="text-align:center;margin-top:6px">${esc(D.pix.chave)}${D.pix.nome ? ` · ${esc(D.pix.nome)}` : ""}</p>`;
}
async function copiarPix() {
  const k = FN.dados.pix.chave;
  try { await navigator.clipboard.writeText(k); alert("Chave Pix copiada: " + k); } catch (e) { prompt("Copie a chave Pix:", k); }
}
function finResumo(c) {
  const D = FN.dados, h = [];
  if (!D.configurado) h.push(`<div class="msg info">${temPerm("fin_lancar") ? `Para começar, digite a situação inicial em <a href="#" onclick="renderFin('ajustes');return false">⚙️ Ajustes</a>: data de corte, saldo do caixa e quanto cada mensalista deve ou tem adiantado.`
    : "O financeiro ainda está sendo preparado pelo tesoureiro."}</div>`);
  if (D.eu && (D.eu.situacao || D.eu.pagamentos.length)) {
    const s = D.eu.situacao;
    if (s) {
      const t = textoSituacao(s, D);
      h.push(`<div class="card"><div class="fn-sit ${t.cls}"><b>${t.t}</b><span>${esc(t.d)}</span></div>
        ${chipsMeses(s.meses, s.adiantados)}
        <p class="note">Cada mês vence no último dia. O pagamento quita primeiro o mês mais antigo.${s.valorAtual ? ` Sua mensalidade: ${brl(s.valorAtual)}.` : ""}</p>
        ${blocoPix(D)}</div>`);
    } else h.push(`<div class="card"><h3>Pix do time</h3>${blocoPix(D)}</div>`);
    if (D.eu.pagamentos.length) h.push(`<div class="card"><h3>Meus pagamentos</h3>${D.eu.pagamentos.map(p => `<div class="fn-li"><span>${dm(p.data)}${p.forma ? " · " + esc(p.forma) : ""}${p.tipo === "convidado" ? " · convidado" : p.tipo === "receita" ? " · churrasco" : ""}</span><b>${brl(p.valor)}</b></div>`).join("")}</div>`);
  } else if (D.pix.chave) h.push(`<div class="card"><h3>Pix do time</h3>${blocoPix(D)}</div>`);
  if (D.caixa) h.push(blocoCaixa(D));
  c.innerHTML = h.join("") || `<p class="note">Nada para mostrar ainda.</p>`;
}
function blocoCaixa(D) {
  const C = D.caixa, gestao = temPerm("fin_todos", "fin_lancar");
  if (!FN.mesCat) FN.mesCat = D.mesAtual;
  const M = C.porMes.find(m => m.mes === FN.mesCat) || C.porMes.at(-1);
  const maxCat = Math.max(1, ...M.categorias.map(x => x.valor));
  const maxMes = Math.max(1, ...C.porMes.flatMap(m => [m.entradas, m.saidas]));
  const ult6 = C.porMes.slice(-6);
  return `<div class="card"><h3>💼 Caixa do time</h3>
    <div class="fn-saldo"><span>SALDO EM CAIXA</span><b>${brl(C.saldo)}</b></div>
    <div class="fn-dois">${gestao ? `<div><span>A RECEBER (ATRASOS)</span><b class="rv">${brl0(C.aReceber)}</b></div>` : `<div><span>ENTROU EM ${MESES_CURTOS[+M.mes.slice(5) - 1].toUpperCase()}</span><b class="vd">${brl0(M.entradas)}</b></div>`}
      <div><span>DESPESAS EM ABERTO</span><b>${brl0(C.totalAbertas)}</b></div></div>
    ${C.abertas.length ? `<div class="pr-tag">Despesas em aberto</div>${C.abertas.map(a => `<div class="fn-li"><span>${esc(a.descricao || a.categoria)}<i>${a.vencimento ? " vence " + dm(a.vencimento) : ""}</i></span><b>${brl(a.valor)}</b></div>`).join("")}
      <p class="note">Saldo depois de pagar o que está em aberto: <b>${brl(C.saldo - C.totalAbertas)}</b></p>` : ""}
    <div class="pr-tag">Entradas e saídas por mês</div>
    <div class="fn-barras">${ult6.map(m => `<button class="${m.mes === M.mes ? "on" : ""}" onclick="FN.mesCat='${m.mes}';finResumo($('#fin-corpo'))">
      <div class="b"><i class="e" style="height:${Math.round(m.entradas / maxMes * 100)}%"></i><i class="s" style="height:${Math.round(m.saidas / maxMes * 100)}%"></i></div><span>${MESES_CURTOS[+m.mes.slice(5) - 1]}</span></button>`).join("")}</div>
    <div class="legend"><span><i class="fn-q e"></i>entrou</span><span><i class="fn-q s"></i>saiu</span></div>
    <div class="pr-tag">${mesTxt(M.mes, true)} por categoria</div>
    ${M.categorias.length ? M.categorias.map(x => `<div class="fn-cat"><div><span>${esc(x.nome)}</span><b class="${x.tipo === "receita" ? "vd" : "rv"}">${x.tipo === "receita" ? "" : "− "}${brl0(x.valor)}</b></div>
      <div class="bar"><i class="${x.tipo}" style="width:${Math.round(x.valor / maxCat * 100)}%"></i></div></div>`).join("") : `<p class="note">Nada lançado neste mês.</p>`}
    <div class="fn-dois"><div><span>ENTROU</span><b class="vd">${brl0(M.entradas)}</b></div><div><span>SAIU</span><b class="rv">${brl0(M.saidas)}</b></div></div>
    ${C.gastosAno.length ? `<p class="note">Maiores gastos do ano: ${C.gastosAno.map(g => `${esc(g.nome.toLowerCase())} (${brl0(g.valor)})`).join(", ")}.</p>` : ""}
    ${gestao && temPerm("fin_lancar") ? `<div class="fn-dois bts"><button class="btn ok" onclick="FN.tipo='mensalidade';renderFin('lancar')">➕ Pagamento</button><button class="btn sec" onclick="FN.tipo='despesa';renderFin('lancar')">➖ Despesa</button></div>` : ""}
  </div>`;
}

/* ---------------------------------------------------------------- mensalistas (tesoureiro) */
function finMensalistas(c) {
  const D = FN.dados, T = D.todos || [];
  const atr = T.filter(x => x.emAtraso > 0), mes = T.filter(x => !x.emAtraso && x.doMes > 0), dia = T.filter(x => !x.emAtraso && !x.doMes);
  const linha = x => `<div class="fn-li"><span>${esc(x.nome)} <i>${x.emAtraso ? `${desdeTxt(x.desde)}${x.mesesAtraso > 1 ? ` · ${x.mesesAtraso} meses` : ""}` : x.credito ? `${brl0(x.credito)} adiantado` : x.statusAtual && x.statusAtual !== "ativa" ? x.statusAtual : ""}</i></span>
    <b class="${x.emAtraso ? "rv" : x.doMes ? "" : "vd"}">${x.emAtraso ? brl(x.emAtraso) : x.doMes ? brl(x.doMes) : "em dia"}</b></div>${x.emAtraso ? chipsMeses(x.meses) : ""}`;
  c.innerHTML = !D.configurado ? `<div class="msg info">Digite a situação inicial em ⚙️ Ajustes.</div>` : `
    <div class="card"><h3>Atrasados · ${atr.length}</h3>${atr.length ? atr.map(linha).join("") + `<button class="btn sec fn-pix" onclick="cobrancaWhats()">📲 Copiar cobrança para o WhatsApp</button>` : `<p class="note">Ninguém em atraso. 🎉</p>`}</div>
    ${mes.length ? `<div class="card"><h3>Falta pagar ${mesTxt(D.mesAtual)} · ${mes.length}</h3><p class="note">Ainda não venceu (vence no último dia do mês).</p>${mes.map(linha).join("")}</div>` : ""}
    <div class="card"><h3>Em dia · ${dia.length}</h3>${dia.map(linha).join("") || `<p class="note">—</p>`}</div>`;
}
function cobrancaWhats() {
  const D = FN.dados, atr = D.todos.filter(x => x.emAtraso > 0);
  const t = `💰 *MVMF · mensalidades em aberto*\n\n${atr.map(x => `• ${x.nome}: ${brl(x.emAtraso)} (${desdeTxt(x.desde)})`).join("\n")}\n\n${D.pix.chave ? `Pix: ${D.pix.chave}${D.pix.nome ? " (" + D.pix.nome + ")" : ""}\n` : ""}Mandem o comprovante para o tesoureiro. Valeu! ⚽`;
  copiarTexto(t);
}

/* ---------------------------------------------------------------- lançar */
const TIPOS_LANC = [["mensalidade", "Mensalidade"], ["convidado", "Convidado"], ["receita", "Outra receita"], ["despesa", "Despesa"]];
function finLancar(c) {
  const A = FN.adm, t = FN.tipo;
  const mensalistas = new Set(A.regras.map(r => r.jogador_id).concat(Object.keys(A.saldos).map(Number)));
  const pessoas = t === "mensalidade" ? A.jogadores.filter(j => mensalistas.has(j.id) || j.tipo === "Fixo") : A.jogadores.filter(j => j.tipo !== "Fixo").concat(A.jogadores.filter(j => j.tipo === "Fixo"));
  const cats = A.categorias.filter(x => x.tipo === t && x.ativo);
  const formas = ["Pix", "Dinheiro", "Outro"];
  c.innerHTML = `${!A.corte && t === "mensalidade" ? `<div class="msg info">Digite primeiro a situação inicial em ⚙️ Ajustes, para o app saber de onde partir.</div>` : ""}
  <div class="card">
    <div class="fn-seg">${TIPOS_LANC.map(([k, n]) => `<button class="${t === k ? "on" : ""}" onclick="FN.tipo='${k}';finLancar($('#fin-corpo'))">${n}</button>`).join("")}</div>
    ${t === "mensalidade" || t === "convidado" ? `<label class="campo"><span>${t === "convidado" ? "Convidado" : "Quem pagou"}</span>
        <select id="ln-j" onchange="finPrevia()"><option value="">Escolha…</option>${pessoas.map(j => `<option value="${j.id}">${esc(j.nome)}${t === "convidado" && j.tipo === "Fixo" ? " (fixo)" : ""}</option>`).join("")}</select></label>`
      : `<label class="campo"><span>Categoria</span><select id="ln-c"><option value="">Escolha…</option>${cats.map(x => `<option value="${x.id}">${esc(x.nome)}</option>`).join("")}</select></label>`}
    <div class="form-grid"><label class="campo"><span>Valor (R$)</span><input id="ln-v" inputmode="decimal" placeholder="0,00" oninput="finPrevia()"></label>
      <label class="campo"><span>Data${t === "despesa" ? " (do pagamento)" : ""}</span><input id="ln-d" type="date" value="${A.hoje}"></label></div>
    ${t === "despesa" ? `<label class="pr-gol"><input type="checkbox" id="ln-ab" onchange="$('#ln-venc').hidden=!this.checked"> Ainda não foi paga (fica em aberto)</label>
      <label class="campo" id="ln-venc" hidden><span>Vencimento</span><input id="ln-vc" type="date"></label>` : ""}
    <label class="campo"><span>Forma</span><select id="ln-f">${formas.map(f => `<option>${f}</option>`).join("")}</select></label>
    ${t === "receita" || t === "despesa" || t === "convidado" ? `<label class="campo"><span>Descrição ${t === "convidado" ? "(opcional, ex.: jogo de 19/12)" : ""}</span><input id="ln-ds" maxlength="120" placeholder="${t === "despesa" ? "Quadra de dezembro" : t === "receita" ? "Patrocínio da padaria" : ""}"></label>` : ""}
    <div id="ln-previa"></div>
    <button class="btn ok fn-pix" onclick="finSalvarLanc()">Salvar ${t === "despesa" ? "despesa" : t === "receita" ? "receita" : "pagamento"}</button><div id="ln-msg"></div>
  </div>
  <div class="card"><h3>Últimos lançamentos</h3>${A.lancamentos.length ? A.lancamentos.slice(0, 60).map(l => `<div class="fn-li">
      <span>${dm(l.data)} · ${l.tipo === "mensalidade" ? esc(l.nome) : l.tipo === "convidado" ? `${esc(l.nome)} <i>convidado</i>` : esc(l.descricao || l.categoria)}
        <i>${l.tipo === "receita" || l.tipo === "despesa" ? esc(l.categoria) : ""}${l.forma ? " · " + esc(l.forma) : ""}${l.tipo === "despesa" && !l.pago ? " · em aberto" + (l.vencimento ? " até " + dm(l.vencimento) : "") : ""}</i></span>
      <span class="fn-dir"><b class="${l.tipo === "despesa" ? "rv" : "vd"}">${l.tipo === "despesa" ? "− " : ""}${brl(l.valor)}</b>
        ${l.tipo === "despesa" && !l.pago ? `<button class="btn sec mini-bt" onclick="finPagarDespesa(${l.id})">Paguei</button>` : ""}
        <button class="x" title="Cancelar lançamento" onclick="finCancelar(${l.id})">×</button></span></div>`).join("") : `<p class="note">Nenhum lançamento ainda.</p>`}</div>`;
}
function finPrevia() {
  clearTimeout(FN.previaT);
  const alvo = $("#ln-previa");
  if (FN.tipo !== "mensalidade" || !alvo) return;
  const j = $("#ln-j").value, v = valorDigitado($("#ln-v").value);
  if (!j || !(v > 0)) { alvo.innerHTML = ""; return; }
  FN.previaT = setTimeout(async () => {
    const r = await API("GET", `/api/admin/fin/previa?jogador=${j}&valor=${v}`).catch(() => null);
    if (!r || !r.itens.length && !r.resto) { alvo.innerHTML = ""; return; }
    const d = r.depois;
    alvo.innerHTML = `<div class="fn-previa"><b>Como fica</b>
      ${r.itens.map(i => `<div><span>${i.mes === "anterior" ? (i.quita ? "Quita o saldo anterior" : "Abate do saldo anterior") : i.adianta ? `Adianta ${mesTxt(i.mes)}` : (i.quita ? `Quita ${mesTxt(i.mes)}` : `Paga parte de ${mesTxt(i.mes)}`)}</span><b>${brl(i.valor)}</b></div>`).join("")}
      ${r.resto > 0 ? `<div><span>Fica de crédito</span><b>${brl(r.resto)}</b></div>` : ""}
      <div class="dep"><span>Depois</span><b class="${d.emAtraso ? "rv" : "vd"}">${d.emAtraso ? `ainda ${brl(d.emAtraso)} em atraso` : d.doMes ? `em dia · falta ${brl(d.doMes)} de ${mesTxt(FN.adm.mesAtual)}` : d.credito > 0 ? `em dia · ${brl(d.credito)} adiantado` : "em dia"}</b></div></div>`;
  }, 250);
}
async function finSalvarLanc() {
  const t = FN.tipo, b = { tipo: t, valor: valorDigitado($("#ln-v").value), data: $("#ln-d").value, forma: $("#ln-f")?.value, descricao: $("#ln-ds")?.value };
  if (t === "mensalidade" || t === "convidado") b.jogador_id = $("#ln-j").value; else b.categoria_id = $("#ln-c").value;
  if (t === "despesa" && $("#ln-ab").checked) { b.pago = false; b.vencimento = $("#ln-vc").value || null; }
  try {
    await API("POST", "/api/admin/fin/lancamentos", b);
    FN.adm = await API("GET", "/api/admin/fin");
    finLancar($("#fin-corpo"));
    $("#ln-msg").innerHTML = `<div class="msg ok">Lançado: ${brl(b.valor)}.</div>`;
    carregarFin();
  } catch (e) { $("#ln-msg").innerHTML = `<div class="msg err">${esc(e.message)}</div>`; }
}
async function finPagarDespesa(id) {
  const d = prompt("Data do pagamento (dd/mm/aaaa):", FN.adm.hoje.split("-").reverse().join("/"));
  if (!d) return;
  const [dd, mm, aa] = d.split("/");
  try { await API("PUT", "/api/admin/fin/lancamentos/" + id, { data: `${aa}-${mm?.padStart(2, "0")}-${dd?.padStart(2, "0")}` }); renderFin("lancar"); }
  catch (e) { alert(e.message); }
}
async function finCancelar(id) {
  if (!confirm("Cancelar este lançamento? Ele deixa de contar no caixa e na situação de quem pagou.")) return;
  await API("DELETE", "/api/admin/fin/lancamentos/" + id); renderFin("lancar");
}

/* ---------------------------------------------------------------- ajustes: situação inicial, mensalidades, Pix e categorias */
function finAjustes(c) {
  const A = FN.adm;
  const regras = id => A.regras.filter(r => r.jogador_id === id);
  const valorInicial = id => { const r = regras(id).find(x => x.desde === A.primeiroMes); return r && r.status === "ativa" ? r.valor : ""; };
  const lista = A.jogadores.filter(j => j.tipo === "Fixo" || regras(j.id).length || A.saldos[j.id] != null);
  const num = v => v === "" || v == null ? "" : String(v).replace(".", ",");
  c.innerHTML = `<div class="card"><h3>🔑 Chave Pix do time</h3><p class="note">É a que aparece no botão “Copiar chave Pix” e na cobrança do WhatsApp.</p>
    <div class="form-grid"><label class="campo"><span>Chave</span><input id="px-k" value="${esc(A.pix.chave)}" placeholder="celular, e-mail, CPF ou aleatória"></label>
      <label class="campo"><span>Nome de quem recebe</span><input id="px-n" value="${esc(A.pix.nome)}"></label></div>
    <button class="btn ok" onclick="finSalvarPix()">Salvar Pix</button><span id="px-msg"></span></div>

  <details class="card cfg-grupo" ${A.corte ? "" : "open"}><summary><h3>📌 Situação inicial</h3><p class="note">${A.corte ? `Corte em ${dm(A.corte)}/${A.corte.slice(0, 4)} · o app cobra a partir de ${mesTxt(A.primeiroMes, true)}.` : "Feita uma vez, para o app saber de onde partir."}</p></summary><div class="fn-det">
    <p class="note">O valor de atraso ou crédito vale <b>até a data de corte</b>. O app cobra as mensalidades a partir do mês seguinte. Use a data de corte no último dia de um mês (ex.: 30/11).</p>
    <div class="form-grid"><label class="campo"><span>Data de corte</span><input id="in-corte" type="date" value="${A.corte}"></label>
      <label class="campo"><span>Saldo do caixa nessa data (R$)</span><input id="in-caixa" inputmode="decimal" value="${num(A.caixaInicial)}"></label></div>
    <div class="fn-todos"><span>Mensalidade de todos:</span><input id="in-todos" inputmode="decimal" placeholder="70,00"><button class="btn sec mini-bt" onclick="document.querySelectorAll('.in-val').forEach(i=>{if(!i.value)i.value=$('#in-todos').value})">Preencher vazios</button></div>
    <div class="tbl"><table class="fn-tab"><thead><tr><th style="text-align:left">Mensalista</th><th>R$/mês</th><th>Situação no corte</th></tr></thead><tbody>
      ${lista.map(j => `<tr data-j="${j.id}"><td style="text-align:left">${esc(j.nome)}${j.tipo !== "Fixo" ? ` <i class="note">${esc(j.tipo)}</i>` : ""}</td>
        <td><input class="in-val" inputmode="decimal" value="${num(valorInicial(j.id))}" placeholder="0"></td>
        <td class="in-sit"><select class="in-tp" onchange="finTipoSaldo(this)">${[["0", "Em dia"], ["-1", "Deve"], ["1", "Tem crédito"]].map(([k, t]) => `<option value="${k}" ${k === String(Math.sign(A.saldos[j.id] || 0)) ? "selected" : ""}>${t}</option>`).join("")}</select>
          <input class="in-sal" inputmode="decimal" value="${A.saldos[j.id] ? num(Math.abs(A.saldos[j.id])) : ""}" placeholder="R$" ${A.saldos[j.id] ? "" : "hidden"}></td></tr>`).join("")}
    </tbody></table></div>
    <p class="note">Quem está em atraso: escolha <b>Deve</b> e digite o valor. Quem pagou adiantado: <b>Tem crédito</b>. Mensalidade vazia = não é mensalista.</p>
    <button class="btn ok" onclick="finSalvarInicio()">Salvar situação inicial</button><div id="in-msg"></div></div></details>

  <details class="card cfg-grupo"><summary><h3>👥 Mudar mensalidade</h3><p class="note">Valor diferente, suspender ou encerrar a cobrança a partir de um mês.</p></summary><div class="fn-det">
    <div class="form-grid"><label class="campo"><span>Quem</span><select id="ms-j">${lista.map(j => `<option value="${j.id}">${esc(j.nome)}</option>`).join("")}</select></label>
      <label class="campo"><span>A partir de</span><input id="ms-m" type="month" value="${A.mesAtual}"></label>
      <label class="campo"><span>Situação</span><select id="ms-s" onchange="$('#ms-vl').hidden=this.value!=='ativa'"><option value="ativa">Ativa</option><option value="suspensa">Suspensa</option><option value="encerrada">Encerrada</option></select></label>
      <label class="campo" id="ms-vl"><span>Valor (R$)</span><input id="ms-v" inputmode="decimal"></label></div>
    <button class="btn ok" onclick="finSalvarMensalidade()">Salvar</button><div id="ms-msg"></div>
    <div class="pr-tag">Histórico</div>
    ${lista.filter(j => regras(j.id).length).map(j => `<div class="fn-li"><span>${esc(j.nome)}</span><span class="fn-hist">${regras(j.id).map(r =>
      `<i>${mesTxt(r.desde)}/${r.desde.slice(2, 4)}: ${r.status === "ativa" ? brl0(r.valor) : r.status} <button class="x" onclick="finExcluirRegra(${r.id})">×</button></i>`).join("")}</span></div>`).join("") || `<p class="note">Nenhuma mensalidade cadastrada.</p>`}
  </div></details>

  <details class="card cfg-grupo"><summary><h3>🏷️ Categorias</h3><p class="note">Para organizar as receitas e despesas. Pode criar novas.</p></summary><div class="fn-det">
    ${["despesa", "receita"].map(tp => `<div class="pr-tag">${tp === "despesa" ? "Despesas" : "Receitas"}</div>
      <div class="fn-cats">${A.categorias.filter(x => x.tipo === tp).map(x => `<label class="fn-catit ${x.ativo ? "" : "off"}"><input type="checkbox" ${x.ativo ? "checked" : ""} onchange="finCategoriaAtiva(${x.id}, this.checked)">${esc(x.nome)}</label>`).join("")}</div>`).join("")}
    <div class="form-grid"><label class="campo"><span>Nova categoria</span><input id="ct-n" maxlength="40"></label>
      <label class="campo"><span>Tipo</span><select id="ct-t"><option value="despesa">Despesa</option><option value="receita">Receita</option></select></label></div>
    <button class="btn ok" onclick="finNovaCategoria()">Adicionar</button><div id="ct-msg"></div>
    <p class="note">Desmarcar esconde a categoria nos lançamentos novos (os antigos continuam com ela).</p>
  </div></details>`;
}
async function finSalvarPix() {
  try { await API("PUT", "/api/admin/fin/pix", { chave: $("#px-k").value, nome: $("#px-n").value }); $("#px-msg").innerHTML = ` <span class="note">Salvo.</span>`; }
  catch (e) { alert(e.message); }
}
function finTipoSaldo(sel) {
  const i = sel.parentNode.querySelector(".in-sal"); i.hidden = sel.value === "0";
  if (i.hidden) i.value = ""; else i.focus();
}
async function finSalvarInicio() {
  try {
    const caixa = valorDigitado($("#in-caixa").value);
    if (isNaN(caixa)) throw new Error("O saldo do caixa não é um número válido.");
    const mensalistas = [...document.querySelectorAll(".fn-tab tbody tr")].map(tr => {
      const nome = tr.cells[0].textContent.trim(), tp = +tr.querySelector(".in-tp").value;
      const valor = valorDigitado(tr.querySelector(".in-val").value), saldo = Math.abs(valorDigitado(tr.querySelector(".in-sal").value));
      if (isNaN(valor) || valor < 0) throw new Error(`A mensalidade de ${nome} não é um valor válido.`);
      if (tp && !(saldo > 0)) throw new Error(`Digite quanto ${nome} ${tp < 0 ? "deve" : "tem de crédito"}.`);
      return { jogador_id: +tr.dataset.j, valor, saldo: tp * saldo || 0 };
    });
    const r = await API("PUT", "/api/admin/fin/inicio", { data_corte: $("#in-corte").value, caixa_inicial: caixa, mensalistas });
    FN.adm = await API("GET", "/api/admin/fin"); finAjustes($("#fin-corpo"));
    $(".cfg-grupo").open = true;
    $("#in-msg").innerHTML = `<div class="msg ok">Situação inicial salva. O app cobra a partir de ${mesTxt(r.primeiroMes, true)}.</div>`;
  } catch (e) { $("#in-msg").innerHTML = `<div class="msg err">${esc(e.message)}</div>`; }
}
async function finSalvarMensalidade() {
  try {
    await API("PUT", "/api/admin/fin/mensalidades/" + $("#ms-j").value, { desde: $("#ms-m").value, status: $("#ms-s").value, valor: valorDigitado($("#ms-v").value) });
    FN.adm = await API("GET", "/api/admin/fin"); finAjustes($("#fin-corpo"));
    document.querySelectorAll(".cfg-grupo")[1].open = true;
    $("#ms-msg").innerHTML = `<div class="msg ok">Mensalidade atualizada.</div>`;
  } catch (e) { $("#ms-msg").innerHTML = `<div class="msg err">${esc(e.message)}</div>`; }
}
async function finExcluirRegra(id) {
  if (!confirm("Excluir esta mudança de mensalidade?")) return;
  await API("DELETE", "/api/admin/fin/regras/" + id);
  FN.adm = await API("GET", "/api/admin/fin"); finAjustes($("#fin-corpo")); document.querySelectorAll(".cfg-grupo")[1].open = true;
}
async function finCategoriaAtiva(id, on) { await API("PUT", "/api/admin/fin/categorias/" + id, { ativo: on }); FN.adm.categorias.find(x => x.id === id).ativo = on ? 1 : 0; }
async function finNovaCategoria() {
  try {
    await API("POST", "/api/admin/fin/categorias", { nome: $("#ct-n").value, tipo: $("#ct-t").value });
    FN.adm = await API("GET", "/api/admin/fin"); finAjustes($("#fin-corpo")); document.querySelectorAll(".cfg-grupo")[2].open = true;
  } catch (e) { $("#ct-msg").innerHTML = `<div class="msg err">${esc(e.message)}</div>`; }
}
