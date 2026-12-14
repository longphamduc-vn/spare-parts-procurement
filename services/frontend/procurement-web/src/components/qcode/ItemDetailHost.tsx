import React, { useState } from 'react';
import type { NexacroItemInfo } from '../../data/nexacroItems';
import type { ItemStatus } from '../../services/itemsApi';
import type { VerdictResult } from '../../utils/qcodeVerdict';
import { useReplenishment } from '../../context/ReplenishmentContext';
import { useLanguage } from '../../context/LanguageContext';
import { useToast } from '../common/Toast';
import { RuleDrawer } from '../replenishment/RuleDrawer';
import type { DetailTarget } from './ItemBadges';
import { CustomNameModal } from './ItemModals';
import { ImagePreviewModal } from './ImagePreviewModal';
import { QCodeDetailDrawer } from './QCodeDetailDrawer';

/** What a Q-Code table asked to open: the detail drawer (at a section), the drawing, or the rename box. */
export interface ItemOpen {
  kind: 'detail' | 'preview' | 'name';
  item: NexacroItemInfo;
  focus?: DetailTarget;
  /** Changes on every click, so the same section is highlighted again. */
  focusKey?: number;
}

/**
 * The Q-Code detail drawer with what it opens (rule drawer, custom name, image preview), for a
 * screen other than Q-Code lookup that shows an item's detail. Read-only status: no EMS refresh here.
 */
export const ItemDetailHost: React.FC<{
  open: ItemOpen;
  statusFor: (code: string) => ItemStatus | null | undefined;
  verdict: (item: NexacroItemInfo) => VerdictResult;
  onOpen: (next: ItemOpen | null) => void;
}> = ({ open, statusFor, verdict, onOpen }) => {
  const { customNames, setCustomName } = useReplenishment();
  const notify = useToast();
  const { t } = useLanguage();
  const [ruleTarget, setRuleTarget] = useState<{ codes?: string[]; ruleIds?: string[] } | null>(null);
  // The drawer stays open under a preview or rename it started.
  const [nested, setNested] = useState<ItemOpen | null>(null);
  const shown = nested ?? open;
  const close = () => (nested ? setNested(null) : onOpen(null));

  return (
    <>
      {open.kind === 'detail' && (
        <QCodeDetailDrawer
          item={open.item}
          onClose={() => onOpen(null)}
          focus={open.focus}
          focusKey={open.focusKey}
          onEditRule={setRuleTarget}
          onEditName={(item) => setNested({ kind: 'name', item })}
          onPreviewImage={(item) => setNested({ kind: 'preview', item })}
          status={statusFor(open.item.item_code)}
        />
      )}
      {ruleTarget && (
        <RuleDrawer
          key={(ruleTarget.ruleIds ?? ruleTarget.codes ?? []).join(',')}
          codes={ruleTarget.codes}
          ruleIds={ruleTarget.ruleIds}
          onClose={() => setRuleTarget(null)}
        />
      )}
      {shown.kind === 'preview' && (
        <ImagePreviewModal
          item={shown.item}
          customName={customNames[shown.item.item_code]}
          verdict={verdict(shown.item)}
          onClose={close}
          onProceedRegistration={(target) => {
            setNested(null);
            onOpen({ kind: 'detail', item: target });
          }}
        />
      )}
      {shown.kind === 'name' && (
        <CustomNameModal
          item={shown.item}
          currentCustomName={customNames[shown.item.item_code]}
          onClose={close}
          onSave={(code, name) => {
            const previous = customNames[code] ?? '';
            setCustomName(code, name);
            close();
            notify(t(name ? 'qcode.customNameSaved' : 'qcode.customNameRemoved', { code }), {
              undo: () => setCustomName(code, previous),
            });
          }}
        />
      )}
    </>
  );
};
