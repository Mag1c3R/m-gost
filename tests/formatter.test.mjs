import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatBibliography, formatFootnote, parseAuthor, initialsOf, normalizePages, fixTitleCase,
} from '../src/formatter.js';

const O = { nbsp: false };
const D = '28.11.2026';

const article = {
  type: 'article',
  authors: ['Иванов Иван Иванович', 'Петров Пётр Петрович'],
  title: 'Ценностные ориентации молодёжи',
  journal: 'Социологические исследования',
  year: '2024', issue: '3', pages: '45-58',
  url: 'https://cyberleninka.ru/article/n/x', accessDate: D,
};

test('разбор авторов', () => {
  assert.deepEqual(parseAuthor('Иванов Иван Иванович'), { family: 'Иванов', given: 'Иван Иванович' });
  assert.deepEqual(parseAuthor('Иванов, И. И.'), { family: 'Иванов', given: 'И. И.' });
  assert.deepEqual(parseAuthor('Иванов И.И.'), { family: 'Иванов', given: 'И.И.' });
  assert.deepEqual(parseAuthor('И. И. Иванов'), { family: 'Иванов', given: 'И. И.' });
  assert.deepEqual(parseAuthor('John A. Smith'), { family: 'Smith', given: 'John A.' });
  assert.deepEqual(parseAuthor({ given: 'Anna', family: 'Lee' }), { family: 'Lee', given: 'Anna' });
});

test('инициалы', () => {
  assert.deepEqual(initialsOf('Иван Иванович'), ['И.', 'И.']);
  assert.deepEqual(initialsOf('И.И.'), ['И.', 'И.']);
  assert.deepEqual(initialsOf('Жан-Поль'), ['Ж.-П.']);
});

test('страницы и капс', () => {
  assert.equal(normalizePages('С. 45 - 58'), '45–58');
  assert.equal(normalizePages('pp. 1—9'), '1–9');
  assert.equal(fixTitleCase('ЦЕННОСТНЫЕ ОРИЕНТАЦИИ МОЛОДЁЖИ'), 'Ценностные ориентации молодёжи');
  assert.equal(fixTitleCase('Роль ВАК в науке'), 'Роль ВАК в науке');
});

test('статья, 2 автора, электронная', () => {
  assert.equal(
    formatBibliography(article, O),
    'Иванов, И. И. Ценностные ориентации молодёжи / И. И. Иванов, П. П. Петров. — Текст : электронный ' +
    '// Социологические исследования. — 2024. — № 3. — С. 45–58. — URL: https://cyberleninka.ru/article/n/x ' +
    '(дата обращения: 28.11.2026).',
  );
});

test('статья с томом и DOI, печатная', () => {
  const r = { ...article, volume: '15', doi: '10.31857/S0132', medium: 'print' };
  assert.equal(
    formatBibliography(r, O),
    'Иванов, И. И. Ценностные ориентации молодёжи / И. И. Иванов, П. П. Петров. — Текст : непосредственный ' +
    '// Социологические исследования. — 2024. — Т. 15, № 3. — С. 45–58. — DOI: 10.31857/S0132.',
  );
});

test('4 автора — без заголовка', () => {
  const r = { ...article, authors: ['Иванов И. И.', 'Петров П. П.', 'Сидоров С. С.', 'Козлов К. К.'], url: '' };
  assert.equal(
    formatBibliography(r, O),
    'Ценностные ориентации молодёжи / И. И. Иванов, П. П. Петров, С. С. Сидоров, К. К. Козлов. — Текст : электронный ' +
    '// Социологические исследования. — 2024. — № 3. — С. 45–58.',
  );
});

test('5 авторов — первые трое и [и др.]', () => {
  const r = { ...article, authors: ['А А', 'Б Б', 'В В', 'Г Г', 'Д Д'], url: '' };
  assert.match(formatBibliography(r, O), /^Ценностные ориентации молодёжи \/ А\. А, Б\. Б, В\. В \[и др\.\]\. — Текст/);
});

test('англоязычная статья', () => {
  const r = {
    type: 'article', authors: ['John A. Smith'], title: 'Running and health values',
    journal: 'Journal of Sport Sociology', year: '2023', volume: '7', issue: '2', pages: '10-20',
  };
  assert.equal(
    formatBibliography(r, O),
    'Smith, J. A. Running and health values / J. A. Smith. — Text : electronic // Journal of Sport Sociology. ' +
    '— 2023. — Vol. 7, no. 2. — P. 10–20.',
  );
});

