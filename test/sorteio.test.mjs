// Testes do motor do sorteio
import test from "node:test";
import assert from "node:assert/strict";
import "../public/js/motor-sorteio.js";
const M = globalThis.MotorSorteio;

function rngSemente(s = 42) { return () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296); }
const POS = ["Defesa", "Ala", "Meio defensivo", "Meio ofensivo", "Atacante"];
function elenco(n, extra = {}) {
  return Array.from({ length: n }, (_, i) => ({
    id: i + 1, nome: "J" + (i + 1), tipo: "Fixo", pos1: POS[i % 5], pos2: null,
    nota: 5 - (i % 9) * 0.5, jogaNoGol: false, jogouUltimo: true, ...(extra[i + 1] || {}),
  }));
}

test("16 presentes: 2 goleiros, 7 de linha por time, 6 titulares cada", () => {
  const js = elenco(16, { 15: { pos1: "Goleiro", nota: 4 }, 16: { pos1: "Goleiro", nota: 2 } });
  const r = M.sortear({ jogadores: js, goleiros: [15, 16], rng: rngSemente() });
  assert.equal(r.azul.linha.length, 7); assert.equal(r.verde.linha.length, 7);
  assert.ok(r.azul.goleiro && r.verde.goleiro);
  assert.equal(r.azul.titulares.length, 6); assert.equal(r.azul.reservas.length, 1);
  assert.ok(Math.abs(r.azul.forca - r.verde.forca) <= 1, `diferença ${r.azul.forca} x ${r.verde.forca}`);
  // goleiro mais forte vai para o time de linha mais fraco
  const fraco = r.azul.forca <= r.verde.forca ? r.azul : r.verde;
  assert.equal(fraco.goleiro.id, 15);
  assert.deepEqual(r.avisos, []);
});

test("potes: os 3 melhores não caem todos no mesmo time", () => {
  for (let s = 1; s <= 30; s++) {
    const js = elenco(14);
    const r = M.sortear({ jogadores: js, goleiros: [], rng: rngSemente(s), tentativas: 500 });
    const topIds = js.slice().sort((a, b) => b.nota - a.nota).slice(0, 3).map(j => j.id);
    const noAzul = r.azul.linha.filter(j => topIds.includes(j.id)).length;
    assert.ok(noAzul >= 1 && noAzul <= 2, `semente ${s}: ${noAzul} craques no Azul`);
  }
});

test("regra nunca juntos é respeitada", () => {
  for (let s = 1; s <= 20; s++) {
    const r = M.sortear({ jogadores: elenco(14), goleiros: [], regras: [{ a: 1, b: 2, regra: "nunca_juntos" }], rng: rngSemente(s), tentativas: 800 });
    const a1 = r.azul.linha.some(j => j.id === 1), a2 = r.azul.linha.some(j => j.id === 2);
    assert.notEqual(a1, a2, `semente ${s}`);
  }
});

test("número ímpar: jogador extra vai para o time mais fraco", () => {
  const r = M.sortear({ jogadores: elenco(15), goleiros: [], rng: rngSemente(7) });
  const [maior, menor] = r.azul.linha.length > r.verde.linha.length ? [r.azul, r.verde] : [r.verde, r.azul];
  assert.equal(maior.linha.length, 8); assert.equal(menor.linha.length, 7);
  assert.ok(maior.media <= menor.media + 0.01, "time com um a mais tem média menor");
});

test("sem goleiro suficiente: avisa e sugere quem joga no gol", () => {
  const js = elenco(15, { 15: { pos1: "Goleiro" }, 3: { jogaNoGol: true, nome: "Gabriel" } });
  const r = M.sortear({ jogadores: js, goleiros: [15], rng: rngSemente(3) });
  assert.equal(r.avisos.length, 1);
  assert.match(r.avisos[0], /sem goleiro/);
});

