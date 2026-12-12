/* Votação dos jogadores: notas da rodada (1 a 5) e avaliação de atributos */
const VT = { dados: null, notas: {}, aval: null, attrs: {} };
const ROTULO_NOTA = { 1: "Fraco", 2: "Abaixo", 3: "Normal", 4: "Bom", 5: "Craque" };
const fmtDataHora = iso => new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

async function atualizarSelo() {
  const b = $("#tab-votar");
  if (!EU) { b.hidden = true; return; }
  b.hidden = EU.tipo !== "Fixo";
  if (b.hidden) return;
  try {
    VT.dados = await API("GET", "/api/votacao");
    const pend = VT.dados.jogos.filter(j => !j.jogadores.some(p => p.minha != null)).length
      + (VT.dados.ciclo && VT.dados.ciclo.jogadores.some(j => !j.minhas) ? 1 : 0);
    b.innerHTML = `🗳️ Votar${pend ? ` <span class="selo">${pend}</span>` : ""}`;
  } catch (e) {}
}

async function renderVotar(msg = "") {
  const alvo = $("#votar");
  if (!EU) { alvo.innerHTML = `<div class="card"><p class="note">Entre no app para votar.</p></div>`; return; }
  try { VT.dados = await API("GET", "/api/votacao"); } catch (e) { alvo.innerHTML = `<div class="msg err">${esc(e.message)}</div>`; return; }
  desenharVotar(msg);
}
function desenharVotar(msg = "") {
  const alvo = $("#votar"), d = VT.dados;
  if (!d.podeVotar) { alvo.innerHTML = `<div class="card"><p class="note">Só os jogadores fixos votam.</p></div>`; return; }
  let h = msg;
  if (!d.jogos.length && !d.ciclo) h += `<div class="card"><p class="note">Nenhuma votação aberta para você agora. Depois de cada jogo, quem jogou tem um prazo para dar as notas.</p></div>`;
  for (const jg of d.jogos) {
    const [y, m, dd] = jg.data.split("-");
    if (jg.enviado) {
      h += `<div class="card"><h3>Jogo de ${dd}/${m}/${y}</h3>
        <div class="msg ok">✅ Você já votou nesta rodada. Suas notas foram enviadas e não podem mais ser mudadas.</div>
        <p class="note">O resultado sai quando a votação fechar (${fmtDataHora(jg.votacao_ate)}).</p></div>`;
      continue;
    }
    VT.notas[jg.id] ||= Object.fromEntries(jg.jogadores.map(p => [p.id, p.minha]));
    const linha = p => `<div class="vt-linha">
        <div class="vt-nome"><b class="${p.tipo === "Convidado" ? "conv" : ""}">${esc(p.nome)}</b><small>${[p.goleiro ? "🧤 goleiro" : ABREV_POS[p.pos_principal], p.gols ? `${p.gols} gol${p.gols > 1 ? "s" : ""}` : ""].filter(Boolean).join(" · ")}</small></div>
        <div class="vt-notas">${[1, 2, 3, 4, 5].map(n => `<button class="${VT.notas[jg.id][p.id] === n ? "on" : ""}" title="${ROTULO_NOTA[n]}" onclick="VT.notas[${jg.id}][${p.id}]=${n};renderVotarLocal()">${n}</button>`).join("")}</div>
      </div>`;
    const time = t => { const ps = jg.jogadores.filter(p => p.time === t); return ps.length ? `<div class="vt-time ${t.toLowerCase()}"><h4>${t}</h4>${ps.map(linha).join("")}</div>` : ""; };
    const faltam = jg.jogadores.filter(p => VT.notas[jg.id][p.id] == null).length;
    h += `<div class="card"><h3>Jogo de ${dd}/${m}/${y}</h3>
      <p class="note">Dê uma nota de 1 a 5 para cada um que jogou: 1 fraco · 2 abaixo · 3 normal · 4 bom · 5 craque. O voto é anônimo. A votação fecha em ${fmtDataHora(jg.votacao_ate)}. Se não viu alguém jogar, pode deixar em branco.
        <b>Depois de enviar, não dá para mudar.</b></p>
      <div class="vt-times">${time("Azul")}${time("Verde")}</div>
      <button class="btn ok" style="width:100%;margin-top:10px" onclick="salvarVotosJogo(${jg.id})">Enviar notas${faltam ? ` (${faltam} em branco)` : ""}</button>
      <div id="vt-msg-${jg.id}"></div></div>`;
  }
  if (d.ciclo) h += renderCiclo(d.ciclo);
  alvo.innerHTML = h;
}
// redesenha sem buscar de novo (mantém as escolhas e a rolagem)
function renderVotarLocal() { const y = window.scrollY; desenharVotar(); window.scrollTo(0, y); }

