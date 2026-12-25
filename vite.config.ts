import { defineConfig } from 'vite';

export default defineConfig({
  // Relative paths, so the build works at https://<user>.github.io/<any-repo-name>/
  base: './',
  build: { target: 'es2022', chunkSizeWarningLimit: 700 },
});
