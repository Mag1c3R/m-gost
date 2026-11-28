import test from 'node:test';
import assert from 'node:assert/strict';
import { formatBibliography, formatFootnote, degreeFor, formatSpecialty } from '../src/formatter.js';
import { parseLegalTitle, parseAdoption, lawRank } from '../src/law.js';
import { parseRslCard } from '../src/cards.js';
import { sortSources } from '../src/sort.js';
import { makeDocx } from '../src/docx.js';

const O = { nbsp: false };
const D = '28.11.2026';

// ---------- Нормативные акты ----------

const CONS_BODY = 'Федеральный закон "Об образовании в Российской Федерации" от 29.12.2012 N 273-ФЗ (последняя редакция)\n'
  + '29 декабря 2012 года N 273-ФЗ\nРОССИЙСКАЯ ФЕДЕРАЦИЯ\nФЕДЕРАЛЬНЫЙ ЗАКОН\nОБ ОБРАЗОВАНИИ В РОССИЙСКОЙ ФЕДЕРАЦИИ\n'
  + 'Принят\nГосударственной Думой\n21 декабря 2012 года\nОдобрен\nСоветом Федерации\n26 декабря 2012 года\nСписок изменяющих документов';

test('закон с КонсультантПлюс', () => {
  const r = parseLegalTitle('Федеральный закон "Об образовании в Российской Федерации" от 29.12.2012 N 273-ФЗ (последняя редакция)', CONS_BODY);
  assert.equal(r.title, 'Об образовании в Российской Федерации');
  assert.equal(r.lawKind, 'Федеральный закон');
  assert.equal(r.lawDate, '29.12.2012');
  assert.equal(r.lawNumber, '273-ФЗ');
  assert.equal(r.lawAdoption, 'принят Государственной думой 21 декабря 2012 года : одобрен Советом Федерации 26 декабря 2012 года');
  assert.equal(
    formatBibliography({ type: 'law', ...r, siteName: 'КонсультантПлюс', url: 'https://www.consultant.ru/document/cons_doc_LAW_140174/', accessDate: D }, O),
    'Об образовании в Российской Федерации : Федеральный закон от 29.12.2012 № 273-ФЗ : [принят Государственной думой '
    + '21 декабря 2012 года : одобрен Советом Федерации 26 декабря 2012 года]. — Текст : электронный // КонсультантПлюс : [сайт]. '
    + '— URL: https://www.consultant.ru/document/cons_doc_LAW_140174/ (дата обращения: 28.11.2026).',
  );
  assert.equal(
    formatFootnote({ type: 'law', ...r, siteName: 'КонсультантПлюс', url: 'https://www.consultant.ru/x/', accessDate: D }, O, '5'),
    'Об образовании в Российской Федерации : Федеральный закон от 29.12.2012 № 273-ФЗ // КонсультантПлюс. Ст. 5. '
    + 'URL: https://www.consultant.ru/x/ (дата обращения: 28.11.2026).',
  );
});

test('закон: старый формат Консультанта, Гарант, указ', () => {
  const old = parseLegalTitle('Федеральный закон от 29.12.2012 N 273-ФЗ (ред. от 21.04.2025) "Об образовании в Российской Федерации" \\ КонсультантПлюс');
  assert.deepEqual([old.title, old.lawDate, old.lawNumber, old.lawEdition], ['Об образовании в Российской Федерации', '29.12.2012', '273-ФЗ', 'ред. от 21.04.2025']);
  const garant = parseLegalTitle('Федеральный закон от 29 декабря 2012 г. N 273-ФЗ "Об образовании в Российской Федерации" (с изменениями и дополнениями) | ГАРАНТ');
  assert.deepEqual([garant.title, garant.lawKind, garant.lawDate, garant.lawNumber], ['Об образовании в Российской Федерации', 'Федеральный закон', '29.12.2012', '273-ФЗ']);
  const ukaz = parseLegalTitle('Указ Президента РФ от 31.12.2015 N 683 "О Стратегии национальной безопасности Российской Федерации"');
  assert.equal(ukaz.lawKind, 'Указ Президента Российской Федерации');
  assert.equal(ukaz.lawNumber, '683');
  const rasp = parseLegalTitle('Распоряжение Правительства РФ от 01.02.2024 N 123-р "О плане"');
  assert.equal(rasp.lawNumber, '123-р');
});

