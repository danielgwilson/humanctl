import { defineConfig } from 'vitest/config';

// Tests spawn real processes. Allow time for a cold start in CI.
export default defineConfig({
  test: { testTimeout: 30_000, hookTimeout: 30_000 },
});
