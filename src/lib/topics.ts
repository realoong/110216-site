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
