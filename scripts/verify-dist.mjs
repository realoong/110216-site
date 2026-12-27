#!/usr/bin/env node
/**
 * 构建后产物校验（阻断式）：在 pagefind 生成索引之后运行。
 *
 * 1. dist/ 全文（HTML、RSS、Sitemap、Pagefind 索引；gzip 分片先解压）不得出现任何哨兵/草稿特征词；
 * 2. 所有 status !== 'published' 的草稿不得生成路由、不得出现在 sitemap / RSS / 页面标题里；
 * 3. Pro 文章：解锁卡片之后不得再渲染任何文本；锁定小节的 h2/h3 不得出现在产物标题里；
 *    锁定正文句子与锁定小节标题不得出现在任何文本产物（包括跨页面 HTML / XML / JSON / JS / TXT 与
 *    解压后的 Pagefind gzip 分片）中；页面必须包含 #article-paywall；
 * 4. Pro 模板：完整 Prompt（含多行 YAML 写法）及其片段不得出现在 dist/ 的任何文本产物里
 *    （HTML 保留源码解码 / 标签换空格 / 标签直删三视图；非 HTML 与解压后的 Pagefind 分片做归一化匹配）；
 *    详情页必须包含 data-pro-lock 锁卡；
 * 5. 关键产物文件齐全（首页、404、RSS、Sitemap、Pagefind、_redirects、_headers）。
 * 任一不满足直接以非零退出码阻断构建。
 *
 * 支持通过 VERIFY_DIST_DIR / VERIFY_CONTENT_DIR 指向临时夹具目录（供 verify-dist.selftest.mjs 使用）。
 */
import { readFile, readdir, access } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse as parseYaml } from 'yaml';
import { decodeHTML } from 'entities';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = process.env.VERIFY_DIST_DIR ? path.resolve(process.env.VERIFY_DIST_DIR) : path.join(ROOT, 'dist');
const CONTENT_DIR = process.env.VERIFY_CONTENT_DIR ? path.resolve(process.env.VERIFY_CONTENT_DIR) : path.join(ROOT, 'src', 'content');

/** 哨兵特征词：草稿哨兵文件里的独有标记 */
const SENTINEL_TOKENS = ['ZEBRA-SENTINEL-9F3A2C', 'DRAFT-SENTINEL-ONLY', '哨兵草稿泄露检测词', '草稿哨兵泄露', 'draft-sentinel'];
const SKIP_EXT = new Set(['.mp4', '.jpg', '.jpeg', '.png', '.webp', '.gif', '.ico', '.woff', '.woff2']);

const errors = [];

function fail(msg) {
  errors.push(msg);
}

async function exists(p) {
  try {
    await access(p);
    return true;
  } catch {
    return false;
  }
}

async function walk(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await walk(full)));
    else out.push(full);
  }
  return out;
}

/** 用标准 YAML 解析器读取 frontmatter（支持 |、>、|-、>- 等块标量与任意缩进） */
function parseFile(source, rel) {
  const match = source.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) return { data: {}, body: source };
  try {
    const data = parseYaml(match[1]);
    if (data === null || typeof data !== 'object' || Array.isArray(data)) {
      fail(`${rel}: frontmatter 不是合法的 YAML 映射`);
      return { data: {}, body: match[2] };
    }
    return { data, body: match[2] };
  } catch (error) {
    fail(`${rel}: frontmatter YAML 解析失败：${String(error).split('\n')[0]}`);
    return { data: {}, body: match[2] };
  }
}

/** HTML 实体解码：使用标准 `entities` 库（覆盖全部命名实体与十进制/十六进制数字实体） */
function decodeEntities(input) {
  return decodeHTML(input);
}

/**
 * 空白归一化：把换行、多空格、制表符折叠为单个空格，避免块标量 / 折叠样式带来的差异；
 * 同时去掉 Pagefind 分词时插入的零宽字符（U+200B 等），防止索引摘要把泄露文本拆散后漏判。
 */
