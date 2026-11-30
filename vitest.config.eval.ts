import { defineConfig } from 'vitest/config';

/** Model evaluation against a real provider; not part of `pnpm test`. */
export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['test/ai-evals/**/*.eval.ts'],
    setupFiles: ['./test/setup.ts'],
    fileParallelism: false,
  },
});
