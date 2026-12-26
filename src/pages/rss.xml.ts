import rss from '@astrojs/rss';
import type { APIContext } from 'astro';
import { SITE } from '../lib/site';
import { getPublishedArticles, getPublishedLife } from '../lib/content';

/**
 * RSS：只收录已发布（status === 'published'）的文章与生活记录。
 * 草稿在任何情况下都不会进入 feed。
 */
export async function GET(context: APIContext) {
  const [articles, life] = await Promise.all([getPublishedArticles(), getPublishedLife()]);

  const items = [
    ...articles.map((a) => ({
      title: a.data.title,
      pubDate: a.data.date,
      description: a.data.description,
      link: `/articles/${a.id}`,
      categories: [a.data.kind === 'guide' ? '实战指南' : '思考沉淀', a.data.topic, ...a.data.tags],
      author: 'Loong',
    })),
    ...life.map((l) => ({
      title: l.data.title,
      pubDate: l.data.date,
      description: l.data.description,
      link: `/life#${l.id}`,
      categories: ['生活', l.data.topic, ...l.data.tags],
      author: 'Loong',
    })),
  ].sort((a, b) => b.pubDate.valueOf() - a.pubDate.valueOf());

  return rss({
    title: SITE.name,
    description: SITE.description,
    site: context.site ?? SITE.url,
    items,
    customData: '<language>zh-CN</language>',
  });
}
