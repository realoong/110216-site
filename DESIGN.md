# DESIGN.md · 暖纸书卷编辑风（Editorial Paper & Ink）

> 110216.xyz 的唯一设计真源。所有页面、组件与后续改版都以本文件为准；视觉令牌的实际取值以 `src/styles/global.css` 的同名 CSS 变量为准。
>
> 当前版本（v5）：**全宽 App Shell × 纳瓦尔四维 9 子类贴左竖栏 × 极简搜索顶栏 × 工具与好物 × 关于与生活合并**。

## 1. 气质定位

像一本长期维护的个人杂志：暖纸、深墨、衬线标题、克制的琥珀点缀、少量真实摄影。
层级靠**字体、字重、留白与图片**建立，不靠满屏胶囊标签、彩色竖条和卡片套娃。

参考气质（来自龙哥近两天的 X 收藏）：@thecuvii、@dotey、@ZaynHao、@gengdaJ/@HiTw93、@python_xxt、@TianciZhutc、@trq212；工具箱页面参考「实用、克制、同心圆角卡片」的暖纸工具站气质。

## 2. 色彩（克制、微暖褐灰、琥珀面积极小）

| 语义 | 令牌 | 亮色（默认） | 暗色 |
| --- | --- | --- | --- |
| 纸底 | `--c-paper` | `#faf8f4` | `#171614` |
| 纸面 / 卡片 | `--c-card` | `#fffefc` | `#211f1c` |
| 次级暖纸 | `--c-paper-2` | `#f4efe6` | `#1d1b18` |
| 主墨 / 次墨 / 弱墨 | `--c-ink` / `--c-ink-2` / `--c-ink-3` | `#262421` / `#57534c` / `#878177` | `#f2efe9` / `#c8c2b7` / `#8f887c` |
| 极细框线 | `--c-line` / `--c-line-strong` | `#e7e1d6` / `#d8d0c1` | `#33302b` / `#45403a` |
| 琥珀强调 | `--c-amber` | `#c88a1e` | `#eab949` |
| 浅琥珀底 | `--c-amber-bg` | `#f6efe0` | `#3a2f17` |

- **灰阶全部带微暖褐调**，拒绝冷蓝灰。
- **暖纸方格底纹令牌**（全屏固定层 `.paper-bg` 使用，见 §6.1）：

| 语义 | 令牌 | 亮色（默认） | 暗色 |
| --- | --- | --- | --- |
| 细方格线 | `--c-grid-line` | `rgba(38, 36, 33, 0.032)` | `rgba(242, 239, 233, 0.035)` |
| 顶部暖金光晕 | `--c-top-glow` | `radial-gradient(80% 50% at 50% -10%, rgba(242, 196, 90, 0.11), transparent 70%)` | `radial-gradient(75% 45% at 50% -10%, rgba(234, 185, 73, 0.07), transparent 70%)` |
| 日期暖金微点光晕 | `--c-dot-glow` | `rgba(242, 196, 90, 0.28)` | `rgba(234, 185, 73, 0.24)` |

- **琥珀金是墨水里的金粉，不是油漆**：可见面积严格控制在单屏视觉面积 **< 5%**。只用于：链接/标题 hover 提示、Pro 标识、极少量焦点与选中态。不得用于整块按钮底色、大面积导航激活底、卡片粗竖线。
- 类型识别标签使用低饱和排版（细字 + 极浅底/发丝框），不是彩色药丸。

## 3. 圆角（Concentric Radii 同心圆角）

全站禁止随手写杂乱圆角。外容器圆角必须与内元素的圆角和内边距成同心关系：

```
外圆角 = 内圆角 + 内边距 + 边框
```

| 场景 | 外圆角 | 内边距 / 边框 | 内圆角 |
| --- | --- | --- | --- |
| 小头像纸框（关于与生活 72px 头像） | `16px` | `3px` + `1px` 边框 | `11px` |
| 时间线缩略图框 | `14px` | `4px` + `1px` 边框 | `9px` |
| 卡片 / 面板 / 工具好物卡片 | `16px` | 内嵌控件 `10–12px` | — |
| 控件（按钮 / 输入 / 索引行） | `8–10px` | 贴边 | — |
| 极小标签 | `6px` | 贴边 | — |

胶囊形（`999px`）仅用于真正的状态 Toast 与极少数筛选 chip（首页内容形态筛选、模板分类），不用于导航激活态和内容标签。

## 4. 边框、分割线与空间

