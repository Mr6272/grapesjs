import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

/**
 * - `vite build`: ES and CommonJS modules, dependencies are left to the consumer's bundler
 * - `vite build --mode umd`: UMD bundle for the browser
 */
export default defineConfig(({ mode }) => {
  const isUmd = mode === 'umd';

  return {
    // Demo only: resolve the bare `grapesjs` import straight from core source for HMR.
    // A regex is required: string aliases are prefix matches and would also hijack
    // subpaths like `grapesjs/dist/css/grapes.min.css`, which must resolve via node_modules.
    resolve: {
      alias: [
        {
          find: /^grapesjs$/,
          replacement: fileURLToPath(new URL('../core/src/index.ts', import.meta.url)),
        },
      ],
    },
    build: {
      target: 'es2017',
      sourcemap: true,
      // The UMD build runs after the others, keep their output
      emptyOutDir: !isUmd,
      minify: isUmd,
      lib: {
        entry: 'src/index.ts',
        name: 'grapesjsAi',
        formats: isUmd ? ['umd'] : ['es', 'cjs'],
        // `.mjs`, otherwise Node loads the ES module as CommonJS (the package has no `"type": "module"`)
        fileName: (format) => `index.${format}.${format === 'es' ? 'mjs' : 'js'}`,
      },
      rolldownOptions: {
        // GrapesJS is only used for types
        external: isUmd ? ['grapesjs'] : ['grapesjs'],
        output: { exports: 'named' },
      },
    },
  };
});
