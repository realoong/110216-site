import { getCollection, type CollectionEntry } from 'astro:content';
import {
  canonicalTopicLabel,
  topicSlug,
  TOPIC_META,
  TOPIC_ORDER,
  TOPIC_ROUTE_SLUGS,
} from './topics';

export type Article = CollectionEntry<'articles'>;
export type Template = CollectionEntry<'templates'>;
export type Life = CollectionEntry<'life'>;

type WithStatus = { data: { status: 'draft' | 'published' } };

/**
 * 唯一的内容发布闸口：所有页面、列表、RSS、Sitemap 与主题聚合只能通过这里拿数据。
 * 不是 published 的条目（含缺省 draft）一律不进入任何产物。
 */
function onlyPublished<T extends WithStatus>(entries: T[]): T[] {
  return entries.filter((entry) => entry.data.status === 'published');
}

const byDateDesc = (a: { data: { date: Date } }, b: { data: { date: Date } }) =>
  b.data.date.valueOf() - a.data.date.valueOf();

export async function getPublishedArticles(): Promise<Article[]> {
  return onlyPublished(await getCollection('articles')).sort(byDateDesc);
}

export async function getPublishedTemplates(): Promise<Template[]> {
  return onlyPublished(await getCollection('templates')).sort(
    (a, b) => a.data.order - b.data.order || byDateDesc(a, b),
  );
}

export async function getPublishedLife(): Promise<Life[]> {
  return onlyPublished(await getCollection('life')).sort(byDateDesc);
}

export interface TimelineItem {
  type: 'article' | 'template' | 'life';
  date: Date;
  title: string;
  summary: string;
  href: string;
  badge: string;
  badgeKey: string;
  topics: string[];
  tier: 'free' | 'pro';
  cover?: string;
  coverAlt?: string;
  /** 文章类型（仅 article 有） */
  articleKind?: 'guide' | 'note';
  readingMinutes?: number;
  /** 内容形态：原创实战 / 热点转化 / AI 模板（首页形态筛选 data-source） */
  sourceType: 'original' | 'curated' | 'template';
}