- **去分割线**：优先用空间邻近原则分组——组内间距紧凑（`4–6px` 或行内 `8–12px`），组间疏朗（`24–32px`）。
- 必要分割只用 **1px hairline**（`--c-line`），如月份目录顶线、页脚顶线、左栏右侧发丝线；不得使用 2px+ 粗线。
- 禁止：生硬硬阴影、卡片上的粗彩色竖条（琥珀 / 绿色等）、导航栏左侧或顶部的粗色条。
- 阴影仅保留极轻的纸面接触感（`--shadow-paper`），hover 以边框变深或极微上移代替大阴影。
- 首页 Hero 直接呼吸在暖纸方格底上，不套卡片外框；只有小头像 / 缩略图 / 工具卡片使用纸框。

## 5. 排版（现代中英文混排）

- 全局 `-webkit-font-smoothing: antialiased`、`-moz-osx-font-smoothing: grayscale`。
- 标题：`font-family: var(--font-display)`（中文宋体优先），`line-height: 1.12–1.22`，`letter-spacing: -0.025em`，`text-wrap: balance`，字重 `650–700`。
- 正文：`text-wrap: pretty`，`line-height: 1.7`，行宽上限 `64–65ch`；导语/摘要不得拉通全宽。文章正文阅读器内部保持 `65ch` 舒适阅读宽。
- 等宽代码/元信息：比正文略小一号以匹配 x-height（`0.68–0.78rem`），字距 `0.02–0.08em`。
- 数字、日期、计数、阅读时长一律 `font-variant-numeric: tabular-nums`。
- 中文正文里用全角标点，中英文之间留半角空格；装饰性中点 `·`、破折号 `—` 不用于 eyebrow / 标题前缀。

## 6. v5 App Shell 与组件规则

### 6.1 全宽 App Shell 骨架（`BaseLayout.astro` + `global.css`）
- **桌面端（`>=1024px`）**：左侧竖栏 `AppRail` 固定贴紧浏览器最左边缘，`position: fixed; left: 0; top: 0; bottom: 0; width: var(--rail-w)`（展开 `224px`，折叠 `60px`），独立浅暖纸底 `color-mix(in srgb, var(--c-paper-2) 62%, var(--c-paper))` + 右侧 `1px` 发丝线。
- 右侧主区域 `main.app-main` 通过 `margin-left: var(--rail-w)` 吃满剩余全部宽广暖纸方格画布；顶栏 `Header` 通过 `left: var(--rail-w)` 吸顶在右侧主区域顶部；`Footer.app-footer` 同样 `margin-left: var(--rail-w)`。切换折叠以 `220ms ease-out` 过渡。
- 内容容器 `.wrap`：`max-width: 1280px; margin-inline: auto; padding-inline: clamp(24px, 4vw, 56px)`，由 `BaseLayout` 统一包裹，各页面不得再包一层 `.wrap`。
- **暖纸方格底纹**：`<body>` 首个元素 `.paper-bg` 全屏固定（`z-index: 0; pointer-events: none`），32×32px 细方格 + 顶部暖金柔光，亮暗双主题各自配方；`<main>` 只保留 `position: relative` 且**不设 `z-index`**，不建立层叠上下文，避免再次遮挡灯箱（`z-[100]`）与搜索弹窗（`z-[90]`）。
- **移动端（`<1024px`）**：`--rail-w: 0px`，左栏隐藏；不设可见的移动快切条，改由移动专属顶栏 + 抽屉承担导航。

### 6.2 极简工具顶栏（`Header.astro`）
- 固定高度 `64px`，半透明暖纸 `color-mix(in srgb, var(--c-paper) 84%, transparent)` + `blur(12px)`；仅在滚动后加强底线与极弱投影。
- **单一主导航**：顶栏移除重复的 5 个栏目链接，桌面端只保留：
  - 左侧宽大清爽的全站搜索触发条（`flex: 1; max-width: 560px; height: 38px`，圆角 `10px`，占位文案 `搜索指南、热点转化、AI 模板或工具...` + 右侧 `⌘K` kbd），点击或 `⌘K` 打开 Pagefind 搜索弹窗；
  - 右侧暗黑模式切换（幽灵工具按钮）+ `30×30px` 精致小圆角头像入口（`/about/`「关于与生活」）。
