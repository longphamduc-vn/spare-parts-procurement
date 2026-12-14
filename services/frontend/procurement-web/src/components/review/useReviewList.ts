import { useMemo, useState } from 'react';
import { routeLabel, type ReviewItem, type ReviewStatus } from './types';

export type ReviewScope = 'page' | 'all';

/** Which notes the widget lists: this page or all, one status or all, grouped, some groups collapsed. */
export function useReviewList(items: ReviewItem[], pathname: string) {
  const [scope, setScope] = useState<ReviewScope>('all');
  const [statusFilter, setStatusFilter] = useState<ReviewStatus | 'ALL'>('ALL');
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set());

  const pageItems = useMemo(() => items.filter((i) => i.route === pathname), [items, pathname]);

  const filteredItems = useMemo(() => {
    const base = scope === 'page' ? pageItems : items;
    return base.filter((i) => statusFilter === 'ALL' || i.status === statusFilter);
  }, [scope, pageItems, items, statusFilter]);

  const groupedItems = useMemo(() => {
    const groups = new Map<string, ReviewItem[]>();
    for (const item of filteredItems) {
      const key = item.group || routeLabel(item.route);
      const list = groups.get(key);
      if (list) list.push(item);
      else groups.set(key, [item]);
    }
    return [...groups.entries()];
  }, [filteredItems]);

  const toggleGroup = (name: string) =>
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });

  return { scope, setScope, statusFilter, setStatusFilter, pageItems, groupedItems, collapsedGroups, toggleGroup };
}
