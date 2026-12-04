import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    // openapi.test.ts builds the API's document from its source, which takes a few seconds.
    testTimeout: 30_000,
  },
})
