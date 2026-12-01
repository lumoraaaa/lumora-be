import { randomUUID } from 'node:crypto';
import { z } from 'zod';

export const noMarkup = (value: string) => !/<\/?[a-z][^>]*>/i.test(value);
const text = (max = 240) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine(noMarkup, 'Không cho phép HTML trong nội dung.');
const optionalText = (max = 800) =>
  z
    .string()
    .trim()
    .max(max)
    .refine(noMarkup, 'Không cho phép HTML trong nội dung.');
export const linkSchema = z
  .string()
  .trim()
  .max(500)
  .refine(
    (value) =>
      (value.startsWith('/') && !value.startsWith('//')) ||
      /^https:\/\/[^\s]+$/i.test(value),
    'Chỉ cho phép đường dẫn nội bộ hoặc HTTPS.',
  );
export const imageSchema = z
  .string()
  .trim()
  .refine(
    (value) =>
      (!value.includes('..') && /^\/(?:demo|images)\/[\w./-]+$/.test(value)) ||
      /^media:[\da-f-]{36}$/i.test(value),
    'Chọn ảnh từ thư viện Media hoặc ảnh có sẵn.',
  );
const ctaSchema = z.strictObject({ label: text(80), href: linkSchema });
const headingSchema = {
  eyebrow: optionalText(80),
  title: text(140),
  accent: optionalText(140),
  description: optionalText(800),
};
const sourceSchema = z.strictObject({
  mode: z.enum(['auto', 'manual']),
  ids: z.array(z.uuid()).max(24),
});
const base = {
  id: z.uuid(),
  schemaVersion: z.literal(1),
  position: z.number().int().min(0).max(100),
  visible: z.boolean(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
};
const section = <
  T extends string,
  C extends z.ZodType,
  V extends readonly [string, ...string[]],
>(
  type: T,
  config: C,
  variants: V,
) =>
  z.strictObject({
    ...base,
    type: z.literal(type),
    variant: z.enum(variants),
    config,
    source: sourceSchema.nullable(),
  });

export const heroSchema = section(
  'hero',
  z.strictObject({
    eyebrow: text(100),
    titleLines: z.array(text(100)).min(1).max(3),
    accent: text(120),
    description: text(800),
    backgroundImage: imageSchema,
    decorations: z
      .array(z.strictObject({ image: imageSchema, alt: optionalText(120) }))
      .max(4),
    primaryCta: ctaSchema,
    secondaryCta: ctaSchema,
    overlay: z.enum(['soft', 'warm']),
  }),
  ['editorial'],
);
export const highlightsSchema = section(
  'highlights',
  z.strictObject({
    eyebrow: text(80),
    items: z
      .array(z.strictObject({ title: text(80), description: text(250) }))
      .min(1)
      .max(6),
  }),
  ['steps'],
);
export const bannerSchema = section(
  'banner',
  z.strictObject({
    eyebrow: text(80),
    title: text(100),
    accent: text(130),
    description: text(800),
    image: imageSchema,
    imageAlt: optionalText(150),
    cta: ctaSchema,
    meta: optionalText(150),
    collageImages: z.array(imageSchema).max(4),
    imageSide: z.enum(['left', 'right']),
    background: z.enum(['deep', 'cream']),
  }),
  ['editorial'],
);
export const servicesSchema = section(
  'services',
  z.strictObject({
    ...headingSchema,
    limit: z.number().int().min(1).max(12),
    cta: ctaSchema,
  }),
  ['cards'],
);
export const gallerySchema = section(
  'gallery',
  z.strictObject({
    ...headingSchema,
    limit: z.number().int().min(1).max(16),
    cta: ctaSchema,
    imageRefs: z.array(imageSchema).max(16),
  }),
  ['grid', 'masonry'],
);
export const commitmentsSchema = section(
  'commitments',
  z.strictObject({
    ...headingSchema,
    items: z
      .array(
        z.strictObject({
          title: text(100),
          description: text(400),
          cta: ctaSchema,
        }),
      )
      .min(1)
      .max(6),
  }),
  ['numbered'],
);
export const pricingSchema = section(
  'pricing',
  z.strictObject({
    ...headingSchema,
    featuredPackageId: z.uuid().nullable(),
    ctaLabel: text(80),
  }),
  ['tiers'],
);
export const reviewsSchema = section(
  'reviews',
  z.strictObject({ ...headingSchema, limit: z.number().int().min(1).max(9) }),
  ['cards'],
);
export const storiesSchema = section(
  'stories',
  z.strictObject({ ...headingSchema, limit: z.number().int().min(1).max(9) }),
  ['cards'],
);
export const contactSchema = section(
  'contact',
  z.strictObject({
    ...headingSchema,
    visitEyebrow: text(100),
    visitTitle: text(150),
    areasEyebrow: text(100),
    areasTitle: text(150),
    areasDescription: text(500),
    bookingCta: ctaSchema,
    servicesCta: ctaSchema,
  }),
  ['studio'],
);
export const finalCtaSchema = section(
  'finalCta',
  z.strictObject({
    eyebrow: text(80),
    title: text(150),
    accent: text(150),
    description: text(800),
    primaryCta: ctaSchema,
    secondaryCta: ctaSchema,
  }),
  ['band'],
);

export const sectionSchema = z.discriminatedUnion('type', [
  heroSchema,
  highlightsSchema,
  bannerSchema,
  servicesSchema,
  gallerySchema,
  commitmentsSchema,
  pricingSchema,
  reviewsSchema,
  storiesSchema,
  contactSchema,
  finalCtaSchema,
]);
export const seoSchema = z.strictObject({
  title: text(160),
  description: text(300),
  ogTitle: optionalText(160),
  ogDescription: optionalText(300),
  ogImage: imageSchema.nullable(),
  canonicalUrl: linkSchema.nullable(),
  indexable: z.boolean(),
});
export const pageSnapshotSchema = z
  .strictObject({
    schemaVersion: z.literal(1),
    seo: seoSchema,
    sections: z.array(sectionSchema).min(1).max(40),
  })
  .superRefine((page, context) => {
    const ids = new Set<string>();
    for (const [index, section] of page.sections.entries()) {
      if (ids.has(section.id))
        context.addIssue({
          code: 'custom',
          path: ['sections', index, 'id'],
          message: 'ID section bị trùng.',
        });
      ids.add(section.id);
      if (section.position !== index)
        context.addIssue({
          code: 'custom',
          path: ['sections', index, 'position'],
          message: 'Thứ tự section không hợp lệ.',
        });
    }
    if (page.sections.filter((item) => item.type === 'hero').length !== 1)
      context.addIssue({
        code: 'custom',
        message: 'Trang chủ cần đúng một Hero.',
      });
  });
export type WebsiteSection = z.infer<typeof sectionSchema>;
export type WebsiteSnapshot = z.infer<typeof pageSnapshotSchema>;
export type SectionType = WebsiteSection['type'];
export const pageRegistry = { home: { title: 'Trang chủ' } } as const;
export const sectionRegistry: Record<
  SectionType,
  { label: string; repeatable: boolean }
> = {
  hero: { label: 'Mở đầu', repeatable: false },
  highlights: { label: 'Điểm nổi bật', repeatable: false },
  banner: { label: 'Banner giới thiệu', repeatable: true },
  services: { label: 'Dịch vụ', repeatable: false },
  gallery: { label: 'Thư viện ảnh', repeatable: false },
  commitments: { label: 'Cam kết', repeatable: false },
  pricing: { label: 'Bảng giá', repeatable: false },
  reviews: { label: 'Đánh giá', repeatable: false },
  stories: { label: 'Bài viết', repeatable: false },
  contact: { label: 'Liên hệ', repeatable: false },
  finalCta: { label: 'Lời mời cuối trang', repeatable: false },
};

export function defaultHomePage(): WebsiteSnapshot {
  const now = new Date().toISOString();
  const make = <T extends SectionType>(
    type: T,
    variant: Extract<WebsiteSection, { type: T }>['variant'],
    config: Extract<WebsiteSection, { type: T }>['config'],
    source: WebsiteSection['source'] = null,
  ) => ({
    id: randomUUID(),
    type,
    schemaVersion: 1 as const,
    variant,
    position: 0,
    visible: true,
    config,
    source,
    createdAt: now,
    updatedAt: now,
  });
  const sections = [
    make('hero', 'editorial', {
      eyebrow: 'Lumora Studio · Nhiếp ảnh & những câu chuyện riêng',
      titleLines: ['Những điều', 'thân thương'],
      accent: 'ở lại trong ảnh',
      description:
        'Một buổi chụp dành cho những điều bạn muốn nhớ lâu hơn. Lumora tìm ánh sáng và nhịp điệu phù hợp để mỗi bức ảnh vẫn là chính bạn.',
      backgroundImage: '/demo/web-studio-shoot.jpg',
      decorations: [
        { image: '/demo/web-family-playful.jpg', alt: 'Khoảnh khắc gia đình' },
        { image: '/demo/web-family-five.jpg', alt: 'Chân dung gia đình' },
        {
          image: '/demo/web-couple-park.jpg',
          alt: 'Khoảnh khắc của hai người',
        },
        { image: '/demo/web-family-five.jpg', alt: 'Khoảnh khắc tuổi thơ' },
      ],
      primaryCta: { label: 'Đặt lịch chụp →', href: '/booking' },
      secondaryCta: { label: 'Khám phá gói chụp', href: '/services' },
      overlay: 'soft',
    }),
    make('highlights', 'steps', {
      eyebrow: 'Đặt lịch với Lumora',
      items: [
        { title: 'Chọn gói', description: 'Tìm trải nghiệm phù hợp với bạn' },
        {
          title: 'Chọn ngày',
          description: 'Dành một khoảng thời gian cho buổi chụp',
        },
        {
          title: 'Chụp ảnh',
          description: 'Thoải mái thể hiện theo cách của mình',
        },
        {
          title: 'Nhận ảnh',
          description: 'Chọn và lưu giữ khung hình yêu thích',
        },
      ],
    }),
    make('banner', 'editorial', {
      eyebrow: 'Cảm hứng',
      title: 'Mùa nắng',
      accent: 'dịu dàng bên người thương',
      description:
        'Ánh chiều, phố cây xanh và hai người đi cạnh nhau. Có những khoảnh khắc đẹp nhất khi ta quên mất ống kính đang ở đó.',
      image: '/demo/web-couple-park.jpg',
      imageAlt: 'Cặp đôi đi dạo trong nắng chiều',
      collageImages: [],
      cta: { label: 'Khám phá gói chụp', href: '/services' },
      meta: 'Ngoại cảnh · Studio · Theo yêu cầu',
      imageSide: 'right',
      background: 'deep',
    }),
    make('banner', 'editorial', {
      eyebrow: 'Về Lumora',
      title: 'Lumora studio',
      accent: 'kể chuyện bằng ánh sáng',
      description:
        'Chúng tôi yêu những biểu cảm tự nhiên, cử chỉ gần gũi và ánh sáng khiến bạn muốn nhìn lại thật lâu. Mỗi buổi chụp bắt đầu từ câu chuyện của riêng bạn.',
      image: '/demo/web-family-playful.jpg',
      imageAlt: '',
      collageImages: [
        '/demo/web-family-playful.jpg',
        '/demo/web-portrait-monochrome.jpg',
        '/demo/web-family-five.jpg',
        '/demo/web-family-five.jpg',
      ],
      cta: { label: 'Xem thư viện Lumora', href: '/portfolio' },
      meta: 'Chân dung · Gia đình · Concept',
      imageSide: 'right',
      background: 'deep',
    }),
    make(
      'services',
      'cards',
      {
        eyebrow: 'Dịch vụ',
        title: 'Chọn câu chuyện',
        accent: 'bạn muốn kể',
        description:
          'Từ chân dung riêng tư đến những cuộc gặp gỡ thân thương, hãy chọn buổi chụp bạn muốn dành cho mình.',
        limit: 6,
        cta: { label: 'Xem tất cả gói chụp →', href: '/services' },
      },
      { mode: 'auto', ids: [] },
    ),
    make(
      'gallery',
      'grid',
      {
        eyebrow: 'Thư viện ảnh',
        title: 'Cảm hứng',
        accent: 'qua từng khung hình',
        description: '',
        limit: 8,
        cta: { label: 'Xem toàn bộ thư viện →', href: '/portfolio' },
        imageRefs: [],
      },
      { mode: 'auto', ids: [] },
    ),
    make('commitments', 'numbered', {
      eyebrow: 'Ba điều Lumora giữ',
      title: 'Cam kết',
      accent: 'bằng việc làm',
      description: '',
      items: [
        {
          title: 'Chọn gói phù hợp',
          description:
            'Thời lượng, số ảnh và chi phí được thể hiện cùng mỗi gói để bạn dễ cân nhắc.',
          cta: { label: 'Tìm hiểu thêm →', href: '/services' },
        },
        {
          title: 'Dành thời gian cho bạn',
          description:
            'Chọn ngày chụp phù hợp và chia sẻ những điều bạn mong muốn ở bộ ảnh.',
          cta: { label: 'Tìm hiểu thêm →', href: '/booking' },
        },
        {
          title: 'Giữ trọn cảm xúc',
          description:
            'Từ lúc chuẩn bị đến khi chọn ảnh, điều quan trọng nhất vẫn là câu chuyện của bạn.',
          cta: { label: 'Tìm hiểu thêm →', href: '/portfolio' },
        },
      ],
    }),
    make(
      'pricing',
      'tiers',
      {
        eyebrow: 'Bảng giá · Trọn gói',
        title: 'Gói nào',
        accent: 'dành cho bạn?',
        description: 'Chọn gói phù hợp với câu chuyện bạn muốn kể.',
        featuredPackageId: null,
        ctaLabel: 'Đặt',
      },
      { mode: 'auto', ids: [] },
    ),
    make(
      'reviews',
      'cards',
      {
        eyebrow: 'Khách hàng nói gì',
        title: 'Cảm nhận thật',
        accent: 'sau buổi chụp',
        description: '',
        limit: 3,
      },
      { mode: 'auto', ids: [] },
    ),
    make(
      'stories',
      'cards',
      {
        eyebrow: 'Câu chuyện & bài viết',
        title: 'Hơn cả bộ ảnh',
        accent: 'là những câu chuyện',
        description: '',
        limit: 3,
      },
      { mode: 'auto', ids: [] },
    ),
    make('contact', 'studio', {
      eyebrow: 'Studio',
      title: 'Kết nối',
      accent: 'Lumora',
      description: '',
      visitEyebrow: 'Hẹn một buổi chụp',
      visitTitle: 'Một buổi chụp dành cho bạn',
      areasEyebrow: 'Khu vực phục vụ',
      areasTitle: 'Chụp tại nơi bạn chọn',
      areasDescription:
        'Chia sẻ địa điểm bạn mong muốn khi đặt lịch để Lumora chuẩn bị phù hợp.',
      bookingCta: { label: 'Đặt lịch', href: '/booking' },
      servicesCta: { label: 'Xem gói chụp', href: '/services' },
    }),
    make('finalCta', 'band', {
      eyebrow: 'Khi bạn sẵn sàng',
      title: 'Câu chuyện của bạn',
      accent: 'bắt đầu từ đây',
      description:
        'Chọn gói chụp và thời gian phù hợp. Lumora sẽ cùng bạn chuẩn bị để buổi chụp diễn ra thật thoải mái.',
      primaryCta: { label: 'Đặt lịch chụp →', href: '/booking' },
      secondaryCta: { label: 'Xem các gói chụp', href: '/services' },
    }),
  ] as WebsiteSection[];
  return {
    schemaVersion: 1,
    seo: {
      title: 'Lumora Studio — Những điều thân thương ở lại trong ảnh',
      description:
        'Khám phá những gói chụp chân dung, gia đình và sự kiện cùng Lumora. Chọn một ngày phù hợp để lưu giữ câu chuyện của riêng bạn.',
      ogTitle: '',
      ogDescription: '',
      ogImage: null,
      canonicalUrl: null,
      indexable: true,
    },
    sections: sections.map((item, position) => ({ ...item, position })),
  };
}
