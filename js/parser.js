(function () {
  'use strict';

  const XLSX_CDN = 'https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js';

  /**
   * Código compartilhado executado dentro do Web Worker (via Blob URL)
   * ou diretamente na thread principal como fallback (file:// ou bloqueio de worker).
   */
  function createParserCore(XLSXLib) {
    function norm(v) {
      return String(v == null ? '' : v)
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim()
        .replace(/\s+/g, ' ');
    }

    function toNum(v) {
      if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
      if (v === null || v === undefined || v === '') return 0;
      let s = String(v).trim().replace(/[^\d.,\-]/g, '');
      if (!s) return 0;
      const lc = s.lastIndexOf(',');
      const ld = s.lastIndexOf('.');
      if (lc > -1 && ld > -1) {
        s = lc > ld ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
      } else if (lc > -1) {
        s = s.replace(',', '.');
      }
      const n = parseFloat(s);
      return Number.isFinite(n) ? n : 0;
    }

    function toIsoDate(v) {
      if (v === null || v === undefined || v === '') return '';
      if (typeof v === 'number' && Number.isFinite(v)) {
        if (v < 20000 || v > 80000) return '';
        const d = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86400000);
        if (Number.isNaN(d.getTime())) return '';
        return (
          d.getUTCFullYear() +
          '-' +
          String(d.getUTCMonth() + 1).padStart(2, '0') +
          '-' +
          String(d.getUTCDate()).padStart(2, '0')
        );
      }
      if (v instanceof Date && !Number.isNaN(v.getTime())) {
        return (
          v.getUTCFullYear() +
          '-' +
          String(v.getUTCMonth() + 1).padStart(2, '0') +
          '-' +
          String(v.getUTCDate()).padStart(2, '0')
        );
      }
      const s = String(v).trim();
      if (!s || s === '30/12/1899' || s === '1899-12-30') return '';
      let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
      if (m) return m[1] + '-' + m[2] + '-' + m[3];
      m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
      if (m) {
        if (Number(m[3]) < 1950) return '';
        return m[3] + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0');
      }
      if (/^\d{5}(\.\d+)?$/.test(s)) return toIsoDate(parseFloat(s));
      return '';
    }

    function findCol(headersNorm, candidates) {
      for (let i = 0; i < candidates.length; i++) {
        const target = norm(candidates[i]);
        const idx = headersNorm.indexOf(target);
        if (idx !== -1) return idx;
      }
      for (let i = 0; i < candidates.length; i++) {
        const target = norm(candidates[i]);
        const idx = headersNorm.findIndex((h) => h.includes(target));
        if (idx !== -1) return idx;
      }
      return -1;
    }

    function detectKindByName(name) {
      const n = norm(name);
      const yr = n.match(/10ra\s*[-_]?\s*(20\d{2})/);
      if (yr) return { type: '10ra-year', year: yr[1] };
      if (/10ra.*cole/.test(n) || /^colec/.test(n)) return { type: '10ra-col' };
      if (/^10ras\b/.test(n)) return { type: '10ras-all' };
      if (/271i/.test(n)) return { type: '271i' };
      if (/271k/.test(n)) return { type: '271k' };
      if (/10s5/.test(n)) return { type: '10s5' };
      return null;
    }

    function detectKindByHeaders(headersNorm) {
      if (headersNorm.includes('status ped.') && headersNorm.includes('qtde_reserva')) return { type: '271i' };
      if (headersNorm.includes('embarque') && headersNorm.includes('notas') && headersNorm.includes('pecas')) return { type: '271k' };
      if (headersNorm.some((h) => h.includes('leadtime_reservaxexpedicao') || h.includes('leadtime_expedicaoxnota'))) return { type: '10s5' };
      if (headersNorm.includes('val_fat_liq') && headersNorm.includes('dt_emissao')) return { type: '10ra-unknown' };
      return null;
    }

    function aggregate10RA(aoa, yearFilter) {
      if (!aoa || aoa.length < 2) return [];
      const headers = (aoa[0] || []).map(norm);
      const iDate = findCol(headers, ['dt_emissao', 'data emissao', 'nota_emissao']);
      const iPecas = findCol(headers, ['pecas', 'qtde_pecas', 'qtde']);
      const iVal = findCol(headers, ['val_fat_liq', 'valor_liquido', 'valor']);
      const iUf = findCol(headers, ['uf', 'cod_uf', 'estado']);
      const iRep = findCol(headers, ['nomrep', 'nome_rep', 'representante', 'nome_representante']);

      if (iDate === -1 || (iPecas === -1 && iVal === -1)) return [];

      const map = new Map();
      for (let r = 1; r < aoa.length; r++) {
        const row = aoa[r];
        if (!row) continue;
        const date = toIsoDate(row[iDate]);
        if (!date) continue;
        if (yearFilter && date.slice(0, 4) !== yearFilter) continue;

        const uf = iUf !== -1 ? String(row[iUf] || '').trim().toUpperCase() : '';
        const rep = iRep !== -1 ? String(row[iRep] || '').trim().toUpperCase() : '';
        const pecas = iPecas !== -1 ? toNum(row[iPecas]) : 0;
        const val = iVal !== -1 ? toNum(row[iVal]) : 0;

        const key = date + '|' + uf + '|' + rep;
        let acc = map.get(key);
        if (!acc) {
          acc = [date, uf, rep, 0, 0];
          map.set(key, acc);
        }
        acc[3] += pecas;
        acc[4] += val;
      }

      const out = [];
      map.forEach((acc) => {
        acc[3] = Math.round(acc[3]);
        acc[4] = Math.round(acc[4] * 100) / 100;
        out.push(acc);
      });
      return out;
    }

    function parse271I(aoa) {
      if (!aoa || aoa.length < 2) return [];
      const headers = (aoa[0] || []).map(norm);
      const iStatus = findCol(headers, ['status ped.', 'status ped', 'status']);
      const iDescStatus = findCol(headers, ['desc. status', 'desc status']);
      const iPedido = findCol(headers, ['numero', 'pedido']);
      const iReserva = findCol(headers, ['reserva']);
      const iCli = findCol(headers, ['nome', 'cliente']);
      const iCidade = findCol(headers, ['cidade']);
      const iRep = findCol(headers, ['nome_rep', 'nomrep', 'representante']);
      const iProd = findCol(headers, ['desc_prod', 'produto', 'codigo']);
      const iCor = findCol(headers, ['desc_cor', 'cor']);
      const iTam = findCol(headers, ['tam', 'tamanho']);
      const iCol = findCol(headers, ['desc. colecao prod.', 'colecao']);
      const iQRes = findCol(headers, ['qtde_reserva', 'qtde reserva']);
      const iQB = findCol(headers, ['qtde_b', 'qtde b']);
      const iVal = findCol(headers, ['valor res.', 'valor']);
      const iEnt = findCol(headers, ['entrega']);

      const out = [];
      for (let r = 1; r < aoa.length; r++) {
        const row = aoa[r];
        if (!row) continue;
        const stRaw = iStatus !== -1 ? String(row[iStatus] == null ? '' : row[iStatus]).trim() : '';
        if (!stRaw) continue;
        // Normaliza ex. "37.0" -> "37"
        const status = stRaw.replace(/\.0+$/, '');
        out.push({
          status,
          descStatus: iDescStatus !== -1 ? String(row[iDescStatus] || '').trim() : '',
          pedido: iPedido !== -1 ? String(row[iPedido] || '').trim() : '',
          reserva: iReserva !== -1 ? String(row[iReserva] || '').trim() : '',
          cliente: iCli !== -1 ? String(row[iCli] || '').trim() : '',
          cidade: iCidade !== -1 ? String(row[iCidade] || '').trim() : '',
          rep: iRep !== -1 ? String(row[iRep] || '').trim().toUpperCase() : '',
          produto: iProd !== -1 ? String(row[iProd] || '').trim() : '',
          cor: iCor !== -1 ? String(row[iCor] || '').trim() : '',
          tam: iTam !== -1 ? String(row[iTam] || '').trim() : '',
          colecao: iCol !== -1 ? String(row[iCol] || '').trim() : '',
          qtdeRes: iQRes !== -1 ? toNum(row[iQRes]) : 0,
          qtdeB: iQB !== -1 ? toNum(row[iQB]) : 0,
          valor: iVal !== -1 ? toNum(row[iVal]) : 0,
          entrega: iEnt !== -1 ? toIsoDate(row[iEnt]) : '',
        });
      }
      return out;
    }

    function parse271K(aoa) {
      if (!aoa || aoa.length < 2) return [];
      const headers = (aoa[0] || []).map(norm);
      const iEmb = findCol(headers, ['embarque']);
      const iTrans = findCol(headers, ['nome transportadora', 'transportadora']);
      const iDt = findCol(headers, ['data cadastro', 'data']);
      const iSit = findCol(headers, ['situacao']);
      const iNotas = findCol(headers, ['notas']);
      const iVol = findCol(headers, ['volumes']);
      const iPeso = findCol(headers, ['peso bruto', 'peso']);
      const iVal = findCol(headers, ['valor']);
      const iColeta = findCol(headers, ['forma_coleta', 'forma coleta']);
      const iPecas = findCol(headers, ['pecas']);

      const out = [];
      for (let r = 1; r < aoa.length; r++) {
        const row = aoa[r];
        if (!row) continue;
        const emb = iEmb !== -1 ? String(row[iEmb] || '').trim() : '';
        const trans = iTrans !== -1 ? String(row[iTrans] || '').trim() : '';
        const notas = iNotas !== -1 ? toNum(row[iNotas]) : 0;
        const valor = iVal !== -1 ? toNum(row[iVal]) : 0;
        const pecas = iPecas !== -1 ? toNum(row[iPecas]) : 0;
        if (!emb && !trans && notas === 0 && valor === 0 && pecas === 0) continue;
        out.push({
          embarque: emb,
          transportadora: trans,
          dataCadastro: iDt !== -1 ? toIsoDate(row[iDt]) : '',
          situacao: iSit !== -1 ? String(row[iSit] || '').trim() : '',
          notas,
          volumes: iVol !== -1 ? toNum(row[iVol]) : 0,
          pesoBruto: iPeso !== -1 ? toNum(row[iPeso]) : 0,
          valor,
          formaColeta: iColeta !== -1 ? String(row[iColeta] || '').trim() : '',
          pecas,
        });
      }
      return out;
    }

    function parse10S5(aoa) {
      if (!aoa || aoa.length < 2) return null;
      const headers = (aoa[0] || []).map(norm);
      const iConf = findCol(headers, ['leadtime_reservaxexpedicao', 'leadtime_conferencia']);
      const iFat = findCol(headers, ['leadtime_faturamento', 'leadtime_expedicaoxnota']);
      const iExp = findCol(headers, ['leadtime_expedicaoxnota', 'leadtime_expedicao']);
      if (iConf === -1 && iFat === -1 && iExp === -1) return null;

      let sumConf = 0, cntConf = 0;
      let sumFat = 0, cntFat = 0;
      let sumExp = 0, cntExp = 0;

      for (let r = 1; r < aoa.length; r++) {
        const row = aoa[r];
        if (!row) continue;
        if (iConf !== -1 && row[iConf] !== '' && row[iConf] != null) {
          sumConf += toNum(row[iConf]);
          cntConf++;
        }
        if (iFat !== -1 && row[iFat] !== '' && row[iFat] != null) {
          sumFat += toNum(row[iFat]);
          cntFat++;
        }
        if (iExp !== -1 && row[iExp] !== '' && row[iExp] != null) {
          sumExp += toNum(row[iExp]);
          cntExp++;
        }
      }

      if (cntConf === 0 && cntFat === 0 && cntExp === 0) return null;
      return {
        conferencia: cntConf > 0 ? sumConf / cntConf : null,
        faturamento: cntFat > 0 ? sumFat / cntFat : null,
        expedicao: cntExp > 0 ? sumExp / cntExp : null,
        rows: Math.max(cntConf, cntFat, cntExp),
      };
    }

    function processFiles(fileEntries, onProgress) {
      const result = {
        annual10RA: {},
        colecao10RA: null,
        rows271I: null,
        rows271K: null,
        leadtime: null,
        has10S5: false,
        sheetsLoaded: [],
        sheetsSkipped: [],
        fileNames: fileEntries.map((f) => f.name),
      };

      const totalFiles = fileEntries.length;

      for (let fi = 0; fi < totalFiles; fi++) {
        const entry = fileEntries[fi];
        const basePct = Math.round((fi / totalFiles) * 90);
        const spanPct = Math.round(90 / totalFiles);

        onProgress({
          stage: `Inspecionando abas de ${entry.name}...`,
          percent: basePct + 3,
        });

        // 1º passo: ler apenas nomes das abas para pular 10RAs (77 MB!) quando abas anuais existirem
        const metaWb = XLSXLib.read(entry.buffer, { type: 'array', bookSheets: true });
        const allSheetNames = metaWb.SheetNames || [];
        const fileKind = detectKindByName(entry.name);

        const classified = allSheetNames.map((name) => ({
          name,
          kind: detectKindByName(name),
        }));

        const hasYearSheets = classified.some((c) => c.kind && c.kind.type === '10ra-year');
        const toRead = [];

        for (let si = 0; si < classified.length; si++) {
          const item = classified[si];
          if (item.kind && item.kind.type === '10ras-all' && hasYearSheets) {
            result.sheetsSkipped.push(item.name);
            continue;
          }
          if (item.kind && item.kind.type !== '10ras-all') {
            toRead.push(item);
          } else if (item.kind && item.kind.type === '10ras-all' && !hasYearSheets) {
            toRead.push(item);
          } else if (allSheetNames.length === 1) {
            // Arquivo individual com aba "Planilha1" / "Sheet1"
            toRead.push({ name: item.name, kind: fileKind });
          }
        }

        if (toRead.length === 0) {
          // Tenta ler todas se nenhum nome bateu
          allSheetNames.forEach((name) => toRead.push({ name, kind: fileKind }));
        }

        const sheetNamesToRead = toRead.map((t) => t.name);
        onProgress({
          stage: `Carregando ${sheetNamesToRead.length} aba(s) de ${entry.name}...`,
          percent: basePct + Math.round(spanPct * 0.2),
        });

        const wb = XLSXLib.read(entry.buffer, {
          type: 'array',
          sheets: sheetNamesToRead,
          raw: true,
          cellDates: false,
          cellStyles: false,
          cellFormula: false,
          cellHTML: false,
        });

        for (let ti = 0; ti < toRead.length; ti++) {
          const item = toRead[ti];
          const ws = wb.Sheets[item.name];
          if (!ws) continue;

          const subPct = basePct + Math.round(spanPct * (0.25 + (0.75 * (ti + 1)) / toRead.length));
          onProgress({
            stage: `Processando "${item.name}"...`,
            percent: Math.min(subPct, 96),
          });

          const aoa = XLSXLib.utils.sheet_to_json(ws, { header: 1, defval: '', raw: true });
          if (!aoa || aoa.length < 2) continue;

          const headersNorm = (aoa[0] || []).map(norm);
          let kind = item.kind || detectKindByHeaders(headersNorm);
          if (!kind) continue;

          if (kind.type === '10ra-year') {
            const agg = aggregate10RA(aoa, kind.year);
            if (agg.length > 0) {
              result.annual10RA[kind.year] = agg;
              result.sheetsLoaded.push(item.name);
            }
          } else if (kind.type === '10ra-col') {
            const agg = aggregate10RA(aoa, null);
            if (agg.length > 0) {
              result.colecao10RA = agg;
              result.sheetsLoaded.push(item.name);
            }
          } else if (kind.type === '10ras-all' || kind.type === '10ra-unknown') {
            // Fallback: divide por ano automaticamente
            const allAgg = aggregate10RA(aoa, null);
            const byYear = {};
            allAgg.forEach((rec) => {
              const y = rec[0].slice(0, 4);
              if (!byYear[y]) byYear[y] = [];
              byYear[y].push(rec);
            });
            Object.keys(byYear).forEach((y) => {
              result.annual10RA[y] = byYear[y];
            });
            if (allAgg.length > 0) result.sheetsLoaded.push(item.name);
          } else if (kind.type === '271i') {
            const rows = parse271I(aoa);
            if (rows.length > 0) {
              result.rows271I = rows;
              result.sheetsLoaded.push(item.name);
            }
          } else if (kind.type === '271k') {
            const rows = parse271K(aoa);
            if (rows.length > 0) {
              result.rows271K = rows;
              result.sheetsLoaded.push(item.name);
            }
          } else if (kind.type === '10s5') {
            const lt = parse10S5(aoa);
            if (lt) {
              result.leadtime = lt;
              result.has10S5 = true;
              result.sheetsLoaded.push(item.name);
            }
          }
        }
      }

      onProgress({ stage: 'Finalizando indicadores...', percent: 99 });
      return result;
    }

    return { processFiles };
  }

  function runInWorker(fileEntries, onProgress) {
    return new Promise((resolve, reject) => {
      if (typeof Worker === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined') {
        reject(new Error('WEB_WORKER_UNAVAILABLE'));
        return;
      }

      const workerCode = `
        importScripts('${XLSX_CDN}');
        const core = (${createParserCore.toString()})(self.XLSX);
        self.onmessage = function (ev) {
          try {
            const data = core.processFiles(ev.data.files, function (progress) {
              self.postMessage({ type: 'progress', progress });
            });
            self.postMessage({ type: 'done', data });
          } catch (err) {
            self.postMessage({ type: 'error', message: err && err.message ? err.message : String(err) });
          }
        };
      `;

      let worker;
      let blobUrl;
      try {
        const blob = new Blob([workerCode], { type: 'application/javascript' });
        blobUrl = URL.createObjectURL(blob);
        worker = new Worker(blobUrl);
      } catch (err) {
        reject(new Error('WEB_WORKER_UNAVAILABLE'));
        return;
      }

      const cleanup = () => {
        if (worker) worker.terminate();
        if (blobUrl) URL.revokeObjectURL(blobUrl);
      };

      worker.onmessage = (ev) => {
        const msg = ev.data;
        if (msg.type === 'progress') {
          onProgress(msg.progress);
        } else if (msg.type === 'done') {
          cleanup();
          resolve(msg.data);
        } else if (msg.type === 'error') {
          cleanup();
          reject(new Error(msg.message || 'Erro ao processar planilha no Worker.'));
        }
      };

      worker.onerror = () => {
        cleanup();
        reject(new Error('WEB_WORKER_UNAVAILABLE'));
      };

      // Envia cópias dos ArrayBuffers via transferable para performance zero-copy
      const transfers = fileEntries.map((f) => f.buffer);
      worker.postMessage({ files: fileEntries }, transfers);
    });
  }

  async function parseFiles(fileList, existingDataset, mergeMode, onProgress) {
    const progress = typeof onProgress === 'function' ? onProgress : () => {};
    const files = Array.from(fileList || []);
    if (files.length === 0) throw new Error('Nenhum arquivo selecionado.');

    progress({ stage: 'Lendo arquivos selecionados...', percent: 2 });

    // Prepara cópias de buffer (para poder fazer fallback se o worker falhar)
    const rawEntries = await Promise.all(
      files.map(async (f) => ({
        name: f.name,
        buffer: await f.arrayBuffer(),
      }))
    );

    const backupEntries = rawEntries.map((e) => ({
      name: e.name,
      buffer: e.buffer.slice(0),
    }));

    let parsed;
    try {
      parsed = await runInWorker(rawEntries, progress);
    } catch (err) {
      if (err && err.message === 'WEB_WORKER_UNAVAILABLE') {
        if (!window.XLSX) {
          throw new Error('Biblioteca SheetJS (XLSX) não pôde ser carregada. Verifique sua conexão.');
        }
        progress({ stage: 'Processando no navegador...', percent: 15 });
        await new Promise((r) => setTimeout(r, 40));
        const core = createParserCore(window.XLSX);
        parsed = core.processFiles(backupEntries, progress);
      } else {
        throw err;
      }
    }

    if (parsed.sheetsLoaded.length === 0) {
      throw new Error(
        'Nenhuma aba compatível encontrada. Esperado: 10RA - 2024/2025/2026, 10RA - Colecao, 271I, 271K ou 10S5.'
      );
    }

    const base = mergeMode && existingDataset && !existingDataset.isDemo
      ? {
          annual10RA: Object.assign({}, existingDataset.annual10RA || {}),
          colecao10RA: existingDataset.colecao10RA ? existingDataset.colecao10RA.slice() : [],
          rows271I: existingDataset.rows271I ? existingDataset.rows271I.slice() : [],
          rows271K: existingDataset.rows271K ? existingDataset.rows271K.slice() : [],
          leadtime: existingDataset.leadtime || null,
          has10S5: Boolean(existingDataset.has10S5),
        }
      : {
          annual10RA: {},
          colecao10RA: [],
          rows271I: [],
          rows271K: [],
          leadtime: null,
          has10S5: false,
        };

    Object.keys(parsed.annual10RA).forEach((year) => {
      base.annual10RA[year] = parsed.annual10RA[year];
    });
    if (parsed.colecao10RA) base.colecao10RA = parsed.colecao10RA;
    if (parsed.rows271I) base.rows271I = parsed.rows271I;
    if (parsed.rows271K) base.rows271K = parsed.rows271K;
    if (parsed.has10S5 && parsed.leadtime) {
      base.leadtime = parsed.leadtime;
      base.has10S5 = true;
    }

    const dataset = {
      version: 1,
      isDemo: false,
      has10S5: base.has10S5,
      leadtime: base.leadtime,
      sourceName: parsed.fileNames.length === 1
        ? parsed.fileNames[0]
        : `${parsed.fileNames.length} arquivos (${parsed.fileNames.slice(0, 2).join(', ')}${parsed.fileNames.length > 2 ? '...' : ''})`,
      sheetsLoaded: parsed.sheetsLoaded,
      sheetsSkipped: parsed.sheetsSkipped,
      updatedAt: new Date().toISOString(),
      annual10RA: base.annual10RA,
      colecao10RA: base.colecao10RA,
      rows271I: base.rows271I,
      rows271K: base.rows271K,
    };

    progress({ stage: 'Concluído!', percent: 100 });
    return { dataset, sheetsLoaded: parsed.sheetsLoaded, sheetsSkipped: parsed.sheetsSkipped };
  }

  window.FatApp = window.FatApp || {};
  window.FatApp.parser = { parseFiles };
})();