test('Конституция и кодекс', () => {
  const k = parseLegalTitle('"Конституция Российской Федерации" (принята всенародным голосованием 12.12.1993 с изменениями, одобренными в ходе общероссийского голосования 01.07.2020)');
  assert.equal(k.title, 'Конституция Российской Федерации');
  assert.equal(k.lawKind, '');
  assert.match(formatBibliography({ type: 'law', ...k, siteName: 'КонсультантПлюс', url: 'https://x/', accessDate: D }, O),
    /^Конституция Российской Федерации : \[принята всенародным голосованием 12\.12\.1993 с изменениями, одобренными в ходе общероссийского голосования 01\.07\.2020\]\. — Текст : электронный/);
  const gk = parseLegalTitle('Гражданский кодекс Российской Федерации (ГК РФ)',
    'Гражданский кодекс Российской Федерации (ГК РФ)\n30 ноября 1994 года N 51-ФЗ\nГРАЖДАНСКИЙ КОДЕКС РОССИЙСКОЙ ФЕДЕРАЦИИ\nЧАСТЬ ПЕРВАЯ\nПринят\nГосударственной Думой\n21 октября 1994 года\n');
  assert.equal(gk.title, 'Гражданский кодекс Российской Федерации (часть первая)');
  assert.deepEqual([gk.lawKind, gk.lawDate, gk.lawNumber, gk.lawAdoption], ['Федеральный закон', '30.11.1994', '51-ФЗ', 'принят Государственной думой 21 октября 1994 года']);
  assert.ok(lawRank(k) < lawRank(gk) && lawRank(gk) < lawRank({ title: 'О', lawKind: 'Федеральный закон' }));
  assert.equal(parseAdoption('ничего'), '');
});

// ---------- Диссертации ----------

test('диссертация: степень, специальность, запись и сноска', () => {
  assert.equal(degreeFor('22.00.08', 'кандидат наук'), 'кандидата социологических наук');
  assert.equal(degreeFor('5.4.7', 'доктор наук'), 'доктора социологических наук');
  assert.equal(degreeFor('99.99', 'кандидат наук'), '');
  assert.equal(formatSpecialty('22.00.08 - Социология управления'), '22.00.08 «Социология управления»');
  assert.equal(formatSpecialty('5.4.7.'), '5.4.7');
  const r = {
    type: 'thesis', thesisKind: 'dissertation', authors: ['Артамонова Виктория Владимировна'],
    title: 'Геймификация как инструмент управления трудовой мотивацией', specialty: '22.00.08 - Социология управления',
    degree: 'кандидата социологических наук', institution: 'Нижегородский государственный университет им. Н. И. Лобачевского',
    city: 'Нижний Новгород', year: '2022', totalPages: '219', siteName: 'disserCat : электронная библиотека диссертаций',
    url: 'https://www.dissercat.com/content/x', accessDate: D,
  };
  assert.equal(
    formatBibliography(r, O),
    'Артамонова, В. В. Геймификация как инструмент управления трудовой мотивацией : специальность 22.00.08 «Социология управления» '
    + ': диссертация на соискание ученой степени кандидата социологических наук / Артамонова Виктория Владимировна ; '
    + 'Нижегородский государственный университет им. Н. И. Лобачевского. — Нижний Новгород, 2022. — 219 с. — Текст : электронный '
    + '// disserCat : электронная библиотека диссертаций : [сайт]. — URL: https://www.dissercat.com/content/x (дата обращения: 28.11.2026).',
  );
  assert.equal(
    formatFootnote({ ...r, url: '', thesisKind: 'autoreferat' }, O, '15'),
    'Артамонова В. В. Геймификация как инструмент управления трудовой мотивацией : автореф. дис. … канд. социол. наук. Нижний Новгород, 2022. С. 15.',
  );
});

test('карточка РГБ: диссертация и книга', () => {
  const t = parseRslCard('Субботин, Александр Алексеевич. - Международная интеллектуальная миграция в России : тенденции и возможности управления : диссертация ... кандидата социологических наук : 22.00.03 / Субботин Александр Алексеевич; [Место защиты: Федеральный научно-исследовательский социологический центр Российской академии наук]. - Москва, 2022. - 227 с. : ил. - Search RSL');
  assert.equal(t.type, 'thesis');
  assert.equal(t.title, 'Международная интеллектуальная миграция в России : тенденции и возможности управления');
  assert.equal(t.degree, 'кандидата социологических наук');
  assert.equal(t.specialty, '22.00.03');
  assert.equal(t.institution, 'Федеральный научно-исследовательский социологический центр Российской академии наук');
  assert.deepEqual([t.city, t.year, t.totalPages, t.medium], ['Москва', '2022', '227', 'print']);
  assert.deepEqual(t.authors, ['Субботин, Александр Алексеевич']);
  const old = parseRslCard('Сейдуманов, Серик Турарович. - Социологические службы в системе социального управления : диссертация ... кандидата социологических наук : 22.00.05 / Акад. обществ. наук ЦК КПСС. - Москва, 1991. - 200 с. - Search RSL');
  assert.equal(old.institution, 'Акад. обществ. наук ЦК КПСС');
  const b = parseRslCard('Bolk, Hendrik. - Organizing, changing, simulating : An organizing perspective : Proefschr… / Door Hendrik Bolk. - Delft : Eburon, 1989. - 288 с. : ил.; 24 см.; ISBN 90-5166-053-7 - Search RSL');
  assert.deepEqual([b.type, b.title, b.city, b.publisher, b.year, b.totalPages, b.isbn], ['book', 'Organizing, changing, simulating', 'Delft', 'Eburon', '1989', '288', '90-5166-053-7']);
});

