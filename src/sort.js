// Порядок списка литературы, принятый в большинстве методичек:
// 1) нормативные акты — по юридической силе, внутри — по дате;
// 2) источники на русском — по алфавиту; 3) на иностранных языках — по алфавиту.

import { formatBibliography } from './formatter.js';
import { lawRank } from './law.js';

const CYR_START = /^[^A-Za-zА-Яа-яЁё]*[А-Яа-яЁё]/;

export function groupOf(rec, text) {
  if (rec.type === 'law') return 0;
  return CYR_START.test(text) ? 1 : 2;
}

const dateKey = (d) => {
  const m = String(d || '').match(/(\d{2})\.(\d{2})\.(\d{4})/);
  return m ? `${m[3]}${m[2]}${m[1]}` : '99999999';
};

/** Возвращает новый массив источников в порядке по ГОСТу. */
export function sortSources(list, options = {}) {
  const items = list.map((s) => {
    const text = formatBibliography(s.rec, options);
    return { s, text, group: groupOf(s.rec, text), rank: s.rec.type === 'law' ? lawRank(s.rec) : 0 };
  });
  items.sort((a, b) => a.group - b.group || a.rank - b.rank
    || (a.group === 0 ? dateKey(a.s.rec.lawDate).localeCompare(dateKey(b.s.rec.lawDate)) : 0)
    || a.text.localeCompare(b.text, a.group === 2 ? 'en' : 'ru', { sensitivity: 'base' }));
  return items.map((i) => i.s);
}
