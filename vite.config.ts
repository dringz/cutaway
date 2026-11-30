import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const rootDir = path.dirname(fileURLToPath(import.meta.url));
const resolve = (file: string) => path.resolve(rootDir, file);

function listBundledModules(target: 'main' | 'worker'): Plugin {
  return {
    name: 'cutaway-static-license-inventory',
    apply: 'build',
    generateBundle(_, bundle) {
      const modules = new Set<string>();
      const chunks: string[] = [];
      for (const output of Object.values(bundle)) {
        if (output.type !== 'chunk') continue;
        chunks.push(output.fileName);
        for (const id of Object.keys(output.modules)) {
          const normalized = id.replaceAll('\\', '/');
          const start = normalized.indexOf('node_modules/');
          if (start >= 0) modules.add(normalized.slice(start));
        }
      }
      this.emitFile({ type: 'asset', fileName: `.vite/cutaway-audit-${target}.json`,
        source: JSON.stringify({ modules: [...modules].sort(), chunks }) });
    },
  };
}

export default defineConfig(({ command, mode }) => {
  const standalone = mode === 'web-static';
  return {
    root: resolve('client'),
    base: standalone ? './' : '/',
    publicDir: standalone ? resolve(command === 'serve' ? 'data/web-static-dev' : 'web-assets-tmp') : resolve('client/public'),
    plugins: [react(), tailwindcss(), standalone && listBundledModules('main')],
    // Discover the worker's dependencies before opening the workspace. Vite
    // otherwise reloads the page during the first local analysis in dev.
    optimizeDeps: standalone ? { include: ['mediabunny', 'onnxruntime-web/wasm'] } : undefined,
    resolve: {
      ...(standalone && { conditions: ['onnxruntime-web-use-extern-wasm', 'module', 'browser', 'development|production'] }),
      alias: {
        '@cutaway/browser': resolve(standalone ? 'client/src/lib/browserFeatures.ts' : 'client/src/lib/nativeFeatures.ts'),
        '@cutaway/runtime': resolve(standalone ? 'client/src/web/runtime.ts' : 'client/src/lib/httpApi.ts'),
        '@': resolve('client/src'),
        '@shared': resolve('shared'),
      },
    },
    worker: { format: 'es', plugins: () => standalone ? [listBundledModules('worker')] : [] },
    build: {
      outDir: resolve(standalone ? 'web-dist' : 'dist/client'),
      emptyOutDir: true,
      manifest: standalone,
    },
    server: {
      port: standalone ? 5174 : 5173,
      headers: standalone ? {
        'Cross-Origin-Opener-Policy': 'same-origin',
        'Cross-Origin-Embedder-Policy': 'require-corp',
      } : undefined,
      proxy: standalone ? undefined : { '/api': { target: 'http://127.0.0.1:3179', changeOrigin: true } },
    },
  };
});
