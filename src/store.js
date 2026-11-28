// Список литературы («корзина») и настройки. Всё хранится в браузере пользователя:
// список — в chrome.storage.local, настройки — в chrome.storage.sync.

import { DEFAULT_OPTIONS, formatBibliography } from './formatter.js';

const KEY = 'sources';

export async function getSources() {
  const data = await chrome.storage.local.get(KEY);
  return Array.isArray(data[KEY]) ? data[KEY] : [];
}

export async function saveSources(list) {
  await chrome.storage.local.set({ [KEY]: list });
}

/** Добавляет запись; возвращает { added, count }. Одинаковые записи второй раз не добавляются. */
export async function addSource(rec) {
  const list = await getSources();
  const text = formatBibliography(rec, { nbsp: false });
  if (!text) return { added: false, count: list.length, reason: 'empty' };
  if (list.some((s) => formatBibliography(s.rec, { nbsp: false }) === text)) {
    return { added: false, count: list.length, reason: 'duplicate' };
  }
  list.push({ id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`, rec, added: Date.now() });
  await saveSources(list);
  return { added: true, count: list.length };
}

export async function loadOptions() {
  try {
    const saved = await chrome.storage.sync.get('options');
    return { ...DEFAULT_OPTIONS, ...(saved.options || {}) };
  } catch (e) {
    return { ...DEFAULT_OPTIONS };
  }
}
