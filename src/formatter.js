// M-GOST — форматирование библиографических записей.
// Список литературы: ГОСТ Р 7.0.100-2018, ссылки на сетевые ресурсы: ГОСТ Р 7.0.108-2022.
// Подстрочная ссылка: упрощённая форма по ГОСТ Р 7.0.5-2008.
// Модуль без зависимостей от браузера — его можно тестировать в Node.

const NBSP = '\u00A0';
const DASH = '—';
const RANGE = '–';

// Настройки по умолчанию. Если вуз требует иначе — меняется здесь или в окне настроек.
export const DEFAULT_OPTIONS = {
  nbsp: true,          // неразрывные пробелы в инициалах и перед тире
  includeDoi: true,    // добавлять DOI в конец записи
  doiLabel: 'DOI: ',   // в ГОСТе встречаются и «DOI », и «DOI: » — оставлено настраиваемым
};

const CYR = /[А-Яа-яЁё]/;

/**
 * Язык записи — язык документа, поэтому решает заглавие.
 * Журнал и сайт учитываются, только если заглавия нет: английская статья
 * на КиберЛенинке или в «Вестнике …» описывается по-английски.
 */
export function detectLang(rec) {
  const title = String(rec.title || '');
  if (/[A-Za-zА-Яа-яЁё]/.test(title)) return CYR.test(title) ? 'ru' : 'en';
  const sample = [rec.journal, rec.siteName].filter(Boolean).join(' ');
  return CYR.test(sample) || !sample ? 'ru' : 'en';
}

const L = {
  ru: {
    etAl: '[и др.]', text: 'Текст', electronic: 'электронный', print: 'непосредственный',
    vol: 'Т.', no: '№', p: 'С.', pp: 'с.', accessed: 'дата обращения', site: '[сайт]',
  },
  en: {
    etAl: '[et al.]', text: 'Text', electronic: 'electronic', print: 'unmediated',
    vol: 'Vol.', no: 'no.', p: 'P.', pp: 'p.', accessed: 'date of access', site: '[site]',
  },
};

// ---------- Авторы ----------

const INITIALS_RE = /^([A-Za-zА-Яа-яЁё]{1,2}\.(?:-?[A-Za-zА-Яа-яЁё]{1,2}\.)*)+$/;

function isInitialsToken(t) {
  return INITIALS_RE.test(t.replace(/\s+/g, ''));
}

/**
 * Разбирает имя автора в {family, given}.
 * Понимает: {family, given}; «Иванов, Иван Иванович»; «Иванов И. И.»; «И. И. Иванов»;
 * «Иванов Иван Иванович» (порядок РИНЦ); «John A. Smith» (латиница: имя впереди).
 */
export function parseAuthor(input) {
  if (!input) return null;
  if (typeof input === 'object') {
    const family = (input.family || '').trim();
    const given = (input.given || '').trim();
    if (!family && !given) return null;
    return { family: family || given, given: family ? given : '' };
  }
  let s = String(input).replace(/\s+/g, ' ').trim();
  if (!s) return null;
  if (s.includes(',')) {
    const [family, ...rest] = s.split(',');
    return { family: family.trim(), given: rest.join(' ').trim() };
  }
  // «Иванов И.И.» / «Иванов И. И.» / «И.И. Иванов»
  const m1 = s.match(/^(\S+)\s+((?:[A-Za-zА-Яа-яЁё]{1,2}\.\s?-?)+)$/);
  if (m1 && isInitialsToken(m1[2])) return { family: m1[1], given: m1[2].trim() };
  const m2 = s.match(/^((?:[A-Za-zА-Яа-яЁё]{1,2}\.\s?-?)+)\s*(\S+)$/);
  if (m2 && isInitialsToken(m2[1])) return { family: m2[2], given: m2[1].trim() };

  const parts = s.split(' ');
  if (parts.length === 1) return { family: s, given: '' };
  if (CYR.test(s)) {
    // В российских базах обычно «Фамилия Имя Отчество».
    return { family: parts[0], given: parts.slice(1).join(' ') };
  }
  // Латиница: «Given Middle Family».
  return { family: parts[parts.length - 1], given: parts.slice(0, -1).join(' ') };
}

