/**
 * Nota geral (0–99) dos jogadores, atributos dos cards e histórico.
 *
 * Partes:
 *  - Votação (peso_votacao): atributos do último ciclo encerrado (peso_atributos), com peso conforme a posição
 *    principal (PESOS_POSICAO; desligue com atributos_por_posicao = 0) + notas das rodadas
 *    (últimas `rodadas_media` rodadas com votação encerrada, as mais recentes pesando mais).
 *    Sem atributos nem votos, usa a nota inicial do administrador.
 *  - Números (peso_numeros): aproveitamento e gols por jogo dos últimos 12 meses, comparados aos outros jogadores
 *    (num_peso_aproveitamento / num_peso_gols; goleiros: num_gol_peso_aproveitamento / num_gol_peso_sofridos).
 *  - Uma nota só conta com pelo menos `votos_min` votos (protege o anonimato).
 *  - De uma rodada para a outra a nota muda no máximo `variacao_max_rodada` pontos.
 *
 * Escalas: votos de 1 a 5 viram 40 a 99 (1 → 40, 3 → 69,5, 5 → 99).
 */

export const ATRIBUTOS_LINHA = [["FIN", "Finalização"], ["PAS", "Passe"], ["DRI", "Drible"], ["DEF", "Defesa"], ["VEL", "Velocidade"], ["FIS", "Físico"]];
export const ATRIBUTOS_GOL = [["REF", "Reflexo"], ["ELA", "Elasticidade"], ["POS", "Posicionamento"], ["SAI", "Saída do gol"], ["REP", "Reposição"], ["PES", "Jogo com os pés"]];

/** Peso de cada atributo na nota geral, conforme a posição principal (sem posição: todos iguais). */
export const PESOS_POSICAO = {
  "Atacante":       { FIN: 3,   DRI: 2,   VEL: 2,   PAS: 1,   FIS: 1,   DEF: 0.5 },
  "Meio ofensivo":  { PAS: 3,   DRI: 2.5, FIN: 2,   VEL: 1,   FIS: 1,   DEF: 0.5 },
  "Meio defensivo": { PAS: 3,   DEF: 2.5, FIS: 1.5, DRI: 1,   VEL: 1,   FIN: 1 },
  "Ala":            { VEL: 3,   DRI: 2,   PAS: 2,   FIS: 1.5, DEF: 1.5, FIN: 1 },
  "Defesa":         { DEF: 3,   FIS: 2,   VEL: 1.5, PAS: 1.5, DRI: 0.5, FIN: 0.5 },
  "Goleiro":        { REF: 2,   POS: 2,   ELA: 1.5, SAI: 1.5, REP: 1,   PES: 0.5 },
};

export const CODIGO_POSICAO = { "Atacante": "ata", "Meio ofensivo": "mo", "Meio defensivo": "md", "Ala": "ala", "Defesa": "def", "Goleiro": "gol" };
/** Pesos da posição, com o que estiver na configuração (chaves pp_<posição>_<atributo>) por cima do padrão. */
export function pesosDaPosicao(pos, cfg = {}) {
  const base = PESOS_POSICAO[pos]; if (!base) return {};
  const cod = CODIGO_POSICAO[pos], r = {};
  for (const sig of Object.keys(base)) { const v = cfg[`pp_${cod}_${sig}`]; r[sig] = v != null && !isNaN(Number(v)) ? Number(v) : base[sig]; }
  return r;
}

export const para99 = n => 40 + (n - 1) * 14.75;
export const para5 = o => Math.max(1, Math.min(5, 1 + (o - 40) / 14.75));
export const ehGoleiro = j => j.pos_principal === "Goleiro";
export const atributosDe = j => (ehGoleiro(j) ? ATRIBUTOS_GOL : ATRIBUTOS_LINHA);

/** Média com descarte da maior e da menor nota (se configurado e houver votos suficientes). */
export function mediaVotos(notas, cfg) {
  if (!notas.length) return null;
  let v = [...notas].sort((a, b) => a - b);
  if (Number(cfg.descartar_extremos ?? 1) && v.length >= Number(cfg.descartar_extremos_min ?? 5)) v = v.slice(1, -1);
  return v.reduce((s, x) => s + x, 0) / v.length;
}

/** Média ponderada de duas partes (pesos em qualquer escala; se os dois forem 0, meio a meio). */
function mistura(a, b, wa, wb) {
  wa = Math.max(0, Number(wa)); wb = Math.max(0, Number(wb));
  return wa + wb > 0 ? (wa * a + wb * b) / (wa + wb) : (a + b) / 2;
}

