// Разбор библиографической карточки каталога РГБ (search.rsl.ru), например:
//   Субботин, Александр Алексеевич. - Международная интеллектуальная миграция в России : тенденции и возможности
//   управления : диссертация ... кандидата социологических наук : 22.00.03 / Субботин Александр Алексеевич;
//   [Место защиты: Федеральный научно-исследовательский социологический центр РАН]. - Москва, 2022. - 227 с. : ил.
//   Bolk, Hendrik. - Organizing, changing, simulating : … / Door Hendrik Bolk. - Delft : Eburon, 1989. - 288 с. : ил.; 24 см.; ISBN 90-5166-053-7

const squash = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const KIND_RE = /^(автореферат\s+диссертации|диссертация)(?![а-яё])[\s.…]*(?:на\s+соискание\s+ученой\s+степени\s+)?((?:кандидата|доктора)\s+.+?(?:наук|культурологии))?$/i;

export function parseRslCard(raw) {
  const card = squash(raw).replace(/\s*-\s*Search RSL$/i, '');
  // Области карточки разделяются «. - » (в старом стиле каталога — дефис).
  const areas = card.split(/\.\s+-\s+/).map(squash).filter(Boolean);
  if (areas.length < 2) return null;
  const rec = { authors: [] };
  let i = 0;
  // Заголовок «Фамилия, Имя Отчество» есть, если первая область похожа на имя и в ней нет « : ».
  if (/^[^:/]+,\s*[^:/]+$/.test(areas[0]) && areas[0].split(' ').length <= 5) {
    rec.authors.push(areas[0].replace(/\.$/, ''));
    i = 1;
  }

  // Область заглавия: «Заглавие : сведения : диссертация ... : шифр / ответственность».
  const [titlePart, ...respParts] = areas[i].split(' / ');
  const segs = titlePart.split(' : ').map(squash);
  const kindIdx = segs.findIndex((s) => KIND_RE.test(s));
  if (kindIdx >= 0) {
    rec.type = 'thesis';
    const m = segs[kindIdx].match(KIND_RE);
    rec.thesisKind = /автореферат/i.test(m[1]) ? 'autoreferat' : 'dissertation';
    rec.degree = m[2] ? squash(m[2]) : '';
    const spec = segs.slice(kindIdx + 1).find((s) => /^\d+(\.\d+)+/.test(s));
    rec.specialty = spec || '';
    rec.title = segs.slice(0, kindIdx).join(' : ');
  } else {
    rec.type = 'book';
    rec.title = segs[0];
    if (segs.length > 1) rec.subtitle = segs.slice(1).join(' : ');
  }
  const resp = squash(respParts.join(' / '));
  if (resp) {
    const place = resp.match(/\[Место защиты:\s*([^\]]+)\]/i);
    if (place) rec.institution = squash(place[1]);
    const names = resp.replace(/\[[^\]]*\]/g, '').split(/[;,]/).map(squash).filter(Boolean);
    if (rec.type === 'thesis' && !place && names.length && !/^[А-ЯЁ][а-яё-]+\s+[А-ЯЁ][а-яё-]+\s+[А-ЯЁ][а-яё-]+$/.test(names[0])) {
      // «/ Акад. обществ. наук ЦК КПСС» — это организация, где защищались.
      rec.institution = resp;
    }
    // Полное имя автора диссертации после «/» точнее заголовка.
    if (rec.type === 'thesis' && /^[А-ЯЁ][а-яё-]+\s+[А-ЯЁ][а-яё-]+\s+[А-ЯЁ][а-яё-]+$/.test(names[0] || '')) {
      rec.authors = [names[0].replace(/^(\S+)\s+/, '$1, ')];
    }
  }

  // Остальные области: издание, выходные данные, объём, ISBN.
  for (const a of areas.slice(i + 1)) {
    if (/изд\./i.test(a) && !rec.edition && !/\d{4}$/.test(a)) { rec.edition = a; continue; }
    const pub = a.match(/^([^:,]+?)(?:\s*:\s*([^,]+))?,\s*(\d{4})/);
    if (pub && !rec.year) {
      rec.city = squash(pub[1]).replace(/^\[|\]$/g, '');
      if (pub[2]) rec.publisher = squash(pub[2]);
      rec.year = pub[3];
      continue;
    }
    const pages = a.match(/(\d+)\s*с\./);
    if (pages && !rec.totalPages) rec.totalPages = pages[1];
    const isbn = a.match(/ISBN\s*([\dXx-]+)/);
    if (isbn) rec.isbn = isbn[1];
  }
  rec.medium = 'print';
  return rec;
}
