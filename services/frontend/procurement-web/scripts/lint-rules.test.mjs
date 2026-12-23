import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import { describe, expect, it } from 'vitest';
import { localPlugin } from './lint-rules.mjs';

function hits(rule, code, file = 'src/components/x/X.tsx') {
  const messages = new Linter({ cwd: 'C:/app' }).verify(code, [{
    files: ['**/*.{ts,tsx}'],
    languageOptions: { parser: tseslint.parser, parserOptions: { ecmaFeatures: { jsx: true } } },
    plugins: { local: localPlugin },
    rules: { [`local/${rule}`]: 'error' },
  }], `C:/app/${file}`);
  expect(messages.filter((m) => m.fatal)).toEqual([]);
  return messages.length;
}

describe('local lint rules', () => {
  it.each([
    ['no-hardcoded-text', '<b>Send again</b>', 1],
    ['no-hardcoded-text', '<b title="Why refused" />', 1],
    ['no-hardcoded-text', "<b>{a ? 'Send again' : 'Send'}</b>", 2],
    ['no-hardcoded-text', '<b className="font-bold">{t("a.b")} EM No / ETA · 12</b>', 0],
    ['no-hardcoded-text', "<b title={t('a.title')}>{x === 'OPEN' && y}</b>", 0],
    ['no-status-compare', "const a = req.status === 'APPROVED'", 1],
    ['no-status-compare', "const a = mode === 'edit'", 0],
    ['input-width', 'const a = `${inputClass} w-44 py-1`', 1],
    ['input-width', 'const a = `${inputClass} !w-44 min-w-0 max-w-40 w-full`', 0],
    ['no-copied-scope', 'useState(currentTeam)', 1],
    ['no-copied-scope', "useFollowedState(currentTeam); useState('')", 0],
    ['no-builtin-id', "const team = 'TEAM_2'", 1],
    ['no-browser-storage', "localStorage.getItem('people')", 1],
    ['no-handmade-table', '<table><tbody /></table>', 1],
    ['no-handmade-dialog', '<div className="fixed inset-0 z-50" />', 1],
    ['no-handmade-dialog', '<div className={`fixed inset-0 ${z}`} />', 1],
    ['no-handmade-dialog', '<div className="fixed bottom-4" />', 0],
  ])('%s: %s', (rule, code, expected) => {
    expect(hits(rule, code)).toBe(expected);
  });

  it('leaves the owners alone', () => {
    expect(hits('no-status-compare', "const a = r.status === 'DRAFT'", 'src/utils/progress.ts')).toBe(0);
    expect(hits('no-browser-storage', 'localStorage.clear()', 'src/hooks/usePersistentState.ts')).toBe(0);
    expect(hits('no-handmade-table', '<table />', 'src/components/common/DataTable.tsx')).toBe(0);
  });
});
