import { describe, expect, it } from 'vitest';
import { PortfolioStorageService } from './portfolio-storage.service.js';

describe('PortfolioStorageService', () => {
  it('signs browser uploads without an SDK checksum (Cloudflare R2)', async () => {
    const service = new PortfolioStorageService(
      {
        NODE_ENV: 'production',
        PORT: 3101,
        APP_PUBLIC_URL: 'https://lumora.example.com',
      } as never,
      {
        STORAGE_S3_ENDPOINT: 'https://account.r2.cloudflarestorage.com',
        STORAGE_S3_REGION: 'auto',
        STORAGE_S3_BUCKET: 'lumora-media',
        STORAGE_S3_ACCESS_KEY: 'access-key',
        STORAGE_S3_SECRET_KEY: 'secret-key',
      } as never,
    );

    const url = new URL(
      await service.uploadUrl('portfolio/photo.jpg', 'image/jpeg'),
    );

    expect(url.host).toBe('account.r2.cloudflarestorage.com');
    expect(url.pathname).toBe('/lumora-media/portfolio/photo.jpg');
    expect(
      [...url.searchParams.keys()].filter((key) => /checksum/i.test(key)),
    ).toEqual([]);
  });
});
