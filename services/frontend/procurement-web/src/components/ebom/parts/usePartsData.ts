import { useCallback } from 'react';
import { ebomApi } from '../../../services/ebomApi';
import type { PartGroup, PartsData } from '../../../types/ebom';
import { useEbomQuery } from '../useEbom';

export interface PartsState {
  /** Codes in use of the process, every substitute group and model. */
  parts: PartsData | null;
  groups: PartGroup[] | null;
  loading: boolean;
  error: string;
  reload: () => void;
}

/** What the Parts tab shows; read again after each save. */
export function usePartsData(process: string): PartsState {
  const parts = useEbomQuery(process ? (token) => ebomApi.parts(token, process) : null, `parts|${process}`);
  const groups = useEbomQuery((token) => ebomApi.partGroups(token), 'part-groups');
  const reloadParts = parts.reload;
  const reloadGroups = groups.reload;
  const reload = useCallback(() => {
    reloadParts();
    reloadGroups();
  }, [reloadParts, reloadGroups]);
  return {
    parts: parts.data,
    groups: groups.data?.items ?? null,
    loading: parts.loading || groups.loading,
    error: parts.error || groups.error,
    reload,
  };
}