// ---------- Книги: издание, серия, платформа ----------

test('книга Юрайта: издание, серия, платформа', () => {
  const r = {
    type: 'book', authors: ['Зенин И. А.'], title: 'Гражданское и торговое право зарубежных стран', subtitle: 'Учебник и практикум для вузов',
    edition: '15-е издание', city: 'Москва', publisher: 'Издательство Юрайт', year: '2024', totalPages: '660', series: 'Высшее образование',
    isbn: '978-5-534-00000-0', siteName: 'Образовательная платформа Юрайт', url: 'https://urait.ru/bcode/535447', accessDate: D,
  };
  assert.equal(
    formatBibliography(r, O),
    'Зенин, И. А. Гражданское и торговое право зарубежных стран : Учебник и практикум для вузов / И. А. Зенин. — 15-е изд. — '
    + 'Москва : Издательство Юрайт, 2024. — 660 с. — (Высшее образование). — ISBN 978-5-534-00000-0. — Текст : электронный '
    + '// Образовательная платформа Юрайт : [сайт]. — URL: https://urait.ru/bcode/535447 (дата обращения: 28.11.2026).',
  );
});

// ---------- Сортировка ----------

test('сортировка по ГОСТу', () => {
  const s = (rec) => ({ id: rec.title, rec });
  const list = [
    s({ type: 'webpage', title: 'Zeta report', url: 'https://z' }),
    s({ type: 'article', title: 'Ценности', authors: ['Яковлев Я. Я.'], journal: 'Ж', year: '2020' }),
    s({ type: 'law', title: 'Об образовании', lawKind: 'Федеральный закон', lawDate: '29.12.2012', lawNumber: '273-ФЗ' }),
    s({ type: 'article', title: 'Alpha', authors: ['Adams A.'], journal: 'J', year: '2020' }),
    s({ type: 'law', title: 'Конституция Российской Федерации' }),
    s({ type: 'book', title: 'Социология', authors: ['Абрамов А. А.'], year: '2019' }),
  ];
  assert.deepEqual(sortSources(list, O).map((x) => x.id), ['Конституция Российской Федерации', 'Об образовании', 'Социология', 'Ценности', 'Alpha', 'Zeta report']);
});

// ---------- Word ----------

test('docx: zip с document.xml и текстом записей', () => {
  const bytes = makeDocx(['Иванов, И. И. Заглавие <тест> & «кавычки».', 'Второй источник.']);
  assert.deepEqual([...bytes.slice(0, 4)], [0x50, 0x4b, 0x03, 0x04]);
  const text = new TextDecoder().decode(bytes);
  assert.ok(text.includes('word/document.xml'));
  assert.ok(text.includes('[Content_Types].xml'));
  assert.ok(text.includes('1. Иванов, И. И. Заглавие &lt;тест&gt; &amp; «кавычки».'));
  assert.ok(text.includes('2. Второй источник.'));
  assert.ok(text.includes('СПИСОК ЛИТЕРАТУРЫ'));
  // Конец центрального каталога: 3 файла.
  const eocd = bytes.length - 22;
  assert.deepEqual([...bytes.slice(eocd, eocd + 4)], [0x50, 0x4b, 0x05, 0x06]);
  assert.equal(bytes[eocd + 10], 3);
});


test('закон с Гаранта: официальное наименование из абзаца p.s_3', () => {
  const head = 'Федеральный закон от 29 декабря 2012 г. N 273-ФЗ\n"Об образовании в Российской Федерации"';
  const body = `${head}\n\nС изменениями и дополнениями от:\n\n7 мая 2013 г.\n\nПринят Государственной Думой 21 декабря 2012 года\n\nОдобрен Советом Федерации 26 декабря 2012 года\n`;
  const r = parseLegalTitle(head, body);
  assert.deepEqual([r.title, r.lawKind, r.lawDate, r.lawNumber], ['Об образовании в Российской Федерации', 'Федеральный закон', '29.12.2012', '273-ФЗ']);
  assert.equal(r.lawAdoption, 'принят Государственной думой 21 декабря 2012 года : одобрен Советом Федерации 26 декабря 2012 года');
});
