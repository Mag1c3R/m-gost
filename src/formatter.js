// M-GOST — форматирование библиографических записей.
// Список литературы: ГОСТ Р 7.0.100-2018 (по умолчанию) или ГОСТ 7.1-2003 (по выбору в настройках).
// Подстрочная и внутритекстовая ссылки: упрощённая форма по ГОСТ Р 7.0.5-2008.
// Модуль без зависимостей от браузера — его можно тестировать в Node.

const NBSP = '\u00A0';
const DASH = '—';
const RANGE = '–';

// Настройки по умолчанию. Если вуз требует иначе — меняется здесь или в окне настроек.
export const DEFAULT_OPTIONS = {
  nbsp: true,          // неразрывные пробелы в инициалах и перед тире
  includeDoi: true,    // добавлять DOI в конец записи
  doiLabel: 'DOI: ',   // в ГОСТе встречаются и «DOI », и «DOI: » — оставлено настраиваемым
  standard: '2018',    // '2018' — ГОСТ Р 7.0.100-2018, '2003' — ГОСТ 7.1-2003
  lawAdoption: true,   // «[принят … : одобрен …]» у законов, если сведения есть
};

export const STANDARDS = { 2018: 'ГОСТ Р 7.0.100-2018', 2003: 'ГОСТ 7.1-2003' };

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

/** «// Образовательная платформа Юрайт : [сайт]» — где лежит электронная версия книги, закона, диссертации. */
function hostSite(r) {
  return r.medium !== 'print' && clean(r.url) && clean(r.siteName) ? ` // ${noDot(r.siteName)} : ${r.t.site}` : '';
}

/** «15-е издание» → «15-е изд.» */
export function normalizeEdition(e) {
  return clean(e).replace(/\s*издание(?![а-яё])/i, ' изд.').replace(/\s+/g, ' ').trim();
}

function extentPart(r, opt) {
  const n = clean(r.totalPages).replace(/\s*(с|c|стр|p|pp)\.?$/i, '');
  return n ? `${n}${sp(opt)}${r.t.pp}` : '';
}

function bibBook(r, opt) {
  const first = headAndTitle(r, opt, fullTitle(r));
  const pub = [clean(r.city), clean(r.publisher)].filter(Boolean).join(' : ');
  const pubYear = [pub, clean(r.year)].filter(Boolean).join(', ');
  const series = noDot(r.series) ? `(${noDot(r.series).replace(/^\(|\)$/g, '')})` : '';
  const isbn = clean(r.isbn) ? `ISBN ${clean(r.isbn).replace(/^ISBN\s*/i, '')}` : '';
  // Как у статьи и сайта: «— Текст : электронный // Платформа : [сайт]. — URL: … — DOI: …».
  return areas([first, normalizeEdition(r.edition), pubYear, extentPart(r, opt), series, isbn,
    contentType(r) + hostSite(r), urlPart(r), doiPart(r, opt)], opt) + '.';
}

// ---------- Диссертации и авторефераты ----------

// Отрасль науки по шифру специальности: старая номенклатура (22.00.08) и новая (5.4.7).
const SCIENCE_BY_CODE = [
  [/^01\./, 'физико-математических'], [/^02\./, 'химических'], [/^03\./, 'биологических'],
  [/^05\./, 'технических'], [/^07\./, 'исторических'], [/^08\./, 'экономических'],
  [/^09\./, 'философских'], [/^10\./, 'филологических'], [/^12\./, 'юридических'],
  [/^13\./, 'педагогических'], [/^14\./, 'медицинских'], [/^19\./, 'психологических'],
  [/^22\./, 'социологических'], [/^23\./, 'политических'], [/^24\./, 'культурологии'],
  [/^1\.1\./, 'физико-математических'], [/^1\.4\./, 'химических'], [/^1\.5\./, 'биологических'],
  [/^2\./, 'технических'], [/^3\./, 'медицинских'], [/^5\.1\./, 'юридических'],
  [/^5\.2\./, 'экономических'], [/^5\.3\./, 'психологических'], [/^5\.4\./, 'социологических'],
  [/^5\.5\./, 'политических'], [/^5\.6\./, 'исторических'], [/^5\.7\./, 'философских'],
  [/^5\.8\./, 'педагогических'], [/^5\.9\./, 'филологических'], [/^5\.10\./, 'культурологии'],
];