- **移动端（`<1024px`）**：左上 `28×28px` 小头像 + `Loong` 品牌；右侧搜索图标、暗黑切换、汉堡菜单按钮（`#mobile-menu-toggle`）。
- 移动端抽屉（`#mobile-menu`）：顶部直达 `首页 / AI 模板 / 工具与好物 / 关于与生活`；中段「纳瓦尔四维」2 列卡片（维度图标 + 名称 + 条数 + 子类直达）；底部 `文章 / 生活胶片 / RSS 订阅` 辅助入口。
- 导航激活态：深墨色 + 字重 600 + 极淡暖纸底，不用彩色胶囊底。

### 6.3 全站统一左贴边竖栏（`AppRail.astro` + `src/lib/nav.ts`）
`BaseLayout` 全站挂载，首页、文章、AI 模板、工具与好物、关于与生活、主题聚合与 404 共享同一条贴边 App Rail。
- **品牌位**：`32×32px` 小头像（圆角 `9px`，发丝框）+ `Loong` + 等宽 `110216.xyz` 小字；折叠态只留 `32×32px` 小头像。
- **顶部入口**：`首页`（四宫格线性图标 + 全部内容数，`data-rail-filter="all"`）。
- **中段「纳瓦尔四维」**：4 个维度（`16px` 线性 SVG 图标 + 维度名 + 右对齐 `tabular-nums` 条数），每组下方以 `1px` 发丝竖线引导 **9 个二级子类**紧凑直达项（`/topics/<slug>/`）：
  - **杠杆**（Leverage）：`代码与 AI`（`ai-agent`）、`媒体与创作`（`prompt`）、`知识系统`（`knowledge-system`）
  - **财富**（Wealth）：`项目与产品`（`projects`）、`商业与认知`（`business-cognition`）
  - **健康**（Health）：`运动与乒乓`（`table-tennis`）、`精力与习惯`（`energy-habits`）
  - **关系**（Relationships）：`家庭与育儿`（`kids-education`）、`人际与协作`（`interpersonal`）
  - 已发布内容归属的子类显示真实条数；暂无内容的规划子类柔和弱墨显示 `00`（`.is-empty`），点击进入优雅空态主题页（不 404、不报错）。
  - `生活随拍`（`life-notes`）作为生活胶片索引挂在「关系」组末尾（虚线分隔），保留 `/topics/life-notes/` 路由。
- **底段「精选与个人」**：`AI 模板`（`/templates`）、`工具与好物`（`/picks`）、`关于与生活`（`/about`，`/life` 也视为该入口激活）。
- **最底部 `◧` 折叠按钮**（`[data-rail-toggle]`）：`localStorage['oil-rail']` 记忆（`collapsed` / `expanded`），`BaseLayout` 的 `<head>` 内联脚本在首屏绘制前写回 `html[data-rail]`，零闪烁。
  - 折叠态 `60px`：只留纯图标格（`42×42` 方正格，含首页 / 杠杆 / 财富 / 健康 / 关系 / AI 模板 / 工具与好物 / 关于与生活）+ 底部 `◧`；hover / 键盘聚焦时向右弹出深墨底简洁 Tooltip；文字与子类视觉隐藏但保留 `aria-label`。
- **激活态**：深墨字重 600 + `--c-paper-2` 极淡暖纸底 + 发丝框；无彩色胶囊、无粗色条。

### 6.4 纳瓦尔四维 × 9 子类映射（唯一真源：`NAVAL_DIMENSIONS`，`src/lib/topics.ts`）

| 维度 key | 维度名 | 英文副标 | 首页定位栏一句话 | 二级子类（slug ← 内容历史 topic 别名） |
| --- | --- | --- | --- | --- |
| `leverage` | 杠杆 | Leverage | 代码、AI 与个人知识复利 | 代码与 AI（`ai-agent` ← AI 与 Agent 工程）、媒体与创作（`prompt` ← Prompt 与创作）、知识系统（`knowledge-system` ← 个人知识系统） |
| `wealth` | 财富 | Wealth | 项目产品与商业认知 | 项目与产品（`projects` ← 项目灵感）、商业与认知（`business-cognition`） |
| `health` | 健康 | Health | 运动习惯与精力节律 | 运动与乒乓（`table-tennis` ← 乒乓球与运动）、精力与习惯（`energy-habits`） |
| `relation` | 关系 | Relationships | 家庭育儿与人际协作 | 家庭与育儿（`kids-education` ← 儿童教育）、人际与协作（`interpersonal`） |

