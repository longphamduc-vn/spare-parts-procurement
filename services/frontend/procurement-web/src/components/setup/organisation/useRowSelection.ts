import { useCallback, useMemo, useState } from 'react';

export interface RowSelection {
  /** Checked ids that are still among the rows. */
  selected: ReadonlySet<string>;
  toggle: (id: string) => void;
  /** Checks every row shown, or unchecks them when all are checked. */
  toggleAll: () => void;
  clear: () => void;
}

/** Checked rows of a list; ids that leave the list (filters, a reload) drop out of the selection. */
export function useRowSelection(ids: readonly string[]): RowSelection {
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());
  const selected = useMemo(() => new Set(ids.filter((id) => checked.has(id))), [ids, checked]);
  const toggle = useCallback(
    (id: string) =>
      setChecked((prev) => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      }),
    [],
  );
  const toggleAll = useCallback(() => {
    const all = ids.length > 0 && ids.every((id) => checked.has(id));
    setChecked(all ? new Set() : new Set(ids));
  }, [ids, checked]);
  const clear = useCallback(() => setChecked(new Set()), []);
  return { selected, toggle, toggleAll, clear };
}
