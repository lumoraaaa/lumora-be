import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { UnauthorizedException } from '@nestjs/common';
import { z } from 'zod';
import { env } from '../../config/env.js';

/**
 * Banks accepted by qr.sepay.vn (`short_name` from https://qr.sepay.vn/banks.json).
 * Used to validate customer refund accounts and to render VietQR images.
 */
export const VIETQR_BANKS = [
  { code: 'Vietcombank', name: 'Vietcombank (VCB)' },
  { code: 'VietinBank', name: 'VietinBank' },
  { code: 'BIDV', name: 'BIDV' },
  { code: 'Agribank', name: 'Agribank' },
  { code: 'MBBank', name: 'MB Bank' },
  { code: 'Techcombank', name: 'Techcombank' },
  { code: 'ACB', name: 'ACB' },
  { code: 'VPBank', name: 'VPBank' },
  { code: 'TPBank', name: 'TPBank' },
  { code: 'Sacombank', name: 'Sacombank' },
  { code: 'HDBank', name: 'HDBank' },
  { code: 'VIB', name: 'VIB' },
  { code: 'SHB', name: 'SHB' },
  { code: 'SeABank', name: 'SeABank' },
  { code: 'OCB', name: 'OCB' },
  { code: 'MSB', name: 'MSB' },
  { code: 'Eximbank', name: 'Eximbank' },
  { code: 'LienVietPostBank', name: 'LPBank (Lộc Phát)' },
  { code: 'NamABank', name: 'Nam A Bank' },
  { code: 'BacABank', name: 'Bac A Bank' },
  { code: 'ABBANK', name: 'ABBANK' },
  { code: 'VietCapitalBank', name: 'BVBank (Bản Việt)' },
  { code: 'PVcomBank', name: 'PVcomBank' },
  { code: 'NCB', name: 'NCB' },
  { code: 'KienLongBank', name: 'KienlongBank' },
  { code: 'BaoVietBank', name: 'BaoViet Bank' },
  { code: 'VietABank', name: 'VietABank' },
  { code: 'VietBank', name: 'Vietbank' },
  { code: 'PGBank', name: 'PGBank' },
  { code: 'SCB', name: 'SCB' },
  { code: 'SaigonBank', name: 'Saigonbank' },
  { code: 'ShinhanBank', name: 'Shinhan Bank' },
  { code: 'Woori', name: 'Woori Bank' },
  { code: 'CIMB', name: 'CIMB' },
  { code: 'HSBC', name: 'HSBC' },
  { code: 'StandardChartered', name: 'Standard Chartered' },
  { code: 'UnitedOverseas', name: 'UOB' },
  { code: 'COOPBANK', name: 'Co-opBank' },
] as const;

export const VIETQR_BANK_CODES: string[] = VIETQR_BANKS.map(
  (bank) => bank.code,
);

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const TRANSFER_CODE_SUFFIX_LENGTH = 10;

function randomSuffix() {
  let value = '';
  for (let index = 0; index < TRANSFER_CODE_SUFFIX_LENGTH; index += 1)
    value += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return value;
}

export function newPaymentCode() {
  return `${env.PAYMENT_SEPAY_PAYMENT_CODE_PREFIX}${randomSuffix()}`;
}

export function newRefundCode() {
  return `${env.PAYMENT_SEPAY_REFUND_CODE_PREFIX}${randomSuffix()}`;
}

function findCode(prefix: string, ...sources: (string | null | undefined)[]) {
  const pattern = new RegExp(
    `${prefix}[A-Z0-9]{${TRANSFER_CODE_SUFFIX_LENGTH}}`,
  );
  for (const source of sources) {
    if (!source) continue;
    // Banks may upper-case the content and strip spaces or punctuation.
    const match = source
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, ' ')
      .match(pattern);
    if (match) return match[0];
  }
  return null;
}

export const extractPaymentCode = (
  code?: string | null,
  content?: string | null,
) => findCode(env.PAYMENT_SEPAY_PAYMENT_CODE_PREFIX, code, content);

export const extractRefundCode = (
  code?: string | null,
  content?: string | null,
) => findCode(env.PAYMENT_SEPAY_REFUND_CODE_PREFIX, code, content);

export function vietQrUrl(input: {
  bankCode: string;
  accountNumber: string;
  amountVnd: number;
  content: string;
}) {
  const url = new URL(env.PAYMENT_SEPAY_QR_BASE_URL);
  url.searchParams.set('acc', input.accountNumber);
  url.searchParams.set('bank', input.bankCode);
  url.searchParams.set('amount', String(input.amountVnd));
  url.searchParams.set('des', input.content);
  return url.toString();
}

