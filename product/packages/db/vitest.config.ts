import { defineConfig } from 'vitest/config';

// Allow 30 seconds for migrations and hooks on a cold disk cache or when suites run concurrently.
export default defineConfig({
  test: { testTimeout: 30_000, hookTimeout: 30_000 },
});
