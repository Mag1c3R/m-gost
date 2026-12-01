import test from 'node:test';
import assert from 'node:assert/strict';
import { formatBibliography, formatFootnote, formatInText, kind2003 } from '../src/formatter.js';
import { parseLegalTitle } from '../src/law.js';

const O = { nbsp: false };
const OLD = { nbsp: false, standard: '2003' };
const D = '28.11.2026';

const law = {
  type: 'law', title: 'Об образовании в Российской Федерации', lawKind: 'Федеральный закон', lawDate: '29.12.2012',
  lawNumber: '273-ФЗ', siteName: 'КонсультантПлюс', url: 'https://www.consultant.ru/document/cons_doc_LAW_140174/', accessDate: D,
};
const article = {
  type: 'article', authors: ['Иванов Иван Иванович', 'Петров Пётр Петрович'], title: 'Ценностные ориентации молодёжи',
  journal: 'Социологические исследования', year: '2024', issue: '3', pages: '45-58', url: 'https://cyberleninka.ru/article/n/x', accessDate: D,
};

// ---------- Стандарт по умолчанию ----------

test('по умолчанию — ГОСТ Р 7.0.100-2018', () => {
  const s = formatBibliography(law, O);
  assert.match(s, /— Текст : электронный \/\/ КонсультантПлюс : \[сайт\]\. — URL:/);
  assert.ok(!s.includes('[Электронный ресурс]'));
});

test('ГОСТ Р 7.0.100-2018: закон без «принят/одобрен» по настройке', () => {
  const withAdoption = { ...law, lawAdoption: 'принят Государственной думой 21 декабря 2012 года' };
  assert.match(formatBibliography(withAdoption, O), /№ 273-ФЗ : \[принят Государственной думой 21 декабря 2012 года\]\. — Текст/);
  assert.equal(
    formatBibliography(withAdoption, { ...O, lawAdoption: false }),
    'Об образовании в Российской Федерации : Федеральный закон от 29.12.2012 № 273-ФЗ. — Текст : электронный // КонсультантПлюс : [сайт]. '
    + '— URL: https://www.consultant.ru/document/cons_doc_LAW_140174/ (дата обращения: 28.11.2026).',
  );
});

// ---------- ГОСТ 7.1-2003 ----------

test('ГОСТ 7.1-2003: закон (пример из плана)', () => {
  assert.equal(
    formatBibliography(law, OLD),
    'Об образовании в Российской Федерации [Электронный ресурс] : федер. закон от 29.12.2012 № 273-ФЗ // КонсультантПлюс. '
    + '— Режим доступа: https://www.consultant.ru/document/cons_doc_LAW_140174/ (дата обращения: 28.11.2026).',
  );
  assert.equal(kind2003('Указ Президента Российской Федерации'), 'указ Президента Рос. Федерации');
  assert.equal(kind2003('Федеральный конституционный закон'), 'федер. конституц. закон');
  assert.equal(
    formatFootnote(law, OLD, '5'),
    'Об образовании в Российской Федерации [Электронный ресурс] : федер. закон от 29.12.2012 № 273-ФЗ // КонсультантПлюс. Ст. 5. '
    + 'URL: https://www.consultant.ru/document/cons_doc_LAW_140174/ (дата обращения: 28.11.2026).',
  );
});

test('ГОСТ 7.1-2003: статья, 4 автора, печатная книга', () => {
  assert.equal(
    formatBibliography(article, OLD),
    'Иванов, И. И. Ценностные ориентации молодёжи [Электронный ресурс] / И. И. Иванов, П. П. Петров // Социологические исследования. '
    + '— 2024. — № 3. — С. 45–58. — Режим доступа: https://cyberleninka.ru/article/n/x (дата обращения: 28.11.2026).',
  );
  const four = { ...article, authors: ['Иванов И. И.', 'Петров П. П.', 'Сидоров С. С.', 'Козлов К. К.'], url: '', medium: 'print' };
  assert.equal(formatBibliography(four, OLD), 'Ценностные ориентации молодёжи / И. И. Иванов [и др.] // Социологические исследования. — 2024. — № 3. — С. 45–58.');
  const book = {
    type: 'book', authors: ['Тощенко Жан Терентьевич'], title: 'Социология управления', subtitle: 'учебник',
    city: 'Москва', publisher: 'Юрайт', year: '2020', totalPages: '300', medium: 'print',
  };
  assert.equal(formatBibliography(book, OLD), 'Тощенко, Ж. Т. Социология управления : учебник / Ж. Т. Тощенко. — М. : Юрайт, 2020. — 300 с.');
  assert.equal(
    formatBibliography({ ...book, medium: 'electronic', url: 'https://urait.ru/bcode/1', accessDate: D, city: 'Санкт-Петербург' }, OLD),
    'Тощенко, Ж. Т. Социология управления [Электронный ресурс] : учебник / Ж. Т. Тощенко. — СПб. : Юрайт, 2020. — 300 с. '
    + '— Режим доступа: https://urait.ru/bcode/1 (дата обращения: 28.11.2026).',
  );
});

