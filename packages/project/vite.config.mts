import { defineConfig } from 'vite';

/**
 * - `vite build`: ES and CommonJS modules, dependencies are left to the consumer's bundler
 * - `vite build --mode umd`: UMD bundle for the browser
 *
 * The demo consumes the built `packages/core/dist` (run `pnpm build:core` first). Do NOT alias
 * `grapesjs` to core source: the source relies on webpack build-time globals Vite doesn't define.
 */
export default defineConfig(({ mode }) => {
  const isUmd = mode === 'umd';

  return {
    build: {
      target: 'es2017',
      sourcemap: true,
      emptyOutDir: !isUmd,
      minify: isUmd,
      lib: {
        entry: 'src/index.ts',
        name: 'grapesjsProject',
        formats: isUmd ? ['umd'] : ['es', 'cjs'],
        fileName: (format) => `index.${format}.${format === 'es' ? 'mjs' : 'js'}`,
      },
      rolldownOptions: {
        external: ['grapesjs'],
        output: { exports: 'named' },
      },
    },
  };
});
