import { randomUUID } from 'node:crypto';
import cookieParser from 'cookie-parser';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types';
import { Prisma } from '../src/generated/prisma/client.js';
import { AppModule } from '../src/app.module.js';
import { AuthRateLimitService } from '../src/modules/auth/auth-rate-limit.service.js';
import { hashPassword } from '../src/modules/auth/password.js';
import { PrismaService } from '../src/modules/database/prisma.service.js';

const WEEKDAYS = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
];

describe('Customer booking and hold (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const suffix = randomUUID().slice(0, 8);
  const email = (name: string) => `booking-${name}-${suffix}@example.test`;
  const password = 'BookingTest2026!';
  const day = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
  const weekday = new Date(`${day}T12:00:00Z`).getUTCDay();
  const startAt = new Date(`${day}T04:00:00+07:00`).toISOString();
  let studioBefore: { openingHours: unknown } | null = null;
  let categoryId = '';
  let packageId = '';
  let addOnId = '';
  let customerAId = '';
  let customerBId = '';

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

    studioBefore = await prisma.studioSettings.findUnique({
      where: { id: 'lumora' },
      select: { openingHours: true },
    });
    const previous = studioBefore?.openingHours;
    const hours =
      previous && typeof previous === 'object' && !Array.isArray(previous)
        ? (previous as Record<string, unknown>)
        : {};
    await prisma.studioSettings.upsert({
      where: { id: 'lumora' },
      create: {
        id: 'lumora',
        openingHours: { [WEEKDAYS[weekday]]: '04:00-07:00' },
      },
      update: {
        openingHours: { ...hours, [WEEKDAYS[weekday]]: '04:00-07:00' },
      },
    });
    const category = await prisma.serviceCategory.create({
      data: { slug: `booking-test-${suffix}`, name: 'Booking test' },
    });
    categoryId = category.id;
    const item = await prisma.servicePackage.create({
      data: {
        categoryId,
        slug: `booking-test-${suffix}`,
        name: 'Gói thử lịch',
        priceVnd: 1_000_000,
        durationMinutes: 60,
        deliveredPhotoCount: 10,
        editedPhotoCount: 2,
        depositPercent: 30,
        status: 'PUBLISHED',
      },
    });
    packageId = item.id;
    for (const name of ['a', 'b', 'photographer', 'admin'] as const) {
      const user = await prisma.user.create({
        data: {
          name,
          email: email(name),
          role:
            name === 'photographer'
              ? 'PHOTOGRAPHER'
              : name === 'admin'
                ? 'ADMIN'
                : 'CUSTOMER',
          status: 'ACTIVE',
          passwordHash: await hashPassword(password),
          ...(name === 'photographer'
            ? {
                photographer: {
                  create: {
                    displayName: 'Test photographer',
                    weeklyHours: {
                      create: [
                        { weekday, startMinute: 4 * 60, endMinute: 7 * 60 },
                      ],
                    },
                  },
                },
              }
            : {}),
        },
      });
      if (name === 'a') customerAId = user.id;
      if (name === 'b') customerBId = user.id;
    }
  });

  afterAll(async () => {
    await prisma.shootBooking.deleteMany({
      where: { customerId: { in: [customerAId, customerBId] } },
    });
    if (addOnId) await prisma.serviceAddOn.delete({ where: { id: addOnId } });
    await prisma.photographerProfile.deleteMany({
      where: { user: { email: email('photographer') } },
    });
    await prisma.user.deleteMany({
      where: {
        email: {
          in: [email('a'), email('b'), email('photographer'), email('admin')],
        },
      },
    });
    await prisma.servicePackage.deleteMany({ where: { id: packageId } });
    await prisma.serviceCategory.deleteMany({ where: { id: categoryId } });
    if (studioBefore) {
      await prisma.studioSettings.update({
        where: { id: 'lumora' },
        data: {
          openingHours:
            studioBefore.openingHours === null
              ? Prisma.DbNull
              : (studioBefore.openingHours as Prisma.InputJsonValue),
        },
      });
    } else {
      await prisma.studioSettings.delete({ where: { id: 'lumora' } });
    }
    await app.close();
  });

  it('keeps one resource exclusive, preserves snapshots, expires holds and scopes access', async () => {
    const server = app.getHttpServer();
    const a = request.agent(server);
    const b = request.agent(server);
    const admin = request.agent(server);
    for (const [agent, name] of [
      [a, 'a'],
      [b, 'b'],
    ] as const) {
      await agent
        .post('/api/v1/auth/login')
        .send({ email: email(name), password })
        .expect(200);
    }
    await admin
      .post('/api/v1/auth/login')
      .send({ email: email('admin'), password })
      .expect(200);
    const addOn = await admin
      .post(`/api/v1/admin/packages/${packageId}/add-ons`)
      .send({ name: 'Trang điểm', priceVnd: 250_000 })
      .expect(201);
    addOnId = addOn.body.id;
    const catalog = await request(server).get('/api/v1/packages').expect(200);
    expect(
      catalog.body.find((item: { id: string }) => item.id === packageId).addOns,
    ).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: addOnId })]),
    );
    const payload = {
      packageId,
      addOnIds: [addOnId],
      startAt,
      location: 'Studio',
      note: 'Ảnh chân dung',
      idempotencyKey: `test-${suffix}-one`,
    };
    const first = await a.post('/api/v1/bookings').send(payload).expect(201);
    expect(first.body.status).toBe('PENDING_DEPOSIT');
    expect(first.body.basePriceSnapshotVnd).toBe(1_000_000);
    expect(first.body.priceSnapshotVnd).toBe(1_250_000);
    expect(first.body.depositSnapshotVnd).toBe(375_000);
    expect(first.body.addOns).toEqual([
      expect.objectContaining({
        addOnId,
        nameSnapshot: 'Trang điểm',
        priceSnapshotVnd: 250_000,
      }),
    ]);
    await a
      .post('/api/v1/bookings')
      .send({
        ...payload,
        addOnIds: [addOnId, addOnId],
        idempotencyKey: `test-${suffix}-duplicate`,
      })
      .expect(400);
    expect(first.body.code).toMatch(/^LM-/);
    expect(new Date(first.body.holdExpiresAt).getTime()).toBeGreaterThan(
      Date.now(),
    );
    const replay = await a.post('/api/v1/bookings').send(payload).expect(201);
    expect(replay.body.id).toBe(first.body.id);
    await a
      .post('/api/v1/bookings')
      .send({ ...payload, location: 'Nơi khác' })
      .expect(409);
    await b
      .post('/api/v1/bookings')
      .send({ ...payload, idempotencyKey: `test-${suffix}-two` })
      .expect(409);
    await b.get(`/api/v1/bookings/${first.body.id}`).expect(404);
    const own = await a.get('/api/v1/me/bookings').expect(200);
    expect(own.body.rows).toHaveLength(1);
    await prisma.servicePackage.update({
      where: { id: packageId },
      data: { priceVnd: 2_000_000 },
    });
    await admin
      .patch(`/api/v1/admin/packages/${packageId}/add-ons/${addOnId}`)
      .send({ name: 'Trang điểm mới', priceVnd: 400_000, isActive: false })
      .expect(200);
    expect(
      (await a.get(`/api/v1/bookings/${first.body.id}`).expect(200)).body
        .priceSnapshotVnd,
    ).toBe(1_250_000);
    expect(
      (await a.get(`/api/v1/bookings/${first.body.id}`).expect(200)).body
        .addOns[0],
    ).toEqual(
      expect.objectContaining({
        nameSnapshot: 'Trang điểm',
        priceSnapshotVnd: 250_000,
      }),
    );
    await b
      .post('/api/v1/bookings')
      .send({
        ...payload,
        startAt: new Date(`${day}T05:00:00+07:00`).toISOString(),
        idempotencyKey: `test-${suffix}-invalid`,
      })
      .expect(400);

    await prisma.shootBooking.update({
      where: { id: first.body.id },
      data: { holdExpiresAt: new Date(Date.now() - 1000) },
    });
    await prisma.resourceHold.update({
      where: { bookingId: first.body.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    expect(
      (await a.get(`/api/v1/bookings/${first.body.id}`).expect(200)).body
        .status,
    ).toBe('EXPIRED');
    const second = await b
      .post('/api/v1/bookings')
      .send({ ...payload, addOnIds: [], idempotencyKey: `test-${suffix}-two` })
      .expect(201);
    expect(second.body.priceSnapshotVnd).toBe(2_000_000);
    expect(second.body.depositSnapshotVnd).toBe(600_000);
    await a.get(`/api/v1/bookings/${second.body.id}`).expect(404);
    const cancelled = await b
      .post(`/api/v1/bookings/${second.body.id}/cancel`)
      .send({ reason: 'Đổi kế hoạch' })
      .expect(201);
    expect(cancelled.body.status).toBe('CANCELLED');
    expect(
      (
        await prisma.resourceHold.findUniqueOrThrow({
          where: { bookingId: second.body.id },
        })
      ).releasedAt,
    ).not.toBeNull();
    const concurrent = await Promise.all([
      a.post('/api/v1/bookings').send({
        ...payload,
        addOnIds: [],
        idempotencyKey: `test-${suffix}-three`,
      }),
      b.post('/api/v1/bookings').send({
        ...payload,
        addOnIds: [],
        idempotencyKey: `test-${suffix}-four`,
      }),
    ]);
    expect(concurrent.map((result) => result.status).sort()).toEqual([
      201, 409,
    ]);
    const winner = concurrent.find((result) => result.status === 201);
    await admin
      .patch(`/api/v1/admin/bookings/${winner?.body.id}/status`)
      .send({ status: 'CANCELLED' })
      .expect(200);
    const released = await prisma.resourceHold.findUniqueOrThrow({
      where: { bookingId: winner?.body.id as string },
    });
    expect(released.releasedAt).not.toBeNull();
  });
});
