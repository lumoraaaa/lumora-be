import { randomUUID } from 'node:crypto';
import cookieParser from 'cookie-parser';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { Server as HttpServer } from 'node:http';
import { Prisma } from '../src/generated/prisma/client.js';
import { AppModule } from '../src/app.module.js';
import { env } from '../src/config/env.js';
import { AuthRateLimitService } from '../src/modules/auth/auth-rate-limit.service.js';
import { hashPassword } from '../src/modules/auth/password.js';
import { PrismaService } from '../src/modules/database/prisma.service.js';
import { signSepayWebhook } from '../src/modules/payments/sepay-provider.js';

const WEEKDAYS = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
];
const SECRET = 'sepay_test_hmac_secret_2026_lumora';
const API_KEY = 'sepay_test_api_key_2026_lumora';
const ACCOUNT = '0123456789';

describe('SePay payments and cancellation refunds (e2e)', () => {
  let app: INestApplication<HttpServer>;
  let prisma: PrismaService;
  const suffix = randomUUID().slice(0, 8);
  const email = (name: string) => `sepay-${name}-${suffix}@example.test`;
  const password = 'SepayTest2026!';
  const dayAt = (days: number, time: string) => {
    const day = new Date(Date.now() + days * 86_400_000)
      .toISOString()
      .slice(0, 10);
    return new Date(`${day}T${time}:00+07:00`).toISOString();
  };
  const envBefore = { ...env };
  let studioBefore: {
    openingHours: unknown;
    bookingBufferMinutes: number;
    rescheduleCutoffHours: number;
    cancellationTiers: unknown;
  } | null = null;
  let categoryId = '';
  let packageId = '';
  const userIds: string[] = [];
  let txnCounter = Math.floor(Math.random() * 1e9);

  function webhook(
    body: Record<string, unknown>,
    options: { signature?: string; timestamp?: string } = {},
  ) {
    const raw = JSON.stringify(body);
    const timestamp =
      options.timestamp ?? String(Math.floor(Date.now() / 1000));
    return request(app.getHttpServer())
      .post('/api/v1/payment-webhooks/sepay')
      .set('Content-Type', 'application/json')
      .set('X-SePay-Timestamp', timestamp)
      .set(
        'X-SePay-Signature',
        options.signature ?? signSepayWebhook(timestamp, raw, SECRET),
      )
      .send(raw);
  }

  function transfer(
    type: 'in' | 'out',
    amount: number,
    content: string,
    extra: Record<string, unknown> = {},
  ) {
    txnCounter += 1;
    return {
      id: txnCounter,
      gateway: 'MBBank',
      transactionDate: '2026-11-23 10:00:00',
      accountNumber: ACCOUNT,
      subAccount: null,
      code: null,
      content,
      transferType: type,
      transferAmount: amount,
      accumulated: 99_000_000,
      referenceCode: `FT${txnCounter}`,
      description: `BankAPINotify ${content}`,
      ...extra,
    };
  }

  beforeAll(async () => {
    Object.assign(env, {
      PAYMENT_PROVIDER: 'sepay',
      PAYMENT_SEPAY_BANK_CODE: 'MBBank',
      PAYMENT_SEPAY_ACCOUNT_NUMBER: ACCOUNT,
      PAYMENT_SEPAY_ACCOUNT_NAME: 'LUMORA STUDIO',
      PAYMENT_SEPAY_WEBHOOK_AUTH: 'hmac',
      PAYMENT_SEPAY_WEBHOOK_SECRET: SECRET,
      PAYMENT_SEPAY_API_KEY: API_KEY,
    });
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication({ rawBody: true });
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
        cancellationTiers: true,
      },
    });
    const allDays = Object.fromEntries(
      WEEKDAYS.map((day) => [day, '04:00-07:00']),
    );
    // ≥ 200h before: 100% of deposit back; otherwise 40%.
    const tiers = [
      { minHoursBefore: 200, refundPercent: 100 },
      { minHoursBefore: 0, refundPercent: 40 },
    ];
    await prisma.studioSettings.upsert({
      where: { id: 'lumora' },
      create: {
        id: 'lumora',
        openingHours: allDays,
        bookingBufferMinutes: 0,
        rescheduleCutoffHours: 0,
        cancellationTiers: tiers,
      },
      update: {
        openingHours: allDays,
        bookingBufferMinutes: 0,
        rescheduleCutoffHours: 0,
        cancellationTiers: tiers,
      },
    });
    const category = await prisma.serviceCategory.create({
      data: { slug: `sepay-test-${suffix}`, name: 'SePay test' },
    });
    categoryId = category.id;
    const item = await prisma.servicePackage.create({
      data: {
        categoryId,
        slug: `sepay-test-${suffix}`,
        name: 'Gói thử SePay',
        priceVnd: 2_000_000,
        durationMinutes: 60,
        deliveredPhotoCount: 10,
        editedPhotoCount: 2,
        depositPercent: 25,
        status: 'PUBLISHED',
      },
    });
    packageId = item.id;
    for (const name of ['customer', 'other', 'photographer', 'admin']) {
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
                    displayName: 'SePay photographer',
                    weeklyHours: {
                      create: WEEKDAYS.map((_, weekday) => ({
                        weekday,
                        startMinute: 4 * 60,
                        endMinute: 7 * 60,
                      })),
                    },
                  },
                },
              }
            : {}),
        },
      });
      userIds.push(user.id);
    }
  });

  afterAll(async () => {
    const payments = await prisma.payment.findMany({
      where: { booking: { customerId: { in: userIds } } },
      select: { id: true },
    });
    const paymentIds = payments.map((payment) => payment.id);
    await prisma.bankTransaction.deleteMany({
      where: {
        OR: [
          { paymentId: { in: paymentIds } },
          { refund: { paymentId: { in: paymentIds } } },
          { accountNumber: ACCOUNT, paymentId: null, refundId: null },
          { accountNumber: '999999999' },
        ],
      },
    });
    await prisma.refund.deleteMany({
      where: { paymentId: { in: paymentIds } },
    });
    await prisma.paymentTransaction.deleteMany({
      where: { paymentId: { in: paymentIds } },
    });
    await prisma.payment.deleteMany({ where: { id: { in: paymentIds } } });
    await prisma.shootBooking.deleteMany({
      where: { customerId: { in: userIds } },
    });
    await prisma.photographerProfile.deleteMany({
      where: { userId: { in: userIds } },
    });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.servicePackage.deleteMany({ where: { id: packageId } });
    await prisma.serviceCategory.deleteMany({ where: { id: categoryId } });
    if (studioBefore)
      await prisma.studioSettings.update({
        where: { id: 'lumora' },
        data: {
          openingHours:
            studioBefore.openingHours === null
              ? Prisma.DbNull
              : (studioBefore.openingHours as Prisma.InputJsonValue),
          bookingBufferMinutes: studioBefore.bookingBufferMinutes,
          rescheduleCutoffHours: studioBefore.rescheduleCutoffHours,
          cancellationTiers:
            studioBefore.cancellationTiers === null
              ? Prisma.DbNull
              : (studioBefore.cancellationTiers as Prisma.InputJsonValue),
        },
      });
    else await prisma.studioSettings.delete({ where: { id: 'lumora' } });
    Object.assign(env, envBefore);
    await app.close();
  });

  async function login(name: string) {
    const agent = request.agent(app.getHttpServer());
    await agent
      .post('/api/v1/auth/login')
      .send({ email: email(name), password })
      .expect(200);
    return agent;
  }

  async function bookAndPay(
    customer: Awaited<ReturnType<typeof login>>,
    startAt: string,
    key: string,
    pay = true,
  ) {
    const booking = await customer
      .post('/api/v1/bookings')
      .send({
        packageId,
        startAt,
        location: 'Studio',
        idempotencyKey: `sepay-${suffix}-${key}`,
      })
      .expect(201);
    // Seed the historical deposit state explicitly. New bookings are confirmed
    // immediately and never enter this legacy payment path.
    const expiresAt = new Date(Date.now() + 15 * 60_000);
    const created = await prisma.shootBooking.findUniqueOrThrow({
      where: { id: booking.body.id },
    });
    await prisma.shootBooking.update({
      where: { id: booking.body.id },
      data: {
        status: 'PENDING_DEPOSIT',
        depositSnapshotVnd: 500_000,
        depositPercentSnapshot: 25,
        cancellationTiersSnapshot: [
          { minHoursBefore: 200, refundPercent: 100 },
          { minHoursBefore: 0, refundPercent: 40 },
        ],
        holdExpiresAt: expiresAt,
        hold: {
          create: {
            resourceKey: `PHOTOGRAPHER:${created.photographerId}`,
            startAt: new Date(booking.body.startAt),
            endAt: new Date(booking.body.endAt),
            expiresAt,
          },
        },
      },
    });
    const deposit = await customer
      .post(`/api/v1/bookings/${booking.body.id}/payments/deposit`)
      .expect(201);
    if (pay) {
      const result = await webhook(
        transfer(
          'in',
          deposit.body.amountVnd,
          `NGUYEN VAN A chuyen tien ${deposit.body.transfer.content}`,
        ),
      ).expect(200);
      expect(result.body.outcome).toBe('MATCHED_PAYMENT');
    }
    return { booking: booking.body, deposit: deposit.body };
  }

  it('opens a full VietQR after shooting and settles only the matching bank transfer', async () => {
    const customer = await login('customer');
    const staff = await login('photographer');
    const admin = await login('admin');
    const booking = await customer
      .post('/api/v1/bookings')
      .send({
        packageId,
        startAt: dayAt(12, '04:00'),
        location: 'Studio',
        idempotencyKey: `sepay-${suffix}-full-qr`,
      })
      .expect(201);
    expect(booking.body.status).toBe('CONFIRMED');
    expect(booking.body.depositSnapshotVnd).toBe(0);
    const id = booking.body.id as string;
    await staff.post(`/api/v1/staff/payments/bookings/${id}/qr`).expect(400);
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
    expect(payment.amountVnd).toBe(2_000_000);
    expect(payment.transfer.qrImageUrl).toContain('qr.sepay.vn/img');
    expect(payment.transfer.content).toMatch(/^LMR[A-Z0-9]{10}$/);
    expect(
      (await admin.post(`/api/v1/admin/payments/bookings/${id}/qr`).expect(201))
        .body.payment.id,
    ).toBe(payment.id);
    await staff
      .patch(`/api/v1/staff/bookings/${id}/status`)
      .send({ status: 'EDITING' })
      .expect(400);
    const event = transfer('in', 2_000_000, payment.transfer.content);
    expect((await webhook(event).expect(200)).body.outcome).toBe(
      'MATCHED_PAYMENT',
    );
    expect((await webhook(event).expect(200)).body.duplicate).toBe(true);
    expect(
      (await admin.get(`/api/v1/admin/payments/bookings/${id}/qr`).expect(200))
        .body.remainingVnd,
    ).toBe(0);
    expect(
      (await customer.get(`/api/v1/bookings/${id}/payments`).expect(200)).body
        .payments[0].status,
    ).toBe('SUCCEEDED');
    await staff
      .patch(`/api/v1/staff/bookings/${id}/status`)
      .send({ status: 'EDITING' })
      .expect(200);
    expect(
      (
        await webhook(
          transfer('in', 2_000_000, payment.transfer.content),
        ).expect(200)
      ).body.outcome,
    ).toBe('NEEDS_REVIEW');
  });

  it('creates SePay transfer instructions and verifies webhooks once', async () => {
    const customer = await login('customer');
    const other = await login('other');
    const { booking, deposit } = await bookAndPay(
      customer,
      dayAt(10, '04:00'),
      'one',
      false,
    );
    expect(deposit.method).toBe('SEPAY');
    expect(deposit.provider).toBe('SEPAY');
    expect(deposit.transfer.content).toMatch(/^LMR[A-Z0-9]{10}$/);
    expect(deposit.transfer.accountNumber).toBe(ACCOUNT);
    expect(deposit.transfer.qrImageUrl).toContain('qr.sepay.vn/img');
    expect(deposit.transfer.qrImageUrl).toContain(
      `des=${deposit.transfer.content}`,
    );
    expect(deposit.amountVnd).toBe(500_000);
    const listed = await customer
      .get(`/api/v1/bookings/${booking.id}/payments`)
      .expect(200);
    expect(listed.body.provider).toBe('SEPAY');
    expect(listed.body.payments[0].transfer.content).toBe(
      deposit.transfer.content,
    );
    await other.get(`/api/v1/bookings/${booking.id}/payments`).expect(404);

    const body = transfer(
      'in',
      500_000,
      // Bank apps often lower-case content and add noise around the code.
      `MBVCB.123.${deposit.transfer.content.toLowerCase()}.CT tu 0011`,
    );
    await webhook(body, { signature: `sha256=${'0'.repeat(64)}` }).expect(401);
    await webhook(body, {
      timestamp: String(Math.floor(Date.now() / 1000) - 900),
    }).expect(401);
    expect(
      (await customer.get(`/api/v1/bookings/${booking.id}`)).body.status,
    ).toBe('PENDING_DEPOSIT');

    const accepted = await webhook(body).expect(200);
    expect(accepted.body).toMatchObject({
      success: true,
      duplicate: false,
      outcome: 'MATCHED_PAYMENT',
    });
    const repeated = await webhook(body).expect(200);
    expect(repeated.body).toMatchObject({ success: true, duplicate: true });
    expect(
      (await customer.get(`/api/v1/bookings/${booking.id}`)).body.status,
    ).toBe('DEPOSIT_PAID');
    const payment = await prisma.payment.findUniqueOrThrow({
      where: { id: deposit.id },
      include: { transactions: true },
    });
    expect(payment.status).toBe('SUCCEEDED');
    expect(payment.receivedVnd).toBe(500_000);
    expect(payment.transactions).toHaveLength(1);

    // A second transfer for an already paid deposit is kept for review.
    const twice = await webhook(
      transfer('in', 500_000, deposit.transfer.content),
    ).expect(200);
    expect(twice.body.outcome).toBe('NEEDS_REVIEW');

    // Unrelated money and other accounts are logged but never applied.
    expect(
      (await webhook(transfer('in', 10_000, 'tien an trua'))).body.outcome,
    ).toBe('UNMATCHED');
    expect(
      (
        await webhook(
          transfer('in', 500_000, deposit.transfer.content, {
            accountNumber: '999999999',
          }),
        )
      ).body.outcome,
    ).toBe('IGNORED');
    await webhook({ id: 1, transferType: 'sideways' }).expect(400);

    // Full refund (≥200h before), confirmed automatically by money-out webhook.
    const quote = await customer
      .get(`/api/v1/bookings/${booking.id}/cancellation-quote`)
      .expect(200);
    expect(quote.body).toMatchObject({
      allowed: true,
      refundPercent: 100,
      paidVnd: 500_000,
      feeVnd: 0,
      refundVnd: 500_000,
      requiresRefundAccount: true,
    });
    await customer
      .post(`/api/v1/bookings/${booking.id}/cancel`)
      .send({ reason: 'Đổi kế hoạch' })
      .expect(400);
    await customer
      .post(`/api/v1/bookings/${booking.id}/cancel`)
      .send({
        reason: 'Đổi kế hoạch',
        refundAccount: {
          bankCode: 'NotABank',
          accountNumber: '123456',
          accountName: 'A',
        },
      })
      .expect(400);
    const cancelled = await customer
      .post(`/api/v1/bookings/${booking.id}/cancel`)
      .send({
        reason: 'Đổi kế hoạch',
        refundAccount: {
          bankCode: 'Vietcombank',
          accountNumber: '0011 0022 33',
          accountName: 'Nguyễn Văn Đức',
        },
      })
      .expect(201);
    expect(cancelled.body).toMatchObject({
      status: 'CANCELLED',
      cancelledBy: 'CUSTOMER',
      cancellationRefundPercent: 100,
      cancellationFeeVnd: 0,
      cancellationRefundVnd: 500_000,
    });
    const afterCancel = await customer
      .get(`/api/v1/bookings/${booking.id}/payments`)
      .expect(200);
    expect(afterCancel.body.remainingVnd).toBe(0);
    const paid = afterCancel.body.payments.find(
      (item: { id: string }) => item.id === deposit.id,
    );
    expect(paid.status).toBe('REFUND_PENDING');
    expect(paid.refunds[0]).toMatchObject({
      status: 'PENDING',
      amountVnd: 500_000,
      recipientBankCode: 'Vietcombank',
      recipientAccountNumber: '0011002233',
      recipientAccountName: 'NGUYEN VAN DUC',
    });
    const refundCode = paid.refunds[0].transferCode as string;
    expect(refundCode).toMatch(/^LMHT[A-Z0-9]{10}$/);
    await customer
      .put(`/api/v1/bookings/${booking.id}/refund-account`)
      .send({
        bankCode: 'ACB',
        accountNumber: '998877',
        accountName: 'Nguyen Van Duc',
      })
      .expect(200);

    const admin = await login('admin');
    const pendingRefunds = await admin
      .get('/api/v1/admin/payments/refunds?status=PENDING&perPage=50')
      .expect(200);
    const listedRefund = pendingRefunds.body.rows.find(
      (row: { transferCode: string }) => row.transferCode === refundCode,
    );
    expect(listedRefund.transfer.qrImageUrl).toContain('bank=ACB');
    expect(listedRefund.transfer.qrImageUrl).toContain('acc=998877');

    const short = await webhook(
      transfer('out', 499_000, `HOAN TIEN ${refundCode}`),
    ).expect(200);
    expect(short.body.outcome).toBe('NEEDS_REVIEW');
    const done = await webhook(
      transfer('out', 500_000, `HOAN TIEN ${refundCode}`),
    ).expect(200);
    expect(done.body.outcome).toBe('MATCHED_REFUND');
    const refund = await prisma.refund.findUniqueOrThrow({
      where: { transferCode: refundCode },
      include: { payment: true },
    });
    expect(refund.status).toBe('COMPLETED');
    expect(refund.method).toBe('SEPAY');
    expect(refund.payment.status).toBe('REFUNDED');
    const again = await webhook(
      transfer('out', 500_000, `HOAN TIEN ${refundCode}`),
    ).expect(200);
    expect(again.body.outcome).toBe('NEEDS_REVIEW');
    await admin
      .post(`/api/v1/admin/payments/refunds/${refund.id}/complete`)
      .send({ method: 'BANK_TRANSFER', evidenceReference: 'FT-dup' })
      .expect(400);
    await customer
      .put(`/api/v1/bookings/${booking.id}/refund-account`)
      .send({
        bankCode: 'ACB',
        accountNumber: '998877',
        accountName: 'Nguyen Van Duc',
      })
      .expect(400);
  });

  it('keeps the policy fee from the deposit and refunds extra payments in full', async () => {
    const customer = await login('customer');
    const admin = await login('admin');
    const { booking, deposit } = await bookAndPay(
      customer,
      dayAt(5, '04:00'),
      'two',
    );
    await admin
      .post(`/api/v1/admin/payments/bookings/${booking.id}/final`)
      .send({
        amountVnd: 300_000,
        method: 'CASH',
        evidenceReference: `PT-${suffix}`,
      })
      .expect(201);
    const quote = await customer
      .get(`/api/v1/bookings/${booking.id}/cancellation-quote`)
      .expect(200);
    // 40% of the 500k deposit back → fee 300k; the 300k extra is refunded.
    expect(quote.body).toMatchObject({
      refundPercent: 40,
      paidVnd: 800_000,
      feeVnd: 300_000,
      refundVnd: 500_000,
    });
    expect(quote.body.policyLines).toHaveLength(2);
    const cancelled = await customer
      .post(`/api/v1/bookings/${booking.id}/cancel`)
      .send({
        reason: 'Bận việc',
        refundAccount: {
          bankCode: 'MBBank',
          accountNumber: '55556666',
          accountName: 'Tran Thi B',
        },
      })
      .expect(201);
    expect(cancelled.body.cancellationFeeVnd).toBe(300_000);
    const refunds = await prisma.refund.findMany({
      where: { payment: { bookingId: booking.id } },
      include: { payment: true },
    });
    expect(refunds).toHaveLength(2);
    const finalRefund = refunds.find((item) => item.payment.kind === 'FINAL')!;
    const depositRefund = refunds.find(
      (item) => item.paymentId === deposit.id,
    )!;
    expect(finalRefund.amountVnd).toBe(300_000);
    expect(finalRefund.method).toBe('BANK_TRANSFER');
    expect(depositRefund.amountVnd).toBe(200_000);
    await admin
      .post(`/api/v1/admin/payments/refunds/${finalRefund.id}/complete`)
      .send({ method: 'CASH', evidenceReference: `PC-${suffix}` })
      .expect(201);
    await webhook(transfer('out', 200_000, depositRefund.transferCode!)).expect(
      200,
    );
    const payments = await prisma.payment.findMany({
      where: { bookingId: booking.id },
    });
    // Final payment fully refunded; deposit keeps the 300k fee.
    expect(payments.find((p) => p.kind === 'FINAL')!.status).toBe('REFUNDED');
    expect(payments.find((p) => p.kind === 'DEPOSIT')!.status).toBe(
      'SUCCEEDED',
    );
    await customer
      .post(`/api/v1/bookings/${booking.id}/cancel`)
      .send({ reason: 'again' })
      .expect(400);
  });

  it('refunds 100% when the studio cancels and handles money arriving after cancellation', async () => {
    const customer = await login('customer');
    const admin = await login('admin');
    const studio = await bookAndPay(customer, dayAt(5, '05:00'), 'three');
    const studioQuote = await admin
      .get(
        `/api/v1/admin/bookings/${studio.booking.id}/cancellation-quote?initiator=STUDIO`,
      )
      .expect(200);
    expect(studioQuote.body).toMatchObject({ refundPercent: 100, feeVnd: 0 });
    const customerQuote = await admin
      .get(
        `/api/v1/admin/bookings/${studio.booking.id}/cancellation-quote?initiator=CUSTOMER`,
      )
      .expect(200);
    expect(customerQuote.body.refundPercent).toBe(40);
    const cancelled = await admin
      .post(`/api/v1/admin/bookings/${studio.booking.id}/cancel`)
      .send({ reason: 'Nhiếp ảnh gia ốm', initiator: 'STUDIO' })
      .expect(201);
    expect(cancelled.body).toMatchObject({
      status: 'CANCELLED',
      cancelledBy: 'STUDIO',
      cancellationRefundVnd: 500_000,
    });
    // Admin-created refunds may wait for the customer's bank account.
    const waiting = await prisma.refund.findFirstOrThrow({
      where: { paymentId: studio.deposit.id },
    });
    expect(waiting.recipientAccountNumber).toBeNull();
    await customer
      .put(`/api/v1/bookings/${studio.booking.id}/refund-account`)
      .send({
        bankCode: 'Techcombank',
        accountNumber: '19031234',
        accountName: 'Le Van C',
      })
      .expect(200);

    // Pending deposit, customer cancels, then the transfer arrives late.
    const late = await bookAndPay(customer, dayAt(10, '05:00'), 'four', false);
    const lateQuote = await customer
      .get(`/api/v1/bookings/${late.booking.id}/cancellation-quote`)
      .expect(200);
    expect(lateQuote.body).toMatchObject({ paidVnd: 0, refundVnd: 0 });
    await customer
      .post(`/api/v1/bookings/${late.booking.id}/cancel`)
      .send({ reason: 'Không cần nữa' })
      .expect(201);
    const lateMoney = await webhook(
      transfer('in', 500_000, late.deposit.transfer.content),
    ).expect(200);
    expect(lateMoney.body.outcome).toBe('NEEDS_REVIEW');
    const latePayment = await prisma.payment.findUniqueOrThrow({
      where: { id: late.deposit.id },
    });
    expect(latePayment.status).toBe('LATE_PAID');
    const request = await admin
      .post(`/api/v1/admin/payments/${late.deposit.id}/refund-requests`)
      .send({
        amountVnd: 500_000,
        reason: 'Tiền đến sau khi hủy',
        refundAccount: {
          bankCode: 'BIDV',
          accountNumber: '12345678',
          accountName: 'Le Van C',
        },
      })
      .expect(201);
    expect(request.body.transfer.qrImageUrl).toContain('bank=BIDV');
    await admin
      .post(`/api/v1/admin/payments/${late.deposit.id}/refund-requests`)
      .send({ amountVnd: 1, reason: 'too much' })
      .expect(400);
    await webhook(transfer('out', 500_000, request.body.transferCode)).expect(
      200,
    );
    expect(
      (
        await prisma.payment.findUniqueOrThrow({
          where: { id: late.deposit.id },
        })
      ).status,
    ).toBe('REFUNDED');
    const log = await admin
      .get('/api/v1/admin/payments/bank-transactions?outcome=NEEDS_REVIEW')
      .expect(200);
    expect(log.body.total).toBeGreaterThan(0);
    expect(typeof log.body.rows[0].amountVnd).toBe('number');
  });

  it('accepts API key authentication and validates studio cancellation tiers', async () => {
    env.PAYMENT_SEPAY_WEBHOOK_AUTH = 'apikey';
    try {
      const body = transfer('in', 1_000, 'khong ma');
      await request(app.getHttpServer())
        .post('/api/v1/payment-webhooks/sepay')
        .set('Authorization', 'Apikey wrong_key_wrong_key_wrong')
        .send(body)
        .expect(401);
      const ok = await request(app.getHttpServer())
        .post('/api/v1/payment-webhooks/sepay')
        .set('Authorization', `Apikey ${API_KEY}`)
        .send(body)
        .expect(200);
      expect(ok.body.success).toBe(true);
    } finally {
      env.PAYMENT_SEPAY_WEBHOOK_AUTH = 'hmac';
    }
    const admin = await login('admin');
    await admin
      .patch('/api/v1/admin/studio')
      .send({
        cancellationTiers: [
          { minHoursBefore: 72, refundPercent: 50 },
          { minHoursBefore: 24, refundPercent: 80 },
        ],
      })
      .expect(400);
    const saved = await admin
      .patch('/api/v1/admin/studio')
      .send({
        cancellationTiers: [
          { minHoursBefore: 0, refundPercent: 40 },
          { minHoursBefore: 200, refundPercent: 100 },
        ],
      })
      .expect(200);
    expect(saved.body.cancellationTiers[0]).toEqual({
      minHoursBefore: 200,
      refundPercent: 100,
    });
  });
});