test('книга', () => {
  const r = {
    type: 'book', authors: ['Тощенко Жан Терентьевич'], title: 'Социология управления', subtitle: 'учебник',
    city: 'Москва', publisher: 'Юрайт', year: '2020', totalPages: '300', medium: 'print',
  };
  assert.equal(
    formatBibliography(r, O),
    'Тощенко, Ж. Т. Социология управления : учебник / Ж. Т. Тощенко. — Москва : Юрайт, 2020. — 300 с. ' +
    '— Текст : непосредственный.',
  );
});

test('веб-страница', () => {
  const r = {
    type: 'webpage', title: 'Росстат: население России', siteName: 'Росстат',
    url: 'https://rosstat.gov.ru/x', accessDate: D,
  };
  assert.equal(
    formatBibliography(r, O),
    'Росстат: население России. — Текст : электронный // Росстат : [сайт]. — URL: https://rosstat.gov.ru/x ' +
    '(дата обращения: 28.11.2026).',
  );
});

test('подстрочная ссылка с цитируемой страницей', () => {
  assert.equal(
    formatFootnote({ ...article, url: '' }, O, '47'),
    'Иванов И. И., Петров П. П. Ценностные ориентации молодёжи // Социологические исследования. 2024. № 3. С. 47.',
  );
});

test('без двойных точек и с неразрывными пробелами', () => {
  const r = { ...article, title: 'Заглавие.', journal: 'Журнал.' };
  const out = formatBibliography(r);
  const N = String.fromCharCode(160);
  assert.ok(!out.includes('..'));
  assert.ok(out.includes(`И.${N}И.${N}Иванов`));
  assert.ok(out.includes('Заглавие / '));
  assert.ok(out.includes(`С.${N}45–58`));
  assert.ok(out.includes(`.${N}— Текст`));
});

test('электронная книга: «Текст : электронный» перед URL и DOI', () => {
  const r = {
    type: 'book', authors: ['Тощенко Жан Терентьевич'], title: 'Социология управления', subtitle: 'учебник',
    city: 'Москва', publisher: 'Юрайт', year: '2020', totalPages: '300', isbn: '978-5-534-00000-0',
    url: 'https://urait.ru/bcode/1', accessDate: D, doi: '10.1/x',
  };
  assert.equal(
    formatBibliography(r, O),
    'Тощенко, Ж. Т. Социология управления : учебник / Ж. Т. Тощенко. — Москва : Юрайт, 2020. — 300 с. ' +
    '— ISBN 978-5-534-00000-0. — Текст : электронный. — URL: https://urait.ru/bcode/1 ' +
    '(дата обращения: 28.11.2026). — DOI: 10.1/x.',
  );
});

test('язык записи — по заглавию, а не по сайту или журналу', () => {
  const r = {
    type: 'article', authors: ['John Smith'], title: 'Running and health', journal: 'Вестник МГУ',
    siteName: 'КиберЛенинка', year: '2024', issue: '3', pages: '45-58',
  };
  assert.match(formatBibliography(r, O), /— Text : electronic \/\/ Вестник МГУ\. — 2024\. — no\. 3\. — P\. 45–58\.$/);
  assert.match(formatBibliography({ ...article, url: '' }, O), /Текст : электронный/);
});

test('подзаголовок у статьи и без дубля', () => {
  const r = { ...article, url: '', subtitle: 'опыт опроса студентов' };
  assert.match(formatBibliography(r, O), /^Иванов, И\. И\. Ценностные ориентации молодёжи : опыт опроса студентов \/ И\. И\. Иванов/);
  assert.match(formatFootnote(r, O), /Ценностные ориентации молодёжи : опыт опроса студентов \/\/ /);
  const dup = { ...article, url: '', title: 'Ценностные ориентации молодёжи: опыт опроса студентов', subtitle: 'Опыт опроса студентов' };
  assert.match(formatBibliography(dup, O), /^Иванов, И\. И\. Ценностные ориентации молодёжи: опыт опроса студентов \/ /);
});

