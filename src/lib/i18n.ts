/**
 * 全站双语（zh / en）字典与客户端切换运行时。
 *
 * - 唯一真源：`translations` 集中维护 zh / en 两套界面文案；
 * - 首屏零闪烁：BaseLayout 的 <head> 内联脚本在首屏前读取 localStorage['oil-lang']，
 *   同步写回 <html lang="en" data-lang="en">（默认 zh / zh-CN）；
 * - 声明式切换：服务端默认输出中文并带 data-i18n / data-i18n-placeholder / data-i18n-aria /
 *   data-i18n-title / data-i18n-count 属性，客户端 applyI18n() 实时替换；
 * - 动态文案：组件脚本通过 t(key, vars) 读取当前语言文案，并监听 `oil:lang` 事件刷新。
 */

export type Lang = 'zh' | 'en';

export const LANG_STORAGE_KEY = 'oil-lang';

const zh: Record<string, string> = {
  // 语言切换按钮
  'lang.toEn': 'EN',
  'lang.toZh': '中文',
  'lang.switchToEn': 'Switch to English',
  'lang.switchToZh': '切换为中文',

  // 通用单位
  'unit.itemsCount': '{count} 条',
  'unit.itemsShort': '条',
  'common.copied': '已复制到剪贴板',
  'common.copyFailed': '复制失败，请手动选择文本复制',
  'unit.readMinutes': '约 {count} 分钟',
  'a11y.skip': '跳到正文',

  // 导航通用
  'nav.home': '首页',
  'nav.articles': '文章',
  'nav.templates': 'AI 模板',
  'nav.picks': '工具与好物',
  'nav.about': '关于与生活',
  'nav.life': '生活胶片',
  'nav.topics': '全部主题',
  'nav.sections': '栏目',
  'nav.subscribe': '订阅与联系',
  'nav.siteAria': '全站快捷导航',
  'nav.navAria': '纳瓦尔四维与全站入口',
  'nav.brandAria': 'Loong 110216.xyz 首页',
  'nav.navalLabel': '纳瓦尔四维',
  'nav.personalLabel': '精选与个人',

  // 纳瓦尔四维 / 9 子类
  'dim.leverage': '杠杆',
  'dim.wealth': '财富',
  'dim.health': '健康',
  'dim.relation': '关系',
  'dim.leverage.blurb': '代码、AI 与个人知识复利',
  'dim.wealth.blurb': '项目产品与商业认知',
  'dim.health.blurb': '运动习惯与精力节律',
  'dim.relation.blurb': '家庭育儿与人际协作',
  'dim.leverage.tip': '杠杆 · 代码、AI 与个人知识复利',
  'dim.wealth.tip': '财富 · 项目产品与商业认知',
  'dim.health.tip': '健康 · 运动习惯与精力节律',
  'dim.relation.tip': '关系 · 家庭育儿与人际协作',
  'dim.leverage.aria': '杠杆：代码、AI 与个人知识复利，共 {count} 条',
  'dim.wealth.aria': '财富：项目产品与商业认知，共 {count} 条',
  'dim.health.aria': '健康：运动习惯与精力节律，共 {count} 条',
  'dim.relation.aria': '关系：家庭育儿与人际协作，共 {count} 条',
  'dim.leverage.subsAria': '杠杆维度子类',
  'dim.wealth.subsAria': '财富维度子类',
  'dim.health.subsAria': '健康维度子类',
  'dim.relation.subsAria': '关系维度子类',
  'sub.ai-agent': '代码与 AI',
  'sub.prompt': '媒体与创作',
  'sub.knowledge-system': '知识系统',
  'sub.projects': '项目与产品',
  'sub.business-cognition': '商业与认知',
  'sub.table-tennis': '运动与乒乓',
  'sub.energy-habits': '精力与习惯',
  'sub.kids-education': '家庭与育儿',
  'sub.interpersonal': '人际与协作',
  'sub.life-notes': '生活随拍',

  // 左侧 AppRail
  'rail.homeAria': '首页，全部内容共 {count} 条',
  'rail.tipHome': '首页 · 全部 {count} 条',
  'rail.collapse': '收起',
  'rail.expand': '展开',
  'rail.collapseAria': '收起快捷侧栏',
  'rail.expandAria': '展开快捷侧栏',
  'rail.tipToggle': '收起 / 展开侧栏',

  // 顶栏
  'header.searchPlaceholder': '搜索指南、热点转化、AI 模板或工具...',
  'header.searchAria': '打开全站搜索（⌘K）',
  'header.mobileSearchAria': '打开搜索（⌘K）',
  'header.themeToDark': '切换到暗黑模式',
  'header.themeToLight': '切换到亮色模式',
  'header.avatarAria': '关于与生活（个人主页）',
  'header.avatarAlt': 'Loong 的头像',
  'header.menuOpen': '打开导航菜单',
  'header.menuClose': '关闭导航菜单',
  'header.mobileNavAria': '移动端导航',
  'header.extraArticles': '文章 · 实战指南与思考沉淀',
  'header.extraLife': '生活胶片（独立入口）',
  'header.rss': 'RSS 订阅',

  // 文章列表页
  'articles.eyebrow': 'Articles / 文章',
  'articles.title': '实战指南与思考沉淀',
  'articles.lead': '能照着复现的做法写进实战指南，把一个具体问题想透的笔记写进思考沉淀。技术之外，也留了儿童教育、乒乓球和写作的位置。',
  'articles.filterAria': '文章筛选',
  'articles.listAria': '文章列表',
  'articles.typeLabel': '类型',
  'articles.topicLabel': '主题',
  'articles.typeAll': '全部',
  'articles.topicAll': '全部主题',
  'articles.kind.guide': '实战指南',
  'articles.kind.note': '思考沉淀',
  'articles.kind.guideShort': '指南',
  'articles.kind.noteShort': '思考',
  'articles.free': '免费',
  'articles.countAll': '共 {count} 篇 / 按发布时间倒序',
  'articles.countFiltered': '筛选后 {shown} 篇 / 共 {total} 篇',
  'articles.emptyTitle': '这个组合下暂时没有文章',
  'articles.emptyDesc': '换一个类型或主题试试，或者点「全部」重置筛选。',
  'articles.reset': '重置筛选',

  // 首页
  'home.kickerRole': '个人空间',
  'home.lead': '在 AI、工程与生活之间，把做过的事和正在想的问题，写成一份可以直接拿走复用的实战笔记。',
  'home.ctaTemplates': '逛 AI 模板',
  'home.ctaPicks': '看工具好物',
  'home.navalAria': '纳瓦尔四维定位',
  'home.latest': '最近更新',
  'home.byMonth': '按月翻卷',
  'home.filterPrefix': '只看「',
  'home.filterSuffix': '」',
  'home.showAll': '显示全部',
  'home.sourceBarAria': '按内容形态筛选',
  'source.all': '全部',
  'source.original': '原创实战',
  'source.curated': '热点转化',
  'source.template': 'AI 模板',
  'home.emptyTitle': '这个筛选下暂时还没有内容',
  'home.emptyDesc': '换一个维度或内容形态看看，或者点「显示全部」复位时间线。',
  'home.emptyTitleCombo': '这个筛选组合下暂时还没有内容',
  'home.emptyDescCombo': '{bits} 目前还没有已发布内容，换一个维度或内容形态看看，或者点「显示全部」复位。',
  'home.emptyDescComboAlt': '当前组合目前还没有已发布内容，换一个维度或内容形态看看，或者点「显示全部」复位。',
  'home.moreArticles': '查看全部文章',

  // AI 模板画廊
  'tpl.eyebrow': 'AI Templates / 精选画廊',
  'tpl.title': 'AI 模板',
  'tpl.listAria': '模板列表',
  'tpl.filterAll': '全部',
  'tpl.kind.text': '文字',
  'tpl.kind.image': '生图',
  'tpl.kind.video': '视频',
  'tpl.kind.idea': '思路',
  'tpl.searchPlaceholder': '搜索模板或关键词',
  'tpl.searchAria': '按关键词过滤模板',
  'tpl.paneAria': '模板详情',
  'tpl.detailLabel': '模板详情',
  'tpl.backToList': '← 返回列表',
  'tpl.backAria': '返回模板列表',
  'tpl.emptyTitle': '没有找到匹配的模板',
  'tpl.emptyDesc': '试试更短的关键词，或者切回「全部」分类。',
  'tpl.reset': '重置筛选',
  'tpl.countSr': '显示 {shown} / {total} 条，其中 {pro} 条为 ✦ Pro',
  'tpl.countAll': '显示 {total} / {total} 条，点击卡片查看详情',
  'tpl.countFiltered': '筛选后 {shown} / {total} 条，点击卡片查看详情',
  'tpl.free': '免费',
  'tpl.scene': '适用场景',
  'tpl.videoCaption': '6 秒 / 无声 / 原创演示剪辑（非视频模型生成）',
  'tpl.varsPro': '变量结构',
  'tpl.vars': '变量说明',
  'tpl.proLockAria': 'Pro 模板解锁',
  'tpl.lockedTag': '✦ Pro / 完整 Prompt 解锁后可见',
  'tpl.lockedTitle': '这条模板的完整 Prompt 与示例输入属于 ✦ Pro 内容',
  'tpl.lockedDesc': '单篇解锁 ¥9.9，或永久 Pro 买断 ¥99（含全站 Pro 实战指南与 Pro 模板，后续新增同样包含）。当前为展示占位，未接入在线支付，点击不会产生扣费。',
  'tpl.contactUnlock': '微信联系 Loong 解锁',
  'tpl.buySoon': '在线解锁入口（即将开放）',
  'tpl.buySoonTitle': '解锁入口占位：尚未接入支付接口',
  'tpl.promptCopyAria': '可复制 Prompt',
  'tpl.copyable': '可复制',
  'tpl.copyPrompt': '复制 Prompt',
  'tpl.copied': '✓ 已复制',
  'tpl.copyDone': '已复制 Prompt 到剪贴板',
  'tpl.exampleIO': '示例输入 / 示例输出',
  'tpl.exampleIn': '示例输入',
  'tpl.exampleOut': '示例输出 / 预览',
  'tpl.modelTest': '模型测试条件',
  'tpl.source': '来源出处',

  // 工具与好物
  'picks.eyebrow': 'Picks / 工具与好物',
  'picks.title': '实践工具箱',
  'picks.lead': '只放真正在用的东西，每件配一句大实话式的推荐理由和官网外链。工具会换，判断标准不变：能离线、能导出、出了问题知道去哪儿找。',
  'picks.sectionAria': '工具与好物',
  'picks.filterAria': '按分类筛选工具',
  'picks.cat.all': '全部',
  'picks.cat.build': '建站与开发',
  'picks.cat.ai': 'AI 与效率',
  'picks.countAll': '共 {total} 件 / 外部官网直链',
  'picks.countCat': '{label} {shown} / {total} 件 · 外部官网直链',
  'picks.emptyTitle': '这个分类下暂时没有收录',
  'picks.emptyReset': '看全部工具',
  'picks.outroPrefix': '清单会随实际工作流更新；没有付费推广，也不放邀请码。想补充某个具体场景下的用法，欢迎从',
  'picks.outroLink': '关于与生活',
  'picks.outroSuffix': '找到我。',

  // 关于与生活
  'about.eyebrow': 'About & Life / 关于与生活',
  'about.titleTail': '在 AI、工程与生活之间',
  'about.profileAria': '作者简介',
  'about.avatarAria': '跳到日常胶片',
  'about.avatarAlt': 'Loong 的头像',
  'about.contactAria': '联系方式与在做的项目',
  'about.contactEyebrow': 'Contact / 找到我',
  'about.projectsTitle': '长期在做的三件事',
  'about.lifeEyebrow': 'Life / 日常胶片',
  'about.lifeTitle': '一卷日常胶片',
  'about.lifeDesc': '几张随拍、一段短片、一些当时没来得及说完的话。按时间倒序，点照片可以放大看。',
  'about.lifeMore': '独立入口 /life →',

  // 页脚
  'footer.desc': '在 AI、工程与生活之间，把做过的事、正在想的问题和日常片段，写成一卷可以慢慢翻的暖纸书。',
  'footer.shell': '暖纸 App Shell',
  'footer.wechat': '公众号「Loong 的实践笔记」',
  'footer.rights': '保留所有权利',
  'footer.rss': 'RSS 订阅',

  // 生活胶片灯箱
  'life.lightboxAria': '图片放大预览',
  'life.lightboxClose': '关闭预览',
  'life.lightboxPrev': '上一张',
  'life.lightboxNext': '下一张',

  // 搜索弹窗
  'search.title': '全站搜索',
  'search.placeholder': '搜索文章、模板、生活记录…',
  'search.closeAria': '关闭搜索',
  'search.idleStatus': '输入关键词开始搜索 / ↑↓ 选择 / ↵ 打开 / Esc 关闭',
  'search.emptyHint': '没有找到匹配的内容，换个更短的关键词试试。',
  'search.quickHeading': '快捷入口',
  'search.quick.articles': '文章',
  'search.quick.articlesSub': '/ 实战与思考',
  'search.quick.templates': 'AI 模板',
  'search.quick.templatesSub': '/ 可直接复制',
  'search.quick.picks': '工具与好物',
  'search.quick.picksSub': '/ 实践工具箱',
  'search.quick.about': '关于与生活',
  'search.quick.aboutSub': '/ 简介与日常胶片',
  'search.quick.topics': '主题宇宙',
  'search.quick.topicsSub': '/ 按兴趣聚合',
  'search.quick.life': '生活胶片',
  'search.quick.lifeSub': '/ 随拍时间线',
  'search.quick.rss': 'RSS',
  'search.quick.rssSub': '/ 订阅更新',
  'search.footLeft': 'Pagefind 静态全文索引 / 仅收录已发布内容',
  'search.footRight': '⌘K 打开 / 关闭',
  'search.searching': '正在检索…',
  'search.indexUnavailable': '搜索索引不可用：请先运行 npm run build 生成 Pagefind 索引（开发模式 / 未构建产物下无法搜索）。',
  'search.noResults': '没有找到与「{q}」相关的内容',
  'search.found': '找到 {count} 条结果',
  'search.foundMore': '，显示前 8 条',
  'search.error': '检索出错，请稍后重试。',

  // 文章阅读器
  'reader.notice': 'Original article in Chinese',
  'reader.toolbarAria': '阅读设置',
  'reader.font': '字体',
  'reader.size': '字号',
  'reader.fontAria': '正文字体',
  'reader.sizeAria': '正文字号',
  'reader.sans': '无衬线',
  'reader.serif': '衬线',
  'reader.small': '小',
  'reader.medium': '标准',
  'reader.large': '大',
  'reader.copyMd': '复制 Markdown',
  'reader.share': '分享链接',
  'reader.toastSerif': '已切换为衬线字体',
  'reader.toastSans': '已切换为无衬线字体',
  'reader.toastCopyMd': '已复制 Markdown 到剪贴板',
  'reader.toastShare': '分享链接已复制，去分享吧',
};

