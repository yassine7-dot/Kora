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

// LibriVox: كتب مسموعة بأصوات بشرية (متطوعين)، ملكية عامة
const AUDD = path.join(__dirname, 'audio'); fs.mkdirSync(AUDD, { recursive: true });
async function librivox(e, gid) {
  const mf = path.join(AUDD, e.id + '.json');
  if (fs.existsSync(mf)) { const m = JSON.parse(fs.readFileSync(mf, 'utf8')); if (m.chapters && m.chapters.length) e.audio = 1; return; }
  if (old.find(o => o.id === e.id && o.lvChecked && !o.audio)) { e.lvChecked = 1; return; }
  e.lvChecked = 1;
  const t = e.title.split(/[;:]/)[0].trim();
  try {
    const d = await (await get(`https://librivox.org/api/feed/audiobooks/?title=${encodeURIComponent('^' + t)}&format=json&extended=1`)).json();
    const list = (d.books || []).filter(b => (b.language || '').toLowerCase() === 'english');
    const pick = list.find(b => String(b.url_text_source || '').match(new RegExp(`/(ebooks|etext)/${gid}\\b`))) ||
                 list.find(b => (b.authors || []).some(a => e.author.toLowerCase().includes(String(a.last_name || '').toLowerCase())) && !/abridg|dramatic/i.test(b.title));
    if (!pick || !pick.sections || !pick.sections.length) return;
    const chapters = pick.sections.map((x, i) => ({ n: i + 1, title: x.title || `Chapter ${i + 1}`, url: String(x.listen_url || '').replace(/^http:/, 'https:'), dur: +x.playtime || 0, reader: ((x.readers || [])[0] || {}).display_name || '' })).filter(c => c.url);
    if (!chapters.length) return;
    fs.writeFileSync(mf, JSON.stringify({ id: e.id, voice: 'LibriVox · قراءة بشرية', human: 1, total: chapters.length, chapters, src: pick.url_librivox }));
    e.audio = 1;
  } catch (er) { console.log('librivox fail', e.id, er.message); }
  await sleep(300);
}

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
        entry.size = fs.statSync(f).size;
        entry.desc = ((b.summaries || [])[0] || '').replace(/\s*\(This is an automatically generated summary\.\)\s*/i, '').trim();
        const cf = path.join(DIR, 'covers', id + '.jpg');
        if (!fs.existsSync(cf)) { try { const r = await get(`https://www.gutenberg.org/cache/epub/${b.id}/pg${b.id}.cover.medium.jpg`); if (r.ok) { const tmp = '/tmp/' + id + '.jpg'; fs.writeFileSync(tmp, Buffer.from(await r.arrayBuffer())); shrink(tmp, cf); } } catch (e) {} }
        if (fs.existsSync(cf)) entry.cover = 'books/covers/' + id + '.jpg';
        await librivox(entry, b.id);
        cat.push(entry);
      }
    }
  }
}

const { execSync } = require('child_process');
fs.mkdirSync(path.join(DIR, 'covers'), { recursive: true });
const sh = c => { try { return execSync(c, { maxBuffer: 5e7, stdio: ['ignore', 'pipe', 'ignore'] }).toString(); } catch (e) { return ''; } };
function shrink(src, dst) { sh(`convert "${src}" -resize 420x630^ -gravity center -extent 420x630 -quality 82 "${dst}"`); if (!fs.existsSync(dst) || !fs.statSync(dst).size) fs.copyFileSync(src, dst); }
function epubCover(epub, id) {
  const out = path.join(DIR, 'covers', id + '.jpg'); if (fs.existsSync(out)) return 'books/covers/' + id + '.jpg';
  const list = sh(`unzip -Z1 "${epub}"`).split('\n');
  const opfN = list.find(n => n.endsWith('.opf')); if (!opfN) return '';
  const opf = sh(`unzip -p "${epub}" "${opfN}"`), base = opfN.includes('/') ? opfN.replace(/[^/]+$/, '') : '';
  let href = (opf.match(/<item[^>]*properties="[^"]*cover-image[^"]*"[^>]*>/) || [''])[0].match(/href="([^"]+)"/)?.[1];
  if (!href) { const cid = (opf.match(/<meta[^>]*name="cover"[^>]*content="([^"]+)"/) || [])[1]; if (cid) href = (opf.match(new RegExp(`<item[^>]*id="${cid}"[^>]*>`)) || [''])[0].match(/href="([^"]+)"/)?.[1]; }
  if (!href) href = list.find(n => /cover.*\.(jpe?g|png)$/i.test(n)); else href = base + href;
  if (!href) return '';
  const tmp = path.join('/tmp', id + path.extname(href)); fs.writeFileSync(tmp, execSync(`unzip -p "${epub}" "${decodeURIComponent(href)}"`, { maxBuffer: 5e7 }));
  shrink(tmp, out); return fs.existsSync(out) ? 'books/covers/' + id + '.jpg' : '';
}
const nrm = t => String(t || '').replace(/[ً-ٟـ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/\s+/g, ' ').trim();
function epubTitle(f) { try { const x = execSync(`unzip -p "${f}" '*.opf'`, { maxBuffer: 1e7 }).toString(); return ((x.match(/<dc:title[^>]*>([\s\S]*?)<\/dc:title>/) || [])[1] || '').trim(); } catch (e) { return ''; } }
async function arabic() {
  // نحيدو الكتب العربية القديمة اللي ما تأكدناش من العنوان ديالها
  for (const o of old) if (o.lang === 'ar' && !o.ok) { try { fs.unlinkSync(path.join(__dirname, o.file)); } catch (e) {} }
  for (const b of AR) {
    const prev = old.find(x => x.lang === 'ar' && x.ok && x.title === b.t);
    if (prev && fs.existsSync(path.join(__dirname, prev.file))) {
      const e = { ...prev, author: b.a, cat: b.c };
      try { e.cover = epubCover(path.join(__dirname, prev.file), prev.id); } catch (er) {}
      if (!e.desc) { try { const pg = await (await get(prev.url)).text(); e.desc = ((pg.match(/<meta[^>]*name="description"[^>]*content="([^"]+)"/) || [])[1] || '').trim(); } catch (er) {} }
      cat.push(e); continue; }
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
        let cover = ''; try { cover = epubCover(fp, id); } catch (er) {}
        const desc = ((page.match(/<meta[^>]*name="description"[^>]*content="([^"]+)"/) || [])[1] || '').trim();
        cat.push({ id, title: b.t, author: b.a, lang: 'ar', cat: b.c, file, cover, desc, src: 'مؤسسة هنداوي', url: `https://www.hindawi.org/books/${bid}/`, size: fs.statSync(fp).size, ok: 1 });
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
