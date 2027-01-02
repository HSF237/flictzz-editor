import { defineConfig } from 'vite'
export default defineConfig(({ mode }) => ({
  base: './',
  build: { target: 'chrome130' },
  plugins:
    mode === 'review'
      ? [
          {
            name: 'browser-aac-worker',
            // The optional AAC package creates a dedicated blob worker with embedded
            // WebAssembly. Keep desktop's existing policy and script sources intact.
            transformIndexHtml(html: string) {
              return html.replace(
                "script-src 'self'; worker-src 'self';",
                "script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:;",
              )
            },
          },
        ]
      : [],
}))
