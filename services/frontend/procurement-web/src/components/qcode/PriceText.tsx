import React from 'react';
import { useLanguage } from '../../context/LanguageContext';
import type { DisplayPrice } from '../../utils/displayPrice';

/** A shown price with where it comes from when it is not our registered price; "—" when there is none. */
export const PriceText: React.FC<{ price: DisplayPrice | null; className?: string }> = ({ price, className = '' }) => {
  const { t } = useLanguage();
  if (!price) return <span className={`text-slate-500 dark:text-slate-400 ${className}`}>—</span>;
  const note =
    price.source === 'REFERENCE' ? t('qcode.priceReference') : price.source === 'OTHER_SITE' ? t('qcode.priceOtherSite', { org: price.org ?? '' }) : '';
  return (
    <span className={className} title={note || undefined}>
      ${price.usd.toFixed(2)}
      {note && <span className="block text-[10px] font-normal text-slate-500 dark:text-slate-400">{note}</span>}
    </span>
  );
};
