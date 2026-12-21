import { useMemo, useState } from 'react';
import { ebomApi } from '../../../services/ebomApi';
import type { EbomItemInfo } from '../../../types/ebom';
import { useEbomQuery } from '../useEbom';
import { EMPTY_DRAFT, shownRows, type RegisterDraft } from './registerDraft';

/** The Register tab's data: the process's EBOM, the draft over it, the target picked ('' = codes of the process). */
export function useRegister(process: string, initialTarget: string) {
  const query = useEbomQuery(process ? (token) => ebomApi.process(token, process) : null, `process|${process}`);
  const [draft, setDraft] = useState<RegisterDraft>(EMPTY_DRAFT);
  const [extra, setExtra] = useState<ReadonlyMap<string, EbomItemInfo>>(new Map());
  const [selected, setSelected] = useState(initialTarget);
  const data = query.data;
  const infos = useMemo(() => new Map([...(data?.items ?? []).map((i) => [i.item, i] as const), ...extra]), [data, extra]);
  const rows = useMemo(() => (data ? shownRows(data, draft) : []), [data, draft]);
  /** Codes looked up while typing (not in the EBOM yet): their names, groups and flags. */
  const learn = (items: readonly EbomItemInfo[]) => setExtra((m) => new Map([...m, ...items.map((i) => [i.item, i] as const)]));
  const target = data?.targets.find((t) => t.code === selected);
  return { data, loading: query.loading, error: query.error, reload: query.reload, draft, setDraft, rows, infos, learn, selected, setSelected, target };
}

export type RegisterState = ReturnType<typeof useRegister>;
