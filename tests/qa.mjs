#!/usr/bin/env node
/**
 * 110216.xyz 双端真机自测（Playwright + 本地静态服务）
 *
 * 前置：npm run build（astro check + astro build + pagefind）
 * 运行：npm run qa
 * 产物：.qa-screenshots/*.png、tests/qa-report.json
 */
import http from 'node:http';
import { readFile, stat, mkdir, writeFile, readdir, access } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { parse as parseYaml } from 'yaml';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const CONTENT_DIR = path.join(ROOT, 'src', 'content');
const SHOTS = path.join(ROOT, '.qa-screenshots');
const REPORT = process.env.QA_REPORT || path.join(ROOT, 'tests', 'qa-report.json');

const DESKTOP = { width: 1366, height: 768 };
const MOBILE = { width: 390, height: 844 };

/** 从 src/content 真实已发布内容动态计算首页断言期望值（不写死条数 / 主题 / 月份 / Pro 数） */
async function loadPublishedExpectations() {
  const collections = [
    ['articles', 'article'],
    ['templates', 'template'],
    ['life', 'life'],
  ];
  const items = [];
  async function collect(dir, type) {
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await collect(full, type);
        continue;
      }
      if (!/\.(md|mdx)$/i.test(entry.name)) continue;
      const source = await readFile(full, 'utf8');
      const match = source.match(/^---\r?\n([\s\S]*?)\r?\n---/);
      if (!match) continue;
      const data = parseYaml(match[1]) ?? {};
      if (data.status !== 'published') continue;
      const date = data.date instanceof Date ? data.date : new Date(String(data.date));
      if (Number.isNaN(date.valueOf())) continue;
      const topic = typeof data.topic === 'string' ? data.topic.trim() : '';
      items.push({
        type,
        date,
        tier: data.tier === 'pro' ? 'pro' : 'free',
        topic: topic || (type === 'life' ? '生活随拍' : ''),
      });
    }
  }
  for (const [collection, type] of collections) {
    await collect(path.join(CONTENT_DIR, collection), type);
  }
  items.sort((a, b) => b.date.valueOf() - a.date.valueOf());
  const monthKey = (d) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
  const dimCounts = Object.fromEntries(
    Object.entries(NAVAL_MAP).map(([key, topics]) => [key, items.filter((i) => topics.includes(i.topic)).length]),
  );
  const dimTotal = items.filter((i) => Object.values(NAVAL_MAP).some((topics) => topics.includes(i.topic))).length;
  const dimMonthCounts = Object.fromEntries(
    Object.entries(NAVAL_MAP).map(([key, topics]) => {
      const counts = {};
      for (const item of items) {
        if (!topics.includes(item.topic)) continue;
        const m = monthKey(item.date);
        counts[m] = (counts[m] ?? 0) + 1;
      }
      return [key, counts];
    }),
  );
  return {
    timelineTotal: items.length,
    dimCounts,
    dimTotal,
    dimMonthCounts,
    topics: [...new Set(items.map((i) => i.topic).filter(Boolean))],
    months: [...new Set(items.map((i) => monthKey(i.date)))],
    types: [...new Set(items.map((i) => i.type))].sort(),
    proBadges: items.filter((i) => i.tier === 'pro').length,
  };
}

const SENTINEL_TOKENS = ['ZEBRA-SENTINEL-9F3A2C', 'DRAFT-SENTINEL-ONLY', '哨兵草稿泄露检测词', 'draft-sentinel'];
const LOCKED_HEADING = '第五步：失败、熔断与每日复盘';

/** 纳瓦尔四维映射（与 src/lib/topics.ts 的 NAVAL_DIMENSIONS 对齐，用于动态计算期望条数） */
const NAVAL_MAP = {
  leverage: ['AI 与 Agent 工程', 'Prompt 与创作', '个人知识系统'],
  wealth: ['项目灵感'],
  health: ['乒乓球与运动'],
  relation: ['儿童教育', '生活随拍'],
};

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
  '.wasm': 'application/wasm',
  '.pf_fragment': 'application/octet-stream',
  '.pf_index': 'application/octet-stream',
  '.pf_meta': 'application/octet-stream',
  '.pagefind': 'application/octet-stream',
};

const results = [];
let currentGroup = 'general';
function group(name) {
  currentGroup = name;
  console.log(`\n── ${name} ──`);
}
function expect(name, ok, detail = '') {
  results.push({ group: currentGroup, name, ok: !!ok, detail: String(detail).slice(0, 400) });
  console.log(`${ok ? '  ✅' : '  ❌'} ${name}${detail ? `  ·  ${String(detail).slice(0, 160)}` : ''}`);
  return !!ok;
}

async function exists(p) {
  try {
    await access(p);
    return true;
  } catch {
    return false;
  }
}

async function startServer() {
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      const pathname = decodeURIComponent(url.pathname);
      let file = path.normalize(path.join(DIST, pathname));
      if (!file.startsWith(DIST)) {
        res.writeHead(403);
        res.end('forbidden');
        return;
      }
      let st = await stat(file).catch(() => null);
      if (st && st.isDirectory()) {
        file = path.join(file, 'index.html');
        st = await stat(file).catch(() => null);
      }
      if (!st && !path.extname(file)) {
        const alt = path.join(DIST, `${pathname}.html`);
        const altSt = await stat(alt).catch(() => null);
        if (altSt) {
          file = alt;
          st = altSt;
        }
      }
      if (!st) {
        const body = await readFile(path.join(DIST, '404.html')).catch(() => Buffer.from('not found'));
        res.writeHead(404, { 'content-type': 'text/html; charset=utf-8' });
        res.end(body);
        return;
      }
      const data = await readFile(file);
      // Chromium 分段读取视频，静态测试服务也要返回对应字节区间。
      const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '');
      if (range && file.endsWith('.mp4')) {
        const start = Number(range[1]);
        const end = Math.min(Number(range[2] || data.length - 1), data.length - 1);
        if (start > end) {
          res.writeHead(416, { 'content-range': 'bytes */' + data.length });
          res.end();
          return;
        }
        res.writeHead(206, {
          'content-type': 'video/mp4',
          'content-range': `bytes ${start}-${end}/${data.length}`,
          'content-length': end - start + 1,
          'accept-ranges': 'bytes',
        });
        res.end(data.subarray(start, end + 1));
        return;
      }
      res.writeHead(200, {
        'content-type': MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream',
        'cache-control': 'no-store',
      });
      res.end(data);
    } catch (error) {
      res.writeHead(500, { 'content-type': 'text/plain' });
      res.end(String(error));
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { server, base: `http://127.0.0.1:${server.address().port}` };
}

async function launchBrowser() {
  const candidates = [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,
    undefined,
    '/Users/loongehome/Library/Caches/ms-playwright/chromium_headless_shell-1217/chrome-headless-shell-mac-arm64/chrome-headless-shell',
    '/Users/loongehome/Library/Caches/ms-playwright/chromium-1217/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
  ].filter(Boolean);
  const errors = [];
  for (const executablePath of candidates) {
    try {
      return await chromium.launch({ headless: true, executablePath });
    } catch (error) {
      errors.push(`${executablePath ?? 'default'}: ${String(error).split('\n')[0]}`);
    }
  }
  throw new Error(`无法启动 Chromium：\n${errors.join('\n')}`);
}

