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
      muted: getCssVar('--text-muted', isDark ? '#94a3b8' : '#64748b'),
      grid: isDark ? 'rgba(148, 163, 184, 0.14)' : 'rgba(15, 45, 92, 0.08)',
      tooltipBg: isDark ? '#0f172a' : '#0c2650',
      seriesColors: [
        getCssVar('--series-2024', '#94a3b8'),
        getCssVar('--series-2025', '#3b82f6'),
        getCssVar('--series-2026', isDark ? '#60a5fa' : '#0f2d5c'),
        '#0ea5e9',
      ],
      barPrimary: isDark ? '#60a5fa' : '#0f2d5c',
      barSecondary: isDark ? '#3b82f6' : '#1d4ed8',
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

  function renderAnnualChart(canvasId, years, dataMap, opts) {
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
        borderRadius: 4,
        borderSkipped: false,
        maxBarThickness: 22,
        categoryPercentage: 0.8,
        barPercentage: 0.9,
      };
    });

    if (instances[canvasId]) instances[canvasId].destroy();

    instances[canvasId] = new window.Chart(canvas.getContext('2d'), {
      type: 'bar',
      data: { labels, datasets },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        layout: {
          padding: { top: 20, right: 6, bottom: 2, left: 2 },
        },
        interaction: {
          mode: 'index',
          intersect: false,
        },
        plugins: {
          legend: {
            position: 'top',
            align: 'center',
            labels: {
              color: pal.text,
              usePointStyle: true,
              pointStyle: 'circle',
              boxWidth: 8,
              boxHeight: 8,
              padding: 12,
              font: { family: "'Plus Jakarta Sans', system-ui, sans-serif", size: 11, weight: '600' },
            },
          },
          tooltip: {
            backgroundColor: pal.tooltipBg,
            titleColor: '#f8fafc',
            bodyColor: '#f1f5f9',
            padding: 10,
            cornerRadius: 8,
            callbacks: {
              label: (ctx) => `${ctx.dataset.label}: ${opts.tooltipFmt(ctx.parsed.y)}`,
            },
          },
          datalabels: {
            anchor: 'end',
            align: 'end',
            rotation: -90,
            offset: 2,
            clamp: false,
            color: pal.muted,
            font: { family: "'Plus Jakarta Sans', system-ui, sans-serif", size: 9, weight: '700' },
            formatter: (val) => (val > 0 ? opts.labelFmt(val) : ''),
            display: (ctx) => {
              const v = ctx.dataset.data[ctx.dataIndex];
              if (!v || v <= 0) return false;
              // Exibe o rótulo para o ano mais recente ou barras relevantes para manter legibilidade
              const chartArea = ctx.chart.chartArea;
              if (chartArea && chartArea.width < 340) {
                return ctx.datasetIndex === ctx.chart.data.datasets.length - 1;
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
              font: { family: "'Plus Jakarta Sans', system-ui, sans-serif", size: 10, weight: '600' },
            },
            border: { color: pal.grid },
          },
          y: {
            beginAtZero: true,
            grace: '24%',
            grid: { color: pal.grid },
            border: { display: false },
            ticks: {
              color: pal.muted,
              maxTicksLimit: 6,
              font: { family: "'Plus Jakarta Sans', system-ui, sans-serif", size: 10 },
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
    const activeMes = opts.activeMes;

    const bgColors = colMonthly.map((m) => {
      if (!activeMes || m.ym === activeMes) return opts.barColor(pal);
      return pal.isDark ? 'rgba(96, 165, 250, 0.36)' : 'rgba(15, 45, 92, 0.42)';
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
            borderRadius: 5,
            borderSkipped: false,
            maxBarThickness: 34,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        layout: {
          padding: { top: 18, right: 4, bottom: 0, left: 2 },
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
            cornerRadius: 8,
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
            offset: 1,
            color: pal.text,
            font: { family: "'Plus Jakarta Sans', system-ui, sans-serif", size: 9, weight: '700' },
            formatter: (val) => (val > 0 ? opts.labelFmt(val) : ''),
          },
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: {
              color: pal.muted,
              font: { family: "'Plus Jakarta Sans', system-ui, sans-serif", size: 10, weight: '600' },
            },
            border: { color: pal.grid },
          },
          y: {
            beginAtZero: true,
            grace: '22%',
            display: false,
          },
        },
      },
    });
  }

  function renderAll(result, onMonthClick) {
    if (!result || !window.Chart) return;
    registerPluginIfReady();

    const { years, compFin, compPecas, colMonthly } = result.charts;

    renderAnnualChart('chartCompFin', years, compFin, {
      tooltipFmt: (v) => fmtCurrency(v),
      labelFmt: (v) => fmtCompactCurrency(v).replace(/^R\$\s*/, ''),
      tickFmt: (v) => fmtCompactCurrency(v) || 'R$ 0',
    });

    renderAnnualChart('chartCompPecas', years, compPecas, {
      tooltipFmt: (v) => `${fmtInt(v)} un.`,
      labelFmt: (v) => fmtCompactPieces(v),
      tickFmt: (v) => fmtCompactPieces(v) || '0',
    });

    renderCollectionChart(
      'chartColFin',
      colMonthly,
      'val',
      {
        seriesLabel: 'Financeiro',
        activeMes: result.active.mes,
        barColor: (pal) => pal.barPrimary,
        tooltipFmt: (v) => fmtCurrency(v),
        labelFmt: (v) => fmtCompactCurrency(v).replace(/^R\$\s*/, ''),
      },
      onMonthClick
    );

    renderCollectionChart(
      'chartColPecas',
      colMonthly,
      'pecas',
      {
        seriesLabel: 'Peças',
        activeMes: result.active.mes,
        barColor: (pal) => pal.barSecondary,
        tooltipFmt: (v) => `${fmtInt(v)} un.`,
        labelFmt: (v) => fmtCompactPieces(v),
      },
      onMonthClick
    );
  }

  window.FatApp = window.FatApp || {};
  window.FatApp.charts = { renderAll, destroyAll };
})();
