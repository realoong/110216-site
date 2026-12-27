#!/usr/bin/env node
/**
 * 构建前内容校验（阻断式）：把「发布闸口」从告警升级为硬校验。
 *
 * 校验对象：status === 'published' 的条目（草稿不校验完整性，但会提示缺标题）。
 * 规则：
 *   1. 三个集合的已发布条目必须填写 title / description / date / topic 等必填字段；
 *   2. 已发布 Pro 文章必须：设置 previewSections、正文包含 <Paywall ...>…</Paywall>、
 *      <Paywall> 之前的真实二级标题数量恰好等于 previewSections（围栏代码块里的 ## 不计入）、
 *      内部至少还有 1 个二级标题；全文只允许一组 <Paywall>…</Paywall>，且 </Paywall> 之后（原始正文去掉空白后）不允许有任何内容；
 *   3. 已发布免费文章不得包含 <Paywall>（否则正文会被意外隐藏）；
 *   4. 已发布模板必须具备 scenario / params / input / example / prompt / model / source。
 * 任何一条不满足，直接以非零退出码阻断 npm run build。
 */
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse as parseYaml } from 'yaml';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CONTENT_DIR = path.join(ROOT, 'src', 'content');

const errors = [];
const warnings = [];

/** 用标准 YAML 解析器读取 frontmatter，正文原样返回 */
function parseFile(source, rel) {
  const match = source.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) return { data: {}, body: source };
  try {
    const data = parseYaml(match[1]);
    if (data === null || typeof data !== 'object' || Array.isArray(data)) {
      errors.push(`${rel}: frontmatter 不是合法的 YAML 映射`);
      return { data: {}, body: match[2] };
    }
    return { data, body: match[2] };
  } catch (error) {
    errors.push(`${rel}: frontmatter YAML 解析失败：${String(error).split('\n')[0]}`);
    return { data: {}, body: match[2] };
  }
}

