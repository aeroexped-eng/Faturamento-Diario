(function () {
  'use strict';

  const MONTHS_SHORT = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const MONTHS_LONG = [
    'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
    'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro',
  ];

  const nfInt = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 });
  const nfCurrency = new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const nfCurrency0 = new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  });
  const nfDec1 = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const nfDec2 = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  function fmtInt(value) {
    return nfInt.format(Number(value) || 0);
  }

  function fmtCurrency(value) {
    return nfCurrency.format(Number(value) || 0);
  }

  function fmtCurrency0(value) {
    return nfCurrency0.format(Number(value) || 0);
  }

  function fmtTicket(value) {
    const n = Number(value) || 0;
    return 'R$ ' + nfDec2.format(n);
  }

  function fmtLeadtime(value) {
    if (value === null || value === undefined || Number.isNaN(Number(value))) return '—';
    const n = Number(value);
    return Number.isInteger(n) ? String(n) : nfDec1.format(n);
  }

  function fmtCompactCurrency(value) {
    const n = Number(value) || 0;
    const abs = Math.abs(n);
    const sign = n < 0 ? '-' : '';
    if (abs === 0) return '';
    if (abs >= 1e6) return `${sign}R$ ${nfDec1.format(abs / 1e6)} Mi`;
    if (abs >= 1e3) return `${sign}R$ ${nfInt.format(Math.round(abs / 1e3))} Mil`;
    return `${sign}R$ ${nfInt.format(Math.round(abs))}`;
  }

  function fmtCompactPieces(value) {
    const n = Number(value) || 0;
    const abs = Math.abs(n);
    const sign = n < 0 ? '-' : '';
    if (abs === 0) return '';
    if (abs >= 1e6) return `${sign}${nfDec1.format(abs / 1e6)} Mi`;
    if (abs >= 1e3) return `${sign}${nfInt.format(Math.round(abs / 1e3))} Mil`;
    return `${sign}${nfInt.format(Math.round(abs))}`;
  }

  function fmtDateBR(isoDate) {
    if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return '—';
    const [y, m, d] = isoDate.split('-');
    return `${d}/${m}/${y}`;
  }

  function fmtYearMonthBR(ym) {
    if (!ym || !/^\d{4}-\d{2}$/.test(ym)) return '—';
    const [y, m] = ym.split('-');
    const idx = parseInt(m, 10) - 1;
    return `${MONTHS_SHORT[idx] || m}/${y}`;
  }

  function fmtMonthShortFromYM(ym) {
    if (!ym || !/^\d{4}-\d{2}$/.test(ym)) return ym || '';
    const idx = parseInt(ym.slice(5, 7), 10) - 1;
    return MONTHS_SHORT[idx] || ym;
  }

  function fmtDateTimeBR(dateObj) {
    const d = dateObj instanceof Date ? dateObj : new Date(dateObj);
    if (Number.isNaN(d.getTime())) return '—';
    const pad = (n) => String(n).padStart(2, '0');
    return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function normalizeText(value) {
    return String(value ?? '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim()
      .replace(/\s+/g, ' ');
  }

  function parseNumber(value) {
    if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
    if (value === null || value === undefined || value === '') return 0;
    let s = String(value).trim();
    if (!s) return 0;
    s = s.replace(/[^\d.,\-]/g, '');
    if (!s) return 0;
    // Se contiver vírgula e ponto, assume pt-BR (1.234,56) se vírgula vier depois
    const lastComma = s.lastIndexOf(',');
    const lastDot = s.lastIndexOf('.');
    if (lastComma > -1 && lastDot > -1) {
      if (lastComma > lastDot) {
        s = s.replace(/\./g, '').replace(',', '.');
      } else {
        s = s.replace(/,/g, '');
      }
    } else if (lastComma > -1) {
      s = s.replace(',', '.');
    }
    const n = parseFloat(s);
    return Number.isFinite(n) ? n : 0;
  }

  /**
   * Converte datas seriais do Excel (em UTC para evitar shift -1 dia em UTC-3),
   * objetos Date ou strings (DD/MM/YYYY ou YYYY-MM-DD) para YYYY-MM-DD.
   */
  function parseExcelDateToISO(value) {
    if (value === null || value === undefined || value === '') return '';
    if (typeof value === 'number' && Number.isFinite(value)) {
      if (value < 20000 || value > 80000) return '';
      const ms = Date.UTC(1899, 11, 30) + Math.round(value) * 86400000;
      const d = new Date(ms);
      if (Number.isNaN(d.getTime())) return '';
      const y = d.getUTCFullYear();
      const m = String(d.getUTCMonth() + 1).padStart(2, '0');
      const day = String(d.getUTCDate()).padStart(2, '0');
      return `${y}-${m}-${day}`;
    }
    if (value instanceof Date && !Number.isNaN(value.getTime())) {
      const y = value.getUTCFullYear();
      const m = String(value.getUTCMonth() + 1).padStart(2, '0');
      const day = String(value.getUTCDate()).padStart(2, '0');
      return `${y}-${m}-${day}`;
    }
    const s = String(value).trim();
    if (!s || s === '30/12/1899' || s === '1899-12-30') return '';

    // ISO YYYY-MM-DD (com ou sem hora)
    let match = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (match) return `${match[1]}-${match[2]}-${match[3]}`;

    // pt-BR DD/MM/YYYY (com ou sem hora)
    match = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (match) {
      const dd = match[1].padStart(2, '0');
      const mm = match[2].padStart(2, '0');
      const yy = match[3];
      if (Number(yy) < 1950) return '';
      return `${yy}-${mm}-${dd}`;
    }

    // String numérica serial
    if (/^\d{5}(\.\d+)?$/.test(s)) {
      return parseExcelDateToISO(parseFloat(s));
    }
    return '';
  }

  function downloadCsv(filename, columns, rows) {
    const sep = ';';
    const escapeCell = (val) => {
      const str = String(val ?? '');
      if (str.includes('"') || str.includes(sep) || str.includes('\n') || str.includes('\r')) {
        return `"${str.replace(/"/g, '""')}"`;
      }
      return str;
    };

    const headerLine = columns.map((c) => escapeCell(c.label)).join(sep);
    const bodyLines = rows.map((row) =>
      columns.map((c) => {
        const raw = typeof c.exportValue === 'function' ? c.exportValue(row) : row[c.key];
        if (typeof raw === 'number' && Number.isFinite(raw)) {
          return String(raw).replace('.', ',');
        }
        return escapeCell(raw);
      }).join(sep)
    );

    // BOM UTF-8 para abrir corretamente acentos no Microsoft Excel
    const csv = '\uFEFF' + [headerLine, ...bodyLines].join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  window.FatApp = window.FatApp || {};
  window.FatApp.utils = {
    MONTHS_SHORT,
    MONTHS_LONG,
    fmtInt,
    fmtCurrency,
    fmtCurrency0,
    fmtTicket,
    fmtLeadtime,
    fmtCompactCurrency,
    fmtCompactPieces,
    fmtDateBR,
    fmtYearMonthBR,
    fmtMonthShortFromYM,
    fmtDateTimeBR,
    normalizeText,
    parseNumber,
    parseExcelDateToISO,
    downloadCsv,
    escapeHtml,
  };
})();