function norm(s) {
  return String(s)
    .replace(/[\u200B-\u200D\u2060\uFEFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** 构造一个文本产物的匹配视图 */
function buildViews(text, isHtml) {
  const decodedNorm = norm(decodeEntities(text));
  if (!isHtml) {
    return [text, norm(text), decodedNorm];
  }
  // HTML 三视图：
  //  a) 源码视图：HTML 实体解码 + 空白归一化（覆盖 &amp; / &lbrace; 等转义与多行 YAML 的换行差异）
  //  b) 文本节点视图（标签替换为空格）：覆盖块级标签把内容分隔在不同段落里的情况
  //  c) 文本节点视图（标签直接删除）：覆盖 <span>{</span> 这类把内容拆进多个内联标签、浏览器仍能完整展示的写法
  const noScript = text.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ');
  const textSpaceNorm = norm(decodeEntities(noScript.replace(/<[^>]+>/g, ' ')));
  const textConcatNorm = norm(decodeEntities(noScript.replace(/<[^>]+>/g, '')));
  return [decodedNorm, textSpaceNorm, textConcatNorm];
}

/** 去掉文章页里合法展示的锁定目录链接（TOC 仅显示锁定标题且锚点指向 #article-paywall），再查是否别处泄露标题 */
function stripTocLinks(html) {
  return html
    .replace(/<a\b[^>]*class="[^"]*\btoc-link\b[^"]*"[^>]*>[\s\S]*?<\/a>/gi, ' ')
    .replace(/<a\b[^>]*data-locked="true"[^>]*>[\s\S]*?<\/a>/gi, ' ');
}

/** 全产物扫描：任一产物视图命中任一特征串即返回定位信息 */
function findFirstMatch(artifacts, needles, transformHtml) {
  const list = needles.map((s) => norm(s)).filter(Boolean);
  for (const artifact of artifacts) {
    const views = transformHtml && artifact.isHtml ? buildViews(transformHtml(artifact.raw), true) : artifact.views;
    for (const needle of list) {
      // 同时比对“去空白压缩串”：Pagefind 会把中文切词并用「空格 + 零宽字符」连接，
      // 仅做空白归一化仍会因词间多出的空格漏判；压缩后比对可覆盖这种索引形态。
      const compactNeedle = needle.replace(/\s+/g, '');
      if (views.some((view) => view.includes(needle) || view.replace(/\s+/g, '').includes(compactNeedle))) {
        return { rel: artifact.rel, needle };
      }
    }
  }
  return null;
}

/** 去掉围栏代码块（``` / ~~~），避免把代码块里的 ## 当成真实标题 */
function stripCodeFences(md) {
  return md.replace(/^( {0,3})(`{3,}|~{3,})[^\n]*\n[\s\S]*?^\1\2[ \t]*$/gm, '');
}

/**
 * 从锁定区域里提取「有辨识度的正文句子」，用于在产物中反查是否泄露。
 * 编号列表、引用块与代码块内的真实内容行同样纳入探针：剥离列表/引用前缀、跳过纯围栏符号，
 * 避免付费文章里的列表项、引用与代码片段泄露时漏检。
 */
function lockedSentences(inside) {
  const lines = [];
  let fence = null;
  for (const rawLine of inside.split(/\r?\n/)) {
    let l = rawLine.trim();
    if (!l) continue;
    const fenceMatch = l.match(/^(`{3,}|~{3,})/);
    if (fenceMatch) {
      if (!fence) fence = { char: fenceMatch[1][0], len: fenceMatch[1].length };
      else if (fenceMatch[1][0] === fence.char && fenceMatch[1].length >= fence.len) fence = null;
      continue;
    }
    if (!fence) {
      if (/^#{1,6}\s/.test(l) || /^import\s/.test(l) || /^<\/?[A-Za-z]/.test(l) || /^<!--/.test(l)) continue;
      l = l.replace(/^(>\s*)+/, '');
      l = l.replace(/^([-*+]|\d+[.)])\s+/, '');
      l = l.replace(/^\[[ xX]\]\s*/, '');
    }
    if (/^\|?[\s:|-]+\|?$/.test(l)) continue;
    l = norm(
      l
        .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
        .replace(/[*_`]/g, '')
        .replace(/\|/g, ' '),
    );
    // 代码块内只保留有辨识度的内容行：跳过过短的纯路径 / 文件名单词（避免与 URL 等公共文本撞车）
    if (l.length < 12 || !/[\p{L}\p{N}]/u.test(l)) continue;
    if (fence && (l.length < 16 || /^[\w./-]+$/.test(l))) continue;
    lines.push(l);
  }
  return lines;
}

/** 提取固定窗口子串探针：覆盖单行长 Prompt 的任意局部截断泄露（首段 / 中段 / 尾前段 + 滑窗） */
function windowProbes(text, size = 18, stride = 4) {
  const s = norm(text);
  const length = s.length;
  if (length < 24) return [];
  const probes = new Set();
  probes.add(s.slice(0, size));
  const mid = Math.floor((length - size) / 2);
  probes.add(s.slice(mid, mid + size));
  // 尾前段：即便末尾被截掉 10 个字符仍落在泄露片段内
  probes.add(s.slice(Math.max(0, length - 12 - size), length - 12));
  for (let i = 0; i + size <= length; i += stride) probes.add(s.slice(i, i + size));
  probes.add(s.slice(length - size));
  return [...probes].map(norm).filter((p) => p.length >= size);
}

/** Pro 模板 Prompt 探针：完整文本 + 行/中文英文标点分句 + 长文本的固定窗口子串 */
function promptNeedles(prompt) {
  const promptNorm = norm(prompt);
  const lines = prompt.split(/\n+/).map(norm).filter((s) => s.length >= 8);
  const clauses = promptNorm.split(/[。！？；.!?\n]+/).map(norm).filter((s) => s.length >= 8);
  const sources = [promptNorm, ...lines, ...clauses];
  const probes = new Set(sources);
  for (const source of sources) {
    for (const probe of windowProbes(source)) probes.add(probe);
  }
  return [...probes].filter((s) => s.length >= 8);
}

/** 解压 gzip 内容（Pagefind 的 .pf_fragment 为 gzip 压缩），返回原文文本；非 gzip 返回 null */
function tryGunzip(buf) {
  if (buf.length < 2 || buf[0] !== 0x1f || buf[1] !== 0x8b) return null;
  try {
    return gunzipSync(buf).toString('utf8');
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// 关键产物
// ---------------------------------------------------------------------------
const required = [
  'index.html',
  '404.html',
  'rss.xml',
  'sitemap-index.xml',
  'sitemap-0.xml',
  'robots.txt',
  '_redirects',
  '_headers',
  'pagefind/pagefind.js',
  'pagefind/pagefind-entry.json',
  'articles/index.html',
  'templates/index.html',
  'life/index.html',
  'about/index.html',
  'topics/index.html',
];
for (const rel of required) {
  if (!(await exists(path.join(DIST, rel)))) fail(`缺少关键产物：dist/${rel}`);
}

const allFiles = await walk(DIST);
const textFiles = allFiles.filter((f) => !SKIP_EXT.has(path.extname(f).toLowerCase()));

// ---------------------------------------------------------------------------
// 1. 哨兵特征词全量扫描 + 构建全产物匹配视图（HTML 与非 HTML、含 gzip 解压后的 Pagefind 分片）
// ---------------------------------------------------------------------------
const hits = [];
const artifacts = [];
let gunzipped = 0;
for (const file of textFiles) {
  const rel = path.relative(DIST, file).split(path.sep).join('/');
  const ext = path.extname(file).toLowerCase();
  const buf = await readFile(file);
  const variants = [buf];
  const unpacked = tryGunzip(buf);
  if (unpacked !== null) {
    gunzipped += 1;
    variants.push(Buffer.from(unpacked, 'utf8'));
  }
  let hit = '';
  for (const token of SENTINEL_TOKENS) {
    const needle = Buffer.from(token, 'utf8');
    if (variants.some((v) => v.includes(needle))) {
      hit = token;
      break;
    }
  }
  if (hit) hits.push(`${rel} → ${hit}`);

  const text = buf.toString('utf8');
  const isHtml = ext === '.html' || ext === '.htm';
  artifacts.push({ rel, isHtml, raw: text, views: buildViews(text, isHtml) });
  if (unpacked !== null) {
    // Pagefind 的 gzip 分片（.pf_fragment / .pf_index / .pf_meta 等）同样纳入全特征扫描
    artifacts.push({ rel: `${rel}#gunzip`, isHtml: false, raw: unpacked, views: buildViews(unpacked, false) });
  }
}
if (hits.length) fail(`dist 中发现哨兵特征词：${hits.join(' ; ')}`);

// ---------------------------------------------------------------------------
// 2/3/4. 逐条核对草稿与付费内容
// ---------------------------------------------------------------------------
let draftCount = 0;
let proArticleCount = 0;
let proTemplateCount = 0;
const notes = [];

for (const collection of ['articles', 'templates', 'life']) {
  const dir = path.join(CONTENT_DIR, collection);
  let files = [];
  try {
    files = (await walk(dir)).sort();
  } catch {
    continue;
  }
  for (const file of files) {
    const rel = path.relative(ROOT, file).split(path.sep).join('/');
    const id = path.basename(file).replace(/\.(md|mdx)$/i, '');
    const { data, body } = parseFile(await readFile(file, 'utf8'), rel);
    const status = data.status === 'published' ? 'published' : 'draft';
    const tier = data.tier === 'pro' ? 'pro' : 'free';
    const title = typeof data.title === 'string' ? data.title : '';

    if (status === 'draft') {
      draftCount += 1;
      // 草稿不得有路由
      if (collection !== 'life') {
        if (await exists(path.join(DIST, collection, id))) fail(`草稿 ${rel} 生成了路由 /${collection}/${id}`);
      }
      // 草稿标题（足够独特时）不得出现在任何 HTML / RSS / Sitemap 里
      if (title.length >= 6) {
        for (const f of textFiles.filter((x) => /\.(html|xml)$/.test(x))) {
          const text = await readFile(f, 'utf8');
          if (text.includes(title)) fail(`草稿标题出现在 ${path.relative(DIST, f)}：${title}`);
        }
      }
      continue;
    }

    if (collection === 'articles' && tier === 'pro') {
      proArticleCount += 1;
      const relHtml = `articles/${id}/index.html`;
      if (!(await exists(path.join(DIST, relHtml)))) {
        fail(`已发布 Pro 文章缺少产物：dist/${relHtml}`);
        continue;
      }
      const html = await readFile(path.join(DIST, relHtml), 'utf8');
      if (!html.includes('id="article-paywall"')) fail(`Pro 文章 ${rel} 的产物缺少 #article-paywall 解锁卡片`);

      // 3a. 解锁卡片之后不得再渲染任何正文（防止 </Paywall> 之后的游离内容泄露）
      const payIdx = html.indexOf('id="article-paywall"');
      const secEnd = payIdx === -1 ? -1 : html.indexOf('</section>', payIdx);
      const footerIdx = secEnd === -1 ? -1 : html.indexOf('<footer class="mt-10"', secEnd);
      if (secEnd === -1) {
        fail(`Pro 文章 ${rel} 的产物里找不到解锁卡片的结束标签`);
      } else {
        const between = html.slice(secEnd + '</section>'.length, footerIdx === -1 ? html.length : footerIdx);
        const residual = between
          .replace(/<!--[\s\S]*?-->/g, '')
          .replace(/<\/?[a-zA-Z][^>]*>/g, '')
          .replace(/\s+/g, '');
        if (residual) fail(`Pro 文章 ${rel} 的解锁卡片之后仍渲染了额外内容：${residual.slice(0, 60)}`);
        else notes.push(`Pro 文章解锁卡片之后无游离内容：/${id}`);
      }

      // 3b. 锁定区域（按 MDX 语法先剥离围栏代码块）的标题/正文不得出现在任何产物里
      const openIdx = body.search(/<Paywall[\s>]/);
      const closeIdx = body.lastIndexOf('</Paywall>');
      if (openIdx === -1 || closeIdx === -1) {
        fail(`Pro 文章 ${rel} 缺少 <Paywall> 包裹，无法验证锁定内容`);
      } else {
        // 锁定区域保留原始代码块，lockedSentences 内部自行跳过纯围栏符号并提取代码内容行
        const inside = body.slice(openIdx, closeIdx);
        const lockedHeadings = [...stripCodeFences(inside).matchAll(/^#{2,3}\s+(.+)$/gm)].map((m) => m[1].replace(/[*_`]/g, '').trim());
        const sentences = lockedSentences(inside);

        // 标题：本页合法 TOC 中会显示锁定标题，先剥离 TOC 链接再扫本页，其余全部产物（含 Pagefind gzip 分片）原样扫描
        const headingHit = lockedHeadings.length
          ? findFirstMatch(artifacts, lockedHeadings, (raw) => (raw === html ? stripTocLinks(raw) : raw))
          : null;
        if (headingHit) fail(`Pro 文章 ${rel} 的锁定小节标题出现在 ${headingHit.rel}：${headingHit.needle}`);

        // 正文句子：不得出现在任何产物（本页、跨页面、RSS/Sitemap/JSON/JS/TXT、解压后的 Pagefind 分片）
        const sentenceHit = sentences.length ? findFirstMatch(artifacts, sentences) : null;
        if (sentenceHit) fail(`Pro 文章 ${rel} 的锁定正文出现在 ${sentenceHit.rel}：${sentenceHit.needle.slice(0, 50)}…`);

        if (!headingHit && !sentenceHit) {
          notes.push(`Pro 文章锁定内容未泄露：/${id}（核对 ${lockedHeadings.length} 个锁定标题、${sentences.length} 段锁定正文 · 全产物与 gzip 分片 ${artifacts.length} 份视图）`);
        }
      }
    }

    if (collection === 'templates' && tier === 'pro') {
      proTemplateCount += 1;
      const prompt = typeof data.prompt === 'string' ? data.prompt.trim() : '';
      const relHtml = `templates/${id}/index.html`;
      if (!(await exists(path.join(DIST, relHtml)))) {
        fail(`已发布 Pro 模板缺少产物：dist/${relHtml}`);
        continue;
      }
      const html = await readFile(path.join(DIST, relHtml), 'utf8');
      if (!html.includes(`data-pro-lock="${id}"`)) fail(`Pro 模板 ${rel} 的详情页缺少 data-pro-lock 锁卡`);
      if (!prompt) {
        fail(`Pro 模板 ${rel} 在内容源里没有可校验的 prompt（请检查 YAML 写法）`);
      } else {
        const needles = promptNeedles(prompt);
        const hit = findFirstMatch(artifacts, needles);
        if (hit) fail(`Pro 模板 ${rel} 的完整 Prompt（或其片段）出现在 ${hit.rel}`);
        else notes.push(`Pro 模板 Prompt 已隐藏：/${id}（全产物 ${artifacts.length} 份视图 · HTML 三视图 + gzip 解压分片均未命中 Prompt 及其 ${needles.length} 个探针）`);
      }
    }
  }
}

console.log(`[verify-dist] 已检查：草稿 ${draftCount} 条 · Pro 文章 ${proArticleCount} 篇 · Pro 模板 ${proTemplateCount} 条 · 产物文件 ${allFiles.length} 个 · gzip 解压分片 ${gunzipped} 个`);
if (errors.length) {
  console.error(`\n[verify-dist] ❌ 发现 ${errors.length} 个阻断问题，产物不可发布：`);
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}
for (const n of notes) console.log(`  · ${n}`);
console.log('[verify-dist] ✅ 产物校验通过（草稿隔离 / Pro 分层 / 关键产物）');