test("titulares: quem jogou a semana passada primeiro, convidados no banco", () => {
  const linha = [
    { id: 1, nome: "A", tipo: "Fixo", pos1: "Defesa", jogouUltimo: true, nota: 3 },
    { id: 2, nome: "B", tipo: "Fixo", pos1: "Ala", jogouUltimo: true, nota: 3 },
    { id: 3, nome: "C", tipo: "Fixo", pos1: "Ala", jogouUltimo: true, nota: 3 },
    { id: 4, nome: "D", tipo: "Fixo", pos1: "Meio defensivo", jogouUltimo: true, nota: 3 },
    { id: 5, nome: "E", tipo: "Fixo", pos1: "Atacante", jogouUltimo: false, nota: 3 },
    { id: 6, nome: "F", tipo: "Convidado", pos1: "Meio ofensivo", jogouUltimo: true, nota: 5 },
    { id: 7, nome: "G", tipo: "Fixo", pos1: "Meio ofensivo", jogouUltimo: false, nota: 3 },
    { id: 8, nome: "H", tipo: "Fixo", pos1: "Defesa", jogouUltimo: false, nota: 3 },
  ];
  const { titulares, reservas } = M.definirTitulares(linha, 6, rngSemente(1));
  const ids = titulares.map(j => j.id).sort();
  assert.ok([1, 2, 3, 4].every(i => ids.includes(i)), "os 4 que jogaram começam");
  assert.ok(reservas.some(j => j.id === 6), "convidado no banco");
  // completa com fixos que faltam posição: Atacante (E) e Meio ofensivo (G) antes de outra Defesa (H)
  assert.deepEqual(ids, [1, 2, 3, 4, 5, 7]);
});

test("sugestão para atrasado vai para o time mais fraco", () => {
  const azul = [{ id: 1, nota: 5, pos1: "Ala" }, { id: 2, nota: 5, pos1: "Ala" }];
  const verde = [{ id: 3, nota: 2, pos1: "Ala" }, { id: 4, nota: 2, pos1: "Ala" }];
  assert.equal(M.sugerirTime({ id: 9, nota: 3, pos1: "Ala" }, azul, verde), "Verde");
});

test("regras preferenciais: seguidas quando não custam equilíbrio", () => {
  for (let s = 1; s <= 15; s++) {
    const iguais = elenco(14).map(j => ({ ...j, nota: 3, pos1: "Ala" }));
    const r = M.sortear({ jogadores: iguais, goleiros: [], rng: rngSemente(s), tentativas: 800,
      regras: [{ a: 1, b: 2, regra: "pref_juntos" }, { a: 3, b: 4, regra: "pref_separados" }] });
    const azul = id => r.azul.linha.some(j => j.id === id);
    assert.equal(azul(1), azul(2), `semente ${s}: 1 e 2 deviam ficar juntos`);
    assert.notEqual(azul(3), azul(4), `semente ${s}: 3 e 4 deviam ficar separados`);
    assert.ok(!r.avisos.some(a => a.includes("preferencial")));
  }
});

test("regras preferenciais: quebradas quando deixariam os times desequilibrados", () => {
  const js = [5, 5, 1, 1, 1, 1, 1, 1].map((nota, i) => ({ id: i + 1, nome: "J" + (i + 1), tipo: "Fixo", pos1: "Ala", pos2: null, nota, jogaNoGol: false, jogouUltimo: true }));
  for (let s = 1; s <= 10; s++) {
    const r = M.sortear({ jogadores: js, goleiros: [], rng: rngSemente(s), tentativas: 500, linhaPorTime: 4, regras: [{ a: 1, b: 2, regra: "pref_juntos" }] });
    const azul = id => r.azul.linha.some(j => j.id === id);
    assert.notEqual(azul(1), azul(2), `semente ${s}: craques separados para equilibrar`);
    assert.ok(r.avisos.some(a => a.includes("regra preferencial")));
  }
  // a obrigatória continua sendo cumprida mesmo desequilibrando
  const r = M.sortear({ jogadores: js, goleiros: [], rng: rngSemente(3), tentativas: 500, linhaPorTime: 4, regras: [{ a: 1, b: 2, regra: "sempre_juntos" }] });
  assert.equal(r.azul.linha.some(j => j.id === 1), r.azul.linha.some(j => j.id === 2));
});

