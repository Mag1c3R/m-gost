import { formatBibliography, formatFootnote, fixTitleCase, todayRu, DEFAULT_OPTIONS } from '../src/formatter.js';
import { extractPageMetadata } from '../src/extract.js';
import { fetchCrossref, mergeRecords, normalizeDoi, replaceWithCrossref } from '../src/crossref.js';

const $ = (sel) => document.querySelector(sel);
const form = $('#form');
const FIELDS = ['type', 'medium', 'authors', 'title', 'subtitle', 'journal', 'city', 'publisher', 'siteName',
  'year', 'volume', 'issue', 'pages', 'totalPages', 'isbn', 'doi', 'url', 'accessDate'];

let options = { ...DEFAULT_OPTIONS };

// ---------- Статус ----------

function setStatus(text, kind = '') {
  const el = $('#status');
  el.textContent = text;
  el.className = `status ${kind}`;
}

// ---------- Форма <-> запись ----------

function authorsToText(list) {
  return (list || []).map((a) => {
    if (typeof a === 'string') return a;
    return a.given ? `${a.family}, ${a.given}` : a.family;
  }).join('\n');
}

function fillForm(rec) {
  for (const name of FIELDS) {
    const el = form.elements[name];
    if (!el) continue;
    el.value = name === 'authors' ? authorsToText(rec.authors) : (rec[name] ?? '');
  }
  if (!form.elements.medium.value) form.elements.medium.value = 'electronic';
  if (!form.elements.type.value) form.elements.type.value = 'webpage';
  if (!form.elements.accessDate.value) form.elements.accessDate.value = todayRu();
}

function readForm() {
  const rec = {};
  for (const name of FIELDS) {
    const el = form.elements[name];
    if (el) rec[name] = el.value.trim();
  }
  rec.authors = rec.authors.split('\n').map((s) => s.trim()).filter(Boolean);
  return rec;
}

function applyTypeVisibility() {
  const type = form.elements.type.value;
  document.querySelectorAll('[data-for]').forEach((el) => {
    el.classList.toggle('hidden', !el.dataset.for.split(' ').includes(type));
  });
}

function render() {
  applyTypeVisibility();
  const rec = readForm();
  $('#bib').textContent = formatBibliography(rec, options);
  $('#foot').textContent = formatFootnote(rec, options, $('#citedPage').value);
}

// ---------- Копирование ----------

async function copyFrom(id, btn) {
  const text = $(`#${id}`).textContent;
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
  } catch (e) {
    const range = document.createRange();
    range.selectNodeContents($(`#${id}`));
    const sel = getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    document.execCommand('copy');
    sel.removeAllRanges();
  }
  const old = btn.textContent;
  btn.textContent = 'Скопировано';
  btn.classList.add('done');
  setTimeout(() => { btn.textContent = old; btn.classList.remove('done'); }, 1200);
}

// ---------- Настройки ----------

async function loadOptions() {
  try {
    const saved = await chrome.storage.sync.get('options');
    options = { ...DEFAULT_OPTIONS, ...(saved.options || {}) };
  } catch (e) { /* хранилище недоступно — используем умолчания */ }
  $('#optNbsp').checked = options.nbsp;
  $('#optDoi').checked = options.includeDoi;
  $('#optDoiColon').checked = options.doiLabel.includes(':');
}

function saveOptions() {
  options = {
    ...options,
    nbsp: $('#optNbsp').checked,
    includeDoi: $('#optDoi').checked,
    doiLabel: $('#optDoiColon').checked ? 'DOI: ' : 'DOI ',
  };
  chrome.storage.sync.set({ options }).catch(() => {});
  render();
}

// ---------- DOI ----------

// DOI, найденный на самой странице. Данные страницы относятся только к нему.
let pageDoi = '';

async function lookupDoi(base) {
  const doi = normalizeDoi(form.elements.doi.value || base?.doi);
  if (!doi) { setStatus('Введите DOI вида 10.xxxx/…', 'warn'); return; }
  setStatus('Ищу в Crossref…');
  try {
    const found = await fetchCrossref(doi);
    const current = base || readForm();
    // Тот же DOI, что на странице, — страница важнее, Crossref дополняет.
    // Другой DOI — это другая публикация: старые поля выбрасываем.
    const samePublication = pageDoi && doi.toLowerCase() === pageDoi.toLowerCase();
    const merged = samePublication ? mergeRecords(current, found) : replaceWithCrossref(current, found);
    merged.title = fixTitleCase(merged.title);
    fillForm(merged);
    render();
    setStatus('Дополнено по DOI из Crossref', 'ok');
  } catch (e) {
    const reason = e.name === 'AbortError' ? 'Crossref не ответил' : e.message;
    // Автопоиск при открытии: данные со страницы уже есть (у КиберЛенинки DOI часто нет в Crossref) —
    // это не ошибка, запись готова.
    if (base && base.title) setStatus(`Найдено на странице · ${reason}`, 'ok');
    else setStatus(reason, 'warn');
  }
}

// ---------- Чтение страницы ----------

async function readActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !/^https?:/.test(tab.url || '')) {
    return { error: 'Эту страницу прочитать нельзя — заполните поля вручную или введите DOI', rec: {} };
  }
  try {
    const [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: extractPageMetadata });
    return { rec: res.result || {}, tab };
  } catch (e) {
    return { error: 'Браузер не дал прочитать страницу — заполните поля вручную', rec: { url: tab.url, title: tab.title } };
  }
}

async function init() {
  await loadOptions();
  const { rec, error } = await readActiveTab();
  pageDoi = normalizeDoi(rec.doi);
  rec.title = fixTitleCase(rec.title || '');
  fillForm(rec);
  render();

  if (error) {
    setStatus(error, 'warn');
  } else if (rec.doi) {
    await lookupDoi(rec);
  } else if (rec.type === 'article' || rec.type === 'book' || (rec.source || []).includes('json-ld')) {
    // Статья, книга или страница с разметкой schema.org (Википедия, новости) — данные надёжные.
    setStatus('Найдено на странице', 'ok');
  } else {
    setStatus('Похоже на обычную страницу — проверьте поля', 'warn');
  }
}

// ---------- События ----------

form.addEventListener('input', render);
form.addEventListener('submit', (e) => e.preventDefault());
$('#citedPage').addEventListener('input', render);
$('#fixCase').addEventListener('click', () => {
  const t = form.elements.title;
  const fixed = fixTitleCase(t.value);
  // Заглавие не капсом — приводим «Каждое Слово С Заглавной», не трогая ВАК, iPhone и т. п.
  t.value = fixed !== t.value ? fixed : fixTitleCase(t.value, { force: true });
  render();
});
$('#lookupDoi').addEventListener('click', () => lookupDoi());
document.querySelectorAll('button.copy').forEach((btn) => {
  btn.addEventListener('click', () => copyFrom(btn.dataset.target, btn));
});
['#optNbsp', '#optDoi', '#optDoiColon'].forEach((id) => $(id).addEventListener('change', saveOptions));

init();
