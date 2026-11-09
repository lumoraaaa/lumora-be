# Lumora backend

NestJS API for Lumora. Run it from the workspace root (`../`):

```bash
cp backend/.env.example backend/.env
pnpm install
pnpm infra:up
pnpm dev
```

The API runs at <http://localhost:3101/api/v1> and Swagger at <http://localhost:3101/api/docs>. `GET /api/v1/health/ready` checks PostgreSQL and Redis. See the workspace root `README.md` for all commands. The root `pnpm-lock.yaml` is the only lockfile.

Prisma schema has no domain models yet. Add the first migration with Phase 1 entities.
