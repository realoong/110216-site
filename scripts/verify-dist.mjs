#!/usr/bin/env node
/**
 * 构建后产物校验（阻断式）：在 pagefind 生成索引之后运行。
 *
 * 1. dist/ 全文（HTML、RSS、Sitemap、Pagefind 索引；gzip 分片先解压）不得出现任何哨兵/草稿特征词；
 * 2. 所有 status !== 'published' 的草稿不得生成路由、不得出现在 sitemap / RSS / 页面标题里；
 * 3. Pro 文章：解锁卡片之后不得再渲染任何文本；锁定小节的 h2/h3 不得出现在产物标题里；
 *    锁定正文句子不得出现在产物 HTML 中；页面必须包含 #article-paywall；
 * 4. Pro 模板：完整 Prompt（含多行 YAML 写法）不得出现在 dist/ 的任何模板 HTML 里
 *    （对 HTML 先做实体解码与空白归一化再匹配）；详情页必须包含 data-pro-lock 锁卡；
 * 5. 关键产物文件齐全（首页、404、RSS、Sitemap、Pagefind、_redirects、_headers）。
 * 任一不满足直接以非零退出码阻断构建。
 */
import { readFile, readdir, access } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse as parseYaml } from 'yaml';
import { decodeHTML } from 'entities';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const CONTENT_DIR = path.join(ROOT, 'src', 'content');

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

function stripTags(html) {
  return html
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

/** HTML 实体解码：使用标准 `entities` 库（覆盖全部命名实体与十进制/十六进制数字实体） */
function decodeEntities(input) {
  return decodeHTML(input);
}

/** 空白归一化：把换行、多空格、制表符折叠为单个空格，避免块标量 / 折叠样式带来的差异 */
function norm(s) {
  return String(s).replace(/\s+/g, ' ').trim();
}

/** 去掉围栏代码块（``` / ~~~），避免把代码块里的 ## 当成真实标题 */
function stripCodeFences(md) {
  return md.replace(/^( {0,3})(`{3,}|~{3,})[^\n]*\n[\s\S]*?^\1\2[ \t]*$/gm, '');
}

/** 从锁定区域里提取「有辨识度的正文句子」，用于在产物 HTML 中反查是否泄露 */
function lockedSentences(inside) {
  return stripCodeFences(inside)
    .split(/\n+/)
    .map((l) => l.trim())
    .filter((l) => l && !/^#{1,6}\s/.test(l) && !/^[|>\-*+\d]/.test(l) && !/^<\/?/.test(l) && !/^import\s/.test(l) && !/^```/.test(l))
    .map((l) =>
      l
        .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
        .replace(/[*_`]/g, '')
        .trim(),
    )
    .filter((l) => l.length >= 12 && !/[<>&]/.test(l));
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
// 1. 哨兵特征词全量扫描（含 gzip 解压后的 Pagefind 分片）
// ---------------------------------------------------------------------------
const hits = [];
let gunzipped = 0;
for (const file of textFiles) {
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
  if (hit) hits.push(`${path.relative(DIST, file)} → ${hit}`);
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
      const htmlNorm = norm(decodeEntities(html));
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

      // 3b. 锁定区域（按 MDX 语法先剥离围栏代码块）的标题不得成为 h2/h3，正文句子不得出现在产物里
      const md = stripCodeFences(body);
      const openIdx = md.search(/<Paywall[\s>]/);
      const closeIdx = md.lastIndexOf('</Paywall>');
      if (openIdx === -1 || closeIdx === -1) {
        fail(`Pro 文章 ${rel} 缺少 <Paywall> 包裹，无法验证锁定内容`);
      } else {
        const inside = md.slice(openIdx, closeIdx);
        const lockedHeadings = [...inside.matchAll(/^#{2,3}\s+(.+)$/gm)].map((m) => m[1].replace(/[*_`]/g, '').trim());
        const renderedHeadings = [...html.matchAll(/<h[23][^>]*>([\s\S]*?)<\/h[23]>/g)].map((m) => norm(decodeEntities(stripTags(m[1]))));
        const leakedHeadings = lockedHeadings.filter((h) => renderedHeadings.includes(norm(h)));
        const sentences = lockedSentences(inside);
        const leakedSentences = sentences.filter((sentence) => htmlNorm.includes(norm(sentence)));
        if (leakedHeadings.length) fail(`Pro 文章 ${rel} 的锁定小节被渲染成标题：${leakedHeadings.join(' / ')}`);
        if (leakedSentences.length) fail(`Pro 文章 ${rel} 的锁定正文出现在产物中：${leakedSentences[0].slice(0, 50)}…`);
        if (!leakedHeadings.length && !leakedSentences.length) {
          notes.push(`Pro 文章锁定内容未泄露：/${id}（核对 ${lockedHeadings.length} 个锁定标题、${sentences.length} 段锁定正文）`);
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
        const promptNorm = norm(prompt);
        const segments = prompt
          .split(/\n+/)
          .map((s) => norm(s))
          .filter((s) => s.length >= 8);
        const templateHtmlFiles = textFiles.filter((x) => /\.html$/.test(x) && x.includes(`${path.sep}templates${path.sep}`));
        let leakedIn = '';
        for (const f of templateHtmlFiles) {
          const raw = await readFile(f, 'utf8');
          // 三份视图都查：
          //  a) 源码视图：HTML 实体解码 + 空白归一化（覆盖 &amp; / &lbrace; 等转义与多行 YAML 的换行差异）
          //  b) 文本节点视图（标签替换为空格）：覆盖块级标签把 Prompt 分隔在不同段落里的情况
          //  c) 文本节点视图（标签直接删除）：覆盖 <span>{</span> 这类把 Prompt 拆进多个内联标签、浏览器仍能完整展示的写法
          const noScript = raw.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ');
          const decodedNorm = norm(decodeEntities(raw));
          const textSpaceNorm = norm(decodeEntities(noScript.replace(/<[^>]+>/g, ' ')));
          const textConcatNorm = norm(decodeEntities(noScript.replace(/<[^>]+>/g, '')));
          const views = [decodedNorm, textSpaceNorm, textConcatNorm];
          const hitFull = promptNorm.length > 0 && views.some((v) => v.includes(promptNorm));
          const hitSegment = segments.some((seg) => views.some((v) => v.includes(seg)));
          if (hitFull || hitSegment) {
            leakedIn = path.relative(DIST, f);
            break;
          }
        }
        if (leakedIn) fail(`Pro 模板 ${rel} 的完整 Prompt（或其片段）出现在 ${leakedIn}`);
        else notes.push(`Pro 模板 Prompt 已隐藏：/${id}（${templateHtmlFiles.length} 个模板 HTML 解码归一化后均未命中 Prompt 或其 ${segments.length} 个片段）`);
      }
    }
  }
}

console.log(`[verify-dist] 已检查：草稿 ${draftCount} 条 · Pro 文章 ${proArticleCount} 篇 · Pro 模板 ${proTemplateCount} 条 · 产物文件 ${allFiles.length} 个 · gzip 分片解压 ${gunzipped} 个`);
if (errors.length) {
  console.error(`\n[verify-dist] ❌ 发现 ${errors.length} 个阻断问题，产物不可发布：`);
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}
for (const n of notes) console.log(`  · ${n}`);
console.log('[verify-dist] ✅ 产物校验通过（草稿隔离 / Pro 分层 / 关键产物）');
