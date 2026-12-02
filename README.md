# Lumora Backend

NestJS API cho [Lumora](https://lumora.kdigital.vn/) — nền tảng đặt lịch và quản lý dịch vụ chụp ảnh trực tuyến tích hợp AI. Repository này là Git submodule của [lumora-workspace](https://github.com/lumoraaaa/lumora-workspace); workspace giữ lockfile pnpm, Docker Compose và tài liệu chung. [Frontend](https://github.com/lumoraaaa/lumora-fe) là ứng dụng Next.js riêng.

## Phạm vi

- Xác thực bằng cookie, refresh token xoay vòng và phân quyền `CUSTOMER`, `PHOTOGRAPHER`, `ADMIN`.
- Danh mục, gói chụp, lịch trống, booking, thanh toán, hoàn tiền, hóa đơn và báo cáo.
- Portfolio, bài viết, media, album giao ảnh, đánh giá, hỗ trợ khách hàng và thông báo.
- Website Builder với bản nháp, xuất bản, revision; public API chỉ trả nội dung đã xuất bản.
- Trợ lý AI tư vấn với Anthropic/OpenAI, tool đọc dữ liệu nghiệp vụ, RAG trên PostgreSQL/pgvector, giới hạn lượt và chi phí. Trợ lý không tự tạo booking.

## Công nghệ và cấu trúc

Node.js 24 · NestJS 12 · TypeScript · Prisma 7 · PostgreSQL 17/pgvector · Redis · S3/R2 · Vitest · Swagger.

| Thư mục | Vai trò |
| --- | --- |
| `src/config/` | Cấu hình typed và validation khi khởi động |
| `src/modules/` | Các phân hệ API theo domain |
| `prisma/schema.prisma` | Mô hình dữ liệu |
| `prisma/migrations/` | Migration có lịch sử |
| `prisma/seed*.ts` | Seed cơ sở, demo, website và ảnh |
| `test/` | Kiểm thử tích hợp và đánh giá AI |

## Cài đặt local

Thực hiện từ workspace để dùng đúng lockfile và hạ tầng:

```bash
git clone --recurse-submodules https://github.com/lumoraaaa/lumora-workspace.git
cd lumora-workspace
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env.local
pnpm install
pnpm infra:up
pnpm db:migrate
pnpm db:seed
pnpm db:seed:website
pnpm dev
```

Yêu cầu: Node.js 24, pnpm 11.17.0, Docker Compose. API chạy tại `http://localhost:3101/api/v1`; Swagger tại `http://localhost:3101/api/docs`; health check: `/api/v1/health/live` và `/api/v1/health/ready`. Nếu cần tài khoản Admin local, đặt `SEED_ADMIN_EMAIL` và `SEED_ADMIN_PASSWORD` khi chạy seed. Không dùng thông tin demo trên production.

Các biến cần cấu hình nằm trong [`.env.example`](.env.example). Nhóm bắt buộc tùy môi trường gồm `DATABASE_URL`, `REDIS_URL`, `AUTH_JWT_SECRET`, `CORS_ORIGIN`, `MAIL_*`, `STORAGE_S3_*`; SePay và AI chỉ cần credentials khi bật provider tương ứng. Không commit file `.env`. Xem [hướng dẫn cấu hình](https://github.com/lumoraaaa/lumora-workspace/blob/main/docs/configuration.md).

## Kiểm tra và chạy production

```bash
pnpm --filter backend lint
pnpm --filter backend test
pnpm --filter backend build
# E2E chỉ dùng database riêng có tên lumora_e2e*
pnpm --filter backend test:e2e
```

Production chạy migration bằng `prisma migrate deploy` trước khi khởi động `node dist/main`. Không chạy `seed:fresh` trên production. Hướng dẫn Docker/Dokploy: [deploy-dokploy.md](https://github.com/lumoraaaa/lumora-workspace/blob/main/docs/deploy-dokploy.md).

## Tài liệu

- [SRS và chỉ mục tài liệu](https://github.com/lumoraaaa/lumora-workspace/blob/main/docs/README.md)
- [Booking và thanh toán](https://github.com/lumoraaaa/lumora-workspace/blob/main/docs/booking-module.md)
- [AI/RAG](https://github.com/lumoraaaa/lumora-workspace/blob/main/docs/ai-knowledge-base.md)
- [Website Builder](https://github.com/lumoraaaa/lumora-workspace/blob/main/docs/website-builder.md)
- [Swagger khi API local chạy](http://localhost:3101/api/docs)
