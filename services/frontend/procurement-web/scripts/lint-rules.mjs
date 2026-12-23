// Lint rules for mistakes that kept coming back in this app. check-changed.mjs compares each file
// with its base version and fails only on a new violation, so the old ones need no baseline file.
// A justified exception: `// eslint-disable-next-line local/<rule> -- <reason>`.

const TEXT_ATTRIBUTES = new Set(['title', 'placeholder', 'aria-label', 'label', 'alt', 'hint']);
// Codes and names that stay the same in both languages (.claude/rules/i18n.md).
const DOMAIN_TERMS = /\b(?:Q-?Codes?|EM Nos?|LEC|PO|SG|ETD|ETA|PRV|MOQ|EMS|FDM|SSO|USD|VND|Excel|UOM|EBOM|BOM)\b/g;
const STATUSES = new Set(['DRAFT', 'SUBMITTED', 'PENDING', 'UNDER_REVIEW', 'FEEDBACK_PENDING', 'APPROVED', 'REJECTED',
  'WITHDRAWN', 'ORDERED', 'FULFILLED', 'QUOTED']);
const COMMON = 'src/components/common/';
const STORAGE_OWNERS = ['src/context/LanguageContext.tsx', 'src/context/ThemeContext.tsx', 'src/data/dataMode.ts',
  'src/hooks/usePersistentState.ts', 'src/hooks/useViewState.ts', 'src/services/'];

const fileOf = (context) => {
  const path = context.filename.replace(/\\/g, '/');
  return path.slice(path.lastIndexOf('/src/') + 1);
};
const isText = (value) => typeof value === 'string' && /[A-Za-z]{3,}/.test(value.replace(/&\w+;/g, ' ').replace(DOMAIN_TERMS, ' '));

/** Texts an expression can show: the literal itself, both sides of `a ? 'x' : 'y'`, the end of `a && 'x'`. */
function shownLiterals(node) {
  if (!node) return [];
  if (node.type === 'Literal') return [node];
  if (node.type === 'JSXExpressionContainer') return shownLiterals(node.expression);
  if (node.type === 'ConditionalExpression') return [...shownLiterals(node.consequent), ...shownLiterals(node.alternate)];
  if (node.type === 'LogicalExpression') return shownLiterals(node.right);
  return [];
}

const rule = (message, create) => ({
  meta: { type: 'problem', schema: [], messages: { bad: message } },
  create: (context) => create((node) => context.report({ node, messageId: 'bad' }), fileOf(context)),
});

const classText = (node) => (node.type === 'TemplateLiteral' ? node.quasis.map((q) => q.value.raw).join(' ') : String(node.value ?? ''));

export const localPlugin = {
  rules: {
    'no-hardcoded-text': rule('Text shown to the user: use t() with a key in en and vi.', (report) => ({
      JSXText(node) { if (isText(node.value)) report(node); },
      'JSXElement > JSXExpressionContainer'(node) {
        shownLiterals(node).filter((l) => isText(l.value)).forEach(report);
      },
      JSXAttribute(node) {
        if (TEXT_ATTRIBUTES.has(node.name.name)) shownLiterals(node.value).filter((l) => isText(l.value)).forEach(report);
      },
    })),
    'no-status-compare': rule('Requisition status compared in a component: ask a helper in utils/ (the rule widened once and the button kept the old gate).',
      (report, file) => (file.startsWith('src/components/') ? {
        "BinaryExpression[operator=/^[!=]==?$/] > Literal"(node) { if (STATUSES.has(node.value)) report(node); },
      } : {})),
    'input-width': rule('inputClass has w-full, which wins over a plain w-*: write !w-*.', (report) => ({
      TemplateLiteral(node) {
        if (node.expressions.some((e) => e.type === 'Identifier' && e.name === 'inputClass')
          && /(?:^|\s)w-(?!full\b)[\w[]/.test(classText(node))) report(node);
      },
    })),
    'no-copied-scope': rule("A copy of the header's team or process does not follow it: use useFollowedState.", (report) => ({
      "CallExpression[callee.name='useState'] > Identifier[name=/^current(Team|Process)/]": report,
    })),
    'no-builtin-id': rule('A built-in master id breaks every other site: start empty and resolve it from Settings.', (report) => ({
      Literal(node) { if (/^(?:TEAM|PROCESS|PROC|DEPT|LINE)_\d+$/.test(node.value)) report(node); },
    })),
    'no-browser-storage': rule("Server data kept in the browser showed deleted rows: use usePersistentState for the user's own view settings only.",
      (report, file) => (STORAGE_OWNERS.some((o) => file.startsWith(o)) ? {} : {
        "Identifier[name=/^(local|session)Storage$/]"(node) { report(node); },
      })),
    'no-handmade-table': rule('Hand-written table: use DataTable, or the table of the screen it should look like.',
      (report, file) => (file.startsWith(COMMON) ? {} : { "JSXOpeningElement[name.name='table']": report })),
    'no-handmade-dialog': rule('Hand-written overlay: use Drawer, Confirm or ImportDialog of components/common.',
      (report, file) => {
        const check = (node) => { if (/\bfixed inset-0\b/.test(classText(node))) report(node); };
        return file.startsWith(COMMON) ? {} : { 'JSXAttribute Literal': check, 'JSXAttribute TemplateLiteral': check };
      }),
  },
};

/** Rules compared with the base version of the file. */
export const RATCHET_RULES = {
  ...Object.fromEntries(Object.keys(localPlugin.rules).map((name) => [`local/${name}`, 'warn'])),
  'no-alert': 'warn',
  'no-console': 'warn',
  'no-empty': 'warn',
  '@typescript-eslint/no-explicit-any': 'warn',
};
