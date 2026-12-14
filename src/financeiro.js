/* Cálculos do financeiro (puros, sem banco): meses cobrados, distribuição dos pagamentos e situação de cada pessoa */
export const somaMes = (mes, n) => { const [a, m] = mes.split("-").map(Number); const d = new Date(Date.UTC(a, m - 1 + n, 1)); return d.toISOString().slice(0, 7); };
export function mesesEntre(de, ate) { const r = []; for (let m = de; m <= ate && r.length < 600; m = somaMes(m, 1)) r.push(m); return r; }
const cent = v => Math.round(v * 100) / 100;
/** regra vigente no mês: a última com `desde` <= mês */
export function regraDoMes(regras, mes) {
  let r = null;
  for (const x of regras) if (x.desde <= mes && (!r || x.desde > r.desde)) r = x;
  return r;
}
export const valorDoMes = (regras, mes) => { const r = regraDoMes(regras, mes); return r && r.status === "ativa" ? Number(r.valor) || 0 : 0; };
/** primeiro mês cobrado pelo app: o seguinte ao da data de corte */
export const primeiroMesCobrado = corte => corte ? somaMes(corte.slice(0, 7), 1) : null;

/**
 * Situação de um mensalista. O total pago (mais o crédito inicial) quita primeiro a dívida mais antiga.
 * Mês só fica atrasado depois do último dia (meses anteriores ao mês atual).
 */
export function situacao({ regras = [], saldoInicial = 0, pago = 0, primeiroMes, mesAtual }) {
  const dividas = [];
  if (saldoInicial < 0) dividas.push({ mes: "anterior", valor: cent(-saldoInicial) });
  if (primeiroMes) for (const mes of mesesEntre(primeiroMes, mesAtual)) {
    const r = regraDoMes(regras, mes);
    dividas.push({ mes, valor: valorDoMes(regras, mes), status: r ? r.status : null });
  }
  let caixa = cent(pago + Math.max(0, saldoInicial));
  for (const d of dividas) {
    d.pago = cent(Math.min(d.valor, caixa)); caixa = cent(caixa - d.pago);
    d.falta = cent(d.valor - d.pago);
    d.situacao = d.valor === 0 ? (d.status && d.status !== "ativa" ? d.status : "sem") : d.falta === 0 ? "pago" : d.pago > 0 ? "parcial" : "aberto";
    d.vencido = d.mes === "anterior" || d.mes < mesAtual;
  }
  const atrasadas = dividas.filter(d => d.vencido && d.falta > 0);
  const emAtraso = cent(atrasadas.reduce((a, d) => a + d.falta, 0));
  const mesCorr = dividas.find(d => d.mes === mesAtual);
  // crédito que sobra adianta os próximos meses
  const adiantados = [];
  let credito = caixa;
  for (let m = somaMes(mesAtual, 1), i = 0; credito > 0 && i < 24; m = somaMes(m, 1), i++) {
    const v = valorDoMes(regras, m);
    if (!v) { if (regraDoMes(regras, m)?.status === "encerrada") break; continue; }
    adiantados.push({ mes: m, valor: v, pago: cent(Math.min(v, credito)) }); credito = cent(credito - Math.min(v, credito));
  }
  const regraAtual = regraDoMes(regras, mesAtual);
  return {
    meses: dividas, adiantados, credito: caixa, emAtraso,
    doMes: mesCorr ? mesCorr.falta : 0,
    desde: atrasadas[0]?.mes || null,
    mesesAtraso: atrasadas.filter(d => d.mes !== "anterior").length,
    valorAtual: regraAtual?.status === "ativa" ? Number(regraAtual.valor) : 0,
    statusAtual: regraAtual?.status || null,
  };
}
