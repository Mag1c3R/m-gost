// Номера страниц статьи из её PDF (КиберЛенинка не указывает их в разметке).
// Функция внедряется во вкладку через chrome.scripting.executeScript({ func, args: [pdfUrl] }),
// поэтому самодостаточна. Запрос идёт с той же страницы, что и PDF, — отдельных разрешений не нужно.
//
// Как ищем: распаковываем текстовые потоки страниц (FlateDecode) и в каждом собираем «голые» числа
// из одного блока текста — так набираются колонтитулы. Затем ищем n, при котором на k-й странице
// PDF стоит n + k. Если такой последовательности нет — честно ничего не возвращаем.

export async function findPdfPageRange(pdfUrl, maxBytes = 15 * 1024 * 1024) {
  try {
    if (new URL(pdfUrl, location.href).origin !== location.origin) return null;
    const res = await fetch(pdfUrl, { credentials: 'include' });
    if (!res.ok) return null;
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.length > maxBytes || String.fromCharCode(...buf.slice(0, 5)) !== '%PDF-') return null;
    const text = new TextDecoder('latin1').decode(buf);

    const inflate = async (bytes) => {
      const ds = new DecompressionStream('deflate');
      const writer = ds.writable.getWriter();
      writer.write(bytes).catch(() => {});
      writer.close().catch(() => {});
      const reader = ds.readable.getReader();
      const chunks = [];
      try {
        for (;;) { const { value, done } = await reader.read(); if (done) break; chunks.push(value); }
      } catch (e) { /* хвост после конца потока — то, что успели прочитать, годится */ }
      const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
      let at = 0;
      for (const c of chunks) { out.set(c, at); at += c.length; }
      return new TextDecoder('latin1').decode(out);
    };

    const pages = [];
    const re = /<<([^]*?)>>\s*stream\r?\n/g;
    let m;
    while ((m = re.exec(text)) && pages.length < 400) {
      if (!/FlateDecode/.test(m[1]) || /\/Subtype\s*\/Image|\/Type\s*\/(XObject|XRef|ObjStm)/.test(m[1])) continue;
      const start = m.index + m[0].length;
      const end = text.indexOf('endstream', start);
      if (end < 0) break;
      const content = await inflate(buf.subarray(start, end));
      if (!/\bBT\b/.test(content)) continue;
      // Числа, которые составляют весь текст одной операции вывода («(89)Tj», «[(8)-5(9)]TJ»)
      // и стоят у верхнего или нижнего края листа — это колонтитулы, а не сноски в тексте.
      // Колонтитул часто в одном блоке с бегущей строкой, поэтому смотрим операции, а не блоки.
      const nums = new Set();
      const tok = /BT\b|(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+Tm\b|(-?[\d.]+)\s+(-?[\d.]+)\s+T[dD]\b|(\((?:\\.|[^\\)])*\)\s*Tj|\[[^\]]*\]\s*TJ)/g;
      let y = 0;
      let t;
      while ((t = tok.exec(content))) {
        if (t[0] === 'BT') y = 0;
        else if (t[6] !== undefined) y = Number(t[6]);
        else if (t[8] !== undefined) y += Number(t[8]);
        else if (t[9]) {
          const joined = (t[9].match(/\((?:\\.|[^\\)])*\)/g) || []).map((x) => x.slice(1, -1)).join('').trim();
          if (/^\d{1,4}$/.test(joined) && (y < 100 || y > 720)) nums.add(Number(joined));
        }
      }
      pages.push(nums);
    }
    if (!pages.length) return null;
    // Одна страница: верим, только если число на ней одно.
    if (pages.length === 1 && pages[0].size !== 1) return null;

    if (pages.length === 1) {
      const [n] = pages[0];
      return n > 0 ? { first: n, last: n, found: 1, text: String(n) } : null;
    }

    // Самая длинная цепочка n, n+1, n+2 … по потокам в порядке следования (каждое число — в своём,
    // более позднем потоке). Между страницами бывают служебные потоки (до трёх подряд), а одна
    // страница может быть без номера, поэтому допускаем пропуск одного номера.
    let best = null;
    pages.forEach((set, k0) => {
      for (const start of set) {
        let k = k0;
        let n = start;
        let found = 1;
        for (;;) {
          let next = -1;
          let step = 0;
          for (const s of [1, 2]) {
            next = pages.findIndex((p, i) => i > k && i <= k + 3 + s && p.has(n + s));
            if (next >= 0) { step = s; break; }
          }
          if (next < 0) break;
          n += step;
          k = next;
          found += 1;
        }
        const better = !best || found > best.found || (found === best.found && start > best.first);
        if (better) best = { first: start, last: n, found };
      }
    });
    // Хотя бы три номера подряд и не меньше половины страниц диапазона — иначе это не колонтитулы.
    if (!best || best.found < 3 || best.found < (best.last - best.first + 1) / 2) return null;
    return { ...best, text: `${best.first}-${best.last}` };
  } catch (e) {
    return null;
  }
}