async function salvarVotosJogo(id) {
  const notas = Object.entries(VT.notas[id]).filter(([, n]) => n != null).map(([pid, nota]) => ({ id: +pid, nota }));
  if (!notas.length) { $("#vt-msg-" + id).innerHTML = `<div class="msg err">Dê nota para pelo menos um jogador.</div>`; return; }
  const brancos = Object.values(VT.notas[id]).filter(n => n == null).length;
  if (!confirm(`Enviar suas notas e encerrar o seu voto?${brancos ? `\n\n${brancos} jogador${brancos > 1 ? "es ficaram" : " ficou"} em branco.` : ""}\n\nDepois de enviar, não dá para mudar.`)) return;
  try {
    await API("PUT", `/api/votacao/jogo/${id}`, { notas });
    delete VT.notas[id];
    await renderVotar(`<div class="msg ok">✅ Notas enviadas (${notas.length}). Obrigado!</div>`);
    atualizarSelo();
  } catch (e) { $("#vt-msg-" + id).innerHTML = `<div class="msg err">${esc(e.message)}</div>`; }
}

/* ---------- avaliação de atributos ---------- */
function renderCiclo(c) {
  const feitos = c.jogadores.filter(j => j.minhas).length;
  if (VT.aval) {
    const j = c.jogadores.find(x => x.id === VT.aval);
    const at = VT.attrs;
    return `<div class="card"><h3>Atributos de ${esc(j.nome)}</h3>
      <p class="note">${j.pos_principal === "Goleiro" ? "Goleiro" : "Jogador de linha"} · nota de 1 (fraco) a 5 (excelente) em cada atributo. Se não souber avaliar algum, deixe em branco.</p>
      ${j.atributos.map(([s, nome]) => `<div class="vt-linha"><div class="vt-nome"><b>${nome}</b></div>
        <div class="vt-notas">${[1, 2, 3, 4, 5].map(n => `<button class="${at[s] === n ? "on" : ""}" onclick="VT.attrs['${s}']=${n};atualizarAval()">${n}</button>`).join("")}</div></div>`).join("")}
      <div class="form-grid" style="margin-top:12px">
        <button class="btn sec" onclick="VT.aval=null;desenharVotar()">← Lista</button>
        <button class="btn ok" onclick="salvarAval(${j.id}, true)">Salvar e próximo →</button>
      </div><div id="vt-aval-msg"></div></div>`;
  }
  return `<div class="card"><h3>Avaliação de atributos</h3>
    <p class="note">Avalie os atributos dos jogadores que você conhece (de 1 a 5). Eles formam os cards. ${c.fim.startsWith("9999") ? "Aberta até o administrador encerrar" : `Aberta até ${fmtDataHora(c.fim)}`}. Anônimo.
      Você avaliou <b>${feitos}</b> de ${c.jogadores.length}.</p>
    <div class="barra"><i style="width:${Math.round(100 * feitos / c.jogadores.length)}%"></i></div>
    <div class="vt-lista">${c.jogadores.map(j => `<button class="vt-jog ${j.minhas ? "ok" : ""}" onclick="abrirAval(${j.id})">
      <span class="${j.tipo === "Convidado" ? "conv" : ""}">${esc(j.nome)}</span><small>${j.minhas ? "✓ avaliado" : ABREV_POS[j.pos_principal] || ""}</small></button>`).join("")}</div></div>`;
}
function abrirAval(id) {
  const j = VT.dados.ciclo.jogadores.find(x => x.id === id);
  VT.aval = id; VT.attrs = { ...(j.minhas || {}) };
  desenharVotar(); window.scrollTo(0, $("#votar").offsetTop - 60);
}
function atualizarAval() { const y = window.scrollY; desenharVotar(); window.scrollTo(0, y); }
async function salvarAval(id, proximo) {
  try {
    await API("PUT", `/api/votacao/atributos/${id}`, { notas: VT.attrs });
    const c = VT.dados.ciclo, j = c.jogadores.find(x => x.id === id);
    j.minhas = { ...VT.attrs };
    const prox = proximo && c.jogadores.find(x => !x.minhas && x.id !== id);
    if (prox) { VT.aval = prox.id; VT.attrs = {}; } else VT.aval = null;
    desenharVotar(); atualizarSelo();
    window.scrollTo(0, $("#votar").offsetTop - 60);
  } catch (e) { $("#vt-aval-msg").innerHTML = `<div class="msg err">${esc(e.message)}</div>`; }
}