const en: Record<string, string> = {
  'lang.toEn': 'EN',
  'lang.toZh': '中文',
  'lang.switchToEn': 'Switch to English',
  'lang.switchToZh': '切换为中文',

  'unit.itemsCount': '{count} items',
  'unit.itemsShort': 'items',
  'common.copied': 'Copied to clipboard',
  'common.copyFailed': 'Copy failed. Please select the text and copy it manually.',
  'unit.readMinutes': '{count} min read',
  'a11y.skip': 'Skip to content',

  'nav.home': 'Home',
  'nav.articles': 'Articles',
  'nav.templates': 'AI Templates',
  'nav.picks': 'Tools & Picks',
  'nav.about': 'About & Life',
  'nav.life': 'Life Film',
  'nav.topics': 'All Topics',
  'nav.sections': 'Sections',
  'nav.subscribe': 'Subscribe & Contact',
  'nav.siteAria': 'Site navigation',
  'nav.navAria': "Naval's four dimensions and site sections",
  'nav.brandAria': 'Loong 110216.xyz home',
  'nav.navalLabel': "NAVAL'S FOUR DIMENSIONS",
  'nav.personalLabel': 'CURATED & PERSONAL',

  'dim.leverage': 'Leverage',
  'dim.wealth': 'Wealth',
  'dim.health': 'Health',
  'dim.relation': 'Relationships',
  'dim.leverage.blurb': 'Code, AI, and compounding personal knowledge',
  'dim.wealth.blurb': 'Projects, products, and business sense',
  'dim.health.blurb': 'Exercise habits and energy rhythms',
  'dim.relation.blurb': 'Parenting and human collaboration',
  'dim.leverage.tip': 'Leverage · Code, AI, and compounding personal knowledge',
  'dim.wealth.tip': 'Wealth · Projects, products, and business sense',
  'dim.health.tip': 'Health · Exercise habits and energy rhythms',
  'dim.relation.tip': 'Relationships · Parenting and human collaboration',
  'dim.leverage.aria': 'Leverage: Code, AI, and compounding personal knowledge. {count} items in total.',
  'dim.wealth.aria': 'Wealth: Projects, products, and business sense. {count} items in total.',
  'dim.health.aria': 'Health: Exercise habits and energy rhythms. {count} items in total.',
  'dim.relation.aria': 'Relationships: Parenting and human collaboration. {count} items in total.',
  'dim.leverage.subsAria': 'Leverage subtopics',
  'dim.wealth.subsAria': 'Wealth subtopics',
  'dim.health.subsAria': 'Health subtopics',
  'dim.relation.subsAria': 'Relationships subtopics',
  'sub.ai-agent': 'Code & AI',
  'sub.prompt': 'Media & Creation',
  'sub.knowledge-system': 'Knowledge Systems',
  'sub.projects': 'Projects & Products',
  'sub.business-cognition': 'Business & Cognition',
  'sub.table-tennis': 'Sports & Table Tennis',
  'sub.energy-habits': 'Energy & Habits',
  'sub.kids-education': 'Family & Parenting',
  'sub.interpersonal': 'People & Collaboration',
  'sub.life-notes': 'Life Snapshots',

  'rail.homeAria': 'Home, {count} items in total',
  'rail.tipHome': 'Home · {count} items',
  'rail.collapse': 'Collapse',
  'rail.expand': 'Expand',
  'rail.collapseAria': 'Collapse sidebar',
  'rail.expandAria': 'Expand sidebar',
  'rail.tipToggle': 'Collapse / expand sidebar',

  'header.searchPlaceholder': 'Search guides, hot topics, AI templates, or tools...',
  'header.searchAria': 'Open site search (⌘K)',
  'header.mobileSearchAria': 'Open search (⌘K)',
  'header.themeToDark': 'Switch to dark mode',
  'header.themeToLight': 'Switch to light mode',
  'header.avatarAria': 'About & Life (profile)',
  'header.avatarAlt': "Loong's avatar",
  'header.menuOpen': 'Open navigation menu',
  'header.menuClose': 'Close navigation menu',
  'header.mobileNavAria': 'Mobile navigation',
  'header.extraArticles': 'Articles · Field guides & essays',
  'header.extraLife': 'Life Film (standalone)',
  'header.rss': 'RSS Feed',

  'articles.eyebrow': 'Articles',
  'articles.title': 'Field Guides & Thought Notes',
  'articles.lead': 'Reproducible practices become field guides; notes that think a question through become thought notes. Beyond tech, there are also Kids & Education, table tennis, and writing.',
  'articles.filterAria': 'Filter articles',
  'articles.listAria': 'Article list',
  'articles.typeLabel': 'Type',
  'articles.topicLabel': 'Topic',
  'articles.typeAll': 'All',
  'articles.topicAll': 'All Topics',
  'articles.kind.guide': 'Field Guides',
  'articles.kind.note': 'Thought Notes',
  'articles.kind.guideShort': 'Guide',
  'articles.kind.noteShort': 'Notes',
  'articles.free': 'Free',
  'articles.countAll': '{count} articles / newest first',
  'articles.countFiltered': '{shown} of {total} articles',
  'articles.emptyTitle': 'No articles match this combination yet',
  'articles.emptyDesc': 'Try another type or topic, or click All to reset the filters.',
  'articles.reset': 'Reset filters',

  'home.kickerRole': 'Personal Space',
  'home.lead': "Between AI, engineering, and life — field notes on what I've built and what I'm still working through, written so you can take them and put them to work.",
  'home.ctaTemplates': 'Browse AI Templates',
  'home.ctaPicks': 'Explore Tools & Picks',
  'home.navalAria': "Naval's four dimensions overview",
  'home.latest': 'Latest Updates',
  'home.byMonth': 'By Month',
  'home.filterPrefix': 'Showing “',
  'home.filterSuffix': '”',
  'home.showAll': 'Show All',
  'home.sourceBarAria': 'Filter by content type',
  'source.all': 'All',
  'source.original': 'Original',
  'source.curated': 'Curated',
  'source.template': 'AI Templates',
  'home.emptyTitle': 'Nothing here under this filter yet',
  'home.emptyDesc': 'Try another dimension or content type, or click Show All to reset the timeline.',
  'home.emptyTitleCombo': 'Nothing here under this combination yet',
  'home.emptyDescCombo': '{bits} has no published content yet. Try another dimension or content type, or click Show All to reset.',
  'home.emptyDescComboAlt': 'This combination has no published content yet. Try another dimension or content type, or click Show All to reset.',
  'home.moreArticles': 'View all articles',

  'tpl.eyebrow': 'AI Templates / Curated Gallery',
  'tpl.title': 'AI Templates',
  'tpl.listAria': 'Template list',
  'tpl.filterAll': 'All',
  'tpl.kind.text': 'Text',
  'tpl.kind.image': 'Image',
  'tpl.kind.video': 'Video',
  'tpl.kind.idea': 'Idea',
  'tpl.searchPlaceholder': 'Search templates or keywords',
  'tpl.searchAria': 'Filter templates by keyword',
  'tpl.paneAria': 'Template details',
  'tpl.detailLabel': 'Template Details',
  'tpl.backToList': '← Back to list',
  'tpl.backAria': 'Back to template list',
  'tpl.emptyTitle': 'No matching templates',
  'tpl.emptyDesc': 'Try a shorter keyword, or switch back to the All category.',
  'tpl.reset': 'Reset filters',
  'tpl.countSr': 'Showing {shown} / {total}, {pro} are ✦ Pro',
  'tpl.countAll': 'Showing {total} / {total} · click a card for details',
  'tpl.countFiltered': '{shown} / {total} templates · click a card for details',
  'tpl.free': 'Free',
  'tpl.scene': 'Use Case',
  'tpl.videoCaption': '6s / silent / original demo clip (not generated by a video model)',
  'tpl.varsPro': 'Variables',
  'tpl.vars': 'Variables',
  'tpl.proLockAria': 'Pro template unlock',
  'tpl.lockedTag': '✦ Pro / Full prompt available after unlock',
  'tpl.lockedTitle': 'The full prompt and sample input for this template are ✦ Pro content',
  'tpl.lockedDesc': 'Single unlock ¥9.9, or lifetime Pro ¥99 (includes all Pro guides and templates, plus future additions). This is a display placeholder; online payment is not connected and clicking will not charge you.',
  'tpl.contactUnlock': 'Contact Loong on WeChat to unlock',
  'tpl.buySoon': 'Online unlock (coming soon)',
  'tpl.buySoonTitle': 'Unlock placeholder: payment is not connected yet',
  'tpl.promptCopyAria': 'Copyable prompt',
  'tpl.copyable': 'Copyable',
  'tpl.copyPrompt': 'Copy Prompt',
  'tpl.copied': '✓ Copied',
  'tpl.copyDone': 'Prompt copied to clipboard',
  'tpl.exampleIO': 'Sample Input / Sample Output',
  'tpl.exampleIn': 'Sample Input',
  'tpl.exampleOut': 'Sample Output / Preview',
  'tpl.modelTest': 'Model Test Conditions',
  'tpl.source': 'Source',

  'picks.eyebrow': 'Picks / Tools & Goods',
  'picks.title': 'Practical Toolkit',
  'picks.lead': 'Only things I actually use, each with an honest one-line reason and a link to the official site. Tools change; the standard stays: works offline, exports cleanly, and you know where to look when it breaks.',
  'picks.sectionAria': 'Tools & Picks',
  'picks.filterAria': 'Filter tools by category',
  'picks.cat.all': 'All',
  'picks.cat.build': 'Web & Dev',
  'picks.cat.ai': 'AI & Productivity',
  'picks.countAll': '{total} tools / direct official links',
  'picks.countCat': '{label} {shown} / {total} tools · official links',
  'picks.emptyTitle': 'Nothing in this category yet',
  'picks.emptyReset': 'View all tools',
  'picks.outroPrefix': 'This list evolves with my actual workflow — no paid placements, no referral codes. To share a specific use case, find me via',
  'picks.outroLink': 'About & Life',
  'picks.outroSuffix': '.',

  'about.eyebrow': 'About & Life',
  'about.titleTail': 'Between AI, Engineering & Life',
  'about.profileAria': 'About the author',
  'about.avatarAria': 'Jump to Daily Film',
  'about.avatarAlt': "Loong's avatar",
  'about.contactAria': 'Contact and current projects',
  'about.contactEyebrow': 'Contact / Get in Touch',
  'about.projectsTitle': 'Three Things I Keep Building',
  'about.lifeEyebrow': 'Life / Daily Film',
  'about.lifeTitle': 'A Roll of Daily Film',
  'about.lifeDesc': 'A few snapshots, a short clip, and words I never got around to saying. Newest first — click any photo to enlarge.',
  'about.lifeMore': 'Standalone /life →',

  'footer.desc': 'Between AI, engineering, and life — what I have built, what I am turning over, and everyday moments, bound as a slow-read paper journal.',
  'footer.shell': 'Paper App Shell',
  'footer.wechat': 'WeChat “Loong\'s Field Notes”',
  'footer.rights': 'All rights reserved',
  'footer.rss': 'RSS Feed',

  'life.lightboxAria': 'Image preview',
  'life.lightboxClose': 'Close preview',
  'life.lightboxPrev': 'Previous image',
  'life.lightboxNext': 'Next image',

  'search.title': 'Site Search',
  'search.placeholder': 'Search articles, templates, life notes…',
  'search.closeAria': 'Close search',
  'search.idleStatus': 'Type to search / ↑↓ to select / ↵ to open / Esc to close',
  'search.emptyHint': 'No matching content. Try a shorter keyword.',
  'search.quickHeading': 'Quick Links',
  'search.quick.articles': 'Articles',
  'search.quick.articlesSub': '/ Field notes & essays',
  'search.quick.templates': 'AI Templates',
  'search.quick.templatesSub': '/ Ready to copy',
  'search.quick.picks': 'Tools & Picks',
  'search.quick.picksSub': '/ Practical toolkit',
  'search.quick.about': 'About & Life',
  'search.quick.aboutSub': '/ Bio & daily film',
  'search.quick.topics': 'Topics',
  'search.quick.topicsSub': '/ Browse by interest',
  'search.quick.life': 'Life Film',
  'search.quick.lifeSub': '/ Snapshot timeline',
  'search.quick.rss': 'RSS',
  'search.quick.rssSub': '/ Subscribe',
  'search.footLeft': 'Pagefind static full-text index / published content only',
  'search.footRight': '⌘K open / close',
  'search.searching': 'Searching…',
  'search.indexUnavailable': 'Search index unavailable: run npm run build to generate the Pagefind index (unavailable in dev mode or without a build).',
  'search.noResults': 'No results for “{q}”',
  'search.found': 'Found {count} results',
  'search.foundMore': ', showing the top 8',
  'search.error': 'Search failed. Please try again later.',

  'reader.notice': 'Original article in Chinese',
  'reader.toolbarAria': 'Reading settings',
  'reader.font': 'Font',
  'reader.size': 'Size',
  'reader.fontAria': 'Body font',
  'reader.sizeAria': 'Body text size',
  'reader.sans': 'Sans',
  'reader.serif': 'Serif',
  'reader.small': 'S',
  'reader.medium': 'M',
  'reader.large': 'L',
  'reader.copyMd': 'Copy Markdown',
  'reader.share': 'Share link',
  'reader.toastSerif': 'Switched to serif font',
  'reader.toastSans': 'Switched to sans-serif font',
  'reader.toastCopyMd': 'Markdown copied to clipboard',
  'reader.toastShare': 'Share link copied — go share it',
};

