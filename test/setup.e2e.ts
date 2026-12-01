import './setup.js';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('E2E requires DATABASE_URL.');
const url = new URL(databaseUrl);
if (
  !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
  !/^\/lumora_(?:test|e2e)(?:_|$)/.test(url.pathname)
)
  throw new Error(
    'E2E chỉ chạy trên database local riêng tên lumora_test* hoặc lumora_e2e*.',
  );
