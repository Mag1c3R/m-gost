import {
  formatBibliography, formatFootnote, formatInText, fixTitleCase, todayRu, degreeFor, DEFAULT_OPTIONS, STANDARDS,
} from '../src/formatter.js';
import { extractPageMetadata } from '../src/extract.js';
import { fetchCrossref, mergeRecords, normalizeDoi, replaceWithCrossref } from '../src/crossref.js';
import { parseLegalTitle } from '../src/law.js';
import { parseRslCard } from '../src/cards.js';
import { findPdfPageRange } from '../src/pdfpages.js';
import { fetchIpsHead } from '../src/ips.js';
import { addSource, getSources } from '../src/store.js';

const $ = (sel) => document.querySelector(sel);
const form = $('#form');
const FIELDS = ['type', 'medium', 'authors', 'title', 'subtitle', 'journal', 'city', 'publisher', 'siteName',
  'year', 'volume', 'issue', 'pages', 'totalPages', 'isbn', 'doi', 'url', 'accessDate',
  'edition', 'series', 'lawKind', 'lawDate', 'lawNumber', 'lawEdition', 'lawAdoption',
  'thesisKind', 'specialty', 'degree', 'institution'];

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
  if (!form.elements.thesisKind.value) form.elements.thesisKind.value = 'dissertation';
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
  $('#titleLabel').textContent = type === 'law' ? 'Название акта' : 'Заглавие';
  $('#citedLabel').textContent = type === 'law' ? 'ст.' : 'с.';
}

function render() {
  applyTypeVisibility();
  const rec = readForm();
  $('#bib').textContent = formatBibliography(rec, options);
  $('#foot').textContent = formatFootnote(rec, options, $('#citedPage').value);
  $('#intext').textContent = formatInText(rec, options, $('#citedPage').value);
  $('#stdName').textContent = STANDARDS[options.standard] || STANDARDS[2018];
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
  $('#optStandard').value = STANDARDS[options.standard] ? options.standard : '2018';
  $('#optAdoption').checked = options.lawAdoption !== false;
}

function saveOptions() {
  options = {
    ...options,
    nbsp: $('#optNbsp').checked,
    includeDoi: $('#optDoi').checked,
    doiLabel: $('#optDoiColon').checked ? 'DOI: ' : 'DOI ',
    standard: $('#optStandard').value,
    lawAdoption: $('#optAdoption').checked,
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

/** ИПС pravo.gov.ru: вид акта и «принят … одобрен …» есть только в тексте, который грузится отдельно. */
async function enrichFromIps(rec, tab) {
  if (!rec.ipsNd || !tab) return;
  try {
    const [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: fetchIpsHead, args: [rec.ipsNd] });
    const got = res && res.result;
    if (!got) return;
    rec.lawRaw = `${got.kind ? `${got.kind} ` : ''}"${rec.lawRaw}"`;
    rec.lawBody = got.body;
  } catch (e) { /* без текста — останется название */ }
}

/** Разбор того, что страница отдала «сырым»: акты, карточки РГБ, степень по шифру, КАПС. */
function postProcess(rec) {
  if (rec.lawRaw) Object.assign(rec, parseLegalTitle(rec.lawRaw, rec.lawBody));
  if (rec.cardRaw) {
    const card = parseRslCard(rec.cardRaw);
    if (card) Object.assign(rec, card, { url: rec.url, siteName: '' });
  }
  if (rec.type === 'thesis' && !rec.degree) rec.degree = degreeFor(rec.specialty, rec.degreeLevel);
  rec.title = fixTitleCase(rec.title || '');
  // «НАЗВАНИЕ СБОРНИКА : сборник трудов конференции» (eLibrary) — капс снимаем с каждой части отдельно.
  if (rec.journal) rec.journal = rec.journal.split(' : ').map((p) => fixTitleCase(p)).join(' : ');
  return rec;
}

/** КиберЛенинка не указывает страницы — ищем их в колонтитулах PDF той же статьи. */
async function pagesFromPdf(rec, tab) {
  if (!tab || rec.type !== 'article' || form.elements.pages.value || !rec.pdfUrl) return false;
  setStatus('Ищу страницы в PDF…');
  try {
    const [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: findPdfPageRange, args: [rec.pdfUrl] });
    const found = res && res.result;
    if (!found) return false;
    form.elements.pages.value = found.text;
    render();
    setStatus(`Страницы ${found.text.replace('-', '–')} взяты из PDF — проверьте`, 'warn');
    return true;
  } catch (e) {
    return false;
  }
}

function statusFor(rec, error) {
  if (error) return [error, 'warn'];
  if (rec.type === 'law') {
    const noNumber = !/Конституция/i.test(rec.title || '') && (!rec.lawDate || !rec.lawNumber);
    return noNumber ? ['Нормативный акт · впишите дату и номер', 'warn'] : ['Нормативный акт — проверьте вид, дату и номер', 'ok'];
  }
  if (rec.authorsIncomplete) return ['Сайт показал не всех авторов — допишите', 'warn'];
  if (rec.type === 'thesis') {
    return rec.city ? ['Диссертация — проверьте степень и место защиты', 'ok'] : ['Диссертация · впишите город защиты', 'warn'];
  }
  if (rec.type === 'book' && !rec.totalPages) return ['Книга · впишите объём (сколько страниц)', 'warn'];
  if (rec.type === 'article' && !rec.pages) return ['Найдено на странице · впишите страницы', 'warn'];
  if (rec.type === 'article' || rec.type === 'book' || (rec.source || []).includes('json-ld')) {
    // Статья, книга или страница с разметкой schema.org (Википедия, новости) — данные надёжные.
    return ['Найдено на странице', 'ok'];
  }
  return ['Похоже на обычную страницу — проверьте поля', 'warn'];
}

async function init() {
  await loadOptions();
  refreshCount();
  const { rec, error, tab } = await readActiveTab();
  if (!error) await enrichFromIps(rec, tab);
  postProcess(rec);
  pageDoi = normalizeDoi(rec.doi);
  fillForm(rec);
  render();

  if (!error && rec.doi) await lookupDoi(rec);
  else setStatus(...statusFor(rec, error));
  if (!error) await pagesFromPdf({ ...rec, ...readForm(), pdfUrl: rec.pdfUrl }, tab);
}

// ---------- Список литературы ----------

async function refreshCount() {
  try { $('#listCount').textContent = (await getSources()).length; } catch (e) { /* нет хранилища */ }
}

async function addToList() {
  const res = await addSource(readForm());
  if (res.added) setStatus(`Добавлено в список · ${res.count}`, 'ok');
  else if (res.reason === 'duplicate') setStatus('Эта запись уже в списке', 'warn');
  else setStatus('Сначала заполните заглавие', 'warn');
  $('#listCount').textContent = res.count;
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
$('#addToList').addEventListener('click', addToList);
$('#openList').addEventListener('click', () => chrome.tabs.create({ url: chrome.runtime.getURL('list/list.html') }));
document.querySelectorAll('button.copy').forEach((btn) => {
  btn.addEventListener('click', () => copyFrom(btn.dataset.target, btn));
});
['#optStandard', '#optAdoption', '#optNbsp', '#optDoi', '#optDoiColon'].forEach((id) => $(id).addEventListener('change', saveOptions));

init();
