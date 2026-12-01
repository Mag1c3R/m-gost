// Разбор нормативных актов со страниц КонсультантПлюс и Гаранта.
// Заголовки бывают такими:
//   Федеральный закон "Об образовании в Российской Федерации" от 29.12.2012 N 273-ФЗ (последняя редакция)
//   Федеральный закон от 29.12.2012 N 273-ФЗ (ред. от 21.04.2025) "Об образовании в Российской Федерации"
//   Федеральный закон от 29 декабря 2012 г. N 273-ФЗ "Об образовании в Российской Федерации" (с изменениями и дополнениями)
//   Указ Президента РФ от 31.12.2015 N 683 "О Стратегии национальной безопасности Российской Федерации"
//   "Конституция Российской Федерации" (принята всенародным голосованием 12.12.1993 с изменениями, …)
//   Гражданский кодекс Российской Федерации (ГК РФ)   ← дата и номер только в тексте документа

const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const MONTH_RE = MONTHS.join('|');

const squash = (s) => String(s || '').replace(/\s+/g, ' ').trim();

/** «29 декабря 2012 г.» → «29.12.2012» */
export function toNumericDate(s) {
  const t = squash(s);
  let m = t.match(/(\d{1,2})\.(\d{1,2})\.(\d{4})/);
  if (m) return `${m[1].padStart(2, '0')}.${m[2].padStart(2, '0')}.${m[3]}`;
  m = t.match(new RegExp(`(\\d{1,2})\\s+(${MONTH_RE})\\s+(\\d{4})`, 'i'));
  if (m) return `${m[1].padStart(2, '0')}.${String(MONTHS.indexOf(m[2].toLowerCase()) + 1).padStart(2, '0')}.${m[3]}`;
  return '';
}

/** «Указ Президента РФ» → «Указ Президента Российской Федерации» */
function expandKind(kind) {
  return squash(kind)
    .replace(/(^|\s)РФ(?=\s|$)/g, '$1Российской Федерации')
    .replace(/^ФЗ$/i, 'Федеральный закон')
    .replace(/^ФКЗ$/i, 'Федеральный конституционный закон');
}

/** Из текста документа: «Принят Государственной Думой 21 декабря 2012 года Одобрен Советом Федерации 26 декабря 2012 года» */
export function parseAdoption(body) {
  const t = squash(body);
  const parts = [];
  const re = new RegExp(`(Принят[аоы]?)\\s+(Государственной\\s+Думой|Советом\\s+Федерации|всенародным\\s+голосованием)\\s+(\\d{1,2}\\s+(?:${MONTH_RE})\\s+\\d{4}\\s+года)`, 'gi');
  const re2 = new RegExp(`(Одобрен[аоы]?)\\s+(Советом\\s+Федерации)\\s+(\\d{1,2}\\s+(?:${MONTH_RE})\\s+\\d{4}\\s+года)`, 'gi');
  for (const r of [re, re2]) {
    const m = r.exec(t);
    if (m) {
      const who = m[2].replace(/Думой/i, 'думой');
      parts.push(`${m[1].toLowerCase()} ${who} ${m[3]}`);
    }
  }
  return parts.join(' : ');
}

/** Номер и дата в тексте кодекса: «30 ноября 1994 года N 51-ФЗ» */
function dateNumberFromBody(body) {
  const m = squash(body).match(new RegExp(`(\\d{1,2}\\s+(?:${MONTH_RE})\\s+\\d{4})\\s+года\\s+N\\s*([\\dA-Za-zА-Яа-я/-]+)`, 'i'));
  return m ? { lawDate: toNumericDate(m[1]), lawNumber: m[2] } : {};
}

/** Часть кодекса из текста: «ЧАСТЬ ПЕРВАЯ» → «(часть первая)» */
function codePart(body) {
  const m = squash(body).match(/ЧАСТЬ\s+(ПЕРВАЯ|ВТОРАЯ|ТРЕТЬЯ|ЧЕТВЕРТАЯ|ЧЕТВЁРТАЯ)/);
  return m ? `(часть ${m[1].toLowerCase()})` : '';
}