test('ГОСТ 7.1-2003: диссертация, сайт, английская статья', () => {
  const thesis = {
    type: 'thesis', thesisKind: 'dissertation', authors: ['Артамонова Виктория Владимировна'],
    title: 'Геймификация как инструмент управления трудовой мотивацией', specialty: '22.00.08 - Социология управления',
    degree: 'кандидата социологических наук', city: 'Москва', year: '2022', totalPages: '219', medium: 'print',
  };
  assert.equal(
    formatBibliography(thesis, OLD),
    'Артамонова, В. В. Геймификация как инструмент управления трудовой мотивацией : дис. … канд. социол. наук : 22.00.08 '
    + '/ Артамонова Виктория Владимировна. — М., 2022. — 219 с.',
  );
  assert.match(formatBibliography({ ...thesis, thesisKind: 'autoreferat' }, OLD), / : автореф\. дис\. … канд\. социол\. наук : 22\.00\.08 /);
  assert.equal(
    formatBibliography({ type: 'webpage', title: 'Росстат: население России', siteName: 'Росстат', url: 'https://rosstat.gov.ru/x', accessDate: D }, OLD),
    'Росстат: население России [Электронный ресурс] // Росстат. — Режим доступа: https://rosstat.gov.ru/x (дата обращения: 28.11.2026).',
  );
  const en = { type: 'article', authors: ['John A. Smith'], title: 'Running and health values', journal: 'Journal of Sport Sociology', year: '2023', volume: '7', issue: '2', pages: '10-20', url: 'https://x.org/a', accessDate: D };
  assert.equal(
    formatBibliography(en, OLD),
    'Smith, J. A. Running and health values [Electronic resource] / J. A. Smith // Journal of Sport Sociology. — 2023. — Vol. 7, no. 2. '
    + '— P. 10–20. — Mode of access: https://x.org/a (date of access: 28.11.2026).',
  );
});

// ---------- Внутритекстовая ссылка ----------

test('внутритекстовая ссылка', () => {
  assert.equal(formatInText(article, O, '47'), '[Иванов, 2024, с. 47]');
  assert.equal(formatInText(article, O), '[Иванов, 2024]');
  const four = { ...article, authors: ['А А', 'Б Б', 'В В', 'Г Г'], title: 'Ремонт и эксплуатация оборудования нефтегазовых скважин' };
  assert.equal(formatInText(four, O, '15'), '[Ремонт и эксплуатация оборудования нефтегазовых скважин, 2024, с. 15]');
  const long = { ...four, title: 'О внесении изменений в статьи 22 и 48 Федерального закона «О государственной службе»' };
  assert.equal(formatInText(long, O), '[О внесении изменений в статьи 22…, 2024]');
  assert.equal(formatInText(law, O, '5'), '[Об образовании в Российской Федерации, 2012, ст. 5]');
  assert.equal(formatInText({ type: 'article', authors: ['John Smith'], title: 'Running', journal: 'J', year: '2023' }, O, '10-12'), '[Smith, 2023, p. 10–12]');
  assert.equal(formatInText({ type: 'webpage', title: 'Росстат: население России', siteName: 'Росстат' }, O), '[Росстат: население России]');
});

// ---------- pravo.gov.ru ----------

test('pravo.gov.ru: вложенные кавычки и ИПС', () => {
  const pub = parseLegalTitle('Федеральный закон от 30.12.2012 № 295-ФЗ\n"О внесении изменений в статьи 22 и 48 Федерального закона "О государственной гражданской службе Российской Федерации"');
  assert.equal(pub.title, 'О внесении изменений в статьи 22 и 48 Федерального закона «О государственной гражданской службе Российской Федерации»');
  assert.deepEqual([pub.lawKind, pub.lawDate, pub.lawNumber], ['Федеральный закон', '30.12.2012', '295-ФЗ']);
  const cons = parseLegalTitle('Федеральный закон от 30.12.2012 N 295-ФЗ "О внесении изменений в статьи 22 и 48 Федерального закона "О государственной гражданской службе Российской Федерации""');
  assert.equal(cons.title, pub.title);
  const ips = parseLegalTitle('Федеральный закон "Об образовании в Российской Федерации"',
    'РОССИЙСКАЯ ФЕДЕРАЦИЯ\nФЕДЕРАЛЬНЫЙ ЗАКОН\nОб образовании в Российской Федерации\nПринят Государственной Думой 21 декабря 2012 года\nОдобрен Советом Федерации 26 декабря 2012 года\n');
  assert.deepEqual([ips.title, ips.lawKind, ips.lawDate, ips.lawNumber], ['Об образовании в Российской Федерации', 'Федеральный закон', '', '']);
  assert.match(ips.lawAdoption, /^принят Государственной думой 21 декабря 2012 года : одобрен Советом Федерации/);
});
