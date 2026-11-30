import { randomUUID } from 'node:crypto';
import cookieParser from 'cookie-parser';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { Server as HttpServer } from 'node:http';
import { AppModule } from '../src/app.module.js';
import { AuthRateLimitService } from '../src/modules/auth/auth-rate-limit.service.js';
import { hashPassword } from '../src/modules/auth/password.js';
import { PrismaService } from '../src/modules/database/prisma.service.js';
import { PortfolioStorageService } from '../src/modules/portfolio/portfolio-storage.service.js';

describe('Portfolio permissions and storage (e2e)', () => {
  let app: INestApplication<HttpServer>;
  let prisma: PrismaService;
  const unique = randomUUID().slice(0, 8);
  const email = (role: string) => `portfolio-${role}-${unique}@example.test`;
  const slug = `portfolio-test-${unique}`;
  const password = 'PortfolioTestPassword2026!';
  let portfolioId = '';

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.use(cookieParser());
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
    prisma = app.get(PrismaService);
    vi.spyOn(app.get(AuthRateLimitService), 'check').mockResolvedValue();
    for (const [role, name] of [
      ['ADMIN', 'Admin'],
      ['PHOTOGRAPHER', 'Photo A'],
      ['PHOTOGRAPHER', 'Photo B'],
    ] as const) {
      const index =
        name === 'Photo B' ? 'b' : name === 'Photo A' ? 'a' : 'admin';
      await prisma.user.create({
        data: {
          email: email(index),
          name,
          role,
          status: 'ACTIVE',
          passwordHash: await hashPassword(password),
          ...(role === 'PHOTOGRAPHER'
            ? { photographer: { create: { displayName: name } } }
            : {}),
        },
      });
    }
  });

  afterAll(async () => {
    if (portfolioId) {
      const photos = await prisma.portfolioPhoto.findMany({
        where: { portfolioId },
        select: { objectKey: true },
      });
      const storage = app.get(PortfolioStorageService);
      await Promise.all(photos.map((photo) => storage.remove(photo.objectKey)));
      await prisma.portfolio.deleteMany({ where: { id: portfolioId } });
    }
    await prisma.photographerProfile.deleteMany({
      where: { user: { email: { in: [email('a'), email('b')] } } },
    });
    await prisma.user.deleteMany({
      where: { email: { in: [email('admin'), email('a'), email('b')] } },
    });
    await app.close();
  });

  it('keeps drafts private, enforces owner, validates upload, and publishes only after approval', async () => {
    const server = app.getHttpServer();
    const admin = request.agent(server);
    const a = request.agent(server);
    const b = request.agent(server);
    for (const [agent, name] of [
      [admin, 'admin'],
      [a, 'a'],
      [b, 'b'],
    ] as const) {
      await agent
        .post('/api/v1/auth/login')
        .send({ email: email(name), password })
        .expect(200);
    }
    const created = await a
      .post('/api/v1/staff/portfolios')
      .send({ slug, title: 'Chân dung thử nghiệm' })
      .expect(201);
    portfolioId = created.body.id;
    await request(server).get(`/api/v1/portfolios/${slug}`).expect(404);
    const drafts = await request(server)
      .get(`/api/v1/portfolios?q=${slug}`)
      .expect(200);
    expect(drafts.body.total).toBe(0);
    await b.get(`/api/v1/staff/portfolios/${portfolioId}`).expect(404);
    await b
      .patch(`/api/v1/staff/portfolios/${portfolioId}`)
      .send({ title: 'Sai quyền' })
      .expect(404);
    await b
      .post(`/api/v1/staff/portfolios/${portfolioId}/photos/upload-url`)
      .send({ fileName: 'a.png', contentType: 'image/png', sizeBytes: 12 })
      .expect(404);
    await a
      .post(`/api/v1/staff/portfolios/${portfolioId}/photos/upload-url`)
      .send({
        fileName: 'bad.svg',
        contentType: 'image/svg+xml',
        sizeBytes: 12,
      })
      .expect(400);
    await a
      .post(`/api/v1/staff/portfolios/${portfolioId}/photos/upload-url`)
      .send({
        fileName: 'large.png',
        contentType: 'image/png',
        sizeBytes: 10 * 1024 * 1024 + 1,
      })
      .expect(400);
    await admin
      .patch(`/api/v1/admin/portfolios/${portfolioId}/status`)
      .send({ status: 'APPROVED' })
      .expect(400);

    const invalid = await a
      .post(`/api/v1/staff/portfolios/${portfolioId}/photos/upload-url`)
      .send({ fileName: 'fake.png', contentType: 'image/png', sizeBytes: 12 })
      .expect(201);
    await a
      .post(
        `/api/v1/staff/portfolios/${portfolioId}/photos/${invalid.body.photoId}/complete`,
      )
      .expect(400);
    await fetch(invalid.body.uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': 'image/png' },
      body: new Uint8Array(12),
    });
    await a
      .post(
        `/api/v1/staff/portfolios/${portfolioId}/photos/${invalid.body.photoId}/complete`,
      )
      .expect(400);

    const png = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]);
    const mismatch = await a
      .post(`/api/v1/staff/portfolios/${portfolioId}/photos/upload-url`)
      .send({
        fileName: 'mismatch.png',
        contentType: 'image/png',
        sizeBytes: png.length + 1,
      })
      .expect(201);
    await fetch(mismatch.body.uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': 'image/png' },
      body: png,
    });
    await a
      .post(
        `/api/v1/staff/portfolios/${portfolioId}/photos/${mismatch.body.photoId}/complete`,
      )
      .expect(400);
    const valid = await a
      .post(`/api/v1/staff/portfolios/${portfolioId}/photos/upload-url`)
      .send({
        fileName: 'valid.png',
        contentType: 'image/png',
        sizeBytes: png.length,
      })
      .expect(201);
    const put = await fetch(valid.body.uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': 'image/png' },
      body: png,
    });
    expect(put.ok).toBe(true);
    await b
      .post(
        `/api/v1/staff/portfolios/${portfolioId}/photos/${valid.body.photoId}/complete`,
      )
      .expect(404);
    await a
      .post(
        `/api/v1/staff/portfolios/${portfolioId}/photos/${valid.body.photoId}/complete`,
      )
      .expect(201);
    await request(server).get(`/api/v1/portfolios/${slug}`).expect(404);
    await admin
      .patch(`/api/v1/admin/portfolios/${portfolioId}/status`)
      .send({ status: 'APPROVED' })
      .expect(200);
    const publicItem = await request(server)
      .get(`/api/v1/portfolios/${slug}`)
      .expect(200);
    expect(publicItem.body.photos).toHaveLength(1);
    expect(publicItem.body.photos[0].url).toMatch(/^http/);
    expect((await fetch(publicItem.body.photos[0].url)).ok).toBe(true);
    const published = await request(server)
      .get(`/api/v1/portfolios?q=${slug}`)
      .expect(200);
    expect(published.body.total).toBe(1);
    await admin
      .patch(`/api/v1/admin/portfolios/${portfolioId}/status`)
      .send({ status: 'HIDDEN' })
      .expect(200);
    await request(server).get(`/api/v1/portfolios/${slug}`).expect(404);
    const hidden = await request(server)
      .get(`/api/v1/portfolios?q=${slug}`)
      .expect(200);
    expect(hidden.body.total).toBe(0);
  });
});