const DIGRAPHS = new Set(['Ch', 'Kh', 'Ph', 'Sh', 'Th', 'Ts', 'Ya', 'Yu', 'Zh']);

/** «Иван Иванович» → ["И.", "И."]; «Жан-Поль» → ["Ж.-П."]; «И.И.» → ["И.", "И."] */
export function initialsOf(given) {
  if (!given) return [];
  const g = given.replace(/\./g, '. ').replace(/\s+/g, ' ').trim();
  return g.split(' ').filter(Boolean).map((word) =>
    word.replace(/\.$/, '').split('-').filter(Boolean)
      .map((p) => {
        const ch = p.charAt(0).toUpperCase();
        // Двухбуквенные латинские инициалы бывают только такие (Th., Yu., Zh. …);
        // имена вроде Al, Ed, Jo сокращаются до одной буквы.
        return (DIGRAPHS.has(p) ? p : ch) + '.';
      }).join('-'));
}

function sp(opt) { return opt.nbsp ? NBSP : ' '; }

/** «Иванов, И. И.» — заголовок записи */
function headingName(a, opt) {
  const ini = initialsOf(a.given).join(sp(opt));
  return ini ? `${a.family}, ${ini}` : a.family;
}

/** «И. И. Иванов» — сведения об ответственности */
function respName(a, opt) {
  const ini = initialsOf(a.given).join(sp(opt));
  return ini ? `${ini}${sp(opt)}${a.family}` : a.family;
}

/** «Иванов И. И.» — подстрочная ссылка */
function footnoteName(a, opt) {
  const ini = initialsOf(a.given).join(sp(opt));
  return ini ? `${a.family}${sp(opt)}${ini}` : a.family;
}

// ---------- Утилиты пунктуации ----------

// \s в JS захватывает и неразрывный пробел, поэтому схлопываем только обычные пробельные символы.
const WS = /[ \t\r\n\f\v]+/g;

function clean(v) {
  return v == null ? '' : String(v).replace(WS, ' ').replace(/^[ \u00A0]+|[ \u00A0]+$/g, '');
}

/** Убирает конечную точку, чтобы не получить «..» перед разделителем */
function noDot(s) {
  return clean(s).replace(/[. \u00A0]+$/, '');
}

/** Склеивает области записи через «. — » */
function areas(list, opt) {
  const sep = `.${sp(opt)}${DASH} `;
  return list.map(noDot).filter(Boolean).join(sep);
}

export function normalizePages(p) {
  // «С. 45», «pp 1-9» — префикс; «С1–С9», «P123» — сами номера страниц, их не трогаем.
  const s = clean(p).replace(/^(pp|стр|с|c|p)(?:\.\s*|\s+)/i, '');
  if (!s) return '';
  return s.replace(/\s*[-‐‑‒–—]\s*/g, RANGE);
}

// Аббревиатуры, которые после снятия капса возвращаются как были. Английские слова,
// совпадающие с обычными (IT, US, WHO), сюда не входят — их не отличить.
const ABBR = new Map([
  'ВАК', 'РФ', 'СССР', 'США', 'ООН', 'РАН', 'МГУ', 'СПбГУ', 'ВШЭ', 'НИУ', 'ЕГЭ', 'ОГЭ', 'ВКР', 'ЖКХ',
  'ФЗ', 'НКО', 'СМИ', 'ЕС', 'СНГ', 'ЕАЭС', 'ВОЗ', 'ФГОС', 'РИНЦ', 'МВД', 'ФСБ', 'ЦБ', 'ВВП', 'ИИ', 'ИКТ',
  'ГОСТ', 'КПРФ', 'ЛДПР', 'ЧС', 'ПАО', 'ООО', 'НИОКР', 'ВПК', 'АПК', 'ТЭК', 'ВТО', 'НАТО', 'ШОС', 'БРИКС',
  'COVID', 'SARS', 'HIV', 'AIDS', 'DNA', 'RNA', 'GDP', 'NATO', 'UNESCO', 'USA', 'UK', 'EU', 'AI', 'ICT', 'BRICS',
].map((a) => [a.toUpperCase(), a]));

