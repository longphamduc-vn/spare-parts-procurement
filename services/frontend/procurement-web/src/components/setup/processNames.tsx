import React, { useCallback, useMemo } from 'react';
import { useMasterData } from '../../context/MasterDataContext';
import { CodeTags } from '../views/settings/masterUi';

/** A process code's name (its code when the process is unknown): codes are kept out of sight. */
export function useProcessName(): (code: string) => string {
  const { processes } = useMasterData();
  const names = useMemo(() => new Map(processes.map((p) => [p.code, p.name])), [processes]);
  return useCallback((code: string) => names.get(code) || code, [names]);
}

/** Process tags by name, so a renamed process shows its new name everywhere. */
export const ProcessTags: React.FC<{ codes: readonly string[]; max?: number; empty?: string }> = (props) => {
  const nameOf = useProcessName();
  return <CodeTags {...props} labelOf={nameOf} />;
};
