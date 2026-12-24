/* Configurações: grupos por assunto, controles próprios para celular (liga/desliga, relógio, + e −, %, deslizantes)
   e um texto claro em cada item. Cada controle grava num campo escondido com data-k (lido por admSalvarConfig). */
const CFG = { v: {} };
const DIAS_CFG = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
const IMP = v => v <= 0 ? "Desligado" : v < 0.75 ? "Baixa" : v < 1.25 ? "Normal" : v < 1.75 ? "Alta" : "Muito alta";

/* tipos: tog (liga/desliga), hora, num (+ e −), pct (fração mostrada em %), pcti (% inteiro), dia (dia da semana),
   seg (opções lado a lado), lista (seleção), prazo (dias antes + hora), par (divisão entre duas coisas), par1 (uma chave e o resto),
   imp (importância 0 a 3). "se" = só aparece se a chave estiver ligada (ou igual ao valor dado). */
const CFG_GRUPOS = [
  { t: "📅 Jogo da semana", d: "Quando e onde é o jogo. A lista de presença, a previsão do tempo e o calendário partem daqui.", local: true, itens: [
    { k: "jogo_dia", tipo: "dia", t: "Dia do jogo" },
    { k: "jogo_hora", tipo: "hora", t: "Horário de início" },
    { k: "jogo_duracao", tipo: "num", t: "Duração", d: "Usada no evento do calendário e na previsão do tempo (pega a pior hora de chuva).", un: "h", min: 0.5, max: 5, passo: 0.5 },
    { k: "fuso_horas", tipo: "lista", t: "Fuso horário", d: "Quase sempre Brasília.", ops: [["-3", "Brasília (−3)"], ["-4", "Manaus, Cuiabá (−4)"], ["-5", "Acre (−5)"], ["-2", "Fernando de Noronha (−2)"]] },
  ] },
  { t: "✋ Lista de presença", d: "Como a lista funciona toda semana. Para mudar só um jogo (vagas, prazos), use a tela Lista do próximo jogo.", resumo: "presenca", itens: [
    { k: "modulo_presenca", tipo: "tog", t: "Presença pelo app", d: "Desligado: ninguém confirma pelo app e o organizador marca quem vai direto no sorteio." },
    { k: "presenca_auto", tipo: "tog", t: "Abrir a lista sozinha", d: "Ligado: abre no dia e na hora abaixo e todos recebem aviso. Desligado: só abre quando o organizador tocar em “Abrir a lista agora”.", se: "modulo_presenca" },
    { k: "presenca_vagas_linha", tipo: "num", t: "Vagas na linha", d: "Quem confirmar depois de completar vai para a fila de espera e entra se alguém desistir.", un: "jogadores", min: 0, max: 40, se: "modulo_presenca" },
    { k: "presenca_vagas_gol", tipo: "num", t: "Vagas de goleiro", un: "goleiros", min: 0, max: 4, se: "modulo_presenca" },
    { k: "presenca_abre", tipo: "prazo", t: "A lista abre", d: "Só vale com “Abrir a lista sozinha” ligado.", se: "modulo_presenca" },
    { k: "presenca_prioridade", tipo: "prazo", t: "Fixos têm prioridade até", d: "Até esse momento, o fixo que confirmar passa na frente do convidado. Depois, vale a ordem de chegada.", se: "modulo_presenca" },
    { k: "presenca_fecha", tipo: "prazo", t: "A lista fecha", d: "Depois disso ninguém mais confirma pelo app. Desistir continua valendo até o jogo.", se: "modulo_presenca" },
  ] },
  { t: "🧩 Recursos do app", d: "Liga e desliga partes do app. O que estiver desligado some para todos.", itens: [
    { k: "modulo_destaques", tipo: "tog", t: "Artilheiro e paredão da rodada", d: "Artilheiro: quem fez mais gols no jogo. Paredão: o goleiro com a maior nota da votação. Aparecem em Jogos, Destaques e na ficha." },
    { k: "modulo_recordes", tipo: "tog", t: "Recordes e conquistas", d: "Quadro de recordes do grupo nos Destaques e selos de conquistas na ficha de cada um." },
    { k: "modulo_placar", tipo: "tog", t: "Placar ao vivo", d: "Quem organiza marca os gols durante o jogo e todos acompanham pelo app." },
    { k: "placar_assistencias", tipo: "tog", t: "Marcar assistências", d: "Depois de cada gol, o app pergunta quem deu o passe.", se: "modulo_placar", sub: true },
    { k: "placar_substituicao", tipo: "tog", t: "Substituições", d: "Ligado: cada time mostra quem está em campo e no banco, só quem está em campo recebe lances e o botão “Substituir” registra as trocas. Desligado: aparecem todos os relacionados e qualquer um pode receber lance.", se: "modulo_placar", sub: true },
    { k: "placar_defesas", tipo: "tog", t: "Marcar defesas difíceis", d: "Aparece a opção “Defesa difícil” ao tocar no jogador.", se: "modulo_placar", sub: true },
    { k: "placar_tempo_min", tipo: "num", t: "Duração de cada tempo", d: "Quando o tempo chega nesse valor, o alarme toca nos celulares com o placar aberto e o relógio continua até alguém pausar. Dá para mudar em cada jogo antes de começar.", un: "min", min: 1, max: 90, passo: 1, se: "modulo_placar", sub: true },
    { k: "modulo_churrasco", tipo: "tog", t: "Churrasco pós-jogo", d: "Quem organiza marca o churrasco; todos respondem se vão, se bebem e quem levam. Gastos divididos (bebida só para quem bebe) ou valor fixo, com acerto direto ou pelo caixa do time." },
    { k: "modulo_financeiro", tipo: "tog", t: "Financeiro", d: "Mensalidades, caixa e Pix. Quem vê o quê é definido em Acessos › Perfis." },
  ] },
  { t: "🔔 Notificações", d: "Avisos no celular de quem ativou em Minha conta. Cada pessoa liga ou desliga cada tipo de aviso.", itens: [
    { k: "modulo_notificacoes", tipo: "tog", t: "Notificações ligadas", d: "Desligado: o app não manda nenhum aviso para ninguém." },
    { k: "notif_lembrete_presenca_horas", tipo: "num", t: "Lembrete de quem não respondeu a lista", d: "Quantas horas antes de a lista fechar. Vai só para os fixos que ainda não responderam.", un: "h antes", min: 1, max: 96, calc: "lembrete", se: "modulo_notificacoes" },
    { k: "notif_craque_automatico", tipo: "tog", t: "Aviso do craque automático", d: "Ligado: sai sozinho quando a votação encerra. Desligado: só sai quando for enviado em Administração › Votações.", se: "modulo_notificacoes" },
    { k: "notif_lembrete_voto_horas", tipo: "num", t: "Lembrete de votar", d: "Quantas horas antes de a votação fechar. Vai para quem jogou e ainda não votou.", un: "h antes", min: 1, max: 72, se: "modulo_notificacoes" },
  ] },
  { t: "🌤️ Previsão do tempo e calendário", d: "Previsão para o horário do jogo, no local cadastrado em Jogo da semana.", itens: [
    { k: "modulo_previsao", tipo: "tog", t: "Mostrar a previsão do tempo", d: "Aparece na Presença e em Times do dia: temperatura, chance de chuva e vento." },
    { k: "previsao_dias", tipo: "num", t: "Mostrar a partir de", d: "Antes de uns 3 dias a previsão costuma errar bastante.", un: "dias antes", min: 1, max: 14, se: "modulo_previsao" },
    { k: "previsao_alerta_chuva", tipo: "pcti", t: "Avisar quem organiza se a chuva passar de", d: "Chance de chuva no horário do jogo. Avisa uma vez, no dia anterior. 0% = não avisa.", min: 0, max: 100, passo: 10, se: "modulo_previsao" },
    { k: "modulo_agenda", tipo: "tog", t: "Botão Adicionar ao calendário", d: "Cria no celular um evento toda semana no dia e hora do jogo, com lembrete 2h antes." },
  ] },
  { t: "🗳️ Votação depois do jogo", d: "Notas de 1 a 5 que os fixos que jogaram dão aos colegas. O voto é anônimo.", itens: [
    { k: "votacao_automatica", tipo: "tog", t: "Abrir sozinha", d: "Abre assim que o jogo é lançado ou encerrado no placar ao vivo. Desligado: você abre em Votações." },
    { k: "votacao_prazo_horas", tipo: "num", t: "Tempo para votar", d: "Depois disso a votação fecha e sai o craque da rodada.", un: "horas", min: 6, max: 168, passo: 6 },
    { k: "votos_min", tipo: "num", t: "Votos mínimos para a nota contar", d: "Com menos votos a nota da rodada não aparece. Protege o anonimato.", un: "votos", min: 1, max: 10 },
    { k: "descartar_extremos", tipo: "tog", t: "Descartar a maior e a menor nota", d: "Tira o voto mais alto e o mais baixo de cada jogador, para evitar exagero de quem gosta ou não gosta." },
    { k: "descartar_extremos_min", tipo: "num", t: "Só a partir de", d: "Com poucos votos, descartar tiraria informação demais.", un: "votos", min: 3, max: 15, se: "descartar_extremos", sub: true },
  ] },
  { t: "⭐ Nota geral (0 a 99)", d: "A nota de cada jogador define a cor do card e os potes do sorteio. Junta a votação do grupo (últimas rodadas) com os números dos jogos dos últimos 12 meses. Não depende do ano.", grade: true, itens: [
    { k: "peso_votacao", k2: "peso_numeros", tipo: "par", t: "Votação × números dos jogos", d: "Números: aproveitamento e gols dos últimos 12 meses (não zera na virada do ano).", a: "Votação", b: "Números" },
    { k: "peso_atributos", tipo: "par1", t: "Dentro da votação", d: "Atributos: a avaliação de velocidade, passe, defesa... Rodadas: as notas de 1 a 5 de cada jogo.", a: "Atributos", b: "Rodadas" },
    { k: "num_peso_aproveitamento", k2: "num_peso_gols", tipo: "par", t: "Números dos jogos · jogadores de linha", d: "Cada um é comparado com o resto do grupo.", a: "Aproveitamento", b: "Gols por jogo" },
    { k: "num_gol_peso_aproveitamento", k2: "num_gol_peso_sofridos", tipo: "par", t: "Números dos jogos · goleiros", d: "Menos gols sofridos por jogo = melhor.", a: "Aproveitamento", b: "Gols sofridos" },
    { k: "rodadas_media", tipo: "num", t: "Rodadas que contam", d: "Média das últimas rodadas; as mais recentes pesam mais.", un: "rodadas", min: 1, max: 20 },
    { k: "variacao_max_rodada", tipo: "num", t: "Quanto a nota pode mudar por rodada", d: "Evita que um jogo muito bom ou muito ruim mude tudo de uma vez.", un: "pontos", min: 1, max: 20 },
    { k: "atributos_por_posicao", tipo: "tog", t: "Atributos com peso por posição", d: "Ligado: para um atacante, finalização pesa mais que defesa, por exemplo (tabela abaixo). Desligado: todos os atributos pesam igual." },
  ] },
  { t: "🧪 Avaliação de atributos", d: "Os fixos avaliam velocidade, passe, defesa e os outros atributos de cada um. É o que aparece nos cards.", itens: [
    { k: "ciclo_prazo_dias", tipo: "num", t: "Prazo para avaliar", d: "Sugestão ao abrir uma avaliação em Votações; dá para mudar na hora.", un: "dias", min: 1, max: 30 },
    { k: "revisao_atributos_meses", tipo: "num", t: "Repetir a avaliação a cada", d: "Só um lembrete para você fazer uma nova rodada de avaliação.", un: "meses", min: 1, max: 12 },
  ] },
  { t: "🃏 Cards", d: "Quem vê os cards e as cores de cada faixa de nota.", itens: [
    { k: "cards_publicos", tipo: "seg", t: "Quem vê os cards", d: "Em qualquer opção liberada, o card do craque da rodada aparece para todos.", ops: [["0", "Só o administrador"], ["2", "Cada um vê só o seu"], ["1", "Todos veem todos"]] },
    { k: "cards_faixas", tipo: "seg", t: "Cores dos cards", ops: [["0", "Azul e verde + destaque"], ["1", "Bronze, prata, ouro + destaque"]] },
    { k: "faixa_destaque", tipo: "num", t: "Nota para o card destaque", d: "Card preto e dourado para quem tem nota geral igual ou maior.", un: "de 99", min: 40, max: 99 },
    { k: "faixa_ouro", tipo: "num", t: "Nota para o card ouro", un: "de 99", min: 40, max: 99, se: "cards_faixas" },
    { k: "faixa_prata", tipo: "num", t: "Nota para o card prata", d: "Abaixo disso o card é bronze.", un: "de 99", min: 40, max: 99, se: "cards_faixas" },
  ] },
  { t: "🎲 Sorteio", d: "Como os times são montados. Nas importâncias, quanto mais alta, mais o sorteio aceita uma pequena diferença de força para cumprir aquele critério.", itens: [
    { k: "jogadores_linha", tipo: "num", t: "Jogadores de linha por time", d: "Fora o goleiro. Quem passar disso começa no banco.", un: "por time", min: 3, max: 11 },
    { k: "qtd_potes", tipo: "num", t: "Potes", d: "Os presentes são divididos em potes pela nota, dos melhores para os demais. Cada time recebe gente de todos os potes.", un: "potes", min: 2, max: 8 },
    { k: "rodizio_banco", tipo: "tog", t: "Rodízio do banco", d: "Quem foi reserva no jogo anterior começa como titular." },
    { k: "peso_posicao", tipo: "imp", t: "Equilibrar as posições", d: "Divide cada posição entre os dois times (ex.: um defensor de cada lado)." },
    { k: "peso_regra_preferencial", tipo: "imp", t: "Cumprir as regras “preferencialmente”", d: "As regras de “preferencialmente juntos ou separados” (em Regras do sorteio)." },
    { k: "peso_pe", tipo: "imp", t: "Dividir os canhotos", d: "Coloca canhotos nos dois times quando as forças estão parecidas." },
    { k: "dividir_convidados", tipo: "imp", t: "Espalhar os convidados", d: "Evita todos os convidados no mesmo time." },
    { k: "equilibrar_atributos", tipo: "imp", t: "Equilibrar cada atributo", d: "Tenta deixar velocidade, defesa, passe... parecidos nos dois times, não só a nota geral." },
  ] },
  { t: "📊 Rankings", d: "Quem disputa os rankings de Classificação, Destaques e Goleiros.", itens: [
    { k: "min_presenca", tipo: "pct", t: "Presença mínima", d: "Quem jogou menos que essa parte dos jogos do período vai para o fim dos rankings, em cinza.", min: 0, max: 100, passo: 5 },
  ] },
];

