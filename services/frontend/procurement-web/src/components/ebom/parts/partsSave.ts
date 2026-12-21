import type React from 'react';
import type { PartsChanges, SaveMeta, SaveResult } from '../../../types/ebom';

/** A save asked for by the Parts tab or its import; the tab runs it through the save dialog. */
export interface SaveRequest {
  title: string;
  changes: Partial<PartsChanges>;
  summary?: React.ReactNode;
  /** Another save than the parts save (a code list import); `changes` is then unused. */
  run?: (token: string, meta: SaveMeta) => Promise<SaveResult>;
}
