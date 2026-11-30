import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, Prisma } from '../src/generated/prisma/client.js';
import { defaultHomePage } from '../src/modules/website/website.schema.js';
import { defaultWebsiteGlobal } from '../src/modules/website/website.service.js';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is required');
const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: url }),
});
try {
  const snapshot = defaultHomePage() as unknown as Prisma.InputJsonValue;
  const existing = await prisma.websitePage.findUnique({
    where: { slug: 'home' },
    select: { slug: true },
  });
  if (!existing) {
    await prisma.websitePage.create({
      data: {
        slug: 'home',
        title: 'Trang chủ',
        draft: snapshot,
        published: snapshot,
        revisions: {
          create: {
            version: 1,
            snapshot,
            note: 'Nội dung trang chủ trước Website Builder',
            publishedBy: null,
          },
        },
      },
    });
  }
  const studio = await prisma.studioSettings.findUnique({
    where: { id: 'lumora' },
  });
  if (
    studio &&
    (!studio.websiteNavigation ||
      !studio.websiteFooterLinks ||
      !studio.websiteFooterTagline)
  ) {
    await prisma.studioSettings.update({
      where: { id: 'lumora' },
      data: {
        websiteNavigation:
          studio.websiteNavigation ??
          (defaultWebsiteGlobal.navigation as Prisma.InputJsonValue),
        websiteFooterLinks:
          studio.websiteFooterLinks ??
          (defaultWebsiteGlobal.footerLinks as Prisma.InputJsonValue),
        websiteFooterTagline:
          studio.websiteFooterTagline ?? defaultWebsiteGlobal.footerTagline,
        websiteFooterNote:
          studio.websiteFooterNote ?? defaultWebsiteGlobal.footerNote,
      },
    });
  }
  console.info(
    existing
      ? 'Website Builder seed: kept existing page'
      : 'Website Builder seed: initialized home page',
  );
} finally {
  await prisma.$disconnect();
}
