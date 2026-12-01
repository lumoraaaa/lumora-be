import { Inject } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { appConfig } from '../../config/app.config.js';
import { storageConfig } from '../../config/storage.config.js';
import {
  BadRequestException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

const SIGNED_UPLOAD_SECONDS = 15 * 60;
const SIGNED_VIEW_SECONDS = 15 * 60;

@Injectable()
export class PortfolioStorageService {
  private readonly client: S3Client;

  constructor(
    @Inject(appConfig.KEY) private readonly app: ConfigType<typeof appConfig>,
    @Inject(storageConfig.KEY)
    private readonly storage: ConfigType<typeof storageConfig>,
  ) {
    this.client = new S3Client({
      endpoint: this.storage.STORAGE_S3_ENDPOINT,
      region: this.storage.STORAGE_S3_REGION,
      forcePathStyle: true,
      // Presigned uploads are sent by the browser with a body the server never
      // sees, so the SDK's default CRC32 checksum (computed over an empty body)
      // would be wrong. Cloudflare R2 rejects such uploads; only add checksums
      // when an operation requires them.
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
      credentials: {
        accessKeyId: this.storage.STORAGE_S3_ACCESS_KEY,
        secretAccessKey: this.storage.STORAGE_S3_SECRET_KEY,
      },
    });
  }

  uploadUrl(key: string, contentType: string) {
    return this.ensureBucket().then(() =>
      getSignedUrl(
        this.client,
        new PutObjectCommand({
          Bucket: this.storage.STORAGE_S3_BUCKET,
          Key: key,
          ContentType: contentType,
        }),
        { expiresIn: SIGNED_UPLOAD_SECONDS },
      ),
    );
  }

  viewUrl(key: string) {
    return getSignedUrl(
      this.client,
      new GetObjectCommand({
        Bucket: this.storage.STORAGE_S3_BUCKET,
        Key: key,
      }),
      { expiresIn: SIGNED_VIEW_SECONDS },
    );
  }

  downloadUrl(key: string, filename: string) {
    const safeName = filename.replace(/[\r\n]/g, '').slice(0, 180);
    return getSignedUrl(
      this.client,
      new GetObjectCommand({
        Bucket: this.storage.STORAGE_S3_BUCKET,
        Key: key,
        ResponseContentDisposition: `attachment; filename*=UTF-8''${encodeURIComponent(safeName)}`,
      }),
      { expiresIn: SIGNED_VIEW_SECONDS },
    );
  }

  async readImage(key: string) {
    const object = await this.client.send(
      new GetObjectCommand({
        Bucket: this.storage.STORAGE_S3_BUCKET,
        Key: key,
      }),
    );
    return {
      bytes: Buffer.from((await object.Body?.transformToByteArray()) ?? []),
      contentType: object.ContentType ?? 'application/octet-stream',
    };
  }

  async verifyImage(key: string, expectedType: string, expectedSize: number) {
    try {
      const head = await this.client.send(
        new HeadObjectCommand({
          Bucket: this.storage.STORAGE_S3_BUCKET,
          Key: key,
        }),
      );
      if (
        head.ContentType !== expectedType ||
        head.ContentLength !== expectedSize ||
        !head.ContentLength ||
        head.ContentLength > 10 * 1024 * 1024
      ) {
        throw new BadRequestException(
          'Ảnh đã tải lên không khớp loại hoặc dung lượng đã khai báo.',
        );
      }
      const object = await this.client.send(
        new GetObjectCommand({
          Bucket: this.storage.STORAGE_S3_BUCKET,
          Key: key,
          Range: 'bytes=0-31',
        }),
      );
      const bytes = new Uint8Array(
        (await object.Body?.transformToByteArray()) ?? [],
      );
      if (!this.matchesSignature(bytes, expectedType)) {
        throw new BadRequestException('Nội dung tệp không phải ảnh hợp lệ.');
      }
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      if (
        typeof error === 'object' &&
        error !== null &&
        'name' in error &&
        error.name === 'NotFound'
      ) {
        throw new BadRequestException('Chưa tìm thấy ảnh đã tải lên.');
      }
      throw new ServiceUnavailableException(
        'Không kiểm tra được ảnh trong kho lưu trữ.',
      );
    }
  }

  async remove(key: string) {
    await this.client.send(
      new DeleteObjectCommand({
        Bucket: this.storage.STORAGE_S3_BUCKET,
        Key: key,
      }),
    );
  }

  private async ensureBucket() {
    if (this.app.NODE_ENV === 'production') return;
    try {
      await this.client.send(
        new HeadBucketCommand({ Bucket: this.storage.STORAGE_S3_BUCKET }),
      );
    } catch {
      await this.client.send(
        new CreateBucketCommand({ Bucket: this.storage.STORAGE_S3_BUCKET }),
      );
    }
  }

  private matchesSignature(bytes: Uint8Array, type: string) {
    if (type === 'image/jpeg')
      return (
        bytes.length >= 3 &&
        bytes[0] === 0xff &&
        bytes[1] === 0xd8 &&
        bytes[2] === 0xff
      );
    if (type === 'image/png')
      return (
        bytes.length >= 8 &&
        [137, 80, 78, 71, 13, 10, 26, 10].every(
          (value, i) => bytes[i] === value,
        )
      );
    if (type === 'image/webp')
      return (
        bytes.length >= 12 &&
        new TextDecoder().decode(bytes.slice(0, 4)) === 'RIFF' &&
        new TextDecoder().decode(bytes.slice(8, 12)) === 'WEBP'
      );
    if (type === 'image/avif')
      return (
        bytes.length >= 12 &&
        new TextDecoder().decode(bytes.slice(4, 8)) === 'ftyp' &&
        ['avif', 'avis'].includes(new TextDecoder().decode(bytes.slice(8, 12)))
      );
    return false;
  }
}