- 主题统计（`getTopics`）按规范 slug 归并内容里的历史 topic 别名；`getTopicDetails` 固定为 9 个子类 + `life-notes` 生成路由（0 条内容的规划子类展示优雅空态），新主题标签仍零代码自动生效。
- 维度条数 = 归属子类已发布内容条数之和（构建时动态计算，不写死）；生活随拍（`life-notes`）单独计 3 条，不计入四维。
- 维度入口 URL 统一为 `/?dim=<key>`：首页即时筛选，其他页面点击即跳转首页并应用筛选，可分享/可刷新。

### 6.5 首页（`index.astro`）
- **聚焦开篇区（Hero）**：直接落在暖纸方格纸上，无卡片外框，**不再放 132×132 大头像**。单行大衬线标题 `AI × Engineering × Life`（桌面一行）+ 一句克制说明（`50ch` 内）+ 克制双按钮：`逛 AI 模板`（主按钮 `/templates`）+ `看工具好物`（幽灵按钮 `/picks`）。
- **纳瓦尔四维定位栏**：Hero 下方 4 列细竖线定位栏（`<nav aria-label="纳瓦尔四维定位">`，`.naval-cell[data-dim-cell]`），每列「衬线维度名 + 等宽英文副标 + 条数 + 一句话定位」，列间仅 1px 发丝竖线，无卡片外框；`640px` 以下收为 2×2。
- **内容形态轻胶囊筛选**：时间线上方一行 `全部 / 原创实战 / 热点转化 / AI 模板`（`.source-chip[data-source-filter]`，含条数，`aria-pressed`）；时间线条目携带 `data-source="original|curated|template"`。文章 schema 支持可选 `sourceType?: 'original' | 'curated'`（默认 `original`），生活随拍计入 `original`，模板为 `template`。某形态暂无内容（如「热点转化」0 条）时切过去展示优雅空态 + 一键复位。
- **四维 × 形态联动筛选（无刷新）**：
  - 每个 `.timeline-item` 同时携带 `data-dims` 与 `data-source`；点击左侧四维 / 首页定位栏（维度）与形态胶囊（形态）即时组合筛选（AND），不刷新页面；
  - 不匹配条目 `.is-filter-hidden`，无可见条目的月份整组隐藏，月份标题条数按当前可见条数重算；
  - 侧栏维度格、定位栏、形态胶囊三处高亮同步；URL 通过 `history.replaceState` 同步 `?dim=<key>&source=<type>`（保留其他 query 参数与 `#hash`），不产生历史堆栈；
  - 时间线标题行右侧显示筛选态 `只看「杠杆 · AI 模板」 2 / 11 条 [显示全部]`；点「显示全部」同时复位维度与形态并清掉 `?dim=` / `?source=`；
  - 无匹配时展示 `.timeline-empty` 空状态并说明当前组合；支持 `/?dim=relation`、`/?dim=leverage&source=template` 等直达分享。
- **其他页面**：在文章 / 模板 / 工具好物 / 关于生活 / 主题页点击左侧维度 → 优雅跳转 `/?dim=<key>`；点击子类 → 直达 `/topics/<slug>/` 并高亮该子类及其所属维度；0 条子类进入空态页并给出回首页 / 全部主题 / 工具好物的出口。
- **时间线（暖纸编年史质感）**：
  - 月份标题小号等宽 + 右对齐条数，发丝底线；
  - 条目保留 `22–24px` 行间留白，不加纵向轨道线与分割线；
  - 日期旁仅保留一个 `5px` 暖金微点（`--c-amber` + 2px `--c-dot-glow` 光晕）；
  - 元信息只留「类型文字 + 必要 Pro 标识 + 阅读时长」，不堆叠主题胶囊；
  - 标题衬线 700、`17–18px`，摘要 `max-width: 64ch`，日期/时长弱墨等宽 `tabular-nums`；
  - 缩略图右侧 `144×92`（约 16:10），同心纸框，hover `200ms ease-out` 极微过渡；
  - 底部「查看全部文章」是带发丝下划线的文字链接，不是大胶囊按钮。

### 6.6 生活 + 关于合二为一（`about.astro` + `LifeFilm.astro`）
- **上半部**：精炼个人简介，`72×72px` 低调小头像（16px 同心纸框：3px padding + 1px 发丝框 / 内 11px）+ 两段定位文字 + 文字链接（X / GitHub / 公众号 / RSS / 工具与好物）；其下为联系方式与授权说明卡片（`#contact`）+「长期在做的三件事」三列紧凑项目索引（`#projects`，保留 `#ai-agent` / `#knowledge-system` / `#loonge-home` 锚点，承接旧 `/practice → /about#projects` 301）。
- **下半部**：「日常胶片」`#life` 直接承接完整生活时间线（复用 `LifeFilm.astro`：日期编号 + 多图同心网格 + 视频 + 正文 + 标签），并带完整灯箱交互：点击照片打开、点右上角关闭按钮或空白遮罩关闭、键盘 `Esc` 关闭 / `←` `→` 切换多图。
- **`/life/` 独立入口**：继续可访问、不 404，复用同一 `LifeFilm.astro`，只多一行「完整内容已并入关于与生活」提示；灯箱只有一份实现。

