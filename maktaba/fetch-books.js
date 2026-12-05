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

const { execSync } = require('child_process');
const nrm = t => String(t || '').replace(/[ً-ٟـ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/\s+/g, ' ').trim();
function epubTitle(f) { try { const x = execSync(`unzip -p "${f}" '*.opf'`, { maxBuffer: 1e7 }).toString(); return ((x.match(/<dc:title[^>]*>([\s\S]*?)<\/dc:title>/) || [])[1] || '').trim(); } catch (e) { return ''; } }
async function arabic() {
  // نحيدو الكتب العربية القديمة اللي ما تأكدناش من العنوان ديالها
  for (const o of old) if (o.lang === 'ar' && !o.ok) { try { fs.unlinkSync(path.join(__dirname, o.file)); } catch (e) {} }
  for (const b of AR) {
    const prev = old.find(x => x.lang === 'ar' && x.ok && x.title === b.t);
    if (prev && fs.existsSync(path.join(__dirname, prev.file))) { cat.push({ ...prev, author: b.a, cat: b.c }); continue; }
    try {
      const sr = await (await get(`https://www.hindawi.org/search/keyword/${encodeURIComponent(b.t)}/`)).text();
      const ids = [...new Set([...sr.matchAll(/\/books\/(\d{4,})/g)].map(m => m[1]))];
      let done = false;
      for (const bid of ids.slice(0, 10)) {
        const page = await (await get(`https://www.hindawi.org/books/${bid}/`)).text();
        const ep = (page.match(/["'](https?:\/\/[^"']+\.epub|\/[^"']+\.epub)["']/i) || [])[1];
        if (!ep) continue;
        const r = await get(ep.startsWith('http') ? ep : 'https://www.hindawi.org' + ep, 120000); if (!r.ok) continue;
        const id = 'h' + bid, file = `books/${id}.epub`, fp = path.join(__dirname, file);
        fs.writeFileSync(fp, Buffer.from(await r.arrayBuffer()));
        const real = epubTitle(fp);
        if (nrm(real) !== nrm(b.t)) { console.log('  skip', bid, real); fs.unlinkSync(fp); await sleep(300); continue; }
        cat.push({ id, title: b.t, author: b.a, lang: 'ar', cat: b.c, file, src: 'مؤسسة هنداوي', url: `https://www.hindawi.org/books/${bid}/`, size: fs.statSync(fp).size, ok: 1 });
        console.log('ar ok', b.t, bid); done = true; break;
      }
      if (!done) console.log('ar NOT FOUND', b.t);
      await sleep(600);
    } catch (e) { console.log('ar fail', b.t, e.message); }
  }
}

(async () => {
  await arabic();
  if (!process.env.AR_ONLY) await english(); else cat.push(...old.filter(b => b.lang === 'en'));
  fs.writeFileSync(OUT, JSON.stringify(cat, null, 0));
  console.log('books:', cat.filter(b => b.lang === 'ar').length, 'ar,', cat.filter(b => b.lang === 'en').length, 'en');
})();