export const translations: Record<Lang, Record<string, string>> = { zh, en };

export function normalizeLang(value: string | null | undefined): Lang {
  return value === 'en' ? 'en' : 'zh';
}

export function htmlLangAttr(lang: Lang): string {
  return lang === 'en' ? 'en' : 'zh-CN';
}

/** 读取当前语言（以 <html data-lang> 为准，SSR 环境下退化为默认 zh） */
export function getLang(): Lang {
  if (typeof document === 'undefined') return 'zh';
  return normalizeLang(document.documentElement.dataset.lang);
}

function interpolate(template: string, vars?: Record<string, string | number | undefined | null>): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = vars[name];
    return value === undefined || value === null ? match : String(value);
  });
}

export function translate(lang: Lang, key: string, vars?: Record<string, string | number | undefined | null>): string {
  const dict = translations[lang] ?? translations.zh;
  const template = dict[key] ?? translations.zh[key] ?? key;
  return interpolate(template, vars);
}

/** 组件脚本使用的动态文案入口：按当前界面语言返回并支持 {name} 插值 */
export function t(key: string, vars?: Record<string, string | number | undefined | null>): string {
  return translate(getLang(), key, vars);
}

function readCountArg(el: HTMLElement): Record<string, string | undefined> {
  const count = el.dataset.count;
  return count === undefined ? {} : { count };
}

