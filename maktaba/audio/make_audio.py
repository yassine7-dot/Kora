# مكتبتي — كيحوّل كتاب عربي من هنداوي لكتاب مسموع (فصل بفصل) بمحرك Piper المفتوح المصدر
# الاستعمال: python make_audio.py <book_id> <max_chapters>
import sys, os, json, re, zipfile, subprocess, html
from html.parser import HTMLParser
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
bid, maxch = sys.argv[1], int(sys.argv[2] if len(sys.argv) > 2 else 999)
cat = json.load(open(os.path.join(ROOT, 'catalog.json'), encoding='utf8'))
book = next(b for b in cat if b['id'] == bid)
MODEL = os.environ.get('PIPER_MODEL', 'ar_JO-kareem-medium.onnx')
OUTD = os.path.join('/tmp/aud', bid); os.makedirs(OUTD, exist_ok=True)
MAN = os.path.join(ROOT, 'audio', bid + '.json')
man = json.load(open(MAN, encoding='utf8')) if os.path.exists(MAN) else {'id': bid, 'voice': 'Piper · ar_JO kareem', 'chapters': []}
done = {c['n'] for c in man['chapters']}

class T(HTMLParser):
    def __init__(s): super().__init__(); s.out = []; s.title = ''; s._h = False; s._skip = 0
    def handle_starttag(s, t, a):
        if t in ('script', 'style'): s._skip += 1
        if t in ('h1', 'h2', 'h3'): s._h = True
        if t in ('p', 'div', 'br', 'h1', 'h2', 'h3', 'li', 'blockquote'): s.out.append('\n')
    def handle_endtag(s, t):
        if t in ('script', 'style'): s._skip -= 1
        if t in ('h1', 'h2', 'h3'): s._h = False; s.out.append('\n')
    def handle_data(s, d):
        if s._skip: return
        if s._h and not s.title: s.title = d.strip()
        s.out.append(d)

z = zipfile.ZipFile(os.path.join(ROOT, book['file']))
opfn = re.search(r'full-path="([^"]+)"', z.read('META-INF/container.xml').decode()).group(1)
base = opfn.rsplit('/', 1)[0] + '/' if '/' in opfn else ''
opf = z.read(opfn).decode('utf8', 'ignore')
man_items = dict(re.findall(r'<item[^>]*\bid="([^"]+)"[^>]*\bhref="([^"]+)"', opf)) | {i: h for h, i in re.findall(r'<item[^>]*\bhref="([^"]+)"[^>]*\bid="([^"]+)"', opf)}
spine = re.findall(r'<itemref[^>]*idref="([^"]+)"', opf)
chapters = []
for sid in spine:
    href = man_items.get(sid)
    if not href: continue
    try: raw = z.read(base + href).decode('utf8', 'ignore')
    except KeyError: continue
    p = T(); p.feed(raw)
    txt = re.sub(r'[ \t ]+', ' ', html.unescape(''.join(p.out)))
    txt = re.sub(r'\n\s*\n+', '\n', txt).strip()
    if len(txt) < 400: continue  # صفحات الغلاف والحقوق
    chapters.append((p.title or f'الفصل {len(chapters)+1}', txt))
print('chapters:', len(chapters))
os.makedirs(os.path.join(ROOT, 'audio'), exist_ok=True)
new = []
for n, (title, txt) in enumerate(chapters[:maxch], 1):
    if n in done: continue
    wav, m4a = f'{OUTD}/{n:03d}.wav', f'{OUTD}/{bid}-{n:03d}.m4a'
    subprocess.run(['piper', '--model', MODEL, '--output_file', wav, '--sentence_silence', '0.45', '--length_scale', '1.08'], input=txt.encode('utf8'), check=True)
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', wav, '-af', 'loudnorm=I=-18:TP=-2', '-ac', '1', '-c:a', 'aac', '-b:a', '48k', m4a], check=True)
    dur = float(subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nk=1:nw=1', m4a], capture_output=True, text=True).stdout.strip() or 0)
    new.append(m4a)
    man['chapters'].append({'n': n, 'title': title[:80], 'file': os.path.basename(m4a), 'dur': round(dur)})
    print('ok', n, title[:40], round(dur), 's')
man['chapters'].sort(key=lambda c: c['n']); man['total'] = len(chapters)
json.dump(man, open(MAN, 'w', encoding='utf8'), ensure_ascii=False)
open('/tmp/aud/new.txt', 'w').write('\n'.join(new))
