(function () {
  'use strict';

  /**
   * Calcula todos os KPIs, séries de gráficos e subsets de drill-down
   * a partir do dataset compactado e dos filtros ativos.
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
    const activeMes = (filters && filters.mes) ? filters.mes : (activeDia ? activeDia.slice(0, 7) : '');
    const activeUf = (filters && filters.uf) ? filters.uf : '';
    const activeRep = (filters && filters.rep) ? filters.rep : '';

    const matchDim = (uf, rep) => {
      if (activeUf && uf !== activeUf) return false;
      if (activeRep && rep !== activeRep) return false;
      return true;
    };

    // 1. Dia (da 10RA do ano de activeDia)
    const diaYear = activeDia ? activeDia.slice(0, 4) : latestYear;
    const diaYearRows = (diaYear && annual[diaYear]) ? annual[diaYear] : [];
    let pecasDia = 0;
    let finDia = 0;
    for (let i = 0; i < diaYearRows.length; i++) {
      const [dt, uf, rep, p, v] = diaYearRows[i];
      if (dt === activeDia && matchDim(uf, rep)) {
        pecasDia += p;
        finDia += v;
      }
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

    // Peças/Financeiro Mês: usa 10RA - Colecao; fallback para 10RA do ano caso o mês não esteja na coleção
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

    // 3. Comparativo Anual (12 meses x anos disponíveis)
    const compFin = {};
    const compPecas = {};
    years.forEach((y) => {
      compFin[y] = new Array(12).fill(0);
      compPecas[y] = new Array(12).fill(0);
      const list = annual[y] || [];
      for (let i = 0; i < list.length; i++) {
        const [dt, uf, rep, p, v] = list[i];
        if (!matchDim(uf, rep)) continue;
        const mIdx = parseInt(dt.slice(5, 7), 10) - 1;
        if (mIdx >= 0 && mIdx < 12) {
          compPecas[y][mIdx] += p;
          compFin[y][mIdx] += v;
        }
      }
    });

    const colMonthlySorted = Array.from(colByMonth.values()).sort((a, b) => a.ym.localeCompare(b.ym));

    // 4. Operacional 271I (37 = Picking -> Qtde_Reserva, 46 = Conf -> Qtde_Reserva, 18 = Fat -> Qtde_B)
    const drill271I = { '37': [], '46': [], '18': [] };
    let picking = 0;
    let conferencia = 0;
    let aguardFat = 0;

    for (let i = 0; i < rows271I.length; i++) {
      const r = rows271I[i];
      if (activeRep && r.rep !== activeRep) continue;
      if (r.status === '37') {
        picking += r.qtdeRes;
        drill271I['37'].push(r);
      } else if (r.status === '46') {
        conferencia += r.qtdeRes;
        drill271I['46'].push(r);
      } else if (r.status === '18') {
        // Regra validada no Faturamento.pbix (Total Reserva B = SUM(Qtde_B))
        aguardFat += r.qtdeB;
        drill271I['18'].push(r);
      }
    }

    // 5. Embarques 271K
    let pecasEmb = 0;
    let valorEmb = 0;
    let notasEmb = 0;
    for (let i = 0; i < rows271K.length; i++) {
      const r = rows271K[i];
      pecasEmb += r.pecas;
      valorEmb += r.valor;
      notasEmb += r.notas;
    }

    // Ticket Médio Peça Coleção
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
        uf: activeUf,
        rep: activeRep,
        hasCustomFilter: Boolean(
          (filters && filters.dia && filters.dia !== defaultDia) ||
          (filters && filters.mes) ||
          activeUf ||
          activeRep
        ),
      },
      kpis: {
        pecasDia,
        finDia,
        pecasMes,
        finMes,
        pecasCol,
        finCol,
        picking,
        conferencia,
        aguardFat,
        ticketMedio,
        pecasEmb,
        valorEmb,
        notasEmb,
        has10S5: Boolean(dataset.has10S5 && dataset.leadtime),
        leadtime: dataset.leadtime || null,
      },
      charts: {
        years,
        compFin,
        compPecas,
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