/** 去掉围栏代码块（``` / ~~~），避免把代码块里的 ## 当成真实标题 */
function stripCodeFences(md) {
  return md.replace(/^( {0,3})(`{3,}|~{3,})[^\n]*\n[\s\S]*?^\1\2[ \t]*$/gm, '');
}

function filled(value) {
  if (value === undefined || value === null) return false;
  if (typeof value === 'string') return value.trim() !== '';
  return true;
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

function fail(rel, message) {
  errors.push(`${rel}: ${message}`);
}

function requireFields(rel, data, keys) {
  for (const key of keys) {
    if (!filled(data[key])) fail(rel, `已发布内容缺少必填字段 ${key}`);
  }
}

const counts = { published: 0, draft: 0 };

for (const collection of ['articles', 'templates', 'life']) {
  for (const file of (await walk(path.join(CONTENT_DIR, collection))).sort()) {
    const rel = path.relative(ROOT, file).split(path.sep).join('/');
    const { data, body } = parseFile(await readFile(file, 'utf8'), rel);
    // 与 schema 对齐：只有显式 published 才算已发布，其余一律按草稿处理
    const status = data.status === 'published' ? 'published' : 'draft';
    if (status === 'draft') {
      counts.draft += 1;
      if (!filled(data.title)) warnings.push(`${rel}: 草稿未填写 title（不影响构建）`);
      continue;
    }
    counts.published += 1;
    const tier = filled(data.tier) ? data.tier : 'free';

    requireFields(rel, data, ['title', 'description', 'date', 'topic']);
    if (!['free', 'pro'].includes(tier)) fail(rel, `tier 必须是 free 或 pro，当前为 ${String(tier)}`);

    if (collection === 'articles') {
      requireFields(rel, data, ['kind']);
      if (!['guide', 'note'].includes(data.kind)) fail(rel, `kind 必须是 guide 或 note，当前为 ${String(data.kind)}`);

      // 标题计数前先剥离围栏代码块，避免代码块里的 ## 被误计为小节
      const md = stripCodeFences(body);
      const hasOpen = /<Paywall[\s>]/.test(md);
      const hasClose = /<\/Paywall>/.test(md);

      if (tier === 'pro') {
        const preview = Number(data.previewSections);
        if (!Number.isInteger(preview) || preview < 1) {
          fail(rel, 'Pro 文章必须设置正整数 previewSections（免费试读覆盖的 h2 小节数）');
        }
        if (!hasOpen || !hasClose) {
          fail(rel, 'Pro 文章正文必须用 <Paywall …> … </Paywall> 包裹锁定内容，否则锁定正文会整篇泄露');
        } else {
          const openCount = (md.match(/<Paywall[\s>]/g) ?? []).length;
          const closeCount = (md.match(/<\/Paywall>/g) ?? []).length;
          const openIdx = md.search(/<Paywall[\s>]/);
          const closeIdx = md.lastIndexOf('</Paywall>');
          if (openCount !== 1 || closeCount !== 1) {
            fail(rel, `Pro 文章只允许一组 <Paywall>…</Paywall>（当前开始标签 ${openCount} 个、结束标签 ${closeCount} 个），否则无法保证锁定范围唯一`);
          } else if (closeIdx < openIdx) {
            fail(rel, '<Paywall> 闭合顺序错误');
          } else {
            const before = md.slice(0, openIdx);
            const inside = md.slice(openIdx, closeIdx);
            const freeH2 = (before.match(/^##\s+\S/gm) ?? []).length;
            const lockedH2 = (inside.match(/^##\s+\S/gm) ?? []).length;
            if (Number.isInteger(preview) && preview >= 1) {
              if (freeH2 !== preview) {
                fail(rel, `<Paywall> 之前的二级标题有 ${freeH2} 个，但 previewSections=${preview}；目录锁定位置会错位`);
              }
              if (lockedH2 < 1) fail(rel, '<Paywall> 内部至少需要 1 个二级标题（锁定小节）');
            }
          }

          // 原始正文（不剥离代码块、不做任何注释豁免）里，</Paywall> 之后只允许空白；正文、标题、代码块、注释或表达式一律阻断
          const rawClose = body.lastIndexOf('</Paywall>');
          const rawAfter = rawClose === -1 ? '' : body.slice(rawClose + '</Paywall>'.length);
          const residual = rawAfter.trim();
          if (residual.length > 0) {
            fail(rel, `</Paywall> 之后不允许再有任何内容（正文、标题、代码块或注释，发现 ${residual.length} 个字符的游离内容）；请把 <Paywall> 移到正文末尾`);
          }
        }
      } else if (hasOpen || hasClose) {
        fail(rel, '免费文章不应包含 <Paywall>，否则正文会被隐藏');
      }
    }

    if (collection === 'templates') {
      requireFields(rel, data, ['kind', 'scenario', 'input', 'example', 'prompt', 'model', 'source']);
      if (!['text', 'image', 'video', 'idea'].includes(data.kind)) fail(rel, `kind 必须是 text / image / video / idea，当前为 ${String(data.kind)}`);
      if (!Array.isArray(data.params) || data.params.length === 0) fail(rel, '模板缺少 params（变量说明列表）');
      if (data.kind === 'video' && !filled(data.video)) fail(rel, '视频模板缺少 video 字段');
      if (data.kind === 'image' && !filled(data.cover)) fail(rel, '生图模板缺少 cover 字段');
      if (tier === 'pro' && !filled(data.prompt)) fail(rel, 'Pro 模板同样需要在内容源中保留完整 prompt（构建时会隐藏）');
    }

    if (collection === 'life') {
      if (!Array.isArray(data.images) || data.images.length === 0) warnings.push(`${rel}: 生活记录没有 images（将只渲染文字）`);
    }
  }
}

console.log(`[validate-content] 已校验：已发布 ${counts.published} 条，草稿 ${counts.draft} 条（草稿不参与构建校验）`);
for (const w of warnings) console.log(`  ⚠️  ${w}`);

if (errors.length) {
  console.error(`\n[validate-content] ❌ 发现 ${errors.length} 个阻断问题，已中止构建：`);
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}
console.log('[validate-content] ✅ 内容校验通过');
