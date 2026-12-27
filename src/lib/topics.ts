/**
 * 双轴主题系统：主题标签 → URL slug。
 *
 * - 已登记的主题有稳定的英文 slug（便于分享与 SEO）；
 * - 未登记的新主题零代码自动生效：按标签原文生成 URL 安全的 slug（
 *   UTF-8 十六进制编码），新增「摄影」「播客」等标签无需改任何代码。
 */
export const TOPIC_SLUGS: Record<string, string> = {
  'AI 与 Agent 工程': 'ai-agent',
  'Prompt 与创作': 'prompt',
  '项目灵感': 'projects',
  '儿童教育': 'kids-education',
  '乒乓球与运动': 'table-tennis',
  '个人知识系统': 'knowledge-system',
  '公众号与写作': 'writing',
  '生活随拍': 'life-notes',
};

/** 首页胶囊条的展示顺序（未登记的新主题排在后面，按内容数量降序） */
export const TOPIC_ORDER = Object.keys(TOPIC_SLUGS);

export function topicSlug(topic: string): string {
  const key = topic.trim();
  if (Object.prototype.hasOwnProperty.call(TOPIC_SLUGS, key)) return TOPIC_SLUGS[key];
  // 独立前缀与 UTF-8 十六进制编码保留大小写、空格和标点差异。
  return 'tag-' + Array.from(new TextEncoder().encode(key), b => b.toString(16).padStart(2, '0')).join('');
}

export function topicHref(topic: string): string {
  return `/topics/${encodeURIComponent(topicSlug(topic))}`;
}

/**
 * 纳瓦尔四维体系：把已有主题标签归入「杠杆 / 财富 / 健康 / 关系」四个维度。
 * 只是聚合视图，不改变任何 /topics/<slug>/ 路由；每个维度可展开直达其子主题页。
 */
export type NavalKey = 'leverage' | 'wealth' | 'health' | 'relation';

export interface NavalDimension {
  key: NavalKey;
  /** 2 字维度名 */
  label: string;
  /** 英文副标（等宽小字） */
  en: string;
  /** 一句话定位（首页四维定位栏使用） */
  blurb: string;
  /** 归属该维度的主题标签（与 src/content 的 topic 字段一致） */
  topics: string[];
  /** 16px 线性 SVG 图标内部路径 */
  icon: string;
}

export const NAVAL_DIMENSIONS: NavalDimension[] = [
  {
    key: 'leverage',
    label: '杠杆',
    en: 'Leverage',
    blurb: 'AI、Agent 与个人知识复利',
    topics: ['AI 与 Agent 工程', 'Prompt 与创作', '个人知识系统'],
    icon: '<path d="M3.5 20h17"/><path d="M6 16.5 18 6"/><path d="M12.5 6H18v5.5"/>',
  },
  {
    key: 'wealth',
    label: '财富',
    en: 'Wealth',
    blurb: '工具实验与独立项目灵感',
    topics: ['项目灵感'],
    icon: '<path d="M12 3.5 4 9.5l8 11 8-11-8-6Z"/><path d="M4 9.5h16"/><path d="m8.5 9.5 3.5 11 3.5-11L12 3.5 8.5 9.5Z"/>',
  },
  {
    key: 'health',
    label: '健康',
    en: 'Health',
    blurb: '乒乓球、运动与精力节律',
    topics: ['乒乓球与运动'],
    icon: '<path d="M2.5 12h4.2l2.3-5.5 4.4 11 2.3-5.5h5.8"/>',
  },
  {
    key: 'relation',
    label: '关系',
    en: 'Relationships',
    blurb: '亲子启蒙与日常胶片随拍',
    topics: ['儿童教育', '生活随拍'],
    icon: '<circle cx="8.5" cy="12" r="4.2"/><circle cx="15.5" cy="12" r="4.2"/>',
  },
];

/** 「全部内容」快切格图标（四宫格） */
export const ALL_ICON =
  '<rect x="3.5" y="3.5" width="7" height="7" rx="1.4"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.4"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.4"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.4"/>';

const DIMENSION_OF_TOPIC = new Map<string, NavalKey>();
for (const dim of NAVAL_DIMENSIONS) {
  for (const topic of dim.topics) DIMENSION_OF_TOPIC.set(topic.trim(), dim.key);
}

/** 主题标签 → 纳瓦尔维度 key（未归类的新主题返回 null） */
export function dimensionOfTopic(topic: string): NavalKey | null {
  return DIMENSION_OF_TOPIC.get(topic.trim()) ?? null;
}

/** 维度详情页（首页带 ?dim= 查询参数，由客户端读取并即时筛选时间线） */
export function dimensionHref(key: NavalKey): string {
  return `/?dim=${key}`;
}
