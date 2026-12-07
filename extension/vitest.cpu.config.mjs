import { defineConfig, mergeConfig } from 'vitest/config';
import base from './vitest.config.mjs';

// What a photo costs the processor, measured for real (test/cpu): one file at a time, after the other
// tests, so nothing competes for the processor (npm run test:cpu).
export default mergeConfig(base, defineConfig({
  test: {
    include: ['test/cpu/**/*.cpu.ts'],
    fileParallelism: false,
  },
}));
