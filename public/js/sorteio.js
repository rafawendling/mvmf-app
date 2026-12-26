/* Sorteio dos times (área do administrador): presença, sorteio, ajustes, atrasados, WhatsApp e publicação */
const SR = (() => {
  const RASCUNHO = "mvmf-rascunho-sorteio";
  const ABREV = { "Goleiro": "GOL", "Defesa": "DEF", "Ala": "ALA", "Meio defensivo": "MD", "Meio ofensivo": "MO", "Atacante": "ATA" };
  let el = null, api = null, B = null;      // B = dados do servidor
  let E = null;                              // estado: { data, presentes:[ids], goleiros:[ids], times:null|{id:{time,papel}}, sel:null, avisos:[] }

  const hojeISO = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
  const proximoSabado = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); d.setDate(d.getDate() + ((6 - d.getDay() + 7) % 7)); return d.toISOString().slice(0, 10); };
  const fmt = iso => iso.split("-").reverse().join("/");
  const guardar = () => { try { localStorage.setItem(RASCUNHO, JSON.stringify(E)); } catch (e) {} };
  const jog = id => B.jogadores.find(j => j.id === id);
  const n1 = x => (Math.round(x * 10) / 10).toFixed(1).replace(".", ",");

  function mediaNotas(ids) {
    const ns = ids.map(jog).filter(j => j && j.nota_sorteio != null).map(j => j.nota_sorteio);
    return ns.length ? ns.reduce((a, b) => a + b, 0) / ns.length : 3;
  }
  function paraMotor(ids) {
    const media = mediaNotas(ids);
    const jogou = new Set(B.anterior.map(p => p.jogador_id));
    const reserva = new Set(B.anterior.filter(p => !p.goleiro && p.titular === 0).map(p => p.jogador_id));
    return ids.map(jog).filter(Boolean).map(j => ({
      id: j.id, nome: j.nome, tipo: j.tipo, pos1: j.pos_principal, pos2: j.pos_secundaria,
      nota: j.nota_sorteio ?? media, semNota: j.nota_sorteio == null, jogaNoGol: !!j.joga_no_gol, jogouUltimo: jogou.has(j.id),
      foiReserva: reserva.has(j.id), attrs: j.atributos || null, pe: j.pe || null,
    }));
  }

  async function carregar(data) {
    B = await api("GET", "/api/admin/sorteio?data=" + data);
  }

  /* ---------------- presença ---------------- */
  function renderPresenca(msg = "") {
    const pres = new Set(E.presentes), gks = new Set(E.goleiros);
    const linha = E.presentes.filter(id => !gks.has(id)).length;
    const semNota = E.presentes.map(jog).filter(j => j && j.nota_sorteio == null);
    const linhaItem = j => `<label class="pres ${pres.has(j.id) ? "on" : ""}">
        <input type="checkbox" ${pres.has(j.id) ? "checked" : ""} onchange="SR.presenca(${j.id}, this.checked)">
        <span class="pres-info"><span class="nm ${j.tipo === "Convidado" ? "conv" : ""}">${esc(j.nome)}</span>
          <span class="pres-pos">${j.pos_principal ? `<b>${j.pos_principal}</b>` : "<i>posição a definir</i>"}${j.pos_secundaria ? ` · ${j.pos_secundaria}` : ""}${j.pe && j.pe !== "Destro" ? ` · ${j.pe.toLowerCase()}` : ""}</span></span>
        ${pres.has(j.id) ? `<button class="gk ${gks.has(j.id) ? "on" : ""}" title="Goleiro hoje" onclick="event.preventDefault();SR.goleiro(${j.id})">🧤</button>` : ""}
      </label>`;
    const grupo = (t, lista) => lista.length ? `<h4>${t}</h4><div class="pres-grid">${lista.map(linhaItem).join("")}</div>` : "";
    const fixos = B.jogadores.filter(j => j.tipo === "Fixo"), conv = B.jogadores.filter(j => j.tipo === "Convidado");
    el.innerHTML = `<div class="card">
      <div class="form-grid">
        <label class="campo"><span>Data do jogo</span><input type="date" value="${E.data}" onchange="SR.mudarData(this.value)"></label>
        <div class="contagem"><b>${E.presentes.length}</b> presentes · <b>${gks.size}</b> goleiro(s) · <b>${linha}</b> na linha
          ${linha ? `(${Math.ceil(linha / 2)} x ${Math.floor(linha / 2)})` : ""}</div>
      </div>
      ${B.jogoNaData ? (B.jogoNaData.status === "escalado" ? `<div class="msg info">Já existe uma escalação publicada em ${fmt(E.data)}. Publicar um novo sorteio substitui a escalação e mantém os gols já marcados no placar.</div>`
        : `<div class="msg err">O jogo de ${fmt(E.data)} já foi finalizado. Não dá para publicar outro sorteio nessa data; para corrigir, use Lançar jogo.</div>`) : ""}
      <p class="note">Marque quem vai jogar. Para quem vai ficar no gol hoje, toque no 🧤. Goleiros de posição já vêm marcados.</p>
      ${B.lista ? `<div class="msg info">Lista de presença: <b>${B.lista.linha.length}</b> na linha e <b>${B.lista.goleiros.length}</b> no gol${B.lista.fila ? ` · ${B.lista.fila} na fila` : ""}.
        <button class="btn ok peq" onclick="SR.usarLista()">Usar a lista de presença</button></div>` : ""}
      <button class="btn sec peq" onclick="SR.marcarUltimo()">Marcar quem jogou o último jogo</button>
      <button class="btn sec peq" onclick="SR.limparPresenca()">Desmarcar todos</button>
      ${grupo("Fixos", fixos)}${grupo("Convidados", conv)}
      ${semNota.length ? `<div class="msg info">Sem nota (entram com a média dos presentes, ${n1(mediaNotas(E.presentes))}): ${semNota.map(j => esc(j.nome)).join(", ")}. Dê uma nota inicial em Administração → Notas.</div>` : ""}
      <button class="btn ok" style="margin-top:14px;width:100%" onclick="SR.sortear()" ${E.presentes.length < 4 ? "disabled" : ""}>🎲 Sortear times</button>
      <div>${msg}</div>
    </div>`;
  }

  /* ---------------- resultado ---------------- */
  function timeLista(nome) {
    const ids = Object.entries(E.times).filter(([, v]) => v.time === nome).map(([id, v]) => ({ id: +id, ...v }));
    const porPapel = p => ids.filter(x => x.papel === p).map(x => jog(x.id)).filter(Boolean).sort(porPosicao);
    return { gol: porPapel("gol"), golres: porPapel("golres"), titulares: porPapel("titular"), reservas: porPapel("reserva") };
  }
  function forca(nome) {
    const t = timeLista(nome), media = mediaNotas(E.presentes);
    const linha = [...t.titulares, ...t.reservas], nota = j => j.nota_sorteio ?? media;
    const somaL = linha.reduce((s, j) => s + nota(j), 0);
    return { linha: linha.length, soma: somaL, media: linha.length ? somaL / linha.length : 0, gol: t.gol.length ? nota(t.gol[0]) : null };
  }
  /* capitão (opcional): precisa estar no time */
  const capDe = nome => { const id = E.cap?.[nome]; return id && E.times[id]?.time === nome ? id : null; };
  const nomeC = (j, nome) => esc(j.nome) + (capDe(nome) === j.id ? `<span class="cc" title="Capitão">C</span>` : "");
  function cartaoTime(nome) {
    const t = timeLista(nome), f = forca(nome), k = nome.toLowerCase(), media = mediaNotas(E.presentes);
    const cab = (papel, txt) => `<button class="papel ${E.sel != null ? "alvo" : ""}" onclick="SR.mover('${nome}','${papel}')">${txt}${E.sel != null ? " ← mover para cá" : ""}</button>`;
    const item = j => `<button class="sj ${E.sel === j.id ? "sel" : ""} ${j.tipo === "Convidado" ? "conv" : ""}" onclick="SR.tocar(${j.id})">
        <span>${nomeC(j, nome)}</span><small>${ABREV[j.pos_principal] || ""}${j.nota_sorteio == null ? " · média" : ""} · ${n1(j.nota_sorteio ?? media)}</small></button>`;
    return `<div class="card time-card ${k}">
      <h3>${nome} <small>força ${n1(f.soma)} · média ${n1(f.media)}</small></h3>
      ${cab("gol", "🧤 Goleiro")}${t.gol.map(item).join("") || '<div class="vazio">Sem goleiro: toque em um jogador e depois em “🧤 Goleiro”.</div>'}
      ${t.golres.length ? cab("golres", "🧤 Reserva de gol") + t.golres.map(item).join("") : ""}
      ${(() => { const c = capDe(nome), alvo = E.sel != null && E.times[E.sel]?.time === nome;
        return `<button class="capbox ${c ? "" : "vazio"} ${alvo ? "alvo" : ""}" onclick="SR.capitao('${nome}')">Ⓒ ${c ? `Capitão: <b>${esc(jog(c).nome)}</b><span class="cc">C</span>${alvo ? " ← trocar" : ""}`
          : alvo ? "Capitão ← tornar capitão" : "Capitão (opcional) — toque num jogador e aqui"}</button>`; })()}
      ${cab("titular", `Titulares (${t.titulares.length})`)}${t.titulares.map(item).join("")}
      ${cab("reserva", `Reservas (${t.reservas.length})`)}${t.reservas.map(item).join("") || '<div class="vazio">—</div>'}
    </div>`;
  }
  /* quadro de potes: quantos de cada pote em cada time (só quem está na linha); avisa quando uma troca manual desequilibra */
  function quadroPotes() {
    if (!E.potes?.length) return "";
    const media = mediaNotas(E.presentes);
    const nota = id => jog(id)?.nota_sorteio ?? media;
    const naLinha = (id, nome) => E.times[id]?.time === nome && ["titular", "reserva"].includes(E.times[id].papel);
    let ruim = [];
    const linhas = E.potes.map((ids, i) => {
      const a = ids.filter(id => naLinha(id, "Azul")).length, v = ids.filter(id => naLinha(id, "Verde")).length;
      const ok = Math.abs(a - v) <= ids.length % 2;
      if (!ok) ruim.push(`pote ${i + 1} (Azul ${a} × Verde ${v})`);
      const ns = ids.map(nota);
      return `<tr class="${ok ? "" : "ruim"}"><td>${i + 1}</td><td>${n1(Math.max(...ns))}–${n1(Math.min(...ns))}</td><td>${a}</td><td>${v}</td></tr>`;
    }).join("");
    return `<div class="card potes-card">
      <table><thead><tr><th>Pote</th><th>Notas</th><th class="a">Azul</th><th class="v">Verde</th></tr></thead><tbody>${linhas}</tbody></table>
      ${ruim.length ? `<div class="msg err">⚠ Troca manual desequilibrou: ${ruim.join("; ")}. Para manter os potes, troque jogadores do mesmo pote.</div>`
        : `<div class="msg ok">✓ Potes equilibrados</div>`}
    </div>`;
  }
  function renderResultado(msg = "") {
    const fa = forca("Azul"), fv = forca("Verde");
    const fora = B.jogadores.filter(j => !E.times[j.id]);
    el.innerHTML = `<div class="card">
        <div class="placar-forca"><span class="a">Azul ${n1(fa.soma)}</span><span>diferença ${n1(Math.abs(fa.soma - fv.soma))}</span><span class="v">${n1(fv.soma)} Verde</span></div>
        <p class="note">Toque em dois jogadores para trocá-los de lugar. Ou toque em um jogador e depois no título (🧤 Goleiro, Titulares, Reservas) para movê-lo. Jogo de ${fmt(E.data)}.</p>
        ${E.avisos.length ? `<div class="msg info">${E.avisos.map(esc).join("<br>")}</div>` : ""}
      </div>
      ${quadroPotes()}
      <div class="times">${cartaoTime("Azul")}${cartaoTime("Verde")}</div>
      <div class="card" style="margin-top:12px">
        <div class="form-grid">
          <button class="btn sec" onclick="SR.sortear()">🎲 Sortear de novo</button>
          <button class="btn sec" onclick="SR.voltar()">← Presença</button>
        </div>
        <div class="add" style="margin-top:10px">
          <select id="sr-atrasado"><option value="">➕ Chegou alguém…</option>${fora.map(j => `<option value="${j.id}">${esc(j.nome)}</option>`).join("")}</select>
          <button class="btn" onclick="SR.atrasado()">Incluir</button>
        </div>
        <div class="form-grid" style="margin-top:10px">
          <button class="btn sec" onclick="SR.whatsapp()">📋 Copiar para o WhatsApp</button>
          <button class="btn ok" onclick="SR.publicar()">📢 Publicar times</button>
        </div>
        <div id="sr-msg">${msg}</div>
        <p class="note">Publicar salva a escalação do jogo (todos veem em “Times do dia”). Depois do jogo, lance os gols em Lançar jogo → Abrir esse jogo.</p>
      </div>`;
  }
  const render = (msg) => (E.times ? renderResultado(msg) : renderPresenca(msg));
  function aplicarLista() {
    E.goleiros = B.lista.goleiros.filter(id => jog(id));
    E.presentes = [...new Set([...E.goleiros, ...B.lista.linha.filter(id => jog(id))])];
    guardar();
  }

  function textoWhats() {
    const bloco = (nome, emoji) => {
      const t = timeLista(nome);
      const n = j => j.nome + (capDe(nome) === j.id ? " (C)" : "");
      return `${emoji} *${nome.toUpperCase()}*\n🧤 ${t.gol.map(n).join(", ") || "—"}\n` + (t.golres.length ? `🧤 *Reserva de gol:* ${t.golres.map(n).join(", ")}\n` : "") +
        `*Titulares:* ${t.titulares.map(n).join(", ")}\n*Reservas:* ${t.reservas.map(n).join(", ") || "—"}`;
    };
    return `⚽ *Menos Velozes Mais Furiosos — ${fmt(E.data)}*\n\n${bloco("Azul", "🔵")}\n\n${bloco("Verde", "🟢")}`;
  }

  return {
    async montar(container, apiFn) {
      el = container; api = apiFn;
      el.innerHTML = `<div class="note">Carregando…</div>`;
      try { E = JSON.parse(localStorage.getItem(RASCUNHO)); } catch (e) { E = null; }
      const proxima = typeof PR !== "undefined" && PR.dados?.lista?.data;
      if (!E || !E.data || E.data < hojeISO()) E = { data: proxima || proximoSabado(), presentes: [], goleiros: [], times: null, sel: null, avisos: [] };
      await carregar(E.data);
      // o jogo dessa data já terminou ou foi marcado como sem jogo: parte para o próximo
      const semJogo = typeof PR !== "undefined" && (PR.dados?.sem_jogo || []).some(x => x.data === E.data);
      if ((B.jogoNaData?.status === "finalizado" || semJogo) && proxima && proxima > E.data) {
        E = { data: proxima, presentes: [], goleiros: [], times: null, sel: null, avisos: [] };
        await carregar(E.data);
      }
      E.presentes = E.presentes.filter(id => jog(id));
      // vindo da lista de presença (ou sem ninguém marcado ainda): já traz os confirmados
      if (B.lista && !E.times && (SR.usarListaAoAbrir || !E.presentes.length)) { SR.usarListaAoAbrir = false; aplicarLista(); }
      render();
    },
    usarLista() { aplicarLista(); render(); },
    async mudarData(d) { E.data = d; E.times = null; guardar(); await carregar(d); render(); },
    presenca(id, on) {
      E.presentes = on ? [...new Set([...E.presentes, id])] : E.presentes.filter(x => x !== id);
      if (on && jog(id).pos_principal === "Goleiro") E.goleiros = [...new Set([...E.goleiros, id])];
      if (!on) E.goleiros = E.goleiros.filter(x => x !== id);
      guardar(); render();
    },
    goleiro(id) { E.goleiros = E.goleiros.includes(id) ? E.goleiros.filter(x => x !== id) : [...E.goleiros, id]; guardar(); render(); },
    marcarUltimo() {
      const ant = B.anterior.map(p => p.jogador_id).filter(id => jog(id));
      E.presentes = [...new Set([...E.presentes, ...ant])];
      E.goleiros = [...new Set([...E.goleiros, ...B.anterior.filter(p => p.goleiro).map(p => p.jogador_id)])];
      guardar(); render();
    },
    limparPresenca() { E.presentes = []; E.goleiros = []; guardar(); render(); },
    sortear() {
      const ultimoLado = Object.fromEntries(B.anterior.filter(p => !p.goleiro).map(p => [p.jogador_id, p.time]));
      const r = MotorSorteio.sortear({
        jogadores: paraMotor(E.presentes), goleiros: E.goleiros.filter(id => E.presentes.includes(id)),
        regras: B.regras, ultimoLado, potes: B.config.qtd_potes || 3, linhaPorTime: B.config.jogadores_linha || 6,
        pesoPref: B.config.peso_regra_preferencial ?? 1.5, rodizio: !!B.config.rodizio_banco,
        dividirConvidados: B.config.dividir_convidados || 0, equilibrarAtributos: B.config.equilibrar_atributos || 0,
        pesoPe: B.config.peso_pe ?? 0.6, pesoPosicao: B.config.peso_posicao ?? 1.2,
        ladoGoleiroExtra: B.anterior.find(p => p.goleiro && p.titular === 0)?.time || null,
      });
      E.times = {};
      for (const [k, nome] of [["azul", "Azul"], ["verde", "Verde"]]) {
        const t = r[k];
        if (t.goleiro) E.times[t.goleiro.id] = { time: nome, papel: "gol" };
        t.golReserva.forEach(j => E.times[j.id] = { time: nome, papel: "golres" });
        t.titulares.forEach(j => E.times[j.id] = { time: nome, papel: "titular" });
        t.reservas.forEach(j => E.times[j.id] = { time: nome, papel: "reserva" });
      }
      E.avisos = r.avisos; E.potes = r.potes; E.sel = null; E.cap = {};
      guardar(); render();
    },
    voltar() { E.times = null; guardar(); render(); },
    capitao(time) {
      E.cap = E.cap || {};
      if (E.sel != null && E.times[E.sel]?.time === time) { E.cap[time] = E.cap[time] === E.sel ? null : E.sel; E.sel = null; }
      else if (E.cap[time] && confirm("Tirar o capitão deste time?")) E.cap[time] = null;
      guardar(); render();
    },
    tocar(id) {
      if (E.sel == null) { E.sel = id; return render(); }
      if (E.sel !== id) { const a = E.times[E.sel], b = E.times[id]; E.times[E.sel] = b; E.times[id] = a; }
      E.sel = null; guardar(); render();
    },
    mover(time, papel) {
      if (E.sel == null) return;
      if (papel === "gol") for (const [id, v] of Object.entries(E.times)) if (v.time === time && v.papel === "gol") E.times[id] = { time, papel: "reserva" };
      E.times[E.sel] = { time, papel }; E.sel = null; guardar(); render();
    },
    atrasado() {
      const id = +$("#sr-atrasado").value; if (!id) return;
      const azul = paraMotor(Object.keys(E.times).filter(k => E.times[k].time === "Azul" && !["gol", "golres"].includes(E.times[k].papel)).map(Number));
      const verde = paraMotor(Object.keys(E.times).filter(k => E.times[k].time === "Verde" && !["gol", "golres"].includes(E.times[k].papel)).map(Number));
      const [novo] = paraMotor([id]);
      const sug = MotorSorteio.sugerirTime(novo, azul, verde, B.regras, B.config.peso_regra_preferencial ?? 1.5,
        Object.fromEntries(Object.entries(E.times).filter(([, v]) => ["gol", "golres"].includes(v.papel)).map(([k, v]) => [k, v.time === "Azul" ? "A" : "B"])));
      const time = confirm(`${novo.nome} chegou. Sugestão: time ${sug}.\n\nOK = ${sug} · Cancelar = ${sug === "Azul" ? "Verde" : "Azul"}`) ? sug : (sug === "Azul" ? "Verde" : "Azul");
      E.presentes = [...new Set([...E.presentes, id])];
      E.times[id] = { time, papel: "reserva" };
      guardar(); render(`<div class="msg ok">${esc(novo.nome)} entrou no ${time} como reserva. Toque em dois jogadores para trocar, se quiser.</div>`);
    },
    async whatsapp() {
      const t = textoWhats();
      try { await navigator.clipboard.writeText(t); render(`<div class="msg ok">Texto copiado. Cole no grupo do WhatsApp.</div>`); }
      catch (e) { prompt("Copie o texto:", t); }
    },
    async publicar() {
      if (!confirm(`Publicar os times de ${fmt(E.data)}? Todos vão ver em “Times do dia”.`)) return;
      try {
        const d = await api("GET", "/api/publico/dados");
        const nomeId = Object.fromEntries(d.jogadores.map(j => [j.id, j.nome]));
        const papelOrdem = { gol: 0, golres: 1, titular: 2, reserva: 3 };
        const lista = nome => Object.entries(E.times).filter(([, v]) => v.time === nome)
          .sort(([a, va], [b, vb]) => papelOrdem[va.papel] - papelOrdem[vb.papel] || porPosicao(jog(+a), jog(+b))).map(([id, v]) => ({
          nome: nomeId[id], goleiro: v.papel === "gol" || v.papel === "golres", titular: v.papel !== "reserva" && v.papel !== "golres", capitao: capDe(nome) === +id, camisa: "", gols: 0, gc: 0, adv: false,
        }));
        await api("PUT", "/api/admin/jogos/" + E.data, { status: "escalado", sorteio: true, azul: lista("Azul"), verde: lista("Verde") });
        await carregar(E.data);
        if (typeof iniciarEstatisticas === "function") iniciarEstatisticas();
        render(`<div class="msg ok">✅ Times publicados. Todos já veem em “Times do dia”.</div>`);
      } catch (e) { render(`<div class="msg err">Não foi publicado: ${esc(e.message)}</div>`); }
    },
  };
})();
