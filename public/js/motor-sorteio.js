/* Motor do sorteio dos times — funções puras (usadas no app e nos testes)
 *
 * Regras do grupo:
 * - Goleiros do dia: um por time (o mais forte vai para o time de linha mais fraco).
 * - Linha dividida em potes pela nota: cada time recebe a mesma quantidade de cada pote.
 * - Entre as divisões possíveis, escolhe uma das mais equilibradas (força, posições, regras),
 *   evitando repetir os times da semana anterior.
 * - Titulares: quem jogou o jogo anterior tem preferência; convidados e ausentes no jogo anterior
 *   começam no banco; faltando gente, fixos antes de convidados; tenta equilibrar posições.
 */
(function () {
  const GRUPO = { "Defesa": "D", "Ala": "A", "Meio defensivo": "M", "Meio ofensivo": "M", "Atacante": "T" };
  const ALVO_TITULARES = { D: 1, A: 2, M: 2, T: 1 };
  const SIGLAS = ["FIN", "PAS", "DRI", "DEF", "VEL", "FIS"];
  // A = Azul, B = Verde
  const TIME_FIXO = { sempre_azul: { lado: "A", obrigatoria: true }, sempre_verde: { lado: "B", obrigatoria: true },
    pref_azul: { lado: "A", obrigatoria: false }, pref_verde: { lado: "B", obrigatoria: false } };

  function rngPadrao() { return Math.random(); }
  function embaralhar(lista, rng) {
    const a = lista.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }
  const soma = (lista, f) => lista.reduce((s, x) => s + f(x), 0);
  const grupo = p => GRUPO[p] || null;

  /** Divide a lista (já ordenada da maior para a menor nota) em `k` potes de tamanhos parecidos. */
  function potes(lista, k) {
    const n = lista.length, out = [];
    k = Math.max(1, Math.min(k, n || 1));
    let ini = 0;
    for (let i = 0; i < k; i++) { const tam = Math.floor(n / k) + (i < n % k ? 1 : 0); out.push(lista.slice(ini, ini + tam)); ini += tam; }
    return out;
  }

  function contarGrupos(time) {
    const c = { D: 0, A: 0, M: 0, T: 0 };
    for (const j of time) { const g = grupo(j.pos1); if (g) c[g]++; }
    return c;
  }

  /** Custo de uma divisão: quanto menor, melhor. */
  /**
   * Quantos jogadores "sobram" de um lado em cada posição (pela posição principal).
   * Com número ímpar numa posição, 1 de diferença é inevitável e não conta.
   * Meio defensivo e meio ofensivo contam separados e, juntos, também precisam ficar equilibrados:
   * assim, quando não há par de um deles, um MD de um lado e um MO do outro resolve.
   */
  const POSICOES = ["Defesa", "Ala", "Meio defensivo", "Meio ofensivo", "Atacante"];
  function desequilibrioPosicoes(A, B) {
    const conta = t => { const c = {}; for (const j of t) if (j.pos1) c[j.pos1] = (c[j.pos1] || 0) + 1; return c; };
    const cA = conta(A), cB = conta(B);
    const sobra = (a, b) => Math.max(0, Math.abs(a - b) - ((a + b) % 2));
    let d = 0;
    for (const p of POSICOES) {
      if (p === "Meio defensivo" || p === "Meio ofensivo") continue;
      d += sobra(cA[p] || 0, cB[p] || 0);
    }
    const mdA = cA["Meio defensivo"] || 0, mdB = cB["Meio defensivo"] || 0, moA = cA["Meio ofensivo"] || 0, moB = cB["Meio ofensivo"] || 0;
    d += Math.max(sobra(mdA, mdB) + sobra(moA, moB), sobra(mdA + moA, mdB + moB));
    return d;
  }

  /** Lados possíveis dos goleiros titulares do dia (um por time). */
  function opcoesGoleiros(gks) {
    if (!gks.length) return [{}];
    if (gks.length === 1) return [{ [gks[0].id]: "A" }, { [gks[0].id]: "B" }];
    return [{ [gks[0].id]: "A", [gks[1].id]: "B" }, { [gks[0].id]: "B", [gks[1].id]: "A" }];
  }
  /** Custo das regras quebradas, dado o lado de cada um ({id: "A"|"B"}). */
  function custoRegras(ladoDe, ctx) {
    let c = 0;
    for (const r of ctx.regras) {
      // time fixo (um jogador)
      if (TIME_FIXO[r.regra]) {
        const lado = ladoDe[r.a];
        if (lado && lado !== TIME_FIXO[r.regra].lado) c += TIME_FIXO[r.regra].obrigatoria ? 100 : ctx.pesoPref;
        continue;
      }
      // grupo: nunca todos no mesmo time
      if (r.regra === "grupo_espalhado") {
        const lados = (r.ids || []).map(id => ladoDe[id]).filter(Boolean);
        if (lados.length >= 2 && lados.every(l => l === lados[0])) c += 100;
        continue;
      }
      const a = ladoDe[r.a], b = ladoDe[r.b];
      if (!a || !b) continue;
      if (r.regra === "nunca_juntos" && a === b) c += 100;
      if (r.regra === "sempre_juntos" && a !== b) c += 100;
      // preferenciais: seguidas enquanto custarem menos que `pesoPref` de diferença de força
      if (r.regra === "pref_separados" && a === b) c += ctx.pesoPref;
      if (r.regra === "pref_juntos" && a !== b) c += ctx.pesoPref;
      // "sempre que possível": acima de qualquer desequilíbrio, abaixo das obrigatórias
      if (r.regra === "sp_separados" && a === b) c += 30;
    }
    return c;
  }

  function custo(A, B, ctx) {
    const fA = soma(A, j => j.nota), fB = soma(B, j => j.nota);
    let c = Math.abs(fA - fB);
    c += ctx.pesoPosicao * desequilibrioPosicoes(A, B);
    const ladoDe = {};
    A.forEach(j => ladoDe[j.id] = "A"); B.forEach(j => ladoDe[j.id] = "B");
    // regras: valem também para os goleiros (conta a melhor forma de colocar os dois no gol)
    if (ctx.regras.length) c += Math.min(...(ctx.opcoesGol || [{}]).map(op => custoRegras({ ...ctx.ladosFixos, ...op, ...ladoDe }, ctx)));
    // opção: convidados espalhados entre os times
    if (ctx.dividirConvidados) {
      const d = Math.abs(A.filter(j => j.tipo === "Convidado").length - B.filter(j => j.tipo === "Convidado").length);
      c += ctx.dividirConvidados * Math.max(0, d - 1);
    }
    // opção: equilibrar cada atributo (escala 1–5; sem atributos, vale a nota)
    if (ctx.equilibrarAtributos) {
      let dif = 0;
      for (const s of SIGLAS) dif += Math.abs(soma(A, j => j.attrs?.[s] ?? j.nota) - soma(B, j => j.attrs?.[s] ?? j.nota));
      c += ctx.equilibrarAtributos * dif / SIGLAS.length;
    }
    // desempate: canhotos divididos entre os times (ambidestros não contam)
    if (ctx.pesoPe) {
      const cA = A.filter(j => j.pe === "Canhoto").length, cB = B.filter(j => j.pe === "Canhoto").length;
      c += ctx.pesoPe * Math.max(0, Math.abs(cA - cB) - ((cA + cB) % 2));
    }
    // evitar repetir a divisão da semana anterior
    const comLado = [...A, ...B].filter(j => ctx.ultimoLado[j.id]);
    if (comLado.length >= 6) {
      const iguais = comLado.filter(j => (ladoDe[j.id] === "A" ? "Azul" : "Verde") === ctx.ultimoLado[j.id]).length;
      const sim = Math.max(iguais, comLado.length - iguais) / comLado.length;
      if (sim >= 0.85) c += 2;
    }
    return c;
  }

  /** Escolhe os titulares de um time pela ordem de preferência e equilíbrio de posições. */
  function definirTitulares(linha, vagas, rng = rngPadrao, rodizio = false) {
    // rodízio: entre os fixos que jogaram, quem foi reserva no jogo anterior vem primeiro
    const faixa = j => j.tipo === "Convidado" ? 3 : !j.jogouUltimo ? 2 : rodizio && !j.foiReserva ? 1 : 0;
    const restantes = embaralhar(linha, rng);
    const titulares = [];
    const cont = { D: 0, A: 0, M: 0, T: 0 };
    while (titulares.length < Math.min(vagas, linha.length)) {
      const menorFaixa = Math.min(...restantes.map(faixa));
      const candidatos = restantes.filter(j => faixa(j) === menorFaixa);
      // posições já cobertas pelos titulares, contando a posição secundária
      const cobertas = new Set(titulares.flatMap(t => [grupo(t.pos1), grupo(t.pos2)]).filter(Boolean));
      const nota = j => {
        const g1 = grupo(j.pos1), g2 = grupo(j.pos2);
        const falta = g => (g ? ALVO_TITULARES[g] - cont[g] : 0);
        // quem cobre uma posição que ninguém cobre (nem como secundária) vem primeiro
        const descoberta = (g1 && !cobertas.has(g1) ? 10 : 0) + (g2 && !cobertas.has(g2) ? 5 : 0);
        return descoberta + falta(g1) + 0.5 * Math.max(0, falta(g2));
      };
      candidatos.sort((x, y) => nota(y) - nota(x));
      const esc = candidatos[0];
      titulares.push(esc);
      const g = grupo(esc.pos1); if (g) cont[g]++;
      restantes.splice(restantes.indexOf(esc), 1);
    }
    return { titulares, reservas: restantes.sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")) };
  }

  /**
   * @param {object} o
   * @param {Array}  o.jogadores  presentes: {id, nome, tipo, pos1, pos2, nota, jogaNoGol, jogouUltimo}
   * @param {Array}  o.goleiros   ids dos goleiros do dia
   * @param {Array}  o.regras     {a, b, regra: 'nunca_juntos'|'sempre_juntos'|'sp_separados'|'pref_separados'|'pref_juntos'}
   * @param {number} o.pesoPref   custo de quebrar uma regra preferencial (padrão 1,5)
   * @param {object} o.ultimoLado {id: 'Azul'|'Verde'} do jogo anterior
   * @param {boolean} o.rodizio   rodízio do banco (jogador.foiReserva = reserva no jogo anterior)
   * @param {number} o.dividirConvidados  peso para espalhar convidados (0 = desligado)
   * @param {number} o.pesoPosicao custo de cada jogador sobrando numa posição (padrão 1,2 — vale mais que 1 ponto de nota)
   * @param {string} o.ladoGoleiroExtra  lado ('Azul'/'Verde') que teve goleiro extra (reserva de gol) no último jogo; o extra vai para o outro
   * @param {number} o.pesoPe     desempate pelo pé: divide os canhotos (jogador.pe; padrão 0,6)
   * @param {number} o.equilibrarAtributos peso para equilibrar cada atributo (jogador.attrs em 1–5; 0 = desligado)
   */
  function sortear(o) {
    const rng = o.rng || rngPadrao;
    const ctx = { regras: o.regras || [], ultimoLado: o.ultimoLado || {}, pesoPref: o.pesoPref ?? 1.5,
      dividirConvidados: o.dividirConvidados || 0, equilibrarAtributos: o.equilibrarAtributos || 0, pesoPe: o.pesoPe ?? 0.6,
      pesoPosicao: o.pesoPosicao ?? 1.2 };
    const avisos = [];
    const porId = Object.fromEntries(o.jogadores.map(j => [j.id, j]));
    const marcados = (o.goleiros || []).map(id => porId[id]).filter(Boolean);
    let gks = marcados.slice(), extras = [];
    // mais de 2 goleiros: o(s) de menor nota ficam de reserva de gol; nunca entram na linha, nos potes, na força nem nas posições
    if (gks.length > 2) { gks.sort((a, b) => b.nota - a.nota); extras = gks.slice(2); gks = gks.slice(0, 2); }
    const linha = o.jogadores.filter(j => !marcados.includes(j)).sort((a, b) => b.nota - a.nota);
    const ps = potes(linha, o.potes || 3);
    // lado do goleiro extra: alterna em relação ao último jogo ("Azul"/"Verde"); sem histórico, sorteia
    const anterior = o.ladoGoleiroExtra === "Azul" ? "A" : o.ladoGoleiroExtra === "Verde" ? "B" : null;
    const ladoExtra0 = anterior ? (anterior === "A" ? "B" : "A") : (rng() < 0.5 ? "A" : "B");
    const resA = [], resB = [];
    extras.forEach((g, i) => ((i % 2 === 0 ? ladoExtra0 : (ladoExtra0 === "A" ? "B" : "A")) === "A" ? resA : resB).push(g));
    // linha ímpar + extras ímpares: o time com o goleiro extra fica com a linha menor (os dois terminam com o mesmo total)
    const compensar = extras.length % 2 === 1 && linha.length % 2 === 1;
    if (extras.length) avisos.push(`Goleiro extra: ${extras.map(j => j.nome).join(", ")} fica de reserva de gol (fora dos potes e da força), ${extras.length === 1 ? "no " + (ladoExtra0 === "A" ? "Azul" : "Verde") : "um em cada time"}.`);

    ctx.opcoesGol = opcoesGoleiros(gks);
    ctx.ladosFixos = Object.fromEntries([...resA.map(j => [j.id, "A"]), ...resB.map(j => [j.id, "B"])]);

    // busca aleatória respeitando os potes
    const vistos = new Map();
    const tentativas = o.tentativas || 3000;
    for (let t = 0; t < tentativas; t++) {
      const A = [], B = [];
      let extraA = compensar ? ladoExtra0 === "B" : rng() < 0.5;
      for (const pote of ps) {
        const emb = embaralhar(pote, rng);
        const meio = Math.floor(emb.length / 2);
        let paraA = meio;
        if (emb.length % 2) { if (extraA) paraA++; extraA = !extraA; }
        A.push(...emb.slice(0, paraA)); B.push(...emb.slice(paraA));
      }
      const chave = A.map(j => j.id).sort((x, y) => x - y).join(",");
      if (vistos.has(chave)) continue;
      vistos.set(chave, { A, B, c: custo(A, B, ctx) });
    }
    const ordenadas = [...vistos.values()].sort((x, y) => x.c - y.c);
    const melhor = ordenadas[0]?.c ?? 0;
    const boas = ordenadas.filter(x => x.c <= melhor + 0.6).slice(0, 12);
    let { A, B } = boas[Math.floor(rng() * boas.length)] || { A: [], B: [] };

    // goleiros: o mais forte vai para o time de linha mais fraco
    const fA = soma(A, j => j.nota), fB = soma(B, j => j.nota);
    const gkOrd = gks.slice().sort((a, b) => b.nota - a.nota);
    let gkA = null, gkB = null;
    if (gkOrd.length === 2) { if (fA <= fB) [gkA, gkB] = gkOrd; else [gkB, gkA] = gkOrd; }
    else if (gkOrd.length === 1) { if (fA <= fB) gkA = gkOrd[0]; else gkB = gkOrd[0]; }
    // regras que envolvem goleiro (time fixo, juntos, separados): troca os goleiros de lado se isso cumprir melhor
    const lados = (a, b) => ({ ...ctx.ladosFixos, ...(a ? { [a.id]: "A" } : {}), ...(b ? { [b.id]: "B" } : {}),
      ...Object.fromEntries([...A.map(j => [j.id, "A"]), ...B.map(j => [j.id, "B"])]) });
    if (custoRegras(lados(gkB, gkA), ctx) < custoRegras(lados(gkA, gkB), ctx)) [gkA, gkB] = [gkB, gkA];
    const ladoFinal = lados(gkA, gkB);
    const semGoleiro = [];
    if (!gkA) semGoleiro.push(["Azul", A]);
    if (!gkB) semGoleiro.push(["Verde", B]);
    for (const [nome, time] of semGoleiro) {
      const sug = time.filter(j => j.jogaNoGol).map(j => j.nome);
      avisos.push(`Time ${nome} sem goleiro.${sug.length ? " Sugestão: " + sug.join(" ou ") + "." : " Escolha alguém do time para o gol."}`);
    }

    const vagas = o.linhaPorTime || 6;
    const tA = definirTitulares(A, vagas, rng, !!o.rodizio), tB = definirTitulares(B, vagas, rng, !!o.rodizio);
    for (const r of ctx.regras) {
      if (TIME_FIXO[r.regra]) {
        const j = porId[r.a]; if (!j) continue;
        const naA = ladoFinal[r.a] === "A", quer = TIME_FIXO[r.regra].lado === "A";
        if (naA !== quer) avisos.push(TIME_FIXO[r.regra].obrigatoria
          ? `Não foi possível colocar ${j.nome} no ${quer ? "Azul" : "Verde"}.`
          : `${j.nome} ficou no ${naA ? "Azul" : "Verde"} (regra preferencial) para os times ficarem equilibrados.`);
        continue;
      }
      if (r.regra === "grupo_espalhado") {
        const pres = (r.ids || []).filter(id => ladoFinal[id]);
        if (pres.length >= 2 && pres.every(id => ladoFinal[id] === ladoFinal[pres[0]]))
          avisos.push(`Não foi possível separar o grupo ${pres.map(id => porId[id].nome).join(", ")}.`);
        continue;
      }
      const ladoA = x => ladoFinal[x] === "A", ladoB = x => ladoFinal[x] === "B";
      const ambos = (ladoA(r.a) || ladoB(r.a)) && (ladoA(r.b) || ladoB(r.b));
      if (!ambos) continue;
      const juntos = (ladoA(r.a) && ladoA(r.b)) || (ladoB(r.a) && ladoB(r.b));
      if ((r.regra === "nunca_juntos" && juntos) || (r.regra === "sempre_juntos" && !juntos))
        avisos.push(`Não foi possível respeitar a regra entre ${porId[r.a].nome} e ${porId[r.b].nome}.`);
      if ((r.regra === "pref_separados" && juntos) || (r.regra === "pref_juntos" && !juntos))
        avisos.push(`${porId[r.a].nome} e ${porId[r.b].nome} ficaram ${juntos ? "juntos" : "separados"} (regra preferencial) para os times ficarem equilibrados.`);
      if (r.regra === "sp_separados" && juntos)
        avisos.push(`${porId[r.a].nome} e ${porId[r.b].nome} ficaram juntos: não havia como separar sem quebrar uma regra obrigatória ou outra "sempre que possível".`);
    }
    const montar = (gk, linhaT, tit, golReserva) => ({
      goleiro: gk, golReserva, linha: linhaT, titulares: tit.titulares, reservas: tit.reservas,
      forca: soma(linhaT, j => j.nota), media: linhaT.length ? soma(linhaT, j => j.nota) / linhaT.length : 0,
    });
    return { azul: montar(gkA, A, tA, resA), verde: montar(gkB, B, tB, resB), avisos, potes: ps.map(p => p.map(j => j.id)), custo: boas.length ? melhor : null, combinacoes: vistos.size };
  }

  /** Para quem chegou atrasado: qual time fica mais equilibrado com ele. */
  function sugerirTime(jogador, azul, verde, regras = [], pesoPref = 1.5, ladosFixos = {}) {
    const ctx = { regras, ladosFixos, ultimoLado: {}, pesoPref, pesoPosicao: 1.2 };
    const cA = custo([...azul, jogador], verde, ctx), cB = custo(azul, [...verde, jogador], ctx);
    return cA <= cB ? "Azul" : "Verde";
  }

  const api = { sortear, definirTitulares, sugerirTime, potes, custo };
  if (typeof globalThis !== "undefined") globalThis.MotorSorteio = api;
})();
