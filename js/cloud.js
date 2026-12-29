(function () {
  'use strict';

  /**
   * Adaptador de nuvem desacoplado (atualmente GitHub Repository Contents API).
   * Projetado para facilitar a futura migração para Supabase mantendo a mesma interface:
   * - fetchCloudEnvelope()
   * - publishCloudEnvelope(envelope, commitMessage)
   * - isAdminEnabled() / getAdminConfig() / saveAdminConfig() / clearAdminConfig()
   */

  const DEFAULT_REPO = Object.freeze({
    owner: 'aeroexped-eng',
    repo: 'Faturamento-Diario',
    branch: 'main',
    path: 'data/latest.enc.json',
  });

  const ADMIN_STORAGE_KEY = 'fat-gh-admin-cfg-v1';

  function detectGitHubPagesRepo() {
    try {
      const host = String(window.location.hostname || '').toLowerCase();
      if (!host.endsWith('.github.io')) return null;
      const owner = host.replace(/\.github\.io$/, '');
      const parts = String(window.location.pathname || '').split('/').filter(Boolean);
      const repo = parts.length > 0 ? parts[0] : '';
      if (owner && repo) return { owner, repo };
    } catch (_) {
      // ignora
    }
    return null;
  }

  function getDefaultConfig() {
    const detected = detectGitHubPagesRepo();
    return {
      owner: (detected && detected.owner) || DEFAULT_REPO.owner,
      repo: (detected && detected.repo) || DEFAULT_REPO.repo,
      branch: DEFAULT_REPO.branch,
      path: DEFAULT_REPO.path,
      token: '',
    };
  }

  function getAdminConfig() {
    const defaults = getDefaultConfig();
    try {
      const raw = window.localStorage.getItem(ADMIN_STORAGE_KEY);
      if (!raw) return defaults;
      const parsed = JSON.parse(raw);
      return {
        owner: String(parsed.owner || defaults.owner).trim(),
        repo: String(parsed.repo || defaults.repo).trim(),
        branch: String(parsed.branch || defaults.branch).trim(),
        path: DEFAULT_REPO.path,
        token: String(parsed.token || '').trim(),
      };
    } catch (_) {
      return defaults;
    }
  }

  function saveAdminConfig(cfg) {
    const clean = {
      owner: String(cfg.owner || DEFAULT_REPO.owner).trim(),
      repo: String(cfg.repo || DEFAULT_REPO.repo).trim(),
      branch: String(cfg.branch || DEFAULT_REPO.branch).trim(),
      token: String(cfg.token || '').trim(),
    };
    window.localStorage.setItem(ADMIN_STORAGE_KEY, JSON.stringify(clean));
    return clean;
  }

  function clearAdminConfig() {
    try {
      window.localStorage.removeItem(ADMIN_STORAGE_KEY);
    } catch (_) {
      // ignora
    }
  }

  function isAdminEnabled() {
    const cfg = getAdminConfig();
    return Boolean(cfg.token && cfg.owner && cfg.repo && cfg.branch);
  }

  function utf8ToBase64(text) {
    const bytes = new TextEncoder().encode(text);
    if (window.FatApp && window.FatApp.security && window.FatApp.security.bytesToBase64) {
      return window.FatApp.security.bytesToBase64(bytes);
    }
    const chunkSize = 0x8000;
    let binary = '';
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
    }
    return btoa(binary);
  }

  function buildHeaders(token, hasJsonBody) {
    const headers = {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
    };
    if (token) headers.Authorization = `Bearer ${token}`;
    if (hasJsonBody) headers['Content-Type'] = 'application/json';
    return headers;
  }

  function mapGitHubError(status, fallback) {
    if (status === 401) return 'Token do GitHub inválido ou expirado.';
    if (status === 403) return 'Sem permissão de escrita neste repositório (verifique "Contents: Read and write").';
    if (status === 404) return 'Repositório, branch ou caminho não encontrado. Confira owner/repo/branch.';
    if (status === 409) return 'Conflito de atualização simultânea no GitHub. Tente publicar novamente.';
    if (status === 422) return 'Conteúdo rejeitado pela API do GitHub.';
    return fallback || `Falha na comunicação com o GitHub (HTTP ${status}).`;
  }

  async function validateGitHubToken(cfg) {
    const owner = String(cfg.owner || '').trim();
    const repo = String(cfg.repo || '').trim();
    const branch = String(cfg.branch || 'main').trim();
    const token = String(cfg.token || '').trim();

    if (!owner || !repo || !branch || !token) {
      return { ok: false, error: 'Preencha owner, repositório, branch e o Token do GitHub.' };
    }

    if (!/^[a-zA-Z0-9._-]+$/.test(owner) || !/^[a-zA-Z0-9._-]+$/.test(repo)) {
      return { ok: false, error: 'Nome de owner ou repositório inválido.' };
    }

    try {
      const res = await fetch(`https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`, {
        method: 'GET',
        headers: buildHeaders(token, false),
        cache: 'no-store',
      });
      if (!res.ok) {
        return { ok: false, error: mapGitHubError(res.status) };
      }
      const data = await res.json();
      const canPush = Boolean(data && data.permissions && data.permissions.push);
      if (!canPush) {
        return {
          ok: false,
          error: 'O token autenticou, mas não tem permissão de escrita (Contents: Read and write) neste repositório.',
        };
      }
      return {
        ok: true,
        repoFullName: data.full_name || `${owner}/${repo}`,
        defaultBranch: data.default_branch || branch,
      };
    } catch (err) {
      return { ok: false, error: 'Erro de rede ao validar no GitHub. Verifique sua conexão.' };
    }
  }

  /**
   * Busca o envelope criptografado mais recente.
   * Prioriza raw.githubusercontent.com (atualiza em segundos após o commit, sem esperar rebuild do Pages),
   * com fallback para ./data/latest.enc.json.
   */
  async function fetchCloudEnvelope() {
    const cfg = getAdminConfig();
    const bust = `t=${Date.now()}`;
    const candidates = [
      `https://raw.githubusercontent.com/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}/${encodeURIComponent(cfg.branch)}/${cfg.path}?${bust}`,
      `./${cfg.path}?${bust}`,
    ];

    let sawNetworkError = false;
    for (let i = 0; i < candidates.length; i++) {
      const url = candidates[i];
      try {
        const res = await fetch(url, { method: 'GET', cache: 'no-store' });
        if (res.status === 404) continue;
        if (!res.ok) {
          sawNetworkError = true;
          continue;
        }
        const json = await res.json();
        if (json && json.version === 1 && json.ciphertext) {
          return { exists: true, envelope: json, sourceUrl: url };
        }
      } catch (_) {
        sawNetworkError = true;
      }
    }

    return { exists: false, networkError: sawNetworkError };
  }

  async function publishCloudEnvelope(envelope, commitMessage) {
    const cfg = getAdminConfig();
    if (!cfg.token) {
      throw new Error('Modo Administrador não configurado. Informe o Token do GitHub.');
    }

    const apiUrl = `https://api.github.com/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}/contents/${cfg.path}`;

    // 1. Obtém SHA atual (se arquivo já existir)
    let currentSha = null;
    const getRes = await fetch(`${apiUrl}?ref=${encodeURIComponent(cfg.branch)}&t=${Date.now()}`, {
      method: 'GET',
      headers: buildHeaders(cfg.token, false),
      cache: 'no-store',
    });

    if (getRes.ok) {
      const current = await getRes.json();
      if (current && current.sha) currentSha = current.sha;
    } else if (getRes.status !== 404) {
      throw new Error(mapGitHubError(getRes.status));
    }

    // 2. Publica JSON criptografado em Base64
    const jsonText = JSON.stringify(envelope);
    const base64Content = utf8ToBase64(jsonText);

    const body = {
      message: String(commitMessage || `chore: atualiza dados do dashboard (${new Date().toISOString().slice(0, 16).replace('T', ' ')})`).slice(0, 180),
      content: base64Content,
      branch: cfg.branch,
    };
    if (currentSha) body.sha = currentSha;

    const putRes = await fetch(apiUrl, {
      method: 'PUT',
      headers: buildHeaders(cfg.token, true),
      body: JSON.stringify(body),
    });

    if (!putRes.ok) {
      throw new Error(mapGitHubError(putRes.status));
    }

    const result = await putRes.json();
    return {
      ok: true,
      commitSha: result && result.commit ? result.commit.sha : null,
      sizeBytes: jsonText.length,
      publishedAt: envelope.meta && envelope.meta.publishedAt ? envelope.meta.publishedAt : new Date().toISOString(),
    };
  }

  window.FatApp = window.FatApp || {};
  window.FatApp.cloud = {
    DEFAULT_REPO,
    getAdminConfig,
    saveAdminConfig,
    clearAdminConfig,
    isAdminEnabled,
    validateGitHubToken,
    fetchCloudEnvelope,
    publishCloudEnvelope,
  };
})();
