import { createHmac, timingSafeEqual } from 'node:crypto';
import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import QRCode from 'qrcode';
import { env } from '../../config/env.js';
import type { SandboxWebhookDto } from './payments.dto.js';

function secret() {
  return env.PAYMENT_SANDBOX_WEBHOOK_SECRET ?? env.AUTH_JWT_SECRET;
}

export function assertSandboxEnabled() {
  if (env.NODE_ENV === 'production')
    throw new ForbiddenException(
      'Cổng thanh toán sandbox không hoạt động trong production.',
    );
}

export function sandboxToken(paymentId: string) {
  return createHmac('sha256', secret())
    .update(`checkout:${paymentId}`)
    .digest('hex');
}

export function verifySandboxToken(paymentId: string, token: string) {
  assertSandboxEnabled();
  if (!/^[a-f0-9]{64}$/.test(token)) throw new UnauthorizedException();
  const expected = Buffer.from(sandboxToken(paymentId), 'hex');
  if (!timingSafeEqual(expected, Buffer.from(token, 'hex')))
    throw new UnauthorizedException();
}

export async function sandboxCheckout(paymentId: string) {
  assertSandboxEnabled();
  const url = new URL(`/pay/sandbox/${paymentId}`, env.APP_PUBLIC_URL);
  url.searchParams.set('token', sandboxToken(paymentId));
  return {
    checkoutUrl: url.toString(),
    qrDataUrl: await QRCode.toDataURL(url.toString(), {
      margin: 1,
      width: 220,
    }),
  };
}

export function webhookPayload(dto: SandboxWebhookDto) {
  return `${dto.eventId}.${dto.paymentId}.${dto.amountVnd}.${dto.result}`;
}

export function signSandboxWebhook(timestamp: string, dto: SandboxWebhookDto) {
  return createHmac('sha256', secret())
    .update(`${timestamp}.${webhookPayload(dto)}`)
    .digest('hex');
}

export function verifySandboxWebhook(
  timestamp: string,
  signature: string,
  dto: SandboxWebhookDto,
) {
  assertSandboxEnabled();
  const time = Number(timestamp);
  if (
    !Number.isInteger(time) ||
    Math.abs(Date.now() - time * 1000) > 5 * 60_000 ||
    !/^[a-f0-9]{64}$/.test(signature)
  )
    throw new UnauthorizedException('Chữ ký thanh toán không hợp lệ.');
  const expected = Buffer.from(signSandboxWebhook(timestamp, dto), 'hex');
  if (!timingSafeEqual(expected, Buffer.from(signature, 'hex')))
    throw new UnauthorizedException('Chữ ký thanh toán không hợp lệ.');
}