export function sepayTransferInstructions(payment: {
  amountVnd: number;
  providerReference: string | null;
}) {
  if (
    !payment.providerReference ||
    !env.PAYMENT_SEPAY_BANK_CODE ||
    !env.PAYMENT_SEPAY_ACCOUNT_NUMBER
  )
    return null;
  return {
    bankCode: env.PAYMENT_SEPAY_BANK_CODE,
    bankName:
      VIETQR_BANKS.find((bank) => bank.code === env.PAYMENT_SEPAY_BANK_CODE)?.name ??
      env.PAYMENT_SEPAY_BANK_CODE,
    accountNumber: env.PAYMENT_SEPAY_ACCOUNT_NUMBER,
    accountName: env.PAYMENT_SEPAY_ACCOUNT_NAME ?? '',
    amountVnd: payment.amountVnd,
    content: payment.providerReference,
    qrImageUrl: vietQrUrl({
      bankCode: env.PAYMENT_SEPAY_BANK_CODE,
      accountNumber: env.PAYMENT_SEPAY_ACCOUNT_NUMBER,
      amountVnd: payment.amountVnd,
      content: payment.providerReference,
    }),
  };
}

export function refundTransferInstructions(refund: {
  amountVnd: number;
  transferCode: string | null;
  recipientBankCode: string | null;
  recipientAccountNumber: string | null;
  recipientAccountName: string | null;
}) {
  if (
    !refund.transferCode ||
    !refund.recipientBankCode ||
    !refund.recipientAccountNumber
  )
    return null;
  return {
    bankCode: refund.recipientBankCode,
    accountNumber: refund.recipientAccountNumber,
    accountName: refund.recipientAccountName ?? '',
    amountVnd: refund.amountVnd,
    content: refund.transferCode,
    qrImageUrl: vietQrUrl({
      bankCode: refund.recipientBankCode,
      accountNumber: refund.recipientAccountNumber,
      amountVnd: refund.amountVnd,
      content: refund.transferCode,
    }),
  };
}

const MAX_SKEW_SECONDS = 300;

export function signSepayWebhook(
  timestamp: string,
  rawBody: Buffer | string,
  secret: string,
) {
  return `sha256=${createHmac('sha256', secret)
    .update(`${timestamp}.`)
    .update(rawBody)
    .digest('hex')}`;
}

function safeEqual(left: string, right: string) {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Verifies the webhook exactly as configured in my.sepay.vn:
 * - HMAC-SHA256: `X-SePay-Signature: sha256=<hex>` over `${X-SePay-Timestamp}.${rawBody}`.
 * - API Key: `Authorization: Apikey <key>`.
 */
export function verifySepayWebhook(input: {
  rawBody?: Buffer;
  signature?: string;
  timestamp?: string;
  authorization?: string;
}) {
  if (env.PAYMENT_SEPAY_WEBHOOK_AUTH === 'apikey') {
    const key = env.PAYMENT_SEPAY_API_KEY;
    const header = input.authorization ?? '';
    if (
      !key ||
      !header.startsWith('Apikey ') ||
      !safeEqual(header.slice(7), key)
    )
      throw new UnauthorizedException('Xác thực webhook SePay không hợp lệ.');
    return;
  }
  const secret = env.PAYMENT_SEPAY_WEBHOOK_SECRET;
  const time = Number(input.timestamp);
  if (
    !secret ||
    !input.rawBody ||
    !input.signature ||
    !Number.isInteger(time) ||
    Math.abs(Date.now() / 1000 - time) > MAX_SKEW_SECONDS
  )
    throw new UnauthorizedException('Chữ ký webhook SePay không hợp lệ.');
  const expected = signSepayWebhook(
    String(input.timestamp),
    input.rawBody,
    secret,
  );
  if (!safeEqual(expected, input.signature.trim().toLowerCase()))
    throw new UnauthorizedException('Chữ ký webhook SePay không hợp lệ.');
}

const nullableText = z
  .union([z.string(), z.number(), z.null()])
  .optional()
  .transform((value) =>
    value === null || value === undefined || value === ''
      ? null
      : String(value),
  );

export const sepayPayloadSchema = z.object({
  id: z.union([z.number().int(), z.string().min(1).max(64)]),
  gateway: nullableText,
  transactionDate: nullableText,
  accountNumber: nullableText,
  subAccount: nullableText,
  code: nullableText,
  content: nullableText.transform((value) => value ?? ''),
  transferType: z.enum(['in', 'out']),
  transferAmount: z.coerce.number().int().nonnegative(),
  referenceCode: nullableText,
  description: nullableText,
});

export type SepayPayload = z.infer<typeof sepayPayloadSchema>;