/** 逐页巡检：HTTP 状态、console/page error、横向溢出、页面底色、截图 */
async function auditPage(browser, base, { viewport, label, route, shot, waitFor }) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  const resp = await page.goto(base + route, { waitUntil: 'load' });
  await page.waitForLoadState('networkidle').catch(() => {});
  if (waitFor) await page.waitForSelector(waitFor, { timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(300);

  const metrics = await page.evaluate(() => {
    const iw = window.innerWidth;
    const overflowEls = [...document.querySelectorAll('main *')]
      .filter((el) => {
        const r = el.getBoundingClientRect();
        const s = getComputedStyle(el);
        if (r.width === 0 || r.height === 0) return false;
        if (s.position === 'fixed') return false;
        if (el.closest('pre, table, .topic-rail a, .overflow-x-auto, template, .tpl-pane:not(.is-open)')) return false;
        return r.right > iw + 1 || r.left < -1;
      })
      .slice(0, 5)
      .map((el) => `${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0]}`);
    return {
      status: 0,
      scrollWidth: document.documentElement.scrollWidth,
      bodyScrollWidth: document.body.scrollWidth,
      innerWidth: iw,
      bg: getComputedStyle(document.body).backgroundColor,
      color: getComputedStyle(document.body).color,
      h1: document.querySelector('h1')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
      overflowEls,
    };
  });
  metrics.status = resp?.status() ?? 0;

  expect(`${label} ${route} · HTTP 200`, metrics.status === 200, `status=${metrics.status}`);
  expect(`${label} ${route} · 0 console/page error`, errors.length === 0, errors.join(' | ').slice(0, 300));
  expect(
    `${label} ${route} · 0 横向溢出`,
    metrics.scrollWidth <= metrics.innerWidth + 1 && metrics.bodyScrollWidth <= metrics.innerWidth + 1,
    `scrollWidth=${metrics.scrollWidth}/${metrics.bodyScrollWidth} innerWidth=${metrics.innerWidth}${metrics.overflowEls.length ? ` offenders=${metrics.overflowEls.join(',')}` : ''}`,
  );
  if (shot) await page.screenshot({ path: path.join(SHOTS, shot), fullPage: true });
  await ctx.close();
  return metrics;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** 在搜索框输入关键词并等待 Pagefind 返回新结果（避免读到上一次的旧 DOM） */
async function searchFor(page, query) {
  await page.fill('#search-input', query);
  // 输入有 110ms 防抖；先等它触发检索，再等到状态栏给出最终结果（找到 / 没有找到 / 不可用）
  await page.waitForTimeout(420);
  await page.waitForFunction(
    () => {
      const status = document.getElementById('search-status')?.textContent ?? '';
      if (status.includes('正在检索')) return false;
      return status.startsWith('找到') || status.startsWith('没有找到') || status.includes('不可用') || status.includes('出错');
    },
    undefined,
    { timeout: 8000 },
  );
  await page.waitForTimeout(250);
}
async function waitToast(page, text) {
  await page.waitForFunction(
    (t) => [...document.querySelectorAll('#toast-host .toast')].some((el) => (el.textContent ?? '').includes(t)),
    text,
    { timeout: 5000 },
  );
}

async function main() {
  await mkdir(SHOTS, { recursive: true });
  const expectedSite = await loadPublishedExpectations();
  const { server, base } = await startServer();
  const browser = await launchBrowser();
  const browserVersion = browser.version();
  console.log(`本地静态服务：${base} · Chromium ${browserVersion}`);

  // =====================================================================
  group('一、dist 静态产物与发布闸口（哨兵草稿隔离）');
  // =====================================================================
  {
    expect('dist/ 存在', await exists(path.join(DIST, 'index.html')));
    expect('哨兵路由未生成', !(await exists(path.join(DIST, 'articles', 'draft-sentinel'))));
    expect('dist/articles 下仅 4 篇已发布文章', (await readdir(path.join(DIST, 'articles'))).filter((d) => !d.endsWith('.html')).length === 4, (await readdir(path.join(DIST, 'articles'))).join(','));

    // 递归扫描 dist 全部文本/索引文件
    async function walk(dir) {
      const out = [];
      for (const e of await readdir(dir, { withFileTypes: true })) {
        const full = path.join(dir, e.name);
        if (e.isDirectory()) out.push(...(await walk(full)));
        else out.push(full);
      }
      return out;
    }
    const allFiles = await walk(DIST);
    const hits = [];
    for (const f of allFiles) {
      const ext = path.extname(f).toLowerCase();
      if (['.mp4', '.jpg', '.png', '.webp', '.wasm'].includes(ext)) continue;
      const buf = await readFile(f);
      const text = buf.toString('utf8');
      const binary = buf.toString('latin1');
      for (const token of SENTINEL_TOKENS) {
        if (text.includes(token) || binary.includes(token)) {
          hits.push(`${path.relative(DIST, f)} → ${token}`);
          break;
        }
      }
    }
    expect(`dist 全文（HTML/RSS/Sitemap/Pagefind 索引）不含哨兵特征词`, hits.length === 0, hits.join(' ; ') || `已扫描 ${allFiles.length} 个文件`);

    const rss = await readFile(path.join(DIST, 'rss.xml'), 'utf8');
    const sitemap = await readFile(path.join(DIST, 'sitemap-0.xml'), 'utf8');
    const homeHtml = await readFile(path.join(DIST, 'index.html'), 'utf8');
    expect('rss.xml 不含哨兵', !SENTINEL_TOKENS.some((t) => rss.includes(t)));
    expect('sitemap-0.xml 不含哨兵且不含 draft 路由', !SENTINEL_TOKENS.some((t) => sitemap.includes(t)) && !sitemap.includes('draft-sentinel'));
    expect('首页 HTML 不含哨兵', !SENTINEL_TOKENS.some((t) => homeHtml.includes(t)));
    const rssItems = (rss.match(/<item>/g) ?? []).length;
    expect('rss.xml 收录 7 条（4 文章 + 3 生活）', rssItems === 7, `items=${rssItems}`);
    const sitemapUrls = (sitemap.match(/<loc>/g) ?? []).length;
    expect('sitemap-0.xml 已生成且包含文章/模板/主题页', sitemapUrls === 21 && sitemap.includes('/articles/personal-ai-workflow') && sitemap.includes('/templates/handoff') && sitemap.includes('/topics/ai-agent'), `urls=${sitemapUrls}`);
    const redirectsRaw = await readFile(path.join(DIST, '_redirects'), 'utf8').catch(() => '');
    expect('_redirects 已进入 dist 且包含 5 条旧路由', ['/archive', '/practice', '/api/rss', '/rss/feed.xml', '/category/生活记录'].every((p) => redirectsRaw.includes(p)), '');
    expect('_headers 已进入 dist', await exists(path.join(DIST, '_headers')));
    expect('robots.txt 指向 sitemap-index.xml', (await readFile(path.join(DIST, 'robots.txt'), 'utf8')).includes('sitemap-index.xml'));
    expect('pagefind 索引目录已生成', await exists(path.join(DIST, 'pagefind', 'pagefind.js')) && await exists(path.join(DIST, 'pagefind', 'pagefind-entry.json')));
    const handoffHtml = await readFile(path.join(DIST, 'templates', 'handoff', 'index.html'), 'utf8');
    expect('dist 中 Pro 模板 handoff 的完整 Prompt 已隐藏（仅渲染锁卡）', handoffHtml.includes('data-pro-lock="handoff"') && !handoffHtml.includes('将 {{记录}} 整理为四部分'));
    const proArticleHtml = await readFile(path.join(DIST, 'articles', 'personal-ai-workflow', 'index.html'), 'utf8');
    expect('dist 中 Pro 指南的锁定小节未渲染为正文标题', !/<h2[^>]*>[^<]*第五步：失败、熔断与每日复盘/.test(proArticleHtml) && proArticleHtml.includes('id="article-paywall"'));

    // 通过 HTTP 访问哨兵路由应为 404
    const resp = await fetch(`${base}/articles/draft-sentinel`);
    const body = await resp.text();
    expect('HTTP 访问 /articles/draft-sentinel 返回 404 且不含哨兵内容', resp.status === 404 && !SENTINEL_TOKENS.some((t) => body.includes(t)), `status=${resp.status}`);

    // 旧路由规则文件
    const redirects = await readFile(path.join(DIST, '_redirects'), 'utf8');
    for (const rule of ['/archive                /articles        301', '/practice               /about#projects  301', '/api/rss                /rss.xml         301', '/rss/feed.xml           /rss.xml         301', '/category/生活记录       /life            301']) {
      expect(`_redirects 规则：${rule.trim()}`, redirects.includes(rule));
    }
  }

  // =====================================================================
  group('二、双端页面巡检（1366×768 / 390×844）');
  // =====================================================================
  const pageSpecs = [
    { route: '/', d: 'desktop-home.png', m: 'mobile-home.png' },
    { route: '/articles', d: 'desktop-articles.png', m: 'mobile-articles.png' },
    { route: '/articles/personal-ai-workflow', d: 'desktop-guide-reader.png', m: 'mobile-guide-reader.png' },
    { route: '/articles/why-i-left-notionnext', d: null, m: null },
    { route: '/articles/feynman-for-kids', d: null, m: null },
    { route: '/articles/table-tennis-progress-notes', d: null, m: null },
    { route: '/templates', d: 'desktop-templates.png', m: 'mobile-templates.png' },
    { route: '/templates/handoff', d: 'desktop-templates-detail.png', m: 'mobile-templates-detail.png' },
    { route: '/templates/rain-shot', d: null, m: null },
    { route: '/life', d: 'desktop-life.png', m: 'mobile-life.png' },
    { route: '/about', d: 'desktop-about.png', m: 'mobile-about.png' },
    { route: '/topics', d: 'desktop-topics.png', m: null },
    { route: '/topics/ai-agent', d: 'desktop-topic-ai-agent.png', m: 'mobile-topic-ai-agent.png' },
    { route: '/topics/kids-education', d: null, m: null },
    { route: '/topics/table-tennis', d: null, m: null },
    { route: '/topics/life-notes', d: null, m: null },
  ];

  const lightBg = 'rgb(250, 248, 244)';
  const desktopBgs = new Set();
  for (const spec of pageSpecs) {
    const dm = await auditPage(browser, base, { viewport: DESKTOP, label: 'desktop', route: spec.route, shot: spec.d });
    desktopBgs.add(dm.bg);
    await auditPage(browser, base, { viewport: MOBILE, label: 'mobile', route: spec.route, shot: spec.m });
  }
  expect('全站亮色底色统一为 #FAF8F4', desktopBgs.size === 1 && desktopBgs.has(lightBg), [...desktopBgs].join(' / '));

  // =====================================================================
  group('三、首页内容与视觉结构');
  // =====================================================================
  {
    const ctx = await browser.newContext({ viewport: DESKTOP });
    const page = await ctx.newPage();
    await page.goto(`${base}/`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(SHOTS, 'desktop-home-fold.png'), fullPage: false });
    const avatar = await page.evaluate(() => {
      const img = document.querySelector('section[aria-labelledby="intro-title"] img');
      const r = img?.getBoundingClientRect();
      const fs = img?.parentElement ? getComputedStyle(img.parentElement) : null;
      return {
        w: Math.round(r?.width ?? 0),
        h: Math.round(r?.height ?? 0),
        src: img?.getAttribute('src'),
        radius: fs?.borderRadius ?? '',
        padding: fs?.paddingTop ?? '',
        border: fs?.borderTopWidth ?? '',
      };
    });
    expect(
      '作者肖像：132×132 方图 + 16px 纸框（4px 内边距 / 1px 发丝边框）',
      avatar.w === 132 && avatar.h === 132 && avatar.src === '/images/avatar.png' && avatar.radius === '16px' && avatar.padding === '4px' && avatar.border === '1px',
      JSON.stringify(avatar),
    );
    const heroState = await page.evaluate(() => ({
      heroCard: !!document.querySelector('section[aria-labelledby="intro-title"] .card'),
      timelineTopicPills: document.querySelectorAll('.timeline-item .badge-topic').length,
      itemCount: document.querySelectorAll('.timeline-item').length,
      thumbs: document.querySelectorAll('.timeline-item .timeline-thumb img').length,
    }));
    expect(
      '首页 Hero 不再套卡片外框，时间线无主题胶囊堆叠且每条都有缩略图（按实际条目动态校验）',
      !heroState.heroCard && heroState.timelineTopicPills === 0 && heroState.itemCount > 0 && heroState.thumbs === heroState.itemCount,
      JSON.stringify(heroState),
    );
    const pills = await page.locator('.topic-rail .rail-subs a[data-topic]').allTextContents();
    const pillTexts = pills.map((t) => t.replace(/\s+/g, ' ').trim());
    const missingTopics = expectedSite.topics.filter((topic) => !pillTexts.some((t) => t.includes(topic)));
    expect(
      `左侧快切栏按已发布内容动态展示 ${expectedSite.topics.length} 个非空子主题直达项`,
      expectedSite.topics.length > 0 && pills.length === expectedSite.topics.length && missingTopics.length === 0,
      `subs=${pillTexts.join(' | ')}${missingTopics.length ? ` missing=${missingTopics.join(',')}` : ''}`,
    );
    const dimLabels = await page.locator('.topic-rail .rail-dim-link .rail-label').allTextContents();
    expect(
      '左侧快切栏呈现纳瓦尔四维分组（杠杆 / 财富 / 健康 / 关系）',
      dimLabels.map((t) => t.trim()).join(',') === '杠杆,财富,健康,关系',
      dimLabels.join(','),
    );
    const months = await page.locator('[data-month]').evaluateAll((els) => els.map((e) => e.getAttribute('data-month')));
    expect(
      `按月分组与已发布内容一致：${expectedSite.months.join(' 与 ')}`,
      months.join(',') === expectedSite.months.join(','),
      `actual=${months.join(',')} expected=${expectedSite.months.join(',')}`,
    );
    const items = await page.locator('.timeline-item').count();
    const monthItemTotal = await page.locator('[data-month]').evaluateAll((els) => els.reduce((sum, el) => sum + el.querySelectorAll('.timeline-item').length, 0));
    expect(
      '时间线混排条目与已发布内容总数一致（各月合计 = 总条目 = 缩略图数）',
      items === expectedSite.timelineTotal && items === heroState.itemCount && monthItemTotal === items && heroState.thumbs === items,
      `items=${items} expected=${expectedSite.timelineTotal} months=${monthItemTotal} thumbs=${heroState.thumbs}`,
    );
    const types = await page.locator('.timeline-item').evaluateAll((els) => [...new Set(els.map((e) => e.getAttribute('data-type')))].sort().join(','));
    expect(
      `时间线包含已发布内容类型（${expectedSite.types.join(' / ')}）`,
      types === expectedSite.types.join(','),
      `actual=${types} expected=${expectedSite.types.join(',')}`,
    );
    const proBadges = await page.locator('.timeline-item .badge-pro').count();
    expect(
      '时间线展示的 ✦ Pro 徽标数与已发布 Pro 内容一致',
      proBadges === expectedSite.proBadges,
      `count=${proBadges} expected=${expectedSite.proBadges}`,
    );
    const ctas = await page.locator('section[aria-labelledby="intro-title"] a.btn').allTextContents();
    expect('名片按钮：读实战指南 / 逛 AI 模板', ctas.join('|') === '读实战指南|逛 AI 模板', ctas.join('|'));
    await page.locator('.timeline-item h4 a').first().click();
    await page.waitForLoadState('networkidle');
    expect('时间线条目可点击跳转详情', page.url() !== `${base}/` && page.url().startsWith(base), page.url());
    await ctx.close();
  }

  // =====================================================================
  group('四、⌘K 搜索（Pagefind）与哨兵检索');
  // =====================================================================
  {
    const ctx = await browser.newContext({ viewport: DESKTOP });
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write']);
    const page = await ctx.newPage();
    await page.goto(`${base}/`, { waitUntil: 'networkidle' });
    await page.keyboard.press('Meta+K');
    await page.waitForSelector('#search-modal:not(.hidden)', { timeout: 3000 });
    expect('⌘K 打开搜索弹窗', await page.locator('#search-modal').isVisible());
    expect('搜索输入框自动聚焦', await page.evaluate(() => document.activeElement?.id === 'search-input'));

    await searchFor(page, '多 Agent');
    await page.waitForSelector('#search-results .search-result', { timeout: 6000 });
    const res1 = await page.locator('#search-results .search-result').evaluateAll((els) => els.map((e) => e.getAttribute('href')));
    expect('搜索「多 Agent」命中 Pro 指南', res1.some((h) => h && h.includes('/articles/personal-ai-workflow')), res1.slice(0, 3).join(' , '));
    await page.screenshot({ path: path.join(SHOTS, 'desktop-search.png'), fullPage: false });

    // 哨兵检索：必须 0 结果
    await searchFor(page, 'ZEBRA-SENTINEL');
    const sentinelCount = await page.locator('#search-results .search-result').count();
    const emptyVisible = await page.locator('#search-empty').isVisible();
    expect('搜索哨兵特征词 ZEBRA-SENTINEL：0 结果', sentinelCount === 0 && emptyVisible, `results=${sentinelCount} empty=${emptyVisible}`);

    await searchFor(page, '哨兵');
    const sentinelCount2 = await page.locator('#search-results .search-result').count();
    expect('搜索「哨兵」：0 结果', sentinelCount2 === 0, `results=${sentinelCount2}`);
    await searchFor(page, 'SENTINEL');
    const sentinelCount3 = await page.locator('#search-results .search-result').count();
    expect('搜索「SENTINEL」：0 结果', sentinelCount3 === 0, `results=${sentinelCount3}`);

    // 模板与生活内容可搜
    await searchFor(page, '提示词');
    await page.waitForSelector('#search-results .search-result', { timeout: 6000 });
    const res2 = await page.locator('#search-results .search-result').evaluateAll((els) => els.map((e) => e.getAttribute('href')));
    expect('搜索「提示词」命中 AI 模板页', res2.some((h) => h && h.includes('/templates')), res2.slice(0, 4).join(' , '));

    await searchFor(page, '雨停');
    await page.waitForSelector('#search-results .search-result', { timeout: 6000 });
    const res3 = await page.locator('#search-results .search-result').evaluateAll((els) => els.map((e) => e.getAttribute('href')));
    expect('搜索「雨停」命中生活/模板页', res3.some((h) => h && (h.includes('/life') || h.includes('/templates'))), res3.slice(0, 4).join(' , '));

    // 键盘选择 + Enter 跳转
    await searchFor(page, '乒乓球');
    await page.waitForSelector('#search-results .search-result', { timeout: 6000 });
    const firstHref = await page.locator('#search-results .search-result').first().getAttribute('href');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(300);
    expect('↑↓ + Enter 可打开当前选中的搜索结果', page.url() === `${base}${firstHref}`, `url=${page.url()} expected=${base}${firstHref}`);

    // Esc 关闭 + 焦点归还
    await page.goto(`${base}/`, { waitUntil: 'networkidle' });
    await page.click('header [data-search-open]');
    await page.waitForSelector('#search-modal:not(.hidden)');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    const escState = await page.evaluate(() => ({ hidden: document.getElementById('search-modal').classList.contains('hidden'), focusBack: document.activeElement?.hasAttribute('data-search-open') ?? false }));
    expect('Esc 关闭搜索弹窗并把焦点还给触发按钮', escState.hidden && escState.focusBack, JSON.stringify(escState));

    // Tab 焦点循环：不逃出弹窗
    await page.keyboard.press('Meta+K');
    await page.waitForSelector('#search-modal:not(.hidden)');
    await page.waitForTimeout(150);
    let trapped = true;
    for (let i = 0; i < 26; i += 1) {
      await page.keyboard.press('Tab');
      const inside = await page.evaluate(() => document.getElementById('search-modal').contains(document.activeElement));
      if (!inside) {
        trapped = false;
        break;
      }
    }
    expect('搜索弹窗内 Tab 焦点循环（不逃出弹窗）', trapped);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);

    // 方向键选中结果后，Tab 到关闭按钮再按 Enter：只应关闭弹窗，不得误跳搜索结果
    await page.keyboard.press('Meta+K');
    await page.waitForSelector('#search-modal:not(.hidden)');
    await searchFor(page, '乒乓球');
    await page.waitForSelector('#search-results .search-result', { timeout: 6000 });
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Tab');
    const onCloseBtn = await page.evaluate(() => document.activeElement?.hasAttribute('data-search-close') ?? false);
    await page.keyboard.press('Enter');
    await page.waitForTimeout(450);
    const afterEnter = await page.evaluate(() => ({ hidden: document.getElementById('search-modal').classList.contains('hidden'), path: location.pathname }));
    expect('方向键选中后 Tab 到关闭按钮按 Enter 只关闭弹窗、不误跳结果', onCloseBtn && afterEnter.hidden && afterEnter.path === '/', JSON.stringify({ onCloseBtn, afterEnter }));
    await ctx.close();
  }

  // =====================================================================
  group('五、AI 模板工作台（筛选 / 无刷新抽屉 / 复制 Prompt）');
  // =====================================================================
  {
    const ctx = await browser.newContext({ viewport: DESKTOP });
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write']);
    const page = await ctx.newPage();
    const errors = [];
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${base}/templates`, { waitUntil: 'networkidle' });

    const visibleCount = () => page.locator('.tpl-card:not(.is-hidden)').count();
    expect('模板总数 4 条', (await visibleCount()) === 4, `visible=${await visibleCount()}`);
    const covers = await page.locator('.tpl-card img').evaluateAll(images => images.map(img => [img.naturalWidth, img.naturalHeight]));
    expect('画廊每张卡片都有高清 4:3 示例图', covers.length === 4 && covers.every(([w, h]) => w >= 1024 && w * 3 === h * 4));
    expect('画廊初始收起详情', await page.locator('#tpl-detail-pane').isHidden());
    const kindCounts = await page.locator('.tpl-card').evaluateAll((els) => {
      const m = {};
      els.forEach((e) => (m[e.dataset.kind] = (m[e.dataset.kind] ?? 0) + 1));
      return m;
    });
    expect('四类模板：文字 1 / 生图 2 / 视频 1 / 思路 0', kindCounts.text === 1 && kindCounts.image === 2 && kindCounts.video === 1 && !kindCounts.idea, JSON.stringify(kindCounts));

    await page.click('[data-tpl-kind="image"]');
    expect('分类筛选「生图」→ 2 条', (await visibleCount()) === 2, `visible=${await visibleCount()}`);
    await page.fill('#tpl-search', '胶片');
    await page.waitForTimeout(200);
    expect('关键词即时过滤「胶片」→ 1 条', (await visibleCount()) === 1, `visible=${await visibleCount()}`);
    const filteredId = await page.locator('.tpl-card:not(.is-hidden)').first().getAttribute('data-template-id');
    expect('过滤结果为 desk-still', filteredId === 'desk-still', String(filteredId));

    await page.fill('#tpl-search', '不存在的关键词xyz');
    await page.waitForTimeout(200);
    expect('无匹配时展示空状态', await page.locator('#tpl-empty').isVisible());
    await page.click('#tpl-reset');
    await page.waitForTimeout(150);
    expect('重置筛选后恢复 4 条', (await visibleCount()) === 4, `visible=${await visibleCount()}`);

    // 无刷新打开 + URL 同步（Pro 模板：只渲染锁卡，完整 Prompt 不进入 DOM）
    await page.evaluate(() => (window.__qaMarker = 'alive'));
    await page.click('.tpl-card[data-template-id="handoff"]');
    await page.waitForTimeout(350);
    expect('点击卡片 URL 同步为 /templates/handoff', new URL(page.url()).pathname === '/templates/handoff', page.url());
    expect('打开详情未刷新页面（列表上下文保留）', (await page.evaluate(() => window.__qaMarker)) === 'alive');
    expect('右侧抽屉展示 handoff 详情', await page.locator('#tpl-detail-content [data-detail-id="handoff"]').isVisible());
    const handoffText = await page.locator('#tpl-detail-content').innerText();
    expect(
      'Pro 模板展示 ✦ Pro 徽标与锁卡，完整 Prompt / 复制按钮不渲染',
      (await page.locator('#tpl-detail-content .badge-pro').count()) === 1 &&
        (await page.locator('#tpl-detail-content [data-pro-lock="handoff"]').count()) === 1 &&
        (await page.locator('#tpl-detail-content [data-prompt-text]').count()) === 0 &&
        (await page.locator('#tpl-detail-content [data-copy-prompt]').count()) === 0 &&
        !handoffText.includes('将 {{记录}} 整理为四部分') &&
        handoffText.includes('未接入在线支付'),
      handoffText.slice(0, 70).replace(/\n/g, ' '),
    );
    expect('Pro 仅公开场景和变量', handoffText.includes('适用场景') && handoffText.includes('变量结构') && !handoffText.includes('示例输出'));

    // 展开态筛选条：分类独占第一行，搜索框第二行全宽，占位文字宽裕不截断
    const expandedSearch = await page.evaluate(() => {
      const kinds = document.querySelector('#tpl-list-pane .tpl-kinds');
      const search = document.querySelector('#tpl-list-pane .tpl-search');
      const input = document.getElementById('tpl-search');
      if (!kinds || !search || !(input instanceof HTMLInputElement)) return null;
      const kr = kinds.getBoundingClientRect();
      const sr = search.getBoundingClientRect();
      const cs = getComputedStyle(input);
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      const textW = ctx.measureText(input.placeholder).width;
      const padL = parseFloat(cs.paddingLeft);
      const padR = parseFloat(cs.paddingRight);
      const available = input.clientWidth - padL - padR;
      return {
        row: sr.top >= kr.bottom - 1,
        searchW: Math.round(sr.width),
        inputW: Math.round(input.getBoundingClientRect().width),
        available: Math.round(available),
        textW: Math.round(textW),
        placeholder: input.placeholder,
      };
    });
    expect(
      '模板展开态搜索框独占第二行全宽且占位文字不被截断',
      !!expandedSearch && expandedSearch.row && expandedSearch.searchW === expandedSearch.inputW && expandedSearch.available >= expandedSearch.textW + 32,
      JSON.stringify(expandedSearch),
    );

    // 详情内打开搜索弹窗再按 Esc：只关闭最上层搜索，不关闭详情也不改 URL
    await page.keyboard.press('Meta+K');
    await page.waitForSelector('#search-modal:not(.hidden)', { timeout: 3000 });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    const layeredEsc = await page.evaluate(() => ({
      modalHidden: document.getElementById('search-modal')?.classList.contains('hidden') ?? false,
      detailOpen: document.getElementById('tpl-detail-pane')?.classList.contains('is-open') ?? false,
      hasDetail: !!document.querySelector('#tpl-detail-content [data-detail-id="handoff"]'),
      path: location.pathname,
    }));
    expect(
      '详情内打开搜索按 Esc 只关闭搜索弹窗，详情与 URL 保持不变',
      layeredEsc.modalHidden && layeredEsc.detailOpen && layeredEsc.hasDetail && layeredEsc.path === '/templates/handoff',
      JSON.stringify(layeredEsc),
    );
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await page.waitForTimeout(150);
    await page.screenshot({ path: path.join(SHOTS, 'desktop-templates-open.png'), fullPage: true });

    // 连续比较：切到免费模板 mono-cover，展示完整 Prompt 并真实复制
    await page.click('.tpl-card[data-template-id="mono-cover"]');
    await page.waitForTimeout(300);
    expect('可继续点击其他卡片切换详情（未刷新）', new URL(page.url()).pathname === '/templates/mono-cover' && (await page.locator('#tpl-detail-content [data-detail-id="mono-cover"]').isVisible()) && (await page.evaluate(() => window.__qaMarker)) === 'alive', page.url());
    const promptText = (await page.locator('#tpl-detail-content [data-prompt-text]').textContent()) ?? '';
    expect('免费模板展示完整可复制 Prompt 与变量说明', promptText.includes('为 {{主题}} 生成黑白纪实') && (await page.locator('#tpl-detail-content').innerText()).includes('变量说明'), promptText.slice(0, 40));
    expect('免费模板不显示 Pro 锁卡', (await page.locator('#tpl-detail-content [data-pro-lock]').count()) === 0);

    // 复制 Prompt（先记录未点击前的原始按钮结构）
    const copySelector = '#tpl-detail-content [data-copy-prompt]';
    const originalCopyHtml = await page.locator(copySelector).evaluate((el) => el.innerHTML);
    await page.click(copySelector);
    await waitToast(page, '已复制 Prompt');
    const clip = await page.evaluate(() => navigator.clipboard.readText());
    expect('复制按钮触发 Toast 且剪贴板内容 = 完整 Prompt', clip === promptText.trim(), clip.slice(0, 40));

    // 1.6s 内连续点击复制：每次重置定时器，最终必须恢复原始按钮结构而非永久「已复制」
    await page.click(copySelector);
    await page.waitForTimeout(120);
    await page.click(copySelector);
    await page.waitForTimeout(120);
    await page.click(copySelector);
    await page.waitForTimeout(120);
    const midCopy = await page.locator(copySelector).evaluate((el) => ({ copied: el.classList.contains('is-copied'), text: (el.textContent ?? '').trim() }));
    await page.waitForTimeout(1800);
    const afterCopy = await page.locator(copySelector).evaluate((el) => ({ html: el.innerHTML, copied: el.classList.contains('is-copied'), text: (el.textContent ?? '').trim() }));
    expect(
      '1.6s 内连续点击复制按钮后干净恢复原始内容（不永久卡在已复制）',
      midCopy.copied && midCopy.text.includes('已复制') && !afterCopy.copied && afterCopy.text === '复制 Prompt' && afterCopy.html === originalCopyHtml,
      JSON.stringify({ midCopy, afterCopy: { copied: afterCopy.copied, text: afterCopy.text, htmlMatch: afterCopy.html === originalCopyHtml } }),
    );

    // 关闭恢复
    await page.click('[data-tpl-close]');
    await page.waitForTimeout(250);
    expect('关闭抽屉：URL 回到 /templates 且收起面板', new URL(page.url()).pathname === '/templates' && await page.locator('#tpl-detail-pane').isHidden(), page.url());

    // 浏览器后退
    await page.goBack();
    await page.waitForTimeout(300);
    expect('浏览器后退可恢复详情（popstate）', (await page.locator('#tpl-detail-content [data-detail-id="mono-cover"]').isVisible()) && new URL(page.url()).pathname === '/templates/mono-cover', page.url());

    // 独立 URL 直达 + 视频预览
    await page.goto(`${base}/templates/rain-shot`, { waitUntil: 'networkidle' });
    const directText = await page.locator('#tpl-detail-content').innerText();
    expect('独立 URL /templates/rain-shot 直达并渲染视频详情', directText.includes('雨后街巷的慢推镜头') && (await page.locator('#tpl-detail-content video').count()) === 1);
    expect('直达页无 console error', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // =====================================================================
  group('六、Pro 指南阅读器（TOC / 字体 / 字号 / 复制 / 分享 / 暗黑）');
  // =====================================================================
  {
    const ctx = await browser.newContext({ viewport: DESKTOP });
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write']);
    const page = await ctx.newPage();
    const errors = [];
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${base}/articles/personal-ai-workflow`, { waitUntil: 'networkidle' });

    // 三栏布局
    const layout = await page.evaluate(() => {
      const aside = document.querySelector('aside[aria-label="文章目录"]');
      const article = document.querySelector('main article');
      const prose = document.querySelector('.prose-oil');
      const a = aside?.getBoundingClientRect();
      const b = article?.getBoundingClientRect();
      const p = prose?.getBoundingClientRect();
      return { asideW: Math.round(a?.width ?? 0), asideLeft: Math.round(a?.left ?? 0), articleLeft: Math.round(b?.left ?? 0), articleW: Math.round(b?.width ?? 0), proseW: Math.round(p?.width ?? 0), sticky: aside ? getComputedStyle(aside.firstElementChild).position : '' };
    });
    expect('桌面三栏：左 228px 粘性目录 + 中 780px 正文', layout.asideW === 228 && layout.sticky === 'sticky' && layout.articleW === 780 && layout.proseW <= 780, JSON.stringify(layout));
    await page.screenshot({ path: path.join(SHOTS, 'desktop-guide-reader-top.png'), fullPage: false });

    const tocInfo = await page.evaluate(() => {
      const links = [...document.querySelectorAll('[data-toc="desktop"] .toc-link')];
      const lockedH2 = links.filter((l) => l.dataset.locked === 'true' && l.dataset.level === '2');
      const lockedAny = links.filter((l) => l.dataset.locked === 'true');
      return { total: links.length, locked: lockedH2.map((l) => ({ href: l.getAttribute('href'), text: l.textContent.trim() })), lockedAll: lockedAny.length, lockedAllToPaywall: lockedAny.every((l) => l.getAttribute('href') === '#article-paywall') };
    });
    expect('TOC 显示 4 个锁定 h2 小节且锚点指向 #article-paywall', tocInfo.locked.length === 4 && tocInfo.locked.every((l) => l.href === '#article-paywall' && l.text.includes('🔒')) && tocInfo.lockedAllToPaywall, JSON.stringify(tocInfo.locked.map((l) => l.text)));

    const bodyText = await page.locator('.prose-oil').innerText();
    expect('解锁卡片 #article-paywall 可见', await page.locator('#article-paywall').isVisible());
    expect('锁定小节正文未出现在正文 DOM（防源码泄露）', !bodyText.includes(LOCKED_HEADING) && !bodyText.includes('熔断规则：写给未来的自己') && !bodyText.includes('路由表：什么任务走什么流程'), 'locked heading present=' + bodyText.includes(LOCKED_HEADING));
    expect('免费试读小节正常渲染', bodyText.includes('第二步：给三个 Agent 写清') && bodyText.includes('第一步：把本地知识库做成'));
    const paywallText = await page.locator('#article-paywall').innerText();
    expect('解锁卡片含单篇 / 永久 Pro 说明且无假支付', paywallText.includes('单篇解锁') && paywallText.includes('永久 Pro 买断') && paywallText.includes('未接入任何支付接口') && (await page.locator('#article-paywall button[disabled]').count()) === 1, paywallText.slice(0, 80).replace(/\n/g, ' '));

    // 字体切换
    await page.click('[data-font-set="serif"]');
    const serif = await page.evaluate(() => ({ font: document.getElementById('reader-body').dataset.font, ff: getComputedStyle(document.querySelector('.prose-oil')).fontFamily, pressed: document.querySelector('[data-font-set="serif"]').getAttribute('aria-pressed') }));
    expect('字体切换 → 衬线', serif.font === 'serif' && /Songti|serif/i.test(serif.ff) && serif.pressed === 'true', serif.ff.slice(0, 50));
    await page.click('[data-font-set="sans"]');
    expect('字体切换 → 无衬线', (await page.evaluate(() => document.getElementById('reader-body').dataset.font)) === 'sans');
    await page.click('[data-font-set="serif"]');

    // 字号切换
    const sizeBefore = await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.prose-oil')).fontSize));
    await page.click('[data-size-set="lg"]');
    const sizeLg = await page.evaluate(() => ({ size: document.getElementById('reader-body').dataset.size, px: parseFloat(getComputedStyle(document.querySelector('.prose-oil')).fontSize) }));
    expect('字号切换 → 大（19px）', sizeLg.size === 'lg' && Math.abs(sizeLg.px - 19) < 0.6, `${sizeBefore}px → ${sizeLg.px}px`);
    await page.click('[data-size-set="sm"]');
    const sizeSm = await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.prose-oil')).fontSize));
    expect('字号切换 → 小（15.6px）', sizeSm < sizeBefore, `${sizeBefore}px → ${sizeSm}px`);
    await page.click('[data-size-set="lg"]');

    // 复制 Markdown
    await page.click('[data-copy-md]');
    await waitToast(page, '已复制 Markdown');
    const mdClip = await page.evaluate(() => navigator.clipboard.readText());
    expect('复制 Markdown → Toast 提示', true, '已复制 Markdown 到剪贴板');
    expect('复制的 Markdown 为免费试读部分（不含锁定正文）', mdClip.includes('## 第二步') && !mdClip.includes('熔断规则：写给未来的自己') && !mdClip.includes('<Paywall') && mdClip.includes('以上为免费试读'), `len=${mdClip.length}`);

    // 分享链接
    await page.click('[data-share]');
    await waitToast(page, '分享链接已复制');
    const shareClip = await page.evaluate(() => navigator.clipboard.readText());
    expect('分享链接 → Toast 提示且剪贴板为当前 URL', shareClip === `${base}/articles/personal-ai-workflow`, shareClip);

    // 滚动后目录高亮 + 进度
    await page.evaluate(() => {
      document.getElementById('toast-host').innerHTML = '';
      const el = document.getElementById('article-paywall');
      if (el) window.scrollTo({ top: window.scrollY + el.getBoundingClientRect().top - 132, behavior: 'instant' });
    });
    await page.waitForTimeout(500);
    const progress = await page.evaluate(() => ({ pct: document.getElementById('read-percent')?.textContent, width: document.getElementById('read-progress')?.style.width }));
    expect('滚动到付费墙附近：阅读进度 > 0', Number(progress.pct) > 0 && progress.width !== '0%' && progress.width !== '', JSON.stringify(progress));
    await page.screenshot({ path: path.join(SHOTS, 'desktop-guide-reader-paywall.png'), fullPage: false });

    // 明暗主题切换 + 记忆
    const lightColors = await page.evaluate(() => ({ bg: getComputedStyle(document.body).backgroundColor, ink: getComputedStyle(document.body).color }));
    expect('亮色令牌：底 #FAF8F4 / 墨 #262421', lightColors.bg === 'rgb(250, 248, 244)' && lightColors.ink === 'rgb(38, 36, 33)', JSON.stringify(lightColors));
    await page.click('[data-theme-toggle]');
    await page.waitForTimeout(300);
    const darkColors = await page.evaluate(() => ({ dark: document.documentElement.classList.contains('dark'), bg: getComputedStyle(document.body).backgroundColor, ink: getComputedStyle(document.body).color, stored: localStorage.getItem('oil-theme'), card: getComputedStyle(document.querySelector('.card')).backgroundColor }));
    expect('主题切换 → 暗黑（#171614 底 / #F2EFE9 字 / #211F1C 卡片）', darkColors.dark && darkColors.bg === 'rgb(23, 22, 20)' && darkColors.ink === 'rgb(242, 239, 233)' && darkColors.stored === 'dark', JSON.stringify(darkColors));
    expect('暗黑卡片色 #211F1C', darkColors.card === 'rgb(33, 31, 28)', darkColors.card);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(SHOTS, 'desktop-guide-reader-dark.png'), fullPage: true });

    // 刷新后保持暗黑 + 字体/字号偏好
    await page.reload({ waitUntil: 'networkidle' });
    const afterReload = await page.evaluate(() => ({ dark: document.documentElement.classList.contains('dark'), font: document.getElementById('reader-body').dataset.font, size: document.getElementById('reader-body').dataset.size }));
    expect('刷新后保持暗黑 + 衬线 + 大字号（localStorage 记忆）', afterReload.dark && afterReload.font === 'serif' && afterReload.size === 'lg', JSON.stringify(afterReload));

    // 暗黑模式下的统一色板抽检（首页）
    await page.goto(`${base}/`, { waitUntil: 'networkidle' });
    const homeDark = await page.evaluate(() => {
      const sample = document.querySelector('.card, [data-paper-card]');
      return {
        dark: document.documentElement.classList.contains('dark'),
        bg: getComputedStyle(document.body).backgroundColor,
        card: sample ? getComputedStyle(sample).backgroundColor : '',
        line: sample ? getComputedStyle(sample).borderTopColor : '',
      };
    });
    expect('暗黑模式跨页统一（首页底色/纸框/边框 #33302B）', homeDark.dark && homeDark.bg === 'rgb(23, 22, 20)' && homeDark.card === 'rgb(33, 31, 28)' && homeDark.line === 'rgb(51, 48, 43)', JSON.stringify(homeDark));
    await page.screenshot({ path: path.join(SHOTS, 'desktop-home-dark.png'), fullPage: true });

    // 切回亮色
    await page.click('[data-theme-toggle]');
    await page.waitForTimeout(200);
    expect('切回亮色并写入 localStorage', (await page.evaluate(() => !document.documentElement.classList.contains('dark') && localStorage.getItem('oil-theme') === 'light')));
    expect('阅读器流程无 console error', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // =====================================================================
  group('七、移动端交互（390×844）');
  // =====================================================================
  {
    const ctx = await browser.newContext({ viewport: MOBILE, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write']);
    const page = await ctx.newPage();
    const errors = [];
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    page.on('pageerror', (e) => errors.push(e.message));

    // 首页：移动端折叠菜单
    await page.goto(`${base}/`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(SHOTS, 'mobile-home-top.png'), fullPage: false });
    expect('移动端：桌面导航隐藏、汉堡按钮可见', !(await page.locator('nav[aria-label="主导航"]').isVisible()) && (await page.locator('#mobile-menu-toggle').isVisible()));
    await page.click('#mobile-menu-toggle');
    await page.waitForTimeout(200);
    expect('移动端折叠菜单展开并含 5 个入口', (await page.locator('#mobile-menu').isVisible()) && (await page.locator('#mobile-menu nav a').count()) >= 5);
    await page.screenshot({ path: path.join(SHOTS, 'mobile-home-menu.png'), fullPage: false });
    await page.click('#mobile-menu a[href="/articles"]');
    await page.waitForLoadState('networkidle');
    expect('移动端菜单可跳转到 /articles', new URL(page.url()).pathname === '/articles', page.url());

    // 移动端搜索按钮
    await page.click('[data-search-open]');
    await page.waitForSelector('#search-modal:not(.hidden)');
    await page.fill('#search-input', '工作流');
    await page.waitForSelector('#search-results .search-result', { timeout: 6000 });
    expect('移动端搜索弹窗可用', (await page.locator('#search-results .search-result').count()) >= 1);
    await page.screenshot({ path: path.join(SHOTS, 'mobile-search.png'), fullPage: false });
    await page.keyboard.press('Escape');

    // 移动端 Pro 指南：折叠目录 + 锁定项 + 字体字号
    await page.goto(`${base}/articles/personal-ai-workflow`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(SHOTS, 'mobile-guide-reader-top.png'), fullPage: false });
    expect('移动端：左侧粘性目录隐藏、折叠目录可见', !(await page.locator('aside[aria-label="文章目录"]').isVisible()) && (await page.locator('details.toc-mobile').isVisible()));
    await page.click('details.toc-mobile summary');
    await page.waitForTimeout(250);
    const mobileLocked = await page.locator('details.toc-mobile .toc-link[data-locked="true"][data-level="2"]').count();
    expect('移动端折叠目录含 4 个 🔒 锁定小节', mobileLocked === 4, `locked=${mobileLocked}`);
    await page.screenshot({ path: path.join(SHOTS, 'mobile-guide-reader-toc.png'), fullPage: false });
    await page.locator('details.toc-mobile .toc-link[data-locked="true"][data-level="2"]').first().click();
    await page.waitForTimeout(1800);
    const paywallInView = await page.evaluate(() => {
      const r = document.getElementById('article-paywall')?.getBoundingClientRect();
      return !!r && r.top < window.innerHeight && r.bottom > 0;
    });
    expect('点击 🔒 小节滚动到 #article-paywall 解锁卡片', paywallInView);
    await page.waitForTimeout(900);
    const paywallTop = await page.evaluate(() => {
      const r = document.getElementById('article-paywall')?.getBoundingClientRect();
      const bar = document.querySelector('.reader-toolbar')?.getBoundingClientRect();
      return { top: Math.round(r?.top ?? -1), toolbarBottom: Math.round(bar?.bottom ?? -1), tocOpen: document.querySelector('details.toc-mobile')?.hasAttribute('open') ?? null };
    });
    expect('移动端跳转后解锁卡片完整露出（不被吸顶工具栏遮挡）且目录已收起', paywallTop.top >= paywallTop.toolbarBottom - 2 && paywallTop.tocOpen === false, JSON.stringify(paywallTop));
    await page.screenshot({ path: path.join(SHOTS, 'mobile-guide-reader-paywall.png'), fullPage: false });
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await page.click('[data-font-set="serif"]');
    await page.click('[data-size-set="lg"]');
    expect('移动端阅读器字体/字号切换有效', (await page.evaluate(() => document.getElementById('reader-body').dataset.font === 'serif' && document.getElementById('reader-body').dataset.size === 'lg')));

    // 移动端模板：全屏详情 + 返回列表
    await page.goto(`${base}/templates`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(SHOTS, 'mobile-templates-top.png'), fullPage: false });
    await page.click('.tpl-card[data-template-id="mono-cover"]');
    await page.waitForTimeout(400);
    const paneBox = await page.locator('#tpl-detail-pane').boundingBox();
    const paneState = await page.evaluate(() => ({ open: document.getElementById('tpl-detail-pane').classList.contains('is-open'), bodyLocked: document.body.classList.contains('tpl-open'), position: getComputedStyle(document.getElementById('tpl-detail-pane')).position }));
    expect('移动端点击模板 → 全屏详情抽屉 + URL 同步', paneState.open && paneState.bodyLocked && paneState.position === 'fixed' && paneBox && Math.round(paneBox.x) === 0 && Math.round(paneBox.y) === 0 && Math.round(paneBox.width) === 390 && new URL(page.url()).pathname === '/templates/mono-cover', JSON.stringify({ paneBox, paneState, url: page.url() }));
    expect('移动端详情内可看到复制 Prompt 按钮', await page.locator('#tpl-detail-content [data-copy-prompt]').isVisible());
    const mobileOpenFocus = await page.evaluate(() => ({
      focusOnClose: document.activeElement?.hasAttribute('data-tpl-close') ?? false,
      listInert: document.getElementById('tpl-list-pane')?.hasAttribute('inert') ?? false,
      listAriaHidden: document.getElementById('tpl-list-pane')?.getAttribute('aria-hidden') === 'true',
    }));
    expect('移动端打开详情聚焦返回按钮并限制背景交互（inert + aria-hidden）', mobileOpenFocus.focusOnClose && mobileOpenFocus.listInert && mobileOpenFocus.listAriaHidden, JSON.stringify(mobileOpenFocus));
    await page.screenshot({ path: path.join(SHOTS, 'mobile-templates-detail-open.png'), fullPage: false });
    await page.click('[data-tpl-close]');
    await page.waitForTimeout(350);
    const backState = await page.evaluate(() => ({
      open: document.getElementById('tpl-detail-pane').classList.contains('is-open'),
      bodyLocked: document.body.classList.contains('tpl-open'),
      listInert: document.getElementById('tpl-list-pane')?.hasAttribute('inert') ?? false,
      listAriaHidden: document.getElementById('tpl-list-pane')?.hasAttribute('aria-hidden') ?? false,
      focusOnCard: document.activeElement?.getAttribute('data-template-id') === 'mono-cover',
    }));
    expect('移动端「← 返回列表」关闭全屏详情并恢复列表', !backState.open && !backState.bodyLocked && new URL(page.url()).pathname === '/templates' && (await page.locator('.tpl-card[data-template-id="mono-cover"]').isVisible()), JSON.stringify(backState));
    expect('移动端关闭详情后解除背景 inert 并把焦点还给触发卡片', !backState.listInert && !backState.listAriaHidden && backState.focusOnCard, JSON.stringify(backState));

    // 移动端生活灯箱
    await page.goto(`${base}/life`, { waitUntil: 'networkidle' });
    await page.locator('.life-entry#after-the-rain [data-lightbox]').first().click();
    await page.waitForTimeout(300);
    const lb = await page.evaluate(() => ({ visible: !document.getElementById('lightbox').classList.contains('hidden'), src: document.getElementById('lightbox-img')?.getAttribute('src'), overflow: document.body.style.overflow }));
    expect('生活页点击单图 → 灯箱放大', lb.visible && lb.src === '/images/rain.jpg' && lb.overflow === 'hidden', JSON.stringify(lb));
    await page.screenshot({ path: path.join(SHOTS, 'mobile-life-lightbox.png'), fullPage: false });
    const lbCloseHit = await page.evaluate(() => {
      const btn = document.querySelector('#lightbox button[data-lb-close]');
      if (!btn) return null;
      const r = btn.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const hit = document.elementFromPoint(cx, cy);
      const header = document.querySelector('.site-header');
      const hr = header?.getBoundingClientRect();
      return {
        x: Math.round(cx),
        y: Math.round(cy),
        width: Math.round(r.width),
        height: Math.round(r.height),
        hitIsCloseBtn: hit === btn || btn.contains(hit),
        hitTag: hit ? `${hit.tagName.toLowerCase()}${hit.className ? '.' + String(hit.className).trim().replace(/\s+/g, '.') : ''}` : '',
        overlapsHeader: !!hr && cx >= hr.left && cx <= hr.right && cy >= hr.top && cy <= hr.bottom,
      };
    });
    expect(
      '生活灯箱右上角关闭按钮不被顶栏 Header 遮挡（elementFromPoint 命中关闭按钮）',
      !!lbCloseHit && lbCloseHit.width > 0 && lbCloseHit.height > 0 && lbCloseHit.hitIsCloseBtn,
      JSON.stringify(lbCloseHit),
    );
    await page.locator('#lightbox button[data-lb-close]').click();
    await page.waitForFunction(() => document.getElementById('lightbox')?.classList.contains('hidden'), undefined, { timeout: 4000 });
    expect('真实点击灯箱右上角关闭按钮 → 关闭灯箱并恢复滚动', await page.evaluate(() => document.getElementById('lightbox').classList.contains('hidden') && document.body.style.overflow === ''), JSON.stringify(lbCloseHit));
    await page.locator('.life-entry#after-the-rain [data-lightbox]').first().click();
    await page.waitForTimeout(200);
    // 点击灯箱空白背景区域关闭
    await page.locator('#lightbox .overlay').click({ position: { x: 8, y: 8 } });
    await page.waitForFunction(() => document.getElementById('lightbox')?.classList.contains('hidden'), undefined, { timeout: 4000 });
    expect('点击灯箱空白背景区域 → 关闭灯箱并恢复滚动', await page.evaluate(() => document.getElementById('lightbox').classList.contains('hidden') && document.body.style.overflow === ''));
    await page.locator('.life-entry#after-the-rain [data-lightbox]').first().click();
    await page.waitForTimeout(200);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    expect('Esc 关闭灯箱', await page.locator('#lightbox').evaluate((el) => el.classList.contains('hidden')));

    // 多图网格 + 灯箱前后切换
    const multi = await page.locator('#rebuild-home .life-grid[data-count="2"] [data-lightbox]').count();
    expect('多图网格（2 张）正常渲染', multi === 2, `count=${multi}`);
    await page.locator('#rebuild-home [data-lightbox]').first().click();
    await page.waitForTimeout(200);
    const counter1 = await page.locator('#lightbox-counter').textContent();
    await page.evaluate(() => document.querySelector('#lightbox [data-lb-next]')?.click());
    await page.waitForTimeout(200);
    const counter2 = await page.locator('#lightbox-counter').textContent();
    expect('多图灯箱可切换（1 / 2 → 2 / 2）', (counter1 ?? '').trim() === '1 / 2' && (counter2 ?? '').trim() === '2 / 2', `${counter1} → ${counter2}`);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => document.getElementById('lightbox')?.classList.contains('hidden'), undefined, { timeout: 4000 });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(200);

    // 移动端暗黑
    await page.click('[data-theme-toggle]');
    await page.waitForTimeout(350);
    expect('移动端主题切换 → 暗黑', await page.evaluate(() => document.documentElement.classList.contains('dark') && getComputedStyle(document.body).backgroundColor === 'rgb(23, 22, 20)'));
    await page.screenshot({ path: path.join(SHOTS, 'mobile-home-dark.png'), fullPage: true });
    await page.click('[data-theme-toggle]');

    // 移动端关于页
    await page.goto(`${base}/about`, { waitUntil: 'networkidle' });
    const about = await page.evaluate(() => ({
      portrait: (() => { const r = document.querySelector('section[aria-label="作者简介"] img')?.getBoundingClientRect(); return r ? { w: Math.round(r.width), h: Math.round(r.height) } : null; })(),
      projects: document.querySelectorAll('#projects article').length,
      toolGroups: document.querySelectorAll('#tools section[aria-label]').length,
      hasNow: !!document.getElementById('now'),
      contact: !!document.getElementById('contact'),
    }));
    expect('关于页：自然比例肖像 + Now + 3 组工具 + 3 个项目 + 联系', about.projects === 3 && about.toolGroups === 3 && about.hasNow && about.contact && about.portrait && Math.abs(about.portrait.w / about.portrait.h - 1100 / 733) < 0.03, JSON.stringify(about));

    expect('移动端交互流程无 console error', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // =====================================================================
  group('八、文章列表筛选 / 主题聚合 / 生活 / 关于 / 404');
  // =====================================================================
  {
    const ctx = await browser.newContext({ viewport: DESKTOP });
    const page = await ctx.newPage();
    await page.goto(`${base}/articles`, { waitUntil: 'networkidle' });
    const cardCount = () => page.locator('.article-card:not(.hidden)').count();
    expect('文章列表：4 篇已发布（草稿不出现）', (await cardCount()) === 4, `count=${await cardCount()}`);
    await page.click('[data-filter-kind="guide"]');
    expect('切换「实战指南」→ 2 篇', (await cardCount()) === 2 && new URL(page.url()).searchParams.get('kind') === 'guide', `count=${await cardCount()} url=${page.url()}`);
    await page.click('[data-filter-kind="note"]');
    expect('切换「思考沉淀」→ 2 篇', (await cardCount()) === 2, `count=${await cardCount()}`);
    await page.click('[data-filter-topic="儿童教育"]');
    expect('再按主题「儿童教育」→ 1 篇（费曼学习法）', (await cardCount()) === 1 && (await page.locator('.article-card:not(.hidden)').getAttribute('data-slug')) === 'feynman-for-kids', `count=${await cardCount()}`);
    await page.click('[data-filter-kind="guide"]');
    expect('无匹配组合时展示空状态', await page.locator('#article-empty').isVisible());
    await page.click('#article-reset');
    expect('重置筛选 → 4 篇', (await cardCount()) === 4);
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await page.waitForTimeout(200);
    await page.screenshot({ path: path.join(SHOTS, 'desktop-articles-top.png'), fullPage: false });

    // 主题聚合
    await page.goto(`${base}/topics/ai-agent`, { waitUntil: 'networkidle' });
    const topicText = await page.locator('main').innerText();
    expect('主题 /topics/ai-agent 聚合 Pro 指南 + 工程交接模板', topicText.includes('从 0 到 1 搭建个人 AI 工作流') && topicText.includes('把零散记录变成工程交接') && topicText.includes('AI 模板'));
    await page.goto(`${base}/topics/prompt`, { waitUntil: 'networkidle' });
    const promptTopicText = await page.locator('main').innerText();
    expect('主题 /topics/prompt 聚合 2 条「Prompt 与创作」模板', ['黑白纪实文章封面', '午后书桌的胶片静物'].every((t) => promptTopicText.includes(t)) && promptTopicText.includes('AI 模板 2'));
    await page.goto(`${base}/topics/table-tennis`, { waitUntil: 'networkidle' });
    expect('主题 /topics/table-tennis 聚合乒乓球思考', (await page.locator('main').innerText()).includes('业余乒乓球进阶笔记'));
    await page.goto(`${base}/topics/kids-education`, { waitUntil: 'networkidle' });
    expect('主题 /topics/kids-education 聚合儿童教育思考', (await page.locator('main').innerText()).includes('从费曼学习法看儿童启蒙'));
    await page.goto(`${base}/topics`, { waitUntil: 'networkidle' });
    const topicCards = await page.locator('main article.card').count();
    expect('/topics 按已发布内容动态列出 7 个主题（含「生活随拍」）', topicCards === 7, `cards=${topicCards}`);

    // 生活
    await page.goto(`${base}/life`, { waitUntil: 'networkidle' });
    const lifeEntries = await page.locator('.life-entry').evaluateAll((els) => els.map((e) => e.id));
    expect('生活页 3 条倒序：雨停 → 书桌 → 首页', lifeEntries.join(',') === 'after-the-rain,afternoon-desk,rebuild-home', lifeEntries.join(','));
    expect('生活页含视频短片与多图网格', (await page.locator('.life-entry video').count()) === 1 && (await page.locator('.life-grid[data-count="2"]').count()) === 1);

    // 关于
    await page.goto(`${base}/about`, { waitUntil: 'networkidle' });
    const aboutText = await page.locator('main').innerText();
    expect('关于页含 Now / 工具与 AI 模型 / 实践项目 / 联系', aboutText.includes('我现在在做什么') && aboutText.includes('我在用的工具与 AI 模型') && aboutText.includes('我的实践项目') && aboutText.includes('找到我'));
    expect('关于页项目锚点 #ai-agent / #knowledge-system / #loonge-home 存在', (await page.locator('#projects #ai-agent').count()) === 1 && (await page.locator('#projects #knowledge-system').count()) === 1 && (await page.locator('#projects #loonge-home').count()) === 1);

    // 404
    const resp404 = await page.goto(`${base}/this-page-does-not-exist`, { waitUntil: 'load' });
    expect('未知路径返回 404 且渲染暖纸风 404 页', resp404?.status() === 404 && (await page.locator('main').innerText()).includes('这一页被翻到别处去了'));

    // RSS / Sitemap 可访问
    const rssResp = await fetch(`${base}/rss.xml`);
    const rssText = await rssResp.text();
    expect('GET /rss.xml 返回 RSS 且含 7 条已发布内容', rssResp.status === 200 && rssText.includes('<rss') && (rssText.match(/<item>/g) ?? []).length === 7 && rssText.includes('从费曼学习法看儿童启蒙') && !rssText.includes('草稿哨兵'), `items=${(rssText.match(/<item>/g) ?? []).length}`);
    const smResp = await fetch(`${base}/sitemap-index.xml`);
    expect('GET /sitemap-index.xml 可达', smResp.status === 200 && (await smResp.text()).includes('sitemap-0.xml'));
    await ctx.close();
  }

  // =====================================================================
  group('九、v4 暖纸方格底纹 × 可折叠左侧快切栏 × 纳瓦尔四维');
  // =====================================================================
  {
    const ctx = await browser.newContext({ viewport: DESKTOP });
    const page = await ctx.newPage();
    const errors = [];
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${base}/`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(SHOTS, 'v4-desktop-home.png'), fullPage: false });

    // 1) 暖纸方格底纹 + 顶部暖金光晕
    const bgLayer = await page.evaluate(() => {
      const el = document.querySelector('[data-paper-bg]');
      const main = document.getElementById('main');
      if (!el || !main) return null;
      const cs = getComputedStyle(el);
      const ms = getComputedStyle(main);
      return {
        position: cs.position,
        pointerEvents: cs.pointerEvents,
        zIndex: cs.zIndex,
        bgColor: cs.backgroundColor,
        bgImage: cs.backgroundImage,
        bgSize: cs.backgroundSize,
        mainZ: ms.zIndex,
        mainPos: ms.position,
      };
    });
    expect(
      '暖纸网格层：全屏固定、pointer-events:none、z-index 0；main 保持 relative 且不设 z-index（不建立层叠上下文）',
      !!bgLayer && bgLayer.position === 'fixed' && bgLayer.pointerEvents === 'none' && bgLayer.zIndex === '0' && bgLayer.mainZ === 'auto' && bgLayer.mainPos === 'relative',
      JSON.stringify(bgLayer),
    );
    expect(
      '亮色底纹配方：#faf8f4 底 + 32px×32px 暖墨细方格 rgba(38,36,33,0.032) + 顶部暖金光晕 rgba(242,196,90,0.11)',
      !!bgLayer &&
        bgLayer.bgColor === 'rgb(250, 248, 244)' &&
        /radial-gradient/.test(bgLayer.bgImage) &&
        /rgba\(242,\s*196,\s*90,\s*0\.11\)/.test(bgLayer.bgImage) &&
        /rgba\(38,\s*36,\s*33,\s*0\.032?\)/.test(bgLayer.bgImage) &&
        (bgLayer.bgImage.match(/linear-gradient/g) ?? []).length === 2 &&
        /32px 32px/.test(bgLayer.bgSize),
      `${bgLayer?.bgColor} | ${bgLayer?.bgSize} | ${String(bgLayer?.bgImage).slice(0, 220)}`,
    );

    // 2) 左侧可折叠快切栏：默认展开 196px
    const railState = await page.evaluate(() => {
      const rail = document.querySelector('.topic-rail');
      const layout = document.querySelector('[data-topic-layout]');
      const body = document.getElementById('topic-layout-body');
      const toggle = document.querySelector('[data-rail-toggle]');
      if (!rail || !layout || !body || !toggle) return null;
      const cols = getComputedStyle(layout).gridTemplateColumns.split(' ').map((v) => Math.round(parseFloat(v)));
      return {
        railWidth: Math.round(rail.getBoundingClientRect().width),
        cols,
        bodyWidth: Math.round(body.getBoundingClientRect().width),
        toggleText: (toggle.textContent ?? '').trim(),
        toggleVisible: toggle.getBoundingClientRect().width > 0 && toggle.getBoundingClientRect().height > 0,
        ariaExpanded: toggle.getAttribute('aria-expanded'),
        rootRail: document.documentElement.dataset.rail ?? '',
      };
    });
    expect(
      '左侧快切栏默认展开 196px（贴左轨，底部 ◧ 折叠按钮可见）',
      !!railState && railState.railWidth === 196 && railState.cols[0] === 196 && railState.cols[1] > 600 && railState.toggleText === '◧' && railState.toggleVisible && railState.ariaExpanded === 'true',
      JSON.stringify(railState),
    );

    // 3) 纳瓦尔四维：图标 / 名称 / 条数 / 子主题
    const railDims = await page.evaluate(() =>
      [...document.querySelectorAll('.topic-rail .rail-dim')].map((li) => {
        const link = li.querySelector('.rail-dim-link');
        const icon = li.querySelector('.rail-dim-link .rail-icon svg');
        const ir = icon?.getBoundingClientRect();
        return {
          key: li.dataset.dim,
          label: link?.querySelector('.rail-label')?.textContent?.trim() ?? '',
          count: Number(link?.querySelector('.rail-count')?.textContent ?? NaN),
          iconW: Math.round(ir?.width ?? 0),
          iconH: Math.round(ir?.height ?? 0),
          iconStroke: icon ? getComputedStyle(icon).stroke : '',
          subs: [...li.querySelectorAll('.rail-subs a[data-topic]')].map((a) => ({ slug: a.dataset.topic, href: a.getAttribute('href'), label: a.querySelector('.rail-sub-label')?.textContent?.trim() ?? '', count: Number(a.querySelector('.rail-sub-count')?.textContent ?? NaN) })),
        };
      }),
    );
    expect(
      '纳瓦尔四维分组：杠杆 / 财富 / 健康 / 关系 + 16px 线性 SVG 图标 + 条数与已发布内容一致',
      railDims.length === 4 &&
        railDims.map((d) => d.label).join(',') === '杠杆,财富,健康,关系' &&
        railDims.every((d) => d.key === ['leverage', 'wealth', 'health', 'relation'][railDims.indexOf(d)]) &&
        railDims.every((d) => d.count === expectedSite.dimCounts[d.key]) &&
        railDims.every((d) => d.iconW === 16 && d.iconH === 16) &&
        railDims.every((d) => d.iconStroke !== 'none' && d.iconStroke !== ''),
      JSON.stringify(railDims.map((d) => ({ key: d.key, label: d.label, count: d.count, icon: `${d.iconW}x${d.iconH}` }))) + ` expected=${JSON.stringify(expectedSite.dimCounts)}`,
    );
    const subLinks = railDims.flatMap((d) => d.subs);
    const expectedSlugs = { 'AI 与 Agent 工程': 'ai-agent', 'Prompt 与创作': 'prompt', '项目灵感': 'projects', '儿童教育': 'kids-education', '乒乓球与运动': 'table-tennis', '个人知识系统': 'knowledge-system', '生活随拍': 'life-notes' };
    expect(
      '快切栏子主题按四维归组并保留全部 7 个 /topics/<slug>/ 直达路由（条数动态）',
      subLinks.length === expectedSite.topics.length &&
        subLinks.length === 7 &&
        subLinks.every((s) => s.href === `/topics/${expectedSlugs[s.label]}` && s.slug === expectedSlugs[s.label] && s.count > 0) &&
        railDims.find((d) => d.key === 'leverage').subs.map((s) => s.label).join(',') === 'AI 与 Agent 工程,Prompt 与创作,个人知识系统' &&
        railDims.find((d) => d.key === 'wealth').subs.map((s) => s.label).join(',') === '项目灵感' &&
        railDims.find((d) => d.key === 'health').subs.map((s) => s.label).join(',') === '乒乓球与运动' &&
        railDims.find((d) => d.key === 'relation').subs.map((s) => s.label).join(',') === '儿童教育,生活随拍',
      subLinks.map((s) => `${s.label}→${s.href}(${s.count})`).join(' | '),
    );

    // 4) 折叠成 56px 窄图标格
    await page.click('[data-rail-toggle]');
    await page.waitForTimeout(420);
    const collapsed = await page.evaluate(() => {
      const rail = document.querySelector('.topic-rail');
      const layout = document.querySelector('[data-topic-layout]');
      const body = document.getElementById('topic-layout-body');
      const toggle = document.querySelector('[data-rail-toggle]');
      const squares = [...document.querySelectorAll('.topic-rail .rail-nav > .rail-item, .topic-rail .rail-dim > .rail-item')].map((a) => {
        const r = a.getBoundingClientRect();
        return { w: Math.round(r.width), h: Math.round(r.height), filter: a.dataset.railFilter };
      });
      const labels = [...document.querySelectorAll('.topic-rail .rail-item .rail-label')].map((l) => ({ display: getComputedStyle(l).display, text: (l.textContent ?? '').trim() }));
      const tips = [...document.querySelectorAll('.topic-rail .rail-tip')];
      const subsVisible = [...document.querySelectorAll('.topic-rail .rail-subs')].some((s) => getComputedStyle(s).display !== 'none');
      return {
        railWidth: Math.round(rail.getBoundingClientRect().width),
        cols: getComputedStyle(layout).gridTemplateColumns.split(' ').map((v) => Math.round(parseFloat(v))),
        bodyWidth: Math.round(body.getBoundingClientRect().width),
        stored: localStorage.getItem('oil-rail'),
        rootRail: document.documentElement.dataset.rail ?? '',
        ariaExpanded: toggle.getAttribute('aria-expanded'),
        squares,
        labelsHidden: labels.every((l) => l.display === 'none'),
        labelCount: labels.length,
        tipCount: tips.length,
        subsVisible,
        railScrollW: rail.scrollWidth,
        railClientW: rail.clientWidth,
      };
    });
    expect(
      '点 ◧ 折叠：左栏瞬间收为 56px 窄图标格，主内容区加宽 >100px，状态写入 localStorage',
      collapsed.railWidth === 56 && collapsed.cols[0] === 56 && collapsed.bodyWidth > railState.bodyWidth + 100 && collapsed.stored === 'collapsed' && collapsed.rootRail === 'collapsed' && collapsed.ariaExpanded === 'false',
      JSON.stringify({ railWidth: collapsed.railWidth, cols: collapsed.cols, bodyBefore: railState.bodyWidth, bodyAfter: collapsed.bodyWidth, stored: collapsed.stored }),
    );
    expect(
      '折叠态只显示「全部 + 杠杆 / 财富 / 健康 / 关系」5 个方正图标格（40×40），文字与子主题收起',
      collapsed.squares.length === 5 && collapsed.squares.every((s) => s.w === 40 && s.h === 40) && collapsed.squares.map((s) => s.filter).join(',') === 'all,leverage,wealth,health,relation' && collapsed.labelsHidden && collapsed.labelCount === 5 && collapsed.tipCount === 5 && !collapsed.subsVisible,
      JSON.stringify(collapsed.squares) + ` labels=${JSON.stringify(collapsed.labelsHidden)} tips=${collapsed.tipCount}`,
    );
    await page.hover('.topic-rail .rail-dim[data-dim="leverage"] .rail-dim-link');
    await page.waitForTimeout(260);
    const tip = await page.evaluate(() => {
      const link = document.querySelector('.topic-rail .rail-dim[data-dim="leverage"] .rail-dim-link');
      const el = link?.querySelector('.rail-tip');
      if (!el) return null;
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      const lr = link.getBoundingClientRect();
      return { opacity: cs.opacity, text: (el.textContent ?? '').trim(), toRight: r.left >= lr.right, visible: r.width > 0 && r.height > 0 };
    });
    expect('折叠态 hover 图标格显示向右弹出的简洁 Tooltip', !!tip && tip.opacity === '1' && tip.text.includes('杠杆') && tip.toRight && tip.visible, JSON.stringify(tip));

    // 5) 刷新后保持折叠（无闪烁）
    await page.reload({ waitUntil: 'domcontentloaded' });
    const early = await page.evaluate(() => ({ rail: document.documentElement.dataset.rail ?? '', stored: localStorage.getItem('oil-rail') }));
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(300);
    const afterReload = await page.evaluate(() => ({
      railWidth: Math.round(document.querySelector('.topic-rail').getBoundingClientRect().width),
      ariaExpanded: document.querySelector('[data-rail-toggle]').getAttribute('aria-expanded'),
    }));
    await page.screenshot({ path: path.join(SHOTS, 'v4-desktop-home-collapsed.png'), fullPage: false });
    expect(
      '刷新后保持 56px 折叠态（head 内联脚本在首屏前恢复 data-rail，无闪烁）',
      early.rail === 'collapsed' && early.stored === 'collapsed' && afterReload.railWidth === 56 && afterReload.ariaExpanded === 'false',
      JSON.stringify({ early, afterReload }),
    );

    // 6) 再点 ◧ 恢复展开态
    await page.click('[data-rail-toggle]');
    await page.waitForTimeout(420);
    const expandedAgain = await page.evaluate(() => ({
      railWidth: Math.round(document.querySelector('.topic-rail').getBoundingClientRect().width),
      ariaExpanded: document.querySelector('[data-rail-toggle]').getAttribute('aria-expanded'),
      stored: localStorage.getItem('oil-rail'),
      rootRail: document.documentElement.dataset.rail ?? '',
    }));
    expect('再点 ◧ 恢复 196px 展开态并记忆为 expanded', expandedAgain.railWidth === 196 && expandedAgain.ariaExpanded === 'true' && expandedAgain.stored === 'expanded' && expandedAgain.rootRail === 'expanded', JSON.stringify(expandedAgain));

    // 7) 首页点左侧「杠杆」→ 实时筛选时间线
    await page.click('.topic-rail .rail-dim[data-dim="leverage"] .rail-dim-link');
    await page.waitForTimeout(320);
    const filterLeverage = await page.evaluate(() => {
      const items = [...document.querySelectorAll('.timeline-item')];
      const visible = items.filter((i) => getComputedStyle(i).display !== 'none');
      const months = [...document.querySelectorAll('[data-month]')];
      const visibleMonths = months.filter((m) => getComputedStyle(m).display !== 'none');
      const bar = document.querySelector('[data-timeline-filter]');
      return {
        search: location.search,
        path: location.pathname,
        visible: visible.length,
        hidden: items.length - visible.length,
        allMatch: visible.every((i) => (i.dataset.dims || '').split(/\s+/).includes('leverage')),
        visibleMonths: visibleMonths.length,
        monthCountSum: visibleMonths.reduce((sum, m) => sum + Number((m.querySelector('[data-month-count]')?.textContent ?? '0').trim().split(/\s+/)[0]), 0),
        barHidden: bar?.hidden ?? true,
        barText: (bar?.textContent ?? '').replace(/\s+/g, ' ').trim(),
        railActive: [...document.querySelectorAll('.topic-rail [data-rail-filter].is-active')].map((e) => e.dataset.railFilter),
        cellActive: [...document.querySelectorAll('[data-dim-cell].is-active')].map((e) => e.dataset.dimCell),
        activeMonthCountsMatch: visibleMonths.every((m) => Number((m.querySelector('[data-month-count]')?.textContent ?? '0').trim().split(/\s+/)[0]) === m.querySelectorAll('.timeline-item:not(.is-dim-hidden)').length),
      };
    });
    expect(
      `首页点左侧「杠杆」→ 无刷新即时筛选时间线（${expectedSite.dimCounts.leverage}/${expectedSite.timelineTotal} 条，月份标题与计数同步）`,
      filterLeverage.path === '/' &&
        filterLeverage.search === '?dim=leverage' &&
        filterLeverage.visible === expectedSite.dimCounts.leverage &&
        filterLeverage.hidden === expectedSite.timelineTotal - expectedSite.dimCounts.leverage &&
        filterLeverage.allMatch &&
        !filterLeverage.barHidden &&
        filterLeverage.barText.includes('杠杆') &&
        filterLeverage.barText.includes('显示全部') &&
        filterLeverage.railActive.join(',') === 'leverage' &&
        filterLeverage.cellActive.join(',') === 'leverage' &&
        filterLeverage.visibleMonths > 0 &&
        filterLeverage.monthCountSum === filterLeverage.visible &&
        filterLeverage.activeMonthCountsMatch,
      JSON.stringify(filterLeverage),
    );

    // 8) 「显示全部」快捷复位
    await page.click('[data-timeline-filter] [data-filter-reset]');
    await page.waitForTimeout(300);
    const afterReset = await page.evaluate(() => {
      const items = [...document.querySelectorAll('.timeline-item')];
      return {
        search: location.search,
        visible: items.filter((i) => getComputedStyle(i).display !== 'none').length,
        monthsVisible: [...document.querySelectorAll('[data-month]')].filter((m) => getComputedStyle(m).display !== 'none').length,
        totalMonths: document.querySelectorAll('[data-month]').length,
        barHidden: document.querySelector('[data-timeline-filter]')?.hidden ?? false,
        railActive: [...document.querySelectorAll('.topic-rail [data-rail-filter].is-active')].map((e) => e.dataset.railFilter).join(','),
        cellActive: document.querySelectorAll('[data-dim-cell].is-active').length,
      };
    });
    expect(
      '点「显示全部」复位：时间线全部恢复、月份计数还原、URL 去掉 ?dim、高亮回到全部内容',
      afterReset.search === '' && afterReset.visible === expectedSite.timelineTotal && afterReset.monthsVisible === afterReset.totalMonths && afterReset.barHidden && afterReset.railActive === 'all' && afterReset.cellActive === 0,
      JSON.stringify(afterReset),
    );

    // 9) 点首屏四维定位栏「健康」→ 同样实时筛选并双向高亮
    await page.click('[data-dim-cell="health"]');
    await page.waitForTimeout(300);
    const filterHealth = await page.evaluate(() => {
      const visible = [...document.querySelectorAll('.timeline-item')].filter((i) => getComputedStyle(i).display !== 'none');
      return {
        search: location.search,
        visible: visible.length,
        allMatch: visible.every((i) => (i.dataset.dims || '').split(/\s+/).includes('health')),
        railActive: [...document.querySelectorAll('.topic-rail [data-rail-filter].is-active')].map((e) => e.dataset.railFilter).join(','),
        cellActive: [...document.querySelectorAll('[data-dim-cell].is-active')].map((e) => e.dataset.dimCell).join(','),
        barHidden: document.querySelector('[data-timeline-filter]')?.hidden ?? true,
      };
    });
    expect(
      `首页点四维定位栏「健康」→ 时间线只看乒乓球与运动（${expectedSite.dimCounts.health} 条），侧栏同步高亮`,
      filterHealth.search === '?dim=health' && filterHealth.visible === expectedSite.dimCounts.health && filterHealth.allMatch && filterHealth.railActive === 'health' && filterHealth.cellActive === 'health' && !filterHealth.barHidden,
      JSON.stringify(filterHealth),
    );

    // 10) 可分享的维度入口：直接打开 /?dim=relation
    await page.goto(`${base}/?dim=relation`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(300);
    const deepLink = await page.evaluate(() => {
      const visible = [...document.querySelectorAll('.timeline-item')].filter((i) => getComputedStyle(i).display !== 'none');
      return {
        visible: visible.length,
        allMatch: visible.every((i) => (i.dataset.dims || '').split(/\s+/).includes('relation')),
        railActive: [...document.querySelectorAll('.topic-rail [data-rail-filter].is-active')].map((e) => e.dataset.railFilter).join(','),
        cellActive: [...document.querySelectorAll('[data-dim-cell].is-active')].map((e) => e.dataset.dimCell).join(','),
        barHidden: document.querySelector('[data-timeline-filter]')?.hidden ?? true,
      };
    });
    expect(
      `直接打开 /?dim=relation 即按「关系」筛选（${expectedSite.dimCounts.relation} 条）`,
      deepLink.visible === expectedSite.dimCounts.relation && deepLink.allMatch && deepLink.railActive === 'relation' && deepLink.cellActive === 'relation' && !deepLink.barHidden,
      JSON.stringify(deepLink),
    );

    // 9a) 切换维度保留其他 query 参数与 #hash
    await page.goto(`${base}/?foo=bar&dim=leverage#timeline`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(200);
    await page.click('.topic-rail .rail-dim[data-dim="wealth"] .rail-dim-link');
    await page.waitForTimeout(200);
    const urlPreserved = await page.evaluate(() => ({
      search: location.search,
      hash: location.hash,
      visible: [...document.querySelectorAll('.timeline-item')].filter((i) => getComputedStyle(i).display !== 'none').length,
    }));
    expect(
      '切换维度保留其他 query 参数与 #hash',
      urlPreserved.search === '?foo=bar&dim=wealth' && urlPreserved.hash === '#timeline' && urlPreserved.visible === expectedSite.dimCounts.wealth,
      JSON.stringify(urlPreserved),
    );

    // 9b) 四维筛选逐月计数核对（每月标题计数与实际可见条目、真源逐月统计一致）
    await page.goto(`${base}/`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(250);
    const dimLabelsForMonth = { leverage: '杠杆', wealth: '财富', health: '健康', relation: '关系' };
    for (const key of ['leverage', 'wealth', 'health', 'relation']) {
      await page.click(`.topic-rail .rail-dim[data-dim="${key}"] .rail-dim-link`);
      await page.waitForTimeout(220);
      const monthly = await page.evaluate(() =>
        [...document.querySelectorAll('[data-month]')].map((m) => ({
          month: m.getAttribute('data-month') ?? '',
          hidden: getComputedStyle(m).display === 'none',
          items: m.querySelectorAll('.timeline-item:not(.is-dim-hidden)').length,
          countText: (m.querySelector('[data-month-count]')?.textContent ?? '').replace(/\s+/g, ' ').trim(),
        })),
      );
      const expectedMonthMap = expectedSite.dimMonthCounts[key];
      const perMonthOk = monthly.every((m) => {
        const exp = expectedMonthMap[m.month] ?? 0;
        const countNum = Number(m.countText.split(/\s+/)[0]);
        if (exp === 0) return m.hidden && m.items === 0 && countNum === 0;
        return !m.hidden && m.items === exp && countNum === exp && m.countText === `${String(exp).padStart(2, '0')} 条`;
      });
      const visibleMonthTotal = monthly.reduce((sum, m) => sum + m.items, 0);
      expect(
        `四维「${dimLabelsForMonth[key]}」筛选逐月计数精确一致（${visibleMonthTotal} 条，逐月=${JSON.stringify(monthly.map((m) => [m.month, m.countText, m.hidden ? 'hidden' : 'shown']))}）`,
        perMonthOk && visibleMonthTotal === expectedSite.dimCounts[key],
        JSON.stringify({ key, visibleMonthTotal, expected: expectedSite.dimCounts[key], expectedMonthMap, monthly }),
      );
    }

    // 11) 非首页点侧栏维度 → 跳转首页并应用筛选
    await page.goto(`${base}/articles`, { waitUntil: 'networkidle' });
    await page.click('.topic-rail .rail-dim[data-dim="wealth"] .rail-dim-link');
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(350);
    const fromArticles = await page.evaluate(() => {
      const visible = [...document.querySelectorAll('.timeline-item')].filter((i) => getComputedStyle(i).display !== 'none');
      return {
        path: location.pathname,
        search: location.search,
        visible: visible.length,
        allMatch: visible.length > 0 && visible.every((i) => (i.dataset.dims || '').split(/\s+/).includes('wealth')),
        barHidden: document.querySelector('[data-timeline-filter]')?.hidden ?? true,
      };
    });
    expect(
      '文章页点侧栏「财富」→ 跳转首页并应用「财富」维度筛选',
      fromArticles.path === '/' && fromArticles.search === '?dim=wealth' && fromArticles.visible === expectedSite.dimCounts.wealth && fromArticles.allMatch && !fromArticles.barHidden,
      JSON.stringify(fromArticles),
    );

    // 12) 非首页点侧栏子主题 → 直达 /topics/<slug>/ 并高亮
    await page.goto(`${base}/templates`, { waitUntil: 'networkidle' });
    await page.click('.topic-rail .rail-subs a[data-topic="prompt"]');
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(250);
    const topicNav = await page.evaluate(() => ({
      path: location.pathname,
      activeSub: document.querySelector('.topic-rail .rail-sub.is-active .rail-sub-label')?.textContent?.trim() ?? '',
      activeDim: document.querySelector('.topic-rail .rail-dim-link.is-active .rail-label')?.textContent?.trim() ?? '',
      text: document.querySelector('main')?.innerText ?? '',
    }));
    expect(
      '模板页点侧栏子主题「Prompt 与创作」→ 优雅跳转 /topics/prompt 并高亮子主题与所属维度',
      topicNav.path === '/topics/prompt' && topicNav.activeSub === 'Prompt 与创作' && topicNav.activeDim === '杠杆' && topicNav.text.includes('Prompt 与创作'),
      JSON.stringify({ path: topicNav.path, activeSub: topicNav.activeSub, activeDim: topicNav.activeDim }),
    );

    // 13) 时间线日期旁柔和暖金微点
    await page.goto(`${base}/`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(250);
    const dots = await page.evaluate(() => {
      const els = [...document.querySelectorAll('.timeline-item .timeline-dot')];
      const first = els[0];
      const r = first?.getBoundingClientRect();
      const cs = first ? getComputedStyle(first) : null;
      return {
        dots: els.length,
        items: document.querySelectorAll('.timeline-item').length,
        bg: cs?.backgroundColor ?? '',
        w: Math.round(r?.width ?? 0),
        h: Math.round(r?.height ?? 0),
        radius: cs?.borderRadius ?? '',
        inDate: els.every((d) => d.closest('.timeline-date')),
      };
    });
    expect(
      '时间线每个日期旁有且仅有一个 5px 圆点暖金微点（呼应暖纸编年史质感）',
      dots.dots === expectedSite.timelineTotal && dots.dots === dots.items && dots.bg === 'rgb(200, 138, 30)' && dots.w === 5 && dots.h === 5 && dots.radius === '50%' && dots.inDate,
      JSON.stringify(dots),
    );

    // 14) 暗黑模式底纹配方 + v4 截图
    await page.click('header [data-theme-toggle]');
    await page.waitForTimeout(380);
    const darkBg = await page.evaluate(() => {
      const cs = getComputedStyle(document.querySelector('[data-paper-bg]'));
      return {
        dark: document.documentElement.classList.contains('dark'),
        bgColor: cs.backgroundColor,
        bgImage: cs.backgroundImage,
        bodyBg: getComputedStyle(document.body).backgroundColor,
      };
    });
    expect(
      '暗色底纹配方：#171614 底 + 32px 浅暖细方格 rgba(242,239,233,0.035) + 极淡顶光 rgba(234,185,73,0.07)',
      darkBg.dark &&
        darkBg.bgColor === 'rgb(23, 22, 20)' &&
        darkBg.bodyBg === 'rgb(23, 22, 20)' &&
        /rgba\(234,\s*185,\s*73,\s*0\.07\)/.test(darkBg.bgImage) &&
        /rgba\(242,\s*239,\s*233,\s*0\.035\)/.test(darkBg.bgImage),
      `${darkBg.bgColor} | ${darkBg.bgImage.slice(0, 220)}`,
    );
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await page.waitForTimeout(260);
    await page.screenshot({ path: path.join(SHOTS, 'v4-desktop-home-dark.png'), fullPage: false });
    await page.click('header [data-theme-toggle]');
    await page.waitForTimeout(250);

    // 15) 模板画廊页（带左侧快切栏）+ v4 截图
    await page.goto(`${base}/templates`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(320);
    const tplRail = await page.evaluate(() => ({
      rail: Math.round(document.querySelector('.topic-rail')?.getBoundingClientRect().width ?? 0),
      cards: document.querySelectorAll('.tpl-card').length,
      gridCols: getComputedStyle(document.querySelector('[data-topic-layout]')).gridTemplateColumns,
    }));
    await page.screenshot({ path: path.join(SHOTS, 'v4-desktop-templates.png'), fullPage: false });
    expect(
      '模板画廊页沿用同一个可折叠左侧快切栏（196px）且画廊正常渲染',
      tplRail.rail === 196 && tplRail.cards === 4 && tplRail.gridCols.startsWith('196px'),
      JSON.stringify(tplRail),
    );
    expect('桌面 v4 交互流程 0 console/page error', errors.length === 0, errors.join(' | ').slice(0, 300));
    await ctx.close();
  }

  // ---------- 移动端：单行横向快切条 + 首屏截图 ----------
  {
    const ctx = await browser.newContext({ viewport: MOBILE, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    const errors = [];
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${base}/`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(320);
    await page.screenshot({ path: path.join(SHOTS, 'v4-mobile-home.png'), fullPage: false });
    const mob = await page.evaluate(() => {
      const rail = document.querySelector('.topic-rail');
      const nav = document.querySelector('.rail-nav');
      const items = [...nav.querySelectorAll(':scope > .rail-item, .rail-dims > .rail-dim > .rail-item')];
      const toggle = document.querySelector('[data-rail-toggle]');
      const rr = rail.getBoundingClientRect();
      const tops = items.map((a) => Math.round(a.getBoundingClientRect().top));
      return {
        direction: getComputedStyle(nav).flexDirection,
        visible: items.filter((a) => a.getBoundingClientRect().width > 0).map((a) => a.querySelector('.rail-label')?.textContent?.trim() ?? ''),
        tops,
        sameRow: tops.every((t) => Math.abs(t - tops[0]) <= 1),
        toggleVisible: toggle ? getComputedStyle(toggle).display !== 'none' && toggle.getBoundingClientRect().width > 0 : false,
        subsVisible: [...document.querySelectorAll('.rail-subs')].some((s) => getComputedStyle(s).display !== 'none'),
        railTop: Math.round(rr.top),
        railHeight: Math.round(rr.height),
        scrollW: nav.scrollWidth,
        clientW: nav.clientWidth,
      };
    });
    expect(
      '移动端（390×844）左栏收为紧凑单行横向快切条：全部 / 杠杆 / 财富 / 健康 / 关系同排可见，不遮挡首屏',
      mob.direction === 'row' && mob.visible.join(',') === '全部内容,杠杆,财富,健康,关系' && mob.sameRow && !mob.toggleVisible && !mob.subsVisible && mob.railHeight < 64 && mob.railTop < 90,
      JSON.stringify(mob),
    );
    expect('移动端快切条 5 项在 390px 内一屏排下（无横向溢出）', mob.scrollW <= mob.clientW + 1, `scrollW=${mob.scrollW} clientW=${mob.clientW}`);
    await page.click('.topic-rail .rail-dim[data-dim="leverage"] .rail-dim-link');
    await page.waitForTimeout(300);
    const mobFilter = await page.evaluate(() => ({
      search: location.search,
      visible: [...document.querySelectorAll('.timeline-item')].filter((i) => getComputedStyle(i).display !== 'none').length,
      railActive: [...document.querySelectorAll('.topic-rail [data-rail-filter].is-active')].map((e) => e.dataset.railFilter).join(','),
      cellActive: [...document.querySelectorAll('[data-dim-cell].is-active')].map((e) => e.dataset.dimCell).join(','),
      barHidden: document.querySelector('[data-timeline-filter]')?.hidden ?? true,
    }));
    expect(
      '移动端快切条点「杠杆」同样即时筛选时间线并高亮定位栏',
      mobFilter.search === '?dim=leverage' && mobFilter.visible === expectedSite.dimCounts.leverage && mobFilter.railActive === 'leverage' && mobFilter.cellActive === 'leverage' && !mobFilter.barHidden,
      JSON.stringify(mobFilter),
    );
    await page.click('.topic-rail .rail-item[data-rail-filter="all"]');
    await page.waitForTimeout(280);
    const mobReset = await page.evaluate(() => ({
      search: location.search,
      visible: [...document.querySelectorAll('.timeline-item')].filter((i) => getComputedStyle(i).display !== 'none').length,
    }));
    expect('移动端点「全部内容」复位时间线', mobReset.search === '' && mobReset.visible === expectedSite.timelineTotal, JSON.stringify(mobReset));
    expect('移动端 v4 交互 0 console/page error', errors.length === 0, errors.join(' | ').slice(0, 300));
    await ctx.close();
  }

  await browser.close();
  server.close();

  // =====================================================================
  const failed = results.filter((r) => !r.ok);
  const passed = results.length - failed.length;
  const groups = [...new Set(results.map((r) => r.group))];
  await writeFile(
    REPORT,
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        base,
        browser: browserVersion,
        viewport: { desktop: DESKTOP, mobile: MOBILE },
        summary: { total: results.length, passed, failed: failed.length },
        results,
      },
      null,
      2,
    ),
    'utf8',
  );

  console.log('\n══════════════════════════════════════════════════════');
  for (const g of groups) {
    const gs = results.filter((r) => r.group === g);
    const gf = gs.filter((r) => !r.ok).length;
    console.log(`${gf === 0 ? '✅' : '❌'} ${g}  ${gs.length - gf}/${gs.length}`);
  }
  console.log(`\n合计 ${passed}/${results.length} 通过，${failed.length} 失败`);
  if (failed.length) {
    console.log('\n失败明细：');
    for (const f of failed) console.log(`  ❌ [${f.group}] ${f.name} · ${f.detail}`);
  }
  console.log(`\n截图目录：${SHOTS}\n报告：${REPORT}\n`);
  process.exit(failed.length ? 1 : 0);
}

main().catch((error) => {
  console.error('\n💥 QA 脚本异常：', error);
  process.exit(2);
});