/**
 * Разбирает заголовок акта. Возвращает поля записи:
 * { title, lawKind, lawDate, lawNumber, lawEdition, lawAdoption }.
 */
export function parseLegalTitle(raw, body = '') {
  let t = squash(raw)
    .replace(/\s*[\\|]\s*(КонсультантПлюс|ГАРАНТ(?:\.РУ)?|Гарант).*$/i, '')
    .replace(/\s*\((последняя редакция|действующая редакция|с изменениями и дополнениями)\)\s*/gi, ' ')
    .trim();
  const out = { lawKind: '', lawDate: '', lawNumber: '', lawEdition: '', lawAdoption: '' };

  const ed = t.match(/\(ред\.\s*от\s*([^)]+)\)/i);
  if (ed) { out.lawEdition = `ред. от ${toNumericDate(ed[1]) || squash(ed[1])}`; t = t.replace(ed[0], ' '); }

  // Название — в кавычках; если кавычек нет (кодекс), весь заголовок без сокращения в скобках.
  // Кавычки бывают вложенными: «О внесении изменений в … Федерального закона "О …"» — поэтому
  // берём от первой кавычки до последней, а внутренние превращаем в «ёлочки».
  let rest = t;
  const open = t.search(/["«“„]/);
  const close = Math.max(t.lastIndexOf('"'), t.lastIndexOf('»'), t.lastIndexOf('”'));
  if (open >= 0 && close > open) {
    out.title = squash(t.slice(open + 1, close)).replace(/"([^"]+)"?/g, '«$1»').replace(/„([^“]+)“/g, '«$1»');
    rest = `${t.slice(0, open)} ${t.slice(close + 1)}`;
  }

  const date = rest.match(new RegExp(`от\\s+(\\d{1,2}\\.\\d{1,2}\\.\\d{4}|\\d{1,2}\\s+(?:${MONTH_RE})\\s+\\d{4})(?:\\s*г\\.)?`, 'i'));
  if (date) { out.lawDate = toNumericDate(date[1]); rest = rest.replace(date[0], ' '); }
  const num = rest.match(/(?:N|№)\s*([\dA-Za-zА-Яа-я/-]+)/);
  if (num) { out.lawNumber = num[1]; rest = rest.replace(num[0], ' '); }

  // Конституция: «(принята всенародным голосованием 12.12.1993 с изменениями, …)»
  const adopted = rest.match(/\((принят[аоы]?\s[^)]+)\)/i);
  if (adopted) { out.lawAdoption = squash(adopted[1]); rest = rest.replace(adopted[0], ' '); }

  rest = squash(rest.replace(/\((?:ГК|УК|НК|ТК|КоАП|ГПК|АПК|УПК|ЖК|СК|ЗК|БК|ВК|ЛК)[^)]*\)/g, ' '));
  if (out.title) {
    out.lawKind = expandKind(rest);
  } else {
    out.title = rest;
  }

  // Кодексы: дата, номер и часть есть только в тексте документа.
  if (/кодекс/i.test(out.title) && !out.lawNumber) {
    Object.assign(out, dateNumberFromBody(body));
    const part = codePart(body);
    if (part && !/част/i.test(out.title)) out.title = `${out.title} ${part}`;
  }
  if (!out.lawKind && /-ФКЗ$/.test(out.lawNumber)) out.lawKind = 'Федеральный конституционный закон';
  if (!out.lawKind && /-ФЗ$/.test(out.lawNumber)) out.lawKind = 'Федеральный закон';
  if (!out.lawAdoption && body) out.lawAdoption = parseAdoption(body);
  return out;
}

// Порядок по юридической силе — для сортировки списка литературы.
const RANK = [
  [/^Конституция/i, 0], [/конституционный закон/i, 1], [/кодекс/i, 2], [/^Федеральный закон/i, 3],
  [/^Закон/i, 4], [/^Указ/i, 5], [/^Постановление/i, 6], [/^Распоряжение/i, 7], [/^Приказ/i, 8],
];

export function lawRank(rec) {
  const probe = [rec.title, rec.lawKind].map(squash);
  for (const [re, rank] of RANK) if (probe.some((p) => re.test(p))) return rank;
  return 9;
}