// Собственные имена, которые чаще всего встречаются в заглавиях: возвращаем заглавную букву.
// Только формы существительных: «российский», «московский» и т. п. пишутся со строчной.
const PROPER = new RegExp('^(?:' + [
  'росси(?:я|и|ю|ей)', 'москв(?:а|ы|е|у|ой)', 'санкт', 'петербург(?:а|е|у|ом)?', 'сибир(?:ь|и|ью)',
  'урал(?:а|е|у|ом)?', 'кавказ(?:а|е|у|ом)?', 'крым(?:а|е|у|ом)?', 'европ(?:а|ы|е|у|ой)',
  'кита(?:й|я|ю|е|ем)', 'арктик(?:а|и|е|у|ой)', 'russia', 'moscow', 'europe', 'china', 'siberia',
].join('|') + ')$', 'i');
const ROMAN = /^(?=[MDCLXVI])M*(C[MD]|D?C{0,3})(X[CL]|L?X{0,3})(I[XV]|V?I{0,3})$/;

// Слова без гласных — почти всегда аббревиатуры (НКТ, ВВП, ЖКХ, PCR, HTML).
// Исключения — обычные сокращения, которые пишутся строчными.
const NO_VOWELS = /^[^аеёиоуыэюяaeiouy]{2,}$/i;
const LOWER_SHORT = new Set(['гг', 'вв', 'св', 'млн', 'млрд', 'км', 'кг', 'см', 'мм', 'кв', 'тт', 'пп', 'сс', 'mr', 'dr', 'st']);

function restoreWord(w, original, cyrillicTitle) {
  const up = original.toUpperCase();
  if (ABBR.has(up)) return ABBR.get(up);
  if (original === up && NO_VOWELS.test(original) && !LOWER_SHORT.has(w)) return original;
  // «XXI ВЕКА» — римские цифры в русском заглавии остаются заглавными.
  if (cyrillicTitle && /^[A-Z]+$/.test(original) && ROMAN.test(original)) return original;
  if (PROPER.test(w)) return w.charAt(0).toUpperCase() + w.slice(1);
  return w;
}

/**
 * Заглавие КАПСОМ → «С заглавной буквы». Аббревиатуры (ВАК, РФ), римские цифры
 * и частые собственные имена (Россия, Москва) сохраняются.
 * force: заглавие не капсом, но «Каждое Слово С Заглавной» — тоже приводим, не трогая ВАК, iPhone и т. п.
 */