/** «22.00.08» + «кандидат наук» → «кандидата социологических наук» */
export function degreeFor(code, level) {
  const c = clean(code).match(/^[\d.]+/);
  const science = c && (SCIENCE_BY_CODE.find(([re]) => re.test(c[0])) || [])[1];
  const lvl = /доктор/i.test(level || '') ? 'доктора' : 'кандидата';
  if (!science) return '';
  return science === 'культурологии' ? `${lvl} ${science}` : `${lvl} ${science} наук`;
}

/** «22.00.08 - Социология управления» → «22.00.08 «Социология управления»» */
export function formatSpecialty(s) {
  const t = clean(s).replace(/^специальность\s*/i, '');
  const m = t.match(/^(\d+(?:\.\d+)+)\.?\s*[-–—:]?\s*[«"]?([^»"]*?)[»"]?$/);
  if (!m) return t;
  return m[2] ? `${m[1]} «${m[2].trim()}»` : m[1];
}

const DEGREE_ABBR = [
  [/^кандидата\s+/, 'канд. '], [/^доктора\s+/, 'д-ра '], [/физико-математических/, 'физ.-мат.'],
  [/социологических/, 'социол.'], [/экономических/, 'экон.'], [/юридических/, 'юрид.'],
  [/педагогических/, 'пед.'], [/психологических/, 'психол.'], [/исторических/, 'ист.'],
  [/философских/, 'филос.'], [/филологических/, 'филол.'], [/политических/, 'полит.'],
  [/технических/, 'техн.'], [/медицинских/, 'мед.'], [/биологических/, 'биол.'], [/химических/, 'хим.'],
];
const abbrDegree = (d) => DEGREE_ABBR.reduce((acc, [re, to]) => acc.replace(re, to), clean(d));

/** У диссертации после «/» — полное имя, если оно известно: «Иванов Иван Иванович». */
function thesisRespName(a, opt) {
  const g = clean(a.given);
  return g && !g.includes('.') ? `${a.family} ${g}` : respName(a, opt);
}

function thesisKind(r) {
  return r.thesisKind === 'autoreferat' ? 'автореферат диссертации' : 'диссертация';
}

function bibThesis(r, opt) {
  const a = r.authors.filter(isPerson)[0];
  const parts = [noDot(fullTitle(r))];
  const spec = formatSpecialty(r.specialty);
  if (spec) parts.push(`специальность ${spec}`);
  const deg = clean(r.degree);
  parts.push(deg ? `${thesisKind(r)} на соискание ученой степени ${deg}` : thesisKind(r));
  let body = parts.join(' : ');
  const resp = [a ? thesisRespName(a, opt) : '', noDot(r.institution)].filter(Boolean).join(' ; ');
  if (resp) body += ` / ${resp}`;
  const first = a ? `${headingName(a, opt)} ${body}` : body;
  const place = [clean(r.city), clean(r.year)].filter(Boolean).join(', ');
  return areas([first, place, extentPart(r, opt), contentType(r) + hostSite(r), urlPart(r)], opt) + '.';
}

// ---------- Нормативные акты ----------

/**
 * «Об образовании в Российской Федерации : Федеральный закон от 29.12.2012 № 273-ФЗ
 *  : [принят Государственной думой 21 декабря 2012 года : одобрен Советом Федерации 26 декабря 2012 года]»
 */
function lawTitle(r, opt, { adoption = true } = {}) {
  const old = opt.standard === '2003';
  let act = old ? kind2003(r.lawKind) : clean(r.lawKind);
  if (clean(r.lawDate)) act = `${act} от ${clean(r.lawDate)}`.trim();
  const num = clean(r.lawNumber).replace(/^(N|№)\s*/i, '');
  if (num) act = `${act} №${sp(opt)}${num}`.trim();
  if (clean(r.lawEdition)) act += ` (${noDot(r.lawEdition).replace(/^\(|\)$/g, '')})`;
  let s = old ? titleWithGmd(r) : noDot(fullTitle(r));
  if (act) s += ` : ${act}`;
  if (adoption && opt.lawAdoption && noDot(r.lawAdoption)) s += ` : [${noDot(r.lawAdoption).replace(/^\[|\]$/g, '')}]`;
  return s;
}

function bibLaw(r, opt) {
  return areas([`${lawTitle(r, opt)}.${sp(opt)}${DASH} ${contentType(r)}${hostSite(r)}`, urlPart(r)], opt) + '.';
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

function footnoteLaw(r, opt, citedPage) {
  const parts = [lawTitle(r, opt, { adoption: false })];
  if (r.medium !== 'print' && clean(r.siteName)) parts[0] += ` // ${noDot(r.siteName)}`;
  const art = clean(citedPage);
  if (art) parts.push(/^\d/.test(art) ? `Ст.${sp(opt)}${art}` : art.charAt(0).toUpperCase() + art.slice(1));
  const url = urlPart(r);
  if (url) parts.push(url);
  return parts.map(noDot).filter(Boolean).join('. ') + '.';
}

function footnoteThesis(r, opt, citedPage) {
  const a = r.authors.filter(isPerson)[0];
  const kind = r.thesisKind === 'autoreferat' ? 'автореф. дис.' : 'дис.';
  const deg = clean(r.degree);
  let lead = `${a ? footnoteName(a, opt) + ' ' : ''}${opt.standard === '2003' ? titleWithGmd(r) : noDot(fullTitle(r))} : ${kind}${deg ? ` … ${abbrDegree(deg)}` : ''}`;
  const parts = [lead];
  const place = [clean(r.city), clean(r.year)].filter(Boolean).join(', ');
  if (place) parts.push(place);
  const page = normalizePages(citedPage);
  if (page) parts.push(`${r.t.p}${sp(opt)}${page}`);
  const url = urlPart(r);
  if (url) parts.push(url);
  return parts.map(noDot).filter(Boolean).join('. ') + '.';
}

function footnote(r, opt, citedPage) {
  if (r.type === 'law') return footnoteLaw(r, opt, citedPage);
  if (r.type === 'thesis') return footnoteThesis(r, opt, citedPage);
  const persons = r.authors.filter(isPerson);
  const orgs = r.authors.filter((a) => !isPerson(a)).map((a) => a.family);
  const n = persons.length;
  let lead = '';
  let title = opt.standard === '2003' ? titleWithGmd(r) : noDot(fullTitle(r));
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

// ---------- ГОСТ 7.1-2003 ----------
// Отличия от ГОСТ Р 7.0.100-2018, которые учитываются:
//  • «[Электронный ресурс]» сразу после основного заглавия вместо области «— Текст : электронный»;
//  • «— Режим доступа: …» вместо «— URL: …»; у печатных изданий области вида содержания нет;
//  • сокращённые названия городов (М., СПб.) и вида акта («федер. закон»);
//  • 4 автора и больше — без заголовка, после «/» первый автор и [и др.];
//  • диссертация: «дис. … канд. социол. наук : 22.00.08».

const GMD = { ru: '[Электронный ресурс]', en: '[Electronic resource]' };
const ACCESS = { ru: 'Режим доступа', en: 'Mode of access' };
const CITY_ABBR = {
  Москва: 'М.', 'Санкт-Петербург': 'СПб.', Ленинград: 'Л.', 'Ростов-на-Дону': 'Ростов н/Д', 'Нижний Новгород': 'Н. Новгород',
};

const gmdOf = (r) => (r.medium === 'print' ? '' : ` ${GMD[r.lang] || GMD.ru}`);

/** «Заглавие [Электронный ресурс] : подзаголовок» */
function titleWithGmd(r) {
  const main = `${noDot(r.title)}${gmdOf(r)}`;
  const sub = noDot(r.subtitle);
  const norm = (x) => x.toLowerCase().replace(/[^0-9a-zа-яё]+/g, ' ').trim();
  return sub && !norm(r.title).includes(norm(sub)) ? `${main} : ${sub}` : main;
}

/** «федер. закон», «указ Президента Рос. Федерации» */
export function kind2003(kind) {
  const k = clean(kind);
  if (!k) return '';
  if (/^Федеральный конституционный закон$/i.test(k)) return 'федер. конституц. закон';
  if (/^Федеральный закон$/i.test(k)) return 'федер. закон';
  const t = k.replace(/Российской Федерации/g, 'Рос. Федерации');
  return t.charAt(0).toLowerCase() + t.slice(1);
}

const city2003 = (c) => CITY_ABBR[clean(c)] || clean(c);

function url2003(r) {
  if (!r.url || r.medium === 'print') return '';
  return `${ACCESS[r.lang] || ACCESS.ru}: ${clean(r.url)} (${r.t.accessed}: ${r.accessDate || todayRu()})`;
}

function head2003(r, opt, titleText) {
  const persons = r.authors.filter(isPerson);
  const orgs = r.authors.filter((a) => !isPerson(a)).map((a) => a.family);
  const n = persons.length;
  let heading = '';
  let resp = '';
  if (n >= 1 && n <= 3) {
    heading = headingName(persons[0], opt);
    resp = persons.map((a) => respName(a, opt)).join(', ');
  } else if (n >= 4) {
    resp = `${respName(persons[0], opt)} ${r.t.etAl}`;
  }
  if (orgs.length) resp = [resp, orgs.join(', ')].filter(Boolean).join(' ; ');
  const body = resp ? `${titleText} / ${resp}` : titleText;
  return heading ? `${heading} ${body}` : body;
}

function bib2003(r, opt) {
  const tail = [];
  if (r.type === 'article') {
    const first = head2003(r, opt, titleWithGmd(r));
    const bits = [clean(r.year), volIssue(r, opt)];
    const pages = normalizePages(r.pages);
    if (pages) bits.push(`${r.t.p}${sp(opt)}${pages}`);
    const host = noDot(r.journal) ? areas([`// ${noDot(r.journal)}`, ...bits], opt) : '';
    const lead = host ? `${noDot(first)} ${host}` : first;
    return areas([lead, ...(host ? [] : bits), url2003(r), doiPart(r, opt)], opt) + '.';
  }
  if (r.type === 'book') {
    const first = head2003(r, opt, titleWithGmd(r));
    const pub = [city2003(r.city), clean(r.publisher)].filter(Boolean).join(' : ');
    const series = noDot(r.series) ? `(${noDot(r.series).replace(/^\(|\)$/g, '')})` : '';
    const isbn = clean(r.isbn) ? `ISBN ${clean(r.isbn).replace(/^ISBN\s*/i, '')}` : '';
    tail.push(normalizeEdition(r.edition), [pub, clean(r.year)].filter(Boolean).join(', '), extentPart(r, opt), series, isbn);
    return areas([first, ...tail, url2003(r), doiPart(r, opt)], opt) + '.';
  }
  if (r.type === 'thesis') {
    const a = r.authors.filter(isPerson)[0];
    const kind = r.thesisKind === 'autoreferat' ? 'автореф. дис.' : 'дис.';
    const deg = clean(r.degree);
    const code = (clean(r.specialty).match(/^\d+(?:\.\d+)+/) || [''])[0];
    let body = `${titleWithGmd(r)} : ${kind}${deg ? ` … ${abbrDegree(deg)}` : ''}${code ? ` : ${code}` : ''}`;
    if (a) body = `${headingName(a, opt)} ${body} / ${thesisRespName(a, opt)}`;
    const place = [city2003(r.city), clean(r.year)].filter(Boolean).join(', ');
    return areas([body, place, extentPart(r, opt), url2003(r)], opt) + '.';
  }
  if (r.type === 'law') {
    let head = lawTitle(r, opt);
    if (r.medium !== 'print' && noDot(r.siteName)) head += ` // ${noDot(r.siteName)}`;
    return areas([head, url2003(r)], opt) + '.';
  }
  // Сайт
  const first = head2003(r, opt, titleWithGmd(r));
  const host = noDot(r.siteName) ? areas([`// ${noDot(r.siteName)}`, clean(r.year)], opt) : clean(r.year);
  const lead = noDot(r.siteName) ? `${noDot(first)} ${host}` : areas([first, host], opt);
  return areas([lead, url2003(r)], opt) + '.';
}

// ---------- Внутритекстовая ссылка (ГОСТ Р 7.0.5-2008) ----------

/** «Ремонт и эксплуатация оборудования…» — длинное заглавие сокращается до первых слов. */
function shortTitle(t) {
  const words = noDot(t).split(' ');
  return words.length > 8 ? `${words.slice(0, 6).join(' ')}…` : words.join(' ');
}

function inText(r, opt, cited) {
  const persons = r.authors.filter(isPerson);
  const lead = persons.length >= 1 && persons.length <= 3 && r.type !== 'law' ? persons[0].family : shortTitle(r.title);
  const year = r.type === 'law' ? (clean(r.lawDate).match(/\d{4}$/) || [''])[0] : clean(r.year);
  const c = clean(cited);
  let where = '';
  if (c && r.type === 'law') where = /^\d/.test(c) ? `ст.${sp(opt)}${c}` : c;
  else if (normalizePages(c)) where = `${r.t.pp}${sp(opt)}${normalizePages(c)}`;
  return `[${[lead, year, where].filter(Boolean).join(', ')}]`;
}

// ---------- Публичный API ----------

export function formatBibliography(rec, options = {}) {
  const opt = { ...DEFAULT_OPTIONS, ...options };
  const r = prepare({ medium: 'electronic', ...rec });
  if (!clean(r.title)) return '';
  const type = r.type || (r.journal ? 'article' : 'webpage');
  if (opt.standard === '2003') return bib2003({ ...r, type }, opt);
  if (type === 'article') return bibArticle({ ...r, type }, opt);
  if (type === 'book') return bibBook({ ...r, type }, opt);
  if (type === 'thesis') return bibThesis({ ...r, type }, opt);
  if (type === 'law') return bibLaw({ ...r, type }, opt);
  return bibWebpage({ ...r, type }, opt);
}

export function formatFootnote(rec, options = {}, citedPage = '') {
  const opt = { ...DEFAULT_OPTIONS, ...options };
  const r = prepare({ medium: 'electronic', ...rec });
  if (!clean(r.title)) return '';
  const type = r.type || (r.journal ? 'article' : 'webpage');
  return footnote({ ...r, type }, opt, citedPage);
}

/** Внутритекстовая ссылка: [Иванов, 2020, с. 45]; для закона — [Об образовании в Российской…, 2012, ст. 5]. */
export function formatInText(rec, options = {}, citedPage = '') {
  const opt = { ...DEFAULT_OPTIONS, ...options };
  const r = prepare({ medium: 'electronic', ...rec });
  if (!clean(r.title)) return '';
  const type = r.type || (r.journal ? 'article' : 'webpage');
  return inText({ ...r, type }, opt, citedPage);
}
