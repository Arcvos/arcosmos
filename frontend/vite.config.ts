import { defineConfig, lazyPlugins } from 'vite-plus'
import { devtools } from '@tanstack/devtools-vite'

import { tanstackStart } from '@tanstack/react-start/plugin/vite'

import viteReact from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { cloudflare } from '@cloudflare/vite-plugin'

const config = defineConfig({
  fmt: {},
  lint: {"jsPlugins":[{"name":"vite-plus","specifier":"vite-plus/oxlint-plugin"}],"rules":{"vite-plus/prefer-vite-plus-imports":"error"},"options":{"typeAware":true,"typeCheck":true}},
  resolve: { tsconfigPaths: true },
  // Unit tests (`vp test`) import plain modules and need none of these. The Cloudflare
  // plugin would also try to run each test inside a Worker, which fails to start.
  plugins: lazyPlugins(() =>
    process.env.VITEST
      ? []
      : [
          devtools(),
          cloudflare({ viteEnvironment: { name: 'ssr' } }),
          tailwindcss(),
          tanstackStart(),
          viteReact(),
        ],
  ),
})

export default config
