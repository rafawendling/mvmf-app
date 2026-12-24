/* Notificações no celular (Web Push): ativar neste aparelho, escolher o que receber e enviar aviso ao grupo */
const NT = { prefs: null };
const ehIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent);
const instalado = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const pushSuportado = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const b64ParaBytes = s => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), c => c.charCodeAt(0));

async function inscricaoAtual() {
  if (!pushSuportado()) return null;
  const reg = await navigator.serviceWorker.getRegistration("/");
  return reg ? reg.pushManager.getSubscription() : null;
}
async function ativarNotificacoes() {
  try {
    if (!pushSuportado()) throw new Error(ehIOS() && !instalado() ? "No iPhone, instale o app na tela de início primeiro." : "Este navegador não recebe notificações.");
    const perm = await Notification.requestPermission();
    if (perm !== "granted") throw new Error("Você não autorizou as notificações. Libere nos ajustes do celular para o app.");
    const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
    await navigator.serviceWorker.ready;
    const { publica } = await API("GET", "/api/push/chave");
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ParaBytes(publica) });
    await API("POST", "/api/push/inscrever", sub.toJSON());
    renderNotificacoes(`<div class="msg ok">Notificações ativas neste celular.</div>`);
  } catch (e) { renderNotificacoes(`<div class="msg err">${esc(e.message)}</div>`); }
}
async function desativarNotificacoes() {
  const sub = await inscricaoAtual();
  if (sub) { await API("POST", "/api/push/sair", { endpoint: sub.endpoint }).catch(() => {}); await sub.unsubscribe(); }
  renderNotificacoes(`<div class="msg ok">Notificações desligadas neste celular.</div>`);
}
async function testarNotificacao() {
  try { await API("POST", "/api/push/teste"); renderNotificacoes(`<div class="msg ok">Enviado. Deve chegar em alguns segundos.</div>`); }
  catch (e) { renderNotificacoes(`<div class="msg err">${esc(e.message)}</div>`); }
}
async function salvarPrefNotif(k, on) {
  await API("PUT", "/api/push/prefs", Object.fromEntries(NT.prefs.tipos.map(t => [t.k, t.k === k ? on : t.on])));
  NT.prefs.tipos.find(t => t.k === k).on = on;
}
async function renderNotificacoes(msg = "") {
  const alvo = $("#notif-corpo");
  if (!alvo) return;
  try { NT.prefs = await API("GET", "/api/push/prefs"); } catch (e) { alvo.innerHTML = ""; return; }
  if (!NT.prefs.modulo) { alvo.innerHTML = ""; return; }
  const sub = await inscricaoAtual().catch(() => null);
  const ativo = !!sub && Notification.permission === "granted";
  const aviso = ehIOS() && !instalado()
    ? `<div class="msg info"><b>📱 iPhone:</b> para receber avisos, abra o app no Safari, toque em Compartilhar → <b>Adicionar à Tela de Início</b>. Depois abra pelo ícone e toque em Ativar.</div>`
    : !pushSuportado() ? `<div class="msg info">Este navegador não recebe notificações. No celular, use o Chrome (Android) ou o app instalado (iPhone).</div>` : "";
  alvo.innerHTML = `<div class="card"><h3>🔔 Notificações neste celular</h3>
    <p class="note">${ativo ? "Ativas neste aparelho." : "Desligadas neste aparelho."}${NT.prefs.aparelhos.length ? ` Você tem ${NT.prefs.aparelhos.length} aparelho(s) cadastrado(s).` : ""}</p>
    ${aviso}
    ${pushSuportado() ? (ativo ? `<button class="btn sec" onclick="desativarNotificacoes()">Desligar neste celular</button> <button class="btn sec" onclick="testarNotificacao()">Enviar um teste</button>`
      : `<button class="btn ok" onclick="ativarNotificacoes()">Ativar notificações</button>`) : ""}
    ${msg}
    <div class="pf-grupo">O que eu quero receber</div>
    ${NT.prefs.tipos.map(t => `<label class="nt-linha"><span>${esc(t.t)}</span><input type="checkbox" class="tog-in" ${t.on ? "checked" : ""} onchange="salvarPrefNotif('${t.k}', this.checked)"></label>`).join("")}
  </div>
  ${temPerm("avisos") ? `<div class="card"><h3>📣 Aviso para o grupo</h3><p class="note">Vai como notificação para todos que ativaram (ex.: “jogo cancelado pela chuva”).</p>
    <label class="campo"><span>Título</span><input id="av-t" maxlength="60" placeholder="Jogo cancelado"></label>
    <label class="campo"><span>Mensagem</span><input id="av-c" maxlength="240" placeholder="Choveu muito, sábado não tem jogo."></label>
    <button class="btn ok" onclick="enviarAviso()">Enviar aviso</button><div id="av-msg"></div></div>` : ""}`;
}
async function enviarAviso() {
  if (!confirm("Enviar este aviso para todo o grupo?")) return;
  try { const r = await API("POST", "/api/admin/avisos", { titulo: $("#av-t").value, corpo: $("#av-c").value });
    $("#av-msg").innerHTML = `<div class="msg ok">Aviso enviado para ${r.aparelhos} aparelho(s).</div>`; $("#av-t").value = $("#av-c").value = ""; }
  catch (e) { $("#av-msg").innerHTML = `<div class="msg err">${esc(e.message)}</div>`; }
}
/* tela inicial: convite para ativar os avisos neste celular (some por 15 dias em "Agora não") */
async function faixaNotificacoes() {
  const alvo = $("#ini-notif"); if (!alvo || !EU) return;
  try {
    let depois = 0; try { depois = Number(localStorage.getItem("mvmf-notif-depois")) || 0; } catch (e) {}
    if (Date.now() < depois) return;
    const iosSemApp = ehIOS() && !instalado();
    if (!iosSemApp && (!pushSuportado() || Notification.permission === "denied" || await inscricaoAtual())) return;
    if (NT.modulo === undefined) NT.modulo = (await API("GET", "/api/push/prefs")).modulo;
    if (!NT.modulo || !alvo.isConnected) return;
    alvo.innerHTML = `<div class="card nt-faixa"><div><b>🔔 Receba os avisos do grupo</b><small>${iosSemApp ? "No iPhone, instale o app na tela de início para receber lista, times e votação." : "Lista aberta, times publicados e votação, direto no celular."}</small></div>
      <div class="nt-bts"><button class="btn ok peq" onclick="abrirAba('conta')${iosSemApp ? "" : ";ativarNotificacoes()"}">${iosSemApp ? "Ver como" : "Ativar"}</button><button class="btn sec peq" onclick="ntDepois()">Agora não</button></div></div>`;
  } catch (e) {}
}
function ntDepois() { try { localStorage.setItem("mvmf-notif-depois", Date.now() + 15 * 86400000); } catch (e) {} $("#ini-notif").innerHTML = ""; }
