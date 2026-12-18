import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

/**
 * Changes a Settings page keeps on screen until saved (Organisation, People), by section: the tab
 * line marks them and asks before leaving, the browser asks before the page is closed.
 */
interface UnsavedChanges {
  counts: Readonly<Record<string, number>>;
  report: (section: string, count: number) => void;
}

const Context = createContext<UnsavedChanges>({ counts: {}, report: () => undefined });

export const UnsavedChangesProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [counts, setCounts] = useState<Record<string, number>>({});
  const report = useCallback((section: string, count: number) => setCounts((c) => (c[section] === count ? c : { ...c, [section]: count })), []);
  const value = useMemo(() => ({ counts, report }), [counts, report]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
};

/** The unsaved changes of every section. */
export const useUnsavedCounts = (): Readonly<Record<string, number>> => useContext(Context).counts;

/** A page tells how many changes it holds; while there are some, closing the browser page asks first. */
export function useReportUnsaved(section: string | undefined, count: number): void {
  const { report } = useContext(Context);
  useEffect(() => {
    if (!section) return;
    report(section, count);
    return () => report(section, 0);
  }, [section, count, report]);
  useEffect(() => {
    if (!count) return;
    const onLeave = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      // Older browsers show the prompt only when returnValue is set.
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onLeave);
    return () => window.removeEventListener('beforeunload', onLeave);
  }, [count]);
}
