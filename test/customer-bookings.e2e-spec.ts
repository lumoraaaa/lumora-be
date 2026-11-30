import { randomUUID } from 'node:crypto';
import cookieParser from 'cookie-parser';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { Server as HttpServer } from 'node:http';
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
  let app: INestApplication<HttpServer>;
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
  let walkInId = '';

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
        ? (previous as Prisma.InputJsonObject)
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
    if (walkInId) {
      const guestPayments = await prisma.payment.findMany({
        where: { bookingId: walkInId },
        select: { id: true },
      });
      await prisma.paymentTransaction.deleteMany({
        where: { paymentId: { in: guestPayments.map((item) => item.id) } },
      });
      await prisma.payment.deleteMany({ where: { bookingId: walkInId } });
      await prisma.shootBooking.delete({ where: { id: walkInId } });
    }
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

  it('confirms a new booking immediately, locks its slot, and cancels without a fee when paying later', async () => {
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

    const addOn = await admin
      .post(`/api/v1/admin/packages/${packageId}/add-ons`)
      .send({ name: 'Trang điểm', priceVnd: 250_000 })
      .expect(201);
    addOnId = addOn.body.id;
    const payload = {
      packageId,
      addOnIds: [addOnId],
      startAt,
      location: 'Studio',
      idempotencyKey: `test-${suffix}-book`,
    };
    const first = await customer
      .post('/api/v1/bookings')
      .send(payload)
      .expect(201);
    expect(first.body).toMatchObject({
      status: 'CONFIRMED',
      priceSnapshotVnd: 1_250_000,
      paymentOption: 'PAY_LATER',
      holdExpiresAt: null,
    });
    expect(first.body.addOns[0].priceSnapshotVnd).toBe(250_000);
    expect(
      await prisma.resourceHold.count({ where: { bookingId: first.body.id } }),
    ).toBe(0);
    expect(
      await prisma.payment.count({ where: { bookingId: first.body.id } }),
    ).toBe(0);
    expect(
      (await customer.post('/api/v1/bookings').send(payload).expect(201)).body
        .id,
    ).toBe(first.body.id);
    await customer
      .post('/api/v1/bookings')
      .send({ ...payload, location: 'Nơi khác' })
      .expect(409);
    await other
      .post('/api/v1/bookings')
      .send({ ...payload, idempotencyKey: `test-${suffix}-other` })
      .expect(409);
    await other.get(`/api/v1/bookings/${first.body.id}`).expect(404);
    const quote = await customer
      .get(`/api/v1/bookings/${first.body.id}/cancellation-quote`)
      .expect(200);
    expect(quote.body).toMatchObject({
      allowed: true,
      paidVnd: 0,
      feeVnd: 0,
      refundVnd: 0,
    });
    const cancelled = await customer
      .post(`/api/v1/bookings/${first.body.id}/cancel`)
      .send({ reason: 'Đổi kế hoạch' })
      .expect(201);
    expect(cancelled.body.status).toBe('CANCELLED');
    const replacement = await other
      .post('/api/v1/bookings')
      .send({
        packageId,
        startAt,
        location: 'Studio',
        idempotencyKey: `test-${suffix}-replacement`,
      })
      .expect(201);
    expect(replacement.body.status).toBe('CONFIRMED');
    await other
      .post(`/api/v1/bookings/${replacement.body.id}/cancel`)
      .send({ reason: 'Nhường lịch' })
      .expect(201);
  });

  it('holds a PAY_NOW booking for 30 minutes and confirms it once paid in full', async () => {
    const server = app.getHttpServer();
    const customer = request.agent(server);
    const other = request.agent(server);
    for (const [agent, name] of [
      [customer, 'a'],
      [other, 'b'],
    ] as const)
      await agent
        .post('/api/v1/auth/login')
        .send({ email: email(name), password })
        .expect(200);
    const payNow = await customer
      .post('/api/v1/bookings')
      .send({
        packageId,
        startAt,
        location: 'Studio',
        idempotencyKey: `test-${suffix}-pay-now`,
        paymentOption: 'PAY_NOW',
      })
      .expect(201);
    expect(payNow.body).toMatchObject({
      status: 'PENDING_PAYMENT',
      paymentOption: 'PAY_NOW',
      priceSnapshotVnd: 1_000_000,
    });
    const holdMs = new Date(payNow.body.holdExpiresAt).getTime() - Date.now();
    expect(holdMs).toBeGreaterThan(29 * 60_000);
    expect(holdMs).toBeLessThanOrEqual(30 * 60_000);
    // The slot is held while the customer pays.
    await other
      .post('/api/v1/bookings')
      .send({
        packageId,
        startAt,
        location: 'Studio',
        idempotencyKey: `test-${suffix}-blocked`,
      })
      .expect(409);
    await customer
      .post(`/api/v1/bookings/${payNow.body.id}/reschedule`)
      .send({ requestedStartAt: startAt, reason: 'Đổi giờ' })
      .expect(400);

    const prepay = await customer
      .post(`/api/v1/bookings/${payNow.body.id}/payments/prepay`)
      .expect(201);
    expect(prepay.body).toMatchObject({
      kind: 'PREPAY',
      amountVnd: 1_000_000,
      status: 'PENDING',
    });
    expect(
      (
        await customer
          .post(`/api/v1/bookings/${payNow.body.id}/payments/prepay`)
          .expect(201)
      ).body.id,
    ).toBe(prepay.body.id);
    const event = {
      eventId: `test-${suffix}-prepay`,
      paymentId: prepay.body.id as string,
      amountVnd: 1_000_000,
      result: 'SUCCEEDED' as const,
    };
    const timestamp = String(Math.floor(Date.now() / 1000));
    await request(server)
      .post('/api/v1/payment-webhooks/sandbox')
      .set('x-lumora-timestamp', timestamp)
      .set('x-lumora-signature', signSandboxWebhook(timestamp, event))
      .send(event)
      .expect(201);
    const paid = await customer
      .get(`/api/v1/bookings/${payNow.body.id}`)
      .expect(200);
    expect(paid.body).toMatchObject({
      status: 'CONFIRMED',
      holdExpiresAt: null,
    });
    expect(
      (await customer.get(`/api/v1/bookings/${payNow.body.id}/payments`)).body
        .remainingVnd,
    ).toBe(0);
    const quote = await customer
      .get(`/api/v1/bookings/${payNow.body.id}/cancellation-quote`)
      .expect(200);
    expect(quote.body.paidVnd).toBe(1_000_000);
    expect(quote.body.policyLines.length).toBeGreaterThan(0);
    await customer
      .post(`/api/v1/bookings/${payNow.body.id}/cancel`)
      .send({
        reason: 'Đổi kế hoạch',
        refundAccount: {
          bankCode: 'Vietcombank',
          accountNumber: '00112233',
          accountName: 'Nguyen Van A',
        },
      })
      .expect(201);

    // Unpaid PAY_NOW bookings expire and release the slot.
    const unpaid = await other
      .post('/api/v1/bookings')
      .send({
        packageId,
        startAt,
        location: 'Studio',
        idempotencyKey: `test-${suffix}-unpaid`,
        paymentOption: 'PAY_NOW',
      })
      .expect(201);
    const unpaidPayment = await other
      .post(`/api/v1/bookings/${unpaid.body.id}/payments/prepay`)
      .expect(201);
    await prisma.shootBooking.update({
      where: { id: unpaid.body.id },
      data: { holdExpiresAt: new Date(Date.now() - 1000) },
    });
    expect(
      (await other.get(`/api/v1/bookings/${unpaid.body.id}`).expect(200)).body
        .status,
    ).toBe('EXPIRED');
    expect(
      (
        await prisma.payment.findUniqueOrThrow({
          where: { id: unpaidPayment.body.id },
        })
      ).status,
    ).toBe('EXPIRED');
    expect(
      (
        await prisma.resourceHold.findUniqueOrThrow({
          where: { bookingId: unpaid.body.id },
        })
      ).releasedAt,
    ).not.toBeNull();
    await other
      .post(`/api/v1/bookings/${unpaid.body.id}/payments/prepay`)
      .expect(400);
    const later = await other
      .post('/api/v1/bookings')
      .send({
        packageId,
        startAt,
        location: 'Studio',
        idempotencyKey: `test-${suffix}-after-expiry`,
      })
      .expect(201);
    expect(later.body.status).toBe('CONFIRMED');
    // Pay-later bookings have no prepayment.
    await other
      .post(`/api/v1/bookings/${later.body.id}/payments/prepay`)
      .expect(400);
    await other
      .post(`/api/v1/bookings/${later.body.id}/cancel`)
      .send({ reason: 'Nhường lịch' })
      .expect(201);
  });

  it('lets assigned staff open one full-payment QR after the shoot and waits for a verified callback', async () => {
    const server = app.getHttpServer();
    const customer = request.agent(server);
    const other = request.agent(server);
    const admin = request.agent(server);
    const staff = request.agent(server);
    for (const [agent, name] of [
      [customer, 'a'],
      [other, 'b'],
      [admin, 'admin'],
      [staff, 'photographer'],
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
        idempotencyKey: `test-${suffix}-qr`,
      })
      .expect(201);
    const id = booking.body.id as string;
    await staff.post(`/api/v1/staff/payments/bookings/${id}/qr`).expect(400);
    await admin.post(`/api/v1/admin/payments/bookings/${id}/qr`).expect(400);
    await other.get(`/api/v1/bookings/${id}/payments`).expect(404);
    await customer.post(`/api/v1/staff/payments/bookings/${id}/qr`).expect(403);

    const now = Date.now();
    await prisma.shootBooking.update({
      where: { id },
      data: {
        startAt: new Date(now - 2 * 60 * 60_000),
        endAt: new Date(now - 60 * 60_000),
      },
    });
    await staff
      .patch(`/api/v1/staff/bookings/${id}/status`)
      .send({ status: 'IN_PROGRESS' })
      .expect(200);
    await staff
      .patch(`/api/v1/staff/bookings/${id}/status`)
      .send({ status: 'SHOT' })
      .expect(200);
    const opened = await staff
      .post(`/api/v1/staff/payments/bookings/${id}/qr`)
      .expect(201);
    const payment = opened.body.payment;
    expect(opened.body.remainingVnd).toBe(1_000_000);
    expect(payment).toMatchObject({
      kind: 'FINAL',
      status: 'PENDING',
      amountVnd: 1_000_000,
    });
    expect(payment.qrDataUrl).toMatch(/^data:image\/png;base64,/);
    expect(
      (await admin.post(`/api/v1/admin/payments/bookings/${id}/qr`).expect(201))
        .body.payment.id,
    ).toBe(payment.id);
    expect(await prisma.payment.count({ where: { bookingId: id } })).toBe(1);
    const customerView = await customer
      .get(`/api/v1/bookings/${id}/payments`)
      .expect(200);
    expect(customerView.body.payments[0].id).toBe(payment.id);
    await staff
      .patch(`/api/v1/staff/bookings/${id}/status`)
      .send({ status: 'EDITING' })
      .expect(400);
    const event = {
      eventId: `test-${suffix}-final`,
      paymentId: payment.id as string,
      amountVnd: 1_000_000,
      result: 'SUCCEEDED' as const,
    };
    const timestamp = String(Math.floor(Date.now() / 1000));
    await request(server)
      .post('/api/v1/payment-webhooks/sandbox')
      .set('x-lumora-timestamp', timestamp)
      .set('x-lumora-signature', '0'.repeat(64))
      .send(event)
      .expect(401);
    const send = () =>
      request(server)
        .post('/api/v1/payment-webhooks/sandbox')
        .set('x-lumora-timestamp', timestamp)
        .set('x-lumora-signature', signSandboxWebhook(timestamp, event))
        .send(event);
    expect((await send().expect(201)).body.paymentStatus).toBe('SUCCEEDED');
    expect((await send().expect(201)).body.duplicate).toBe(true);
    expect(
      (await admin.get(`/api/v1/admin/payments/bookings/${id}/qr`).expect(200))
        .body.remainingVnd,
    ).toBe(0);
    expect(
      (await customer.get(`/api/v1/bookings/${id}/payments`).expect(200)).body
        .remainingVnd,
    ).toBe(0);
    await staff
      .patch(`/api/v1/staff/bookings/${id}/status`)
      .send({ status: 'EDITING' })
      .expect(200);
    await admin
      .post(`/api/v1/admin/payments/bookings/${id}/final`)
      .send({ amountVnd: 1, method: 'CASH', evidenceReference: 'manual' })
      .expect(400);
  });

  it('creates a priced walk-in booking and confirms a full-payment QR before the shoot', async () => {
    const server = app.getHttpServer();
    const admin = request.agent(server);
    await admin
      .post('/api/v1/auth/login')
      .send({ email: email('admin'), password })
      .expect(200);
    const availability = await admin
      .get(`/api/v1/admin/availability?packageId=${packageId}&date=${day}`)
      .expect(200);
    await request
      .agent(server)
      .get(`/api/v1/admin/availability?packageId=${packageId}&date=${day}`)
      .expect(401);
    const slot = availability.body.slots.find(
      (item: { startAt: string }) => item.startAt === startAt,
    );
    expect(slot?.photographers).toHaveLength(1);
    const created = await admin
      .post('/api/v1/admin/bookings')
      .send({
        packageId,
        addOnIds: [addOnId],
        photographerId: slot.photographers[0].id,
        customerName: 'Khách tại quầy',
        customerPhone: '0901234567',
        customerEmail: 'walkin@example.test',
        location: 'Lumora Studio',
        startAt: slot.startAt,
        endAt: slot.endAt,
      })
      .expect(201);
    walkInId = created.body.id;
    expect(created.body).toMatchObject({
      status: 'CONFIRMED',
      customerPhone: '0901234567',
      priceSnapshotVnd: 1_250_000,
      basePriceSnapshotVnd: 1_000_000,
    });
    await admin
      .post('/api/v1/admin/bookings')
      .send({
        packageId,
        photographerId: slot.photographers[0].id,
        customerName: 'Khách khác',
        customerPhone: '0901234568',
        location: 'Lumora Studio',
        startAt: slot.startAt,
        endAt: slot.endAt,
      })
      .expect(400);
    const qr = await admin
      .post(`/api/v1/admin/payments/bookings/${walkInId}/qr`)
      .expect(201);
    expect(qr.body.payment).toMatchObject({
      kind: 'FINAL',
      status: 'PENDING',
      amountVnd: 1_250_000,
    });
    const event = {
      eventId: `test-${suffix}-walkin`,
      paymentId: qr.body.payment.id as string,
      amountVnd: 1_250_000,
      result: 'SUCCEEDED' as const,
    };
    const timestamp = String(Math.floor(Date.now() / 1000));
    const paid = await request(server)
      .post('/api/v1/payment-webhooks/sandbox')
      .set('x-lumora-timestamp', timestamp)
      .set('x-lumora-signature', signSandboxWebhook(timestamp, event))
      .send(event)
      .expect(201);
    expect(paid.body.paymentStatus).toBe('SUCCEEDED');
    expect(
      (
        await admin
          .get(`/api/v1/admin/payments/bookings/${walkInId}/qr`)
          .expect(200)
      ).body.remainingVnd,
    ).toBe(0);
  });
});
