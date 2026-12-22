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
      text: getCssVar('--text-primary', isDark ? '#eef2f6' : '#202124'),
      muted: getCssVar('--text-muted', isDark ? '#7d8793' : '#80868b'),
      grid: isDark ? 'rgba(148, 163, 184, 0.14)' : '#ebedf0',
      tooltipBg: isDark ? '#0f1419' : '#202124',
      seriesColors: [
        getCssVar('--series-2024', '#bdc1c6'),
        getCssVar('--series-2025', '#7baaf7'),
        getCssVar('--series-2026', '#2563eb'),
        '#0ea5e9',
      ],
      barPrimary: getCssVar('--blue', '#3b82f6'),
      barSecondary: getCssVar('--blue-strong', '#1a73e8'),
      flowFill: isDark ? 'rgba(76, 147, 255, 0.10)' : '#eceef1',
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

  /**
   * Renderiza o painel de Fluxo Operacional no estilo visual do funil
   * do Google Analytics (barras azuis, trapézio cinza de progressão,
   * seta cinza com % e caixa inferior com seta vermelha/verde clicável).
   */
  function renderFunnelFlow(result, onDrillClick) {
    const container = document.getElementById('funnelFlow');
    if (!container || !result) return;
    const k = result.kpis;
    const pal = getPalette();

    // Fluxo: Embarcado (271K) + Fila (37, 46, 18) = Volume total do dia em operação
    const picking = k.picking || 0;
    const conf = k.conferencia || 0;
    const aguardFat = k.aguardFat || 0;
    const embarcado = k.pecasEmb || 0;
    const totalOps = picking + conf + aguardFat + embarcado;
    const maxStage = Math.max(picking, conf, aguardFat, embarcado, 1);
    const scaleH = (val) => Math.max(6, Math.round((val / maxStage) * 92));

    // 4 estágios (inspirados diretamente no layout horizontal do print)
    const stages = [
      {
        title: 'Aguardando Picking',
        value: picking,
        pctBase: pctText(picking, totalOps),
        rateLabel: totalOps > 0 ? pctText(conf, totalOps) : null,
        rateTitle: 'Participação de Aguardando Conferência no volume operacional do dia',
        barH: scaleH(picking),
        nextH: scaleH(conf),
        drill: '271I:37',
        dropLabel: 'Fila código 37 (271I)',
        dropValue: fmtInt(picking) + ' un.',
        dropTag: pctText(picking, totalOps),
        dropClass: '',
        arrowOk: false,
      },
      {
        title: 'Aguardando Conferência',
        value: conf,
        pctBase: pctText(conf, totalOps),
        rateLabel: totalOps > 0 ? pctText(aguardFat, totalOps) : null,
        rateTitle: 'Participação de Aguardando Faturamento no volume operacional do dia',
        barH: scaleH(conf),
        nextH: scaleH(aguardFat),
        drill: '271I:46',
        dropLabel: 'Fila código 46 (271I)',
        dropValue: fmtInt(conf) + ' un.',
        dropTag: pctText(conf, totalOps),
        dropClass: '',
        arrowOk: false,
      },
      {
        title: 'Aguardando Faturamento',
        value: aguardFat,
        pctBase: pctText(aguardFat, totalOps),
        rateLabel: totalOps > 0 ? pctText(embarcado, totalOps) : null,
        rateTitle: 'Participação de Peças Embarcadas no volume operacional do dia',
        barH: scaleH(aguardFat),
        nextH: scaleH(embarcado),
        drill: '271I:18',
        dropLabel: 'Fila código 18 (Qtde B)',
        dropValue: fmtInt(aguardFat) + ' un.',
        dropTag: pctText(aguardFat, totalOps),
        dropClass: '',
        arrowOk: false,
      },
      {
        title: 'Peças Embarcadas Dia',
        value: embarcado,
        pctBase: pctText(embarcado, totalOps),
        rateLabel: null,
        rateTitle: '',
        barH: scaleH(embarcado),
        nextH: 0,
        drill: '271K',
        dropLabel: `${fmtInt(k.notasEmb)} notas embarcadas (271K)`,
        dropValue: fmtCurrency(k.valorEmb),
        dropTag: 'Concluído',
        dropClass: 'ok',
        arrowOk: true,
      },
    ];

    container.innerHTML = stages.map((st, idx) => {
      const topLeft = 100 - st.barH;
      const topRight = 100 - st.nextH;
      const showConn = idx < stages.length - 1;
      const arrowSvg = st.arrowOk
        ? '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><path d="M9 16.2L4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4z"/></svg>'
        : '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><path d="M13 3h-2v10H6l6 8 6-8h-5z"/></svg>';

      return `
        <div class="funnel-stage">
          <div class="funnel-head">
            <span class="funnel-head-title">${escapeHtml(st.title)}</span>
            <div class="funnel-head-metrics">
              <strong>${escapeHtml(fmtInt(st.value))}</strong>
              <span>${escapeHtml(st.pctBase)}</span>
            </div>
          </div>

          <div class="funnel-chart-area">
            <div class="funnel-bar-col">
              <button
                type="button"
                class="funnel-bar"
                data-drill="${escapeHtml(st.drill)}"
                style="height: ${st.barH}%;"
                title="Abrir detalhes: ${escapeHtml(st.title)}"
                aria-label="Abrir detalhes: ${escapeHtml(st.title)}"
              ></button>
            </div>

            ${showConn ? `
              <div class="funnel-connector" aria-hidden="true">
                <svg class="funnel-trapezoid" viewBox="0 0 100 100" preserveAspectRatio="none">
                  <polygon points="0,${topLeft} 100,${topRight} 100,100 0,100" fill="${pal.flowFill}" />
                </svg>
                ${st.rateLabel ? `<div class="funnel-rate-arrow" title="${escapeHtml(st.rateTitle)}">${escapeHtml(st.rateLabel)}</div>` : ''}
              </div>
            ` : ''}
          </div>

          <div class="funnel-drop">
            <div class="funnel-arrow-down ${st.arrowOk ? 'is-ok' : ''}" aria-hidden="true">${arrowSvg}</div>
            <button type="button" class="funnel-drop-box" data-drill="${escapeHtml(st.drill)}">
              <span class="drop-label">${escapeHtml(st.dropLabel)}</span>
              <div class="funnel-drop-row">
                <strong>${escapeHtml(st.dropValue)}</strong>
                <span class="${st.dropClass}">${escapeHtml(st.dropTag)}</span>
              </div>
            </button>
          </div>
        </div>
      `;
    }).join('');

    container.querySelectorAll('[data-drill]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (typeof onDrillClick === 'function') onDrillClick(btn.dataset.drill);
      });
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
        borderRadius: 1,
        borderSkipped: false,
        maxBarThickness: 20,
        categoryPercentage: 0.78,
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
          padding: { top: 18, right: 4, bottom: 0, left: 0 },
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
              pointStyle: 'rect',
              boxWidth: 9,
              boxHeight: 9,
              padding: 12,
              font: { family: "'Inter', system-ui, sans-serif", size: 11, weight: '500' },
            },
          },
          tooltip: {
            backgroundColor: pal.tooltipBg,
            titleColor: '#f8fafc',
            bodyColor: '#f1f5f9',
            padding: 9,
            cornerRadius: 4,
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
            font: { family: "'Inter', system-ui, sans-serif", size: 8.5, weight: '600' },
            formatter: (val) => (val > 0 ? opts.labelFmt(val) : ''),
            display: (ctx) => {
              const v = ctx.dataset.data[ctx.dataIndex];
              if (!v || v <= 0) return false;
              const chartArea = ctx.chart.chartArea;
              if (chartArea && chartArea.width < 380) {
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
              font: { family: "'Inter', system-ui, sans-serif", size: 10.5, weight: '500' },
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
    const activeMes = opts.activeMes;

    const bgColors = colMonthly.map((m) => {
      if (!activeMes || m.ym === activeMes) return opts.barColor(pal);
      return pal.isDark ? 'rgba(76, 147, 255, 0.34)' : 'rgba(59, 130, 246, 0.38)';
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
            borderRadius: 1,
            borderSkipped: false,
            maxBarThickness: 38,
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
            padding: 9,
            cornerRadius: 4,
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
            font: { family: "'Inter', system-ui, sans-serif", size: 9.5, weight: '600' },
            formatter: (val) => (val > 0 ? opts.labelFmt(val) : ''),
          },
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: {
              color: pal.muted,
              font: { family: "'Inter', system-ui, sans-serif", size: 10.5, weight: '500' },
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

  function renderAll(result, onMonthClick, onDrillClick, activeView) {
    if (!result) return;

    // Funil operacional (sempre visível na Visão Geral)
    renderFunnelFlow(result, onDrillClick);

    if (!window.Chart) return;
    registerPluginIfReady();

    const { years, compFin, compPecas, colMonthly } = result.charts;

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

    if (!activeView || activeView === 'overview') {
      renderAnnualChart('chartCompFin', years, compFin, finOpts);
      renderAnnualChart('chartCompPecas', years, compPecas, pecOpts);
      renderCollectionChart(
        'chartColFin',
        colMonthly,
        'val',
        { ...finOpts, seriesLabel: 'Financeiro', activeMes: result.active.mes, barColor: (p) => p.barPrimary },
        onMonthClick
      );
      renderCollectionChart(
        'chartColPecas',
        colMonthly,
        'pecas',
        { ...pecOpts, seriesLabel: 'Peças', activeMes: result.active.mes, barColor: (p) => p.barSecondary },
        onMonthClick
      );
    }

    if (activeView === 'annual') {
      renderAnnualChart('chartCompFinFull', years, compFin, finOpts);
      renderAnnualChart('chartCompPecasFull', years, compPecas, pecOpts);
    }

    if (activeView === 'collection') {
      renderCollectionChart(
        'chartColFinFull',
        colMonthly,
        'val',
        { ...finOpts, seriesLabel: 'Financeiro', activeMes: result.active.mes, barColor: (p) => p.barPrimary },
        onMonthClick
      );
      renderCollectionChart(
        'chartColPecasFull',
        colMonthly,
        'pecas',
        { ...pecOpts, seriesLabel: 'Peças', activeMes: result.active.mes, barColor: (p) => p.barSecondary },
        onMonthClick
      );
    }
  }

  window.FatApp = window.FatApp || {};
  window.FatApp.charts = { renderAll, destroyAll };
})();