export function fixTitleCase(title, { force = false } = {}) {
  const t = clean(title);
  const letters = t.replace(/[^A-Za-zА-Яа-яЁё]/g, '');
  const cyr = CYR.test(t);
  const upper = letters.replace(/[^A-ZА-ЯЁ]/g, '').length;
  const caps = letters.length >= 8 && upper / letters.length >= 0.8;
  let out;
  if (caps) {
    out = t.split(/( +)/).map((chunk) => {
      // Марка или код: буквы вперемешку с цифрами и начинается с буквы —
      // «ЭЦНК5А-250-1400», «(УИН-55-31-350-Т100)», «COVID-19». Оставляем как есть.
      // «2020-Х ГОДАХ» начинается с цифры — это окончание, его опускаем.
      if (/\d/.test(chunk) && /^[(«"'[]*[A-Za-zА-Яа-яЁё]/.test(chunk)) return chunk;
      return chunk.replace(/[A-Za-zА-Яа-яЁё]+/g, (orig) => restoreWord(orig.toLowerCase(), orig, cyr));
    }).join('');
  } else if (force) {
    // Меняем только слова вида «Слово» и предлоги «В», «И»; «ВАК», «iPhone», «McDonald»
    // и английское «I» остаются.
    out = t.replace(/[A-Za-zА-Яа-яЁё]+/g, (orig) =>
      (orig !== 'I' && /^[A-ZА-ЯЁ][a-zа-яё]*$/.test(orig) ? restoreWord(orig.toLowerCase(), orig, cyr) : orig));
  } else {
    return t;
  }
  return out.charAt(0).toUpperCase() + out.slice(1);
}

export function todayRu(d = new Date()) {
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  return `${dd}.${mm}.${d.getFullYear()}`;
}

// ---------- Общие части ----------

function prepare(rec) {
  const authors = (rec.authors || []).map(parseAuthor).filter(Boolean);
  const lang = L[rec.lang] ? rec.lang : detectLang(rec);
  // Дефис между словами в заглавии — это тире: «Бег - составляющая» → «Бег — составляющая».
  const title = clean(rec.title).replace(/ [-–] /g, ` ${DASH} `);
  return { ...rec, title, authors, lang, t: L[lang] };
}

/**
 * Заголовок и сведения об ответственности по правилу числа авторов (ГОСТ Р 7.0.100-2018):
 * 1–3 автора — первый в заголовке, все после «/»;
 * 4 — без заголовка, все четверо после «/»;
 * 5 и больше — без заголовка, первые трое и [и др.].
 */
// Автор без имени и инициалов («Росстат», «Минобрнауки России») — коллективный:
// в заголовок не выносится, указывается только после «/».
const isPerson = (a) => !!a.given;

function headAndTitle(r, opt, titleText) {
  const persons = r.authors.filter(isPerson);
  const orgs = r.authors.filter((a) => !isPerson(a)).map((a) => a.family);
  const n = persons.length;
  let heading = '';
  let resp = '';
  if (n >= 1 && n <= 3) {
    heading = headingName(persons[0], opt);
    resp = persons.map((a) => respName(a, opt)).join(', ');
  } else if (n === 4) {
    resp = persons.map((a) => respName(a, opt)).join(', ');
  } else if (n >= 5) {
    resp = persons.slice(0, 3).map((a) => respName(a, opt)).join(', ') + ' ' + r.t.etAl;
  }
  if (orgs.length) resp = [resp, orgs.join(', ')].filter(Boolean).join(' ; ');
  let body = noDot(titleText);
  if (resp) body += ` / ${resp}`;
  return heading ? `${heading} ${body}` : body;
}

/**
 * Заглавие с подзаголовком: «Заглавие : подзаголовок». Подзаголовок бывает у любого типа
 * (Crossref отдаёт его отдельным полем и для статей). Если он уже есть в заглавии — не дублируем.
 */
function fullTitle(r) {
  const sub = noDot(r.subtitle);
  if (!sub) return r.title;
  const norm = (x) => x.toLowerCase().replace(/[^0-9a-zа-яё]+/g, ' ').trim();
  if (norm(r.title).includes(norm(sub))) return r.title;
  return `${noDot(r.title)} : ${sub}`;
}

function urlPart(r) {
  if (!r.url || r.medium === 'print') return '';
  const date = r.accessDate || todayRu();
  return `URL: ${clean(r.url)} (${r.t.accessed}: ${date})`;
}

function doiPart(r, opt) {
  if (!opt.includeDoi || !r.doi) return '';
  const doi = clean(r.doi).replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/i, '');
  return doi ? `${opt.doiLabel}${doi}` : '';
}

function contentType(r) {
  return `${r.t.text} : ${r.medium === 'print' ? r.t.print : r.t.electronic}`;
}

function volIssue(r, opt) {
  const parts = [];
  if (clean(r.volume)) parts.push(`${r.t.vol}${sp(opt)}${clean(r.volume)}`);
  if (clean(r.issue)) parts.push(`${r.t.no}${sp(opt)}${clean(r.issue)}`);
  return parts.join(', ');
}

// ---------- Список литературы (ГОСТ Р 7.0.100-2018) ----------

function bibArticle(r, opt) {
  const first = headAndTitle(r, opt, fullTitle(r));
  const host = [`// ${noDot(r.journal)}`];
  const tail = [];
  if (clean(r.year)) tail.push(clean(r.year));
  const vi = volIssue(r, opt);
  if (vi) tail.push(vi);
  const pages = normalizePages(r.pages);
  if (pages) tail.push(`${r.t.p}${sp(opt)}${pages}`);
  // Журнал ещё не вписан — без «//», год и номер идут отдельными областями.
  const hasHost = !!noDot(r.journal);
  const hostStr = hasHost ? areas([host[0], ...tail], opt) : '';
  const head = `${noDot(first)}.${sp(opt)}${DASH} ${contentType(r)}${hostStr ? ' ' + hostStr : ''}`;
  return areas([head, ...(hasHost ? [] : tail), urlPart(r), doiPart(r, opt)], opt) + '.';
}

function bibBook(r, opt) {
  const first = headAndTitle(r, opt, fullTitle(r));
  const pub = [clean(r.city), clean(r.publisher)].filter(Boolean).join(' : ');
  const pubYear = [pub, clean(r.year)].filter(Boolean).join(', ');
  const extent = clean(r.totalPages) ? `${clean(r.totalPages)}${sp(opt)}${r.t.pp}` : '';
  const isbn = clean(r.isbn) ? `ISBN ${clean(r.isbn)}` : '';
  // Как у статьи и сайта: «— Текст : электронный. — URL: … — DOI: …».
  return areas([first, pubYear, extent, isbn, contentType(r), urlPart(r), doiPart(r, opt)], opt) + '.';
}

function bibWebpage(r, opt) {
  const first = headAndTitle(r, opt, fullTitle(r));
  const site = clean(r.siteName) ? `// ${noDot(r.siteName)} : ${r.t.site}` : '';
  const year = clean(r.year);
  const host = site ? areas([site, year], opt) : year;
  const head = `${first}.${sp(opt)}${DASH} ${contentType(r)}${host ? ' ' + host : ''}`;
  return areas([head, urlPart(r)], opt) + '.';
}

// ---------- Подстрочная ссылка (упрощённо, ГОСТ Р 7.0.5-2008) ----------

function footnote(r, opt, citedPage) {
  const persons = r.authors.filter(isPerson);
  const orgs = r.authors.filter((a) => !isPerson(a)).map((a) => a.family);
  const n = persons.length;
  let lead = '';
  let title = noDot(fullTitle(r));
  if (n >= 1 && n <= 3) {
    lead = persons.map((a) => footnoteName(a, opt)).join(', ') + ' ';
  } else if (n >= 4) {
    title += ` / ${respName(persons[0], opt)} ${r.t.etAl}`;
  } else if (orgs.length) {
    title += ` / ${orgs.join(', ')}`;
  }
  const parts = [`${lead}${title}`];
  const page = normalizePages(citedPage) || normalizePages(r.pages);

  if (r.type === 'article') {
    const bits = [clean(r.year), volIssue(r, opt)].filter(Boolean);
    if (page) bits.push(`${r.t.p}${sp(opt)}${page}`);
    if (noDot(r.journal)) {
      let host = `// ${noDot(r.journal)}`;
      if (bits.length) host += '. ' + bits.map(noDot).join('. ');
      parts[0] += ` ${host}`;
    } else {
      parts.push(...bits);
    }
  } else if (r.type === 'book') {
    const pub = [clean(r.city), clean(r.publisher)].filter(Boolean).join(' : ');
    const pubYear = [pub, clean(r.year)].filter(Boolean).join(', ');
    if (pubYear) parts.push(pubYear);
    if (page) parts.push(`${r.t.p}${sp(opt)}${page}`);
  } else {
    if (clean(r.siteName)) parts[0] += ` // ${noDot(r.siteName)}`;
  }
  const url = urlPart(r);
  if (url) parts.push(url);
  return parts.map(noDot).filter(Boolean).join('. ') + '.';
}

// ---------- Публичный API ----------

export function formatBibliography(rec, options = {}) {
  const opt = { ...DEFAULT_OPTIONS, ...options };
  const r = prepare({ medium: 'electronic', ...rec });
  if (!clean(r.title)) return '';
  const type = r.type || (r.journal ? 'article' : 'webpage');
  if (type === 'article') return bibArticle({ ...r, type }, opt);
  if (type === 'book') return bibBook({ ...r, type }, opt);
  return bibWebpage({ ...r, type }, opt);
}

export function formatFootnote(rec, options = {}, citedPage = '') {
  const opt = { ...DEFAULT_OPTIONS, ...options };
  const r = prepare({ medium: 'electronic', ...rec });
  if (!clean(r.title)) return '';
  const type = r.type || (r.journal ? 'article' : 'webpage');
  return footnote({ ...r, type }, opt, citedPage);
}
