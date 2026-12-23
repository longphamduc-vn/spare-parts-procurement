#!/usr/bin/env node
// Checks only what a change touched, and prints only what needs attention.
//
//   npm run check:changed                     files changed since HEAD (plus new files)
//   npm run check:changed -- src/a.ts src/b.tsx   just these (other sessions' edits left out)
//   npm run check:changed -- --base HEAD~2    changed since another commit
//   npm run check:changed -- --full           then the whole test suite and the build (before a commit)
//   npm run check:changed -- --rules          rules only: no related tests, just the i18n/conventions guards
//   npm run check:changed -- --staged         eslint and the limits on what is being committed (.githooks/pre-commit)
//
// Steps: eslint (warnings too), clean-code limits and lint-rules.mjs compared with the base version
// (only a new violation fails), tsc (incremental; errors in other files are listed but do not fail), the tests
// related to the files plus the i18n and conventions guards.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { ESLint } from 'eslint';
import { RATCHET_RULES, localPlugin } from './lint-rules.mjs';

const APP = resolve(import.meta.dirname, '..');
const GUARDS = ['src/i18n/translations.test.ts', 'src/test/conventions.test.ts'];
const LIMITS = {
  ...RATCHET_RULES,
  'max-lines-per-function': ['warn', { max: 50, skipBlankLines: true, skipComments: true }],
  'max-params': ['warn', 5],
  'max-lines': ['warn', { max: 600, skipBlankLines: true, skipComments: true }],
};
// Two workers: the full machine is shared with other sessions, and more workers time out at random.
const POOL = ['--poolOptions.threads.minThreads=1', '--poolOptions.threads.maxThreads=2', '--poolOptions.forks.minForks=1', '--poolOptions.forks.maxForks=2'];
const MAX_LINES = 60;

const args = process.argv.slice(2);
const full = args.includes('--full');
const rulesOnly = args.includes('--rules');
const staged = args.includes('--staged');
const baseAt = args.indexOf('--base');
const base = baseAt >= 0 ? args[baseAt + 1] : 'HEAD';
const named = args.filter((a, i) => !a.startsWith('--') && (baseAt < 0 || i !== baseAt + 1));

const git = (...a) => execFileSync('git', a, { cwd: APP, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 });
const npx = (a) => spawnSync('npx', a, { cwd: APP, encoding: 'utf8', shell: true, maxBuffer: 64 * 1024 * 1024 });
const tail = (text, n = MAX_LINES) => text.trim().split('\n').slice(-n).join('\n');
const head = (text, n = MAX_LINES) => text.trim().split('\n').slice(0, n).join('\n');
const REPO = resolve(APP, '../../..');
// A named file may be given from the app folder or from the repository root.
const appPath = (p) => relative(APP, existsSync(resolve(APP, p)) ? resolve(APP, p) : resolve(REPO, p)).replace(/\\/g, '/');

// A named folder stands for every file under it (it was skipped before, silently).
const expand = (p) => {
  const full = resolve(APP, p);
  if (!existsSync(full) || !statSync(full).isDirectory()) return [p];
  return readdirSync(full, { recursive: true }).map((f) => `${p.replace(/\/$/, '')}/${String(f).replace(/\\/g, '/')}`);
};

function changedFiles() {
  const list = named.length
    ? named.map(appPath).flatMap(expand)
    : staged ? git('diff', '--cached', '--name-only', '--diff-filter=d', '--relative').split('\n')
    : [...git('diff', '--name-only', '--relative', base).split('\n'), ...git('ls-files', '--others', '--exclude-standard').split('\n')];
  return [...new Set(list.filter((f) => /^src\/.*\.(ts|tsx)$/.test(f) && (staged || existsSync(resolve(APP, f)))))].sort();
}

// The working tree may hold another session's edits: a commit is judged by what the index holds.
const textOf = (f) => (staged ? git('show', `:./${f}`) : readFileSync(resolve(APP, f), 'utf8'));

const results = [];
const report = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
  if (detail) console.log(detail.replace(/^/gm, '      '));
};

async function lint(files) {
  const eslint = new ESLint({ cwd: APP });
  const res = (await Promise.all(files.map((f) => eslint.lintText(textOf(f), { filePath: resolve(APP, f) })))).flat();
  const errors = res.reduce((n, r) => n + r.errorCount, 0);
  const text = (await eslint.loadFormatter('stylish')).format(res);
  report(`eslint (${files.length} files)`, errors === 0, text.trim() ? head(text) : '');
}

