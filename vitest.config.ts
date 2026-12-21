import { defineConfig } from 'vitest/config';

// The tests with a DOM: hooks and components, rendered in jsdom. The rules in
// src/lib are *.test.ts and run by node --test (package.json, "test").
export default defineConfig({
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.tsx'],
  },
});
