(function () {
  'use strict';

  /**
   * Gera um dataset 100% fictício no mesmo formato do parser.
   * Nenhum dado real de cliente, representante ou faturamento da empresa é incluído.
   */
  function buildDemoDataset() {
    // PRNG determinístico para números consistentes em toda demonstração
    let seed = 20261216;
    function rand() {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    }

    const ufs = ['SP', 'MG', 'PR', 'SC', 'RS', 'GO', 'BA', 'CE', 'PE'];
    const reps = [
      'ALFA REPRESENTACOES LTDA',
      'BRASIL MODA COMERCIAL',
      'HORIZONTE VENDAS SUL',
      'SOLAR TEXTIL AGENCIA',
      'VERDE VALE REPRESENTACOES',
      'LITORAL FASHION LTDA',
    ];
    const clientes = [
      'LOJA EXEMPLO CENTRO LTDA',
      'BOUTIQUE MODELO BRASIL',
      'MAGAZINE DEMONSTRACAO SA',
      'ESTILO URBANO COMERCIO',
      'CASA DA MODA FICTICIA',
      'REDE VITRINE DEMO LTDA',
      'ATELIE NUVEM MODAS',
      'EMPÓRIO TESTE LTDA',
    ];
    const cidades = ['SÃO PAULO', 'BELO HORIZONTE', 'CURITIBA', 'JOINVILLE', 'GOIÂNIA', 'SALVADOR', 'RECIFE'];
    const produtos = [
      'CAMISETA BASICA ALGODAO DEMO',
      'CALCA JEANS SLIM FICTICIA',
      'POLO PIQUET CLASSICA DEMO',
      'JAQUETA SARJA LEVE DEMO',
      'VESTIDO MIDI VISCOSE DEMO',
      'BERMUDA MOLETOM CONFORT',
    ];
    const cores = ['PRETO', 'OFF WHITE', 'AZUL MARINHO', 'AREIA', 'VERDE OLIVA'];
    const tams = ['P', 'M', 'G', 'GG'];
    const transportadoras = [
      'EXPRESSO EXEMPLO CARGAS',
      'RODOVIA RAPIDA DEMO LTDA',
      'TRANSPORTE HORIZONTE',
      'LOGISTICA MODELO BRASIL',
      'NUVEM ENCOMENDAS LTDA',
      'CORREDOR SUL TRANSPORTES',
    ];

    // Perfis mensais fictícios (em milhares de peças)
    const profile2024 = [0, 0, 0, 0, 0, 0, 0, 0, 18, 72, 95, 64];
    const profile2025 = [14, 42, 58, 86, 68, 44, 24, 65, 71, 88, 52, 26];
    const profile2026 = [28, 48, 56, 64, 70, 50, 39, 54, 76, 69, 82, 34];

    const annual10RA = {
      '2024': [],
      '2025': [],
      '2026': [],
    };
    const colecao10RA = [];

    function pushMonthRecords(targetYear, yearNum, monthIdx, targetPecas, ticketBase, pushToCollection) {
      const daysInMonth = yearNum === 2026 && monthIdx === 11 ? 16 : 26;
      const monthStr = String(monthIdx + 1).padStart(2, '0');
      let remaining = Math.round(targetPecas * 1000);

      // Distribui entre 5 dias representativos (para 2026-12 garante presença no dia 16)
      const activeDays = yearNum === 2026 && monthIdx === 11
        ? [2, 5, 9, 12, 14, 15, 16]
        : [3, 8, 13, 18, 24];

      activeDays.forEach((day, dIdx) => {
        const dayStr = String(Math.min(day, daysInMonth)).padStart(2, '0');
        const date = `${yearNum}-${monthStr}-${dayStr}`;
        const share = dIdx === activeDays.length - 1 ? 1 : (0.14 + rand() * 0.14);
        let dayPecas = dIdx === activeDays.length - 1 ? remaining : Math.round(remaining * share);
        if (dayPecas < 0) dayPecas = 0;
        remaining -= dayPecas;

        const splits = 3;
        for (let s = 0; s < splits; s++) {
          const uf = ufs[Math.floor(rand() * ufs.length)];
          const rep = reps[Math.floor(rand() * reps.length)];
          const pecas = s === splits - 1
            ? Math.max(0, dayPecas)
            : Math.round(dayPecas * (0.25 + rand() * 0.25));
          dayPecas -= pecas;
          if (pecas <= 0) continue;

          const ticket = ticketBase + (rand() - 0.5) * 14;
          const valor = Number((pecas * ticket).toFixed(2));
          const rec = [date, uf, rep, pecas, valor];
          annual10RA[targetYear].push(rec);
          if (pushToCollection) colecao10RA.push(rec);
        }
      });
    }

    profile2024.forEach((k, m) => {
      if (k > 0) pushMonthRecords('2024', 2024, m, k, 41, false);
    });
    profile2025.forEach((k, m) => {
      if (k > 0) pushMonthRecords('2025', 2025, m, k, 56, false);
    });
    profile2026.forEach((k, m) => {
      if (k > 0) pushMonthRecords('2026', 2026, m, k, 58, m >= 6);
    });

    // Pequenos registros fictícios de pré-venda em mai/jun na coleção
    colecao10RA.push(['2026-05-19', 'SP', reps[0], 24, 1512.0]);
    colecao10RA.push(['2026-06-15', 'MG', reps[1], 310, 14880.0]);

    // 271I fictícia (37 = Picking, 46 = Conferência, 18 = Faturamento)
    const rows271I = [];
    const statusSpecs = [
      { code: '37', desc: 'PREFATURAMENTOS AGUARD IMPRESSAO', count: 42, useB: false },
      { code: '46', desc: 'PEDIDO IMPRESSO - AGUARDANDO EXPEDIÇÃO', count: 18, useB: false },
      { code: '18', desc: 'PENDENTE PARA FATURAMENTO', count: 28, useB: true },
    ];
    let pedSeq = 80100;
    let resSeq = 50200;

    statusSpecs.forEach((spec) => {
      for (let i = 0; i < spec.count; i++) {
        const pedido = String(pedSeq + Math.floor(i / 2));
        const reserva = String(resSeq + i);
        const qty = 10 + Math.floor(rand() * 48);
        const qtdeRes = spec.useB ? Math.floor(qty * 0.4) : qty;
        const qtdeB = spec.useB ? qty : 0;
        const price = 44 + rand() * 38;
        rows271I.push({
          status: spec.code,
          descStatus: spec.desc,
          pedido,
          reserva,
          cliente: clientes[i % clientes.length],
          cidade: cidades[i % cidades.length],
          rep: reps[i % reps.length],
          produto: produtos[i % produtos.length],
          cor: cores[i % cores.length],
          tam: tams[i % tams.length],
          colecao: 'COLEÇÃO DEMO 27',
          qtdeRes,
          qtdeB,
          valor: Number(((spec.useB ? qtdeB : qtdeRes) * price).toFixed(2)),
          entrega: `2026-12-${String(18 + (i % 10)).padStart(2, '0')}`,
        });
      }
      pedSeq += 100;
      resSeq += 100;
    });

    // 271K fictícia (embarques do dia)
    const rows271K = transportadoras.map((name, idx) => {
      const notas = 8 + Math.floor(rand() * 14);
      const pecas = 320 + Math.floor(rand() * 680);
      const valor = Number((pecas * (55 + rand() * 12)).toFixed(2));
      return {
        embarque: String(9100 + idx),
        transportadora: name,
        dataCadastro: '2026-12-16',
        situacao: 'Fechado',
        notas,
        volumes: Math.ceil(pecas / 32),
        pesoBruto: Number((pecas * 0.23).toFixed(2)),
        valor,
        formaColeta: idx % 2 === 0 ? 'EMAIL' : 'PORTAL',
        pecas,
      };
    });

    return {
      version: 1,
      isDemo: true,
      has10S5: false,
      leadtime: null,
      sourceName: 'Dados Fictícios (Demonstração)',
      sheetsLoaded: ['10RA - 2024 (demo)', '10RA - 2025 (demo)', '10RA - 2026 (demo)', '10RA - Colecao (demo)', '271I (demo)', '271K (demo)'],
      updatedAt: new Date().toISOString(),
      annual10RA,
      colecao10RA,
      rows271I,
      rows271K,
    };
  }

  window.FatApp = window.FatApp || {};
  window.FatApp.demoData = { buildDemoDataset };
})();
