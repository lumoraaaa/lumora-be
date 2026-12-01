import { Injectable, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import { CatalogService } from '../../catalog/catalog.service.js';
import { computeBookingQuote } from '../../bookings/booking-quote.js';
import type { ToolDefinition, ToolResult } from '../ai.types.js';
import { formatVnd } from '../time.js';
import { clip, packageCard } from './format.js';

const slug = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'slug không hợp lệ');
const vnd = z.number().int().min(0).max(2_000_000_000);

const searchSchema = z.object({
  categorySlug: slug
    .optional()
    .describe('Slug danh mục lấy từ kết quả trước, ví dụ "gia-dinh".'),
  query: z
    .string()
    .trim()
    .min(1)
    .max(60)
    .optional()
    .describe('Từ khóa khớp tên hoặc mô tả ngắn của gói.'),
  minPriceVnd: vnd.optional(),
  maxPriceVnd: vnd.optional(),
  budgetVnd: vnd
    .optional()
    .describe(
      'Chỉ truyền khi khách đã nêu rõ ngân sách (VND). Không truyền 0 khi khách chưa nêu ngân sách.',
    ),
  limit: z.number().int().min(1).max(6).default(4),
});

const detailSchema = z
  .object({ slug: slug.optional(), packageId: z.uuid().optional() })
  .refine((value) => value.slug || value.packageId, {
    message: 'Cần slug hoặc packageId.',
  });

const quoteSchema = z.object({
  packageId: z.uuid(),
  addOnIds: z
    .array(z.uuid())
    .max(20)
    .default([])
    .refine(
      (ids) => new Set(ids).size === ids.length,
      'Dịch vụ bổ sung bị trùng.',
    ),
});

@Injectable()
export class CatalogTools {
  constructor(private readonly catalog: CatalogService) {}

  /** Public packages with active add-ons; the catalog is small (seed: 8). */
  async allPackages() {
    return this.catalog.publicPackages({});
  }

  async findPackage(id: string) {
    const item = (await this.allPackages()).find((entry) => entry.id === id);
    if (!item)
      throw new NotFoundException('Không tìm thấy gói chụp công khai.');
    return item;
  }

