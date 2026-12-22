(function () {
  'use strict';

  const {
    fmtInt,
    fmtCurrency,
    fmtTicket,
    fmtDateBR,
    fmtYearMonthBR,
    escapeHtml,
  } = window.FatApp.utils;

  const state = {
    tab: 'colecao', // 'colecao' | 'queue' | 'shipping'
    search: '',
    page: 1,
    pageSize: 10,
    qStatus: 'all',
    qSearch: '',
    shipSearch: '',
  };

  function el(id) {
    return document.getElementById(id);
  }

  function pct(part, total) {
    if (!total || total <= 0) return '0,00%';
    return ((part / total) * 100).toFixed(2).replace('.', ',') + '%';
  }

  function pctBarCell(part, total, isTeal) {
    const ratio = total > 0 ? Math.max(0, Math.min(100, (part / total) * 100)) : 0;
    const text = ratio.toFixed(1).replace('.', ',') + '%';
    return `<div class="pct-bar-cell">
      <div class="pct-track" aria-hidden="true"><div class="pct-fill ${isTeal ? 'teal' : ''}" style="width: ${ratio.toFixed(1)}%;"></div></div>
      <span>${text}</span>
    </div>`;
  }

  function statusTag(code) {
    const cls = code === '18' ? 's18' : (code === '46' ? 's46' : '');
    const label = code === '37' ? '37 · Picking' : (code === '46' ? '46 · Conf.' : (code === '18' ? '18 · Fat.' : code));
    return `<span class="status-tag ${cls}">${escapeHtml(label)}</span>`;
  }

  function getActiveRows(agg) {
    if (state.tab === 'colecao') {
      const list = (agg.charts.colMonthly || []).slice().reverse();
      const totVal = list.reduce((s, m) => s + m.val, 0);
      const totPec = list.reduce((s, m) => s + m.pecas, 0);
      return {
        meta: '% de participação na coleção',
        columns: [
          { label: 'Mês', cls: '' },
          { label: 'Financeiro (R$)', cls: 'num' },
          { label: '% Fin.', cls: 'num' },
          { label: 'Peças', cls: 'num' },
          { label: '% Peças', cls: 'num' },
          { label: 'Ticket Médio', cls: 'num' },
        ],
        rows: list.map((m) => ({
          search: `${fmtYearMonthBR(m.ym)} ${m.ym}`,
          cells: [
            { html: escapeHtml(fmtYearMonthBR(m.ym)) },
            { html: escapeHtml(fmtCurrency(m.val)), cls: 'num' },
            { html: pctBarCell(m.val, totVal, false), cls: 'num pct-muted' },
            { html: escapeHtml(fmtInt(m.pecas)), cls: 'num' },
            { html: pctBarCell(m.pecas, totPec, true), cls: 'num pct-muted' },
            { html: escapeHtml(fmtTicket(m.pecas > 0 ? m.val / m.pecas : 0)), cls: 'num' },
          ],
        })),
        tfoot: list.length > 0 ? `
          <tr>
            <td>Total (${list.length} meses)</td>
            <td class="num">${escapeHtml(fmtCurrency(totVal))}</td>
            <td class="num">100,0%</td>
            <td class="num">${escapeHtml(fmtInt(totPec))}</td>
            <td class="num">100,0%</td>
            <td class="num">${escapeHtml(fmtTicket(totPec > 0 ? totVal / totPec : 0))}</td>
          </tr>` : '',
      };
    }

    if (state.tab === 'queue') {
      const q = agg.drill['271I'] || {};
      const all = [].concat(q['37'] || [], q['46'] || [], q['18'] || []);
      return {
        meta: 'Itens na fila 271I (37 · 46 · 18)',
        columns: [
          { label: 'Status', cls: '' },
          { label: 'Pedido', cls: '' },
          { label: 'Cliente', cls: '' },
          { label: 'Representante', cls: '' },
          { label: 'Qtde Res.', cls: 'num' },
          { label: 'Qtde B', cls: 'num' },
          { label: 'Valor Res.', cls: 'num' },
        ],
        rows: all.map((r) => ({
          search: `${r.status} ${r.pedido} ${r.cliente} ${r.rep} ${r.produto}`,
          cells: [
            { html: statusTag(r.status) },
            { html: escapeHtml(r.pedido || '—') },
            { html: escapeHtml(r.cliente || '—') },
            { html: escapeHtml(r.rep || '—') },
            { html: escapeHtml(fmtInt(r.qtdeRes)), cls: 'num' },
            { html: escapeHtml(fmtInt(r.qtdeB)), cls: 'num' },
            { html: escapeHtml(fmtCurrency(r.valor)), cls: 'num' },
          ],
        })),
        tfoot: '',
      };
    }

    // shipping (271K)
    const list = agg.drill['271K'] || [];
    const totNotas = list.reduce((s, r) => s + r.notas, 0);
    const totPec = list.reduce((s, r) => s + r.pecas, 0);
    const totVal = list.reduce((s, r) => s + r.valor, 0);
    return {
      meta: 'Embarques registrados na 271K',
      columns: [
        { label: 'Embarque', cls: '' },
        { label: 'Transportadora', cls: '' },
        { label: 'Data', cls: '' },
        { label: 'Notas', cls: 'num' },
        { label: 'Peças', cls: 'num' },
        { label: 'Valor', cls: 'num' },
        { label: '% Valor', cls: 'num' },
      ],
      rows: list.map((r) => ({
        search: `${r.embarque} ${r.transportadora} ${r.situacao}`,
        cells: [
          { html: escapeHtml(r.embarque || '—') },
          { html: escapeHtml(r.transportadora || '—') },
          { html: escapeHtml(fmtDateBR(r.dataCadastro)) },
          { html: escapeHtml(fmtInt(r.notas)), cls: 'num' },
          { html: escapeHtml(fmtInt(r.pecas)), cls: 'num' },
          { html: escapeHtml(fmtCurrency(r.valor)), cls: 'num' },
          { html: pctBarCell(r.valor, totVal, false), cls: 'num pct-muted' },
        ],
      })),
      tfoot: list.length > 0 ? `
        <tr>
          <td colspan="3">Total (${list.length} embarques)</td>
          <td class="num">${escapeHtml(fmtInt(totNotas))}</td>
          <td class="num">${escapeHtml(fmtInt(totPec))}</td>
          <td class="num">${escapeHtml(fmtCurrency(totVal))}</td>
          <td class="num">100,0%</td>
        </tr>` : '',
    };
  }

  function renderInlineTable(agg) {
    if (!agg) return;
    const spec = getActiveRows(agg);
    el('tableMetaText').textContent = spec.meta;

    const q = state.search.trim().toLowerCase();
    const filtered = q
      ? spec.rows.filter((r) => r.search.toLowerCase().includes(q))
      : spec.rows;

    const total = filtered.length;
    const maxPage = Math.max(1, Math.ceil(total / state.pageSize));
    if (state.page > maxPage) state.page = maxPage;

    const startIdx = (state.page - 1) * state.pageSize;
    const endIdx = Math.min(startIdx + state.pageSize, total);
    const slice = filtered.slice(startIdx, endIdx);

    el('inlineThead').innerHTML =
      '<tr>' + spec.columns.map((c) => `<th class="${c.cls}">${escapeHtml(c.label)}</th>`).join('') + '</tr>';

    if (slice.length === 0) {
      el('inlineTbody').innerHTML = `<tr class="empty-row"><td colspan="${spec.columns.length}">Nenhum registro encontrado.</td></tr>`;
    } else {
      el('inlineTbody').innerHTML = slice.map((r) =>
        '<tr>' + r.cells.map((c) => `<td class="${c.cls || ''}">${c.html}</td>`).join('') + '</tr>'
      ).join('');
    }

    const foot = el('inlineTfoot');
    if (foot) foot.innerHTML = q ? '' : (spec.tfoot || '');

    el('inlineCountText').textContent = `${fmtInt(total)} registro(s)`;
    el('inlineRangeText').textContent = total === 0 ? '0–0 de 0' : `${startIdx + 1}–${endIdx} de ${fmtInt(total)}`;
    el('btnPagePrev').disabled = state.page <= 1;
    el('btnPageNext').disabled = state.page >= maxPage;
  }

  function renderAnnualMatrix(agg) {
    const years = agg.charts.years || [];
    const totals = agg.charts.annualTotals || {};
    const months = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];

    let th = '<tr><th>Mês</th>';
    years.forEach((y) => { th += `<th class="num">Fin. ${escapeHtml(y)}</th>`; });
    if (years.length >= 2) {
      th += `<th class="num">Δ ${escapeHtml(years[years.length - 1])} vs ${escapeHtml(years[years.length - 2])}</th>`;
    }
    years.forEach((y) => { th += `<th class="num">Peças ${escapeHtml(y)}</th>`; });
    th += '</tr>';
    el('annualThead').innerHTML = th;

    el('annualTbody').innerHTML = months.map((mName, idx) => {
      let tr = `<tr><td>${mName}</td>`;
      years.forEach((y) => {
        const val = (agg.charts.compFin[y] && agg.charts.compFin[y][idx]) || 0;
        tr += `<td class="num">${val > 0 ? escapeHtml(fmtCurrency(val)) : '—'}</td>`;
      });
      if (years.length >= 2) {
        const yCur = years[years.length - 1];
        const yPrev = years[years.length - 2];
        const vCur = (agg.charts.compFin[yCur] && agg.charts.compFin[yCur][idx]) || 0;
        const vPrev = (agg.charts.compFin[yPrev] && agg.charts.compFin[yPrev][idx]) || 0;
        if (vPrev > 0 && vCur > 0) {
          const d = ((vCur - vPrev) / vPrev) * 100;
          tr += `<td class="num ${d >= 0 ? 'pct-pos' : 'pct-neg'}">${d >= 0 ? '+' : ''}${d.toFixed(1).replace('.', ',')}%</td>`;
        } else {
          tr += '<td class="num pct-muted">—</td>';
        }
      }
      years.forEach((y) => {
        const p = (agg.charts.compPecas[y] && agg.charts.compPecas[y][idx]) || 0;
        tr += `<td class="num">${p > 0 ? escapeHtml(fmtInt(p)) : '—'}</td>`;
      });
      tr += '</tr>';
      return tr;
    }).join('');

    const foot = el('annualTfoot');
    if (foot && years.length > 0) {
      let tf = '<tr><td>Total Anual</td>';
      years.forEach((y) => {
        tf += `<td class="num">${escapeHtml(fmtCurrency((totals[y] && totals[y].fin) || 0))}</td>`;
      });
      if (years.length >= 2) {
        const yoy = agg.charts.annualYoY;
        if (yoy && yoy.finPct !== null) {
          const cls = yoy.finPct >= 0 ? 'pct-pos' : 'pct-neg';
          tf += `<td class="num ${cls}">${yoy.finPct >= 0 ? '+' : ''}${yoy.finPct.toFixed(1).replace('.', ',')}%</td>`;
        } else {
          tf += '<td class="num">—</td>';
        }
      }
      years.forEach((y) => {
        tf += `<td class="num">${escapeHtml(fmtInt((totals[y] && totals[y].pecas) || 0))}</td>`;
      });
      tf += '</tr>';
      foot.innerHTML = tf;
    }
  }

  function renderCollectionTable(agg) {
    const list = agg.charts.colMonthly || [];
    const totVal = list.reduce((s, m) => s + m.val, 0);
    const totPec = list.reduce((s, m) => s + m.pecas, 0);

    el('colThead').innerHTML = `
      <tr>
        <th>Mês</th>
        <th class="num">Financeiro (R$)</th>
        <th class="num">% Fin.</th>
        <th class="num">Peças</th>
        <th class="num">% Peças</th>
        <th class="num">Ticket Médio</th>
      </tr>
    `;

    el('colTbody').innerHTML = list.map((m) => `
      <tr>
        <td>${escapeHtml(fmtYearMonthBR(m.ym))}</td>
        <td class="num">${escapeHtml(fmtCurrency(m.val))}</td>
        <td class="num pct-muted">${pctBarCell(m.val, totVal, false)}</td>
        <td class="num">${escapeHtml(fmtInt(m.pecas))}</td>
        <td class="num pct-muted">${pctBarCell(m.pecas, totPec, true)}</td>
        <td class="num">${escapeHtml(fmtTicket(m.pecas > 0 ? m.val / m.pecas : 0))}</td>
      </tr>
    `).join('') || '<tr class="empty-row"><td colspan="6">Nenhum registro de coleção carregado.</td></tr>';

    const foot = el('colTfoot');
    if (foot) {
      foot.innerHTML = list.length > 0 ? `
        <tr>
          <td>Total (${list.length} meses)</td>
          <td class="num">${escapeHtml(fmtCurrency(totVal))}</td>
          <td class="num">100,0%</td>
          <td class="num">${escapeHtml(fmtInt(totPec))}</td>
          <td class="num">100,0%</td>
          <td class="num">${escapeHtml(fmtTicket(totPec > 0 ? totVal / totPec : 0))}</td>
        </tr>` : '';
    }
  }

  function renderQueueViewTable(agg) {
    const q = agg.drill['271I'] || {};
    let all = state.qStatus === 'all'
      ? [].concat(q['37'] || [], q['46'] || [], q['18'] || [])
      : (q[state.qStatus] || []);

    const term = state.qSearch.trim().toLowerCase();
    if (term) {
      all = all.filter((r) =>
        `${r.pedido} ${r.cliente} ${r.cidade} ${r.rep} ${r.produto}`.toLowerCase().includes(term)
      );
    }

    el('queueThead').innerHTML = `
      <tr>
        <th>Status</th>
        <th>Pedido</th>
        <th>Reserva</th>
        <th>Cliente</th>
        <th>Produto</th>
        <th>Representante</th>
        <th class="num">Qtde Res.</th>
        <th class="num">Qtde B</th>
        <th class="num">Valor Res.</th>
      </tr>
    `;

    const slice = all.slice(0, 150);
    el('queueTbody').innerHTML = slice.map((r) => `
      <tr>
        <td>${statusTag(r.status)}</td>
        <td>${escapeHtml(r.pedido || '—')}</td>
        <td>${escapeHtml(r.reserva || '—')}</td>
        <td title="${escapeHtml(r.cliente)}">${escapeHtml(r.cliente || '—')}</td>
        <td title="${escapeHtml(r.produto)}">${escapeHtml(r.produto || '—')}</td>
        <td title="${escapeHtml(r.rep)}">${escapeHtml(r.rep || '—')}</td>
        <td class="num">${escapeHtml(fmtInt(r.qtdeRes))}</td>
        <td class="num">${escapeHtml(fmtInt(r.qtdeB))}</td>
        <td class="num">${escapeHtml(fmtCurrency(r.valor))}</td>
      </tr>
    `).join('') || '<tr class="empty-row"><td colspan="9">Nenhum item encontrado na fila 271I.</td></tr>';

    el('queueCountText').textContent = `${fmtInt(all.length)} registro(s)`;
  }

  function renderShippingViewTable(agg) {
    let list = (agg.drill['271K'] || []).slice();
    const term = state.shipSearch.trim().toLowerCase();
    if (term) {
      list = list.filter((r) => `${r.embarque} ${r.transportadora} ${r.situacao}`.toLowerCase().includes(term));
    }
    const totNotas = list.reduce((s, r) => s + r.notas, 0);
    const totVol = list.reduce((s, r) => s + r.volumes, 0);
    const totPec = list.reduce((s, r) => s + r.pecas, 0);
    const totVal = list.reduce((s, r) => s + r.valor, 0);

    el('shipThead').innerHTML = `
      <tr>
        <th>Embarque</th>
        <th>Transportadora</th>
        <th>Data</th>
        <th>Situação</th>
        <th class="num">Notas</th>
        <th class="num">Volumes</th>
        <th class="num">Peças</th>
        <th class="num">Valor</th>
        <th class="num">% Valor</th>
        <th>Coleta</th>
      </tr>
    `;

    el('shipTbody').innerHTML = list.map((r) => `
      <tr>
        <td>${escapeHtml(r.embarque || '—')}</td>
        <td>${escapeHtml(r.transportadora || '—')}</td>
        <td>${escapeHtml(fmtDateBR(r.dataCadastro))}</td>
        <td>${escapeHtml(r.situacao || '—')}</td>
        <td class="num">${escapeHtml(fmtInt(r.notas))}</td>
        <td class="num">${escapeHtml(fmtInt(r.volumes))}</td>
        <td class="num">${escapeHtml(fmtInt(r.pecas))}</td>
        <td class="num">${escapeHtml(fmtCurrency(r.valor))}</td>
        <td class="num pct-muted">${pctBarCell(r.valor, totVal, false)}</td>
        <td>${escapeHtml(r.formaColeta || '—')}</td>
      </tr>
    `).join('') || '<tr class="empty-row"><td colspan="10">Nenhum embarque encontrado na 271K.</td></tr>';

    const foot = el('shipTfoot');
    if (foot) {
      foot.innerHTML = list.length > 0 ? `
        <tr>
          <td colspan="4">Total (${list.length} embarques)</td>
          <td class="num">${escapeHtml(fmtInt(totNotas))}</td>
          <td class="num">${escapeHtml(fmtInt(totVol))}</td>
          <td class="num">${escapeHtml(fmtInt(totPec))}</td>
          <td class="num">${escapeHtml(fmtCurrency(totVal))}</td>
          <td class="num">100,0%</td>
          <td></td>
        </tr>` : '';
    }
  }

  function bindControls(onRefresh) {
    document.querySelectorAll('.ga-tab[data-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.tab = btn.dataset.tab;
        state.page = 1;
        document.querySelectorAll('.ga-tab[data-tab]').forEach((b) => {
          const active = b === btn;
          b.classList.toggle('active', active);
          b.setAttribute('aria-selected', String(active));
        });
        onRefresh();
      });
    });

    el('inlineTableSearch').addEventListener('input', (e) => {
      state.search = e.target.value;
      state.page = 1;
      onRefresh();
    });

    el('inlinePageSize').addEventListener('change', (e) => {
      state.pageSize = parseInt(e.target.value, 10) || 10;
      state.page = 1;
      onRefresh();
    });

    el('btnPagePrev').addEventListener('click', () => {
      if (state.page > 1) {
        state.page--;
        onRefresh();
      }
    });

    el('btnPageNext').addEventListener('click', () => {
      state.page++;
      onRefresh();
    });

    el('queueStatusTabs').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-qstatus]');
      if (!btn) return;
      state.qStatus = btn.dataset.qstatus;
      el('queueStatusTabs').querySelectorAll('button').forEach((b) => b.classList.toggle('active', b === btn));
      onRefresh();
    });

    el('queueSearch').addEventListener('input', (e) => {
      state.qSearch = e.target.value;
      onRefresh();
    });

    el('shipSearch').addEventListener('input', (e) => {
      state.shipSearch = e.target.value;
      onRefresh();
    });
  }

  function getActiveTab() {
    return state.tab;
  }

  window.FatApp = window.FatApp || {};
  window.FatApp.tables = {
    bindControls,
    renderInlineTable,
    renderAnnualMatrix,
    renderCollectionTable,
    renderQueueViewTable,
    renderShippingViewTable,
    getActiveTab,
  };
})();
