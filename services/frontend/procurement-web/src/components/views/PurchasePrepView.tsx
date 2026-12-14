import React from 'react';
import { usePermissions } from '../../hooks/usePermissions';
import { useLanguage } from '../../context/LanguageContext';
import { ReadOnlyNotice } from '../common/Tabs';
import { CartTab } from '../replenishment/CartTab';


/** (3) Purchase registration: the only screen that creates requisitions. */
export const PurchasePrepView: React.FC = () => {
  const { t } = useLanguage();
  if (!usePermissions().registerPurchases) {
    return <ReadOnlyNotice>{t('purchasePrep.readOnly')}</ReadOnlyNotice>;
  }
  return <CartTab />;
};
