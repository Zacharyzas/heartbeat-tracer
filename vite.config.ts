import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

/** Only needed by link previews, or by browsers too old for the main runtime: fetched on demand instead. */
const ON_DEMAND = /preview\.png$|nosimd|-ext-|vietnamese/;

/** Writes dist/sw.js, which keeps a copy of the whole app so it opens without internet. */
function offline(): Plugin {
  let dir = '';
  return {
    name: 'offline',
    apply: 'build',
    configResolved: (c) => void (dir = join(c.root, c.build.outDir)),
    closeBundle() {
      const files = readdirSync(dir, { recursive: true, withFileTypes: true })
        .filter((f) => f.isFile() && !f.name.startsWith('.') && f.name !== 'sw.js')
        .map((f) => relative(dir, join(f.parentPath, f.name)).split(sep).join('/'))
        .filter((f) => !ON_DEMAND.test(f))
        .sort();
      const hash = createHash('sha256');
      for (const f of files) hash.update(f).update(readFileSync(join(dir, f)));
      const code = readFileSync(join(import.meta.dirname, 'scripts/sw.js'), 'utf8')
        .replace("'__VERSION__'", JSON.stringify(hash.digest('hex').slice(0, 12)))
        .replace("['__FILES__']", JSON.stringify(files));
      writeFileSync(join(dir, 'sw.js'), code);
    },
  };
}

export default defineConfig({
  // Relative paths, so the build works at https://<user>.github.io/<any-repo-name>/
  base: './',
  build: { target: 'es2022', chunkSizeWarningLimit: 700 },
  plugins: [offline()],
});