function percentil(valor, lista) {
  if (!lista.length) return 0.5;
  let abaixo = 0, igual = 0;
  for (const x of lista) { if (x < valor) abaixo++; else if (x === valor) igual++; }
  return (abaixo + 0.5 * igual) / lista.length;
}

export function faixaDe(overall, cfg) {
  if (overall == null) return "sem";
  if (overall >= Number(cfg.faixa_destaque ?? 85)) return "destaque";
  if (!Number(cfg.cards_faixas ?? 0)) return "padrao";
  if (overall >= Number(cfg.faixa_ouro ?? 75)) return "ouro";
  if (overall >= Number(cfg.faixa_prata ?? 65)) return "prata";
  return "bronze";
}

/**
 * Craque de cada rodada com votação encerrada: maior média do grupo (empate: todos os empatados).
 * Só conta quem recebeu pelo menos max(3, votos_min) votos.
 * @returns [{jogo_id, data, jogador_id, media, votos, time, gols, placar}] em ordem de data
 */
export function craquesDasRodadas({ jogos, participacoes, votos, config = {}, soGoleiros = false }) {
  const minV = Math.max(3, Number(config.votos_min ?? 3));
  const porJogo = new Map();
  for (const v of votos || []) {
    const m = porJogo.get(v.jogo_id) || porJogo.set(v.jogo_id, new Map()).get(v.jogo_id);
    (m.get(v.avaliado_id) || m.set(v.avaliado_id, []).get(v.avaliado_id)).push(v.nota);
  }
  const out = [];
  for (const jg of [...jogos].sort((a, b) => a.data.localeCompare(b.data))) {
    const m = porJogo.get(jg.id); if (!m) continue;
    const ps = participacoes.filter(p => p.jogo_id === jg.id);
    const g = t => ps.filter(p => p.time === t).reduce((s, p) => s + (p.gols || 0), 0) + ps.filter(p => p.time !== t).reduce((s, p) => s + (p.gols_contra || 0), 0);
    const placar = { Azul: [g("Azul"), g("Verde")], Verde: [g("Verde"), g("Azul")] };
    const medias = [];
    for (const [id, ns] of m) if (ns.length >= minV && (!soGoleiros || ps.some(p => p.jogador_id === id && p.goleiro))) medias.push({ id, media: mediaVotos(ns, config), votos: ns.length });
    if (!medias.length) continue;
    const max = Math.max(...medias.map(x => x.media));
    for (const x of medias.filter(x => Math.abs(x.media - max) < 1e-9)) {
      const p = ps.find(q => q.jogador_id === x.id); if (!p) continue;
      out.push({ jogo_id: jg.id, data: jg.data, jogador_id: x.id, media: Math.round(x.media * 100) / 100, votos: x.votos,
        time: p.time, goleiro: !!p.goleiro, gols: p.gols || 0, placar: placar[p.time].join("×") });
    }
  }
  return out;
}

/** Paredão da rodada: o goleiro com a maior nota da rodada (empate: todos), com o mesmo mínimo de votos do craque. */
export const paredoesDasRodadas = d => craquesDasRodadas({ ...d, soGoleiros: true });

/**
 * @param d.jogadores     [{id, nome, tipo, pos_principal, nota_ajuste}]
 * @param d.jogos         jogos finalizados [{id, data}]
 * @param d.participacoes [{jogo_id, jogador_id, time, goleiro, gols, gols_contra}]
 * @param d.votos         votos de rodadas JÁ ENCERRADAS [{jogo_id, avaliado_id, nota}]
 * @param d.atributos     avaliações do último ciclo encerrado [{avaliado_id, atributo, nota}]
 * @param d.config        {chave: valor}
 */
