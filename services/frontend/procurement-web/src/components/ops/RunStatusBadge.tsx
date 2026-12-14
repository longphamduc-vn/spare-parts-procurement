import React from 'react';
import { Badge } from '../common/Badge';
import { useLanguage } from '../../context/LanguageContext';
import { runStatusKey, runStatusVariant } from '../../utils/runStatus';

/** A run's or step's status, in the one colour map of utils/runStatus.ts. */
export const RunStatusBadge: React.FC<{ status: string }> = ({ status }) => {
  const { t } = useLanguage();
  return <Badge variant={runStatusVariant(status)}>{t(runStatusKey(status), status)}</Badge>;
};