/**
 * 把当前语言应用到 DOM 子树：
 * - [data-i18n] → textContent
 * - [data-i18n-placeholder] → placeholder
 * - [data-i18n-aria] → aria-label（可带 data-count 替换 {count}）
 * - [data-i18n-title] → title（可带 data-count）
 * - [data-i18n-count] → textContent（{count} 取自 data-count）
 */
export function applyI18n(root: ParentNode = document, lang: Lang = getLang()): void {
  const q = <T extends HTMLElement>(selector: string) => [...root.querySelectorAll<T>(selector)];

  for (const el of q('[data-i18n]')) {
    const key = el.dataset.i18n;
    if (!key) continue;
    el.textContent = translate(lang, key, readCountArg(el));
  }

  for (const el of q<HTMLInputElement>('[data-i18n-placeholder]')) {
    const key = el.getAttribute('data-i18n-placeholder');
    if (!key) continue;
    el.setAttribute('placeholder', translate(lang, key, readCountArg(el)));
  }

  for (const el of q('[data-i18n-aria]')) {
    const key = el.getAttribute('data-i18n-aria');
    if (!key) continue;
    el.setAttribute('aria-label', translate(lang, key, readCountArg(el)));
  }

  for (const el of q('[data-i18n-title]')) {
    const key = el.getAttribute('data-i18n-title');
    if (!key) continue;
    el.setAttribute('title', translate(lang, key, readCountArg(el)));
  }

  for (const el of q('[data-i18n-count]')) {
    const key = el.getAttribute('data-i18n-count');
    if (!key) continue;
    el.textContent = translate(lang, key, readCountArg(el));
  }
}

