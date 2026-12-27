# 110216.xyz · Loong 的个人站

> 暖纸书卷编辑风 · Astro 5 静态站 · 零运行时 · Cloudflare Workers Static Assets

一座「能长期维护、随时拿得走」的个人数字空间：实战指南、AI 模板工作台、生活随拍、思考沉淀与主题宇宙，全站 5 个栏目共用同一套暖纸色板、字体层级、圆角与细边框。

## 技术栈

| 层 | 选型 |
| --- | --- |
| 框架 | Astro 5（`output: 'static'`）+ Tailwind CSS 4（`@tailwindcss/vite`） |
| 内容 | MDX + Content Collections（Content Layer `glob` loader + Zod schema） |
| 搜索 | Pagefind 1.x（构建期扫描 `dist/` 生成静态索引，`⌘K` 弹窗按需加载） |
| 订阅 / SEO | `@astrojs/rss`（`/rss.xml`）、`@astrojs/sitemap`（`/sitemap-index.xml`）、OG meta、JSON-LD |
| 部署 | Cloudflare Workers Static Assets（`wrangler.jsonc` + `public/_redirects` + `public/_headers`），`dist/` 为纯静态产物 |
| 测试 | Playwright 双端真机自测（`tests/qa.mjs`） |

## 快速开始

```bash
# 建议使用系统 Node 22.12+ / 24 LTS（本工程用 /usr/local/bin/node v24.13.0 验证；不要用应用内置 Node）
node -v

npm install
npm run build        # validate-content → astro check → astro build → pagefind → verify-dist
npm run preview      # 本地预览 dist/
npm run qa           # Playwright 双端自测 + 截图（需先 build）
```

`npm run build` 是一条完整的发布闸口流水线：

1. `scripts/validate-content.mjs`（阻断）：已发布 Pro 文章必须设置 `previewSections` 且用 `<Paywall>…</Paywall>` 包裹锁定内容，`<Paywall>` 前真实 h2 数量（忽略围栏代码块）必须等于 `previewSections`，`</Paywall>` 之后只允许空白；免费文章不得含 `<Paywall>`；模板/生活必填字段齐全。任何一条不满足直接中止构建。
2. `astro check` + `astro build` + `pagefind --site dist`。
3. `scripts/verify-dist.mjs`（阻断）：扫描 `dist/` 全文（含解压后的 Pagefind gzip 分片）无哨兵特征词；草稿无路由、标题不出现在任何 HTML/XML；Pro 文章解锁卡片之后无游离内容、锁定 h2/h3 与锁定正文句子均不出现在产物；Pro 模板完整 Prompt（frontmatter 用标准 `yaml` 解析器读取，支持 `|` / `>` 等块标量）经标准 `entities` 库做 HTML 实体解码与空白归一化后，不出现在任何模板 HTML；关键产物齐全。

其它脚本：

```bash
npm run publish:check                  # 待发布审核清单（草稿 / 已发布 / 校验提醒）
npm run import:life -- --help          # Notion 生活记录批量导入脚手架（默认演练，不写文件）
npm run deploy                         # 先重新构建并通过 verify-dist，再 wrangler deploy（会真实上线，需另行授权）
npm run deploy:dry-run                 # 先重新构建，再 wrangler deploy --dry-run（只校验，不上传）
```

> 说明：`package.json` 的 `overrides` 把 `@astrojs/language-server` 固定到 `2.16.16`。当前 `2.17.5` 依赖的 `@astrojs/astro2tsx@0.1.6` 在本机 Node 24/26 下 WASM 导出为空，会导致 `astro check` 报 `convertToTsx is not a function`；降级后 `astro check` 可正常执行（0 error / 0 warning）。

## 目录结构

