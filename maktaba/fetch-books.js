// مكتبتي — كيخدم فـ GitHub Actions: كيحمّل الكتب ويحطها داخل التطبيق (maktaba/books) ويكتب catalog.json
// الإنجليزية: Project Gutenberg (ملكية عامة) · العربية: مؤسسة هنداوي (كتب مجانية) — مع ذكر المصدر
const fs = require('fs'), path = require('path');
const DIR = path.join(__dirname, 'books'); fs.mkdirSync(DIR, { recursive: true });
const OUT = path.join(__dirname, 'catalog.json');
const UA = { 'User-Agent': 'Mozilla/5.0 (Maktaba app; +https://github.com/yassine7-dot/Kora)' };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const get = (u, t = 60000) => fetch(u, { headers: UA, redirect: 'follow', signal: AbortSignal.timeout(t) });
let old = []; try { old = JSON.parse(fs.readFileSync(OUT, 'utf8')); } catch (e) {}
const have = new Map(old.map(b => [b.id, b]));
const cat = [];

const EN_TOPICS = [['', 'popular', 4], ['detective', 'mystery', 1], ['adventure', 'adventure', 1], ['love', 'romance', 1], ['science fiction', 'scifi', 1], ['children', 'kids', 1], ['philosophy', 'philosophy', 1]];
const AR = (fs.existsSync(path.join(__dirname, 'books.txt')) ? fs.readFileSync(path.join(__dirname, 'books.txt'), 'utf8') : '')
  .split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('#')).map(l => { const [t, a, c] = l.split('|').map(x => (x || '').trim()); return { t, a, c: c || 'adab' }; });

async function english() {
  const seen = new Set();
  for (const [topic, tag, pages] of EN_TOPICS) {
    for (let p = 1; p <= pages; p++) {
      let d; try { d = await (await get(`https://gutendex.com/books/?languages=en${topic ? '&topic=' + encodeURIComponent(topic) : ''}&page=${p}`)).json(); } catch (e) { console.log('gutendex fail', topic, e.message); continue; }
      for (const b of d.results || []) {
        const id = 'g' + b.id; if (seen.has(id)) continue; seen.add(id);
        const author = ((b.authors[0] || {}).name || '').split(',').reverse().join(' ').trim();
        const entry = { id, title: b.title, author, lang: 'en', cat: tag, file: `books/${id}.txt`, src: 'Project Gutenberg', url: `https://www.gutenberg.org/ebooks/${b.id}` };
        const f = path.join(__dirname, entry.file);
        if (!fs.existsSync(f)) {
          try {
            const r = await get(`https://www.gutenberg.org/cache/epub/${b.id}/pg${b.id}.txt`);
            if (!r.ok) throw new Error(r.status);
            let t = await r.text();
            const s = t.search(/\*\*\* ?START OF (THE|THIS) PROJECT GUTENBERG[^\n]*\n/i); if (s >= 0) t = t.slice(t.indexOf('\n', s) + 1);
            const e = t.search(/\*\*\* ?END OF (THE|THIS) PROJECT GUTENBERG/i); if (e > 0) t = t.slice(0, e);
            if (t.length > 2.5e6) { console.log('skip big', id); continue; }
            fs.writeFileSync(f, t.trim());
            await sleep(400);
          } catch (e) { console.log('en fail', id, e.message); continue; }
        }
        entry.size = fs.statSync(f).size; cat.push(entry);
      }
    }
  }
}

async function arabic() {
  for (const b of AR) {
    const prev = [...have.values()].find(x => x.lang === 'ar' && x.title === b.t);
    if (prev && fs.existsSync(path.join(__dirname, prev.file))) { cat.push({ ...prev, cat: b.c }); continue; }
    try {
      const sr = await (await get(`https://www.hindawi.org/search/keyword/${encodeURIComponent(b.t)}/`)).text();
      const ids = [...new Set([...sr.matchAll(/\/books\/(\d{4,})/g)].map(m => m[1]))];
      if (!ids.length) { console.log('ar not found', b.t, sr.length, sr.slice(0, 300).replace(/\s+/g, ' ')); continue; }
      let done = false;
      for (const bid of ids.slice(0, 4)) {
        const page = await (await get(`https://www.hindawi.org/books/${bid}/`)).text();
        const title = (page.match(/<h1[^>]*>([\s\S]*?)<\/h1>/) || [])[1]?.replace(/<[^>]+>/g, '').trim() || '';
        if (!page.includes(b.t)) continue;
        const ep = (page.match(/["'](https?:\/\/[^"']+\.epub|\/[^"']+\.epub)["']/i) || [])[1];
        if (!ep) { console.log('no epub link on', bid, [...page.matchAll(/href="([^"]*(download|epub|pdf)[^"]*)"/gi)].slice(0,5).map(m=>m[1]).join(' ')); continue; }
        const url = ep.startsWith('http') ? ep : 'https://www.hindawi.org' + ep;
        const r = await get(url, 120000); if (!r.ok) continue;
        const buf = Buffer.from(await r.arrayBuffer());
        const id = 'h' + bid, file = `books/${id}.epub`;
        fs.writeFileSync(path.join(__dirname, file), buf);
        cat.push({ id, title: b.t, author: b.a, lang: 'ar', cat: b.c, file, src: 'مؤسسة هنداوي', url: `https://www.hindawi.org/books/${bid}/`, size: buf.length });
        done = true; break;
      }
      if (!done) console.log('ar no epub', b.t);
      await sleep(800);
    } catch (e) { console.log('ar fail', b.t, e.message); }
  }
}

(async () => {
  await arabic();
  if (!process.env.AR_ONLY) await english(); else cat.push(...old.filter(b => b.lang === 'en'));
  fs.writeFileSync(OUT, JSON.stringify(cat, null, 0));
  console.log('books:', cat.filter(b => b.lang === 'ar').length, 'ar,', cat.filter(b => b.lang === 'en').length, 'en');
})();