/**
 * The base version of a file: its own path, or for a file moved without git (new path, no base) the
 * one deleted file of the same name, so a move does not count its old debt as new violations.
 */
function baseText(f) {
  try {
    return git('show', `${base}:./${f}`);
  } catch {
    const name = f.split('/').pop();
    const moved = git('diff', '--name-only', '--relative', '--diff-filter=D', base).split('\n').filter((d) => d.split('/').pop() === name);
    if (moved.length !== 1) throw new Error(`${f}: new file`);
    return git('show', `${base}:./${moved[0]}`);
  }
}

/** Counts of each limit's violations per file, now and at the base: only a count that grows fails. */
async function cleanCode(files) {
  const tseslint = await import('typescript-eslint');
  const eslint = new ESLint({ cwd: APP, overrideConfigFile: true, overrideConfig: [
    { files: ['**/*.{ts,tsx}'], languageOptions: { parser: tseslint.parser, parserOptions: { ecmaFeatures: { jsx: true } } },
      plugins: { local: localPlugin, '@typescript-eslint': tseslint.plugin }, rules: LIMITS },
    // Tests may use fixture ids, texts and statuses.
    { files: ['**/*.test.{ts,tsx}', 'src/test/**'], rules: Object.fromEntries(Object.keys(RATCHET_RULES).map((r) => [r, 'off'])) },
  ] });
  const count = async (text, filePath) => {
    const [r] = await eslint.lintText(text, { filePath: resolve(APP, filePath) });
    const by = {};
    for (const m of r.messages) if (m.ruleId in LIMITS) by[m.ruleId] = [...(by[m.ruleId] ?? []), `${m.line}: ${m.message}`];
    return by;
  };
  const grown = [];
  for (const f of files) {
    const now = await count(textOf(f), f);
    let before = {};
    try {
      before = await count(baseText(f), f);
    } catch {
      // A new file has no base version: every violation in it is new.
    }
    for (const [rule, msgs] of Object.entries(now)) {
      if (msgs.length > (before[rule]?.length ?? 0)) grown.push(`${f}  ${rule}: ${msgs.length} (was ${before[rule]?.length ?? 0})\n  ${msgs.join('\n  ')}`);
    }
  }
  report('clean-code limits and local rules (no new violation)', grown.length === 0, grown.join('\n'));
}

function typecheck(files) {
  const r = npx(['tsc', '--noEmit', '--incremental', '--tsBuildInfoFile', 'node_modules/.cache/check-changed.tsbuildinfo']);
  const lines = `${r.stdout}${r.stderr}`.split('\n').filter((l) => /error TS/.test(l));
  const mine = lines.filter((l) => files.some((f) => l.replace(/\\/g, '/').startsWith(f)));
  const others = lines.length - mine.length;
  const note = others ? `\n(${others} error(s) in files not checked here, e.g. another session's work)\n${head(lines.filter((l) => !mine.includes(l)).join('\n'), 5)}` : '';
  report('tsc', mine.length === 0, `${mine.join('\n')}${note}`.trim());
}

function vitest(name, a) {
  const r = npx(['vitest', ...a, ...POOL]);
  const out = `${r.stdout}${r.stderr}`.replace(/\x1b\[[0-9;]*m/g, '');
  const summary = out.split('\n').filter((l) => /^\s*(Test Files|Tests)\s/.test(l)).join(' | ').replace(/\s+/g, ' ');
  const failed = out.split('\n').filter((l) => /FAIL|AssertionError|expected|Error:/.test(l));
  report(`${name}: ${summary || 'no summary'}`, r.status === 0, r.status === 0 ? '' : head(failed.join('\n')) || tail(out));
}

const files = changedFiles();
if (!files.length) {
  if (!staged) console.log(`No changed .ts/.tsx files under src/ since ${base}.`);
  process.exit(0);
}
console.log(`${files.length} file(s): ${files.join(' ')}\n`);
await lint(files);
await cleanCode(files);
if (!staged) typecheck(files);
if (rulesOnly) vitest('guards', ['run', ...GUARDS]);
else if (!staged) vitest('related tests + guards', ['related', '--run', ...files, ...GUARDS]);
if (full) {
  vitest('all tests', ['run']);
  const b = npx(['vite', 'build']);
  report('build', b.status === 0, b.status === 0 ? '' : tail(`${b.stdout}${b.stderr}`));
}
const failed = results.filter((ok) => !ok).length;
console.log(failed ? `\n${failed} step(s) failed.` : '\nAll checks passed.');
process.exit(failed ? 1 : 0);
