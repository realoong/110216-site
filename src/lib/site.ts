/**
 * 站点常量：全站唯一真源。
 */
export const SITE = {
  name: 'Loong · 110216.xyz',
  shortName: '110216.xyz',
  author: 'Loong',
  title: 'Loong · 110216.xyz — AI × Engineering × Life',
  description:
    'Loong 的个人站：AI 与 Agent 工程实战指南、可直接复用的 AI 模板、个人知识系统实践，以及生活随拍与思考沉淀。',
  url: 'https://110216.xyz',
  locale: 'zh-CN',
  ogImage: '/og/og-default.jpg',
  github: 'https://github.com/realoong',
  x: 'https://x.com/realoong',
  wechat: '公众号「Loong 的实践笔记」',
} as const;

export const NAV = [
  { href: '/', label: '首页', key: 'home' },
  { href: '/articles', label: '文章', key: 'articles' },
  { href: '/templates', label: 'AI 模板', key: 'templates' },
  { href: '/picks', label: '工具与好物', key: 'picks' },
  { href: '/about', label: '关于与生活', key: 'about' },
  { href: '/life', label: '生活胶片', key: 'life' },
] as const;

export type NavKey = (typeof NAV)[number]['key'];

export const ARTICLE_KINDS = {
  guide: { label: '实战指南', short: '指南', description: '从 0 到 1 的做法、架构与踩坑记录，尽量写到能照着复现。' },
  note: { label: '思考沉淀', short: '思考', description: '把一个具体问题想透的笔记，不限技术，也包括教育与运动。' },
} as const;

export const TEMPLATE_KINDS = {
  text: { label: '文字', icon: '✎', description: '交接、纪要、结构化输出' },
  image: { label: '生图', icon: '◐', description: '封面、静物、氛围图' },
  video: { label: '视频', icon: '▶', description: '图转视频、过场与开场' },
  idea: { label: '思路', icon: '✦', description: '写提示词之前的方法' },
} as const;

export type TemplateKind = keyof typeof TEMPLATE_KINDS;
export type ArticleKind = keyof typeof ARTICLE_KINDS;
export type Tier = 'free' | 'pro';
