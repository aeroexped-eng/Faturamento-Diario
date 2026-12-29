# Análise de Faturamento — Dashboard Web

Aplicativo web **zero-build** (HTML + CSS + JS puro) que recria o dashboard de faturamento diário, mensal e comparativo anual do Power BI diretamente no navegador — com processamento **100% local**, sem necessidade de servidor ou backend.

> **Segurança e privacidade:** nenhuma planilha original (`.xlsx`, `.xls`, `.csv`, `.pbix`, `.pdf`, `.docx`) é enviada ao Git. O acesso ao painel exige **Nome + Senha** validada por **hash PBKDF2-SHA256 (310.000 iterações + salt)** e os dados publicados na nuvem (`data/latest.enc.json`) são **criptografados com AES-256-GCM** antes do envio — o conteúdo armazenado no repositório é ilegível sem a senha.

## Sincronização em Nuvem (Somente 1 pessoa atualiza)

O aplicativo opera com dois perfis sobre o mesmo repositório GitHub (`aeroexped-eng/Faturamento-Diario`, arquitetura desacoplada em `js/cloud.js` pronta para migração futura para o Supabase):

- **Visualizador (Somente leitura — padrão):** ao abrir o link em qualquer dispositivo, informa seu **nome + senha compartilhada** e visualiza automaticamente os dados publicados mais recentes. Botões de importação, demonstração, limpeza e publicação ficam ocultos e o drag-and-drop é bloqueado.
- **Administrador:** clica em **Modo Admin** no rodapé da barra lateral, informa um **GitHub Fine-Grained Token** (salvo *somente* no navegador do administrador, nunca no Git). Ao importar a planilha atualizada e clicar em **Publicar na Nuvem**, o app criptografa o dataset (`AES-256-GCM`) e envia `data/latest.enc.json` para a branch `main`.

### Como gerar o Token do GitHub (apenas para o administrador)

1. No GitHub, acesse **Settings → Developer settings → Personal access tokens → Fine-grained tokens**.
2. Clique em **Generate new token**, selecione apenas o repositório **Faturamento-Diario**.
3. Em **Repository permissions**, defina **Contents → Read and write**.
4. Gere o token e cole em **Modo Admin** no próprio site (o app valida a permissão de escrita antes de ativar).

> **Observação sobre arquitetura:** enquanto o projeto estiver hospedado apenas no GitHub Pages (servidor estático), a verificação por hash PBKDF2 e a criptografia AES-256-GCM acontecem no navegador do usuário com proteção anti-script/XSS, bloqueio temporário após 5 tentativas inválidas e cabeçalho `Content-Security-Policy`. Quando migrar para o **Supabase**, o adaptador `js/cloud.js` poderá ser trocado por backend com autenticação e políticas RLS no servidor.

## Funcionalidades

- **Leitura rápida no navegador (Web Worker + SheetJS):** arraste e solte o `BASE de DADOS.xlsx` consolidado ou arquivos individuais (`.xlsx`, `.xls`, `.csv`). A aba redundante `10RAs` é ignorada automaticamente quando as abas anuais `10RA - YYYY` existem, mantendo o carregamento rápido mesmo em arquivos grandes (~22 MB).
- **Modo mesclagem (merge):** atualize apenas a `271I` ou a `271K` sem precisar reenviar o histórico anual `10RA`.
- **Persistência local (IndexedDB):** os dados processados ficam salvos no seu navegador e carregam instantaneamente ao reabrir a página (com botão para limpar o cache).
- **Modo Demonstração:** botão **"Carregar dados de demonstração"** com dados 100% fictícios para testar o layout e os gráficos imediatamente no GitHub Pages.
- **Layout analítico com sidebar e múltiplas visões:** inspirado em dashboards clássicos de análise (Google Analytics), com navegação lateral (`Visão Geral`, `Comparativo Anual`, `Coleção Mês`, `Fila 271I`, `Embarques 271K`), busca de relatórios, faixa de **Segmentos** (`Todos os Dados` / `+ Adicionar Segmento`), **funil de fluxo operacional** (`37 → 46 → 18 → Embarcado`), **tabela analítica paginada** com abas e suporte completo a **Tema Claro/Escuro** e **Modo TV**.
- **Filtros discretos:** Data (dia), Mês, UF e Representante (clicando nas barras dos gráficos de coleção também alterna o filtro de mês).
- **Drill-down interativo + Exportação CSV:** clique nos cards operacionais (`271I` e `271K`) para abrir a tabela detalhada com busca, ordenação, alternância **Por Pedido / Por Item** (`271I`) e exportação CSV (UTF-8 com BOM para abrir corretamente no Excel).
- **Suporte opcional a Leadtime (`10S5`):** como o arquivo `10S5` está desatualizado, os 3 cards de Leadtime ficam ocultos por padrão e aparecem automaticamente se uma aba ou arquivo `10S5` for carregado no futuro.

