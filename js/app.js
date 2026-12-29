(function () {
  'use strict';

  const { utils, storage, security, cloud, demoData, parser, aggregator, charts, modal, tables } = window.FatApp;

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

  // Senha fica APENAS em memória durante a aba aberta — nunca em localStorage/sessionStorage
  const session = {
    authenticated: false,
    viewerName: '',
    passphrase: '',
    isAdmin: false,
    dirtyLocal: false,
  };

  const state = {
    dataset: null,
    aggResult: null,
    activeView: 'overview',
    annualLabelMode: 'latest',
    filters: {
      dia: '',
      mes: '',
      uf: '',
      rep: '',
    },
    busy: false,
    syncing: false,
    publishing: false,
  };

  let toastTimer = null;

  function el(id) {
    return document.getElementById(id);
  }

  // ---------------- Notificação Toast ----------------
  function showToast(type, message, durationMs) {
    const node = el('cloudToast');
    if (!node) return;
    if (toastTimer) {
      clearTimeout(toastTimer);
      toastTimer = null;
    }
    node.className = `cloud-toast ${type || ''}`.trim();
    node.textContent = message;
    node.hidden = false;
    if (durationMs !== 0) {
      toastTimer = setTimeout(() => {
        node.hidden = true;
      }, durationMs || 4500);
    }
  }

  // ---------------- Tema ----------------
  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    const isDark = theme === 'dark';
    el('iconSun').hidden = isDark;
    el('iconMoon').hidden = !isDark;
    el('themeLabel').textContent = isDark ? 'Claro' : 'Escuro';
    storage.saveTheme(theme);
    if (state.aggResult && session.authenticated) {
      charts.renderAll(state.aggResult, handleChartMonthClick, handleDrillOpen, state.activeView, state.annualLabelMode);
    }
  }

  function toggleTheme() {
    const current = document.documentElement.getAttribute('data-theme') || 'light';
    applyTheme(current === 'dark' ? 'light' : 'dark');
  }

  // ---------------- Estado de Perfil (Admin vs Somente Leitura) ----------------
  function updateRoleUI() {
    session.isAdmin = session.authenticated && cloud.isAdminEnabled();
    document.body.classList.toggle('is-admin', session.isAdmin);
    el('viewerNameText').textContent = session.viewerName || '—';
    el('roleBadge').textContent = session.isAdmin ? 'Administrador' : 'Somente leitura';
    el('btnOpenAdminModal').textContent = session.isAdmin ? 'Config. Admin' : 'Modo Admin';

    const canPublish = Boolean(session.isAdmin && state.dataset && !state.dataset.isDemo && session.dirtyLocal);
    el('btnPublishCloud').hidden = !canPublish;
    const canPublishFromModal = Boolean(session.isAdmin && state.dataset && !state.dataset.isDemo);
    el('btnPublishFromModal').hidden = !canPublishFromModal;
  }

  // ---------------- Tela de Acesso (Auth Gate) ----------------
  function setAuthError(msg) {
    const box = el('authError');
    if (!msg) {
      box.hidden = true;
      box.textContent = '';
      return;
    }
    box.textContent = msg;
    box.hidden = false;
  }

  function showAuthGate() {
    el('appShell').hidden = true;
    el('authGate').hidden = false;
    el('authPassword').value = '';
    setAuthError('');
    setTimeout(() => {
      if (!el('authName').value) el('authName').focus();
      else el('authPassword').focus();
    }, 50);
  }

  async function handleAuthSubmit(e) {
    e.preventDefault();
    if (!security.isWebCryptoAvailable()) {
      setAuthError('Seu navegador não oferece suporte à criptografia (Web Crypto API). Use HTTPS ou localhost.');
      return;
    }

    const lockMs = security.getLockoutRemainingMs();
    if (lockMs > 0) {
      const secs = Math.ceil(lockMs / 1000);
      setAuthError(`Muitas tentativas incorretas. Aguarde ${secs}s para tentar novamente.`);
      return;
    }

    const nameCheck = security.validateViewerName(el('authName').value);
    if (!nameCheck.ok) {
      setAuthError(nameCheck.error);
      el('authName').focus();
      return;
    }

    const pwdCheck = security.validatePasswordInput(el('authPassword').value);
    if (!pwdCheck.ok) {
      setAuthError(pwdCheck.error);
      el('authPassword').value = '';
      el('authPassword').focus();
      return;
    }

    const btn = el('btnAuthSubmit');
    btn.disabled = true;
    btn.textContent = 'Verificando...';
    setAuthError('');

    try {
      const valid = await security.verifyAccessPassword(pwdCheck.value);
      if (!valid) {
        const res = security.recordFailedAttempt();
        el('authPassword').value = '';
        if (res.locked) {
          setAuthError(`Acesso bloqueado temporariamente por ${Math.ceil(res.remainingMs / 1000)}s após várias tentativas.`);
        } else {
          setAuthError(`Senha incorreta. Tentativas restantes: ${res.attemptsLeft}.`);
        }
        el('authPassword').focus();
        return;
      }

      security.resetFailedAttempts();
      session.authenticated = true;
      session.viewerName = nameCheck.value;
      session.passphrase = pwdCheck.value;
      session.dirtyLocal = false;

      el('authPassword').value = '';
      el('authGate').hidden = true;
      el('appShell').hidden = false;
      updateRoleUI();

      await syncFromCloud(true);
    } catch (err) {
      setAuthError(err && err.message ? err.message : 'Erro ao validar acesso.');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Entrar no Painel';
    }
  }

  function logout() {
    session.authenticated = false;
    session.viewerName = '';
    session.passphrase = '';
    session.isAdmin = false;
    session.dirtyLocal = false;
    state.dataset = null;
    state.aggResult = null;
    charts.destroyAll();
    document.body.classList.remove('is-admin', 'tv-mode', 'sidebar-open');
    el('uploadModal').hidden = true;
    el('adminModal').hidden = true;
    el('drillModal').hidden = true;
    el('cloudToast').hidden = true;
    el('emptyCloudState').hidden = true;
    clearDashboardValues();
    showAuthGate();
  }

  // ---------------- Sincronização com a Nuvem (GitHub) ----------------
  function setEmptyCloudVisible(visible) {
    el('emptyCloudState').hidden = !visible;
    Object.keys(VIEW_IDS).forEach((k) => {
      const node = el(VIEW_IDS[k]);
      if (!node) return;
      node.hidden = visible || k !== state.activeView;
    });
  }

  async function syncFromCloud(isInitialBoot) {
    if (!session.authenticated || state.syncing) return;
    state.syncing = true;
    const syncBtn = el('btnSyncCloud');
    syncBtn.classList.add('is-loading');

    try {
      const res = await cloud.fetchCloudEnvelope();
      if (res.exists && res.envelope) {
        const dataset = await security.decryptDataset(res.envelope, session.passphrase);
        dataset.isCloud = true;
        dataset.isDemo = false;
        dataset.publishedBy = res.envelope.meta ? res.envelope.meta.publishedBy : '';
        dataset.publishedAt = res.envelope.meta ? res.envelope.meta.publishedAt : dataset.updatedAt;
        if (res.envelope.meta && res.envelope.meta.publishedAt) {
          dataset.updatedAt = res.envelope.meta.publishedAt;
        }

        state.dataset = dataset;
        session.dirtyLocal = false;
        await storage.saveDataset(dataset);
        setEmptyCloudVisible(false);
        renderDashboard();
        updateRoleUI();
        if (!isInitialBoot) {
          showToast('ok', 'Dados atualizados a partir da nuvem.');
        }
        return;
      }

      // Não existe arquivo publicado na nuvem ainda
      const cached = await storage.loadDataset();
      if (cached && cached.annual10RA && session.isAdmin) {
        state.dataset = cached;
        session.dirtyLocal = !cached.isDemo;
        setEmptyCloudVisible(false);
        renderDashboard();
        updateRoleUI();
        showToast('warn', 'Nenhuma publicação encontrada na nuvem ainda. Mostrando seu cache local.', 6000);
        return;
      }

      state.dataset = null;
      state.aggResult = null;
      charts.destroyAll();
      setEmptyCloudVisible(true);
      updateRoleUI();
      if (session.isAdmin && isInitialBoot) {
        openUploadModal();
      } else if (res.networkError) {
        showToast('warn', 'Não foi possível conectar ao GitHub para buscar os dados.', 5500);
      }
    } catch (err) {
      showToast('error', err && err.message ? err.message : 'Erro ao carregar dados da nuvem.', 6500);
      if (!state.dataset) setEmptyCloudVisible(true);
    } finally {
      state.syncing = false;
      syncBtn.classList.remove('is-loading');
    }
  }

  async function publishToCloud() {
    if (!session.isAdmin) {
      openAdminModal();
      return;
    }
    if (!state.dataset) {
      showToast('warn', 'Importe uma planilha real antes de publicar na nuvem.');
      return;
    }
    if (state.dataset.isDemo) {
      showToast('warn', 'Dados de demonstração não podem ser publicados na nuvem. Importe a planilha real.');
      return;
    }
    if (state.publishing) return;

    state.publishing = true;
    const btnTop = el('btnPublishCloud');
    const btnModal = el('btnPublishFromModal');
    btnTop.disabled = true;
    btnModal.disabled = true;
    btnModal.textContent = 'Criptografando e enviando...';
    showToast('', 'Criptografando (AES-256-GCM) e publicando na nuvem...', 0);

    try {
      const envelope = await security.encryptDataset(state.dataset, session.passphrase, {
        publishedBy: session.viewerName,
        sourceName: state.dataset.sourceName,
      });

      const pub = await cloud.publishCloudEnvelope(
        envelope,
        `chore: atualiza faturamento (${utils.fmtDateTimeBR(new Date())} por ${session.viewerName})`
      );

      state.dataset.isCloud = true;
      state.dataset.publishedBy = session.viewerName;
      state.dataset.publishedAt = pub.publishedAt;
      state.dataset.updatedAt = pub.publishedAt;
      session.dirtyLocal = false;
      await storage.saveDataset(state.dataset);

      renderDashboard();
      updateRoleUI();

      const kb = Math.round((pub.sizeBytes || 0) / 1024);
      showToast('ok', `Publicado na nuvem (${kb} KB criptografados)! Outros dispositivos já podem ver ao clicar em Atualizar.`, 6500);
      el('uploadModal').hidden = true;
    } catch (err) {
      showToast('error', err && err.message ? err.message : 'Falha ao publicar na nuvem.', 7000);
    } finally {
      state.publishing = false;
      btnTop.disabled = false;
      btnModal.disabled = false;
      btnModal.textContent = 'Publicar na Nuvem';
    }
  }

  // ---------------- Modal de Configuração Admin ----------------
  function openAdminModal() {
    const cfg = cloud.getAdminConfig();
    el('adminOwner').value = cfg.owner;
    el('adminRepo').value = cfg.repo;
    el('adminBranch').value = cfg.branch;
    el('adminToken').value = cfg.token ? '' : '';
    el('adminToken').placeholder = cfg.token ? 'Token configurado (digite novo para substituir)' : 'github_pat_...';
    el('btnDisableAdmin').hidden = !cloud.isAdminEnabled();
    el('adminFeedback').hidden = true;
    el('adminModal').hidden = false;
  }

  function closeAdminModal() {
    el('adminModal').hidden = true;
  }

  async function saveAdminSettings() {
    const feedback = el('adminFeedback');
    const current = cloud.getAdminConfig();
    const next = {
      owner: el('adminOwner').value.trim(),
      repo: el('adminRepo').value.trim(),
      branch: el('adminBranch').value.trim() || 'main',
      token: el('adminToken').value.trim() || current.token,
    };

    const btn = el('btnSaveAdmin');
    btn.disabled = true;
    btn.textContent = 'Validando...';
    feedback.hidden = true;

    try {
      const check = await cloud.validateGitHubToken(next);
      if (!check.ok) {
        feedback.className = 'feedback-box error';
        feedback.textContent = check.error;
        feedback.hidden = false;
        return;
      }

      cloud.saveAdminConfig(next);
      updateRoleUI();
      feedback.className = 'feedback-box ok';
      feedback.textContent = `Modo Admin ativado para ${check.repoFullName}.`;
      feedback.hidden = false;
      el('btnDisableAdmin').hidden = false;
      el('adminToken').value = '';
      showToast('ok', `Modo Administrador ativado (${check.repoFullName}).`);

      setTimeout(() => {
        closeAdminModal();
        if (!state.dataset) openUploadModal();
      }, 650);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Validar e Ativar Admin';
    }
  }

  function disableAdminSettings() {
    cloud.clearAdminConfig();
    updateRoleUI();
    closeAdminModal();
    showToast('', 'Modo Administrador desativado neste navegador. Voltando para somente leitura.');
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

    if (el('emptyCloudState').hidden) {
      Object.keys(VIEW_IDS).forEach((k) => {
        const node = el(VIEW_IDS[k]);
        if (node) node.hidden = k !== viewName;
      });
    }

    el('viewTitle').textContent = VIEW_TITLES[viewName] || 'Análise de Faturamento';

    document.querySelectorAll('.nav-item[data-view]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.view === viewName);
    });

    document.body.classList.remove('sidebar-open');
    el('sidebarBackdrop').hidden = true;

    if (state.aggResult && el('emptyCloudState').hidden) {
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
    box.innerHTML = recent.map((y, idx) => {
      const val = (annualTotals[y] && annualTotals[y][field]) || 0;
      const isLast = idx === recent.length - 1;
      return `<span class="yr-chip ${isLast ? 'cur' : ''}">${utils.escapeHtml(y)}: ${utils.escapeHtml(fmtFn(val))}</span>`;
    }).join('');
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

  function clearDashboardValues() {
    el('sourceBadge').textContent = 'Aguardando';
    el('sourceBadge').classList.remove('is-demo', 'is-live');
    el('lastUpdatedText').textContent = '—';
    el('cloudMetaText').textContent = '';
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
    el('cloudMetaText').textContent = state.dataset.isCloud
      ? (state.dataset.publishedBy ? `Nuvem · por ${state.dataset.publishedBy}` : 'Sincronizado da nuvem')
      : (session.dirtyLocal ? 'Alterações locais não publicadas' : '');

    el('currentSourceInfo').textContent = state.dataset.isDemo
      ? 'Demonstração ativa'
      : `Ativo: ${state.dataset.sourceName}`;

    el('precisionNote').textContent = state.dataset.isDemo
      ? 'Modo Demonstração ativo (dados fictícios · não publicado).'
      : state.dataset.isCloud
        ? `Dados da nuvem (criptografados) · ${state.dataset.sourceName}`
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

    renderAnnualSummaryChips('compFinSummary', agg.charts.years, agg.charts.annualTotals, 'fin', (v) => utils.fmtCompactCurrency(v) || 'R$ 0');
    renderAnnualSummaryChips('compPecasSummary', agg.charts.years, agg.charts.annualTotals, 'pecas', (v) => utils.fmtCompactPieces(v) || '0');

    el('navCount37').textContent = utils.fmtInt(k.picking);
    el('navCount46').textContent = utils.fmtInt(k.conferencia);
    el('navCount18').textContent = utils.fmtInt(k.aguardFat);
    el('navCountShip').textContent = utils.fmtInt(k.pecasEmb);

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

  // ---------------- Upload Modal (Somente Admin) ----------------
  function openUploadModal() {
    if (!session.isAdmin) {
      showToast('warn', 'Apenas o administrador pode importar ou atualizar planilhas.');
      return;
    }
    el('uploadFeedback').hidden = true;
    el('uploadProgressBox').hidden = true;
    updateRoleUI();
    el('uploadModal').hidden = false;
  }

  function closeUploadModal() {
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
    if (!session.isAdmin || state.busy || !fileList || fileList.length === 0) return;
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

      dataset.isCloud = false;
      state.dataset = dataset;
      session.dirtyLocal = true;
      state.filters = { dia: '', mes: '', uf: '', rep: '' };
      await storage.saveDataset(dataset);
      setEmptyCloudVisible(false);
      renderDashboard();
      updateRoleUI();

      const skippedMsg = sheetsSkipped && sheetsSkipped.length > 0
        ? ` (ignorada aba redundante: ${sheetsSkipped.join(', ')})`
        : '';
      showFeedback('ok', `Base carregada: ${sheetsLoaded.join(', ')}${skippedMsg}. Confira os valores e clique em "Publicar na Nuvem".`);
    } catch (err) {
      showFeedback('error', err && err.message ? err.message : 'Erro ao processar arquivo.');
      el('uploadProgressBox').hidden = true;
    } finally {
      state.busy = false;
      el('fileInput').value = '';
    }
  }

  async function loadDemo() {
    if (!session.isAdmin) return;
    state.dataset = demoData.buildDemoDataset();
    state.dataset.isCloud = false;
    session.dirtyLocal = false;
    state.filters = { dia: '', mes: '', uf: '', rep: '' };
    await storage.saveDataset(state.dataset);
    setEmptyCloudVisible(false);
    renderDashboard();
    updateRoleUI();
    el('uploadModal').hidden = true;
  }

  async function clearCache() {
    if (!session.isAdmin) return;
    await storage.clearDataset();
    state.dataset = null;
    state.aggResult = null;
    session.dirtyLocal = false;
    state.filters = { dia: '', mes: '', uf: '', rep: '' };
    charts.destroyAll();
    clearDashboardValues();
    setEmptyCloudVisible(true);
    updateRoleUI();
    openUploadModal();
  }

  // ---------------- Eventos ----------------
  function bindEvents() {
    // Login / Auth Gate
    el('authForm').addEventListener('submit', handleAuthSubmit);
    el('btnTogglePwd').addEventListener('click', () => {
      const inp = el('authPassword');
      const showing = inp.type === 'text';
      inp.type = showing ? 'password' : 'text';
      el('togglePwdLabel').textContent = showing ? 'Ver' : 'Ocultar';
    });
    el('btnLogout').addEventListener('click', logout);

    // Nuvem & Admin
    el('btnSyncCloud').addEventListener('click', () => syncFromCloud(false));
    el('btnRetrySync').addEventListener('click', () => syncFromCloud(false));
    el('btnPublishCloud').addEventListener('click', publishToCloud);
    el('btnPublishFromModal').addEventListener('click', publishToCloud);
    el('btnOpenAdminModal').addEventListener('click', openAdminModal);
    el('btnCloseAdmin').addEventListener('click', closeAdminModal);
    el('adminModal').addEventListener('click', (e) => {
      if (e.target === el('adminModal')) closeAdminModal();
    });
    el('btnSaveAdmin').addEventListener('click', saveAdminSettings);
    el('btnDisableAdmin').addEventListener('click', disableAdminSettings);

    // Tema, TV, Exportação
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
        else if (!el('adminModal').hidden) closeAdminModal();
        else if (!el('uploadModal').hidden) closeUploadModal();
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

    // Upload modal (Admin)
    el('btnOpenUpload').addEventListener('click', openUploadModal);
    el('btnCloseUpload').addEventListener('click', closeUploadModal);
    el('uploadModal').addEventListener('click', (e) => {
      if (e.target === el('uploadModal')) closeUploadModal();
    });
    el('btnLoadDemo').addEventListener('click', loadDemo);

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

    // Drag-and-drop global — bloqueado para visitantes (somente Admin autenticado)
    let dragCounter = 0;
    const overlay = el('globalDropOverlay');
    window.addEventListener('dragenter', (e) => {
      if (!session.isAdmin) return;
      if (!e.dataTransfer || !Array.from(e.dataTransfer.types || []).includes('Files')) return;
      e.preventDefault();
      dragCounter++;
      overlay.hidden = false;
    });
    window.addEventListener('dragover', (e) => {
      if (!session.isAdmin) return;
      if (!e.dataTransfer || !Array.from(e.dataTransfer.types || []).includes('Files')) return;
      e.preventDefault();
    });
    window.addEventListener('dragleave', () => {
      if (!session.isAdmin) return;
      dragCounter = Math.max(0, dragCounter - 1);
      if (dragCounter === 0) overlay.hidden = true;
    });
    window.addEventListener('drop', (e) => {
      if (!session.isAdmin) return;
      if (!e.dataTransfer || !e.dataTransfer.files || e.dataTransfer.files.length === 0) return;
      e.preventDefault();
      dragCounter = 0;
      overlay.hidden = true;
      handleFiles(e.dataTransfer.files);
    });

    // Botões de drill-down estáticos
    document.querySelectorAll('[data-drill]').forEach((card) => {
      card.addEventListener('click', () => handleDrillOpen(card.dataset.drill));
    });

    tables.bindControls(() => {
      if (state.aggResult) renderActiveView(state.aggResult);
    });
  }

  // ---------------- Boot ----------------
  function init() {
    applyTheme(storage.loadTheme());
    modal.init();
    bindEvents();
    showAuthGate();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
