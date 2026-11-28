// Поиск метаданных по DOI через открытый API Crossref и слияние со сведениями со страницы.

// Crossref отдаёт заглавия с JATS-разметкой (<i>, <sub>) и HTML-сущностями (&amp;).
// Тегом считаем только «<буква…>», чтобы не съесть «p < 0.05 and q > 1».
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—' };
const decode = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
  if (e[0] === '#') {
    const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return Number.isFinite(code) ? String.fromCodePoint(code) : m;
  }
  return ENTITIES[e.toLowerCase()] ?? m;
});
const stripTags = (s) => decode((s || '').replace(/<\/?[A-Za-z][\w:.-]*(?:\s[^<>]*)?\/?>/g, ''))
  .replace(/\s+/g, ' ').trim();

export function normalizeDoi(input) {
  const m = String(input || '').trim().match(/(10\.\d{4,9}\/[^\s"'<>]+)/i);
  return m ? m[1].replace(/[.,;)\]]+$/, '') : '';
}

export function mapCrossref(msg) {
  if (!msg) return null;
  const typeMap = {
    'journal-article': 'article', 'proceedings-article': 'article', 'book-chapter': 'article',
    'posted-content': 'article', book: 'book', monograph: 'book', 'edited-book': 'book',
  };
  const year = (msg.issued?.['date-parts']?.[0]?.[0]) || (msg.published?.['date-parts']?.[0]?.[0]) || '';
  return {
    type: typeMap[msg.type] || 'article',
    title: stripTags([].concat(msg.title || [])[0]),
    subtitle: stripTags([].concat(msg.subtitle || [])[0]),
    authors: (msg.author || []).filter((a) => a.family || a.name)
      .map((a) => ({ family: a.family || a.name, given: a.given || '' })),
    journal: stripTags([].concat(msg['container-title'] || [])[0]),
    year: year ? String(year) : '',
    volume: msg.volume || '',
    issue: msg.issue || '',
    pages: msg.page || '',
    doi: msg.DOI || '',
    publisher: msg.publisher || '',
    // «New York, NY» → «New York»: штат в месте издания по ГОСТу не нужен.
    city: (msg['publisher-location'] || '').replace(/,\s*[A-Z]{2}$/, ''),
    isbn: [].concat(msg.ISBN || [])[0] || '',
    url: msg.URL || '',
  };
}

export async function fetchCrossref(doi, { fetchImpl = fetch, timeoutMs = 8000 } = {}) {
  const id = normalizeDoi(doi);
  if (!id) throw new Error('Некорректный DOI');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetchImpl(`https://api.crossref.org/works/${encodeURIComponent(id)}`, {
      signal: ctrl.signal, headers: { Accept: 'application/json' },
    });
    if (res.status === 404) throw new Error('DOI не найден в Crossref');
    if (!res.ok) throw new Error(`Crossref ответил ${res.status}`);
    const data = await res.json();
    return mapCrossref(data.message);
  } finally {
    clearTimeout(timer);
  }
}

/** Данные со страницы важнее (они на языке оригинала), Crossref заполняет пустые поля. */
export function mergeRecords(page, extra) {
  if (!extra) return { ...page };
  const out = { ...page };
  for (const [k, v] of Object.entries(extra)) {
    if (k === 'url') continue; // ссылку оставляем ту, где пользователь читает статью
    const cur = out[k];
    const empty = cur == null || cur === '' || (Array.isArray(cur) && cur.length === 0);
    if (empty && v && !(Array.isArray(v) && !v.length)) out[k] = v;
  }
  // Если страница не поняла, что это статья, а Crossref знает журнал — это статья.
  if (out.type === 'webpage' && out.journal) out.type = 'article';
  if (!out.url && extra.url) out.url = extra.url;
  return out;
}

/**
 * Запись по другому DOI: всё берётся из Crossref, старые поля не переносятся,
 * иначе в записи смешаются две публикации. Сохраняются только вид ресурса и дата обращения.
 */
export function replaceWithCrossref(current, found) {
  return {
    ...found,
    medium: (current && current.medium) || 'electronic',
    accessDate: (current && current.accessDate) || '',
    url: found.url || '',
  };
}
