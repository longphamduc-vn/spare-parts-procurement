import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MasterDataProvider, useMasterData } from './MasterDataContext';
import type { PartConfig } from '../types/masterData';

const keptPart = { code: '62729', name: 'Kept in the browser' } as PartConfig;
const list = vi.fn();
const getToken = () => 'tok';
const session = { user: { sso_id: 'user1' } };
const procurement = {
  teamsList: [], updateTeamsList: vi.fn(), emNoList: [], replaceEmNoList: vi.fn(), personnelList: [],
};

// The browser holds a part from an earlier visit; the server cannot be reached.
vi.mock('../hooks/usePersistentState', async () => {
  const { useState } = await import('react');
  return {
    usePersistentState: (key: string) => {
      const [v, set] = useState(key.includes('parts') ? [keptPart] : []);
      return [v, set, () => undefined];
    },
  };
});
vi.mock('./AuthContext', () => ({ useAuth: () => ({ session, getToken }) }));
vi.mock('./LanguageContext', async () => {
  const { translator } = await import('../i18n/translate');
  const t = translator('en');
  return { useLanguage: () => ({ language: 'en', t }) };
});
vi.mock('./ProcurementContext', () => ({ useProcurement: () => procurement }));
vi.mock('../services/masterApi', async (orig) => ({
  ...(await orig<typeof import('../services/masterApi')>()),
  masterApi: { list: (...a: unknown[]) => list(...a), save: vi.fn() },
}));

const Probe = () => {
  const { parts, sync } = useMasterData();
  return <p>{`${sync.mode}:${parts.map((p) => p.code).join(',') || 'none'}`}</p>;
};

describe('MasterDataProvider', () => {
  it("signed in, a failed load shows the error and none of the browser's earlier rows", async () => {
    list.mockRejectedValue(new Error('procurement-api is down'));
    render(
      <MasterDataProvider>
        <Probe />
      </MasterDataProvider>,
    );
    await waitFor(() => expect(screen.getByText('error:none')).toBeTruthy());
    expect(procurement.updateTeamsList).toHaveBeenCalledWith([]);
    expect(procurement.replaceEmNoList).toHaveBeenCalledWith([]);
  });
});
