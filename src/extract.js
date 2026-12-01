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
  rec.pdfUrl = one('citation_pdf_url');

  // 6. Сайты, где нужные сведения есть только в тексте страницы.
  const host = location.hostname.replace(/^www\./, '');
  const bodyText = document.body ? document.body.innerText : '';
  const linesAfter = (label) => {
    const i = bodyText.indexOf(label);
    return i < 0 ? [] : bodyText.slice(i + label.length).split('\n').map((s) => s.trim()).filter(Boolean);
  };
  const field = (re) => ((bodyText.match(re) || [])[1] || '').trim();
  const lcFirst = (s) => s.charAt(0).toLowerCase() + s.slice(1);

  if (/(^|\.)(consultant|garant)\.ru$/.test(host) || /(^|\.)pravo\.gov\.ru$/.test(host)) {
    // Нормативный акт: заголовок и начало текста разбираются в окне расширения (src/law.js).
    // У Гаранта в h1 народное название («Закон об образовании»), официальное — в абзаце p.s_3;
    // на publication.pravo.gov.ru — в блоке .document-name.
    const official = document.querySelector(/garant/.test(host) ? 'p.s_3' : '.document-name');
    const h1 = document.querySelector('h1');
    let head = ((official || h1) && (official || h1).innerText.trim()) || document.title;
    const text = bodyText;
    // ИПС pravo.gov.ru: в странице только название, текст акта окно расширения запросит отдельно (src/ips.js).
    const nd = /pravo\.gov\.ru$/.test(host) && /\/proxy\/ips/.test(location.pathname) ? new URLSearchParams(location.search).get('nd') : '';
    if (nd) {
      rec.ipsNd = nd;
      head = document.title.trim();
    }
    const start = Math.max(0, text.indexOf(head.split('\n')[0]));
    rec.type = 'law';
    rec.lawRaw = head;
    rec.lawBody = text.slice(start, start + 3000);
    rec.authors = [];
    rec.year = '';
    rec.doi = '';
    rec.siteName = /consultant/.test(host) ? 'КонсультантПлюс'
      : /garant/.test(host) ? 'ГАРАНТ.РУ' : 'Официальный интернет-портал правовой информации';
    rec.source.push('law');
  } else if (/(^|\.)rsl\.ru$/.test(host) && /\/record\//.test(location.pathname)) {
    // Каталог РГБ: карточка целиком в заголовке вкладки, разбирается в src/cards.js.
    rec.cardRaw = document.title;
    rec.source.push('rsl');
  } else if (/(^|\.)elibrary\.ru$/.test(host)) {
    // eLibrary: метатегов нет. Авторы в нормальном регистре — в description, остальное — в тексте.
    const desc = (one('description') || '').split('\n').map((s) => s.trim()).filter(Boolean);
    if (desc[0] && !/^\d{4}$/.test(desc[0])) rec.authors = desc[0].split(/\s*,\s*/).filter(Boolean);
    rec.year = field(/Год издания:\s*(\d{4})/) || field(/Год:\s*(\d{4})/) || yearOf(desc[1]) || rec.year;
    rec.pages = field(/Страницы:\s*(\d+\s*[–—-]\s*\d+|\d+)/) || rec.pages;
    rec.volume = field(/Том:\s*(\d+)/) || rec.volume;
    rec.issue = field(/Номер:\s*(\d+(?:[ \t]*\(\d+\))?)/) || rec.issue;
    if (!rec.doi) rec.doi = cleanDoi(field(/DOI:\s*(10\.\d{4,9}\/\S+)/));
    const kind = field(/Тип:\s*([^\n]+?)(?:\s+Язык:|\n|$)/);
    const journal = linesAfter('ЖУРНАЛ:');
    const source = linesAfter('ИСТОЧНИК:');
    if (journal[0]) {
      rec.journal = journal[0];
      rec.type = 'article';
    } else if (source[0]) {
      // Сборник: «НАЗВАНИЕ СБОРНИКА» + «Сборник трудов … конференции. Город, 2021».
      let about = /^(Издательство|ISBN|КОНФЕРЕНЦИЯ)/i.test(source[1] || '') ? '' : (source[1] || '');
      about = about.replace(/\.\s*[^.]*?,?\s*\d{4}\s*$/, '').replace(/\.\s*$/, '');
      rec.journal = about ? `${source[0]} : ${lcFirst(about)}` : source[0];
      rec.type = 'article';
    } else if (/книга|монограф|учебн/i.test(kind)) {
      rec.type = 'book';
    }
    rec.source.push('elibrary');
  } else if (/(^|\.)dissercat\.com$/.test(host)) {
    const d = one('eprints.citation', 'description');
    const spec = d.match(/(\d+(?:\.\d+){2})\s*-\s*([^.]+)/);
    rec.type = 'thesis';
    rec.thesisKind = 'dissertation';
    rec.specialty = spec ? `${spec[1]} - ${spec[2].trim()}` : one('eprints.subjects');
    rec.degreeLevel = one('eprints.thesis_type');
    rec.institution = one('eprints.place_of_pub').replace(/([А-ЯЁ])\.([А-ЯЁ])\./g, '$1. $2.');
    rec.totalPages = one('eprints.pagerange');
    rec.siteName = 'disserCat : электронная библиотека диссертаций';
    rec.source.push('dissercat');
  } else if (/(^|\.)urait\.ru$/.test(host)) {
    // Юрайт: «КНИГА / Серия / Заглавие / Подзаголовок / 15-е издание / 2024 … Авторы: …».
    const lines = bodyText.split('\n').map((s) => s.trim()).filter(Boolean);
    const k = lines.indexOf('КНИГА');
    if (k >= 0) {
      const h1 = document.querySelector('h1');
      rec.series = lines[k + 1] || '';
      rec.title = (h1 && h1.innerText.trim()) || lines[k + 2] || rec.title;
      const after = lines.slice(k + 2, k + 9);
      const ti = after.indexOf(rec.title);
      const sub = ti >= 0 ? after[ti + 1] : '';
      // Сведения, относящиеся к заглавию, по ГОСТу пишутся со строчной: «: учебник и практикум для вузов».
      if (sub && !/издание$|^\d{4}$/.test(sub)) rec.subtitle = lcFirst(sub);
      rec.edition = after.find((s) => /^\d+-е издание$/.test(s)) || '';
      if (/^1-е/.test(rec.edition)) rec.edition = '';
      rec.year = after.find((s) => /^\d{4}$/.test(s)) || rec.year;
    }
    const names = [];
    for (const l of linesAfter('Авторы:')) {
      const m = l.match(/^([А-ЯЁ][а-яё-]+\s+[А-ЯЁ]\.(?:\s*[А-ЯЁ]\.)?)/);
      if (!m) { if (/^\+\s*ещё/.test(l)) rec.authorsIncomplete = true; break; }
      names.push(m[1]);
    }
    if (names.length) rec.authors = names;
    rec.type = 'book';
    rec.city = 'Москва';
    rec.publisher = 'Издательство Юрайт';
    rec.siteName = 'Образовательная платформа Юрайт';
    rec.source.push('urait');
  }

  if (!rec.type) rec.type = rec.journal ? 'article' : (rec.isbn ? 'book' : 'webpage');
  if (!rec.source.length) rec.source.push('page');
  return rec;
}
