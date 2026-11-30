process.env.DATABASE_URL ??=
  'postgresql://lumora:lumora_local@localhost:5433/lumora';
process.env.REDIS_URL ??= 'redis://localhost:6380';
process.env.AUTH_JWT_SECRET ??= 'lumora_test_secret_at_least_32_characters';
