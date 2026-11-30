import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../database/prisma.service.js';
import { PortfolioStorageService } from '../portfolio/portfolio-storage.service.js';
import {
  defaultHomePage,
  linkSchema,
  noMarkup,
  pageRegistry,
  pageSnapshotSchema,
  sectionRegistry,
  type WebsiteSnapshot,
} from './website.schema.js';
import { z } from 'zod';

const json = (value: unknown) => value as Prisma.InputJsonValue;
const globalSchema = z.strictObject({
  navigation: z
    .array(
      z.strictObject({
        label: z.string().trim().min(1).max(60).refine(noMarkup),
        href: linkSchema,
      }),
    )
    .max(12),
  footerLinks: z.strictObject({
    explore: z
      .array(
        z.strictObject({
          label: z.string().trim().min(1).max(60).refine(noMarkup),
          href: linkSchema,
        }),
      )
      .max(20),
    policies: z
      .array(
        z.strictObject({
          label: z.string().trim().min(1).max(60).refine(noMarkup),
          href: linkSchema,
        }),
      )
      .max(20),
    social: z
      .array(
        z.strictObject({
          label: z.string().trim().min(1).max(60).refine(noMarkup),
          href: z.url().refine((url) => url.startsWith('https://')),
        }),
      )
      .max(12),
  }),
  footerTagline: z.string().trim().max(240).refine(noMarkup),
  footerNote: z.string().trim().max(240).refine(noMarkup),
  studioName: z.string().trim().min(2).max(100).refine(noMarkup),
  logoUrl: z.union([
    z
      .url()
      .refine((url) => url.startsWith('https://') || url.startsWith('http://')),
    z.literal(''),
  ]),
  logoMediaId: z.uuid().nullable(),
  introduction: z.string().trim().max(5000).refine(noMarkup),
  address: z.string().trim().max(500).refine(noMarkup),
  contactEmail: z.union([z.email(), z.literal('')]),
  contactPhone: z.string().trim().max(30).refine(noMarkup),
});
export const defaultWebsiteGlobal = {
  navigation: [
    { label: 'Dịch vụ', href: '/services' },
    { label: 'Bảng giá', href: '/services' },
    { label: 'Thư viện', href: '/portfolio' },
    { label: 'Câu chuyện', href: '/blog' },
    { label: 'Cam kết', href: '/#cam-ket' },
    { label: 'Liên hệ', href: '/#lien-he' },
  ],
  footerLinks: {
    explore: [
      { label: 'Tất cả gói chụp', href: '/services' },
      { label: 'Thư viện ảnh', href: '/portfolio' },
      { label: 'Câu chuyện & bài viết', href: '/blog' },
      { label: 'Đặt lịch chụp', href: '/booking' },
      { label: 'Đơn của tôi', href: '/account/bookings' },
    ],
    policies: [
      { label: 'Bảng giá', href: '/services' },
      { label: 'Cam kết dịch vụ', href: '/#cam-ket' },
      { label: 'Liên hệ studio', href: '/#lien-he' },
    ],
    social: [],
  },
  footerTagline: 'Giữ lại những điều đáng nhớ',
  footerNote: 'Ảnh kể câu chuyện của bạn.',
};

