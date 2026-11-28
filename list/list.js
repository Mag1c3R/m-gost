import { formatBibliography } from '../src/formatter.js';
import { getSources, saveSources, loadOptions } from '../src/store.js';
import { sortSources } from '../src/sort.js';
import { makeDocx } from '../src/docx.js';

const $ = (s) => document.querySelector(s);
let options = {};
let sources = [];

const TYPE_NAMES = { article: 'Статья', book: 'Книга', webpage: 'Сайт', law: 'Нормативный акт', thesis: 'Диссертация' };

function toast(text, kind = '') {
  const el = $('#toast');
  el.textContent = text;
  el.className = `toast ${kind}`;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => { el.textContent = ''; }, 2500);
}

const entries = () => sources.map((s) => formatBibliography(s.rec, options)).filter(Boolean);

function renderList() {
  $('#count').textContent = sources.length;
  $('#empty').classList.toggle('hidden', sources.length > 0);
  ['#sortGost', '#copyAll', '#downloadDocx', '#clearAll'].forEach((id) => { $(id).disabled = !sources.length; });
  const ol = $('#items');
  ol.textContent = '';
  sources.forEach((s, i) => {
    const li = document.createElement('li');
    li.className = 'item';
    li.innerHTML = `<span class="num">${i + 1}.</span><div><span class="type"></span><div class="text"></div></div>
      <div class="acts"><button data-act="up" title="Выше">↑</button><button data-act="down" title="Ниже">↓</button><button data-act="del" title="Удалить">✕</button></div>`;
    li.querySelector('.type').textContent = TYPE_NAMES[s.rec.type] || '';
    li.querySelector('.text').textContent = formatBibliography(s.rec, options);
    li.querySelector('[data-act="up"]').disabled = i === 0;
    li.querySelector('[data-act="down"]').disabled = i === sources.length - 1;
    li.addEventListener('click', (e) => {
      const act = e.target.dataset && e.target.dataset.act;
      if (act) move(i, act);
    });
    ol.appendChild(li);
  });
}

async function move(i, act) {
  if (act === 'del') sources.splice(i, 1);
  if (act === 'up' && i > 0) [sources[i - 1], sources[i]] = [sources[i], sources[i - 1]];
  if (act === 'down' && i < sources.length - 1) [sources[i + 1], sources[i]] = [sources[i], sources[i + 1]];
  await saveSources(sources);
  renderList();
}

$('#sortGost').addEventListener('click', async () => {
  sources = sortSources(sources, options);
  await saveSources(sources);
  renderList();
  toast('Упорядочено: акты → русскоязычные → иностранные');
});

$('#copyAll').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(entries().map((e, i) => `${i + 1}. ${e}`).join('\n'));
    toast('Список скопирован');
  } catch (e) {
    toast('Не удалось скопировать', 'warn');
  }
});

$('#downloadDocx').addEventListener('click', () => {
  const bytes = makeDocx(entries());
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'Список литературы.docx';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  toast('Файл .docx сохранён');
});

$('#clearAll').addEventListener('click', async () => {
  if (!confirm(`Удалить все записи из списка (${sources.length})?`)) return;
  sources = [];
  await saveSources(sources);
  renderList();
});

chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area === 'local' && changes.sources) { sources = changes.sources.newValue || []; renderList(); }
  if (area === 'sync' && changes.options) { options = await loadOptions(); renderList(); }
});

(async function init() {
  options = await loadOptions();
  sources = await getSources();
  renderList();
}());
