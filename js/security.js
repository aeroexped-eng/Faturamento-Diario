(function () {
  'use strict';

  /**
   * Hash PBKDF2-SHA256 (310.000 iterações) com salt aleatório de 16 bytes.
   * A senha real NUNCA é armazenada em texto puro neste repositório.
   */
  const ACCESS_HASH_CONFIG = Object.freeze({
    saltB64: 'wrQ3s6CTx114ZwE0QVvuiw==',
    hashHex: 'e7410c0ac2481957a128e1e47b4a375f869e9366dabd7259a5b7e5f4c8486f9f',
    iterations: 310000,
  });

  const LOCK_STORAGE_KEY = 'fat-auth-lock-v1';
  const MAX_ATTEMPTS = 5;
  const LOCK_DURATION_MS = 30 * 1000;

  const SCRIPT_PATTERNS = [
    /[<>]/,
    /javascript\s*:/i,
    /vbscript\s*:/i,
    /data\s*:\s*text\/html/i,
    /\bon[a-z]+\s*=/i,
    /<\s*\/?\s*script/i,
    /[\x00-\x1F\x7F]/,
  ];

  // Permite letras Unicode (acentos), números, espaço, ponto, hífen e apóstrofo simples
  const SAFE_NAME_REGEX = /^[\p{L}\p{N} .'\-]+$/u;

  function isWebCryptoAvailable() {
    return Boolean(window.crypto && window.crypto.subtle && typeof TextEncoder !== 'undefined');
  }

  function hasDangerousScriptPattern(value) {
    const s = String(value ?? '');
    return SCRIPT_PATTERNS.some((re) => re.test(s));
  }

  function validateViewerName(raw) {
    const str = String(raw ?? '').trim().replace(/\s+/g, ' ');
    if (!str) {
      return { ok: false, error: 'Informe seu nome para acessar o painel.' };
    }
    if (str.length < 2 || str.length > 60) {
      return { ok: false, error: 'O nome deve ter entre 2 e 60 caracteres.' };
    }
    if (hasDangerousScriptPattern(raw) || /["`\\\/;(){}[\]]/.test(str)) {
      return { ok: false, error: 'Caracteres não permitidos detectados no nome.' };
    }
    if (!SAFE_NAME_REGEX.test(str)) {
      return { ok: false, error: 'Use apenas letras, números, espaços, ponto ou hífen no nome.' };
    }
    return { ok: true, value: str };
  }

  function validatePasswordInput(raw) {
    const str = String(raw ?? '');
    if (!str) {
      return { ok: false, error: 'Informe a senha de acesso.' };
    }
    if (str.length > 64) {
      return { ok: false, error: 'A senha excede o limite de 64 caracteres.' };
    }
    if (hasDangerousScriptPattern(str)) {
      return { ok: false, error: 'Entrada bloqueada: caracteres de script ou controle não são permitidos.' };
    }
    return { ok: true, value: str };
  }

  function bytesToHex(bytes) {
    let hex = '';
    for (let i = 0; i < bytes.length; i++) {
      hex += bytes[i].toString(16).padStart(2, '0');
    }
    return hex;
  }

  function hexToBytes(hex) {
    const clean = String(hex || '').trim();
    const out = new Uint8Array(clean.length / 2);
    for (let i = 0; i < out.length; i++) {
      out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
    }
    return out;
  }

  function bytesToBase64(bytes) {
    const chunkSize = 0x8000;
    let binary = '';
    for (let i = 0; i < bytes.length; i += chunkSize) {
      const slice = bytes.subarray(i, i + chunkSize);
      binary += String.fromCharCode.apply(null, slice);
    }
    return btoa(binary);
  }

  function base64ToBytes(b64) {
    const binary = atob(b64);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      out[i] = binary.charCodeAt(i);
    }
    return out;
  }

  /**
   * Comparação em tempo constante entre dois Uint8Array de mesmo tamanho.
   */
  function timingSafeEqual(a, b) {
    if (!a || !b || a.length !== b.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i++) {
      diff |= a[i] ^ b[i];
    }
    return diff === 0;
  }

  async function derivePbkdf2Bits(password, saltBytes, iterations) {
    const enc = new TextEncoder();
    const keyMaterial = await window.crypto.subtle.importKey(
      'raw',
      enc.encode(password),
      { name: 'PBKDF2' },
      false,
      ['deriveBits']
    );
    const bits = await window.crypto.subtle.deriveBits(
      {
        name: 'PBKDF2',
        salt: saltBytes,
        iterations,
        hash: 'SHA-256',
      },
      keyMaterial,
      256
    );
    return new Uint8Array(bits);
  }

  async function deriveAesKey(password, saltBytes, iterations, usages) {
    const enc = new TextEncoder();
    const keyMaterial = await window.crypto.subtle.importKey(
      'raw',
      enc.encode(password),
      { name: 'PBKDF2' },
      false,
      ['deriveKey']
    );
    return window.crypto.subtle.deriveKey(
      {
        name: 'PBKDF2',
        salt: saltBytes,
        iterations,
        hash: 'SHA-256',
      },
      keyMaterial,
      { name: 'AES-GCM', length: 256 },
      false,
      usages
    );
  }

  async function verifyAccessPassword(password) {
    if (!isWebCryptoAvailable()) {
      throw new Error('Criptografia Web Crypto indisponível neste navegador.');
    }
    const saltBytes = base64ToBytes(ACCESS_HASH_CONFIG.saltB64);
    const derived = await derivePbkdf2Bits(password, saltBytes, ACCESS_HASH_CONFIG.iterations);
    const expected = hexToBytes(ACCESS_HASH_CONFIG.hashHex);
    return timingSafeEqual(derived, expected);
  }

  async function encryptDataset(dataset, password, meta) {
    if (!isWebCryptoAvailable()) {
      throw new Error('Web Crypto API indisponível para criptografar os dados.');
    }
    const salt = window.crypto.getRandomValues(new Uint8Array(16));
    const iv = window.crypto.getRandomValues(new Uint8Array(12));
    const iterations = ACCESS_HASH_CONFIG.iterations;
    const key = await deriveAesKey(password, salt, iterations, ['encrypt']);

    const payloadJson = JSON.stringify(dataset);
    const plainBytes = new TextEncoder().encode(payloadJson);
    const cipherBuf = await window.crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      key,
      plainBytes
    );

    const safeMeta = meta || {};
    return {
      version: 1,
      alg: 'AES-GCM',
      kdf: 'PBKDF2-SHA256',
      iterations,
      salt: bytesToBase64(salt),
      iv: bytesToBase64(iv),
      ciphertext: bytesToBase64(new Uint8Array(cipherBuf)),
      meta: {
        publishedAt: new Date().toISOString(),
        publishedBy: String(safeMeta.publishedBy || 'Administrador').slice(0, 60),
        sourceName: String(safeMeta.sourceName || 'Base atualizada').slice(0, 80),
      },
    };
  }

  async function decryptDataset(envelope, password) {
    if (!isWebCryptoAvailable()) {
      throw new Error('Web Crypto API indisponível para descriptografar os dados.');
    }
    if (
      !envelope ||
      envelope.version !== 1 ||
      envelope.alg !== 'AES-GCM' ||
      typeof envelope.salt !== 'string' ||
      typeof envelope.iv !== 'string' ||
      typeof envelope.ciphertext !== 'string'
    ) {
      throw new Error('Formato do arquivo em nuvem inválido ou incompatível.');
    }

    const salt = base64ToBytes(envelope.salt);
    const iv = base64ToBytes(envelope.iv);
    const ciphertext = base64ToBytes(envelope.ciphertext);
    const iterations = Number(envelope.iterations) || ACCESS_HASH_CONFIG.iterations;

    const key = await deriveAesKey(password, salt, iterations, ['decrypt']);
    let plainBuf;
    try {
      plainBuf = await window.crypto.subtle.decrypt(
        { name: 'AES-GCM', iv },
        key,
        ciphertext
      );
    } catch (_) {
      throw new Error('Não foi possível descriptografar os dados com a senha informada.');
    }

    const text = new TextDecoder().decode(plainBuf);
    const dataset = JSON.parse(text);
    if (!dataset || typeof dataset !== 'object' || !dataset.annual10RA) {
      throw new Error('Conteúdo descriptografado está incompleto.');
    }
    return dataset;
  }

  // ---------------- Controle de tentativas (anti-força bruta) ----------------
  function readLockState() {
    try {
      const raw = window.sessionStorage.getItem(LOCK_STORAGE_KEY);
      if (!raw) return { fails: 0, lockedUntil: 0 };
      const parsed = JSON.parse(raw);
      return {
        fails: Number(parsed.fails) || 0,
        lockedUntil: Number(parsed.lockedUntil) || 0,
      };
    } catch (_) {
      return { fails: 0, lockedUntil: 0 };
    }
  }

  function writeLockState(state) {
    try {
      window.sessionStorage.setItem(LOCK_STORAGE_KEY, JSON.stringify(state));
    } catch (_) {
      // ignora em modo privado restrito
    }
  }

  function getLockoutRemainingMs() {
    const st = readLockState();
    const diff = st.lockedUntil - Date.now();
    return diff > 0 ? diff : 0;
  }

  function recordFailedAttempt() {
    const st = readLockState();
    const fails = st.fails + 1;
    if (fails >= MAX_ATTEMPTS) {
      const next = { fails: 0, lockedUntil: Date.now() + LOCK_DURATION_MS };
      writeLockState(next);
      return { locked: true, remainingMs: LOCK_DURATION_MS, attemptsLeft: 0 };
    }
    writeLockState({ fails, lockedUntil: 0 });
    return { locked: false, remainingMs: 0, attemptsLeft: MAX_ATTEMPTS - fails };
  }

  function resetFailedAttempts() {
    try {
      window.sessionStorage.removeItem(LOCK_STORAGE_KEY);
    } catch (_) {
      // ignora
    }
  }

  window.FatApp = window.FatApp || {};
  window.FatApp.security = {
    isWebCryptoAvailable,
    hasDangerousScriptPattern,
    validateViewerName,
    validatePasswordInput,
    verifyAccessPassword,
    encryptDataset,
    decryptDataset,
    getLockoutRemainingMs,
    recordFailedAttempt,
    resetFailedAttempts,
    bytesToBase64,
    bytesToHex,
  };
})();