```text
110216-site/
├── astro.config.mjs            # site / sitemap / mdx / tailwind / shiki 双主题
├── DESIGN.md                   # 单一设计真源：暖纸书卷编辑风（色彩 / 同心圆角 / 排版 / 去模板化清单）
├── wrangler.jsonc              # Workers Static Assets：assets.directory = ./dist，无 main
├── public/
│   ├── _redirects              # 旧路由 301（单一真源，边缘直接生效）
│   ├── _headers                # 缓存与安全响应头
│   ├── robots.txt / favicon.svg
│   ├── images/                 # 肖像、插图、6 秒无声演示短片
│   └── og/og-default.jpg       # 默认 OG 图（1200×630）
├── scripts/
│   ├── publish-check.mjs       # 待审核草稿清单
│   └── import-notion-life.mjs  # Notion 导出 → src/content/life 脚手架
├── src/
│   ├── content.config.ts       # 三个集合的 schema（status 默认 draft）
│   ├── content/{articles,templates,life}/*.mdx
│   ├── lib/{site,content,topics,format}.ts
│   ├── layouts/BaseLayout.astro
│   ├── components/{Header,Footer,SearchModal,Paywall,TemplateDetail,TemplatesView}.astro
│   ├── pages/…
│   └── styles/global.css       # 设计令牌 + 组件 + prose 排版
└── tests/qa.mjs                # 双端验活 + 截图
```

## 内容发布闸口（核心红线）

1. `articles`、`templates`、`life` 三个集合的 schema 都包含 `status: z.enum(['draft', 'published']).default('draft')`。
2. 所有页面只能通过 `src/lib/content.ts` 的 `getPublishedArticles()` / `getPublishedTemplates()` / `getPublishedLife()` 取数，内部只保留 `status === 'published'` 的条目。
3. 草稿不会生成 HTML（`getStaticPaths` 基于已发布列表），因此不会进入首页时间线、主题聚合、RSS、Sitemap 与 Pagefind 索引。
4. 内容目录里常驻一条草稿哨兵 `src/content/articles/draft-sentinel.mdx`（特征词 `ZEBRA-SENTINEL-9F3A2C`），`npm run qa` 每次都会扫描 `dist/` 全文、RSS、Sitemap、Pagefind 索引并在浏览器里实际搜索验证 0 命中。
5. `npm run publish:check` 列出待审核草稿；审核通过后把 `status` 改为 `published` 再构建。

## 写一篇内容

文章（`src/content/articles/<slug>.mdx`）：

```yaml
---
title: '标题'
description: '一句摘要（列表、RSS、OG 共用）'
date: 2026-12-22
kind: guide            # guide 实战指南 | note 思考沉淀
tier: pro              # free | pro
topic: 'AI 与 Agent 工程'
tags: ['AI Agent', '工作流']
cover: '/images/system.jpg'
coverAlt: '封面描述'
previewSections: 4     # 仅 Pro：前 N 个 h2 免费，第 N+1 个 h2 起锁定
status: published      # 缺省 draft
---
```

**Pro 文章写法**：正文中 `import Paywall from '../../components/Paywall.astro';`，在试读结束处写 `<Paywall previewPercent={55} lockedSections={4}>`，把后续小节整体包在 `<Paywall>…</Paywall>` 内。默认 `locked` 为 `true`，`<slot />` 不会渲染，所以锁定正文既不在 HTML 里，也不会被 RSS / Pagefind 收录；目录里对应小节自动显示 🔒 并指向 `#article-paywall`。未来接入真实解锁后，由服务端校验并传入 `locked={false}`。`previewSections` 必须等于 `<Paywall>` 之前的 `##` 小节数，`validate-content.mjs` 会在构建前强制校验。

**Pro 模板**：`tier: 'pro'` 的模板（当前为 `handoff`）在构建时只渲染锁卡、适用场景、示例输出、模型条件与来源；完整 `prompt`、变量说明与示例输入**不会进入 HTML**（包括列表页内嵌的 `<template>` 详情模板），也没有复制按钮。`verify-dist.mjs` 会扫描全部模板 HTML 确认 Prompt 未泄露。免费模板保持完整展示 + 一键复制。

模板（`src/content/templates/<slug>.mdx`）与生活记录（`src/content/life/<slug>.mdx`）的字段见 `src/content.config.ts`。

## 主题系统（零代码新增）

- `topic` 字段是唯一真源；`src/lib/topics.ts` 只为已知主题提供稳定的英文 slug（如 `AI 与 Agent 工程 → ai-agent`）。
- 未登记的新标签自动按标签原文生成 URL 安全的 slug（中文直接保留，浏览器按 UTF-8 编码访问），`/topics`、`/topics/[slug]`、首页胶囊条、文章筛选、sitemap 全部自动生效，无需改代码。
- 首页胶囊条只统计已发布内容，因此目前展示 7 个主题（「公众号与写作」已预登记 slug，等第一篇内容发布后自动出现）。

