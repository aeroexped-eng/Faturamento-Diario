(function () {
  'use strict';

  /**
   * Calcula todos os KPIs, comparativos YoY, resumos operacionais,
   * séries de gráficos e subsets de drill-down a partir do dataset compactado.
   */
  function compute(dataset, filters) {
    if (!dataset) return null;

    const annual = dataset.annual10RA || {};
    const years = Object.keys(annual).sort();
    const latestYear = years.length > 0 ? years[years.length - 1] : null;
    const colRows = dataset.colecao10RA || [];
    const rows271I = dataset.rows271I || [];
    const rows271K = dataset.rows271K || [];

    // Coleta opções de filtros
    const ufSet = new Set();
    const repSet = new Set();
    const monthSet = new Set();
    const latestYearDates = new Set();

    years.forEach((y) => {
      const list = annual[y] || [];
      for (let i = 0; i < list.length; i++) {
        const [dt, uf, rep] = list[i];
        if (uf) ufSet.add(uf);
        if (rep) repSet.add(rep);
        if (dt) {
          monthSet.add(dt.slice(0, 7));
          if (y === latestYear) latestYearDates.add(dt);
        }
      }
    });

    for (let i = 0; i < colRows.length; i++) {
      const [dt, uf, rep] = colRows[i];
      if (uf) ufSet.add(uf);
      if (rep) repSet.add(rep);
      if (dt) monthSet.add(dt.slice(0, 7));
    }

    for (let i = 0; i < rows271I.length; i++) {
      if (rows271I[i].rep) repSet.add(rows271I[i].rep);
    }

    const sortedLatestDates = Array.from(latestYearDates).sort();
    const defaultDia = sortedLatestDates.length > 0 ? sortedLatestDates[sortedLatestDates.length - 1] : '';
    const activeDia = (filters && filters.dia) ? filters.dia : defaultDia;
    const hasManualMes = Boolean(filters && filters.mes);
    const activeMes = hasManualMes ? filters.mes : (activeDia ? activeDia.slice(0, 7) : '');
    const activeUf = (filters && filters.uf) ? filters.uf : '';
    const activeRep = (filters && filters.rep) ? filters.rep : '';

    const matchDim = (uf, rep) => {
      if (activeUf && uf !== activeUf) return false;
      if (activeRep && rep !== activeRep) return false;
      return true;
    };

    // 1. Dia (da 10RA do ano de activeDia) + delta vs dia anterior faturado
    const diaYear = activeDia ? activeDia.slice(0, 4) : latestYear;
    const diaYearRows = (diaYear && annual[diaYear]) ? annual[diaYear] : [];
    let pecasDia = 0;
    let finDia = 0;
    const byDateInYear = new Map();
    for (let i = 0; i < diaYearRows.length; i++) {
      const [dt, uf, rep, p, v] = diaYearRows[i];
      if (!matchDim(uf, rep)) continue;
      if (dt === activeDia) {
        pecasDia += p;
        finDia += v;
      }
      if (dt < activeDia) {
        let prevAcc = byDateInYear.get(dt);
        if (!prevAcc) {
          prevAcc = { fin: 0, pecas: 0 };
          byDateInYear.set(dt, prevAcc);
        }
        prevAcc.fin += v;
        prevAcc.pecas += p;
      }
    }

    let prevDiaInfo = null;
    if (byDateInYear.size > 0) {
      const prevDates = Array.from(byDateInYear.keys()).sort();
      const prevDt = prevDates[prevDates.length - 1];
      const prevVal = byDateInYear.get(prevDt);
      prevDiaInfo = {
        date: prevDt,
        fin: prevVal.fin,
        pecas: prevVal.pecas,
        finPct: prevVal.fin > 0 ? ((finDia - prevVal.fin) / prevVal.fin) * 100 : null,
        pecasPct: prevVal.pecas > 0 ? ((pecasDia - prevVal.pecas) / prevVal.pecas) * 100 : null,
      };
    }

    // 2. Coleção (KPIs totais, Mês e Gráficos Mensais)
    let pecasCol = 0;
    let finCol = 0;
    const colByMonth = new Map();

    for (let i = 0; i < colRows.length; i++) {
      const [dt, uf, rep, p, v] = colRows[i];
      if (!matchDim(uf, rep)) continue;
      pecasCol += p;
      finCol += v;
      const ym = dt.slice(0, 7);
      let acc = colByMonth.get(ym);
      if (!acc) {
        acc = { ym, pecas: 0, val: 0 };
        colByMonth.set(ym, acc);
      }
      acc.pecas += p;
      acc.val += v;
    }

    // Peças/Financeiro Mês: usa 10RA - Colecao; fallback para 10RA do ano
    let pecasMes = 0;
    let finMes = 0;
    if (activeMes && colByMonth.has(activeMes)) {
      const m = colByMonth.get(activeMes);
      pecasMes = m.pecas;
      finMes = m.val;
    } else if (activeMes) {
      const mYear = activeMes.slice(0, 4);
      const yRows = annual[mYear] || [];
      for (let i = 0; i < yRows.length; i++) {
        const [dt, uf, rep, p, v] = yRows[i];
        if (dt.slice(0, 7) === activeMes && matchDim(uf, rep)) {
          pecasMes += p;
          finMes += v;
        }
      }
    }

    // 3. Comparativo Anual (12 meses x anos disponíveis) + Totais anuais
    const compFin = {};
    const compPecas = {};
    const annualTotals = {};
    years.forEach((y) => {
      compFin[y] = new Array(12).fill(0);
      compPecas[y] = new Array(12).fill(0);
      let totF = 0;
      let totP = 0;
      const list = annual[y] || [];
      for (let i = 0; i < list.length; i++) {
        const [dt, uf, rep, p, v] = list[i];
        if (!matchDim(uf, rep)) continue;
        const mIdx = parseInt(dt.slice(5, 7), 10) - 1;
        if (mIdx >= 0 && mIdx < 12) {
          compPecas[y][mIdx] += p;
          compFin[y][mIdx] += v;
          totP += p;
          totF += v;
        }
      }
      annualTotals[y] = { fin: totF, pecas: totP };
    });

    let annualYoY = null;
    if (years.length >= 2) {
      const curY = years[years.length - 1];
      const prevY = years[years.length - 2];
      const curT = annualTotals[curY];
      const prevT = annualTotals[prevY];
      annualYoY = {
        curYear: curY,
        prevYear: prevY,
        finPct: prevT.fin > 0 ? ((curT.fin - prevT.fin) / prevT.fin) * 100 : null,
        pecasPct: prevT.pecas > 0 ? ((curT.pecas - prevT.pecas) / prevT.pecas) * 100 : null,
      };
    }

    // Variação YoY do mês ativo
    let mesYoY = null;
    if (activeMes && /^\d{4}-\d{2}$/.test(activeMes)) {
      const curY = activeMes.slice(0, 4);
      const prevY = String(parseInt(curY, 10) - 1);
      const mIdx = parseInt(activeMes.slice(5, 7), 10) - 1;
      if (compFin[prevY] && compFin[prevY][mIdx] > 0) {
        const prevFin = compFin[prevY][mIdx];
        const prevPecas = compPecas[prevY][mIdx];
        mesYoY = {
          prevYear: prevY,
          prevFin,
          prevPecas,
          finPct: ((finMes - prevFin) / prevFin) * 100,
          pecasPct: prevPecas > 0 ? ((pecasMes - prevPecas) / prevPecas) * 100 : null,
        };
      }
    }

    const colMonthlySorted = Array.from(colByMonth.values()).sort((a, b) => a.ym.localeCompare(b.ym));

    // 4. Operacional 271I (37 = Picking -> Qtde_Reserva, 46 = Conf -> Qtde_Reserva, 18 = Fat -> Qtde_B)
    const drill271I = { '37': [], '46': [], '18': [] };
    const queueStats = {
      '37': { pecas: 0, valor: 0, itens: 0, pedidosSet: new Set() },
      '46': { pecas: 0, valor: 0, itens: 0, pedidosSet: new Set() },
      '18': { pecas: 0, valor: 0, itens: 0, pedidosSet: new Set() },
    };

    for (let i = 0; i < rows271I.length; i++) {
      const r = rows271I[i];
      if (activeRep && r.rep !== activeRep) continue;
      const st = r.status;
      if (st === '37' || st === '46' || st === '18') {
        const qty = st === '18' ? (r.qtdeB || 0) : (r.qtdeRes || 0);
        queueStats[st].pecas += qty;
        queueStats[st].valor += r.valor || 0;
        queueStats[st].itens += 1;
        if (r.pedido) queueStats[st].pedidosSet.add(r.pedido);
        drill271I[st].push(r);
      }
    }

    const queueSummary = {
      '37': { pecas: queueStats['37'].pecas, valor: queueStats['37'].valor, itens: queueStats['37'].itens, pedidos: queueStats['37'].pedidosSet.size },
      '46': { pecas: queueStats['46'].pecas, valor: queueStats['46'].valor, itens: queueStats['46'].itens, pedidos: queueStats['46'].pedidosSet.size },
      '18': { pecas: queueStats['18'].pecas, valor: queueStats['18'].valor, itens: queueStats['18'].itens, pedidos: queueStats['18'].pedidosSet.size },
    };

    const picking = queueSummary['37'].pecas;
    const conferencia = queueSummary['46'].pecas;
    const aguardFat = queueSummary['18'].pecas;

    // 5. Embarques 271K
    let pecasEmb = 0;
    let valorEmb = 0;
    let notasEmb = 0;
    const transpSet = new Set();
    for (let i = 0; i < rows271K.length; i++) {
      const r = rows271K[i];
      pecasEmb += r.pecas;
      valorEmb += r.valor;
      notasEmb += r.notas;
      if (r.transportadora) transpSet.add(r.transportadora);
    }

    const shipStats = {
      embarques: rows271K.length,
      transportadoras: transpSet.size,
      pecas: pecasEmb,
      valor: valorEmb,
      notas: notasEmb,
    };

    // Tickets médios
    const ticketDia = pecasDia > 0 ? finDia / pecasDia : 0;
    const ticketMes = pecasMes > 0 ? finMes / pecasMes : 0;
    const ticketMedio = pecasCol > 0 ? finCol / pecasCol : 0;

    return {
      options: {
        dias: sortedLatestDates,
        meses: Array.from(monthSet).sort().reverse(),
        ufs: Array.from(ufSet).sort(),
        reps: Array.from(repSet).sort(),
      },
      active: {
        dia: activeDia,
        defaultDia,
        mes: activeMes,
        hasManualMes,
        uf: activeUf,
        rep: activeRep,
        hasCustomFilter: Boolean(
          (filters && filters.dia && filters.dia !== defaultDia) ||
          hasManualMes ||
          activeUf ||
          activeRep
        ),
      },
      kpis: {
        pecasDia,
        finDia,
        ticketDia,
        prevDiaInfo,
        pecasMes,
        finMes,
        ticketMes,
        mesYoY,
        pecasCol,
        finCol,
        ticketMedio,
        picking,
        conferencia,
        aguardFat,
        totalFila: picking + conferencia + aguardFat,
        queueSummary,
        pecasEmb,
        valorEmb,
        notasEmb,
        shipStats,
        has10S5: Boolean(dataset.has10S5 && dataset.leadtime),
        leadtime: dataset.leadtime || null,
      },
      charts: {
        years,
        compFin,
        compPecas,
        annualTotals,
        annualYoY,
        colMonthly: colMonthlySorted,
      },
      drill: {
        '271I': drill271I,
        '271K': rows271K,
      },
    };
  }

  window.FatApp = window.FatApp || {};
  window.FatApp.aggregator = { compute };
})();
