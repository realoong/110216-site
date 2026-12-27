#!/usr/bin/env node
/**
 * verify-dist.mjs 的独立反例自测：
 * 在系统临时目录构造最小夹具（含已发布 Pro 文章 / Pro 模板与全部关键产物），
 * 验证干净夹具可通过，以及跨页面 HTML、非 HTML（JSON）、Pagefind gzip 分片泄露会被阻断。
 * 全程不读写真实 dist/，结束后清理临时目录。
 */
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { spawnSync } from 'node:child_process';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VERIFY = path.join(ROOT, 'scripts', 'verify-dist.mjs');

const PROMPT_A = '第一行唯一口令 SELFTEST-PROMPT-ALPHA-9F3A 用于跨页面泄露检测，';
const PROMPT_B = '第二行保留完整句子 SELFTEST-PROMPT-BETA-7C2D 不得出现在公开产物里。';
const HEADING = '锁定标题甲 SELFTEST-HEADING-4E8B';
const SENTENCE = '这是锁定正文唯一句子 SELFTEST-SENTENCE-6A1C 不应出现在任何产物中。';

const failures = [];
function expect(name, ok, detail = '') {
  console.log(`${ok ? '  ✅' : '  ❌'} ${name}${detail ? `  ·  ${detail}` : ''}`);
  if (!ok) failures.push(name);
}

async function writeTree(base, files) {
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(base, rel);
    await mkdir(path.dirname(full), { recursive: true });
    await writeFile(full, content);
  }
}

function runVerify(dist, content) {
  return spawnSync(process.execPath, [VERIFY], {
    cwd: ROOT,
    encoding: 'utf8',
    env: { ...process.env, VERIFY_DIST_DIR: dist, VERIFY_CONTENT_DIR: content },
  });
}

