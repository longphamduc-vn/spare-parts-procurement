import React from 'react';
import type { LucideIcon } from 'lucide-react';

export interface EmptyStateProps {
  icon: LucideIcon;
  /** The one-line reason why nothing is shown. */
  children: React.ReactNode;
  /** Inside a table: the number of columns; the state then renders as a full-width row. */
  colSpan?: number;
}

const BOX = 'py-14 text-center text-slate-500 dark:text-slate-400';

/** Nothing to show: an icon and one line, centred in a card or across a table. */
export const EmptyState: React.FC<EmptyStateProps> = ({ icon: Icon, children, colSpan }) => {
  const content = (
    <>
      <Icon className="w-8 h-8 mx-auto text-slate-300 dark:text-slate-600 mb-2" />
      {children}
    </>
  );
  if (colSpan === undefined) return <div className={BOX}>{content}</div>;
  return (
    <tr>
      <td colSpan={colSpan} className={BOX}>
        {content}
      </td>
    </tr>
  );
};
