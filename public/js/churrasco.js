/* Churrasco pós-jogo (modulo_churrasco): cada um diz se vai, se bebe e quem leva; quem organiza (permissão churrasco)
   inclui convidados de fora, lança os gastos (geral ou bebida), confirma pagamentos e fecha a conta (rateio direto ou caixa do time). */
const CH = { d: null, conv: null };
const churrascoLigado = () => Number(DADOS?.config?.modulo_churrasco ?? 0) === 1 && !!EU;
const reais = v => "R$ " + (Math.round((v || 0) * 100) / 100).toFixed(2).replace(".", ",").replace(/\B(?=(\d{3})+(?!\d))/g, ".");
async function carregarChurrasco() {
  if (!churrascoLigado()) { CH.d = null; return; }
  try { CH.d = await API("GET", "/api/churrasco"); } catch (e) { CH.d = null; }
}
/* faixa na tela inicial */
function topoChurrasco() {
  const D = CH.d; if (!D?.churrasco) return "";
  const c = D.churrasco, e = D.eu, quando = `${dm(c.data)}${c.local ? " · " + esc(c.local) : ""}`;
  if (c.status === "aberto" && !e.respondeu) return `<div class="ch-faixa"><b>🍖 Churrasco pós-jogo</b><small>${quando}</small>
    <div class="g2"><button class="btn on" onclick="chResponder(true)">✅ Vou</button><button class="btn" onclick="chResponder(false)">Não vou</button></div></div>`;
  const txt = !e.vai ? "Você não vai ao churrasco" : c.status === "fechado" && e.grupo ? `Sua parte: <b>${reais(e.grupo.valor)}</b> · ${e.grupo.pago === 2 ? "pago ✅" : e.grupo.pago ? "pagamento avisado" : "falta pagar"}`
    : `Você vai${e.convidados.length ? ` + ${e.convidados.length} convidado${e.convidados.length > 1 ? "s" : ""}` : ""}${e.bebe ? " · 🍺" : ""}`;
  return `<button class="ch-faixa mini" onclick="abrirAba('churrasco')"><b>🍖 Churrasco ${dm(c.data)}</b><small>${txt}</small><span>›</span></button>`;
}
async function chResponder(vai) {
  try { CH.d = await API("POST", "/api/churrasco/eu", { vai, bebe: CH.d.eu.bebe !== false, convidados: vai ? CH.d.eu.convidados : [] }); }
  catch (e) { return alert(e.message); }
  if ($("#t-churrasco").classList.contains("on")) renderChurrasco(); else { renderInicio(); if (vai) abrirAba("churrasco"); }
}
async function chSalvarEu(mudar) {
  const e = CH.d.eu, b = { vai: e.vai !== false, bebe: e.bebe, convidados: e.convidados.map(c => ({ nome: c.nome, bebe: c.bebe })), ...mudar };
  try { CH.d = await API("POST", "/api/churrasco/eu", b); renderChurrasco(); } catch (err) { alert(err.message); }
}
function chAddConv() {
  const nome = $("#ch-conv-nome").value.trim(); if (!nome) return;
  chSalvarEu({ vai: true, convidados: [...CH.d.eu.convidados.map(c => ({ nome: c.nome, bebe: c.bebe })), { nome, bebe: $("#ch-conv-bebe").checked }] });
}
async function chPaguei() {
  try { CH.d = await API("POST", "/api/churrasco/eu/paguei", {}); renderChurrasco(); } catch (e) { alert(e.message); }
}
/* sugestão de compra (churrascômetro): regras práticas, ajustadas pelas horas */
function churrascometro(n, nb, horas) {
  const carne = n * (horas <= 4 ? 0.4 : horas <= 6 ? 0.5 : 0.6);
  const f = v => v.toFixed(1).replace(".", ",");
  return [`🥩 Carne: ${f(carne * 0.95)} a ${f(carne * 1.1)} kg`, `🌭 Linguiça: ${f(n * 0.1)} kg`,
    `🍺 Cerveja: ${Math.ceil(nb * horas)} latas (${nb} bebem)`, `🥤 Refri/água: ${Math.ceil(n * 0.6 + (n - nb) * 0.6)} L`,
    `🪵 Carvão: ${Math.max(1, Math.ceil(carne / 3))} saco${carne > 3 ? "s" : ""}`, `🧊 Gelo: ${Math.max(1, Math.ceil(nb / 3))} saco${nb > 3 ? "s" : ""}`,
    `🍞 Pão de alho: ${Math.max(1, Math.ceil(n / 6))} pct`];
}
function renderChurrasco() {
  const el = $("#churrasco"), D = CH.d;
  if (!D) { el.innerHTML = `<div class="card"><p class="note">Carregando…</p></div>`; carregarChurrasco().then(() => CH.d && renderChurrasco()); return; }
  if (!D.churrasco) { el.innerHTML = D.gestao ? chFormNovo() : `<div class="card"><p class="note">Nenhum churrasco marcado agora.</p></div>`; return; }
  const c = D.churrasco, e = D.eu, k = D.calc, aberto = c.status === "aberto";
  const sw = (on, acao) => `<button class="ch-sw ${on ? "" : "off"}" onclick="${acao}" aria-pressed="${on}"></button>`;
  // minha participação
  let eu = `<div class="card"><h3>Sua participação</h3>
    ${aberto ? `<div class="g2"><button class="btn ${e.vai ? "ok" : ""}" onclick="chSalvarEu({vai:true})">✅ Vou</button><button class="btn ${e.vai === false ? "rv" : ""}" onclick="chSalvarEu({vai:false, convidados:[]})">Não vou</button></div>` : ""}
    ${e.vai ? `<div class="ch-tg"><span>🍺 Vou beber cerveja<small>a bebida alcoólica é dividida só entre quem bebe</small></span>${aberto ? sw(e.bebe, `chSalvarEu({bebe:${!e.bebe}})`) : e.bebe ? "sim" : "não"}</div>
      <div class="ch-tg col"><span>➕ Meus convidados<small>você paga a parte deles</small></span>
        ${e.convidados.map((g, i) => `<div class="ch-conv">${esc(g.nome)} ${g.bebe ? "🍺" : "🥤"}${aberto ? ` <button class="x" onclick="chSalvarEu({convidados: CH.d.eu.convidados.filter((_, j) => j !== ${i})})">×</button>` : ""}</div>`).join("") || `<small class="note">Nenhum</small>`}
        ${aberto ? `<div class="ch-add"><input id="ch-conv-nome" placeholder="Nome do convidado" maxlength="40"><label><input type="checkbox" id="ch-conv-bebe" checked> bebe</label><button class="btn" onclick="chAddConv()">Incluir</button></div>` : ""}</div>` : ""}
    ${e.grupo && (c.status === "fechado" || k.total) ? `<div class="ch-val"><small>${c.status === "fechado" ? "Sua parte" : "Sua parte até agora"}${e.convidados.length ? ` (você + ${e.convidados.length})` : ""}</small><b>${reais(e.grupo.valor)}</b>
      ${c.pix ? `<div class="ch-pix"><span>Pix: <strong>${esc(c.pix)}</strong></span><button class="btn peq" onclick="navigator.clipboard.writeText(${esc(JSON.stringify(c.pix))}).then(()=>this.textContent='Copiado')">Copiar</button></div>` : ""}
      ${c.status === "fechado" ? (e.grupo.pago === 2 ? `<p class="msg ok">Pagamento confirmado ✅</p>` : e.grupo.pago ? `<p class="note">Você avisou que pagou. Falta quem organiza confirmar.</p>`
        : `<button class="btn ok" onclick="chPaguei()">Já paguei</button>`) : ""}</div>` : ""}</div>`;
  if (!aberto && !e.respondeu) eu = "";
  const vao = D.pessoas.filter(p => p.vai);
  const lista = `<div class="card"><h3>Quem vai (${vao.length})</h3><p class="note">${vao.map(p => esc(p.nome) + (p.trazido_nome ? ` <i>(de ${esc(p.trazido_nome)})</i>` : "")).join(", ") || "Ninguém ainda."}</p></div>`;
  const gastos = D.gastos.length ? `<div class="card"><h3>Gastos e divisão</h3>${D.gastos.map(g => `<div class="ch-it"><span>${esc(g.descricao)}<small>${g.pago_por_nome ? "pago por " + esc(g.pago_por_nome) : ""}</small></span><span>${reais(g.valor)} <i class="tag ${g.tipo}">${g.tipo === "bebida" ? "BEBIDA" : "GERAL"}</i></span>
      ${D.gestao && aberto ? `<button class="x" onclick="chApagarGasto(${g.id})">×</button>` : ""}</div>`).join("")}
    <div class="ch-rat">${c.modo === "fixo" ? `Valor fixo por pessoa <b>${reais(c.valor_fixo)}</b>` : `Geral ${reais(k.geral)} ÷ ${k.n} pessoas <b>${reais(k.pp_geral)}</b><br>Bebida ${reais(k.bebida)} ÷ ${k.nb} que bebem <b>${reais(k.pp_bebida)}</b>
      <hr>🍺 Quem bebe <b>${reais(k.quem_bebe)}</b><br>🥤 Quem não bebe <b>${reais(k.nao_bebe)}</b>`}</div></div>` : "";
  el.innerHTML = `<div class="card ch-cab"><b>🍖 Churrasco ${dm(c.data)}</b><small>${c.local ? esc(c.local) + " · " : ""}${c.status === "fechado" ? "conta fechada" + (c.destino === "caixa" ? " · no caixa do time" : "") : "lista aberta"}</small></div>
    ${eu}${D.gestao ? chGestao() : lista + gastos}`;
}
/* ---------------- quem organiza ---------------- */
function chFormNovo() {
  const prox = (typeof PR !== "undefined" && PR.dados?.lista?.data) || (DADOS.jogos.filter(j => j.status === "escalado").sort((a, b) => b.data.localeCompare(a.data))[0]?.data) || new Date().toISOString().slice(0, 10);
  return `<div class="card"><h3>Marcar churrasco</h3><p class="note">A pergunta "Vai no churrasco?" aparece para todos na tela inicial.</p>
    <label class="campo"><span>Dia</span><input type="date" id="ch-data" value="${prox}"></label>
    <label class="campo"><span>Local</span><input id="ch-local" value="${esc(PV.d?.local ? PV.d.local.split(",")[0] : "")}" maxlength="80"></label>
    <label class="campo"><span>Duração (horas)</span><input type="number" id="ch-horas" value="4" min="1" max="12"></label>
    <label class="campo"><span>Como dividir</span><select id="ch-modo" onchange="$('#ch-fixo-l').hidden=this.value!=='fixo'"><option value="rateio">Gastos divididos (bebida só para quem bebe)</option><option value="fixo">Valor fixo por pessoa</option></select></label>
    <label class="campo" id="ch-fixo-l" hidden><span>Valor por pessoa (R$)</span><input type="number" id="ch-fixo" step="0.01" min="0"></label>
    <label class="campo"><span>Chave Pix para pagar (opcional)</span><input id="ch-pix" maxlength="120" placeholder="chave e nome de quem recebe"></label>
    <button class="btn ok" onclick="chCriar()">🍖 Marcar churrasco</button></div>`;
}
async function chCriar() {
  try { CH.d = await API("POST", "/api/churrasco/admin", { data: $("#ch-data").value, local: $("#ch-local").value, horas: +$("#ch-horas").value,
    modo: $("#ch-modo").value, valor_fixo: +$("#ch-fixo").value, pix: $("#ch-pix").value }); renderChurrasco(); } catch (e) { alert(e.message); }
}
const chAdm = async (m, rota, b) => { try { CH.d = await API(m, `/api/churrasco/admin/${CH.d.churrasco.id}${rota}`, b); renderChurrasco(); } catch (e) { alert(e.message); } };
const chApagarGasto = id => confirm("Apagar este gasto?") && chAdm("DELETE", "/gasto/" + id);
function chGestao() {
  const D = CH.d, c = D.churrasco, k = D.calc, aberto = c.status === "aberto";
  const nomeJ = Object.fromEntries(DADOS.jogadores.map(j => [j.id, j.nome]));
  const pagos = k.grupos.filter(g => g.pago === 2).length;
  const st = g => g.pago === 2 ? `<button class="st pg" onclick="chAdm('PUT','/pago',{chave:'${g.chave}',pago:false})">pago</button>`
    : `<button class="st ${g.pago ? "av" : "ab"}" onclick="chAdm('PUT','/pago',{chave:'${g.chave}',pago:true})">${g.pago ? "avisou · confirmar" : "falta"}</button>`;
  const pessoasDe = g => D.pessoas.filter(p => g.ids.includes(p.id));
  const grupos = k.grupos.map(g => `<div class="ch-gr"><div class="ch-gr-l">${pessoasDe(g).map(p => `<div class="p">${aberto ? `<button class="ic bt" title="Tocar para mudar" onclick="chAdm('PUT','/pessoa/${p.id}',{bebe:${!p.bebe}})">${p.bebe ? "🍺" : "🥤"}</button>` : `<span class="ic">${p.bebe ? "🍺" : "🥤"}</span>`}<span>${esc(p.nome)}${p.trazido_nome ? `<small>convidado de ${esc(p.trazido_nome)}</small>` : !p.jogador_id ? "<small>de fora</small>" : ""}</span>
      ${aberto ? `<button class="x" onclick="confirm('Tirar esta pessoa do churrasco?')&&chAdm('DELETE','/pessoa/${p.id}')">×</button>` : ""}</div>`).join("")}</div>
      <div class="ch-gr-v"><b>${reais(g.valor)}</b>${st(g)}</div></div>`).join("") || `<p class="note">Ninguém confirmou ainda.</p>`;
  const naoVao = D.pessoas.filter(p => !p.vai);
  const dentro = new Set(D.pessoas.filter(p => p.jogador_id).map(p => p.jogador_id));
  const fora = DADOS.jogadores.filter(j => j.ativo && !dentro.has(j.id)).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  const opJ = (lista, vazio) => `<option value="">${vazio}</option>` + lista.map(j => `<option value="${j.id}">${esc(j.nome)}</option>`).join("");
  const todosJ = DADOS.jogadores.filter(j => j.ativo).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  const add = aberto ? `<details class="ch-det"><summary>➕ Incluir pessoa</summary>
      <div class="ch-add"><select id="ch-pj">${opJ(fora, "Do time…")}</select><label><input type="checkbox" id="ch-pj-b" checked> bebe</label><button class="btn" onclick="chAdm('POST','/pessoa',{jogador_id:+$('#ch-pj').value,bebe:$('#ch-pj-b').checked})">Incluir</button></div>
      <div class="ch-add"><input id="ch-pn" placeholder="Convidado de fora (nome)" maxlength="40"><select id="ch-pt">${opJ(todosJ, "trazido por… (opcional)")}</select><label><input type="checkbox" id="ch-pn-b" checked> bebe</label>
        <button class="btn" onclick="chAdm('POST','/pessoa',{nome:$('#ch-pn').value,trazido_por:+$('#ch-pt').value||null,bebe:$('#ch-pn-b').checked})">Incluir</button></div>
      <p class="note">Quem traz o convidado paga a parte dele. Sem "trazido por", o convidado paga a própria parte.</p></details>` : "";
  const gastoForm = aberto ? `<details class="ch-det"><summary>➕ Lançar gasto</summary>
      <div class="ch-add"><input id="ch-gd" placeholder="O que foi comprado" maxlength="60"><input id="ch-gv" type="number" step="0.01" min="0" placeholder="R$"></div>
      <div class="ch-add"><select id="ch-gt"><option value="geral">Geral (todos)</option><option value="bebida">Bebida (só quem bebe)</option></select><select id="ch-gp">${opJ(todosJ, "pago por… (opcional)")}</select>
        <button class="btn" onclick="chAdm('POST','/gasto',{descricao:$('#ch-gd').value,valor:$('#ch-gv').value,tipo:$('#ch-gt').value,pago_por:+$('#ch-gp').value||null})">Lançar</button></div></details>` : "";
  const gastos = `<div class="card"><h3>Gastos (${reais(k.total)})</h3>${D.gastos.map(g => `<div class="ch-it"><span>${esc(g.descricao)}<small>${g.pago_por_nome ? "pago por " + esc(g.pago_por_nome) : ""}</small></span><span>${reais(g.valor)} <i class="tag ${g.tipo}">${g.tipo === "bebida" ? "BEBIDA" : "GERAL"}</i></span>
      ${aberto ? `<button class="x" onclick="chApagarGasto(${g.id})">×</button>` : ""}</div>`).join("") || `<p class="note">Nenhum gasto lançado.</p>`}${gastoForm}
    <div class="ch-rat">${c.modo === "fixo" ? `Valor fixo por pessoa <b>${reais(c.valor_fixo)}</b><br>Arrecadação prevista <b>${reais(k.arrecadar)}</b>` : `Geral ${reais(k.geral)} ÷ ${k.n} pessoas <b>${reais(k.pp_geral)}</b><br>Bebida ${reais(k.bebida)} ÷ ${k.nb} que bebem <b>${reais(k.pp_bebida)}</b>
      <hr>🍺 Quem bebe <b>${reais(k.quem_bebe)}</b><br>🥤 Quem não bebe <b>${reais(k.nao_bebe)}</b>`}</div></div>`;
  const acerto = k.acerto.length ? `<div class="card"><h3>Acerto (rateio direto)</h3>${k.acerto.map(a => `<div class="ch-ac"><span>${esc(a.nome)} (pagou ${reais(a.pagou)})</span><span class="${a.saldo >= 0 ? "r" : "d"}">${a.saldo >= 0 ? "recebe " + reais(a.saldo) : "paga " + reais(-a.saldo)}</span></div>`).join("")}
    <p class="note">Os outros pagam a parte deles para quem tem a receber.</p></div>` : "";
  const fim = aberto ? `<div class="card"><h3>Fechar a conta</h3><p class="note">Depois de fechar, cada um recebe a própria parte e o Pix. Para onde vai o dinheiro?</p>
      <div class="g2"><button class="btn ok" onclick="confirm('Fechar a conta como rateio direto?')&&chAdm('POST','/fechar',{destino:'rateio'})">🤝 Rateio direto</button>
      <button class="btn" onclick="confirm('Fechar a conta pelo caixa do time? Os gastos viram despesas e os pagamentos confirmados viram receitas no Financeiro.')&&chAdm('POST','/fechar',{destino:'caixa'})">💰 Caixa do time</button></div></div>`
    : `<button class="btn sec ch-largo" onclick="confirm('Reabrir a conta?${c.destino === "caixa" ? " Os lançamentos no caixa serão cancelados." : ""}')&&chAdm('POST','/reabrir')">↩ Reabrir a conta</button>`;
  return `<div class="ch-kp"><div><b>${k.n}</b><small>VÃO</small></div><div><b>${k.nb}</b><small>BEBEM</small></div><div><b>${pagos}/${k.grupos.length}</b><small>PAGARAM</small></div></div>
    <div class="card"><h3>Vão (${k.n})</h3>${aberto ? `<p class="note">🍺 bebe · 🥤 não bebe — toque no ícone para mudar.</p>` : ""}${grupos}${add}
      ${naoVao.length ? `<p class="note" style="margin-top:8px">Não vão: ${naoVao.map(p => esc(p.nome)).join(", ")}</p>` : ""}</div>
    <div class="ch-sug"><b>🔥 Sugestão de compra</b> (${k.n} pessoas, ~${c.horas} h)<br>${churrascometro(k.n, k.nb, c.horas).join("<br>")}</div>
    <button class="btn sec ch-largo" onclick="chWhats()">📋 Copiar lista para o WhatsApp</button>
    ${gastos}${acerto}${fim}
    ${aberto ? `<button class="btn sec ch-largo rv" onclick="confirm('Apagar este churrasco com a lista e os gastos?')&&chExcluir()">Apagar churrasco</button>` : ""}`;
}
async function chExcluir() { try { await API("DELETE", `/api/churrasco/admin/${CH.d.churrasco.id}`); CH.d = null; await carregarChurrasco(); renderChurrasco(); } catch (e) { alert(e.message); } }
async function chWhats() {
  const D = CH.d, c = D.churrasco, k = D.calc;
  const t = `🍖 *Churrasco ${dm(c.data)}*${c.local ? " · " + c.local : ""}\n\n` + D.pessoas.filter(p => p.vai).map((p, i) => `${i + 1}. ${p.nome}${p.trazido_nome ? ` (de ${p.trazido_nome})` : ""}${p.bebe ? " 🍺" : ""}`).join("\n")
    + (k.total ? `\n\n💰 Quem bebe: ${reais(k.quem_bebe)} · não bebe: ${reais(k.nao_bebe)}` : "") + (c.pix ? `\nPix: ${c.pix}` : "");
  try { await navigator.clipboard.writeText(t); alert("Lista copiada. Cole no grupo."); } catch (e) { prompt("Copie o texto:", t); }
}
