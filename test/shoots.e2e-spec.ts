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

describe('Photographer workspace (e2e)', () => {
  let app: INestApplication<HttpServer>;
  let prisma: PrismaService;
  const suffix = randomUUID().slice(0, 8);
  const email = (name: string) => `shoot-${name}-${suffix}@example.test`;
  const password = 'PhotographerTest2026!';
  let profileId = '';
  let profileBId = '';
  let bookingId = '';
  let reassignBookingId = '';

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
    for (const [name, role] of [
      ['admin', 'ADMIN'],
      ['a', 'PHOTOGRAPHER'],
      ['b', 'PHOTOGRAPHER'],
    ] as const) {
      const user = await prisma.user.create({
        data: {
          name,
          email: email(name),
          role,
          status: 'ACTIVE',
          passwordHash: await hashPassword(password),
          ...(role === 'PHOTOGRAPHER'
            ? { photographer: { create: { displayName: name } } }
            : {}),
        },
        include: { photographer: true },
      });
      if (name === 'a') profileId = user.photographer!.id;
      if (name === 'b') profileBId = user.photographer!.id;
    }
  });

  afterAll(async () => {
    if (bookingId) {
      const photos = await prisma.shootPhoto.findMany({
        where: { bookingId },
        select: { objectKey: true },
      });
      const storage = app.get(PortfolioStorageService);
      await Promise.all(photos.map((photo) => storage.remove(photo.objectKey)));
      await prisma.shootBooking.deleteMany({ where: { id: bookingId } });
    }
    if (reassignBookingId)
      await prisma.shootBooking.delete({ where: { id: reassignBookingId } });
    await prisma.photographerProfile.deleteMany({
      where: { user: { email: { in: [email('a'), email('b')] } } },
    });
    await prisma.user.deleteMany({
      where: { email: { in: [email('admin'), email('a'), email('b')] } },
    });
    await app.close();
  });

  it('keeps schedules and private jobs scoped, rejects overlaps, and requires a replacement for revisions', async () => {
    const server = app.getHttpServer();
    const admin = request.agent(server);
    const a = request.agent(server);
    const b = request.agent(server);
    for (const [agent, name] of [
      [admin, 'admin'],
      [a, 'a'],
      [b, 'b'],
    ] as const)
      await agent
        .post('/api/v1/auth/login')
        .send({ email: email(name), password })
        .expect(200);

    const start = new Date(Date.now() + 3 * 86400000);
    start.setUTCHours(7, 0, 0, 0);
    const end = new Date(start.getTime() + 2 * 3600000);
    const weekday = new Date(start.getTime() + 7 * 3600000).getUTCDay();
    await a
      .patch('/api/v1/staff/schedule/weekly')
      .send({ slots: [{ weekday, startMinute: 9 * 60, endMinute: 17 * 60 }] })
      .expect(200);
    await b.get('/api/v1/staff/schedule').expect(200);
    await admin.get('/api/v1/staff/schedule').expect(403);
    const block = await a
      .post('/api/v1/staff/schedule/blocks')
      .send({
        startAt: start.toISOString(),
        endAt: end.toISOString(),
        reason: 'Bận riêng',
      })
      .expect(201);
    expect(block.body.blocks).toHaveLength(1);
    await admin
      .post('/api/v1/admin/bookings')
      .send({
        photographerId: profileId,
        customerName: 'Khách thử',
        location: 'Studio',
        startAt: start.toISOString(),
        endAt: end.toISOString(),
      })
      .expect(400);
    await a
      .delete(`/api/v1/staff/schedule/blocks/${block.body.blocks[0].id}`)
      .expect(200);

    const created = await admin
      .post('/api/v1/admin/bookings')
      .send({
        photographerId: profileId,
        customerName: 'Khách thử',
        location: 'Studio',
        startAt: start.toISOString(),
        endAt: end.toISOString(),
      })
      .expect(201);
    bookingId = created.body.id;
    await admin
      .post('/api/v1/admin/bookings')
      .send({
        photographerId: profileId,
        customerName: 'Trùng giờ',
        location: 'Studio',
        startAt: start.toISOString(),
        endAt: end.toISOString(),
      })
      .expect(400);
    await b.get(`/api/v1/staff/bookings/${bookingId}`).expect(404);
    await b
      .patch(`/api/v1/staff/bookings/${bookingId}/status`)
      .send({ status: 'IN_PROGRESS' })
      .expect(404);
    await a
      .patch('/api/v1/staff/schedule/weekly')
      .send({ slots: [] })
      .expect(400);
    await a
      .post('/api/v1/staff/schedule/blocks')
      .send({ startAt: start.toISOString(), endAt: end.toISOString() })
      .expect(409);
    const list = await a.get('/api/v1/staff/bookings').expect(200);
    expect(
      list.body.rows.some((row: { id: string }) => row.id === bookingId),
    ).toBe(true);
    await b
      .get('/api/v1/staff/bookings')
      .expect(200)
      .then((response) => expect(response.body.total).toBe(0));
    await a
      .patch(`/api/v1/staff/bookings/${bookingId}/status`)
      .send({ status: 'DELIVERED' })
      .expect(400);
    await a
      .patch(`/api/v1/staff/bookings/${bookingId}/status`)
      .send({ status: 'IN_PROGRESS' })
      .expect(400);
    // The shoot day arrives: work can only start close to the appointment.
    await prisma.shootBooking.update({
      where: { id: bookingId },
      data: {
        startAt: new Date(Date.now() + 30 * 60000),
        endAt: new Date(Date.now() + 150 * 60000),
      },
    });
    for (const status of ['IN_PROGRESS', 'SHOT', 'EDITING'])
      await a
        .patch(`/api/v1/staff/bookings/${bookingId}/status`)
        .send({ status })
        .expect(200);
    await a
      .patch(`/api/v1/staff/bookings/${bookingId}/status`)
      .send({ status: 'DELIVERED' })
      .expect(400);

    const png = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]);
    async function upload() {
      const started = await a
        .post(`/api/v1/staff/bookings/${bookingId}/photos/upload-url`)
        .send({
          fileName: 'image.png',
          contentType: 'image/png',
          sizeBytes: png.length,
          kind: 'FINAL',
        })
        .expect(201);
      expect(
        (
          await fetch(started.body.uploadUrl, {
            method: 'PUT',
            headers: { 'Content-Type': 'image/png' },
            body: png,
          })
        ).ok,
      ).toBe(true);
      await a
        .post(
          `/api/v1/staff/bookings/${bookingId}/photos/${started.body.photoId}/complete`,
        )
        .expect(201);
      return started.body.photoId as string;
    }
    const original = await upload();
    await b
      .get(`/api/v1/staff/bookings/${bookingId}/photos/${original}/url`)
      .expect(404);
    await a
      .get(`/api/v1/staff/bookings/${bookingId}/photos/${original}/url`)
      .expect(200);
    await a
      .patch(`/api/v1/staff/bookings/${bookingId}/status`)
      .send({ status: 'DELIVERED' })
      .expect(200);
    await admin
      .post(`/api/v1/admin/bookings/${bookingId}/photos/${original}/revision`)
      .send({ note: 'Chỉnh lại tông màu' })
      .expect(201);
    await a
      .patch(`/api/v1/staff/bookings/${bookingId}/photos/${original}/resolve`)
      .expect(400);
    await a
      .patch(`/api/v1/staff/bookings/${bookingId}/status`)
      .send({ status: 'DELIVERED' })
      .expect(400);
    await upload();
    await a
      .patch(`/api/v1/staff/bookings/${bookingId}/photos/${original}/resolve`)
      .expect(200);
    await a
      .patch(`/api/v1/staff/bookings/${bookingId}/status`)
      .send({ status: 'DELIVERED' })
      .expect(200);
    await admin
      .patch(`/api/v1/admin/bookings/${bookingId}/status`)
      .send({ status: 'COMPLETED' })
      .expect(200);
  });

  it('reassigns only to an available photographer and transfers staff access', async () => {
    const server = app.getHttpServer();
    const admin = request.agent(server);
    const a = request.agent(server);
    const b = request.agent(server);
    for (const [agent, name] of [
      [admin, 'admin'],
      [a, 'a'],
      [b, 'b'],
    ] as const)
      await agent
        .post('/api/v1/auth/login')
        .send({ email: email(name), password })
        .expect(200);
    const start = new Date(Date.now() + 3 * 86_400_000);
    start.setUTCHours(4, 0, 0, 0);
    const end = new Date(start.getTime() + 2 * 3_600_000);
    const weekday = new Date(start.getTime() + 7 * 3_600_000).getUTCDay();
    await b
      .patch('/api/v1/staff/schedule/weekly')
      .send({ slots: [{ weekday, startMinute: 9 * 60, endMinute: 17 * 60 }] })
      .expect(200);
    const created = await admin
      .post('/api/v1/admin/bookings')
      .send({
        photographerId: profileId,
        customerName: 'Khách đổi nhiếp ảnh gia',
        location: 'Studio',
        startAt: start.toISOString(),
        endAt: end.toISOString(),
      })
      .expect(201);
    reassignBookingId = created.body.id;
    const blocked = await b
      .post('/api/v1/staff/schedule/blocks')
      .send({
        startAt: start.toISOString(),
        endAt: end.toISOString(),
        reason: 'Bận riêng',
      })
      .expect(201);
    expect(
      (
        await admin
          .get(
            `/api/v1/admin/bookings/${reassignBookingId}/available-photographers`,
          )
          .expect(200)
      ).body.some((candidate: { id: string }) => candidate.id === profileBId),
    ).toBe(false);
    await admin
      .patch(`/api/v1/admin/bookings/${reassignBookingId}/photographer`)
      .send({ photographerId: profileBId, reason: 'Thay người phụ trách' })
      .expect(409);
    await b
      .delete(`/api/v1/staff/schedule/blocks/${blocked.body.blocks[0].id}`)
      .expect(200);
    const candidates = await admin
      .get(
        `/api/v1/admin/bookings/${reassignBookingId}/available-photographers`,
      )
      .expect(200);
    expect(
      candidates.body.some(
        (candidate: { id: string }) => candidate.id === profileBId,
      ),
    ).toBe(true);
    await b
      .patch(`/api/v1/admin/bookings/${reassignBookingId}/photographer`)
      .send({ photographerId: profileBId, reason: 'Không có quyền' })
      .expect(403);
    const reassigned = await admin
      .patch(`/api/v1/admin/bookings/${reassignBookingId}/photographer`)
      .send({ photographerId: profileBId, reason: 'Khách muốn đổi người chụp' })
      .expect(200);
    expect(reassigned.body.status).toBe('ASSIGNED');
    expect(reassigned.body.photographer.id).toBe(profileBId);
    expect(reassigned.body.history.at(-1).reason).toContain(
      'Khách muốn đổi người chụp',
    );
    await a.get(`/api/v1/staff/bookings/${reassignBookingId}`).expect(404);
    await b.get(`/api/v1/staff/bookings/${reassignBookingId}`).expect(200);
    await admin
      .post('/api/v1/admin/bookings')
      .send({
        photographerId: profileBId,
        customerName: 'Trùng lịch sau đổi người',
        location: 'Studio',
        startAt: start.toISOString(),
        endAt: end.toISOString(),
      })
      .expect(400);
  });
});
