import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { describe, expect, it } from 'vitest';
import { UpdateStudioDto } from './studio.dto.js';

const id = 'dff064fe-a898-42f2-97b0-30ff3020c222';

describe('Studio branch settings', () => {
  it('accepts an empty list or a named branch with an address', async () => {
    expect(await validate(plainToInstance(UpdateStudioDto, { branches: [] })))
      .toHaveLength(0);
    expect(
      await validate(
        plainToInstance(UpdateStudioDto, {
          branches: [{ id, name: 'Cơ sở Hà Nội', address: '123 Cầu Giấy, Hà Nội' }],
        }),
      ),
    ).toHaveLength(0);
  });

  it('rejects incomplete or duplicate branches', async () => {
    const branch = { id, name: 'Cơ sở Hà Nội', address: '123 Cầu Giấy, Hà Nội' };
    expect(
      await validate(
        plainToInstance(UpdateStudioDto, {
          branches: [branch, { ...branch, address: '456 Cầu Giấy, Hà Nội' }],
        }),
      ),
    ).not.toHaveLength(0);
    expect(
      await validate(
        plainToInstance(UpdateStudioDto, {
          branches: [{ ...branch, address: '  ' }],
        }),
      ),
    ).not.toHaveLength(0);
  });
});