test("time fixo, grupo, convidados espalhados e rodízio do banco", () => {
  for (let s = 1; s <= 10; s++) {
    const r = M.sortear({ jogadores: elenco(14), goleiros: [], rng: rngSemente(s), tentativas: 800,
      regras: [{ a: 5, regra: "sempre_verde" }, { a: 1, b: 2, ids: [1, 2, 3], regra: "grupo_espalhado" }] });
    assert.ok(r.verde.linha.some(j => j.id === 5), `semente ${s}: 5 no Verde`);
    const noAzul = [1, 2, 3].filter(id => r.azul.linha.some(j => j.id === id)).length;
    assert.ok(noAzul >= 1 && noAzul <= 2, `semente ${s}: grupo espalhado`);
  }
  // convidados: com a opção ligada, ficam divididos
  const conv = elenco(14).map(j => ({ ...j, nota: 3, pos1: "Ala", tipo: j.id <= 4 ? "Convidado" : "Fixo" }));
  for (let s = 1; s <= 10; s++) {
    const r = M.sortear({ jogadores: conv, goleiros: [], rng: rngSemente(s), tentativas: 800, dividirConvidados: 1 });
    const cA = r.azul.linha.filter(j => j.tipo === "Convidado").length;
    assert.equal(cA, 2, `semente ${s}: ${cA} convidados no Azul`);
  }
  // rodízio: quem foi reserva entra de titular
  const linha = elenco(7).map(j => ({ ...j, pos1: "Ala", foiReserva: j.id === 7 }));
  for (let s = 1; s <= 10; s++) {
    const t = M.definirTitulares(linha, 6, rngSemente(s), true);
    assert.ok(t.titulares.some(j => j.id === 7), `semente ${s}`);
  }
});

test("pé preferencial: com notas iguais, os canhotos ficam divididos", () => {
  for (let s = 1; s <= 12; s++) {
    const js = elenco(12).map(j => ({ ...j, nota: 3, pos1: "Ala", pe: j.id <= 2 ? "Canhoto" : j.id === 3 ? "Ambidestro" : "Destro" }));
    const r = M.sortear({ jogadores: js, goleiros: [], rng: rngSemente(s), tentativas: 800 });
    const cA = r.azul.linha.filter(j => j.pe === "Canhoto").length;
    assert.equal(cA, 1, `semente ${s}: ${cA} canhotos no Azul`);
  }
});

test("posições: cada posição dividida; meio defensivo e ofensivo só se misturam sem par", () => {
  const pos = ["Defesa", "Defesa", "Ala", "Ala", "Meio defensivo", "Meio defensivo", "Meio ofensivo", "Atacante", "Atacante", "Meio ofensivo", "Ala", "Ala"];
  for (let s = 1; s <= 12; s++) {
    const js = pos.map((p, i) => ({ id: i + 1, nome: "J" + (i + 1), tipo: "Fixo", pos1: p, pos2: null, nota: 3 + (i % 3) * 0.5, jogaNoGol: false, jogouUltimo: true }));
    const r = M.sortear({ jogadores: js, goleiros: [], rng: rngSemente(s), tentativas: 1500 });
    const conta = (t, p) => t.linha.filter(j => j.pos1 === p).length;
    for (const p of ["Defesa", "Ala", "Meio defensivo", "Meio ofensivo", "Atacante"])
      assert.equal(conta(r.azul, p), conta(r.verde, p), `semente ${s}: ${p}`);
  }
  // sem par: 1 MD e 1 MO ficam em times diferentes
  const js2 = ["Defesa", "Defesa", "Meio defensivo", "Meio ofensivo", "Atacante", "Atacante"].map((p, i) => ({ id: i + 1, nome: "K" + i, tipo: "Fixo", pos1: p, pos2: null, nota: 3, jogaNoGol: false, jogouUltimo: true }));
  for (let s = 1; s <= 10; s++) {
    const r = M.sortear({ jogadores: js2, goleiros: [], rng: rngSemente(s), tentativas: 600, linhaPorTime: 3 });
    const meioA = r.azul.linha.filter(j => j.pos1.startsWith("Meio")).length;
    assert.equal(meioA, 1, `semente ${s}: meios divididos`);
  }
});

test("sempre que possível separados: vale mais que o equilíbrio, cede às obrigatórias", () => {
  const js = [5, 5, 1, 1, 1, 1, 1, 1].map((nota, i) => ({ id: i + 1, nome: "J" + (i + 1), tipo: "Fixo", pos1: "Ala", pos2: null, nota, jogaNoGol: false, jogouUltimo: true }));
  for (let s = 1; s <= 10; s++) {
    // 1 e 3 juntos desequilibra (um craque fica com o outro craque do outro lado) e mesmo assim são separados
    const r = M.sortear({ jogadores: js, goleiros: [], rng: rngSemente(s), tentativas: 500, linhaPorTime: 4,
      regras: [{ a: 1, b: 2, regra: "sempre_juntos" }, { a: 1, b: 3, regra: "sp_separados" }] });
    const azul = id => r.azul.linha.some(j => j.id === id);
    assert.equal(azul(1), azul(2));
    assert.notEqual(azul(1), azul(3), `semente ${s}: 1 e 3 deviam ficar separados`);
    // impossível: nunca juntos com 2 manda 1 e 3 para o mesmo time
    const r2 = M.sortear({ jogadores: js, goleiros: [], rng: rngSemente(s), tentativas: 500, linhaPorTime: 4,
      regras: [{ a: 1, b: 2, regra: "nunca_juntos" }, { a: 2, b: 3, regra: "nunca_juntos" }, { a: 1, b: 3, regra: "sp_separados" }] });
    const az = id => r2.azul.linha.some(j => j.id === id);
    assert.notEqual(az(1), az(2)); assert.notEqual(az(2), az(3));
    assert.ok(r2.avisos.some(a => a.includes("não havia como separar")));
  }
});

