import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { StudioService } from '../../studio/studio.service.js';
import type { ToolDefinition } from '../ai.types.js';
import { WEEKDAY_KEYS, WEEKDAY_LABELS } from '../time.js';
import { clip } from './format.js';

const infoSchema = z.object({
  topics: z
    .array(
      z.enum([
        'contact',
        'hours',
        'areas',
        'payment',
        'reschedule',
        'cancellation',
      ]),
    )
    .max(6)
    .optional()
    .describe('Chỉ lấy các mục cần; bỏ trống để lấy tất cả.'),
});

const supportSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(2)
    .max(300)
    .describe('Tóm tắt ngắn lý do khách cần nhân viên.'),
});

/** Monday first, the way Vietnamese customers read a week. */
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];

@Injectable()
export class StudioTools {
  constructor(private readonly studio: StudioService) {}

  async info() {
    return this.studio.get() as Promise<{
      name?: string;
      tagline?: string | null;
      address?: string | null;
      serviceAreas: string[];
      contactEmail?: string | null;
      contactPhone?: string | null;
      openingHours?: unknown;
      paymentPolicy?: string | null;
      reschedulePolicy?: string | null;
      rescheduleCutoffHours: number;
      cancellationPolicy?: string | null;
    }>;
  }

  definitions(): ToolDefinition[] {
    const getStudioInfo: ToolDefinition<z.infer<typeof infoSchema>> = {
      name: 'get_studio_info',
      label: 'Đang xem thông tin studio…',
      description:
        'Thông tin studio: địa chỉ, liên hệ, giờ mở cửa từng ngày, vùng phục vụ, chính sách thanh toán, đổi lịch và hủy lịch (văn bản studio cấu hình). Trường null nghĩa là studio chưa cung cấp.',
      schema: infoSchema,
      audience: 'public',
      run: async (input) => {
        const studio = await this.info();
        const want = (topic: string) =>
          !input.topics?.length || input.topics.includes(topic as never);
        const hours =
          studio.openingHours &&
          typeof studio.openingHours === 'object' &&
          !Array.isArray(studio.openingHours)
            ? (studio.openingHours as Record<string, unknown>)
            : {};
        const data: Record<string, unknown> = {
          name: studio.name ?? 'Lumora',
          tagline: studio.tagline ?? null,
        };
        if (want('contact')) {
          data.address = studio.address ?? null;
          data.contactPhone = studio.contactPhone ?? null;
          data.contactEmail = studio.contactEmail ?? null;
        }
        if (want('hours'))
          data.openingHours = WEEK_ORDER.map((weekday) => {
            const value = hours[WEEKDAY_KEYS[weekday]];
            return {
              weekday: WEEKDAY_KEYS[weekday],
              label: WEEKDAY_LABELS[weekday],
              hours:
                typeof value === 'string' &&
                /^\d{2}:\d{2}-\d{2}:\d{2}$/.test(value)
                  ? value
                  : null,
            };
          });
        if (want('areas')) data.serviceAreas = studio.serviceAreas;
        if (want('payment'))
          data.paymentPolicy = clip(studio.paymentPolicy, 600);
        if (want('reschedule')) {
          data.reschedulePolicy = clip(studio.reschedulePolicy, 600);
          data.rescheduleCutoffHours = studio.rescheduleCutoffHours;
        }
        if (want('cancellation'))
          data.cancellationPolicy = clip(studio.cancellationPolicy, 600);
        data.notes = [
          'Khi đặt lịch, khách chọn một trong hai cách: thanh toán ngay toàn bộ bằng QR (lịch được giữ 30 phút để thanh toán, quá hạn thì đơn tự hủy) hoặc thanh toán toàn bộ sau buổi chụp. Không có đặt cọc.',
          'Đơn trả sau hủy trước giờ chụp không phát sinh phí. Đơn đã thanh toán trước được hoàn theo mốc hủy của studio; số tiền của một đơn cụ thể chỉ lấy từ hệ thống theo đơn đó.',
          'Studio tự phân công nhiếp ảnh gia; khách không chọn được nhiếp ảnh gia khi đặt.',
        ];
        return { ok: true, data };
      },
    };

    const requestHumanSupport: ToolDefinition<z.infer<typeof supportSchema>> = {
      name: 'request_human_support',
      label: 'Đang chuẩn bị kết nối nhân viên…',
      description:
        'Đưa cho khách cách liên hệ nhân viên studio (điện thoại, email, trang gửi yêu cầu hỗ trợ). Gọi khi khách khiếu nại, yêu cầu gặp người, câu hỏi vượt quá dữ liệu bạn có, hoặc công cụ lỗi liên tiếp.',
      schema: supportSchema,
      audience: 'public',
      run: async (_input, context) => {
        const studio = await this.info();
        const customer = context.user?.role === 'CUSTOMER';
        return {
          ok: true,
          data: {
            contactPhone: studio.contactPhone ?? null,
            contactEmail: studio.contactEmail ?? null,
            address: studio.address ?? null,
            canOpenTicket: customer,
            note: customer
              ? 'Khách có thể gửi yêu cầu hỗ trợ tại trang Hỗ trợ trong tài khoản; nhân viên phản hồi ở đó.'
              : 'Khách chưa đăng nhập: liên hệ qua điện thoại/email, hoặc đăng nhập để gửi yêu cầu hỗ trợ.',
          },
          ui: [
            {
              v: 1,
              type: 'human_support',
              contactPhone: studio.contactPhone ?? null,
              contactEmail: studio.contactEmail ?? null,
              address: studio.address ?? null,
              supportUrl: customer ? '/account/support/new' : null,
              loginUrl: customer
                ? null
                : '/login?next=%2Faccount%2Fsupport%2Fnew',
            },
          ],
        };
      },
    };

    return [getStudioInfo, requestHumanSupport];
  }
}
