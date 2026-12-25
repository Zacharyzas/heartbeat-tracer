// Publishes dist/ to the gh-pages branch, which GitHub Pages serves for free. Run with: npm run deploy
import { execFileSync } from 'node:child_process';
import { rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const dist = resolve('dist');
writeFileSync(join(dist, '.nojekyll'), '');
const index = join(tmpdir(), `heartbeat-tracer-${process.pid}.index`);
const git = (args, env = {}) =>
  execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, ...env } }).trim();

// A separate index means your own branch and staged files are never touched.
const env = { GIT_INDEX_FILE: index, GIT_WORK_TREE: dist, GIT_DIR: git(['rev-parse', '--absolute-git-dir']) };
try {
  git(['add', '-A', '-f', '.'], env);
  const tree = git(['write-tree'], env);
  const commit = git(['commit-tree', tree, '-m', `Deploy ${git(['rev-parse', '--short', 'HEAD'])}`]);
  // The branch only ever holds the latest build, so replacing it is intended.
  git(['push', '--force', 'origin', `${commit}:refs/heads/gh-pages`]);
  console.log('Published. The site updates in a minute or two.');
} finally {
  rmSync(index, { force: true });
}
