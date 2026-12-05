import { fileURLToPath } from 'node:url'

import { defineConfig, loadEnv } from 'vite'
import { devtools } from '@tanstack/devtools-vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import { nitro } from 'nitro/vite'
import viteReact, { reactCompilerPreset } from '@vitejs/plugin-react'
import babel from '@rolldown/plugin-babel'
import tailwindcss from '@tailwindcss/vite'
import { serviceWorker } from './src/service-worker/vite-plugin.ts'

const e2eConvexReactAdapter = fileURLToPath(
  new URL('./src/testing/e2e/convex-react-adapter.tsx', import.meta.url),
)

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const useE2eMocks =
    mode === 'e2e' && env.VITE_E2E_MOCKS?.toLowerCase() === 'true'

  // The browser suite runs against a local e2e build; a deployment must never
  // ship the mock adapter. Vercel sets VERCEL in every build it runs.
  if (useE2eMocks && command === 'build' && process.env.VERCEL) {
    throw new Error(
      'VITE_E2E_MOCKS is a local test adapter and cannot be used in a Vercel build.',
    )
  }

  return {
    environments: {
      client: {
        build: {
          rolldownOptions: {
            output: {
              // Keep startup dependencies together instead of requiring dozens
              // of tiny shared chunks before authentication can begin.
              codeSplitting: {
                groups: [
                  { name: 'startup', tags: ['$initial'] },
                  {
                    name: 'dashboard',
                    test: /[\\/]src[\\/]features[\\/]meals[\\/]day-dashboard\.tsx$/,
                  },
                ],
              },
            },
          },
        },
      },
    },
    resolve: {
      tsconfigPaths: true,
      alias: useE2eMocks
        ? [
            {
              find: /^convex\/react$/,
              replacement: e2eConvexReactAdapter,
            },
            {
              find: /^convex\/react-clerk$/,
              replacement: e2eConvexReactAdapter,
            },
          ]
        : [],
    },
    plugins: [
      devtools(),
      tailwindcss(),
      tanstackStart({
        router: {
          // Interface text sits beside its route as *.messages.ts.
          routeFileIgnorePattern: '\\.(test|spec)\\.[jt]sx?$|\\.messages\\.ts$',
        },
        // The shell contains no account data. Serve it without a server cold start;
        // protected routes still authenticate and subscribe in the browser.
        prerender: { enabled: true, crawlLinks: false },
      }),
      nitro(),
      viteReact(),
      babel({
        presets: [reactCompilerPreset()],
      }),
      serviceWorker(),
    ],
  }
})
