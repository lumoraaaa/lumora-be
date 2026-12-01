import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    setupFiles: ['./test/setup.e2e.ts'],
    // Suites share the studio settings and database fixtures.
    fileParallelism: false,
  },
});