async function main() {
  const tmp = await mkdtemp(path.join(tmpdir(), 'verify-dist-selftest-'));
  const dist = path.join(tmp, 'dist');
  const content = path.join(tmp, 'content');
  try {
    const htmlPage = '<!doctype html><html><body><main>ok</main></body></html>';
    const cleanDist = {
      'index.html': htmlPage,
      '404.html': htmlPage,
      'rss.xml': '<?xml version="1.0"?><rss><channel></channel></rss>',
      'sitemap-index.xml': '<?xml version="1.0"?><sitemapindex></sitemapindex>',
      'sitemap-0.xml': '<?xml version="1.0"?><urlset></urlset>',
      'robots.txt': 'User-agent: *\nAllow: /\nSitemap: https://example.com/sitemap-index.xml\n',
      '_redirects': '',
      '_headers': '',
      'pagefind/pagefind.js': 'export function search() {}',
      'pagefind/pagefind-entry.json': '{"languages":{"zh-cn":{}}}',
      'articles/index.html': htmlPage,
      'templates/index.html': htmlPage,
      'life/index.html': htmlPage,
      'about/index.html': htmlPage,
      'topics/index.html': htmlPage,
      'templates/secret/index.html': '<!doctype html><html><body><div data-pro-lock="secret">锁卡</div></body></html>',
      'articles/secret-guide/index.html':
        `<!doctype html><html><body><main><a class="toc-link is-locked" href="#article-paywall">${HEADING}</a><section id="article-paywall"><p>解锁卡片</p></section><footer class="mt-10">footer</footer></main></body></html>`,
    };
    const cleanContent = {
      'templates/secret.mdx': `---\ntitle: '夹具 Pro 模板'\nstatus: published\ntier: pro\nprompt: |-\n  ${PROMPT_A}\n  ${PROMPT_B}\n---\n\n公开说明\n`,
      'articles/secret-guide.mdx': `---\ntitle: '夹具 Pro 文章'\nstatus: published\ntier: pro\n---\n\n免费试读段落。\n\n<Paywall previewPercent={50}>\n\n## ${HEADING}\n\n${SENTENCE}\n\n</Paywall>\n`,
    };
    await writeTree(dist, cleanDist);
    await writeTree(content, cleanContent);

    // 1. 干净夹具（含本页合法锁定 TOC 链接）应通过
    const clean = runVerify(dist, content);
    expect('干净夹具通过校验（本页锁定 TOC 链接不误报）', clean.status === 0, (clean.stderr || clean.stdout).trim().split('\n').slice(-1)[0]);

    // 2. 跨页面 HTML 泄露完整 Prompt（拆进内联标签）→ 必须被拦截
    const lifeFile = path.join(dist, 'life', 'index.html');
    const lifeOriginal = await readFile(lifeFile, 'utf8');
    await writeFile(
      lifeFile,
      lifeOriginal.replace('</main>', `<p>${PROMPT_A}<span>${PROMPT_B}</span></p></main>`),
    );
    const htmlLeak = runVerify(dist, content);
    expect(
      '跨页面 HTML 泄露 Pro 模板 Prompt 被拦截',
      htmlLeak.status === 1 && htmlLeak.stderr.includes('Pro 模板') && htmlLeak.stderr.includes('life/index.html'),
      (htmlLeak.stderr || '').split('\n').filter((l) => l.includes('Pro 模板')).join(' | ').slice(0, 240),
    );
    await writeFile(lifeFile, lifeOriginal);

    // 3. Pagefind gzip 分片泄露（带零宽分词与空格）→ 必须解压后拦截
    const frag = path.join(dist, 'pagefind', 'fragment', 'selftest.pf_fragment');
    await mkdir(path.dirname(frag), { recursive: true });
    // 模拟 Pagefind 中文分词：字与词之间插入「空格 + 零宽字符」，验证解压后仍能跨零宽命中
    const pagefindTokenize = (text) => [...text].join(' \u200b ');
    const gzPayload = `pagefind_dcd${JSON.stringify({
      url: '/templates/secret/',
      content: `${pagefindTokenize(PROMPT_A)} ${pagefindTokenize(PROMPT_B)}`,
    })}`;
    await writeFile(frag, gzipSync(Buffer.from(gzPayload, 'utf8')));
    const gzipLeak = runVerify(dist, content);
    expect(
      'Pagefind gzip 分片泄露 Pro 模板 Prompt 被拦截',
      gzipLeak.status === 1 && gzipLeak.stderr.includes('Pro 模板') && gzipLeak.stderr.includes('#gunzip'),
      (gzipLeak.stderr || gzipLeak.stdout || '').trim().slice(0, 500),
    );
    await rm(frag, { force: true });

    // 4. Pro 文章锁定正文泄露进非 HTML 产物（JSON）→ 必须被拦截
    const jsonLeakFile = path.join(dist, 'leak.json');
    await writeFile(jsonLeakFile, JSON.stringify({ excerpt: SENTENCE }));
    const sentenceLeak = runVerify(dist, content);
    expect(
      'Pro 文章锁定正文泄露进 JSON 被拦截',
      sentenceLeak.status === 1 && sentenceLeak.stderr.includes('锁定正文') && sentenceLeak.stderr.includes('leak.json'),
      (sentenceLeak.stderr || '').split('\n').filter((l) => l.includes('锁定正文')).join(' | ').slice(0, 240),
    );
    await rm(jsonLeakFile, { force: true });

    // 5. Pro 文章锁定小节标题泄露到另一个页面 HTML → 必须被拦截
    const aboutFile = path.join(dist, 'about', 'index.html');
    const aboutOriginal = await readFile(aboutFile, 'utf8');
    await writeFile(aboutFile, aboutOriginal.replace('</main>', `<h2>${HEADING}</h2></main>`));
    const headingLeak = runVerify(dist, content);
    expect(
      'Pro 文章锁定标题跨页面泄露被拦截',
      headingLeak.status === 1 && headingLeak.stderr.includes('锁定小节标题') && headingLeak.stderr.includes('about/index.html'),
      (headingLeak.stderr || '').split('\n').filter((l) => l.includes('锁定小节标题')).join(' | ').slice(0, 240),
    );
    await writeFile(aboutFile, aboutOriginal);

    // 6. 清理所有反例后再次通过（确认未残留）
    const cleanAgain = runVerify(dist, content);
    expect('清理反例后再次通过', cleanAgain.status === 0, (cleanAgain.stderr || cleanAgain.stdout).trim().split('\n').slice(-1)[0]);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }

  if (failures.length) {
    console.error(`\n[verify-dist:selftest] ❌ ${failures.length} 项失败：${failures.join(' / ')}`);
    process.exit(1);
  }
  console.log('\n[verify-dist:selftest] ✅ 全部反例自测通过（临时夹具已清理，未触碰真实 dist/）');
}

main().catch((error) => {
  console.error('[verify-dist:selftest] 异常：', error);
  process.exit(2);
});
