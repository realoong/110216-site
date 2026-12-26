#!/usr/bin/env node
/**
 * Notion 生活记录批量导入脚手架（默认只演练，不写文件）
 *
 * 目标：把 Notion 导出的 Markdown 生活记录批量转换为 src/content/life/*.mdx。
 *
 * 用法：
 *   node scripts/import-notion-life.mjs --dir /path/to/notion-export [--write] [--limit 47] [--status draft] [--topic 生活随拍]
 *
 * 参数：
 *   --dir      Notion 导出目录（递归查找 .md 文件；也支持先解压 zip 后的目录）
 *   --write    真正写入 src/content/life/；不传时为演练模式（只打印将生成的内容摘要）
 *   --limit    最多处理多少条（默认 47，对应历史基线）
 *   --status   新条目的发布状态：draft（默认，安全）或 published
 *   --topic    主题标签，默认「生活随拍」
 *   --out      输出目录，默认 src/content/life
 *
 * 约定：
 *   1. 文件名或正文首行包含日期（YYYY-MM-DD / YYYY.MM.DD / YYYYMMDD）时作为 date，否则用文件 mtime；
 *   2. 正文中的本地图片复制到 public/images/life/，Markdown 链接改写为 /images/life/<file>；
 *   3. 第一张图片写入 frontmatter.images（供列表网格与灯箱使用），其余图片保留在正文；
 *   4. 标题取文件名去掉日期前缀与 Notion 的 32 位 hash 后缀；描述取正文第一段（截断 80 字）；
 *   5. 已存在同 id 文件默认跳过，不覆盖人工改过的内容；
 *   6. 新导入条目默认 status: draft，必须经 publish-check 审核后再改为 published。
 */
import { readFile, readdir, stat, mkdir, copyFile, writeFile, access } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function parseArgs(argv) {
  const opts = { dir: '', write: false, limit: 47, status: 'draft', topic: '生活随拍', out: path.join(ROOT, 'src', 'content', 'life') };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--help' || a === '-h') opts.help = true;
    else if (a === '--write') opts.write = true;
    else if (a === '--dir') opts.dir = argv[++i] ?? '';
    else if (a === '--limit') opts.limit = Number(argv[++i] ?? 47);
    else if (a === '--status') opts.status = argv[++i] === 'published' ? 'published' : 'draft';
    else if (a === '--topic') opts.topic = argv[++i] ?? '生活随拍';
    else if (a === '--out') opts.out = path.resolve(argv[++i] ?? '');
  }
  return opts;
}

const opts = parseArgs(process.argv.slice(2));

if (opts.help || !opts.dir) {
  console.log(`Notion 生活记录导入脚手架

用法：
  node scripts/import-notion-life.mjs --dir <Notion导出目录> [--write] [--limit 47] [--status draft|published] [--topic 生活随拍]

不传 --write 时为演练模式，只列出将导入的条目，不会写入任何文件。
默认写入 src/content/life/，新条目 status=draft，需经 npm run publish:check 审核后再发布。`);
  process.exit(opts.help ? 0 : 1);
}

const IMAGE_EXT = /\.(png|jpe?g|webp|gif|avif)$/i;

async function walk(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await walk(full)));
    else out.push(full);
  }
  return out;
}

async function exists(file) {
  try {
    await access(file);
    return true;
  } catch {
    return false;
  }
}

function slugify(input) {
  const ascii = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  // 纯中文标题保留中文（Astro/Cloudflare 支持 UTF-8 路径），并附加短哈希避免重名
  if (ascii.length >= 3) return ascii.slice(0, 60);
  const hash = [...input].reduce((h, ch) => (h * 31 + ch.codePointAt(0)) >>> 0, 7).toString(36).slice(0, 6);
  const cleaned = input.replace(/[\/\\?#%&"'<>|\s]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  return `${cleaned || 'life'}-${hash}`;
}

function parseDateFromName(name) {
  const m = name.match(/(20\d{2})[-._]?(\d{2})[-._]?(\d{2})/);
  if (!m) return null;
  const [, y, mo, d] = m;
  const date = new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d)));
  return Number.isNaN(date.valueOf()) ? null : date;
}

function cleanTitle(name) {
  return name
    .replace(/\.md$/i, '')
    .replace(/(20\d{2})[-._]?(\d{2})[-._]?(\d{2})\s*[-_]?\s*/, '')
    .replace(/\s+[0-9a-f]{32}$/i, '')
    .replace(/[_]+/g, ' ')
    .trim();
}

