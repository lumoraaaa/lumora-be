import { randomUUID } from 'node:crypto';
import type { Server as HttpServer } from 'node:http';
import { ConflictException, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { Prisma } from '../src/generated/prisma/client.js';
import { AppModule } from '../src/app.module.js';
import { PrismaService } from '../src/modules/database/prisma.service.js';
import { WebsiteService } from '../src/modules/website/website.service.js';
import {
  defaultHomePage,
  pageRegistry,
  pageSnapshotSchema,
} from '../src/modules/website/website.schema.js';

const slug = `builder-test-${randomUUID().slice(0, 8)}`;
const json = (value: unknown) => value as Prisma.InputJsonValue;

describe('Website Builder (e2e)', () => {
  let app: INestApplication<HttpServer>;
  let prisma: PrismaService;
  let website: WebsiteService;

  beforeAll(async () => {
    (pageRegistry as Record<string, { title: string }>)[slug] = {
      title: 'Trang thử nghiệm',
    };
    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = module.createNestApplication();
    app.setGlobalPrefix('api/v1');
    await app.init();
    prisma = app.get(PrismaService);
    website = app.get(WebsiteService);
    const snapshot = defaultHomePage();
    await prisma.websitePage.create({
      data: {
        slug,
        title: 'Trang thử nghiệm',
        draft: json(snapshot),
        published: json(snapshot),
      },
    });
  });

  afterAll(async () => {
    await prisma.websitePageRevision.deleteMany({ where: { pageSlug: slug } });
    await prisma.websitePage.deleteMany({ where: { slug } });
    delete (pageRegistry as Record<string, { title: string }>)[slug];
    await app.close();
  });

  it('rejects markup, unsafe links and malformed section structure', () => {
    const page = defaultHomePage();
    const unsafe = structuredClone(page);
    unsafe.sections[0].config = {
      ...unsafe.sections[0].config,
      eyebrow: '<script>alert(1)</script>',
    } as (typeof unsafe.sections)[0]['config'];
    expect(pageSnapshotSchema.safeParse(unsafe).success).toBe(false);
    const link = structuredClone(page);
    link.sections[0].config = {
      ...link.sections[0].config,
      primaryCta: { label: 'Xem', href: 'javascript:alert(1)' },
    } as (typeof link.sections)[0]['config'];
    expect(pageSnapshotSchema.safeParse(link).success).toBe(false);
    const repeated = structuredClone(page);
    repeated.sections.push({
      ...repeated.sections[0],
      id: randomUUID(),
      position: repeated.sections.length,
    });
    expect(pageSnapshotSchema.safeParse(repeated).success).toBe(false);
  });

  it('never exposes a draft through the public endpoint and denies anonymous admin access', async () => {
    await request(app.getHttpServer())
      .get(`/api/v1/admin/website-builder/pages/${slug}/draft`)
      .expect(401);
    const before = await request(app.getHttpServer())
      .get(`/api/v1/website/pages/${slug}`)
      .expect(200);
    const originalTitle = before.body.snapshot.seo.title;
    const draft = await website.draft(slug);
    const changed = structuredClone(draft.snapshot);
    changed.seo.title = 'Bản nháp riêng tư';
    changed.sections[1].visible = false;
    changed.sections[2].position = 3;
    changed.sections[3].position = 2;
    [changed.sections[2], changed.sections[3]] = [
      changed.sections[3],
      changed.sections[2],
    ];
    const saved = await website.saveDraft(slug, changed, draft.version);
    expect(saved.snapshot.seo.title).toBe('Bản nháp riêng tư');
    const publicPage = await request(app.getHttpServer())
      .get(`/api/v1/website/pages/${slug}`)
      .expect(200);
    expect(publicPage.body.snapshot.seo.title).toBe(originalTitle);
    expect(JSON.stringify(publicPage.body)).not.toContain('Bản nháp riêng tư');
    await expect(
      website.saveDraft(slug, changed, draft.version),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('publishes atomically, creates an immutable revision and restores it as draft', async () => {
    const draft = await website.draft(slug);
    const published = await website.publish(
      slug,
      draft.version,
      randomUUID(),
      'Kiểm tra xuất bản',
    );
    expect(published.version).toBe(2);
    const publicPage = await website.publicPage(slug);
    expect(publicPage.snapshot.seo.title).toBe('Bản nháp riêng tư');
    expect(publicPage.snapshot.sections[1].visible).toBe(false);
    const revision = await website.revision(slug, 2);
    expect(revision.snapshot.seo.title).toBe('Bản nháp riêng tư');
    const next = structuredClone(draft.snapshot);
    next.seo.title = 'Bản nháp tiếp theo';
    const saved = await website.saveDraft(slug, next, draft.version);
    const restored = await website.restore(slug, 2, saved.version);
    expect(restored.snapshot.seo.title).toBe('Bản nháp riêng tư');
    expect((await website.publicPage(slug)).snapshot.seo.title).toBe(
      'Bản nháp riêng tư',
    );
    expect((await website.revision(slug, 2)).snapshot.seo.title).toBe(
      'Bản nháp riêng tư',
    );
  });
});
