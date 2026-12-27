/**
 * 双轴主题系统：主题标签 → URL slug。
 *
 * - 已登记的主题有稳定的英文 slug（便于分享与 SEO）；
 * - 未登记的新主题零代码自动生效：按标签原文生成 URL 安全的 slug（
 *   UTF-8 十六进制编码），新增「摄影」「播客」等标签无需改任何代码。
 *
 * v5：把主题收敛为「纳瓦尔四维 × 9 个二级子类」，并保留原有 7 个 /topics/<slug>/
 * 路由与内容里既有的 topic 标签文案（旧标签作为别名归并到同一 slug）。
 */

export interface NavalSubcategory {
  /** 导航与主题页展示的二级子类名 */
  label: string;
  /** 稳定英文 slug（/topics/<slug>/） */
  slug: string;
  /** 内容 frontmatter 里历史使用的 topic 标签别名（归并到同一 slug） */
  aliases: string[];
}

export type NavalKey = 'leverage' | 'wealth' | 'health' | 'relation';

export interface NavalDimension {
  key: NavalKey;
  /** 2 字维度名 */
  label: string;
  /** 英文副标（等宽小字） */
  en: string;
  /** 一句话定位（首页四维定位栏使用） */
  blurb: string;
  /** 该维度下的二级子类（固定 9 个子类分属四维） */
  subtopics: NavalSubcategory[];
  /** 16px 线性 SVG 图标内部路径 */
  icon: string;
}

export const NAVAL_DIMENSIONS: NavalDimension[] = [
  {
    key: 'leverage',
    label: '杠杆',
    en: 'Leverage',
    blurb: '代码、AI 与个人知识复利',
    subtopics: [
      { label: '代码与 AI', slug: 'ai-agent', aliases: ['AI 与 Agent 工程'] },
      { label: '媒体与创作', slug: 'prompt', aliases: ['Prompt 与创作'] },
      { label: '知识系统', slug: 'knowledge-system', aliases: ['个人知识系统'] },
    ],
    icon: '<path d="M3.5 20h17"/><path d="M6 16.5 18 6"/><path d="M12.5 6H18v5.5"/>',
  },
  {
    key: 'wealth',
    label: '财富',
    en: 'Wealth',
    blurb: '项目产品与商业认知',
    subtopics: [
      { label: '项目与产品', slug: 'projects', aliases: ['项目灵感'] },
      { label: '商业与认知', slug: 'business-cognition', aliases: [] },
    ],
    icon: '<path d="M12 3.5 4 9.5l8 11 8-11-8-6Z"/><path d="M4 9.5h16"/><path d="m8.5 9.5 3.5 11 3.5-11L12 3.5 8.5 9.5Z"/>',
  },
  {
    key: 'health',
    label: '健康',
    en: 'Health',
    blurb: '运动习惯与精力节律',
    subtopics: [
      { label: '运动与乒乓', slug: 'table-tennis', aliases: ['乒乓球与运动'] },
      { label: '精力与习惯', slug: 'energy-habits', aliases: [] },
    ],
    icon: '<path d="M2.5 12h4.2l2.3-5.5 4.4 11 2.3-5.5h5.8"/>',
  },
  {
    key: 'relation',
    label: '关系',
    en: 'Relationships',
    blurb: '家庭育儿与人际协作',
    subtopics: [
      { label: '家庭与育儿', slug: 'kids-education', aliases: ['儿童教育'] },
      { label: '人际与协作', slug: 'interpersonal', aliases: [] },
    ],
    icon: '<circle cx="8.5" cy="12" r="4.2"/><circle cx="15.5" cy="12" r="4.2"/>',
  },
];

/** 生活胶片索引：保留 /topics/life-notes/ 路由，挂在「关系」维度下作为生活随拍入口 */
export const LIFE_TOPIC = { label: '生活随拍', slug: 'life-notes', aliases: ['生活随拍'] } as const;

/** 全部已登记主题标签 → slug（既包含新子类名，也包含内容里历史使用的别名） */
export const TOPIC_SLUGS: Record<string, string> = {
  '生活随拍': 'life-notes',
  '公众号与写作': 'writing',
};
for (const dim of NAVAL_DIMENSIONS) {
  for (const sub of dim.subtopics) {
    TOPIC_SLUGS[sub.label] = sub.slug;
    for (const alias of sub.aliases) TOPIC_SLUGS[alias] = sub.slug;
  }
}

/** slug → 规范展示名 / 所属维度（导航、主题页标题使用） */
export const TOPIC_META: Record<string, { label: string; dim: NavalKey | null }> = {
  'life-notes': { label: LIFE_TOPIC.label, dim: null },
  'writing': { label: '公众号与写作', dim: null },
};
for (const dim of NAVAL_DIMENSIONS) {
  for (const sub of dim.subtopics) TOPIC_META[sub.slug] = { label: sub.label, dim: dim.key };
}

/** 主题页的规范 slug 展示顺序：四维 9 子类依次排列，随后是生活随拍与动态新增主题 */
export const TOPIC_ORDER: string[] = [
  ...NAVAL_DIMENSIONS.flatMap((dim) => dim.subtopics.map((sub) => sub.slug)),
  LIFE_TOPIC.slug,
  'writing',
];

/** 固定生成主题页的 slug（含 0 条内容的规划子类，打开后是优雅空态） */
export const TOPIC_ROUTE_SLUGS: string[] = [
  ...NAVAL_DIMENSIONS.flatMap((dim) => dim.subtopics.map((sub) => sub.slug)),
  LIFE_TOPIC.slug,
];

export function topicSlug(topic: string): string {
  const key = topic.trim();
  if (Object.prototype.hasOwnProperty.call(TOPIC_SLUGS, key)) return TOPIC_SLUGS[key];
  // 独立前缀与 UTF-8 十六进制编码保留大小写、空格和标点差异。
  return 'tag-' + Array.from(new TextEncoder().encode(key), (b) => b.toString(16).padStart(2, '0')).join('');
}

export function topicHref(topic: string): string {
  return `/topics/${encodeURIComponent(topicSlug(topic))}`;
}

/** 任意 topic 标签 → 规范展示名（未登记的新标签原样返回） */
export function canonicalTopicLabel(topic: string): string {
  const slug = topicSlug(topic);
  return TOPIC_META[slug]?.label ?? topic.trim();
}

/** 「全部内容」图标（四宫格） */
export const ALL_ICON =
  '<rect x="3.5" y="3.5" width="7" height="7" rx="1.4"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.4"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.4"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.4"/>';

const DIMENSION_OF_SLUG = new Map<string, NavalKey>();
for (const dim of NAVAL_DIMENSIONS) {
  for (const sub of dim.subtopics) DIMENSION_OF_SLUG.set(sub.slug, dim.key);
}

/** 主题标签 → 纳瓦尔维度 key（生活随拍、未归类的新主题返回 null） */
export function dimensionOfTopic(topic: string): NavalKey | null {
  return DIMENSION_OF_SLUG.get(topicSlug(topic)) ?? null;
}

/** 维度入口：首页带 ?dim= 查询参数，由客户端读取并即时筛选时间线 */
export function dimensionHref(key: NavalKey): string {
  return `/?dim=${key}`;
}
