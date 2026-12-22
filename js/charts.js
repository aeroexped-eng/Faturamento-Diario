(function () {
  'use strict';

  const {
    MONTHS_SHORT,
    fmtCompactCurrency,
    fmtCompactPieces,
    fmtCurrency,
    fmtInt,
    fmtMonthShortFromYM,
    fmtYearMonthBR,
    escapeHtml,
  } = window.FatApp.utils;

  const instances = {};

  function getCssVar(name, fallback) {
    const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return v || fallback;
  }

  function getPalette() {
    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    return {
      isDark,
      text: getCssVar('--text-primary', isDark ? '#f1f5f9' : '#0f172a'),
      muted: getCssVar('--text-muted', isDark ? '#8b9bb0' : '#64748b'),
      grid: isDark ? 'rgba(148, 163, 184, 0.14)' : '#e6ebf2',
      tooltipBg: isDark ? '#0b1016' : '#0f172a',
      // Nova tríade de alto contraste: 2024 Cinza · 2025 Âmbar · 2026 Azul Cobalto (Ciano no escuro)
      seriesColors: [
        getCssVar('--series-2024', '#cbd5e1'),
        getCssVar('--series-2025', '#f59e0b'),
        getCssVar('--series-2026', isDark ? '#38bdf8' : '#1d4ed8'),
        getCssVar('--teal', '#0d9488'),
      ],
      colFin: getCssVar('--col-fin', '#2563eb'),
      colFinPeak: getCssVar('--col-fin-peak', '#1e3a8a'),
      colPecas: getCssVar('--col-pecas', '#0d9488'),
      colPecasPeak: getCssVar('--col-pecas-peak', '#115e59'),
    };
  }

  function registerPluginIfReady() {
    if (window.Chart && window.ChartDataLabels) {
      try {
        window.Chart.register(window.ChartDataLabels);
      } catch (_) {
        // já registrado
      }
    }
  }

  function destroyAll() {
    Object.keys(instances).forEach((k) => {
      if (instances[k]) {
        instances[k].destroy();
        delete instances[k];
      }
    });
  }

  function pctText(part, total) {
    if (!total || total <= 0) return '0,0%';
    return ((part / total) * 100).toFixed(1).replace('.', ',') + '%';
  }

  function renderOperationsPipeline(result, onDrillClick) {
    const totalsEl = document.getElementById('opsHeaderTotals');
    const barEl = document.getElementById('opsStackedBar');
    const pipeEl = document.getElementById('opsPipeline');
    if (!pipeEl || !result) return;

    const k = result.kpis;
    const qs = k.queueSummary || {
      '37': { pecas: k.picking, pedidos: 0, valor: 0 },
      '46': { pecas: k.conferencia, pedidos: 0, valor: 0 },
      '18': { pecas: k.aguardFat, pedidos: 0, valor: 0 },
    };
    const ss = k.shipStats || { embarques: 0, transportadoras: 0, pecas: k.pecasEmb, valor: k.valorEmb, notas: k.notasEmb };

    const totalFila = (k.picking || 0) + (k.conferencia || 0) + (k.aguardFat || 0);
    const totalOps = totalFila + (k.pecasEmb || 0);

    if (totalsEl) {
      totalsEl.innerHTML = `
        <span class="ops-total-pill queue">Em fila (271I): ${escapeHtml(fmtInt(totalFila))} un.</span>
        <span class="ops-total-pill done">Embarcado (271K): ${escapeHtml(fmtInt(k.pecasEmb))} un. (${escapeHtml(pctText(k.pecasEmb, totalOps))})</span>
      `;
    }

    const stages = [
      {
        cls: 'st-picking',
        segCls: 'seg-picking',
        title: 'Aguardando Picking',
        code: 'Cód. 37',
        pecas: qs['37'].pecas,
        detail: `${fmtInt(qs['37'].pedidos)} pedidos · ${fmtCompactCurrency(qs['37'].valor) || 'R$ 0'}`,
        cta: 'Abrir fila (Qtde Reserva)',
        drill: '271I:37',
      },
      {
        cls: 'st-conf',
        segCls: 'seg-conf',
        title: 'Aguardando Conferência',
        code: 'Cód. 46',
        pecas: qs['46'].pecas,
        detail: `${fmtInt(qs['46'].pedidos)} pedidos · ${fmtCompactCurrency(qs['46'].valor) || 'R$ 0'}`,
        cta: 'Abrir fila (Qtde Reserva)',
        drill: '271I:46',
      },
      {
        cls: 'st-fat',
        segCls: 'seg-fat',
        title: 'Aguardando Faturamento',
        code: 'Cód. 18',
        pecas: qs['18'].pecas,
        detail: `${fmtInt(qs['18'].pedidos)} pedidos · ${fmtCompactCurrency(qs['18'].valor) || 'R$ 0'}`,
        cta: 'Abrir fila (Qtde B)',
        drill: '271I:18',
      },
      {
        cls: 'st-ship',
        segCls: 'seg-ship',
        title: 'Embarcado no Dia',
        code: '271K',
        pecas: ss.pecas,
        detail: `${fmtCurrency(ss.valor)} · ${fmtInt(ss.notas)} notas`,
        cta: `${fmtInt(ss.embarques)} embarques (${fmtInt(ss.transportadoras)} transp.)`,
        drill: '271K',
      },
    ];

    if (barEl) {
      barEl.innerHTML = stages.map((st) => {
        const w = totalOps > 0 ? Math.max(0, (st.pecas / totalOps) * 100) : 0;
        const tip = `${st.title} (${st.code}): ${fmtInt(st.pecas)} un. (${pctText(st.pecas, totalOps)})`;
        return `<div class="ops-seg ${st.segCls}" data-drill="${escapeHtml(st.drill)}" style="width: ${w.toFixed(2)}%;" title="${escapeHtml(tip)}"></div>`;
      }).join('');
    }

    pipeEl.innerHTML = stages.map((st, idx) => `
      <button type="button" class="stage-card ${st.cls}" data-drill="${escapeHtml(st.drill)}">
        <div class="stage-top">
          <span class="stage-title">${idx + 1}. ${escapeHtml(st.title)}</span>
          <span class="stage-code">${escapeHtml(st.code)}</span>
        </div>
        <div class="stage-main">
          <strong>${escapeHtml(fmtInt(st.pecas))}</strong>
          <span>${escapeHtml(pctText(st.pecas, totalOps))}</span>
        </div>
        <div class="stage-detail" title="${escapeHtml(st.detail)}">${escapeHtml(st.detail)}</div>
        <div class="stage-cta">
          <span>${escapeHtml(st.cta)}</span>
          <span aria-hidden="true">↗</span>
        </div>
      </button>
      ${idx < stages.length - 1 ? '<div class="pipe-arrow" aria-hidden="true">→</div>' : ''}
    `).join('');

    [barEl, pipeEl].forEach((container) => {
      if (!container) return;
      container.querySelectorAll('[data-drill]').forEach((node) => {
        node.addEventListener('click', () => {
          if (typeof onDrillClick === 'function') onDrillClick(node.dataset.drill);
        });
      });
    });
  }

  function renderAnnualChart(canvasId, years, dataMap, opts, labelMode) {
    const canvas = document.getElementById(canvasId);
    if (!canvas || !window.Chart) return;
    const pal = getPalette();

    const labels = MONTHS_SHORT.map((m) => m.charAt(0).toUpperCase() + m.slice(1));
    const datasets = years.map((year, idx) => {
      const color = pal.seriesColors[idx % pal.seriesColors.length];
      return {
        label: year,
        data: dataMap[year] || new Array(12).fill(0),
        backgroundColor: color,
        borderRadius: 2,
        borderSkipped: false,
        maxBarThickness: 19,
        categoryPercentage: 0.78,
        barPercentage: 0.88,
      };
    });

    const mode = labelMode || 'latest';
    const lastIdx = datasets.length - 1;

    if (instances[canvasId]) instances[canvasId].destroy();

    instances[canvasId] = new window.Chart(canvas.getContext('2d'), {
      type: 'bar',
      data: { labels, datasets },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        layout: {
          padding: { top: mode === 'none' ? 6 : 20, right: 4, bottom: 0, left: 0 },
        },
        interaction: {
          mode: 'index',
          intersect: false,
        },
        plugins: {
          legend: {
            position: 'top',
            align: 'start',
            labels: {
              color: pal.text,
              usePointStyle: true,
              pointStyle: 'rectRounded',
              boxWidth: 10,
              boxHeight: 10,
              padding: 14,
              font: { family: "'Inter', system-ui, sans-serif", size: 11, weight: '600' },
            },
          },
          tooltip: {
            backgroundColor: pal.tooltipBg,
            titleColor: '#f8fafc',
            bodyColor: '#f1f5f9',
            footerColor: '#94a3b8',
            padding: 10,
            cornerRadius: 6,
            callbacks: {
              label: (ctx) => `${ctx.dataset.label}: ${opts.tooltipFmt(ctx.parsed.y)}`,
              footer: (items) => {
                if (items.length < 2) return '';
                const cur = items[items.length - 1];
                const prev = items[items.length - 2];
                if (prev.parsed.y > 0 && cur.parsed.y > 0) {
                  const pct = ((cur.parsed.y - prev.parsed.y) / prev.parsed.y) * 100;
                  const sign = pct >= 0 ? '+' : '';
                  return `Δ ${cur.dataset.label} vs ${prev.dataset.label}: ${sign}${pct.toFixed(1).replace('.', ',')}%`;
                }
                return '';
              },
            },
          },
          datalabels: {
            anchor: 'end',
            align: 'end',
            rotation: mode === 'all' ? -90 : 0,
            offset: mode === 'all' ? 2 : 3,
            clamp: false,
            color: (ctx) => (ctx.datasetIndex === lastIdx ? pal.text : pal.muted),
            font: {
              family: "'Inter', system-ui, sans-serif",
              size: 8.5,
              weight: '700',
            },
            formatter: (val) => (val > 0 ? opts.labelFmt(val) : ''),
            display: (ctx) => {
              if (mode === 'none') return false;
              const v = ctx.dataset.data[ctx.dataIndex];
              if (!v || v <= 0) return false;
              if (mode === 'latest') {
                const area = ctx.chart.chartArea;
                if (area && area.width < 430) return false;
                return ctx.datasetIndex === lastIdx;
              }
              return true;
            },
          },
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: {
              color: pal.muted,
              font: { family: "'Inter', system-ui, sans-serif", size: 10.5, weight: '600' },
            },
            border: { color: pal.grid },
          },
          y: {
            beginAtZero: true,
            grace: mode === 'none' ? '10%' : '20%',
            grid: { color: pal.grid },
            border: { display: false },
            ticks: {
              color: pal.muted,
              maxTicksLimit: 5,
              font: { family: "'Inter', system-ui, sans-serif", size: 10 },
              callback: (v) => opts.tickFmt(v),
            },
          },
        },
      },
    });
  }

  function renderCollectionChart(canvasId, colMonthly, field, opts, onMonthClick) {
    const canvas = document.getElementById(canvasId);
    if (!canvas || !window.Chart) return;
    const pal = getPalette();

    const labels = colMonthly.map((m) => fmtMonthShortFromYM(m.ym));
    const values = colMonthly.map((m) => m[field]);
    const maxVal = values.length > 0 ? Math.max(...values) : 0;
    const baseColor = opts.baseColor(pal);
    const peakColor = opts.peakColor(pal);

    // Só esmaece os demais meses quando o usuário filtrou manualmente um mês específico
    const bgColors = colMonthly.map((m) => {
      if (opts.hasManualMes) {
        return m.ym === opts.activeMes
          ? peakColor
          : (pal.isDark ? 'rgba(148, 163, 184, 0.22)' : 'rgba(148, 163, 184, 0.34)');
      }
      return m[field] === maxVal && maxVal > 0 ? peakColor : baseColor;
    });

    if (instances[canvasId]) instances[canvasId].destroy();

    instances[canvasId] = new window.Chart(canvas.getContext('2d'), {
      type: 'bar',
      data: {
        labels,
        datasets: [
          {
            label: opts.seriesLabel,
            data: values,
            backgroundColor: bgColors,
            borderRadius: 3,
            borderSkipped: false,
            maxBarThickness: 42,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        layout: {
          padding: { top: 20, right: 4, bottom: 0, left: 2 },
        },
        onClick: (_evt, elements) => {
          if (elements.length > 0 && typeof onMonthClick === 'function') {
            const idx = elements[0].index;
            const item = colMonthly[idx];
            if (item) onMonthClick(item.ym);
          }
        },
        onHover: (evt, elements) => {
          if (evt.native && evt.native.target) {
            evt.native.target.style.cursor = elements.length > 0 ? 'pointer' : 'default';
          }
        },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: pal.tooltipBg,
            titleColor: '#f8fafc',
            bodyColor: '#f1f5f9',
            padding: 10,
            cornerRadius: 6,
            callbacks: {
              title: (items) => {
                const idx = items[0] ? items[0].dataIndex : -1;
                return idx >= 0 && colMonthly[idx] ? fmtYearMonthBR(colMonthly[idx].ym) : '';
              },
              label: (ctx) => `${opts.seriesLabel}: ${opts.tooltipFmt(ctx.parsed.y)}`,
            },
          },
          datalabels: {
            anchor: 'end',
            align: 'end',
            offset: 2,
            color: pal.text,
            font: { family: "'Inter', system-ui, sans-serif", size: 9.5, weight: '700' },
            formatter: (val) => (val > 0 ? opts.labelFmt(val) : ''),
          },
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: {
              color: pal.muted,
              font: { family: "'Inter', system-ui, sans-serif", size: 10.5, weight: '600' },
            },
            border: { color: pal.grid },
          },
          y: {
            beginAtZero: true,
            grace: '22%',
            grid: { color: pal.grid },
            border: { display: false },
            ticks: {
              color: pal.muted,
              maxTicksLimit: 4,
              font: { family: "'Inter', system-ui, sans-serif", size: 10 },
              callback: (v) => opts.tickFmt(v),
            },
          },
        },
      },
    });
  }

  function renderAll(result, onMonthClick, onDrillClick, activeView, labelMode) {
    if (!result) return;

    if (!activeView || activeView === 'overview') {
      renderOperationsPipeline(result, onDrillClick);
    }

    if (!window.Chart) return;
    registerPluginIfReady();

    const { years, compFin, compPecas, colMonthly } = result.charts;
    const mode = labelMode || 'latest';

    const finOpts = {
      tooltipFmt: (v) => fmtCurrency(v),
      labelFmt: (v) => fmtCompactCurrency(v).replace(/^R\$\s*/, ''),
      tickFmt: (v) => fmtCompactCurrency(v) || 'R$ 0',
    };
    const pecOpts = {
      tooltipFmt: (v) => `${fmtInt(v)} un.`,
      labelFmt: (v) => fmtCompactPieces(v),
      tickFmt: (v) => fmtCompactPieces(v) || '0',
    };

    const colCommon = {
      activeMes: result.active.mes,
      hasManualMes: Boolean(result.active.hasManualMes),
    };

    if (!activeView || activeView === 'overview') {
      renderAnnualChart('chartCompFin', years, compFin, finOpts, mode);
      renderAnnualChart('chartCompPecas', years, compPecas, pecOpts, mode);
      renderCollectionChart(
        'chartColFin',
        colMonthly,
        'val',
        { ...finOpts, ...colCommon, seriesLabel: 'Financeiro', baseColor: (p) => p.colFin, peakColor: (p) => p.colFinPeak },
        onMonthClick
      );
      renderCollectionChart(
        'chartColPecas',
        colMonthly,
        'pecas',
        { ...pecOpts, ...colCommon, seriesLabel: 'Peças', baseColor: (p) => p.colPecas, peakColor: (p) => p.colPecasPeak },
        onMonthClick
      );
    }

    if (activeView === 'annual') {
      renderAnnualChart('chartCompFinFull', years, compFin, finOpts, mode);
      renderAnnualChart('chartCompPecasFull', years, compPecas, pecOpts, mode);
    }

    if (activeView === 'collection') {
      renderCollectionChart(
        'chartColFinFull',
        colMonthly,
        'val',
        { ...finOpts, ...colCommon, seriesLabel: 'Financeiro', baseColor: (p) => p.colFin, peakColor: (p) => p.colFinPeak },
        onMonthClick
      );
      renderCollectionChart(
        'chartColPecasFull',
        colMonthly,
        'pecas',
        { ...pecOpts, ...colCommon, seriesLabel: 'Peças', baseColor: (p) => p.colPecas, peakColor: (p) => p.colPecasPeak },
        onMonthClick
      );
    }
  }

  window.FatApp = window.FatApp || {};
  window.FatApp.charts = { renderAll, destroyAll };
})();
