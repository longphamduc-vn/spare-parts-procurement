import React from 'react';

export type PanelProps = React.HTMLAttributes<HTMLElement>;

/** A page's card (input box, results): the screen adds padding, layout or `overflow-hidden` through className. */
export const Panel: React.FC<PanelProps> = ({ className, children, ...rest }) => (
  <section
    {...rest}
    className={`rounded-xl border border-slate-200 dark:border-slate-800 bg-surface dark:bg-slate-900 shadow-sm${className ? ` ${className}` : ''}`}
  >
    {children}
  </section>
);