const horaOk = v => { const m = String(v || "").match(/^(\d{1,2})(?::(\d{2}))?$/) || String(v || "").match(/^0*(\d{1,2})$/);
  if (!m) return "08:00"; const h = Math.min(23, +m[1]), mi = Math.min(59, +(m[2] || 0)); return `${String(h).padStart(2, "0")}:${String(mi).padStart(2, "0")}`; };
const numBR = x => String(Math.round(x * 100) / 100).replace(".", ",");
const ligado = k => String(CFG.v[k] ?? "0") !== "0";

async function admConfig(c) {
  const { config } = await API("GET", "/api/admin/config");
  CFG.v = Object.fromEntries(config.map(x => [x.chave, x.valor]));
  const v = CFG.v;
  const usadas = new Set(["jogo_local"]);
  const esc_ = k => `<input type="hidden" data-k="${k}" value="${esc(v[k] ?? "")}">`;
  const item = (it, ctl, full) => `<div class="cf-item ${it.sub ? "sub" : ""} ${full ? "full" : ""}" ${it.se ? `data-se="${it.se}"` : ""}>
    <div class="cf-tx"><b>${it.t}</b>${it.d ? `<small>${it.d}</small>` : ""}${it.calc ? `<small class="cf-calc" data-calc="${it.calc}"></small>` : ""}</div><div class="cf-ctl">${ctl}</div></div>`;
  const ctl = it => {
    const k = it.k;
    usadas.add(k); if (it.k2) usadas.add(it.k2);
    if (it.tipo === "prazo") { usadas.add(k + "_dias"); usadas.add(k + "_hora"); }
    else if (v[k] == null) return "";
    switch (it.tipo) {
      case "tog": return item(it, `<label class="cf-sw"><input type="checkbox" ${ligado(k) ? "checked" : ""} onchange="cfgPor('${k}', this.checked ? 1 : 0)"><span></span></label>${esc_(k)}`);
      case "hora": v[k] = horaOk(v[k]); return item(it, `<input type="time" class="cf-hora" data-k="${k}" value="${v[k]}" onchange="cfgPor('${k}', this.value, true)">`);
      case "num": return item(it, `<div class="cf-num"><button onclick="cfgPasso('${k}', -1)">−</button><span><b id="cfv-${k}">${numBR(+v[k])}</b><i>${it.un || ""}</i></span><button onclick="cfgPasso('${k}', 1)">+</button></div>${esc_(k)}`);
      case "pct": case "pcti": {
        const p = it.tipo === "pct" ? Math.round(+v[k] * 100) : +v[k];
        return item(it, `<div class="cf-num"><button onclick="cfgPasso('${k}', -1)">−</button><span><b id="cfv-${k}">${p}%</b></span><button onclick="cfgPasso('${k}', 1)">+</button></div>${esc_(k)}`);
      }
      case "dia": return item(it, `<div class="cf-dias">${DIAS_CFG.map((n, i) => `<button class="${String(v[k]) === String(i) ? "on" : ""}" onclick="cfgPor('${k}', ${i}, true);cfgMarca(this)">${n.slice(0, 3)}</button>`).join("")}</div>${esc_(k)}`, true);
      case "seg": return item(it, `<div class="cf-seg">${it.ops.map(([o, n]) => `<button class="${String(v[k]) === o ? "on" : ""}" onclick="cfgPor('${k}', '${o}', true);cfgMarca(this)">${n}</button>`).join("")}</div>${esc_(k)}`, true);
      case "lista": return item(it, `<select class="cf-sel" onchange="cfgPor('${k}', this.value)">${it.ops.map(([o, n]) => `<option value="${o}" ${String(v[k]) === o ? "selected" : ""}>${n}</option>`).join("")}</select>${esc_(k)}`);
      case "prazo": {
        v[k + "_hora"] = horaOk(v[k + "_hora"]);
        return item(it, `<div class="cf-prazo"><select id="cfp-${k}" onchange="cfgPor('${k}_dias', this.value)"></select>
          <span>às</span><input type="time" class="cf-hora" value="${v[k + "_hora"]}" onchange="cfgPor('${k}_hora', this.value)"></div>${esc_(k + "_dias")}${esc_(k + "_hora")}`, true);
      }
      case "par": case "par1": {
        const a = +v[k], b = it.tipo === "par" ? +v[it.k2] : 1 - a, pa = a + b > 0 ? Math.round(a / (a + b) * 100) : 50;
        return item(it, `<div class="cf-par"><div class="cf-par-l"><span>${it.a} <b id="cfa-${k}">${pa}%</b></span><span><b id="cfb-${k}">${100 - pa}%</b> ${it.b}</span></div>
          <input type="range" min="0" max="100" step="5" value="${pa}" oninput="cfgPar('${k}', ${it.k2 ? `'${it.k2}'` : "null"}, +this.value)"></div>${esc_(k)}${it.k2 ? esc_(it.k2) : ""}`, true);
      }
      case "imp": return item(it, `<div class="cf-imp"><input type="range" min="0" max="3" step="0.1" value="${+v[k]}" oninput="cfgImp('${k}', +this.value)">
        <span id="cfi-${k}">${IMP(+v[k])} · ${numBR(+v[k])}</span></div>${esc_(k)}`, true);
    }
    return "";
  };
  const grade = () => `<div class="cf-item full" data-se="atributos_por_posicao"><div class="cf-tx"><b>Peso de cada atributo por posição</b>
      <small>0 = não conta; quanto maior, mais conta. Os cards continuam mostrando todos os atributos.</small></div>
    <div class="tbl"><table class="cfg-grade"><thead><tr><th>Posição</th><th colspan="6">Pesos</th></tr></thead><tbody>
    ${POS_GRADE.map(([pos, cod, sigs]) => `<tr><td><b>${pos}</b></td>${sigs.map(sg => { const k = `pp_${cod}_${sg}`; usadas.add(k);
      return `<td><label><span>${sg}</span><input data-k="${k}" value="${esc(numBR(+v[k]))}" inputmode="decimal"></label></td>`; }).join("")}</tr>`).join("")}
    </tbody></table></div></div>`;
  const html = CFG_GRUPOS.map(g => `<details class="card cfg-grupo"><summary><h3>${g.t}</h3><p class="note">${g.d}</p></summary>
    ${g.resumo ? `<div class="cf-resumo" id="cf-resumo-${g.resumo}"></div>` : ""}
    ${g.itens.map(ctl).join("")}${g.grade ? grade() : ""}${g.local ? campoLocal(v.jogo_local) : ""}</details>`).join("");
  const outras = config.filter(x => !usadas.has(x.chave) && !x.chave.startsWith("pp_"));
  c.innerHTML = `<p class="note">Toque em um grupo para abrir. Só o que você mudar é salvo, ao tocar em Salvar.</p>${html}
    ${outras.length ? `<details class="card cfg-grupo"><summary><h3>⚙️ Outras</h3><p class="note">Itens sem grupo.</p></summary>
      ${outras.map(x => item({ t: x.descricao || x.chave }, `<input class="cf-txt" data-k="${x.chave}" value="${esc(x.valor)}">`)).join("")}</details>` : ""}
    <div class="cfg-barra"><button class="btn ok" onclick="admSalvarConfig()">Salvar configurações</button><span id="cfg-msg"></span></div>`;
  c.querySelectorAll("[data-k]").forEach(e => { e.dataset.orig = e.value; });
  // horas gravadas num formato antigo (ex.: "16") já saem certas no próximo salvar
  for (const k of ["presenca_abre_hora", "presenca_prioridade_hora", "presenca_fecha_hora", "jogo_hora"]) {
    const e = c.querySelector(`[data-k="${k}"]`); const bruto = config.find(x => x.chave === k)?.valor;
    if (e && bruto !== horaOk(bruto)) e.dataset.orig = bruto;
  }
  cfgAtualiza();
}
function cfgCampo(k) { return document.querySelector(`#adm-corpo [data-k="${k}"]`); }
function cfgPor(k, val, redesenha) {
  CFG.v[k] = String(val);
  const e = cfgCampo(k); if (e) e.value = String(val);
  cfgAtualiza();
}
function cfgMarca(bt) { bt.parentNode.querySelectorAll("button").forEach(b => b.classList.toggle("on", b === bt)); }
function cfgItem(k) { for (const g of CFG_GRUPOS) for (const it of g.itens) if (it.k === k) return it; }
function cfgPasso(k, dir) {
  const it = cfgItem(k);
  const passo = it.passo || (it.tipo === "pct" ? 5 : 1);
  if (it.tipo === "pct") {
    const p = Math.max(it.min ?? 0, Math.min(it.max ?? 100, Math.round(+CFG.v[k] * 100) + dir * passo));
    $(`#cfv-${k}`).textContent = p + "%"; return cfgPor(k, p / 100);
  }
  const n = Math.max(it.min ?? 0, Math.min(it.max ?? 999, Math.round((+CFG.v[k] + dir * passo) * 100) / 100));
  $(`#cfv-${k}`).textContent = it.tipo === "pcti" ? n + "%" : numBR(n);
  cfgPor(k, n);
}
function cfgPar(k, k2, pa) {
  $(`#cfa-${k}`).textContent = pa + "%"; $(`#cfb-${k}`).textContent = (100 - pa) + "%";
  cfgPor(k, pa / 100); if (k2) cfgPor(k2, Math.round(100 - pa) / 100);
}
function cfgImp(k, x) { $(`#cfi-${k}`).textContent = `${IMP(x)} · ${numBR(x)}`; cfgPor(k, Math.round(x * 10) / 10); }
/* mostra/esconde itens dependentes, monta as opções de "dias antes" e os textos calculados */
function cfgAtualiza() {
  const v = CFG.v, dia = +v.jogo_dia;
  document.querySelectorAll("#adm-corpo [data-se]").forEach(e => { e.hidden = !ligado(e.dataset.se); });
  const nomeDia = n => n === 0 ? `${DIAS_CFG[dia]} · dia do jogo` : `${DIAS_CFG[(dia - n + 70) % 7]} · ${n} dia${n > 1 ? "s" : ""} antes`;
  for (const k of ["presenca_abre", "presenca_prioridade", "presenca_fecha"]) {
    const s = document.getElementById("cfp-" + k); if (!s) continue;
    const atual = +v[k + "_dias"];
    s.innerHTML = [...Array(8).keys()].map(n => `<option value="${n}" ${n === atual ? "selected" : ""}>${nomeDia(n)}</option>`).join("");
  }
  const quando = k => `${DIAS_CFG[(dia - +v[k + "_dias"] + 70) % 7].toLowerCase()} às ${horaOk(v[k + "_hora"])}`;
  const r = document.getElementById("cf-resumo-presenca");
  if (r) r.innerHTML = !ligado("modulo_presenca") ? "Presença pelo app desligada."
    : `<b>Como fica:</b> jogo ${DIAS_CFG[dia].toLowerCase()} às ${horaOk(v.jogo_hora)}. ${ligado("presenca_auto") ? `A lista abre ${quando("presenca_abre")}` : "O organizador abre a lista"}, fixos têm prioridade até ${quando("presenca_prioridade")} e a lista fecha ${quando("presenca_fecha")}. ${v.presenca_vagas_linha} vagas na linha e ${v.presenca_vagas_gol} no gol.`;
  const lb = document.querySelector('[data-calc="lembrete"]');
  if (lb) {
    // dia/hora do fechamento menos as horas do lembrete
    const [hh, mm] = horaOk(v.presenca_fecha_hora).split(":").map(Number);
    const fecha = ((dia - +v.presenca_fecha_dias + 7) % 7) * 24 * 60 + hh * 60 + mm;
    const lem = ((fecha - +v.notif_lembrete_presenca_horas * 60) % (7 * 1440) + 7 * 1440) % (7 * 1440);
    lb.textContent = `Com os prazos de hoje: ${DIAS_CFG[Math.floor(lem / 1440)].toLowerCase()} por volta das ${String(Math.floor(lem % 1440 / 60)).padStart(2, "0")}:${String(lem % 60).padStart(2, "0")}.`;
  }
}
