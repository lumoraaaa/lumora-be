import { randomUUID } from 'node:crypto';
import { hashPassword } from '../src/modules/auth/password.js';
import { PrismaService } from '../src/modules/database/prisma.service.js';
import { InvoicesService } from '../src/modules/finance/invoices.service.js';
import { RevenueService } from '../src/modules/finance/revenue.service.js';

describe('Admin revenue and internal invoices (e2e)', () => {
  const prisma = new PrismaService();
  const revenue = new RevenueService(prisma);
  const invoices = new InvoicesService(prisma);

  afterAll(async () => prisma.$disconnect());

  it('recognizes confirmed cash once and issues one immutable invoice per fully paid booking', async () => {
    const suffix = randomUUID().slice(0, 8);
    const users: string[] = [];
    let photographerId = '';
    let bookingId = '';
    let paymentId = '';
    let invoiceId = '';
    try {
      const before = await revenue.report({ period: '30d', page: 1, perPage: 10, sort: 'occurredAt', order: 'desc' });
      const passwordHash = await hashPassword(`FinanceFixture-${suffix}`);
      const admin = await prisma.user.create({ data: { name: 'Finance Admin', email: `finance-admin-${suffix}@example.test`, role: 'ADMIN', passwordHash } });
      const photo = await prisma.user.create({ data: { name: 'Finance Photo', email: `finance-photo-${suffix}@example.test`, role: 'PHOTOGRAPHER', passwordHash } });
      users.push(admin.id, photo.id);
      const actor = { id: admin.id, name: admin.name, email: admin.email, role: admin.role };
      const profile = await prisma.photographerProfile.create({ data: { userId: photo.id, displayName: 'Finance Photo' } });
      photographerId = profile.id;
      const startAt = new Date(Date.now() + 86_400_000);
      const booking = await prisma.shootBooking.create({ data: {
        code: `FIN-${suffix}`, photographerId: profile.id, createdById: admin.id,
        customerName: `Finance Customer ${suffix}`, customerEmail: `buyer-${suffix}@example.test`,
        location: 'Studio', packageNameSnapshot: 'Chân dung', priceSnapshotVnd: 2_000_000,
        basePriceSnapshotVnd: 2_000_000, status: 'SHOT', startAt,
        endAt: new Date(startAt.getTime() + 3_600_000),
      } });
      bookingId = booking.id;
      await expect(invoices.issue(actor, bookingId)).rejects.toThrow('chưa được thanh toán đủ');
      const payment = await prisma.payment.create({ data: {
        bookingId, kind: 'FINAL', method: 'CASH', status: 'SUCCEEDED',
        amountVnd: 2_000_000, receivedVnd: 2_000_000,
        evidenceReference: `FIN-${suffix}`,
      } });
      paymentId = payment.id;
      const afterPayment = await revenue.report({ period: '30d', page: 1, perPage: 10, sort: 'occurredAt', order: 'desc' });
      expect(afterPayment.summary.netVnd - before.summary.netVnd).toBe(2_000_000);
      expect(afterPayment.ledger.rows.find((row) => row.paymentId === payment.id)?.amountVnd).toBe(2_000_000);
      const eligible = await invoices.eligible({ q: booking.code ?? '' });
      expect(eligible.some((row) => row.id === bookingId)).toBe(true);
      const issued = await invoices.issue(actor, bookingId);
      invoiceId = issued.id;
      expect(issued.number).toMatch(/^HD-\d{4}-\d{6}$/);
      expect(issued.receivedAtIssueVnd).toBe(2_000_000);
      expect((await invoices.issue(actor, bookingId)).id).toBe(issued.id);
      expect((await invoices.list({ page: 1, perPage: 10, q: booking.code ?? '', sort: 'issuedAt', order: 'desc' })).total).toBe(1);
      await prisma.refund.create({ data: {
        paymentId, amountVnd: 300_000, method: 'CASH', status: 'COMPLETED',
        reason: 'Fixture refund', completedAt: new Date(),
      } });
      const afterRefund = await revenue.report({ period: '30d', page: 1, perPage: 10, sort: 'occurredAt', order: 'desc' });
      expect(afterRefund.summary.netVnd - before.summary.netVnd).toBe(1_700_000);
      expect((await invoices.detail(invoiceId)).currentNetPaidVnd).toBe(1_700_000);
      const voided = await invoices.void(actor, invoiceId, 'Khách yêu cầu điều chỉnh');
      expect(voided.status).toBe('VOID');
      await expect(invoices.issue(actor, bookingId)).rejects.toThrow();
      expect((await prisma.payment.findUniqueOrThrow({ where: { id: paymentId } })).status).toBe('SUCCEEDED');
    } finally {
      if (invoiceId) await prisma.invoice.delete({ where: { id: invoiceId } });
      if (paymentId) {
        await prisma.refund.deleteMany({ where: { paymentId } });
        await prisma.payment.delete({ where: { id: paymentId } });
      }
      if (bookingId) await prisma.shootBooking.delete({ where: { id: bookingId } });
      if (photographerId) await prisma.photographerProfile.delete({ where: { id: photographerId } });
      if (users.length) await prisma.user.deleteMany({ where: { id: { in: users } } });
    }
  });
});
