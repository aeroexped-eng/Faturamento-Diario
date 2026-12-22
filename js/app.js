(function () {
  'use strict';

  const { utils, storage, demoData, parser, aggregator, charts, modal } = window.FatApp;

  const state = {
    dataset: null,
    aggResult: null,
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
    storage.saveTheme(theme);
    if (state.aggResult) {
      charts.renderAll(state.aggResult, handleChartMonthClick);
    }
  }

  function toggleTheme() {
    const current = document.documentElement.getAttribute('data-theme') || 'light';
    applyTheme(current === 'dark' ? 'light' : 'dark');
  }

  // ---------------- Modo TV ----------------
  function enterTvMode() {
    document.body.classList.add('tv-mode');
    const root = document.documentElement;
    if (root.requestFullscreen && !document.fullscreenElement) {
      root.requestFullscreen().catch(() => {
        // Fallback CSS já ativado via body.tv-mode
      });
    }
    setTimeout(() => {
      if (state.aggResult) charts.renderAll(state.aggResult, handleChartMonthClick);
    }, 150);
  }

  function exitTvMode() {
    document.body.classList.remove('tv-mode');
    if (document.fullscreenElement && document.exitFullscreen) {
      document.exitFullscreen().catch(() => {});
    }
    setTimeout(() => {
      if (state.aggResult) charts.renderAll(state.aggResult, handleChartMonthClick);
    }, 150);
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
    populateSelect(el('filterUf'), agg.options.ufs, 'Todas as UFs', state.filters.uf);
    populateSelect(el('filterRep'), agg.options.reps, 'Todos os representantes', state.filters.rep);

    el('filterActivePill').hidden = !agg.active.hasCustomFilter;
  }

  function handleChartMonthClick(ym) {
    if (!state.dataset) return;
    state.filters.mes = state.filters.mes === ym ? '' : ym;
    renderDashboard();
  }

  // ---------------- Renderização ----------------
  function renderDashboard() {
    if (!state.dataset) return;

    const agg = aggregator.compute(state.dataset, state.filters);
    state.aggResult = agg;

    // Cabeçalho / status
    const badge = el('sourceBadge');
    badge.textContent = state.dataset.isDemo
      ? 'Modo Demonstração (dados fictícios)'
      : `Base: ${state.dataset.sourceName}`;
    badge.classList.toggle('is-demo', Boolean(state.dataset.isDemo));
    badge.classList.toggle('is-live', !state.dataset.isDemo);

    el('lastUpdatedText').textContent = utils.fmtDateTimeBR(state.dataset.updatedAt);
    el('currentSourceInfo').textContent = state.dataset.isDemo
      ? 'Demonstração ativa'
      : `Ativo: ${state.dataset.sourceName}`;

    // KPIs superiores
    const k = agg.kpis;
    el('kpiPecasDia').textContent = utils.fmtInt(k.pecasDia);
    el('kpiPecasDiaSub').textContent = `Ref.: ${utils.fmtDateBR(agg.active.dia)}`;

    el('kpiFinDia').textContent = utils.fmtCurrency(k.finDia);
    el('kpiFinDiaSub').textContent = `Ref.: ${utils.fmtDateBR(agg.active.dia)}`;

    el('kpiPecasMes').textContent = utils.fmtInt(k.pecasMes);
    el('kpiPecasMesSub').textContent = `Mês: ${utils.fmtYearMonthBR(agg.active.mes)}`;

    el('kpiFinMes').textContent = utils.fmtCurrency(k.finMes);
    el('kpiFinMesSub').textContent = `Mês: ${utils.fmtYearMonthBR(agg.active.mes)}`;

    el('kpiPecasCol').textContent = utils.fmtInt(k.pecasCol);
    el('kpiPecasColSub').textContent = agg.active.uf || agg.active.rep ? 'Filtrado na coleção' : 'Acumulado coleção';

    el('kpiFinCol').textContent = utils.fmtCurrency(k.finCol);
    el('kpiFinColSub').textContent = agg.active.uf || agg.active.rep ? 'Filtrado na coleção' : 'Líquido coleção';

    // KPIs inferiores
    el('kpiPicking').textContent = utils.fmtInt(k.picking);
    el('kpiConferencia').textContent = utils.fmtInt(k.conferencia);
    el('kpiAguardFat').textContent = utils.fmtInt(k.aguardFat);
    el('kpiTicketMedio').textContent = utils.fmtTicket(k.ticketMedio);
    el('kpiPecasEmb').textContent = utils.fmtInt(k.pecasEmb);
    el('kpiValorEmb').textContent = utils.fmtCurrency0(k.valorEmb);
    el('kpiNotasEmb').textContent = utils.fmtInt(k.notasEmb);

    // Leadtimes opcionais (exibe apenas se 10S5 carregada)
    const showLt = Boolean(k.has10S5 && k.leadtime);
    el('cardLeadConf').hidden = !showLt;
    el('cardLeadFat').hidden = !showLt;
    el('cardLeadExp').hidden = !showLt;
    el('kpiBottomGrid').classList.toggle('has-leadtime', showLt);
    if (showLt) {
      el('kpiLeadConf').textContent = utils.fmtLeadtime(k.leadtime.conferencia);
      el('kpiLeadFat').textContent = utils.fmtLeadtime(k.leadtime.faturamento);
      el('kpiLeadExp').textContent = utils.fmtLeadtime(k.leadtime.expedicao);
    }

    syncFilterControls(agg);
    charts.renderAll(agg, handleChartMonthClick);
  }

  // ---------------- Upload Modal & Feedback ----------------
  function openUploadModal() {
    el('uploadFeedback').hidden = true;
    el('uploadProgressBox').hidden = true;
    el('uploadModal').hidden = false;
  }

  function closeUploadModal() {
    if (!state.dataset) return; // mantém aberto até existir dataset ou demo carregada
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
    el('sourceBadge').textContent = 'Aguardando dados';
    el('sourceBadge').classList.remove('is-demo', 'is-live');
    el('lastUpdatedText').textContent = '—';
    el('filterActivePill').hidden = true;
    [
      'kpiPecasDia', 'kpiFinDia', 'kpiPecasMes', 'kpiFinMes', 'kpiPecasCol', 'kpiFinCol',
      'kpiPicking', 'kpiConferencia', 'kpiAguardFat', 'kpiTicketMedio',
      'kpiPecasEmb', 'kpiValorEmb', 'kpiNotasEmb',
    ].forEach((id) => {
      el(id).textContent = '—';
    });
    el('cardLeadConf').hidden = true;
    el('cardLeadFat').hidden = true;
    el('cardLeadExp').hidden = true;
    el('kpiBottomGrid').classList.remove('has-leadtime');
    openUploadModal();
  }

  // ---------------- Eventos ----------------
  function bindEvents() {
    el('btnToggleTheme').addEventListener('click', toggleTheme);
    el('btnTvMode').addEventListener('click', enterTvMode);
    el('btnExitTv').addEventListener('click', exitTvMode);

    document.addEventListener('fullscreenchange', () => {
      if (!document.fullscreenElement) {
        document.body.classList.remove('tv-mode');
        setTimeout(() => {
          if (state.aggResult) charts.renderAll(state.aggResult, handleChartMonthClick);
        }, 150);
      }
    });

    // ESC fecha modais ou sai do Modo TV
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (!el('drillModal').hidden) modal.closeDrill();
        else if (!el('uploadModal').hidden && state.dataset) closeUploadModal();
        else if (document.body.classList.contains('tv-mode')) exitTvMode();
      }
    });

    // Toggle filtros
    el('btnToggleFilters').addEventListener('click', () => {
      const bar = el('filterBar');
      const expanded = bar.hidden;
      bar.hidden = !expanded;
      el('btnToggleFilters').setAttribute('aria-expanded', String(expanded));
      setTimeout(() => {
        if (state.aggResult) charts.renderAll(state.aggResult, handleChartMonthClick);
      }, 60);
    });

    // Filtros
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

    // Drag-and-drop global na janela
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

    // Drill-down nos cards operacionais
    document.querySelectorAll('[data-drill]').forEach((card) => {
      card.addEventListener('click', () => {
        if (!state.aggResult) return;
        modal.openDrill(card.dataset.drill, state.aggResult);
      });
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
