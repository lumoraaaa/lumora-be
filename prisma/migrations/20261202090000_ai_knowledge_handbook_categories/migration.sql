-- Knowledge categories for package pages (website sync) and the studio
-- handbook (prisma/seed-knowledge.ts). Existing categories are left as is.
INSERT INTO "AiKnowledgeCategory" ("id", "slug", "name", "description", "sortOrder", "updatedAt") VALUES
  (gen_random_uuid(), 'dich-vu-goi-chup', 'Dịch vụ và gói chụp', 'Từng gói chụp, đối tượng phù hợp, quyền lợi, dịch vụ bổ sung và cách chọn gói.', 11, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'quyen-rieng-tu', 'Quyền riêng tư và hình ảnh', 'Bảo mật thông tin, quyền riêng tư và quyền sử dụng hình ảnh.', 12, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'ho-tro-khieu-nai', 'Hỗ trợ và khiếu nại', 'Kênh hỗ trợ, tình huống phát sinh, tiếp nhận và giải quyết khiếu nại.', 13, CURRENT_TIMESTAMP)
ON CONFLICT ("slug") DO NOTHING;
