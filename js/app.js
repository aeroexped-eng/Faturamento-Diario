(function () {
  'use strict';

  const { utils, storage, demoData, parser, aggregator, charts, modal, tables } = window.FatApp;

  const VIEW_TITLES = {
    overview: 'Análise de Faturamento',
    annual: 'Comparativo Anual',
    collection: 'Coleção Mês',
    queue: 'Fila Operacional (271I)',
    shipping: 'Embarques do Dia (271K)',
  };

  const VIEW_IDS = {
    overview: 'viewOverview',
    annual: 'viewAnnual',
    collection: 'viewCollection',
    queue: 'viewQueue',
    shipping: 'viewShipping',
  };

  const state = {
    dataset: null,
    aggResult: null,
    activeView: 'overview',
    annualLabelMode: 'latest', // 'latest' | 'all' | 'none'
    filters: {
      dia: '',
      mes: '',
      uf: '',
      rep: '',
    },
    busy: false,
  };

  function el(id) {
    return document.getElementById(id);
  }

  // ---------------- Tema ----------------
  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    const isDark = theme === 'dark';
    el('iconSun').hidden = isDark;
    el('iconMoon').hidden = !isDark;
    el('themeLabel').textContent = isDark ? 'Claro' : 'Escuro';
    storage.saveTheme(theme);
    if (state.aggResult) {
      charts.renderAll(state.aggResult, handleChartMonthClick, handleDrillOpen, state.activeView, state.annualLabelMode);
    }
  }

  function toggleTheme() {
    const current = document.documentElement.getAttribute('data-theme') || 'light';
    applyTheme(current === 'dark' ? 'light' : 'dark');
  }

  // ---------------- Modo TV ----------------
  function enterTvMode() {
    switchView('overview');
    document.body.classList.add('tv-mode');
    document.body.classList.remove('sidebar-open');
    el('sidebarBackdrop').hidden = true;
    const root = document.documentElement;
    if (root.requestFullscreen && !document.fullscreenElement) {
      root.requestFullscreen().catch(() => {});
    }
    setTimeout(() => {
      if (state.aggResult) {
        charts.renderAll(state.aggResult, handleChartMonthClick, handleDrillOpen, state.activeView, state.annualLabelMode);
      }
    }, 150);
  }

  function exitTvMode() {
    document.body.classList.remove('tv-mode');
    if (document.fullscreenElement && document.exitFullscreen) {
      document.exitFullscreen().catch(() => {});
    }
    setTimeout(() => {
      if (state.aggResult) {
        charts.renderAll(state.aggResult, handleChartMonthClick, handleDrillOpen, state.activeView, state.annualLabelMode);
      }
    }, 150);
  }

  // ---------------- Navegação Sidebar ----------------
  function switchView(viewName) {
    if (!VIEW_IDS[viewName]) return;
    state.activeView = viewName;

    Object.keys(VIEW_IDS).forEach((k) => {
      const node = el(VIEW_IDS[k]);
      if (node) node.hidden = k !== viewName;
    });

    el('viewTitle').textContent = VIEW_TITLES[viewName] || 'Análise de Faturamento';

    document.querySelectorAll('.nav-item[data-view]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.view === viewName);
    });

    document.body.classList.remove('sidebar-open');
    el('sidebarBackdrop').hidden = true;

    if (state.aggResult) {
      renderActiveView(state.aggResult);
    }
  }

  function handleDrillOpen(target) {
    if (!state.aggResult) return;
    modal.openDrill(target, state.aggResult);
  }

  // ---------------- Helpers de Delta e Chips ----------------
  function applyDeltaPill(node, pctValue, suffix) {
    if (!node) return;
    if (pctValue === null || pctValue === undefined || !Number.isFinite(pctValue)) {
      node.hidden = true;
      return;
    }
    const sign = pctValue >= 0 ? '+' : '';
    node.textContent = `${sign}${pctValue.toFixed(1).replace('.', ',')}% ${suffix}`;
    node.className = 'delta-pill ' + (pctValue > 0.05 ? 'pos' : (pctValue < -0.05 ? 'neg' : 'flat'));
    node.hidden = false;
  }

  function renderAnnualSummaryChips(containerId, years, annualTotals, field, fmtFn) {
    const box = el(containerId);
    if (!box) return;
    const recent = years.slice(-2);
    if (recent.length === 0) {
      box.innerHTML = '';
      return;
    }
    const chips = recent.map((y, idx) => {
      const val = (annualTotals[y] && annualTotals[y][field]) || 0;
      const isLast = idx === recent.length - 1;
      return `<span class="yr-chip ${isLast ? 'cur' : ''}">${utils.escapeHtml(y)}: ${utils.escapeHtml(fmtFn(val))}</span>`;
    });
    box.innerHTML = chips.join('');
  }

  // ---------------- Filtros ----------------
  function populateSelect(selectEl, values, placeholder, selectedValue, labelFn) {
    const prev = selectedValue || '';
    selectEl.innerHTML = `<option value="">${utils.escapeHtml(placeholder)}</option>` +
      values.map((v) => {
        const label = labelFn ? labelFn(v) : v;
        return `<option value="${utils.escapeHtml(v)}">${utils.escapeHtml(label)}</option>`;
      }).join('');
    selectEl.value = values.includes(prev) ? prev : '';
  }

  function syncFilterControls(agg) {
    const diaInput = el('filterDia');
    diaInput.value = state.filters.dia || agg.active.defaultDia || '';
    if (agg.options.dias.length > 0) {
      diaInput.min = agg.options.dias[0];
      diaInput.max = agg.options.dias[agg.options.dias.length - 1];
    }

    populateSelect(
      el('filterMes'),
      agg.options.meses,
      `Auto (${utils.fmtYearMonthBR(agg.active.mes)})`,
      state.filters.mes,
      (v) => utils.fmtYearMonthBR(v)
    );
    populateSelect(el('filterUf'), agg.options.ufs, 'Todas', state.filters.uf);
    populateSelect(el('filterRep'), agg.options.reps, 'Todos', state.filters.rep);

    const hasFilter = agg.active.hasCustomFilter;
    el('filterActivePill').hidden = !hasFilter;
    el('btnClearFilters').hidden = !hasFilter;
  }

  function handleChartMonthClick(ym) {
    if (!state.dataset) return;
    state.filters.mes = state.filters.mes === ym ? '' : ym;
    renderDashboard();
  }

  // ---------------- Renderização ----------------
  function renderActiveView(agg) {
    const k = agg.kpis;
    if (state.activeView === 'overview') {
      charts.renderAll(agg, handleChartMonthClick, handleDrillOpen, 'overview', state.annualLabelMode);
      tables.renderInlineTable(agg);
    } else if (state.activeView === 'annual') {
      charts.renderAll(agg, handleChartMonthClick, handleDrillOpen, 'annual', state.annualLabelMode);
      tables.renderAnnualMatrix(agg);
    } else if (state.activeView === 'collection') {
      el('colViewPecas').textContent = utils.fmtInt(k.pecasCol);
      el('colViewFin').textContent = utils.fmtCurrency(k.finCol);
      el('colViewTicket').textContent = utils.fmtTicket(k.ticketMedio);
      charts.renderAll(agg, handleChartMonthClick, handleDrillOpen, 'collection', state.annualLabelMode);
      tables.renderCollectionTable(agg);
    } else if (state.activeView === 'queue') {
      el('queuePicking').textContent = utils.fmtInt(k.picking);
      el('queueConf').textContent = utils.fmtInt(k.conferencia);
      el('queueFat').textContent = utils.fmtInt(k.aguardFat);
      tables.renderQueueViewTable(agg);
    } else if (state.activeView === 'shipping') {
      el('shipPecas').textContent = utils.fmtInt(k.pecasEmb);
      el('shipValor').textContent = utils.fmtCurrency(k.valorEmb);
      el('shipNotas').textContent = utils.fmtInt(k.notasEmb);
      tables.renderShippingViewTable(agg);
    }
  }

  function renderDashboard() {
    if (!state.dataset) return;

    const agg = aggregator.compute(state.dataset, state.filters);
    state.aggResult = agg;

    // Status na sidebar e header
    const badge = el('sourceBadge');
    badge.textContent = state.dataset.isDemo
      ? 'Demonstração (fictício)'
      : state.dataset.sourceName;
    badge.title = state.dataset.sourceName;
    badge.classList.toggle('is-demo', Boolean(state.dataset.isDemo));
    badge.classList.toggle('is-live', !state.dataset.isDemo);

    el('lastUpdatedText').textContent = utils.fmtDateTimeBR(state.dataset.updatedAt);
    el('currentSourceInfo').textContent = state.dataset.isDemo
      ? 'Demonstração ativa'
      : `Ativo: ${state.dataset.sourceName}`;
    el('precisionNote').textContent = state.dataset.isDemo
      ? 'Modo Demonstração ativo (dados fictícios · 100% local).'
      : `Base local carregada: ${state.dataset.sourceName}`;

    // BLOCO 1: 3 Cards Hierárquicos (Dia · Mês · Coleção)
    const k = agg.kpis;
    el('kpiFinDia').textContent = utils.fmtCurrency(k.finDia);
    el('kpiPecasDia').textContent = utils.fmtInt(k.pecasDia);
    el('kpiPecasDiaSub').textContent = utils.fmtDateBR(agg.active.dia);
    el('kpiTicketDia').textContent = utils.fmtTicket(k.ticketDia);
    applyDeltaPill(el('kpiDiaDelta'), k.prevDiaInfo ? k.prevDiaInfo.finPct : null, 'vs dia ant.');

    el('kpiFinMes').textContent = utils.fmtCurrency(k.finMes);
    el('kpiPecasMes').textContent = utils.fmtInt(k.pecasMes);
    el('kpiPecasMesSub').textContent = utils.fmtYearMonthBR(agg.active.mes);
    el('kpiTicketMes').textContent = utils.fmtTicket(k.ticketMes);
    applyDeltaPill(
      el('kpiMesYoY'),
      k.mesYoY ? k.mesYoY.finPct : null,
      k.mesYoY ? `vs ${k.mesYoY.prevYear}` : ''
    );

    el('kpiFinCol').textContent = utils.fmtCurrency(k.finCol);
    el('kpiPecasCol').textContent = utils.fmtInt(k.pecasCol);
    el('kpiPecasColSub').textContent = agg.active.uf || agg.active.rep ? 'Coleção filtrada' : 'Coleção ativa';
    el('kpiTicketMedio').textContent = utils.fmtTicket(k.ticketMedio);

    // Resumo anual nos cabeçalhos dos gráficos
    renderAnnualSummaryChips('compFinSummary', agg.charts.years, agg.charts.annualTotals, 'fin', (v) => utils.fmtCompactCurrency(v) || 'R$ 0');
    renderAnnualSummaryChips('compPecasSummary', agg.charts.years, agg.charts.annualTotals, 'pecas', (v) => utils.fmtCompactPieces(v) || '0');

    // Contadores rápidos na sidebar
    el('navCount37').textContent = utils.fmtInt(k.picking);
    el('navCount46').textContent = utils.fmtInt(k.conferencia);
    el('navCount18').textContent = utils.fmtInt(k.aguardFat);
    el('navCountShip').textContent = utils.fmtInt(k.pecasEmb);

    // Faixa opcional de Leadtime (somente se 10S5 carregada)
    const showLt = Boolean(k.has10S5 && k.leadtime);
    el('leadtimeStrip').hidden = !showLt;
    if (showLt) {
      el('kpiLeadConf').textContent = utils.fmtLeadtime(k.leadtime.conferencia);
      el('kpiLeadFat').textContent = utils.fmtLeadtime(k.leadtime.faturamento);
      el('kpiLeadExp').textContent = utils.fmtLeadtime(k.leadtime.expedicao);
    }

    syncFilterControls(agg);
    renderActiveView(agg);
  }

  // ---------------- Exportação rápida do header ----------------
  function exportCurrentViewCsv() {
    if (!state.aggResult) return;
    const agg = state.aggResult;
    const stamp = new Date().toISOString().slice(0, 10);

    if (state.activeView === 'shipping' || (state.activeView === 'overview' && tables.getActiveTab() === 'shipping')) {
      utils.downloadCsv(
        `embarques-271k-${stamp}.csv`,
        [
          { key: 'embarque', label: 'Embarque' },
          { key: 'transportadora', label: 'Transportadora' },
          { key: 'dataCadastro', label: 'Data', exportValue: (r) => utils.fmtDateBR(r.dataCadastro) },
          { key: 'situacao', label: 'Situação' },
          { key: 'notas', label: 'Notas' },
          { key: 'volumes', label: 'Volumes' },
          { key: 'pecas', label: 'Peças' },
          { key: 'valor', label: 'Valor' },
        ],
        agg.drill['271K'] || []
      );
      return;
    }

    if (state.activeView === 'queue' || (state.activeView === 'overview' && tables.getActiveTab() === 'queue')) {
      const q = agg.drill['271I'] || {};
      const rows = [].concat(q['37'] || [], q['46'] || [], q['18'] || []);
      utils.downloadCsv(
        `fila-271i-${stamp}.csv`,
        [
          { key: 'status', label: 'Status' },
          { key: 'pedido', label: 'Pedido' },
          { key: 'reserva', label: 'Reserva' },
          { key: 'cliente', label: 'Cliente' },
          { key: 'cidade', label: 'Cidade' },
          { key: 'rep', label: 'Representante' },
          { key: 'produto', label: 'Produto' },
          { key: 'qtdeRes', label: 'Qtde Reserva' },
          { key: 'qtdeB', label: 'Qtde B' },
          { key: 'valor', label: 'Valor' },
        ],
        rows
      );
      return;
    }

    utils.downloadCsv(
      `colecao-mensal-${stamp}.csv`,
      [
        { key: 'ym', label: 'Mês', exportValue: (m) => utils.fmtYearMonthBR(m.ym) },
        { key: 'val', label: 'Financeiro (R$)' },
        { key: 'pecas', label: 'Peças' },
        { key: 'ticket', label: 'Ticket Médio', exportValue: (m) => (m.pecas > 0 ? m.val / m.pecas : 0) },
      ],
      agg.charts.colMonthly || []
    );
  }

  // ---------------- Upload Modal ----------------
  function openUploadModal() {
    el('uploadFeedback').hidden = true;
    el('uploadProgressBox').hidden = true;
    el('uploadModal').hidden = false;
  }

  function closeUploadModal() {
    if (!state.dataset) return;
    el('uploadModal').hidden = true;
  }

  function showFeedback(type, message) {
    const box = el('uploadFeedback');
    box.className = `feedback-box ${type}`;
    box.textContent = message;
    box.hidden = false;
  }

  function updateProgress(info) {
    el('uploadProgressBox').hidden = false;
    el('uploadProgressStage').textContent = info.stage || 'Processando...';
    el('uploadProgressPct').textContent = `${Math.max(0, Math.min(100, info.percent || 0))}%`;
    el('uploadProgressFill').style.width = `${Math.max(0, Math.min(100, info.percent || 0))}%`;
  }

  async function handleFiles(fileList) {
    if (state.busy || !fileList || fileList.length === 0) return;
    state.busy = true;
    openUploadModal();
    el('uploadFeedback').hidden = true;
    updateProgress({ stage: 'Preparando arquivos...', percent: 1 });

    try {
      const mergeMode = el('chkMergeMode').checked;
      const { dataset, sheetsLoaded, sheetsSkipped } = await parser.parseFiles(
        fileList,
        state.dataset,
        mergeMode,
        updateProgress
      );

      state.dataset = dataset;
      state.filters = { dia: '', mes: '', uf: '', rep: '' };
      await storage.saveDataset(dataset);
      renderDashboard();

      const skippedMsg = sheetsSkipped && sheetsSkipped.length > 0
        ? ` (ignorada aba redundante: ${sheetsSkipped.join(', ')})`
        : '';
      showFeedback('ok', `Sucesso! Abas carregadas: ${sheetsLoaded.join(', ')}${skippedMsg}.`);

      setTimeout(() => {
        if (!state.busy) closeUploadModal();
      }, 650);
    } catch (err) {
      showFeedback('error', err && err.message ? err.message : 'Erro ao processar arquivo.');
      el('uploadProgressBox').hidden = true;
    } finally {
      state.busy = false;
      el('fileInput').value = '';
    }
  }

  async function loadDemo() {
    state.dataset = demoData.buildDemoDataset();
    state.filters = { dia: '', mes: '', uf: '', rep: '' };
    await storage.saveDataset(state.dataset);
    renderDashboard();
    el('uploadModal').hidden = true;
  }

  async function clearCache() {
    await storage.clearDataset();
    state.dataset = null;
    state.aggResult = null;
    state.filters = { dia: '', mes: '', uf: '', rep: '' };
    charts.destroyAll();
    el('sourceBadge').textContent = 'Aguardando';
    el('sourceBadge').classList.remove('is-demo', 'is-live');
    el('lastUpdatedText').textContent = '—';
    el('filterActivePill').hidden = true;
    el('btnClearFilters').hidden = true;
    el('opsHeaderTotals').innerHTML = '';
    el('opsStackedBar').innerHTML = '';
    el('opsPipeline').innerHTML = '';
    el('leadtimeStrip').hidden = true;
    el('compFinSummary').innerHTML = '';
    el('compPecasSummary').innerHTML = '';
    [
      'kpiFinDia', 'kpiPecasDia', 'kpiTicketDia',
      'kpiFinMes', 'kpiPecasMes', 'kpiTicketMes',
      'kpiFinCol', 'kpiPecasCol', 'kpiTicketMedio',
      'navCount37', 'navCount46', 'navCount18', 'navCountShip',
    ].forEach((id) => {
      el(id).textContent = '—';
    });
    el('kpiDiaDelta').hidden = true;
    el('kpiMesYoY').hidden = true;
    openUploadModal();
  }

  // ---------------- Eventos ----------------
  function bindEvents() {
    el('btnToggleTheme').addEventListener('click', toggleTheme);
    el('btnTvMode').addEventListener('click', enterTvMode);
    el('btnExitTv').addEventListener('click', exitTvMode);
    el('btnExportActive').addEventListener('click', exportCurrentViewCsv);

    // Toggle modo de rótulos dos gráficos anuais
    el('annualLabelMode').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-lmode]');
      if (!btn) return;
      state.annualLabelMode = btn.dataset.lmode;
      el('annualLabelMode').querySelectorAll('button').forEach((b) => {
        b.classList.toggle('active', b === btn);
      });
      if (state.aggResult) {
        charts.renderAll(state.aggResult, handleChartMonthClick, handleDrillOpen, state.activeView, state.annualLabelMode);
      }
    });

    // Sidebar mobile
    el('btnMenuMobile').addEventListener('click', () => {
      const open = document.body.classList.toggle('sidebar-open');
      el('sidebarBackdrop').hidden = !open;
    });
    el('sidebarBackdrop').addEventListener('click', () => {
      document.body.classList.remove('sidebar-open');
      el('sidebarBackdrop').hidden = true;
    });

    // Navegação sidebar
    document.querySelectorAll('.nav-item[data-view]').forEach((btn) => {
      btn.addEventListener('click', () => switchView(btn.dataset.view));
    });

    // Busca na sidebar
    el('sidebarSearch').addEventListener('input', (e) => {
      const q = e.target.value.trim().toLowerCase();
      document.querySelectorAll('.nav-item, .nav-subitem').forEach((item) => {
        if (!q) {
          item.hidden = false;
          return;
        }
        item.hidden = !item.textContent.toLowerCase().includes(q);
      });
    });

    document.addEventListener('fullscreenchange', () => {
      if (!document.fullscreenElement) {
        document.body.classList.remove('tv-mode');
        setTimeout(() => {
          if (state.aggResult) {
            charts.renderAll(state.aggResult, handleChartMonthClick, handleDrillOpen, state.activeView, state.annualLabelMode);
          }
        }, 150);
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (!el('drillModal').hidden) modal.closeDrill();
        else if (!el('uploadModal').hidden && state.dataset) closeUploadModal();
        else if (document.body.classList.contains('tv-mode')) exitTvMode();
      }
    });

    // Filtros rápidos
    el('filterDia').addEventListener('change', (e) => {
      state.filters.dia = e.target.value;
      renderDashboard();
    });
    el('filterMes').addEventListener('change', (e) => {
      state.filters.mes = e.target.value;
      renderDashboard();
    });
    el('filterUf').addEventListener('change', (e) => {
      state.filters.uf = e.target.value;
      renderDashboard();
    });
    el('filterRep').addEventListener('change', (e) => {
      state.filters.rep = e.target.value;
      renderDashboard();
    });
    el('btnClearFilters').addEventListener('click', () => {
      state.filters = { dia: '', mes: '', uf: '', rep: '' };
      renderDashboard();
    });
    el('btnLoadDemoInline').addEventListener('click', loadDemo);
    el('btnClearCache').addEventListener('click', clearCache);

    // Upload modal
    el('btnOpenUpload').addEventListener('click', openUploadModal);
    el('btnCloseUpload').addEventListener('click', closeUploadModal);
    el('uploadModal').addEventListener('click', (e) => {
      if (e.target === el('uploadModal') && state.dataset) closeUploadModal();
    });
    el('btnLoadDemo').addEventListener('click', loadDemo);

    // Dropzone interna
    const dropzone = el('dropzone');
    const fileInput = el('fileInput');
    dropzone.addEventListener('click', () => fileInput.click());
    dropzone.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        fileInput.click();
      }
    });
    fileInput.addEventListener('change', (e) => handleFiles(e.target.files));

    ['dragenter', 'dragover'].forEach((evtName) => {
      dropzone.addEventListener(evtName, (e) => {
        e.preventDefault();
        e.stopPropagation();
        dropzone.classList.add('is-dragover');
      });
    });
    ['dragleave', 'drop'].forEach((evtName) => {
      dropzone.addEventListener(evtName, (e) => {
        e.preventDefault();
        e.stopPropagation();
        dropzone.classList.remove('is-dragover');
      });
    });
    dropzone.addEventListener('drop', (e) => {
      if (e.dataTransfer && e.dataTransfer.files) handleFiles(e.dataTransfer.files);
    });

    // Drag-and-drop global
    let dragCounter = 0;
    const overlay = el('globalDropOverlay');
    window.addEventListener('dragenter', (e) => {
      if (!e.dataTransfer || !Array.from(e.dataTransfer.types || []).includes('Files')) return;
      e.preventDefault();
      dragCounter++;
      overlay.hidden = false;
    });
    window.addEventListener('dragover', (e) => {
      if (!e.dataTransfer || !Array.from(e.dataTransfer.types || []).includes('Files')) return;
      e.preventDefault();
    });
    window.addEventListener('dragleave', () => {
      dragCounter = Math.max(0, dragCounter - 1);
      if (dragCounter === 0) overlay.hidden = true;
    });
    window.addEventListener('drop', (e) => {
      if (!e.dataTransfer || !e.dataTransfer.files || e.dataTransfer.files.length === 0) return;
      e.preventDefault();
      dragCounter = 0;
      overlay.hidden = true;
      handleFiles(e.dataTransfer.files);
    });

    // Botões de drill-down estáticos (sidebar subitens e view Fila)
    document.querySelectorAll('[data-drill]').forEach((card) => {
      card.addEventListener('click', () => handleDrillOpen(card.dataset.drill));
    });

    // Controles das tabelas analíticas
    tables.bindControls(() => {
      if (state.aggResult) renderActiveView(state.aggResult);
    });
  }

  // ---------------- Boot ----------------
  async function init() {
    applyTheme(storage.loadTheme());
    modal.init();
    bindEvents();

    const cached = await storage.loadDataset();
    if (cached && cached.annual10RA) {
      state.dataset = cached;
      renderDashboard();
    } else {
      openUploadModal();
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
