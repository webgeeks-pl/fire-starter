import { defineConfig } from 'vitest/config';

// Templates contain spec files for the generated projects; they only run there.
export default defineConfig({ test: { include: ['test/**/*.test.ts'] } });
