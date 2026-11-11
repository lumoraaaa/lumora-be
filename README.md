# Lumora backend

NestJS API for Lumora. Run it from the workspace root (`../`):

```bash
cp backend/.env.example backend/.env
pnpm install
pnpm infra:up
pnpm dev
```

The API runs at <http://localhost:3101/api/v1> and Swagger at <http://localhost:3101/api/docs>. `GET /api/v1/health/ready` checks PostgreSQL and Redis. See the workspace root `README.md` for all commands. The root `pnpm-lock.yaml` is the only lockfile.

Phase 1 models and migration cover users, sessions, one-time tokens, photographer profiles, studio settings, categories, and packages. Run `pnpm db:migrate` and `pnpm db:seed` from the workspace root. Mailpit receives local invitation and password reset emails at <http://localhost:8025>.
