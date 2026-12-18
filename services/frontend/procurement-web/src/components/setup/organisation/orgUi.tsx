import React from 'react';
import { ListTree, Rows3 } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';

export type OrgView = 'table' | 'tree';

/** Table or tree, as Part lookup's table / images toggle. */
export const OrgViewSwitch: React.FC<{ value: OrgView; onChange: (v: OrgView) => void }> = ({ value, onChange }) => {
  const { t } = useLanguage();
  const options = [
    ['table', Rows3, t('setup.org.viewTable')],
    ['tree', ListTree, t('setup.org.viewTree')],
  ] as const;
  return (
    <span className="ml-auto inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-0.5" role="group" aria-label={t('setup.org.view')}>
      {options.map(([id, Icon, label]) => (
        <button
          key={id}
          type="button"
          aria-pressed={value === id}
          onClick={() => onChange(id)}
          className={`inline-flex items-center gap-1 rounded-md px-2 py-1 font-semibold ${value === id ? 'bg-blue-600 text-white' : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'}`}
        >
          <Icon className="w-3.5 h-3.5" /> {label}
        </button>
      ))}
    </span>
  );
};
