import test from 'node:test';
import assert from 'node:assert/strict';
import { mapCrossref, mergeRecords, normalizeDoi, fetchCrossref, replaceWithCrossref } from '../src/crossref.js';
import { formatBibliography } from '../src/formatter.js';

const sample = {
  type: 'journal-article',
  title: ['Health values of <i>runners</i>'],
  author: [{ given: 'Anna', family: 'Lee' }, { given: 'Boris', family: 'Kim' }],
  'container-title': ['Sociological Studies'],
  issued: { 'date-parts': [[2022, 5]] },
  volume: '48', issue: '2', page: '33-41', DOI: '10.1234/abc.5', URL: 'https://doi.org/10.1234/abc.5',
};

test('normalizeDoi', () => {
  assert.equal(normalizeDoi('https://doi.org/10.1234/abc.5.'), '10.1234/abc.5');
  assert.equal(normalizeDoi('doi: 10.31857/S0132-1625'), '10.31857/S0132-1625');
  assert.equal(normalizeDoi('nothing'), '');
});

test('mapCrossref', () => {
  const r = mapCrossref(sample);
  assert.equal(r.title, 'Health values of runners');
  assert.equal(r.year, '2022');
  assert.deepEqual(r.authors[0], { family: 'Lee', given: 'Anna' });
  assert.equal(r.type, 'article');
});

test('mergeRecords: страница важнее, Crossref дополняет', () => {
  const page = { type: 'webpage', title: 'Ценности бегунов', authors: [], journal: '', url: 'https://site/x', doi: '10.1234/abc.5' };
  const m = mergeRecords(page, mapCrossref(sample));
  assert.equal(m.title, 'Ценности бегунов');
  assert.equal(m.journal, 'Sociological Studies');
  assert.equal(m.type, 'article');
  assert.equal(m.url, 'https://site/x');
  assert.equal(m.authors.length, 2);
});

test('fetchCrossref c подменённым fetch', async () => {
  const fake = async (url) => {
    assert.ok(url.endsWith(encodeURIComponent('10.1234/abc.5')));
    return { ok: true, status: 200, json: async () => ({ message: sample }) };
  };
  const r = await fetchCrossref('10.1234/abc.5', { fetchImpl: fake });
  assert.match(formatBibliography({ ...r, url: '' }, { nbsp: false }), /^Lee, A\. Health values of runners \/ A\. Lee, B\. Kim\./);
});

test('replaceWithCrossref: другой DOI — старая запись не просачивается', () => {
  const old = {
    type: 'article', title: 'Deep learning', authors: ['LeCun, Yann'], journal: 'Nature', volume: '521',
    issue: '7553', pages: '436-444', url: 'https://www.nature.com/articles/nature14539', medium: 'print',
    accessDate: '01.11.2026', siteName: 'Nature',
  };
  const r = replaceWithCrossref(old, mapCrossref(sample));
  assert.equal(r.title, 'Health values of runners');
  assert.equal(r.journal, 'Sociological Studies');
  assert.equal(r.pages, '33-41');
  assert.equal(r.url, 'https://doi.org/10.1234/abc.5');
  assert.equal(r.siteName, undefined);
  assert.equal(r.medium, 'print');
  assert.equal(r.accessDate, '01.11.2026');
  assert.deepEqual(r.authors, [{ family: 'Lee', given: 'Anna' }, { family: 'Kim', given: 'Boris' }]);
});

test('mapCrossref: сущности, «<» в тексте, штат в месте издания', () => {
  assert.equal(mapCrossref({ title: ['Q&amp;A on R&amp;D &#8212; <i>review</i>'] }).title, 'Q&A on R&D — review');
  assert.equal(mapCrossref({ title: ['Effect when p < 0.05 and q > 1'] }).title, 'Effect when p < 0.05 and q > 1');
  assert.equal(mapCrossref({ title: ['CO<sub>2</sub> emissions'] }).title, 'CO2 emissions');
  assert.equal(mapCrossref({ 'publisher-location': 'New York, NY' }).city, 'New York');
  assert.equal(mapCrossref({ 'publisher-location': 'Cham' }).city, 'Cham');
});
