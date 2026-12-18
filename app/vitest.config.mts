import { defineConfig } from 'vitest/config';

// Testy logiki bez UI (src/lib, src/data) – czysty TypeScript, bez React Native.
export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
  },
});