function yamlString(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

const files = (await walk(opts.dir)).filter((f) => /\.md$/i.test(f) && !/^index\.md$/i.test(path.basename(f)));
const candidates = [];
for (const file of files) {
  const raw = await readFile(file, 'utf8');
  const base = path.basename(file, '.md');
  const firstLineDate = raw.match(/^\s*(20\d{2})[-./年](\d{1,2})[-./月](\d{1,2})/);
  let date = parseDateFromName(base);
  if (!date && firstLineDate) date = new Date(Date.UTC(Number(firstLineDate[1]), Number(firstLineDate[2]) - 1, Number(firstLineDate[3])));
  if (!date) date = (await stat(file)).mtime;
  candidates.push({ file, base, raw, date });
}
candidates.sort((a, b) => b.date.valueOf() - a.date.valueOf());

const picked = candidates.slice(0, Math.max(0, opts.limit));
console.log(`\n📦 扫描到 ${candidates.length} 个 Notion Markdown 页面，本次处理前 ${picked.length} 条（${opts.write ? '写入模式' : '演练模式，不写文件'}）\n`);

const imagesOutDir = path.join(ROOT, 'public', 'images', 'life');
const summary = [];

for (const item of picked) {
  const title = cleanTitle(item.base) || '生活记录';
  const id = slugify(title);
  const dir = path.dirname(item.file);
  const outFile = path.join(opts.out, `${id}.mdx`);

  // 正文中的图片引用（Notion 导出常见形式：![alt](xxx.png) 或 ![](./xxx%20yy.png)）
  const imageRefs = [...item.raw.matchAll(/!\[([^\]]*)\]\(([^)]+)\)/g)]
    .map((m) => ({ alt: m[1] || title, ref: m[2] }))
    .filter((x) => !/^https?:\/\//i.test(x.ref) && IMAGE_EXT.test(x.ref.replace(/%20/g, ' ')));

  let firstImagePath = '';
  const copied = [];
  for (const img of imageRefs) {
    const rel = decodeURIComponent(img.ref).replace(/^\.\//, '');
    const src = path.resolve(dir, rel);
    const target = path.join(imagesOutDir, `${id}-${path.basename(src).replace(/\s+/g, '-')}`);
    if (!firstImagePath) firstImagePath = `/images/life/${path.basename(target)}`;
    copied.push({ src, target, ref: img.ref });
  }

  // 正文清理：去掉首行日期、Notion 属性残留，保留段落
  const paragraphs = item.raw
    .replace(/^\s*20\d{2}[-./年]\d{1,2}[-./月]\d{1,2}日?\s*$/m, '')
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter((p) => p && !/^!\[/.test(p));
  const description = (paragraphs[0] ?? title).replace(/\s+/g, ' ').slice(0, 78) + ((paragraphs[0] ?? '').length > 78 ? '…' : '');

  summary.push({ id, title, date: item.date.toISOString().slice(0, 10), images: copied.length, out: path.relative(ROOT, outFile), description });

  if (!opts.write) continue;
  if (await exists(outFile)) {
    console.log(`  ⏭  跳过已存在：${path.relative(ROOT, outFile)}`);
    continue;
  }

  await mkdir(opts.out, { recursive: true });
  await mkdir(imagesOutDir, { recursive: true });
  for (const c of copied) {
    if (await exists(c.src)) await copyFile(c.src, c.target);
  }

  let body = item.raw
    .replace(/^\s*20\d{2}[-./年]\d{1,2}[-./月]\d{1,2}日?\s*$/m, '')
    .trim();
  for (const c of copied) {
    const newRef = `/images/life/${path.basename(c.target)}`;
    body = body.split(c.ref).join(newRef);
  }

  const frontmatter = [
    '---',
    `title: ${yamlString(title)}`,
    `description: ${yamlString(description)}`,
    `date: ${item.date.toISOString().slice(0, 10)}`,
    `topic: ${yamlString(opts.topic)}`,
    'tags: []',
    'images:',
    firstImagePath ? `  - src: ${yamlString(firstImagePath)}\n    alt: ${yamlString(title)}` : '  []',
    `status: ${opts.status}`,
    '---',
    '',
    body,
    '',
  ].join('\n');

  await writeFile(outFile, frontmatter, 'utf8');
  console.log(`  ✅ 写入 ${path.relative(ROOT, outFile)}（${copied.length} 张图片，status=${opts.status}）`);
}

if (!opts.write) {
  console.log('演练结果：');
  for (const s of summary) console.log(`  - ${s.date}  ${s.title}  →  src/content/life/${s.id}.mdx  （图片 ${s.images} 张）`);
  console.log('\n确认无误后追加 --write 正式写入；新条目默认 status: draft，记得先跑 npm run publish:check 审核。\n');
} else {
  console.log(`\n完成：${summary.length} 条候选，已写入 ${opts.out}。下一步：npm run publish:check 审核草稿，再逐条改为 published。\n`);
}
