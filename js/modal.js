(function () {
  'use strict';

  const { fmtInt, fmtCurrency, fmtDateBR, downloadCsv, escapeHtml } = window.FatApp.utils;

  const state = {
    type: null,       // '271I' | '271K'
    statusCode: null, // '37' | '46' | '18'
    viewMode: 'pedido', // 'pedido' | 'item' (somente 271I)
    rawRows: [],
    search: '',
    sortKey: null,
    sortDir: 'desc',
    activeUf: '',
    activeRep: '',
    title: '',
    subtitle: '',
    columns: [],
    currentRows: [],
  };

  function el(id) {
    return document.getElementById(id);
  }

  function groupByPedido(rows, statusCode) {
    const map = new Map();
    rows.forEach((r) => {
      const key = r.pedido || r.reserva || '(sem nº)';
      let acc = map.get(key);
      if (!acc) {
        acc = {
          pedido: r.pedido || '—',
          reserva: r.reserva || '—',
          cliente: r.cliente || '—',
          cidade: r.cidade || '—',
          rep: r.rep || '—',
          itens: 0,
          qtdeRes: 0,
          qtdeB: 0,
          qtdeAlvo: 0,
          valor: 0,
          entrega: r.entrega || '',
        };
        map.set(key, acc);
      }
      acc.itens += 1;
      acc.qtdeRes += r.qtdeRes || 0;
      acc.qtdeB += r.qtdeB || 0;
      acc.qtdeAlvo += statusCode === '18' ? (r.qtdeB || 0) : (r.qtdeRes || 0);
      acc.valor += r.valor || 0;
      if (r.entrega && (!acc.entrega || r.entrega < acc.entrega)) acc.entrega = r.entrega;
    });
    return Array.from(map.values());
  }

  function getColumns() {
    if (state.type === '271K') {
      return [
        { key: 'embarque', label: 'Embarque' },
        { key: 'transportadora', label: 'Transportadora' },
        { key: 'dataCadastro', label: 'Data', fmt: (v) => fmtDateBR(v) },
        { key: 'situacao', label: 'Situação' },
        { key: 'notas', label: 'Notas', num: true, fmt: (v) => fmtInt(v) },
        { key: 'volumes', label: 'Volumes', num: true, fmt: (v) => fmtInt(v) },
        { key: 'pecas', label: 'Peças', num: true, fmt: (v) => fmtInt(v) },
        { key: 'valor', label: 'Valor', num: true, fmt: (v) => fmtCurrency(v) },
        { key: 'formaColeta', label: 'Coleta' },
      ];
    }

    // 271I
    const isCode18 = state.statusCode === '18';
    const qtyLabel = isCode18 ? 'Qtde B' : 'Qtde Reserva';

    if (state.viewMode === 'pedido') {
      return [
        { key: 'pedido', label: 'Pedido' },
        { key: 'cliente', label: 'Cliente' },
        { key: 'cidade', label: 'Cidade' },
        { key: 'rep', label: 'Representante' },
        { key: 'itens', label: 'Itens', num: true, fmt: (v) => fmtInt(v) },
        { key: 'qtdeAlvo', label: qtyLabel, num: true, fmt: (v) => fmtInt(v) },
        { key: 'valor', label: 'Valor Res.', num: true, fmt: (v) => fmtCurrency(v) },
        { key: 'entrega', label: 'Entrega', fmt: (v) => fmtDateBR(v) },
      ];
    }

    return [
      { key: 'pedido', label: 'Pedido' },
      { key: 'reserva', label: 'Reserva' },
      { key: 'cliente', label: 'Cliente' },
      { key: 'produto', label: 'Produto' },
      { key: 'cor', label: 'Cor' },
      { key: 'tam', label: 'Tam.' },
      { key: 'rep', label: 'Representante' },
      {
        key: isCode18 ? 'qtdeB' : 'qtdeRes',
        label: qtyLabel,
        num: true,
        fmt: (v) => fmtInt(v),
      },
      { key: 'valor', label: 'Valor', num: true, fmt: (v) => fmtCurrency(v) },
    ];
  }

  function renderSummary(rows) {
    const box = el('drillSummary');
    if (state.type === '271K') {
      const totNotas = rows.reduce((s, r) => s + (r.notas || 0), 0);
      const totVol = rows.reduce((s, r) => s + (r.volumes || 0), 0);
      const totPecas = rows.reduce((s, r) => s + (r.pecas || 0), 0);
      const totVal = rows.reduce((s, r) => s + (r.valor || 0), 0);
      box.innerHTML = `
        <div class="summary-pill"><span>Embarques</span><strong>${fmtInt(rows.length)}</strong></div>
        <div class="summary-pill"><span>Notas</span><strong>${fmtInt(totNotas)}</strong></div>
        <div class="summary-pill"><span>Volumes</span><strong>${fmtInt(totVol)}</strong></div>
        <div class="summary-pill"><span>Peças</span><strong>${fmtInt(totPecas)}</strong></div>
        <div class="summary-pill"><span>Valor Total</span><strong>${fmtCurrency(totVal)}</strong></div>
      `;
      return;
    }

    const isCode18 = state.statusCode === '18';
    const qtyField = state.viewMode === 'pedido' ? 'qtdeAlvo' : (isCode18 ? 'qtdeB' : 'qtdeRes');
    const totQty = rows.reduce((s, r) => s + (r[qtyField] || 0), 0);
    const totVal = rows.reduce((s, r) => s + (r.valor || 0), 0);
    const uniquePedidos = new Set(rows.map((r) => r.pedido)).size;

    box.innerHTML = `
      <div class="summary-pill"><span>Pedidos</span><strong>${fmtInt(uniquePedidos)}</strong></div>
      <div class="summary-pill"><span>${isCode18 ? 'Total Qtde B' : 'Total Qtde Reserva'}</span><strong>${fmtInt(totQty)}</strong></div>
      <div class="summary-pill"><span>Valor Estimado</span><strong>${fmtCurrency(totVal)}</strong></div>
      <div class="summary-pill"><span>Linhas exibidas</span><strong>${fmtInt(rows.length)}</strong></div>
    `;
  }

  function renderTable() {
    const columns = getColumns();
    state.columns = columns;

    let baseRows = state.type === '271I' && state.viewMode === 'pedido'
      ? groupByPedido(state.rawRows, state.statusCode)
      : state.rawRows.slice();

    // Busca textual
    const q = state.search.trim().toLowerCase();
    if (q) {
      baseRows = baseRows.filter((row) =>
        columns.some((c) => String(row[c.key] ?? '').toLowerCase().includes(q))
      );
    }

    // Ordenação
    if (!state.sortKey) {
      state.sortKey = state.type === '271K'
        ? 'valor'
        : (state.viewMode === 'pedido' ? 'qtdeAlvo' : (state.statusCode === '18' ? 'qtdeB' : 'qtdeRes'));
      state.sortDir = 'desc';
    }

    const sortCol = columns.find((c) => c.key === state.sortKey);
    if (sortCol) {
      const dir = state.sortDir === 'asc' ? 1 : -1;
      baseRows.sort((a, b) => {
        const av = a[sortCol.key];
        const bv = b[sortCol.key];
        if (sortCol.num) return ((Number(av) || 0) - (Number(bv) || 0)) * dir;
        return String(av ?? '').localeCompare(String(bv ?? ''), 'pt-BR') * dir;
      });
    }

    state.currentRows = baseRows;
    renderSummary(baseRows);

    // Cabeçalho
    const thead = el('drillThead');
    thead.innerHTML = '<tr>' + columns.map((c) => {
      const isSorted = c.key === state.sortKey;
      const arrow = isSorted ? (state.sortDir === 'asc' ? '▲' : '▼') : '↕';
      const cls = [c.num ? 'num' : '', isSorted ? 'sorted' : ''].filter(Boolean).join(' ');
      return `<th class="${cls}" data-key="${escapeHtml(c.key)}">${escapeHtml(c.label)}<span class="sort-arrow">${arrow}</span></th>`;
    }).join('') + '</tr>';

    // Corpo (limita render DOM a 500 linhas para fluidez; CSV exporta tudo)
    const tbody = el('drillTbody');
    if (baseRows.length === 0) {
      tbody.innerHTML = `<tr class="empty-row"><td colspan="${columns.length}">Nenhum registro encontrado com o filtro atual.</td></tr>`;
    } else {
      const limit = 500;
      const slice = baseRows.slice(0, limit);
      tbody.innerHTML = slice.map((row) =>
        '<tr>' + columns.map((c) => {
          const val = c.fmt ? c.fmt(row[c.key]) : (row[c.key] ?? '—');
          const safe = escapeHtml(val === '' ? '—' : val);
          return `<td class="${c.num ? 'num' : ''}" title="${safe}">${safe}</td>`;
        }).join('') + '</tr>'
      ).join('');
    }

    const countEl = el('drillCountText');
    countEl.textContent = baseRows.length > 500
      ? `Exibindo 500 de ${fmtInt(baseRows.length)} registros (CSV exporta todos)`
      : `${fmtInt(baseRows.length)} registro(s)`;
  }

  function openDrill(target, aggResult) {
    if (!aggResult) return;
    const modal = el('drillModal');
    const titleEl = el('drillModalTitle');
    const subtitleEl = el('drillModalSubtitle');
    const toggleEl = el('drillViewToggle');
    const noticeEl = el('drillNotice');

    state.search = '';
    el('drillSearch').value = '';
    state.sortKey = null;
    state.sortDir = 'desc';
    state.activeUf = aggResult.active.uf;
    state.activeRep = aggResult.active.rep;

    if (target === '271K') {
      state.type = '271K';
      state.statusCode = null;
      state.rawRows = aggResult.drill['271K'] || [];
      titleEl.textContent = 'Embarques do Dia (271K)';
      subtitleEl.textContent = 'Resumo por transportadora e embarque';
      toggleEl.hidden = true;

      if (state.activeUf || state.activeRep) {
        noticeEl.hidden = false;
        noticeEl.textContent = 'Aviso: a aba 271K não possui colunas de UF ou representante — exibindo todos os embarques do dia.';
      } else {
        noticeEl.hidden = true;
      }
    } else {
      const code = target.split(':')[1];
      const names = {
        '37': 'Aguardando Picking (271I · Código 37)',
        '46': 'Aguardando Conferência (271I · Código 46)',
        '18': 'Aguardando Faturamento (271I · Código 18)',
      };
      const subs = {
        '37': 'Pré-faturamentos aguardando impressão — indicador soma Qtde_Reserva',
        '46': 'Pedidos impressos aguardando expedição — indicador soma Qtde_Reserva',
        '18': 'Pendente para faturamento — indicador soma Qtde_B',
      };
      state.type = '271I';
      state.statusCode = code;
      state.viewMode = 'pedido';
      state.rawRows = (aggResult.drill['271I'] && aggResult.drill['271I'][code]) || [];
      titleEl.textContent = names[code] || `Detalhamento 271I (${code})`;
      subtitleEl.textContent = subs[code] || '';
      toggleEl.hidden = false;
      toggleEl.querySelectorAll('button').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.mode === state.viewMode);
      });

      if (state.activeUf) {
        noticeEl.hidden = false;
        noticeEl.textContent = `Aviso: a aba 271I não possui coluna de UF (apenas Cidade), então o filtro de UF "${state.activeUf}" não é aplicado aqui.`;
      } else {
        noticeEl.hidden = true;
      }
    }

    renderTable();
    modal.hidden = false;
    el('drillSearch').focus();
  }

  function closeDrill() {
    el('drillModal').hidden = true;
  }

  function init() {
    const modal = el('drillModal');
    el('btnCloseDrill').addEventListener('click', closeDrill);
    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeDrill();
    });

    el('drillSearch').addEventListener('input', (e) => {
      state.search = e.target.value;
      renderTable();
    });

    el('drillViewToggle').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-mode]');
      if (!btn) return;
      state.viewMode = btn.dataset.mode;
      state.sortKey = null;
      el('drillViewToggle').querySelectorAll('button').forEach((b) => {
        b.classList.toggle('active', b === btn);
      });
      renderTable();
    });

    el('drillThead').addEventListener('click', (e) => {
      const th = e.target.closest('th[data-key]');
      if (!th) return;
      const key = th.dataset.key;
      if (state.sortKey === key) {
        state.sortDir = state.sortDir === 'asc' ? 'desc' : 'asc';
      } else {
        state.sortKey = key;
        const col = state.columns.find((c) => c.key === key);
        state.sortDir = col && col.num ? 'desc' : 'asc';
      }
      renderTable();
    });

    el('btnExportCsv').addEventListener('click', () => {
      if (!state.currentRows || state.currentRows.length === 0) return;
      const stamp = new Date().toISOString().slice(0, 10);
      const name = state.type === '271K'
        ? `embarques-271k-${stamp}.csv`
        : `fila-271i-cod${state.statusCode}-${state.viewMode}-${stamp}.csv`;
      downloadCsv(name, state.columns, state.currentRows);
    });
  }

  window.FatApp = window.FatApp || {};
  window.FatApp.modal = { init, openDrill, closeDrill };
})();
