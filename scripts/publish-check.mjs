#!/usr/bin/env node
/**
 * 待发布审核清单（只读脚本，不修改任何内容）
 *
 * 用法：
 *   node scripts/publish-check.mjs            # 人类可读清单
 *   node scripts/publish-check.mjs --json     # 机器可读
 *   node scripts/publish-check.mjs --strict   # 存在草稿或校验问题时以非零码退出
 *
 * 规则（与 src/content.config.ts 保持一致）：
 *   - status 缺省视为 draft；只有 published 才会进入生产构建
 *   - Pro 文章必须设置 previewSections 并在正文中包含 <Paywall>
 */
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse as parseYaml } from 'yaml';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CONTENT_DIR = path.join(ROOT, 'src', 'content');
const COLLECTIONS = ['articles', 'templates', 'life'];

const args = new Set(process.argv.slice(2));
const asJson = args.has('--json');
const strict = args.has('--strict');

/** 用标准 YAML 解析器读取 frontmatter（与 Astro 内容集合的字段语义保持一致） */
function parseFrontmatter(source, rel = '') {
  const match = source.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!match) return { data: {}, body: source, parseError: false };
  try {
    const data = parseYaml(match[1]);
    if (data === null || typeof data !== 'object' || Array.isArray(data)) {
      report.warnings.push(`${rel}: frontmatter 不是合法的 YAML 映射`);
      return { data: {}, body: source.slice(match[0].length), parseError: true };
    }
    return { data, body: source.slice(match[0].length), parseError: false };
  } catch (error) {
    report.warnings.push(`${rel}: frontmatter YAML 解析失败：${String(error).split('\n')[0]}`);
    return { data: {}, body: source.slice(match[0].length), parseError: true };
  }
}

async function walk(dir) {
  const out = [];
  let entries = [];
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await walk(full)));
    else if (/\.(md|mdx)$/i.test(entry.name)) out.push(full);
  }
  return out;
}

const report = { generatedAt: new Date().toISOString(), collections: {}, drafts: [], published: [], warnings: [] };

for (const collection of COLLECTIONS) {
  const files = (await walk(path.join(CONTENT_DIR, collection))).sort();
  const counts = { published: 0, draft: 0, total: files.length };
  for (const file of files) {
    const rel = path.relative(ROOT, file).split(path.sep).join('/');
    const id = path.basename(file).replace(/\.(md|mdx)$/i, '');
    const source = await readFile(file, 'utf8');
    const { data, body } = parseFrontmatter(source, rel);
    // 与 schema 对齐：缺省 draft；非 published 的任何值都按草稿处理
    const status = data.status === 'published' ? 'published' : 'draft';
    const item = {
      collection,
      id,
      file: rel,
      title: typeof data.title === 'string' && data.title ? data.title : '(未填写标题)',
      status,
      rawStatus: data.status ?? '(缺省)',
      tier: data.tier ?? 'free',
      date: data.date instanceof Date ? data.date.toISOString().slice(0, 10) : (data.date ?? ''),
    };
    if (status === 'published') {
      counts.published += 1;
      report.published.push(item);
      if (collection === 'articles' && item.tier === 'pro') {
        if (!data.previewSections) report.warnings.push(`${rel}: Pro 文章缺少 previewSections，目录不会显示锁定图标`);
        if (!/<Paywall[\s>]/.test(body)) report.warnings.push(`${rel}: Pro 文章正文中没有 <Paywall> 解锁卡片`);
      }
    } else {
      counts.draft += 1;
      report.drafts.push(item);
    }
  }
  report.collections[collection] = counts;
}

if (asJson) {
  console.log(JSON.stringify(report, null, 2));
} else {
  const line = '─'.repeat(58);
  console.log('\n📚 110216.xyz · 待发布审核清单\n' + line);
  for (const collection of COLLECTIONS) {
    const c = report.collections[collection];
    console.log(`  ${collection.padEnd(10)} 已发布 ${String(c.published).padStart(2)}  ·  待审核草稿 ${String(c.draft).padStart(2)}  ·  合计 ${c.total}`);
  }
  console.log(line);
  if (report.drafts.length === 0) {
    console.log('✅ 没有待审核的草稿。');
  } else {
    console.log(`\n📝 待审核草稿（${report.drafts.length} 条，不会进入生产构建）：`);
    for (const d of report.drafts) {
      console.log(`   - [${d.collection}] ${d.id}`);
      console.log(`     《${d.title}》  status=${d.rawStatus}  date=${d.date || '未填写'}`);
      console.log(`     ${d.file}`);
    }
    console.log('\n   审核通过后：把 frontmatter 的 status 改为 published，再执行 npm run build。');
  }
  if (report.warnings.length) {
    console.log(`\n⚠️  校验提醒（${report.warnings.length} 条）：`);
    for (const w of report.warnings) console.log(`   - ${w}`);
  }
  console.log(line + '\n');
}

if (strict && (report.drafts.length > 0 || report.warnings.length > 0)) process.exit(1);
