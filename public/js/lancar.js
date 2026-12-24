/* Lançamento de jogos (área do administrador) — escalação, goleiros, gols, gols contra e advertências */
const LC = (() => {
  const RASCUNHO = "mvmf-rascunho-jogo";
  let el = null, BASE = null, J = null, api = null;

  const hoje = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
  const fmt = iso => iso.split("-").reverse().join("/");
  const novoJogo = data => ({ data: data || hoje(), azul: [], verde: [], novos: [], obs: "", editando: false });
  const guardar = () => { try { localStorage.setItem(RASCUNHO, JSON.stringify(J)); } catch (e) {} };
  const tipoDe = nome => (BASE.jogadores.find(x => x.nome === nome) || J.novos.find(x => x.nome === nome) || {}).tipo || "Fixo";
  const status = data => (BASE.jogos.find(j => j.data === data) || {}).status;

  function placar() {
    const s = (t, o) => J[t].reduce((a, p) => a + (+p.gols || 0), 0) + J[o].reduce((a, p) => a + (+p.gc || 0), 0);
    return [s("azul", "verde"), s("verde", "azul")];
  }
  function disponiveis() {
    const usados = new Set([...J.azul, ...J.verde].map(p => p.nome));
    const todos = [...BASE.jogadores.filter(j => j.ativo), ...J.novos.filter(n => !BASE.jogadores.some(b => b.nome === n.nome))];
    return todos.filter(p => !usados.has(p.nome)).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  }

  function timeHTML(k) {
    const lista = J[k], disp = disponiveis(), nomeT = k === "azul" ? "Azul" : "Verde";
    const opt = t => disp.filter(p => p.tipo === t).map(p => `<option>${esc(p.nome)}</option>`).join("");
    return `<div class="card time-card ${k}">
      <h3>${nomeT} <small>${lista.length} jogadores</small></h3>
      ${lista.length ? "" : `<div class="vazio">Adicione os jogadores abaixo. Marque o goleiro com 🧤.</div>`}
      ${lista.map((p, i) => `<div class="lp">
        <div class="l1">
          <button class="gk ${p.goleiro ? "on" : ""}" title="Goleiro" onclick="LC.gk('${k}',${i})">🧤</button>
          <span class="nm ${tipoDe(p.nome) === "Convidado" ? "conv" : ""}">${esc(p.nome)}</span>
          <input class="cam" type="number" inputmode="numeric" placeholder="nº" value="${esc(p.camisa)}" onchange="LC.campo('${k}',${i},'camisa',this.value)">
          <span class="step"><button onclick="LC.inc('${k}',${i},'gols',-1)">−</button><b>${p.gols || 0}</b><button onclick="LC.inc('${k}',${i},'gols',1)">+</button></span>
        </div>
        <div class="l2">
          <span>Gol contra</span><span class="step"><button onclick="LC.inc('${k}',${i},'gc',-1)">−</button><b>${p.gc || 0}</b><button onclick="LC.inc('${k}',${i},'gc',1)">+</button></span>
          <label><input type="checkbox" ${p.adv ? "checked" : ""} onchange="LC.campo('${k}',${i},'adv',this.checked)">Advertência</label>
          <button class="rm" onclick="LC.rm('${k}',${i})">remover</button>
        </div></div>`).join("")}
      <div class="add">
        <select id="sel-${k}" onchange="if(this.value==='__novo')LC.abrirNovo('${k}')">
          <option value="">+ Adicionar jogador…</option>
          <optgroup label="Fixos">${opt("Fixo")}</optgroup>
          <optgroup label="Convidados">${opt("Convidado")}</optgroup>
          <option value="__novo">➕ Jogador novo (não cadastrado)…</option>
        </select>
        <button class="btn" onclick="LC.add('${k}')">Adicionar</button>
      </div>
      <div class="novo" id="novo-${k}">
        <input id="nn-${k}" placeholder="Nome do jogador novo">
        <select id="nt-${k}"><option>Convidado</option><option>Fixo</option></select>
        <button class="btn" onclick="LC.addNovo('${k}')">OK</button>
      </div>
    </div>`;
  }

  function render(msg = "") {
    const [a, v] = placar();
    const st = status(J.data);
    el.innerHTML = `<div class="lanc">
      <div class="placar"><div class="t a">AZUL</div><div class="sc">${a} x ${v}</div><div class="t v">VERDE</div></div>
      <div class="card" style="margin-bottom:12px">
        <div class="form-grid">
          <label class="campo"><span>Data do jogo</span><input type="date" value="${J.data}" onchange="LC.mudarData(this.value)"></label>
          <label class="campo"><span>Observação (opcional)</span><input value="${esc(J.obs)}" placeholder="ex.: chuva" onchange="LC.obs(this.value)"></label>
        </div>
        ${st && !J.editando ? `<div class="msg info">Já existe um jogo ${st === "escalado" ? "<b>em andamento</b> (só escalação)" : "lançado"} em ${fmt(J.data)}.
            <button class="btn sec peq" style="margin-left:6px" onclick="LC.abrir()">Abrir esse jogo</button></div>` : ""}
        ${J.editando ? `<div class="msg info">Editando o jogo de ${fmt(J.data)}. Ao salvar, ele será substituído.</div>` : ""}
      </div>
      <div class="times">${timeHTML("azul")}${timeHTML("verde")}</div>
      <div class="card" style="margin-top:12px">
        <div class="form-grid">
          ${st === "finalizado" ? "" : `<button class="btn sec" onclick="LC.salvar('escalado')">💾 Salvar só a escalação (jogo em andamento)</button>`}
          <button class="btn ok" onclick="LC.salvar('finalizado')">✅ Salvar jogo finalizado (${a} x ${v})</button>
        </div>
        <button class="link" onclick="LC.limpar()">Começar de novo</button>
        <div id="lc-msg">${msg}</div>
        <p class="note">O rascunho fica guardado neste aparelho até você salvar. Jogo em andamento não entra nas estatísticas até ser finalizado.</p>
      </div></div>`;
  }

  async function carregarBase() {
    const d = await api("GET", "/api/publico/dados");
    BASE = { jogadores: d.jogadores, jogos: d.jogos };
  }

  return {
    async montar(container, apiFn) {
      el = container; api = apiFn;
      el.innerHTML = `<div class="note">Carregando jogadores…</div>`;
      await carregarBase();
      try { J = JSON.parse(localStorage.getItem(RASCUNHO)); } catch (e) { J = null; }
      if (!J || !J.azul) J = novoJogo();
      // rascunho de um jogo que mudou no servidor (gols no placar, outra pessoa editou): vale o que está lançado
      if (J.editando) {
        const { jogo } = await api("GET", "/api/admin/jogos/" + J.data).catch(() => ({}));
        if (jogo && jogo.versao !== J.versao) return this.abrir("O jogo mudou depois que você abriu esta tela. Carreguei a versão atual.");
        if (jogo === null) J = novoJogo(J.data);
      }
      // jogo com escalação publicada (sorteio) abre já preenchido, a não ser que haja um rascunho desse mesmo dia
      const esc_ = BASE.jogos.filter(j => j.status === "escalado").sort((a, b) => b.data.localeCompare(a.data))[0];
      const vazio = !J.azul.length && !J.verde.length;
      if (esc_ && !(J.editando && J.data === esc_.data) && (vazio || J.data < esc_.data)) { J = novoJogo(esc_.data); return this.abrir(); }
      render();
    },
    mudarData(d) {
      const vazio = !J.azul.length && !J.verde.length;
      J.data = d; J.editando = false; J.versao = null; guardar();
      if (vazio && status(d) === "escalado") return this.abrir();
      render();
    },
    obs(v) { J.obs = v; guardar(); },
    add(k) {
      const nome = document.getElementById("sel-" + k).value;
      if (!nome) return;
      if (nome === "__novo") return this.abrirNovo(k);
      J[k].push({ nome, goleiro: J[k].length === 0, camisa: "", gols: 0, gc: 0, adv: false });
      guardar(); render();
    },
    abrirNovo(k) { document.getElementById("novo-" + k).classList.add("on"); document.getElementById("nn-" + k).focus(); },
    addNovo(k) {
      const nome = document.getElementById("nn-" + k).value.trim().replace(/\s+/g, " ");
      if (!nome) return;
      const existe = [...BASE.jogadores, ...J.novos].find(p => p.nome.toLowerCase() === nome.toLowerCase());
      if (existe) { alert(`"${existe.nome}" já está cadastrado. Escolha na lista.`); return; }
      J.novos.push({ nome, tipo: document.getElementById("nt-" + k).value });
      J[k].push({ nome, goleiro: J[k].length === 0, camisa: "", gols: 0, gc: 0, adv: false });
      guardar(); render();
    },
    gk(k, i) { J[k].forEach((p, j) => p.goleiro = j === i ? !p.goleiro : false); guardar(); render(); },
    inc(k, i, f, d) { J[k][i][f] = Math.max(0, (+J[k][i][f] || 0) + d); guardar(); render(); },
    campo(k, i, f, v) { J[k][i][f] = v; guardar(); if (f !== "camisa") render(); },
    rm(k, i) { if (confirm(`Remover ${J[k][i].nome}?`)) { J[k].splice(i, 1); guardar(); render(); } },
    limpar() { if (confirm("Apagar o que foi preenchido e começar de novo?")) { J = novoJogo(J.data); guardar(); render(); } },
    async abrir(aviso) {
      el.innerHTML = `<div class="note">Abrindo jogo…</div>`;
      try {
        const { jogo } = await api("GET", "/api/admin/jogos/" + J.data);
        if (jogo) { const semNum = l => jogo.status === "escalado" ? l.map(p => ({ ...p, camisa: "" })) : l;
          J = { ...novoJogo(J.data), azul: semNum(jogo.azul), verde: semNum(jogo.verde), obs: jogo.obs || "", editando: true, versao: jogo.versao }; guardar(); }
      } catch (e) { alert("Erro: " + e.message); }
      render(aviso ? `<div class="msg info">${esc(aviso)}</div>` : "");
    },
    async salvar(st) {
      const [a, v] = placar();
      if (!J.azul.length || !J.verde.length) { alert("Adicione jogadores nos dois times."); return; }
      const semGk = ["azul", "verde"].filter(k => !J[k].some(p => p.goleiro)).map(k => k === "azul" ? "Azul" : "Verde");
      let txt = st === "escalado"
        ? `Salvar a escalação de ${fmt(J.data)} como jogo em andamento?\n\nEle não entra nas estatísticas até você salvar como finalizado.`
        : `Salvar o jogo de ${fmt(J.data)} como finalizado?\n\nAzul ${a} x ${v} Verde`;
      txt += `\nAzul: ${J.azul.length} jogadores · Verde: ${J.verde.length} jogadores`;
      if (semGk.length) txt += `\n\n⚠ Sem goleiro marcado: ${semGk.join(" e ")}`;
      if (J.novos.length) txt += `\n\nSerão cadastrados: ${J.novos.map(n => `${n.nome} (${n.tipo})`).join(", ")}`;
      const st0 = status(J.data);
      if (st0 && !J.editando) txt += `\n\n⚠ Já existe um jogo em ${fmt(J.data)}. Ele será substituído.`;
      if (!confirm(txt)) return;
      try {
        const r = await api("PUT", "/api/admin/jogos/" + J.data, { ...J, versao: J.editando ? J.versao : undefined, status: st });
        localStorage.removeItem(RASCUNHO);
        await carregarBase();
        const data = J.data;
        if (st === "escalado") { J.editando = true; J.versao = r.versao; J.novos = []; guardar(); } else J = novoJogo(data);
        render(`<div class="msg ok">✅ ${st === "escalado" ? "Escalação salva" : "Jogo salvo"}: ${fmt(data)} · Azul ${r.azul} x ${r.verde} Verde (${r.jogadores} jogadores).</div>`);
        if (typeof iniciarEstatisticas === "function") iniciarEstatisticas();
      } catch (e) {
        render(`<div class="msg err">Não foi salvo: ${esc(e.message)}${e.status === 409 && J.editando ? ` <button class="btn sec peq" onclick="LC.abrir()">Abrir a versão atual</button>` : ""}</div>`);
      }
    },
  };
})();