### 6.7 工具与好物（`picks.astro`）
- 沿用暖纸方格底 + 顶栏 + 左贴边竖栏的 App Shell；页头 `实践工具箱` + 一句清单原则。
- 顶部分类筛选 chip：`全部 / 建站与开发 / AI 与效率`（含条数，`aria-pressed`，无结果时有空态与复位）。
- 卡片网格：桌面 3 列 / 平板 2 列 / 手机 1 列；卡片为暖纸面 `16px` 同心圆角 + 1px 发丝框 + 极轻纸面影，内含 `44×44px` 圆角 `12px` 字形格、`PROJECT` 式编号、分类/标签等宽小字、衬线名称、一句真实推荐理由、底部等宽官网域名与 `↗`；hover 仅边框变深 + 极微上移 + 琥珀标题。
- 首版收录 6 个真实、公开、无敏感隐私的代表工具（每张卡片整卡外链官网、`target="_blank" rel="noopener noreferrer"`）：Astro 5、Cloudflare Workers Static Assets、Pagefind、Tailwind CSS v4（建站与开发）；Playwright、Markdown 本地知识库工作流（AI 与效率）。不放付费推广、邀请码或虚构评价。

### 动效
- 仅使用 `ease-out`，时长 `200–250ms`；不使用弹跳、旋转、大幅位移。
- 尊重 `prefers-reduced-motion: reduce`。

## 7. 去 AI 模板味清单

- [ ] 无 `— LOONG · 个人空间`、`— TIMELINE` 等装饰性前缀与中点堆叠
- [ ] 无满屏彩色药丸 / 胶囊标签堆叠
- [ ] 无卡片套卡片、无大圆角白盒框死简介
- [ ] 无卡片 / 导航上的粗彩色竖条
- [ ] 无生硬硬阴影与粗分割线
- [ ] 无满屏琥珀色块；琥珀可见面积 < 5%
- [ ] 无密集网格线喧宾夺主；方格线仅 1px 且透明度 ≤ 0.035，顶光只做极淡暖色过渡，无刺眼渐变 / 彩色光斑
- [ ] 除时间线日期旁 5px 暖金微点外，未额外堆叠装饰圆点 / 彩色竖条
- [ ] 左贴边竖栏展开态不使用卡片套卡片；折叠态只留 32px 头像 + 方正图标格 + Tooltip
- [ ] 顶栏不再出现 5 个栏目链接（单一主导航在左栏），搜索触发条不套大圆角白盒
- [ ] 圆角全部符合同心公式，无随手 `rounded-[20px]` 之类孤值
- [ ] 数字/日期/计数已启用 `tabular-nums`

## 8. 改动验收

- 必须通过 `npm run build`（内容闸口 + astro check + 产物校验）、`npm run verify:dist:selftest` 与 `npm run qa`（双端 Playwright 真机自测：v5 全宽 App Shell / 左贴边全高侧栏折叠记忆 / 顶栏搜索与无重复导航 / 四维 × 内容形态联动筛选 / `/picks/` 分类与卡片 / `/about/` 合并生活胶片与灯箱实点关闭 / 规划子类空态页 / 全部安全与防泄漏断言）。
- 构建与 QA 共用同一套发布闸口：所有内容读取必须经 `src/lib/content.ts` 的 `getPublished*`；不得向 dist、仓库或对话泄露 Pro 锁定正文与完整 Prompt；全站任何位置不得出现禁用特征词。
- 截图产出在 `.qa-screenshots/`，桌面 `1366×768`、移动端 `390×844`；保留全部历史截图便于前后对比。v5 基线为：
  `v5-desktop-home.png`、`v5-desktop-home-collapsed.png`、`v5-desktop-home-dark.png`、`v5-desktop-templates.png`、`v5-desktop-picks.png`、`v5-desktop-about.png`、`v5-mobile-home.png`。
- 新增 / 改动视觉或交互时必须同步更新 QA 断言（可改选择器与期望，不得删减或弱化既有安全断言强度）。
- 严禁执行 `git push` 或 `wrangler deploy`。
