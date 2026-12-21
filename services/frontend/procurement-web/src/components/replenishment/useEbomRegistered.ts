import { useEffect, useMemo } from 'react';
import { ebomApi } from '../../services/ebomApi';
import { useEbomQuery } from '../ebom/useEbom';
import { useToast } from '../common/Toast';
import { useLanguage } from '../../context/LanguageContext';
import { ebomRegistered, type EbomRegistered } from '../../utils/ebomRegistration';

/** Where each code is registered in the equipment parts (EBOM); signed out every answer is unknown. */
export function useEbomRegistered(): EbomRegistered {
  const { data, error } = useEbomQuery((token) => ebomApi.parts(token), 'all');
  const notify = useToast();
  const { t } = useLanguage();
  useEffect(() => {
    if (error) notify(t('purchasePrep.ebomLoadFailed', { error }), { tone: 'warning' });
  }, [error, notify, t]);
  return useMemo(() => ebomRegistered(data), [data]);
}