@Injectable()
export class WebsiteService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: PortfolioStorageService,
  ) {}

  private page(slug: string) {
    if (!Object.hasOwn(pageRegistry, slug))
      throw new NotFoundException('Trang chưa được hỗ trợ.');
    return this.prisma.websitePage.findUnique({ where: { slug } });
  }

  private parse(value: unknown): WebsiteSnapshot {
    const result = pageSnapshotSchema.safeParse(value);
    if (!result.success)
      throw new BadRequestException({
        message: 'Cấu hình trang không hợp lệ.',
        errors: result.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      });
    const counts = new Map<string, number>();
    for (const section of result.data.sections)
      counts.set(section.type, (counts.get(section.type) ?? 0) + 1);
    for (const [type, count] of counts)
      if (
        count > 1 &&
        !sectionRegistry[type as keyof typeof sectionRegistry].repeatable
      )
        throw new BadRequestException(`Section ${type} chỉ được thêm một lần.`);
    return result.data;
  }

  async pages() {
    const rows = await this.prisma.websitePage.findMany({
      select: {
        slug: true,
        title: true,
        draftVersion: true,
        publishedVersion: true,
        updatedAt: true,
      },
    });
    return rows;
  }

  sectionTypes() {
    const defaults = defaultHomePage().sections;
    return Object.entries(sectionRegistry).map(([type, metadata]) => ({
      type,
      ...metadata,
      defaultSection: defaults.find((item) => item.type === type),
    }));
  }

  async draft(slug: string) {
    const row = await this.page(slug);
    if (!row)
      throw new NotFoundException(
        'Chưa khởi tạo nội dung trang. Hãy chạy db:seed:website.',
      );
    const snapshot = this.parse(row.draft);
    return {
      slug,
      title: row.title,
      version: row.draftVersion,
      publishedVersion: row.publishedVersion,
      snapshot,
      mediaUrls: await this.mediaUrls(snapshot),
    };
  }

  async publicPage(slug: string) {
    const row = await this.page(slug);
    if (!row) throw new NotFoundException('Trang chưa được xuất bản.');
    const snapshot = this.parse(row.published);
    const [data, mediaUrls, global] = await Promise.all([
      this.data(snapshot),
      this.mediaUrls(snapshot),
      this.global(),
    ]);
    return {
      slug,
      title: row.title,
      version: row.publishedVersion,
      snapshot,
      data,
      mediaUrls,
      global,
    };
  }

  async saveDraft(slug: string, value: unknown, expectedVersion: number) {
    if (!Number.isInteger(expectedVersion) || expectedVersion < 1)
      throw new BadRequestException('Phiên bản bản nháp không hợp lệ.');
    const snapshot = this.parse(value);
    await this.validateReferences(snapshot);
    const result = await this.prisma.websitePage.updateMany({
      where: { slug, draftVersion: expectedVersion },
      data: { draft: json(snapshot), draftVersion: { increment: 1 } },
    });
    if (!result.count)
      throw new ConflictException(
        'Bản nháp đã được quản trị viên khác thay đổi. Hãy tải lại trang.',
      );
    return this.draft(slug);
  }

  async publish(
    slug: string,
    expectedVersion: number,
    userId: string,
    note?: string,
  ) {
    if (!Number.isInteger(expectedVersion) || expectedVersion < 1)
      throw new BadRequestException('Phiên bản bản nháp không hợp lệ.');
    const current = await this.page(slug);
    if (!current) throw new NotFoundException('Không tìm thấy trang.');
    if (current.draftVersion !== expectedVersion)
      throw new ConflictException('Bản nháp đã thay đổi.');
    const snapshot = this.parse(current.draft);
    await this.validateReferences(snapshot);
    const next = current.publishedVersion + 1;
    await this.prisma.$transaction(async (tx) => {
      const updated = await tx.websitePage.updateMany({
        where: { slug, draftVersion: expectedVersion },
        data: { published: json(snapshot), publishedVersion: next },
      });
      if (!updated.count) throw new ConflictException('Bản nháp đã thay đổi.');
      await tx.websitePageRevision.create({
        data: {
          pageSlug: slug,
          version: next,
          snapshot: json(snapshot),
          publishedBy: userId,
          note: note?.trim() || null,
        },
      });
    });
    return { version: next };
  }

  async revisions(slug: string) {
    return this.prisma.websitePageRevision.findMany({
      where: { pageSlug: slug },
      select: {
        id: true,
        version: true,
        note: true,
        publishedBy: true,
        publishedAt: true,
      },
      orderBy: { version: 'desc' },
      take: 50,
    });
  }

  async revision(slug: string, version: number) {
    const row = await this.prisma.websitePageRevision.findUnique({
      where: { pageSlug_version: { pageSlug: slug, version } },
    });
    if (!row) throw new NotFoundException('Không tìm thấy phiên bản.');
    const snapshot = this.parse(row.snapshot);
    return {
      ...row,
      snapshot,
      mediaUrls: await this.mediaUrls(snapshot),
      data: await this.data(snapshot),
    };
  }

  async restore(slug: string, version: number, expectedVersion: number) {
    if (!Number.isInteger(expectedVersion) || expectedVersion < 1)
      throw new BadRequestException('Phiên bản bản nháp không hợp lệ.');
    await this.prisma.$transaction(async (tx) => {
      const revision = await tx.websitePageRevision.findUnique({
        where: { pageSlug_version: { pageSlug: slug, version } },
      });
      if (!revision) throw new NotFoundException('Không tìm thấy phiên bản.');
      const snapshot = this.parse(revision.snapshot);
      const result = await tx.websitePage.updateMany({
        where: { slug, draftVersion: expectedVersion },
        data: { draft: json(snapshot), draftVersion: { increment: 1 } },
      });
      if (!result.count) throw new ConflictException('Bản nháp đã thay đổi.');
    });
    return this.draft(slug);
  }

  async global() {
    const studio = await this.prisma.studioSettings.findUnique({
      where: { id: 'lumora' },
    });
    const logoAsset = studio?.websiteLogoMediaId
      ? await this.prisma.mediaAsset.findFirst({
          where: { id: studio.websiteLogoMediaId, status: 'READY' },
          select: { objectKey: true },
        })
      : null;
    const resolvedLogoUrl = logoAsset
      ? await this.storage.viewUrl(logoAsset.objectKey)
      : (studio?.logoUrl ?? '');
    return {
      studio,
      navigation:
        globalSchema.shape.navigation.safeParse(studio?.websiteNavigation)
          .data ?? defaultWebsiteGlobal.navigation,
      footerLinks:
        globalSchema.shape.footerLinks.safeParse(studio?.websiteFooterLinks)
          .data ?? defaultWebsiteGlobal.footerLinks,
      footerTagline:
        studio?.websiteFooterTagline ?? defaultWebsiteGlobal.footerTagline,
      footerNote: studio?.websiteFooterNote ?? defaultWebsiteGlobal.footerNote,
      studioName: studio?.name ?? 'Lumora',
      logoUrl: studio?.logoUrl ?? '',
      logoMediaId: studio?.websiteLogoMediaId ?? null,
      resolvedLogoUrl,
      introduction: studio?.introduction ?? '',
      address: studio?.address ?? '',
      contactEmail: studio?.contactEmail ?? '',
      contactPhone: studio?.contactPhone ?? '',
    };
  }

  async updateGlobal(value: unknown) {
    const result = globalSchema.safeParse(value);
    if (!result.success)
      throw new BadRequestException('Cấu hình Header/Footer không hợp lệ.');
    if (
      result.data.logoMediaId &&
      !(await this.prisma.mediaAsset.findFirst({
        where: { id: result.data.logoMediaId, status: 'READY' },
        select: { id: true },
      }))
    )
      throw new BadRequestException(
        'Ảnh logo không tồn tại hoặc chưa sẵn sàng.',
      );
    const data = {
      name: result.data.studioName,
      logoUrl: result.data.logoUrl || null,
      websiteLogoMediaId: result.data.logoMediaId,
      introduction: result.data.introduction || null,
      address: result.data.address || null,
      contactEmail: result.data.contactEmail || null,
      contactPhone: result.data.contactPhone || null,
      websiteNavigation: json(result.data.navigation),
      websiteFooterLinks: json(result.data.footerLinks),
      websiteFooterTagline: result.data.footerTagline,
      websiteFooterNote: result.data.footerNote,
    };
    await this.prisma.studioSettings.upsert({
      where: { id: 'lumora' },
      create: { id: 'lumora', ...data },
      update: data,
    });
    return this.global();
  }

  private async validateReferences(snapshot: WebsiteSnapshot) {
    const imageIds = new Set<string>();
    const sourceIds: Record<string, Set<string>> = {
      services: new Set(),
      pricing: new Set(),
      gallery: new Set(),
      stories: new Set(),
      reviews: new Set(),
    };
    for (const section of snapshot.sections) {
      if (section.type === 'hero') {
        for (const image of [
          section.config.backgroundImage,
          ...section.config.decorations.map((item) => item.image),
        ])
          if (image.startsWith('media:')) imageIds.add(image.slice(6));
      }
      if (section.type === 'banner')
        for (const image of [
          section.config.image,
          ...section.config.collageImages,
        ])
          if (image.startsWith('media:')) imageIds.add(image.slice(6));
      if (section.type === 'gallery')
        for (const image of section.config.imageRefs)
          if (image.startsWith('media:')) imageIds.add(image.slice(6));
      if (section.source?.mode === 'manual' && section.type in sourceIds)
        for (const id of section.source.ids) sourceIds[section.type].add(id);
    }
    if (snapshot.seo.ogImage?.startsWith('media:'))
      imageIds.add(snapshot.seo.ogImage.slice(6));
    if (imageIds.size) {
      const count = await this.prisma.mediaAsset.count({
        where: { id: { in: [...imageIds] }, status: 'READY' },
      });
      if (count !== imageIds.size)
        throw new BadRequestException(
          'Một số ảnh Media chưa sẵn sàng hoặc không tồn tại.',
        );
    }
    const featuredIds = snapshot.sections
      .filter((section) => section.type === 'pricing')
      .map((section) => section.config.featuredPackageId)
      .filter((id): id is string => Boolean(id));
    if (
      featuredIds.length &&
      (await this.prisma.servicePackage.count({
        where: { id: { in: featuredIds }, status: 'PUBLISHED' },
      })) !== featuredIds.length
    )
      throw new BadRequestException('Gói nổi bật không còn được công bố.');
    for (const [type, ids] of Object.entries(sourceIds)) {
      if (!ids.size) continue;
      const where = { id: { in: [...ids] } };
      const count =
        type === 'gallery'
          ? await this.prisma.portfolio.count({
              where: { ...where, status: 'APPROVED' },
            })
          : type === 'stories'
            ? await this.prisma.article.count({
                where: { ...where, status: 'PUBLISHED' },
              })
            : type === 'reviews'
              ? await this.prisma.bookingReview.count({
                  where: { ...where, status: 'APPROVED' },
                })
              : await this.prisma.servicePackage.count({
                  where: { ...where, status: 'PUBLISHED' },
                });
      if (count !== ids.size)
        throw new BadRequestException(
          `Nguồn dữ liệu ${type} chứa mục không tồn tại hoặc chưa được công bố.`,
        );
    }
  }

  private async mediaUrls(snapshot: WebsiteSnapshot) {
    const ids = new Set<string>();
    for (const section of snapshot.sections) {
      if (section.type === 'hero')
        for (const image of [
          section.config.backgroundImage,
          ...section.config.decorations.map((item) => item.image),
        ])
          if (image.startsWith('media:')) ids.add(image.slice(6));
      if (section.type === 'banner')
        for (const image of [
          section.config.image,
          ...section.config.collageImages,
        ])
          if (image.startsWith('media:')) ids.add(image.slice(6));
      if (section.type === 'gallery')
        for (const image of section.config.imageRefs)
          if (image.startsWith('media:')) ids.add(image.slice(6));
    }
    if (snapshot.seo.ogImage?.startsWith('media:'))
      ids.add(snapshot.seo.ogImage.slice(6));
    const assets = await this.prisma.mediaAsset.findMany({
      where: { id: { in: [...ids] }, status: 'READY' },
      select: { id: true, objectKey: true },
    });
    return Object.fromEntries(
      await Promise.all(
        assets.map(async (asset) => [
          `media:${asset.id}`,
          await this.storage.viewUrl(asset.objectKey),
        ]),
      ),
    );
  }

  private async data(snapshot: WebsiteSnapshot) {
    const [packages, portfolios, articles, reviews, studio] = await Promise.all(
      [
        this.prisma.servicePackage.findMany({
          where: { status: 'PUBLISHED', category: { isActive: true } },
          include: {
            category: { select: { id: true, slug: true, name: true } },
          },
          orderBy: [{ priceVnd: 'asc' }, { name: 'asc' }],
        }),
        this.prisma.portfolio.findMany({
          where: { status: 'APPROVED' },
          select: {
            id: true,
            slug: true,
            title: true,
            photos: {
              where: { status: 'READY' },
              select: { id: true, alt: true, objectKey: true },
              orderBy: { sortOrder: 'asc' },
              take: 1,
            },
          },
          orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }],
          take: 80,
        }),
        this.prisma.article.findMany({
          where: { status: 'PUBLISHED' },
          select: {
            id: true,
            slug: true,
            title: true,
            excerpt: true,
            coverAssetId: true,
          },
          orderBy: { createdAt: 'desc' },
          take: 80,
        }),
        this.prisma.bookingReview.findMany({
          where: { status: 'APPROVED' },
          select: {
            id: true,
            rating: true,
            title: true,
            body: true,
            adminResponse: true,
            createdAt: true,
            customer: { select: { name: true } },
            booking: { select: { packageNameSnapshot: true } },
          },
          orderBy: { createdAt: 'desc' },
          take: 80,
        }),
        this.prisma.studioSettings.findUnique({ where: { id: 'lumora' } }),
      ],
    );
    const portfolioData = await Promise.all(
      portfolios.map(async (item) => ({
        id: item.id,
        slug: item.slug,
        title: item.title,
        photos: await Promise.all(
          item.photos.map(async (photo) => ({
            id: photo.id,
            alt: photo.alt,
            url: await this.storage.viewUrl(photo.objectKey),
          })),
        ),
      })),
    );
    return {
      packages,
      portfolios: portfolioData,
      articles,
      reviews,
      studio,
      sectionSources: snapshot.sections.map((section) => ({
        id: section.id,
        source: section.source,
      })),
    };
  }
}
