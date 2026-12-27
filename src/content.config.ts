import { defineCollection, z } from 'astro:content';
import { glob } from 'astro/loaders';

/**
 * 待发布审核闸口（核心红线）：
 * 三个内容集合的 schema 都强制带 status，缺省为 draft。
 * 站点里所有查询都必须经过 src/lib/content.ts 的 getPublished* 函数，
 * 只有 status === 'published' 的条目才可能生成页面、进入列表/RSS/Sitemap/Pagefind。
 */
const status = z.enum(['draft', 'published']).default('draft');
const tier = z.enum(['free', 'pro']).default('free');

const articles = defineCollection({
  loader: glob({ pattern: '**/*.{md,mdx}', base: './src/content/articles' }),
  schema: z.object({
    title: z.string().min(2),
    description: z.string().min(8),
    date: z.coerce.date(),
    updated: z.coerce.date().optional(),
    kind: z.enum(['guide', 'note']),
    tier,
    topic: z.string().min(1),
    /** 内容来源形态：原创实战（默认） / 热点转化 */
    sourceType: z.enum(['original', 'curated']).default('original'),
    tags: z.array(z.string()).default([]),
    cover: z.string().optional(),
    coverAlt: z.string().optional(),
    /** Pro 文章免费试读覆盖的 h2 小节数；从第 previewSections + 1 个 h2 起为锁定内容 */
    previewSections: z.number().int().min(1).optional(),
    featured: z.boolean().default(false),
    status,
  }),
});

const templates = defineCollection({
  loader: glob({ pattern: '**/*.{md,mdx}', base: './src/content/templates' }),
  schema: z.object({
    title: z.string().min(2),
    description: z.string().min(8),
    date: z.coerce.date(),
    kind: z.enum(['text', 'image', 'video', 'idea']),
    tier,
    topic: z.string().min(1),
    tags: z.array(z.string()).default([]),
    order: z.number().default(99),
    status,
    cover: z.string().min(1),
    coverAlt: z.string().optional(),
    ratio: z.string().optional(),
    video: z.string().optional(),
    /** 适用场景 */
    scenario: z.string().min(8),
    /** 变量说明：[变量名, 说明] */
    params: z.array(z.tuple([z.string(), z.string()])).min(1),
    /** 示例输入 */
    input: z.string().min(2),
    /** 示例输出 / 预览说明 */
    example: z.string().min(2),
    /** 可一键复制的完整 Prompt */
    prompt: z.string().min(10),
    /** 模型测试条件与实测说明 */
    model: z.string().min(8),
    /** 来源出处 */
    source: z.string().min(2),
  }),
});

const life = defineCollection({
  loader: glob({ pattern: '**/*.{md,mdx}', base: './src/content/life' }),
  schema: z.object({
    title: z.string().min(2),
    description: z.string().min(4),
    date: z.coerce.date(),
    tier,
    topic: z.string().default('生活随拍'),
    tags: z.array(z.string()).default([]),
    images: z
      .array(
        z.object({
          src: z.string(),
          alt: z.string(),
          caption: z.string().optional(),
        }),
      )
      .default([]),
    video: z.string().optional(),
    videoPoster: z.string().optional(),
    location: z.string().optional(),
    status,
  }),
});

export const collections = { articles, templates, life };