/** 同步所有语言切换按钮的显示文字与 aria-label */
export function syncLangToggles(lang: Lang): void {
  if (typeof document === 'undefined') return;
  const isZh = lang !== 'en';
  document.querySelectorAll<HTMLButtonElement>('[data-lang-toggle]').forEach((btn) => {
    btn.textContent = isZh ? translate('zh', 'lang.toEn') : translate('en', 'lang.toZh');
    const label = isZh ? translate('zh', 'lang.switchToEn') : translate('en', 'lang.switchToZh');
    btn.setAttribute('aria-label', label);
    btn.setAttribute('title', label);
    btn.setAttribute('aria-pressed', String(!isZh));
    btn.dataset.lang = lang;
  });
}

/** 切换界面语言：写 html[lang]/html[data-lang] + localStorage，并立即刷新 DOM */
export function setLang(next: Lang, persist = true): void {
  const lang = normalizeLang(next);
  document.documentElement.lang = htmlLangAttr(lang);
  document.documentElement.dataset.lang = lang;
  if (persist) {
    try {
      localStorage.setItem(LANG_STORAGE_KEY, lang);
    } catch {
      /* 忽略隐私模式写入失败 */
    }
  }
  applyI18n(document, lang);
  syncLangToggles(lang);
  document.dispatchEvent(new CustomEvent('oil:lang', { detail: { lang } }));
}

let initialized = false;

/** 绑定语言切换事件并应用首屏语言（幂等，由 BaseLayout 调用一次） */
export function initI18n(): void {
  if (initialized || typeof document === 'undefined') return;
  initialized = true;
  const lang = getLang();
  document.documentElement.lang = htmlLangAttr(lang);
  applyI18n(document, lang);
  syncLangToggles(lang);

  document.addEventListener('click', (event) => {
    const target = event.target as Element | null;
    if (!target?.closest('[data-lang-toggle]')) return;
    event.preventDefault();
    setLang(getLang() === 'en' ? 'zh' : 'en');
  });
}