export function calcularNotas(d) {
  const cfg = d.config || {};
  const pv = Number(cfg.peso_votacao ?? 0.6), pn = Number(cfg.peso_numeros ?? 0.4);
  const pa = Number(cfg.peso_atributos ?? 0.5);
  const nRod = Math.max(1, Number(cfg.rodadas_media ?? 6));
  const varMax = Number(cfg.variacao_max_rodada ?? 3);
  const minPres = Number(cfg.min_presenca ?? 0.3);
  const minVotos = Math.max(1, Number(cfg.votos_min ?? 3));

  const jogos = [...d.jogos].sort((a, b) => a.data.localeCompare(b.data));
  const porJogo = new Map(jogos.map(j => [j.id, []]));
  for (const p of d.participacoes) porJogo.get(p.jogo_id)?.push(p);

  // placar e resultado de cada participação
  const resultado = new Map(); // jogo_id -> {Azul:[pro,contra], Verde:[...]}
  for (const j of jogos) {
    const ps = porJogo.get(j.id);
    const g = t => ps.filter(p => p.time === t).reduce((s, p) => s + (p.gols || 0), 0) + ps.filter(p => p.time !== t).reduce((s, p) => s + (p.gols_contra || 0), 0);
    const a = g("Azul"), v = g("Verde");
    resultado.set(j.id, { Azul: [a, v], Verde: [v, a] });
  }

  // médias das rodadas por jogador
  const votosPor = new Map(); // `${jogo}:${jogador}` -> [notas]
  for (const v of d.votos || []) { const k = `${v.jogo_id}:${v.avaliado_id}`; (votosPor.get(k) || votosPor.set(k, []).get(k)).push(v.nota); }

  // atributos (0–99) do último ciclo
  const attrPor = new Map(); // jogador -> {SIG: [notas]}
  for (const a of d.atributos || []) {
    const m = attrPor.get(a.avaliado_id) || attrPor.set(a.avaliado_id, {}).get(a.avaliado_id);
    (m[a.atributo] ||= []).push(a.nota);
  }
  const atributos = new Map();
  for (const j of d.jogadores) {
    const m = attrPor.get(j.id); if (!m) continue;
    const pesos = Number(cfg.atributos_por_posicao ?? 1) ? pesosDaPosicao(j.pos_principal, cfg) : {};
    const r = {}; let soma = 0, n = 0;
    for (const [sig] of atributosDe(j)) {
      const med = m[sig] && m[sig].length >= minVotos ? mediaVotos(m[sig], cfg) : null;
      r[sig] = med == null ? null : Math.round(para99(med));
      if (med != null) { const w = pesos[sig] ?? 1; soma += para99(med) * w; n += w; }
    }
    if (n) atributos.set(j.id, { valores: r, media: soma / n, votantes: Math.max(...Object.values(m).map(x => x.length)) });
  }

  // acumuladores de números por jogador
  // números dos jogos: só os dos últimos 12 meses antes de cada jogo (janela móvel, não zera na virada do ano)
  const contrib = []; // por jogo: [{id, goleiro, pts, gols, gs}]
  let acum = new Map();
  const rodadas = new Map(d.jogadores.map(j => [j.id, []])); // [{jogo_id, data, media, votos}]
  const serie = new Map(d.jogadores.map(j => [j.id, []]));
  const atual = new Map();
  const jogPor = new Map(d.jogadores.map(j => [j.id, j]));

  const numerosAte = (k) => {
    const limite = new Date(Date.parse(jogos[k].data) - 365 * 86400000).toISOString().slice(0, 10);
    acum = new Map(d.jogadores.map(j => [j.id, { L: { j: 0, pts: 0, gols: 0 }, G: { j: 0, pts: 0, gs: 0 } }]));
    let jogados = 0;
    for (let i = 0; i <= k; i++) {
      if (jogos[i].data <= limite) continue;
      jogados++;
      for (const c of contrib[i]) {
        const a = acum.get(c.id); if (!a) continue;
        if (c.goleiro) { a.G.j++; a.G.pts += c.pts; a.G.gs += c.gs; } else { a.L.j++; a.L.pts += c.pts; a.L.gols += c.gols; }
      }
    }
    const minJ = Math.max(3, minPres * jogados);
    const elegL = [], elegG = [];
    for (const [id, a] of acum) {
      if (a.L.j >= minJ) elegL.push({ id, aprov: a.L.pts / (3 * a.L.j), gpj: a.L.gols / a.L.j });
      if (a.G.j >= 3) elegG.push({ id, aprov: a.G.pts / (3 * a.G.j), gs: a.G.gs / a.G.j });
    }
    const lA = elegL.map(x => x.aprov), lG = elegL.map(x => x.gpj), gA = elegG.map(x => x.aprov), gS = elegG.map(x => -x.gs);
    return {
      linha(id) {
        const a = acum.get(id).L; if (!a.j) return null;
        const p1 = percentil(a.pts / (3 * a.j), lA), p2 = percentil(a.gols / a.j, lG);
        return 40 + 59 * mistura(p1, p2, cfg.num_peso_aproveitamento ?? 0.5, cfg.num_peso_gols ?? 0.5);
      },
      gol(id) {
        const a = acum.get(id).G; if (!a.j) return null;
        const p1 = percentil(a.pts / (3 * a.j), gA), p2 = percentil(-(a.gs / a.j), gS);
        return 40 + 59 * mistura(p1, p2, cfg.num_gol_peso_aproveitamento ?? 0.5, cfg.num_gol_peso_sofridos ?? 0.5);
      },
    };
  };

  const compor = (j, nums, comVotoNaRodada) => {
    const at = atributos.get(j.id);
    const rs = rodadas.get(j.id).slice(-nRod);
    let rod = null;
    if (rs.length) {
      let s = 0, w = 0;
      rs.forEach((r, i) => { const peso = i + 1; s += para99(r.media) * peso; w += peso; });
      rod = s / w;
    }
    let votacao = null;
    if (at && rod != null) votacao = pa * at.media + (1 - pa) * rod;
    else if (at) votacao = at.media;
    else if (rod != null) votacao = rod;
    const inicial = j.nota_ajuste != null ? para99(Number(j.nota_ajuste)) : null;
    if (votacao == null) votacao = inicial;
    let overall = null;
    if (votacao != null && nums != null) overall = (pv * votacao + pn * nums) / (pv + pn);
    else overall = votacao ?? nums;
    return { overall, partes: { atributos: at ? at.media : null, rodadas: rod, inicial, votacao, numeros: nums }, comVotoNaRodada };
  };

  jogos.forEach((jg, k) => {
    const ps = porJogo.get(jg.id);
    contrib[k] = [];
    for (const p of ps) {
      if (!jogPor.has(p.jogador_id)) continue;
      const [pro, contra] = resultado.get(jg.id)[p.time];
      const pts = pro > contra ? 3 : pro === contra ? 1 : 0;
      contrib[k].push({ id: p.jogador_id, goleiro: !!p.goleiro, pts, gols: p.gols || 0, gs: contra });
      const vs = votosPor.get(`${jg.id}:${p.jogador_id}`);
      if (vs && vs.length >= minVotos) rodadas.get(p.jogador_id).push({ jogo_id: jg.id, data: jg.data, media: mediaVotos(vs, cfg), votos: vs.length, time: p.time, resultado: pts === 3 ? "V" : pts === 1 ? "E" : "D", placar: `${pro}×${contra}` });
    }
    const nums = numerosAte(k);
    for (const p of ps) {
      const j = jogPor.get(p.jogador_id); if (!j) continue;
      const c = compor(j, ehGoleiro(j) ? nums.gol(j.id) ?? nums.linha(j.id) : nums.linha(j.id) ?? nums.gol(j.id), votosPor.has(`${jg.id}:${j.id}`));
      if (c.overall == null) continue;
      const s = serie.get(j.id), ant = s.length ? s[s.length - 1].overall : null;
      let o = c.overall;
      if (ant != null && varMax > 0) o = Math.max(ant - varMax, Math.min(ant + varMax, o));
      s.push({ jogo_id: jg.id, data: jg.data, overall: o });
      atual.set(j.id, { ...c, overall: o, bruto: c.overall });
    }
  });

  // quem nunca jogou (ou jogou só antes): nota sem números
  const ultimo = jogos.length - 1;
  const numsFinal = jogos.length ? numerosAte(ultimo) : null;
  const res = [];
  for (const j of d.jogadores) {
    let c = atual.get(j.id);
    if (!c) {
      const nums = numsFinal ? (ehGoleiro(j) ? numsFinal.gol(j.id) ?? numsFinal.linha(j.id) : numsFinal.linha(j.id) ?? numsFinal.gol(j.id)) : null;
      c = compor(j, nums, false);
    }
    const overall = c.overall == null ? null : Math.round(c.overall);
    const at = atributos.get(j.id);
    res.push({
      id: j.id, overall, faixa: faixaDe(overall, cfg),
      atributos: at ? at.valores : null, votantesAtributos: at ? at.votantes : 0,
      rodadas: rodadas.get(j.id).slice(-6), serie: serie.get(j.id).map(s => ({ data: s.data, overall: Math.round(s.overall) })),
      partes: Object.fromEntries(Object.entries(c.partes).map(([k, v]) => [k, v == null ? null : Math.round(v * 10) / 10])),
    });
  }

  const craques = craquesDasRodadas({ jogos, participacoes: d.participacoes, votos: d.votos, config: cfg });
  const dataUltimo = craques.length ? craques[craques.length - 1].data : null;
  const craque = craques.filter(c => c.data === dataUltimo);
  return { jogadores: res, craque: craque[0] || null, craquesUltima: craque, craques };
}