export function readingMinutes(body: string | undefined): number {
  const text = (body ?? '').replace(/```[\s\S]*?```/g, ' ').replace(/[#>*`\-|\[\]()]/g, ' ');
  const cjk = (text.match(/[\u4e00-\u9fff]/g) ?? []).length;
  const words = (text.replace(/[\u4e00-\u9fff]/g, ' ').match(/[A-Za-z0-9]+/g) ?? []).length;
  return Math.max(1, Math.round(cjk / 350 + words / 200));
}

export function articleBadge(kind: 'guide' | 'note'): string {
  return kind === 'guide' ? '实战指南' : '思考沉淀';
}

/** 首页时间线：混排已发布的文章、AI 模板与生活记录 */
export async function getTimeline(): Promise<TimelineItem[]> {
  const [articles, templates, life] = await Promise.all([
    getPublishedArticles(),
    getPublishedTemplates(),
    getPublishedLife(),
  ]);

  const items: TimelineItem[] = [
    ...articles.map((a) => ({
      type: 'article' as const,
      date: a.data.date,
      title: a.data.title,
      summary: a.data.description,
      href: `/articles/${a.id}`,
      badge: articleBadge(a.data.kind),
      badgeKey: a.data.kind,
      topics: [a.data.topic],
      tier: a.data.tier,
      cover: a.data.cover,
      coverAlt: a.data.coverAlt,
      articleKind: a.data.kind,
      readingMinutes: readingMinutes(a.body),
      sourceType: a.data.sourceType === 'curated' ? ('curated' as const) : ('original' as const),
    })),
    ...templates.map((t) => ({
      type: 'template' as const,
      date: t.data.date,
      title: t.data.title,
      summary: t.data.description,
      href: `/templates/${t.id}`,
      badge: 'AI 模板',
      badgeKey: `tpl-${t.data.kind}`,
      topics: [t.data.topic],
      tier: t.data.tier,
      cover: t.data.cover,
      coverAlt: t.data.coverAlt,
      sourceType: 'template' as const,
    })),
    ...life.map((l) => ({
      type: 'life' as const,
      date: l.data.date,
      title: l.data.title,
      summary: l.data.description,
      href: `/life#${l.id}`,
      badge: '生活随拍',
      badgeKey: 'life',
      topics: [l.data.topic],
      tier: l.data.tier,
      cover: l.data.images[0]?.src,
      coverAlt: l.data.images[0]?.alt,
      sourceType: 'original' as const,
    })),
  ];

  return items.sort((a, b) => b.date.valueOf() - a.date.valueOf());
}

export interface TopicSummary {
  label: string;
  slug: string;
  count: number;
  counts: { article: number; template: number; life: number };
}

/** 动态主题统计：只统计已发布内容；新标签自动出现 */
export async function getTopics(): Promise<TopicSummary[]> {
  const [articles, templates, life] = await Promise.all([
    getPublishedArticles(),
    getPublishedTemplates(),
    getPublishedLife(),
  ]);
  const map = new Map<string, TopicSummary>();
  const add = (rawLabel: string, type: 'article' | 'template' | 'life') => {
    const key = rawLabel.trim();
    if (!key) return;
    const slug = topicSlug(key);
    const label = canonicalTopicLabel(key);
    let item = map.get(slug);
    if (!item) {
      item = { label, slug, count: 0, counts: { article: 0, template: 0, life: 0 } };
      map.set(slug, item);
    }
    item.count += 1;
    item.counts[type] += 1;
  };
  articles.forEach((a) => add(a.data.topic, 'article'));
  templates.forEach((t) => add(t.data.topic, 'template'));
  life.forEach((l) => add(l.data.topic, 'life'));

  return [...map.values()].sort((a, b) => {
    const ia = TOPIC_ORDER.indexOf(a.slug);
    const ib = TOPIC_ORDER.indexOf(b.slug);
    if (ia !== -1 || ib !== -1) {
      if (ia === -1) return 1;
      if (ib === -1) return -1;
      return ia - ib;
    }
    return b.count - a.count || a.label.localeCompare(b.label, 'zh-CN');
  });
}

export interface TopicDetail extends TopicSummary {
  articles: Article[];
  templates: Template[];
  life: Life[];
}

export async function getTopicDetails(): Promise<TopicDetail[]> {
  const [topics, articles, templates, life] = await Promise.all([
    getTopics(),
    getPublishedArticles(),
    getPublishedTemplates(),
    getPublishedLife(),
  ]);
  const withContent: TopicDetail[] = topics.map((t) => ({
    ...t,
    articles: articles.filter((a) => topicSlug(a.data.topic) === t.slug),
    templates: templates.filter((x) => topicSlug(x.data.topic) === t.slug),
    life: life.filter((l) => topicSlug(l.data.topic) === t.slug),
  }));
  // 规划中的子类即使暂时 0 条内容也生成主题路由，进入后展示优雅空态而不是 404
  const present = new Set(withContent.map((t) => t.slug));
  for (const slug of TOPIC_ROUTE_SLUGS) {
    if (present.has(slug)) continue;
    withContent.push({
      label: TOPIC_META[slug]?.label ?? slug,
      slug,
      count: 0,
      counts: { article: 0, template: 0, life: 0 },
      articles: [],
      templates: [],
      life: [],
    });
  }
  return withContent.sort((a, b) => {
    const ia = TOPIC_ORDER.indexOf(a.slug);
    const ib = TOPIC_ORDER.indexOf(b.slug);
    if (ia === -1 && ib === -1) return b.count - a.count || a.label.localeCompare(b.label, 'zh-CN');
    if (ia === -1) return 1;
    if (ib === -1) return -1;
    return ia - ib;
  });
}

/** 去掉 Pro 文章锁定部分的原始 Markdown（复制 Markdown 只给试读部分） */
export function previewMarkdown(body: string | undefined, tier: 'free' | 'pro'): string {
  const raw = (body ?? '').trim();
  if (tier !== 'pro') return raw;
  const idx = raw.search(/<Paywall[\s>]/);
  if (idx === -1) throw new Error('Pro 文章缺少 <Paywall> 截断标记');
  return `${raw.slice(0, idx).trim()}\n\n<!-- 以上为免费试读；完整内容为 Pro 解锁部分 -->`;
}