test("titulares: posição que ninguém cobre (nem como secundária) puxa quem estaria no banco", () => {
  const j = (id, pos1, pos2, jogouUltimo) => ({ id, nome: "J" + id, tipo: "Fixo", pos1, pos2, nota: 3, jogouUltimo });
  const linha = [j(1, "Meio ofensivo", "Meio defensivo", true), j(2, "Atacante", "Ala", true), j(3, "Meio defensivo", "Meio ofensivo", true),
    j(4, "Atacante", "Meio ofensivo", true), j(5, "Ala", "Meio ofensivo", false), j(6, "Ala", "Meio ofensivo", false), j(7, "Defesa", null, false)];
  for (let s = 1; s <= 20; s++) {
    const { titulares, reservas } = M.definirTitulares(linha, 6, rngSemente(s));
    assert.ok(titulares.some(x => x.id === 7), `semente ${s}: o defensor devia começar`);
    assert.ok([5, 6].includes(reservas[0].id));
  }
  // se alguém já cobre a defesa como secundária, segue a regra normal
  const linha2 = linha.map(x => x.id === 2 ? { ...x, pos2: "Defesa" } : x);
  const bancos = new Set();
  for (let s = 1; s <= 30; s++) bancos.add(M.definirTitulares(linha2, 6, rngSemente(s)).reservas[0].id);
  assert.ok(!bancos.has(1) && !bancos.has(2) && !bancos.has(3) && !bancos.has(4));
});

/* ---------- goleiro extra e potes rígidos ---------- */
function elenco20() {
  const js = elenco(20, { 18: { pos1: "Goleiro", nota: 4, jogaNoGol: true }, 19: { pos1: "Goleiro", nota: 3, jogaNoGol: true }, 20: { pos1: "Goleiro", nota: 2, jogaNoGol: true } });
  return js;
}
test("3 goleiros: o de menor nota fica de reserva de gol, fora da linha, dos potes e da força", () => {
  for (let s = 1; s <= 20; s++) {
    const r = M.sortear({ jogadores: elenco20(), goleiros: [18, 19, 20], potes: 4, rng: rngSemente(s) });
    const reserva = [...r.azul.golReserva, ...r.verde.golReserva];
    assert.deepEqual(reserva.map(j => j.id), [20]);
    const naLinha = new Set([...r.azul.linha, ...r.verde.linha].map(j => j.id));
    assert.ok(!naLinha.has(20) && !naLinha.has(18) && !naLinha.has(19));
    assert.equal(r.potes.flat().length, 17);
    assert.ok(!r.potes.flat().includes(20));
    assert.ok(r.azul.goleiro && r.verde.goleiro);
    assert.ok(r.avisos.some(a => a.startsWith("Goleiro extra: J20")));
    // o time com o goleiro extra fica com a linha menor: 8 e 9
    const comExtra = r.azul.golReserva.length ? r.azul : r.verde, sem = comExtra === r.azul ? r.verde : r.azul;
    assert.equal(comExtra.linha.length, 8); assert.equal(sem.linha.length, 9);
    assert.equal(Math.round(comExtra.forca * 100), Math.round(comExtra.linha.reduce((x, j) => x + j.nota, 0) * 100));
  }
});

test("goleiro extra alterna: vai para o lado oposto ao do último jogo", () => {
  for (let s = 1; s <= 10; s++) {
    const a = M.sortear({ jogadores: elenco20(), goleiros: [18, 19, 20], ladoGoleiroExtra: "Azul", rng: rngSemente(s) });
    assert.equal(a.verde.golReserva.length, 1); assert.equal(a.azul.golReserva.length, 0);
    const v = M.sortear({ jogadores: elenco20(), goleiros: [18, 19, 20], ladoGoleiroExtra: "Verde", rng: rngSemente(s) });
    assert.equal(v.azul.golReserva.length, 1); assert.equal(v.verde.golReserva.length, 0);
  }
  // sem histórico, os dois lados aparecem
  const lados = new Set();
  for (let s = 1; s <= 30; s++) { const r = M.sortear({ jogadores: elenco20(), goleiros: [18, 19, 20], rng: rngSemente(s * 123457) }); lados.add(r.azul.golReserva.length ? "Azul" : "Verde"); }
  assert.equal(lados.size, 2);
});

