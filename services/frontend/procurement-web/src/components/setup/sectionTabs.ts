import type { TabDef } from '../common/Tabs';

/**
 * The new Settings' section tabs. A page shows them on its own toolbar in place of its single
 * tab, so the screen keeps one tab line.
 */
export interface SectionTabs {
  tabs: TabDef<string>[];
  active: string;
  onChange: (id: string) => void;
  ariaLabel?: string;
}
