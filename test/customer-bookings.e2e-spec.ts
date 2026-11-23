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
import { signSandboxWebhook } from '../src/modules/payments/sandbox-provider.js';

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
  let studioBefore: {
    openingHours: unknown;
    bookingBufferMinutes: number;
    rescheduleCutoffHours: number;
  } | null = null;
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
      select: {
        openingHours: true,
        bookingBufferMinutes: true,
        rescheduleCutoffHours: true,
      },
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
        rescheduleCutoffHours: 0,
        bookingBufferMinutes: 0,
        openingHours: { [WEEKDAYS[weekday]]: '04:00-07:00' },
      },
      update: {
        openingHours: { ...hours, [WEEKDAYS[weekday]]: '04:00-07:00' },
        rescheduleCutoffHours: 0,
        bookingBufferMinutes: 0,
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
    const payments = await prisma.payment.findMany({
      where: { booking: { customerId: { in: [customerAId, customerBId] } } },
      select: { id: true },
    });
    const paymentIds = payments.map((payment) => payment.id);
    await prisma.refund.deleteMany({
      where: { paymentId: { in: paymentIds } },
    });
    await prisma.paymentTransaction.deleteMany({
      where: { paymentId: { in: paymentIds } },
    });
    await prisma.payment.deleteMany({ where: { id: { in: paymentIds } } });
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
          rescheduleCutoffHours: studioBefore.rescheduleCutoffHours,
          bookingBufferMinutes: studioBefore.bookingBufferMinutes,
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

  it('keeps the old slot during review, rejects conflicts, restores previous status and expires pending requests', async () => {
    const server = app.getHttpServer();
    const a = request.agent(server);
    const b = request.agent(server);
    const admin = request.agent(server);
    for (const [agent, name] of [
      [a, 'a'],
      [b, 'b'],
      [admin, 'admin'],
    ] as const)
      await agent
        .post('/api/v1/auth/login')
        .send({ email: email(name), password })
        .expect(200);
    const first = await a
      .post('/api/v1/bookings')
      .send({
        packageId,
        startAt,
        location: 'Studio',
        idempotencyKey: `test-${suffix}-reschedule`,
      })
      .expect(201);
    expect(first.body.rescheduleCutoffHoursSnapshot).toBe(0);
    await prisma.studioSettings.update({
      where: { id: 'lumora' },
      data: { rescheduleCutoffHours: 720 },
    });
    const newStartAt = new Date(`${day}T05:00:00+07:00`).toISOString();
    await b
      .post(`/api/v1/bookings/${first.body.id}/reschedule`)
      .send({ requestedStartAt: newStartAt, reason: 'Không tiện giờ cũ' })
      .expect(404);
    const requested = await a
      .post(`/api/v1/bookings/${first.body.id}/reschedule`)
      .send({ requestedStartAt: newStartAt, reason: 'Không tiện giờ cũ' })
      .expect(201);
    await prisma.studioSettings.update({
      where: { id: 'lumora' },
      data: { rescheduleCutoffHours: 0 },
    });
    expect(requested.body.status).toBe('RESCHEDULE_REQUESTED');
    expect(requested.body.startAt).toBe(startAt);
    expect(requested.body.rescheduleRequests[0].previousStatus).toBe(
      'PENDING_DEPOSIT',
    );
    await a
      .post(`/api/v1/bookings/${first.body.id}/reschedule`)
      .send({ requestedStartAt: newStartAt, reason: 'Gửi lại' })
      .expect(400);
    await b
      .post('/api/v1/bookings')
      .send({
        packageId,
        startAt,
        location: 'Studio',
        idempotencyKey: `test-${suffix}-old-slot`,
      })
      .expect(409);
    const rejected = await admin
      .patch(`/api/v1/admin/bookings/${first.body.id}/reschedule`)
      .send({ decision: 'REJECTED', reason: 'Chưa sắp xếp được nhân sự' })
      .expect(200);
    expect(rejected.body.status).toBe('PENDING_DEPOSIT');
    expect(rejected.body.rescheduleRequests[0].status).toBe('REJECTED');
    expect(rejected.body.history.at(-1).fromStatus).toBe(
      'RESCHEDULE_REQUESTED',
    );

    const secondRequest = await a
      .post(`/api/v1/bookings/${first.body.id}/reschedule`)
      .send({ requestedStartAt: newStartAt, reason: 'Nhờ đổi sang buổi sau' })
      .expect(201);
    expect(secondRequest.body.rescheduleRequests[0].status).toBe('PENDING');
    const competing = await b
      .post('/api/v1/bookings')
      .send({
        packageId,
        startAt: newStartAt,
        location: 'Studio',
        idempotencyKey: `test-${suffix}-new-slot`,
      })
      .expect(201);
    await admin
      .patch(`/api/v1/admin/bookings/${first.body.id}/reschedule`)
      .send({ decision: 'APPROVED', reason: 'Đồng ý đổi lịch' })
      .expect(409);
    expect(
      (await a.get(`/api/v1/bookings/${first.body.id}`).expect(200)).body
        .status,
    ).toBe('RESCHEDULE_REQUESTED');
    await b
      .post(`/api/v1/bookings/${competing.body.id}/cancel`)
      .send({ reason: 'Nhường lịch' })
      .expect(201);
    const approved = await admin
      .patch(`/api/v1/admin/bookings/${first.body.id}/reschedule`)
      .send({ decision: 'APPROVED', reason: 'Đồng ý đổi lịch' })
      .expect(200);
    expect(approved.body.status).toBe('PENDING_DEPOSIT');
    expect(approved.body.startAt).toBe(newStartAt);
    expect(approved.body.rescheduleRequests[0].status).toBe('APPROVED');
    const hold = await prisma.resourceHold.findUniqueOrThrow({
      where: { bookingId: first.body.id },
    });
    expect(hold.startAt.toISOString()).toBe(newStartAt);

    const expiring = await b
      .post('/api/v1/bookings')
      .send({
        packageId,
        startAt,
        location: 'Studio',
        idempotencyKey: `test-${suffix}-expiring`,
      })
      .expect(201);
    const lateStartAt = new Date(`${day}T06:00:00+07:00`).toISOString();
    await b
      .post(`/api/v1/bookings/${expiring.body.id}/reschedule`)
      .send({ requestedStartAt: lateStartAt, reason: 'Đề xuất giờ muộn' })
      .expect(201);
    await prisma.shootBooking.update({
      where: { id: expiring.body.id },
      data: { holdExpiresAt: new Date(Date.now() - 1000) },
    });
    await prisma.resourceHold.update({
      where: { bookingId: expiring.body.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    const slotsAfterHoldExpiry = await request(server)
      .get('/api/v1/availability')
      .query({ packageId, date: day })
      .expect(200);
    expect(
      slotsAfterHoldExpiry.body.slots.some(
        (slot: { startAt: string }) => slot.startAt === startAt,
      ),
    ).toBe(true);
    const expired = await b
      .get(`/api/v1/bookings/${expiring.body.id}`)
      .expect(200);
    expect(expired.body.status).toBe('EXPIRED');
    expect(expired.body.rescheduleRequests[0].status).toBe('EXPIRED');
    await prisma.studioSettings.update({
      where: { id: 'lumora' },
      data: { rescheduleCutoffHours: 720 },
    });
    const restricted = await b
      .post('/api/v1/bookings')
      .send({
        packageId,
        startAt,
        location: 'Studio',
        idempotencyKey: `test-${suffix}-restricted`,
      })
      .expect(201);
    await b
      .post(`/api/v1/bookings/${restricted.body.id}/reschedule`)
      .send({ requestedStartAt: lateStartAt, reason: 'Quá gần giờ chụp' })
      .expect(400);
    await b
      .post(`/api/v1/bookings/${restricted.body.id}/cancel`)
      .send({ reason: 'Đổi kế hoạch' })
      .expect(201);
    await prisma.studioSettings.update({
      where: { id: 'lumora' },
      data: { rescheduleCutoffHours: 0 },
    });
    const cancelDuringReview = await b
      .post('/api/v1/bookings')
      .send({
        packageId,
        startAt,
        location: 'Studio',
        idempotencyKey: `test-${suffix}-review-cancel`,
      })
      .expect(201);
    await b
      .post(`/api/v1/bookings/${cancelDuringReview.body.id}/reschedule`)
      .send({ requestedStartAt: lateStartAt, reason: 'Đổi sang cuối buổi' })
      .expect(201);
    const cancelledReview = await b
      .post(`/api/v1/bookings/${cancelDuringReview.body.id}/cancel`)
      .send({ reason: 'Không chụp nữa' })
      .expect(201);
    expect(cancelledReview.body.status).toBe('CANCELLED');
    expect(cancelledReview.body.rescheduleRequests[0].status).toBe('CANCELLED');
    expect(
      (
        await prisma.resourceHold.findUniqueOrThrow({
          where: { bookingId: cancelDuringReview.body.id },
        })
      ).releasedAt,
    ).not.toBeNull();
  });

  it('verifies sandbox callbacks, keeps payment independent, handles late money and records refunds', async () => {
    const server = app.getHttpServer();
    const customer = request.agent(server);
    const other = request.agent(server);
    const admin = request.agent(server);
    for (const [agent, name] of [
      [customer, 'a'],
      [other, 'b'],
      [admin, 'admin'],
    ] as const)
      await agent
        .post('/api/v1/auth/login')
        .send({ email: email(name), password })
        .expect(200);
    const booking = await customer
      .post('/api/v1/bookings')
      .send({
        packageId,
        startAt,
        location: 'Studio',
        idempotencyKey: `test-${suffix}-payment`,
      })
      .expect(201);
    const deposit = await customer
      .post(`/api/v1/bookings/${booking.body.id}/payments/deposit`)
      .expect(201);
    const depositAmount = booking.body.depositSnapshotVnd as number;
    const remainingAmount =
      (booking.body.priceSnapshotVnd as number) - depositAmount;
    expect(deposit.body.amountVnd).toBe(depositAmount);
    expect(deposit.body.qrDataUrl).toMatch(/^data:image\/png;base64,/);
    expect(deposit.body.checkoutUrl).toContain('/pay/sandbox/');
    expect(
      (
        await customer
          .post(`/api/v1/bookings/${booking.body.id}/payments/deposit`)
          .expect(201)
      ).body.id,
    ).toBe(deposit.body.id);
    await other.get(`/api/v1/bookings/${booking.body.id}/payments`).expect(404);
    const pending = await customer
      .get(`/api/v1/bookings/${booking.body.id}`)
      .expect(200);
    expect(pending.body.status).toBe('PENDING_DEPOSIT');

    const wrongAmount = {
      eventId: `test-${suffix}-wrong-amount`,
      paymentId: deposit.body.id as string,
      amountVnd: depositAmount - 1,
      result: 'SUCCEEDED' as const,
    };
    const timestamp = String(Math.floor(Date.now() / 1000));
    await request(server)
      .post('/api/v1/payment-webhooks/sandbox')
      .set('x-lumora-timestamp', timestamp)
      .set('x-lumora-signature', '0'.repeat(64))
      .send(wrongAmount)
      .expect(401);
    const reviewed = await request(server)
      .post('/api/v1/payment-webhooks/sandbox')
      .set('x-lumora-timestamp', timestamp)
      .set('x-lumora-signature', signSandboxWebhook(timestamp, wrongAmount))
      .send(wrongAmount)
      .expect(201);
    expect(reviewed.body.paymentStatus).toBe('NEEDS_REVIEW');
    expect(
      (await customer.get(`/api/v1/bookings/${booking.body.id}`).expect(200))
        .body.status,
    ).toBe('PENDING_DEPOSIT');
    const replacement = await customer
      .post(`/api/v1/bookings/${booking.body.id}/payments/deposit`)
      .expect(201);
    expect(replacement.body.id).not.toBe(deposit.body.id);
    const success = {
      eventId: `test-${suffix}-success`,
      paymentId: replacement.body.id as string,
      amountVnd: replacement.body.amountVnd as number,
      result: 'SUCCEEDED' as const,
    };
    const signature = signSandboxWebhook(timestamp, success);
    const accepted = await request(server)
      .post('/api/v1/payment-webhooks/sandbox')
      .set('x-lumora-timestamp', timestamp)
      .set('x-lumora-signature', signature)
      .send(success)
      .expect(201);
    expect(accepted.body.paymentStatus).toBe('SUCCEEDED');
    expect(
      (
        await request(server)
          .post('/api/v1/payment-webhooks/sandbox')
          .set('x-lumora-timestamp', timestamp)
          .set('x-lumora-signature', signature)
          .send(success)
          .expect(201)
      ).body.duplicate,
    ).toBe(true);
    const paidBooking = await customer
      .get(`/api/v1/bookings/${booking.body.id}`)
      .expect(200);
    expect(paidBooking.body.status).toBe('DEPOSIT_PAID');
    const adminPayments = await admin
      .get('/api/v1/admin/payments')
      .query({
        q: booking.body.code,
        status: 'SUCCEEDED',
        page: 1,
        perPage: 10,
        sort: 'createdAt',
        order: 'desc',
      })
      .expect(200);
    expect(
      adminPayments.body.rows.some(
        (row: { id: string }) => row.id === replacement.body.id,
      ),
    ).toBe(true);
    const confirmed = await admin
      .patch(`/api/v1/admin/bookings/${booking.body.id}/status`)
      .send({ status: 'CONFIRMED' })
      .expect(200);
    expect(confirmed.body.status).toBe('CONFIRMED');
    const mismatchRefund = await admin
      .post(`/api/v1/admin/payments/${deposit.body.id}/refunds`)
      .send({
        amountVnd: depositAmount - 1,
        method: 'BANK_TRANSFER',
        evidenceReference: 'REF-MISMATCH',
        reason: 'Hoàn khoản chuyển sai số tiền',
      })
      .expect(201);
    expect(mismatchRefund.body.amountVnd).toBe(depositAmount - 1);
    const listed = await customer
      .get(`/api/v1/bookings/${booking.body.id}/payments`)
      .expect(200);
    expect(listed.body.remainingVnd).toBe(remainingAmount);
    await admin
      .post(`/api/v1/admin/payments/bookings/${booking.body.id}/final`)
      .send({
        amountVnd: remainingAmount + 1,
        method: 'CASH',
        evidenceReference: 'receipt-over',
      })
      .expect(400);
    const final = await admin
      .post(`/api/v1/admin/payments/bookings/${booking.body.id}/final`)
      .send({
        amountVnd: remainingAmount,
        method: 'BANK_TRANSFER',
        evidenceReference: 'BANK-123',
      })
      .expect(201);
    expect(final.body.status).toBe('SUCCEEDED');
    expect(
      (
        await customer
          .get(`/api/v1/bookings/${booking.body.id}/payments`)
          .expect(200)
      ).body.remainingVnd,
    ).toBe(0);

    const lateStartAt = new Date(`${day}T06:00:00+07:00`).toISOString();
    const lateBooking = await other
      .post('/api/v1/bookings')
      .send({
        packageId,
        startAt: lateStartAt,
        location: 'Studio',
        idempotencyKey: `test-${suffix}-late-payment`,
      })
      .expect(201);
    const latePayment = await other
      .post(`/api/v1/bookings/${lateBooking.body.id}/payments/deposit`)
      .expect(201);
    await prisma.shootBooking.update({
      where: { id: lateBooking.body.id },
      data: { holdExpiresAt: new Date(Date.now() - 1000) },
    });
    await prisma.resourceHold.update({
      where: { bookingId: lateBooking.body.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    await other.get(`/api/v1/bookings/${lateBooking.body.id}`).expect(200);
    const lateEvent = {
      eventId: `test-${suffix}-late`,
      paymentId: latePayment.body.id as string,
      amountVnd: latePayment.body.amountVnd as number,
      result: 'SUCCEEDED' as const,
    };
    const late = await request(server)
      .post('/api/v1/payment-webhooks/sandbox')
      .set('x-lumora-timestamp', timestamp)
      .set('x-lumora-signature', signSandboxWebhook(timestamp, lateEvent))
      .send(lateEvent)
      .expect(201);
    expect(late.body.paymentStatus).toBe('LATE_PAID');
    expect(
      (await other.get(`/api/v1/bookings/${lateBooking.body.id}`).expect(200))
        .body.status,
    ).toBe('EXPIRED');
    await admin
      .post(`/api/v1/admin/payments/${latePayment.body.id}/refunds`)
      .send({
        amountVnd: latePayment.body.amountVnd + 1,
        method: 'BANK_TRANSFER',
        evidenceReference: 'REF-OVER',
        reason: 'Hoàn tiền muộn',
      })
      .expect(400);
    const refund = await admin
      .post(`/api/v1/admin/payments/${latePayment.body.id}/refunds`)
      .send({
        amountVnd: latePayment.body.amountVnd,
        method: 'BANK_TRANSFER',
        evidenceReference: 'REF-123',
        reason: 'Hoàn tiền muộn',
      })
      .expect(201);
    expect(refund.body.amountVnd).toBe(latePayment.body.amountVnd);
    expect(
      (
        await admin
          .get(`/api/v1/admin/payments/${latePayment.body.id}`)
          .expect(200)
      ).body.status,
    ).toBe('REFUNDED');

    const sandboxBooking = await other
      .post('/api/v1/bookings')
      .send({
        packageId,
        startAt: lateStartAt,
        location: 'Studio',
        idempotencyKey: `test-${suffix}-sandbox-checkout`,
      })
      .expect(201);
    const failedIntent = await other
      .post(`/api/v1/bookings/${sandboxBooking.body.id}/payments/deposit`)
      .expect(201);
    const failedEvent = {
      eventId: `test-${suffix}-failed`,
      paymentId: failedIntent.body.id as string,
      amountVnd: failedIntent.body.amountVnd as number,
      result: 'FAILED' as const,
    };
    const failed = await request(server)
      .post('/api/v1/payment-webhooks/sandbox')
      .set('x-lumora-timestamp', timestamp)
      .set('x-lumora-signature', signSandboxWebhook(timestamp, failedEvent))
      .send(failedEvent)
      .expect(201);
    expect(failed.body.paymentStatus).toBe('FAILED');
    expect(
      (
        await other
          .get(`/api/v1/bookings/${sandboxBooking.body.id}`)
          .expect(200)
      ).body.status,
    ).toBe('PENDING_DEPOSIT');
    const sandboxIntent = await other
      .post(`/api/v1/bookings/${sandboxBooking.body.id}/payments/deposit`)
      .expect(201);
    expect(sandboxIntent.body.id).not.toBe(failedIntent.body.id);
    const checkoutToken = new URL(
      sandboxIntent.body.checkoutUrl as string,
    ).searchParams.get('token');
    await request(server)
      .get(`/api/v1/sandbox/payments/${sandboxIntent.body.id}`)
      .query({ token: checkoutToken })
      .expect(200);
    const settled = await request(server)
      .post(`/api/v1/sandbox/payments/${sandboxIntent.body.id}/complete`)
      .send({ token: checkoutToken })
      .expect(201);
    expect(settled.body.paymentStatus).toBe('SUCCEEDED');
    expect(
      (
        await request(server)
          .post(`/api/v1/sandbox/payments/${sandboxIntent.body.id}/complete`)
          .send({ token: checkoutToken })
          .expect(201)
      ).body.duplicate,
    ).toBe(true);
  });
});
