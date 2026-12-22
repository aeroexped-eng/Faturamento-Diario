(function () {
  'use strict';

  const DB_NAME = 'faturamento-dash-db';
  const DB_VERSION = 1;
  const STORE_NAME = 'datasets';
  const LATEST_KEY = 'latest';
  const THEME_KEY = 'fat-theme';

  function openDb() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) {
        reject(new Error('IndexedDB indisponível neste navegador.'));
        return;
      }
      const req = window.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (event) => {
        const db = event.target.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('Falha ao abrir IndexedDB.'));
    });
  }

  async function saveDataset(dataset) {
    try {
      const db = await openDb();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(dataset, LATEST_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
      return true;
    } catch (err) {
      console.warn('Não foi possível salvar no IndexedDB:', err);
      return false;
    }
  }

  async function loadDataset() {
    try {
      const db = await openDb();
      const result = await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(LATEST_KEY);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => reject(req.error);
      });
      db.close();
      return result;
    } catch (err) {
      console.warn('Não foi possível ler o IndexedDB:', err);
      return null;
    }
  }

  async function clearDataset() {
    try {
      const db = await openDb();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).delete(LATEST_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
      return true;
    } catch (err) {
      console.warn('Não foi possível limpar o IndexedDB:', err);
      return false;
    }
  }

  function saveTheme(theme) {
    try {
      window.localStorage.setItem(THEME_KEY, theme);
    } catch (_) {
      // ignora erro em modo privado restrito
    }
  }

  function loadTheme() {
    try {
      const saved = window.localStorage.getItem(THEME_KEY);
      if (saved === 'dark' || saved === 'light') return saved;
    } catch (_) {
      // ignora
    }
    return 'light';
  }

  window.FatApp = window.FatApp || {};
  window.FatApp.storage = {
    saveDataset,
    loadDataset,
    clearDataset,
    saveTheme,
    loadTheme,
  };
})();