## 视觉令牌（`src/styles/global.css`）

| 令牌 | 亮色（默认） | 暗黑（`.dark`） |
| --- | --- | --- |
| 页面底 `--c-paper` | `#FAF8F4` | `#171614` |
| 卡片面 `--c-card` | `#FFFEFC` | `#211F1C` |
| 次级纸面 `--c-paper-2` | `#F4EFE6` | `#1D1B18` |
| 主墨 / 次墨 / 弱辅助 | `#262421` / `#57534C` / `#878177` | `#F2EFE9` / `#C8C2B7` / `#8F887C` |
| 细边框 `--c-line` | `#E7E1D6` | `#33302B` |
| 琥珀金 `--c-amber` / `--c-amber-soft` | `#C88A1E` / `#F2C45A` | `#EAB949` |
| 高亮底 `--c-amber-bg` | `#F6EFE0` | `#3A2F17` |

主题切换在 `<head>` 内联脚本中于首屏绘制前完成（默认亮色，仅当 `localStorage['oil-theme'] === 'dark'` 时启用暗黑），无闪烁。

## 旧路由 301

`public/_redirects`（Cloudflare 边缘直接返回 301，不在 `dist/` 生成中转页）：

```text
/archive               /articles        301
/practice              /about#projects  301
/api/rss               /rss.xml         301
/rss/feed.xml          /rss.xml         301
/category/生活记录      /life            301
/category/%E7%94%9F%E6%B4%BB%E8%AE%B0%E5%BD%95  /life 301
```

> Workers Static Assets 的 `_redirects` 不支持 `410`，旧 Notion 报错页 `/oops` 不迁移，按默认 404 处理。

## 部署（尚未执行，需龙哥另行授权）

```bash
npm run deploy:dry-run            # = npm run build && wrangler deploy --dry-run（只校验，不上传）
npm run deploy                    # = npm run build && wrangler deploy（真实部署，需另行授权）
```

> 不要把 `wrangler deploy` 单独指向旧的 `dist/`：文章从 published 改回 draft 后，旧产物里的页面与搜索索引仍可能被上传。`npm run deploy` 已强制先重新构建并通过 `verify-dist`。

- `wrangler.jsonc` 只声明静态资源目录与 `not_found_handling: "404-page"`，没有 `main`、没有 Worker 脚本、没有绑定。
- **本工程未修改任何 Cloudflare DNS、未触碰任何现有线上部署**；正式切流前请先在隔离预览域验证 301、`_headers` 与 Pagefind 资源加载。

## 自测

```bash
npm run build && npm run qa
```

- 报告：`tests/qa-report.json`（逐项结果、通过数）
- 截图：`.qa-screenshots/`（已加入 `.gitignore`，不随仓库提交）
- QA 使用本机 Playwright 缓存中的 Chromium（`chromium_headless_shell-1217`）；如版本不同，设置环境变量 `PLAYWRIGHT_CHROMIUM_EXECUTABLE` 指向可用 Chromium 即可。

## 待改进 / 边界

- Pro 解锁为展示占位：未接入支付、兑换码与真实解锁逻辑；Pro 文章用 `<Paywall>`、Pro 模板用 `tier: 'pro'` 在构建期硬隐藏付费内容，接入后端后应改为服务端校验并渲染已解锁内容。
- 搜索弹窗已做焦点循环、关闭后焦点归还与中文输入法组合输入保护；尚未做 `aria-activedescendant` 结果播报，读屏体验可继续打磨。
- 历史 47 条生活记录与 Notion 真实文章尚未导入：`scripts/import-notion-life.mjs` 只是转换脚手架，需先拿到 Notion 导出包，再逐条审核（默认 `status: draft`）。
- 未配置 CSP 响应头：Pagefind 需要 WebAssembly 与 Worker，严格 CSP 需在真实 Cloudflare 预览域联调后再加。
- 图片为固定尺寸的 JPG/PNG（未走 `astro:assets` 自动 AVIF/WebP 多尺寸），后续可接入以进一步压缩移动端流量。
- 未做线上部署与 DNS 变更（按授权边界）。
