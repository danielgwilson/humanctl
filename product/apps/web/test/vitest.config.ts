import { defineConfig } from 'vitest/config';

// The page's tests run in Node: unit tests over the mapping code, and the end-to-end slice, which starts real
// processes and Chrome against the built dist/ (npm test builds it first).
export default defineConfig({
  test: { include: ['test/**/*.test.ts'], testTimeout: 90_000, hookTimeout: 60_000, fileParallelism: false },
});