## Estrutura de Arquivos

```text
.
├── index.html          # Página principal, layout 16:9 e modais
├── css/
│   └── styles.css      # Design system (claro/escuro), responsividade e Modo TV
├── js/
│   ├── utils.js        # Formatação pt-BR, datas Excel (UTC) e exportação CSV
│   ├── storage.js      # Persistência local (IndexedDB) e preferência de tema
│   ├── security.js     # Hash PBKDF2-SHA256, anti-XSS, rate limit e AES-256-GCM
│   ├── cloud.js        # Adaptador de nuvem GitHub API (pronto p/ migrar ao Supabase)
│   ├── demo-data.js    # Gerador determinístico de dados fictícios
│   ├── parser.js       # Web Worker + SheetJS (com fallback main-thread)
│   ├── aggregator.js   # Regras de negócio, KPIs e filtros
│   ├── charts.js       # Funil operacional + 4 gráficos em Chart.js + datalabels
│   ├── tables.js       # Tabela analítica paginada e tabelas das sub-views
│   ├── modal.js        # Modal de drill-down (271I e 271K)
│   └── app.js          # Orquestração da interface, navegação, drag-and-drop e Modo TV
├── .gitignore          # Bloqueia dados reais (.xlsx, .pbix, .pdf, .docx, etc.)
└── README.md
```

## Mapeamento de Abas e Regras de Negócio

| Aba / Arquivo | Uso no Dashboard |
| --- | --- |
| `10RA - 2024`, `10RA - 2025`, `10RA - 2026` | Comparativos anuais mensais (`Val_Fat_Liq` e `Pecas`) e KPIs do dia (maior `Dt_emissao` do ano mais recente por padrão) |
| `10RA - Colecao` | KPIs do mês, totais da coleção, Ticket Médio (`Val_Fat_Liq ÷ Pecas`) e gráficos mensais da coleção |
| `10RAs` | Ignorada automaticamente quando abas `10RA - YYYY` existem (usada apenas como fallback) |
| `271I` | Fila operacional (ver tabela de códigos abaixo) |
| `271K` | Embarques do dia (`Pecas`, `Valor` e `Notas`) |
| `10S5` *(opcional)* | Leadtimes médios (exibidos automaticamente somente se carregados) |

### Códigos da `271I`

| Indicador | Código (`Status Ped.`) | Coluna somada |
| --- | --- | --- |
| **Aguardando Picking** | `37` | `SUM(Qtde_Reserva)` |
| **Aguardando Conferência** | `46` | `SUM(Qtde_Reserva)` |
| **Aguardando Faturamento** | `18` | `SUM(Qtde_B)` |

## Como Usar Localmente

1. Abra o arquivo `index.html` diretamente no navegador (Chrome, Edge ou Firefox), **ou** sirva a pasta com qualquer servidor estático local.
2. Arraste o arquivo `BASE de DADOS.xlsx` (ou arquivos individuais) para a janela — ou clique em **Carregar dados de demonstração**.
3. Use a barra de **Filtros**, alterne o tema **Claro/Escuro**, ative o **Modo TV** ou clique nos cards da `271I`/`271K` para inspecionar os detalhes.

> As bibliotecas Chart.js, `chartjs-plugin-datalabels` e SheetJS são carregadas via CDN na primeira abertura (é necessário acesso à internet).

## Como Enviar para o GitHub e Ativar o GitHub Pages

1. Confirme antes de commitar que apenas os arquivos do app web aparecem no `git status` (nenhum `.xlsx`, `.pbix`, `.pdf` ou `.docx`):
   ```bash
   git status
   git add .
   git commit -m "feat: dashboard web Análise de Faturamento"
   ```
2. Crie um repositório no GitHub e conecte o remoto:
   ```bash
   git branch -M main
   git remote add origin https://github.com/SEU-USUARIO/SEU-REPOSITORIO.git
   git push -u origin main
   ```
3. Para publicar online no **GitHub Pages**:
   - No GitHub, acesse **Settings → Pages**.
   - Em **Build and deployment**, selecione **Source: Deploy from a branch**.
   - Escolha a branch **`main`** e a pasta **`/ (root)`**, depois clique em **Save**.
   - Em cerca de 1 minuto o app estará acessível no link público (ideal para compartilhar com o time sem expor dados da empresa).