test("4 goleiros: os dois extras ficam um em cada time", () => {
  const js = elenco(20, { 17: { pos1: "Goleiro", nota: 4 }, 18: { pos1: "Goleiro", nota: 3.5 }, 19: { pos1: "Goleiro", nota: 3 }, 20: { pos1: "Goleiro", nota: 2 } });
  const r = M.sortear({ jogadores: js, goleiros: [17, 18, 19, 20], rng: rngSemente(5) });
  assert.equal(r.azul.golReserva.length, 1); assert.equal(r.verde.golReserva.length, 1);
  assert.equal(r.azul.linha.length, 8); assert.equal(r.verde.linha.length, 8);
});

test("2 goleiros: sem reserva de gol e sem aviso de goleiro extra", () => {
  const js = elenco(16, { 15: { pos1: "Goleiro", nota: 4 }, 16: { pos1: "Goleiro", nota: 2 } });
  const r = M.sortear({ jogadores: js, goleiros: [15, 16], rng: rngSemente(3) });
  assert.equal(r.azul.golReserva.length + r.verde.golReserva.length, 0);
  assert.deepEqual(r.avisos, []);
});

test("potes rígidos: cada pote dividido meio a meio (sobra de 1 só em pote ímpar), com 1 a 6 potes", () => {
  for (const qtd of [1, 2, 3, 4, 5, 6]) {
    for (let s = 1; s <= 25; s++) {
      const r = M.sortear({ jogadores: elenco20(), goleiros: [18, 19, 20], potes: qtd, rng: rngSemente(s * 7 + qtd), tentativas: 400 });
      const a = new Set(r.azul.linha.map(j => j.id));
      r.potes.forEach((ids, i) => {
        const na = ids.filter(id => a.has(id)).length, nv = ids.length - na;
        assert.ok(Math.abs(na - nv) <= ids.length % 2, `qtd ${qtd} semente ${s} pote ${i + 1}: ${na} x ${nv}`);
      });
    }
  }
});

test("potes: o pote 1 reúne as maiores notas da linha", () => {
  const r = M.sortear({ jogadores: elenco20(), goleiros: [18, 19, 20], potes: 4, rng: rngSemente(9) });
  const nota = Object.fromEntries(elenco20().map(j => [j.id, j.nota]));
  const minP1 = Math.min(...r.potes[0].map(id => nota[id])), maxP2 = Math.max(...r.potes[1].map(id => nota[id]));
  assert.ok(minP1 >= maxP2);
});

test("sorteio: regras valem também entre goleiro e jogador de linha", () => {
  const pos = ["Defesa", "Ala", "Meio defensivo", "Meio ofensivo", "Atacante"];
  const js = Array.from({ length: 16 }, (_, i) => ({ id: i + 1, nome: "J" + (i + 1), tipo: "Fixo", pos1: i < 2 ? "Goleiro" : pos[i % 5], pos2: null, nota: 1 + ((i * 37) % 40) / 10, jogouUltimo: true }));
  const M = globalThis.MotorSorteio;
  for (let i = 0; i < 25; i++) {
    const r = M.sortear({ jogadores: js, goleiros: [1, 2], potes: 4, tentativas: 400,
      regras: [{ a: 1, b: 6, ids: [1, 6], regra: "nunca_juntos" }, { a: 2, b: 7, ids: [2, 7], regra: "sempre_juntos" }] });
    const time = id => [r.azul, r.verde].findIndex(t => t.goleiro.id === id || t.linha.some(j => j.id === id));
    assert.notEqual(time(1), time(6)); assert.equal(time(2), time(7));
  }
  const imp = M.sortear({ jogadores: js, goleiros: [1, 2], potes: 4, tentativas: 100, regras: [{ a: 1, b: 2, ids: [1, 2], regra: "sempre_juntos" }] });
  assert.ok(imp.avisos.some(a => /J1 e J2/.test(a)), "goleiros titulares nunca ficam juntos: precisa avisar");
});
