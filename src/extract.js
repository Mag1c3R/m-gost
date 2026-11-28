// Извлечение метаданных со страницы.
// Функция внедряется во вкладку через chrome.scripting.executeScript({ func }),
// поэтому она должна быть самодостаточной: никаких импортов и внешних переменных.

export function extractPageMetadata() {
  const q = (name) => Array.from(
    document.querySelectorAll(`meta[name="${name}" i], meta[property="${name}" i]`),
  ).map((m) => (m.getAttribute('content') || '').trim()).filter(Boolean);
  const one = (...names) => {
    for (const n of names) { const v = q(n)[0]; if (v) return v; }
    return '';
  };
  const yearOf = (s) => ((s || '').match(/(1[5-9]\d\d|20\d\d)/) || [])[1] || '';
  const DOI_RE = /\b(10\.\d{4,9}\/[^\s"'<>]+)/i;
  const cleanDoi = (s) => {
    const m = (s || '').replace(/^doi:\s*/i, '').match(DOI_RE);
    return m ? m[1].replace(/[.,;)\]]+$/, '') : '';
  };

  const rec = { source: [] };

  // 1. Highwire Press (citation_*) — их ставят КиберЛенинка, OJS-журналы, большинство издательств.
  let authors = q('citation_author');
  if (!authors.length) {
    const joined = one('citation_authors');
    if (joined) authors = joined.split(/\s*;\s*/).filter(Boolean);
  }
  rec.title = one('citation_title');
  if (rec.title) rec.source.push('citation');
  rec.journal = one('citation_journal_title', 'citation_conference_title', 'citation_inbook_title');
  rec.year = yearOf(one('citation_publication_date', 'citation_date', 'citation_year', 'citation_online_date'));
  rec.volume = one('citation_volume');
  rec.issue = one('citation_issue');
  const first = one('citation_firstpage');
  const last = one('citation_lastpage');
  rec.pages = first && last && first !== last ? `${first}-${last}` : first;
  rec.doi = cleanDoi(one('citation_doi'));
  rec.publisher = one('citation_publisher', 'DC.publisher');
  rec.isbn = one('citation_isbn');
  if (one('citation_book_title') && !rec.journal) rec.type = 'book';

  // 2. Dublin Core и PRISM — запасной вариант.
  if (!rec.title) rec.title = one('DC.title', 'dc.title');
  if (!authors.length) authors = q('DC.creator');
  if (!rec.journal) rec.journal = one('prism.publicationName', 'DC.source', 'dc.source');
  if (!rec.year) rec.year = yearOf(one('prism.publicationDate', 'DC.date', 'dc.date', 'DC.issued'));
  if (!rec.volume) rec.volume = one('prism.volume');
  if (!rec.issue) rec.issue = one('prism.number');
  if (!rec.pages) {
    const s = one('prism.startingPage');
    const e = one('prism.endingPage');
    rec.pages = s && e ? `${s}-${e}` : s;
  }
  if (!rec.doi) rec.doi = cleanDoi(one('prism.doi', 'DC.identifier', 'dc.identifier', 'bepress_citation_doi'));

  // Похоже ли на научную публикацию. Без этого DOI из текста не ищем: на обычной странице
  // (Википедия, блог) первый DOI в тексте — это ссылка из списка литературы, а не сама страница.
  let scholarly = rec.source.includes('citation') || !!one('DC.title', 'dc.title', 'prism.publicationName');

  // 3. JSON-LD (schema.org).
  try {
    const nodes = [];
    document.querySelectorAll('script[type="application/ld+json"]').forEach((s) => {
      try {
        const data = JSON.parse(s.textContent);
        const walk = (d) => {
          if (!d) return;
          if (Array.isArray(d)) d.forEach(walk);
          else if (typeof d === 'object') { nodes.push(d); walk(d['@graph']); walk(d.mainEntity); }
        };
        walk(data);
      } catch (e) { /* битый JSON-LD — пропускаем */ }
    });
    const typeOf = (n) => [].concat(n['@type'] || []).join(' ');
    const node = nodes.find((n) => /ScholarlyArticle|Article|Book|Chapter|Thesis|Report/.test(typeOf(n)));
    if (node) {
      rec.source.push('json-ld');
      if (/ScholarlyArticle|Book|Chapter|Thesis|Report/.test(typeOf(node))) scholarly = true;
      const name = (x) => (typeof x === 'string' ? x : x && (x.name || [x.familyName, x.givenName].filter(Boolean).join(', ')));
      if (!rec.title) {
        // headline бывает кратким описанием (так у Википедии), поэтому берём то поле,
        // которое совпадает с заголовком вкладки.
        const pageTitle = (one('og:title', 'twitter:title') || document.title || '').toLowerCase();
        const cands = [node.headline, node.name].filter((v) => typeof v === 'string' && v.trim());
        rec.title = cands.find((v) => pageTitle.includes(v.trim().toLowerCase())) || cands[0] || '';
      }
      if (!authors.length && node.author) {
        // Организации («Contributors to Wikimedia projects», редакция) не авторы в смысле ГОСТа.
        authors = [].concat(node.author)
          .filter((a) => !(a && typeof a === 'object' && /Organization/.test([].concat(a['@type'] || []).join(' '))))
          .map(name).filter(Boolean);
      }
      const part = node.isPartOf || {};
      const periodical = [].concat(part).find(Boolean) || {};
      if (!rec.journal && /ScholarlyArticle/.test(typeOf(node))) {
        rec.journal = name(periodical.isPartOf) || name(periodical) || '';
      }
      if (!rec.year) rec.year = yearOf(node.datePublished || node.dateCreated || '');
      if (!rec.volume && periodical.volumeNumber) rec.volume = String(periodical.volumeNumber);
      if (!rec.issue && periodical.issueNumber) rec.issue = String(periodical.issueNumber);
      if (!rec.pages && node.pageStart) rec.pages = node.pageEnd ? `${node.pageStart}-${node.pageEnd}` : String(node.pageStart);
      if (/\bBook\b/.test(typeOf(node)) && !rec.type) {
        rec.type = 'book';
        if (!rec.isbn && node.isbn) rec.isbn = String(node.isbn);
        if (!rec.publisher && node.publisher) rec.publisher = name(node.publisher) || '';
      }
    }
  } catch (e) { /* ничего */ }

  // 4. DOI в тексте страницы, если в метатегах его нет (только для научных публикаций).
  if (!rec.doi && scholarly) {
    const link = Array.from(document.querySelectorAll('a[href*="doi.org/10."]'))[0];
    if (link) rec.doi = cleanDoi(link.getAttribute('href'));
  }
  if (!rec.doi && scholarly && document.body) {
    const text = document.body.innerText.slice(0, 200000);
    // «DOI: 10.…», «DOI 10.…» и «DOI https://doi.org/10.…» (так у Springer).
    const m = text.match(/\bDOI:?\s*(?:https?:\/\/(?:dx\.)?doi\.org\/)?(10\.\d{4,9}\/\S+)/i);
    if (m) rec.doi = cleanDoi(m[1]);
  }

  // 5. Общие сведения о странице.
  rec.authors = authors;
  rec.siteName = one('og:site_name', 'application-name') || location.hostname.replace(/^www\./, '');
  // Википедия: автора нет, год создания статьи не нужен, сайт — по образцу из методичек.
  if (/(^|\.)wikipedia\.org$/.test(location.hostname)) {
    const ru = /^ru\./.test(location.hostname);
    rec.authors = [];
    rec.year = '';
    rec.doi = '';
    rec.siteName = ru ? 'Википедия : свободная энциклопедия' : 'Wikipedia : the free encyclopedia';
  }
  if (!rec.title) rec.title = one('og:title', 'twitter:title') || document.title || '';
  if (!rec.title) rec.title = '';
  const canonical = document.querySelector('link[rel="canonical"]');
  let url = (canonical && canonical.href) || location.href;
  try {
    const u = new URL(url);
    u.hash = '';
    Array.from(u.searchParams.keys()).filter((k) => /^utm_|^yclid$|^fbclid$|^gclid$/i.test(k))
      .forEach((k) => u.searchParams.delete(k));
    url = u.toString();
  } catch (e) { /* оставляем как есть */ }
  rec.url = url;
  if (!rec.type) rec.type = rec.journal ? 'article' : (rec.isbn ? 'book' : 'webpage');
  if (!rec.source.length) rec.source.push('page');
  return rec;
}
