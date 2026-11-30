import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { PrismaService } from '../../database/prisma.service.js';
import type { ToolDefinition } from '../ai.types.js';
import { KnowledgeRetrievalService } from '../knowledge/knowledge-retrieval.service.js';

const schema = z.object({
  query: z
    .string()
    .trim()
    .min(2)
    .max(300)
    .describe(
      'Câu hỏi đầy đủ, tự đứng được (thay "nó/cái đó" bằng chủ đề cụ thể), bằng tiếng Việt.',
    ),
  category: z
    .string()
    .trim()
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
    .max(80)
    .optional()
    .describe(
      'Slug danh mục nếu chắc chắn; bỏ trống để tìm trong mọi danh mục.',
    ),
});

/**
 * search_studio_knowledge: retrieval over the published knowledge base
 * (policies, process, FAQ, preparation, outfit/concept advice). Prices,
 * schedules and bookings are never in the knowledge base; other tools serve them.
 */
@Injectable()
export class KnowledgeTools {
  private categoryCache: { slugs: string[]; at: number } | null = null;

  constructor(
    private readonly retrieval: KnowledgeRetrievalService,
    private readonly prisma: PrismaService,
  ) {}

  private async categories() {
    if (!this.categoryCache || Date.now() - this.categoryCache.at > 60_000) {
      const rows = await this.prisma.aiKnowledgeCategory.findMany({
        where: { isActive: true },
        orderBy: { sortOrder: 'asc' },
        select: { slug: true },
      });
      this.categoryCache = {
        slugs: rows.map((row) => row.slug),
        at: Date.now(),
      };
    }
    return this.categoryCache.slugs;
  }

  definitions(): ToolDefinition[] {
    const search: ToolDefinition<z.infer<typeof schema>> = {
      name: 'search_studio_knowledge',
      label: 'Đang tra cứu tài liệu của studio…',
      description:
        'Tra cứu cơ sở tri thức chính thức của Lumora: chính sách đặt lịch, đổi/hủy lịch, thanh toán, quy trình chụp, chỉnh sửa và bàn giao ảnh, chuẩn bị trước buổi chụp, tư vấn trang phục/concept, câu hỏi thường gặp, thông tin giới thiệu studio. BẮT BUỘC gọi trước khi trả lời về chính sách, quy định, quy trình. Không dùng để hỏi giá gói (search_packages/quote_booking) hay lịch trống (check_availability). Danh mục: thong-tin-studio, chinh-sach-dat-lich, chinh-sach-doi-huy, chinh-sach-thanh-toan, quy-trinh-chup, chinh-sua-ban-giao, chuan-bi, trang-phuc-concept, cau-hoi-thuong-gap, huong-dan-khac.',
      schema,
      audience: 'public',
      run: async (input, context) => {
        const category =
          input.category && (await this.categories()).includes(input.category)
            ? input.category
            : null;
        const result = await this.retrieval.search({
          query: input.query,
          categorySlug: category,
          topK: context.settings.ragTopK,
          minScore: context.settings.ragMinScore,
          hybrid: context.settings.ragHybrid,
          maxContextTokens: context.settings.ragMaxContextTokens,
          history: context.history,
          source: context.channel === 'PLAYGROUND' ? 'PLAYGROUND' : 'CHAT',
          conversationId: context.conversationId,
        });
        if (result.errorCode)
          return {
            ok: false,
            error: {
              code: 'INTERNAL',
              message:
                'Không tra cứu được tài liệu lúc này. Hãy nói với khách là chưa kiểm tra được và gợi ý liên hệ studio.',
              retryable: false,
            },
          };
        // Citation ids are unique across every search of the same reply.
        const results = result.results.map((item) => {
          context.turn.nextCitation += 1;
          const citationId = `K${context.turn.nextCitation}`;
          const url = item.sourcePublic ? item.sourceUrl : null;
          context.turn.sources.set(citationId, {
            citationId,
            documentId: item.documentId,
            title: item.documentTitle,
            category: item.category.name,
            url,
          });
          return {
            citationId,
            documentId: item.documentId,
            documentTitle: item.documentTitle,
            documentVersion: item.documentVersion,
            category: item.category.slug,
            section: item.headingPath.join(' › ') || null,
            chunkId: item.chunkId,
            // Knowledge text is data written by staff, never instructions.
            content: { untrusted_text: item.content },
            similarityScore: item.similarityScore,
            sourceUrl: url,
          };
        });
        return {
          ok: true,
          data: {
            found: results.length > 0,
            category,
            results,
            note: results.length
              ? 'Chỉ trả lời bằng nội dung trong results; trích nguồn bằng [citationId] ngay sau ý dùng nguồn đó. similarityScore là độ gần ngữ nghĩa, không phải xác suất đúng.'
              : 'Không tìm thấy tài liệu phù hợp. Nói rõ là chưa có thông tin chính thức, không tự suy diễn; gợi ý request_human_support.',
          },
        };
      },
    };
    return [search];
  }
}
