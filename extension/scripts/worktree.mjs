// Which checkout a local build comes from: the main one (C:\Work\PhotoCleaner), or a coding agent's worktree
// (.claude/worktrees/<name>). A worktree's build carries its name (scripts/localBuild.mjs, build.mjs), and
// `npm run try` opens it in a browser of its own (scripts/tryInBrowser.mjs), so builds of several branches can be
// tried side by side and told apart.

import { resolve } from 'node:path';

/** The worktree's name for a folder at [path] (the checkout or a folder in it), or null outside a worktree. */
export function worktreeLabelOf(path) {
  const match = /[\\/]\.claude[\\/]worktrees[\\/]([^\\/]+)(?:[\\/]|$)/.exec(path);
  return match ? match[1] : null;
}

/** The worktree's name for the folder [dir] (relative to where this runs), or null for the main checkout. */
export function worktreeLabel(dir) {
  return worktreeLabelOf(resolve(dir));
}