test('статья без журнала — без пустого «//»', () => {
  const r = { ...article, journal: '', url: '' };
  assert.equal(
    formatBibliography(r, O),
    'Иванов, И. И. Ценностные ориентации молодёжи / И. И. Иванов, П. П. Петров. — Текст : электронный. ' +
    '— 2024. — № 3. — С. 45–58.',
  );
  assert.equal(formatFootnote(r, O), 'Иванов И. И., Петров П. П. Ценностные ориентации молодёжи. 2024. № 3. С. 45–58.');
});

test('DOI с «doi:» и ссылкой', () => {
  assert.match(formatBibliography({ ...article, url: '', doi: 'doi: 10.1234/x' }, O), /— DOI: 10\.1234\/x\.$/);
  assert.match(formatBibliography({ ...article, url: '', doi: 'https://dx.doi.org/10.1234/x' }, O), /— DOI: 10\.1234\/x\.$/);
});

test('страницы с буквами не портятся', () => {
  assert.equal(normalizePages('С1–С9'), 'С1–С9');
  assert.equal(normalizePages('P123'), 'P123');
  assert.equal(normalizePages('С. 45 - 58'), '45–58');
  assert.equal(normalizePages('pp 1-9'), '1–9');
});

test('коллективный автор — только после «/»', () => {
  const r = { type: 'webpage', authors: ['Росстат'], title: 'Население', siteName: 'Росстат', url: 'https://rosstat.gov.ru', accessDate: D };
  assert.match(formatBibliography(r, O), /^Население \/ Росстат\. — Текст : электронный/);
  assert.match(formatFootnote(r, O), /^Население \/ Росстат \/\/ Росстат\./);
  const mixed = { ...article, url: '', authors: ['Иванов Иван Иванович', 'Росстат'] };
  assert.match(formatBibliography(mixed, O), /^Иванов, И\. И\. Ценностные ориентации молодёжи \/ И\. И\. Иванов ; Росстат\. — /);
});

test('латинские инициалы', () => {
  assert.deepEqual(initialsOf('Al'), ['A.']);
  assert.deepEqual(initialsOf('Jo Ann'), ['J.', 'A.']);
  assert.deepEqual(initialsOf('Yu'), ['Yu.']);
  assert.deepEqual(initialsOf('Th.'), ['Th.']);
});

test('капс: аббревиатуры, римские цифры, Россия', () => {
  assert.equal(fixTitleCase('РОЛЬ ВАК В РАЗВИТИИ НАУКИ РОССИИ'), 'Роль ВАК в развитии науки России');
  assert.equal(fixTitleCase('РОССИЙСКАЯ МОЛОДЁЖЬ В XXI ВЕКЕ'), 'Российская молодёжь в XXI веке');
  assert.equal(fixTitleCase('ВЛИЯНИЕ COVID-19 НА ВВП СПБГУ'), 'Влияние COVID-19 на ВВП СПбГУ');
  assert.equal(fixTitleCase('Роль Государства В Развитии ВАК И iPhone', { force: true }), 'Роль государства в развитии ВАК и iPhone');
  assert.equal(fixTitleCase('Роль ВАК в науке'), 'Роль ВАК в науке');
});

test('капс: марки с цифрами и аббревиатуры без гласных (eLibrary)', () => {
  assert.equal(
    fixTitleCase('ПОВЫШЕНИЕ ЭФФЕКТИВНОСТИ ЭЦНК5А-250-1400 ПУТЕМ ВНЕДРЕНИЯ УСТРОЙСТВА ИЗОЛЯЦИИ НЕГЕРМЕТИЧНОСТИ (УИН-55-31-350-Т100) В НКТ'),
    'Повышение эффективности ЭЦНК5А-250-1400 путем внедрения устройства изоляции негерметичности (УИН-55-31-350-Т100) в НКТ',
  );
  assert.equal(fixTitleCase('РАЗВИТИЕ ЖКХ В 2010-Х ГОДАХ'), 'Развитие ЖКХ в 2010-х годах');
  assert.equal(fixTitleCase('ЭКОНОМИКА РЕГИОНА В 1990–2000 ГГ.'), 'Экономика региона в 1990–2000 гг.');
  assert.equal(fixTitleCase('ДОХОДЫ В МЛН РУБЛЕЙ ПО ДАННЫМ PCR'), 'Доходы в млн рублей по данным PCR');
  assert.equal(fixTitleCase('ВЛИЯНИЕ COVID-19 НА ВВП СПБГУ'), 'Влияние COVID-19 на ВВП СПбГУ');
});