  definitions(): ToolDefinition[] {
    const searchPackages: ToolDefinition<z.infer<typeof searchSchema>> = {
      name: 'search_packages',
      label: 'Đang tìm gói chụp phù hợp…',
      description:
        'Tìm các gói chụp đang mở bán theo danh mục, từ khóa, khoảng giá hoặc ngân sách. Chỉ lọc theo ngân sách khi khách nói rõ số tiền; không tự đặt ngân sách bằng 0. Trả về danh mục hiện có và tối đa `limit` gói kèm giá, thời lượng, số ảnh và dịch vụ bổ sung. Gọi khi khách hỏi về dịch vụ, nêu ngân sách hoặc chưa chọn gói.',
      schema: searchSchema,
      audience: 'public',
      run: async (input) => {
        // Zero from a model-generated call means no usable price ceiling.
        // Treat it as an omitted filter so it cannot hide every paid package.
        const budget = input.budgetVnd || undefined;
        const categories = (await this.catalog.publicCategories()).map(
          (item) => ({
            slug: item.slug,
            name: item.name,
          }),
        );
        const filters = {
          category: input.categorySlug,
          minPrice: input.minPriceVnd,
          maxPrice: input.maxPriceVnd,
        };
        if (
          filters.minPrice !== undefined &&
          filters.maxPrice !== undefined &&
          filters.minPrice > filters.maxPrice
        )
          return {
            ok: false,
            error: {
              code: 'VALIDATION',
              message: 'minPriceVnd không được lớn hơn maxPriceVnd.',
              retryable: true,
            },
          };
        let packages = await this.catalog.publicPackages({
          ...filters,
          q: input.query,
        });
        let queryRelaxed = false;
        if (input.query && packages.length === 0) {
          // `q` only matches name/summary; fall back so the model can rank by need.
          packages = await this.catalog.publicPackages(filters);
          queryRelaxed = true;
        }
        const overBudget: string[] = [];
        if (budget !== undefined) {
          for (const item of packages)
            if (item.priceVnd > budget)
              overBudget.push(`${item.name} (${formatVnd(item.priceVnd)})`);
          packages = packages.filter((item) => item.priceVnd <= budget);
        }
        const cards = packages.slice(0, input.limit).map(packageCard);
        return {
          ok: true,
          data: {
            categories,
            totalMatched: packages.length,
            queryRelaxed,
            budgetAppliedVnd: budget ?? null,
            packages: cards.map((card, index) => ({
              ...card,
              summary: clip(packages[index].summary, 200),
              coverImageUrl: undefined,
              addOnsWithinBudget:
                budget === undefined
                  ? undefined
                  : card.addOns
                      .filter(
                        (addOn) => card.priceVnd + addOn.priceVnd <= budget,
                      )
                      .map((addOn) => addOn.name),
            })),
            overBudget: overBudget.slice(0, 4),
            note: 'Gói không có trường số người tối đa; mọi nhận định về số người là gợi ý.',
          },
          ui: cards.length
            ? [{ v: 1, type: 'service_cards', items: cards }]
            : undefined,
        } satisfies ToolResult;
      },
      updateState: (_input, result, state) => {
        const packages = result.ok
          ? (
              result.data as {
                packages: { id: string; slug: string; name: string }[];
              }
            ).packages
          : [];
        return packages.length === 1
          ? {
              ...state,
              packageId: packages[0].id,
              packageSlug: packages[0].slug,
              packageName: packages[0].name,
            }
          : state;
      },
    };

    const getPackageDetail: ToolDefinition<z.infer<typeof detailSchema>> = {
      name: 'get_package_detail',
      label: 'Đang xem chi tiết gói…',
      description:
        'Lấy mô tả đầy đủ, giá, thời lượng, số ảnh, thời gian giao ảnh và dịch vụ bổ sung của một gói theo slug hoặc packageId đã có trong kết quả trước.',
      schema: detailSchema,
      audience: 'public',
      run: async (input) => {
        const item = input.packageId
          ? await this.findPackage(input.packageId)
          : await this.catalog.publicPackage(input.slug!);
        const card = packageCard(item);
        return {
          ok: true,
          data: {
            ...card,
            coverImageUrl: undefined,
            summary: clip(item.summary, 300),
            description: clip(item.description, 1500),
            addOns: card.addOns.map((addOn, index) => ({
              ...addOn,
              description: clip(item.addOns[index]?.description, 200),
            })),
          },
          ui: [{ v: 1, type: 'service_cards', items: [card] }],
        };
      },
      updateState: (_input, result, state) => {
        if (!result.ok) return state;
        const data = result.data as { id: string; slug: string; name: string };
        return {
          ...state,
          packageId: data.id,
          packageSlug: data.slug,
          packageName: data.name,
        };
      },
    };

    const quoteBooking: ToolDefinition<z.infer<typeof quoteSchema>> = {
      name: 'quote_booking',
      label: 'Đang tính chi phí…',
      description:
        'Tính tổng chi phí dự kiến của một gói và các dịch vụ bổ sung đã chọn, đúng công thức hệ thống dùng khi tạo lịch hẹn. Gọi mỗi khi khách hỏi tổng tiền hoặc thêm/bỏ dịch vụ bổ sung.',
      schema: quoteSchema,
      audience: 'public',
      run: async (input) => {
        const item = await this.findPackage(input.packageId);
        const addOns = input.addOnIds.map((id) =>
          item.addOns.find((addOn) => addOn.id === id),
        );
        if (addOns.some((addOn) => !addOn))
          return {
            ok: false,
            error: {
              code: 'POLICY_BLOCKED',
              message: 'Dịch vụ bổ sung không còn áp dụng cho gói này.',
              retryable: true,
            },
          };
        const quote = computeBookingQuote(
          item,
          addOns.map((addOn) => addOn!),
        );
        const paymentNote =
          'Thanh toán toàn bộ: ngay khi đặt bằng QR hoặc sau buổi chụp; không có đặt cọc.';
        return {
          ok: true,
          data: {
            packageName: item.name,
            basePriceVnd: quote.basePriceVnd,
            basePriceLabel: formatVnd(quote.basePriceVnd),
            addOns: quote.addOns.map((addOn) => ({
              ...addOn,
              priceLabel: formatVnd(addOn.priceVnd),
            })),
            totalVnd: quote.totalVnd,
            totalLabel: formatVnd(quote.totalVnd),
            paymentNote,
            isEstimate: true,
          },
          ui: [
            {
              v: 1,
              type: 'price_breakdown',
              packageName: item.name,
              packageSlug: item.slug,
              basePriceLabel: formatVnd(quote.basePriceVnd),
              addOns: quote.addOns.map((addOn) => ({
                name: addOn.name,
                priceLabel: formatVnd(addOn.priceVnd),
              })),
              totalVnd: quote.totalVnd,
              totalLabel: formatVnd(quote.totalVnd),
              paymentNote,
            },
          ],
        };
      },
      updateState: (input, result, state) =>
        result.ok
          ? { ...state, packageId: input.packageId, addOnIds: input.addOnIds }
          : state,
    };

    return [searchPackages, getPackageDetail, quoteBooking];
  }
}
