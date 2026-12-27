import { getTopics } from './content';
import { LIFE_TOPIC, NAVAL_DIMENSIONS, type NavalKey } from './topics';

export interface NavSub {
  label: string;
  slug: string;
  href: string;
  count: number;
}

export interface NavDimension {
  key: NavalKey;
  label: string;
  en: string;
  blurb: string;
  icon: string;
  count: number;
  subs: NavSub[];
}

export interface NavModel {
  dimensions: NavDimension[];
  /** 首页「全部内容」总数（文章 + 模板 + 生活） */
  totalCount: number;
  life: NavSub;
}

/** 全站统一导航模型：AppRail 与移动端抽屉共用同一份统计 */
export async function getNavModel(): Promise<NavModel> {
  const topics = await getTopics();
  const bySlug = new Map(topics.map((t) => [t.slug, t]));
  const dimensions: NavDimension[] = NAVAL_DIMENSIONS.map((dim) => {
    const subs: NavSub[] = dim.subtopics.map((sub) => ({
      label: sub.label,
      slug: sub.slug,
      href: `/topics/${sub.slug}`,
      count: bySlug.get(sub.slug)?.count ?? 0,
    }));
    return {
      key: dim.key,
      label: dim.label,
      en: dim.en,
      blurb: dim.blurb,
      icon: dim.icon,
      count: subs.reduce((sum, s) => sum + s.count, 0),
      subs,
    };
  });
  const totalCount = topics.reduce((sum, t) => sum + t.count, 0);
  const life: NavSub = {
    label: LIFE_TOPIC.label,
    slug: LIFE_TOPIC.slug,
    href: `/topics/${LIFE_TOPIC.slug}`,
    count: bySlug.get(LIFE_TOPIC.slug)?.count ?? 0,
  };
  return { dimensions, totalCount, life };
}

/** 「精选与个人」底段入口 */
export const RAIL_PERSONAL = [
  {
    href: '/templates',
    label: 'AI 模板',
    icon: '<rect x="4" y="3.5" width="16" height="17" rx="2.2"/><path d="M8 8.5h8M8 12h8M8 15.5h5"/>',
  },
  {
    href: '/picks',
    label: '工具与好物',
    icon: '<path d="M4 8.5 12 4l8 4.5v7L12 20l-8-4.5v-7Z"/><path d="M4 8.5 12 13l8-4.5M12 13v7"/>',
  },
  {
    href: '/about',
    label: '关于与生活',
    icon: '<circle cx="12" cy="8.5" r="3.8"/><path d="M4.5 20c1.2-3.8 4-5.6 7.5-5.6s6.3 1.8 7.5 5.6"/>',
  },
] as const;

/** 首页「原创实战 / 热点转化 / AI 模板」形态筛选 */
export const SOURCE_FILTERS = [
  { key: 'all', label: '全部' },
  { key: 'original', label: '原创实战' },
  { key: 'curated', label: '热点转化' },
  { key: 'template', label: 'AI 模板' },
] as const;

export type SourceKey = (typeof SOURCE_FILTERS)[number]['key'];
