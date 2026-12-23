import React, { useState } from 'react';
import { useProcurement } from '../../../context/ProcurementContext';
import { useLanguage } from '../../../context/LanguageContext';
import { usePermissions } from '../../../hooks/usePermissions';
import type { DemandReasonConfig } from '../../../types';
import { useToast } from '../../common/Toast';
import { useConfirm } from '../../common/Confirm';
import { DemandReasonsTab } from './DemandReasonsTab';
import { DemandReasonModal } from './DemandReasonModal';

/** Settings > Purchase reasons: the list and the reason form; a reason in use is not deleted. */
export const ReasonsSection: React.FC = () => {
  const { t } = useLanguage();
  const { demandReasons, updateDemandReasons, requisitions } = useProcurement();
  const perms = usePermissions();
  const notify = useToast();
  const confirm = useConfirm();
  const showToast = (msg: string, warning = false) => notify(msg, warning ? { tone: 'warning' } : undefined);

  const [isAddReasonOpen, setIsAddReasonOpen] = useState(false);
  const blankReason: DemandReasonConfig = { code: '', label: '', priority: 'HIGH', impactDescription: '', badgeColor: 'purple' };
  const [newReason, setNewReason] = useState<DemandReasonConfig>(blankReason);
  /** Code of the reason being edited; null while adding a new one. */
  const [editingReasonCode, setEditingReasonCode] = useState<string | null>(null);
  const [reasonError, setReasonError] = useState<string | null>(null);
  const openAddReason = () => {
    setEditingReasonCode(null);
    setNewReason(blankReason);
    setReasonError(null);
    setIsAddReasonOpen(true);
  };
  const openEditReason = (reason: DemandReasonConfig) => {
    setEditingReasonCode(reason.code);
    setNewReason({ ...reason });
    setReasonError(null);
    setIsAddReasonOpen(true);
  };

  const handleAddReasonSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const reason = { ...newReason, code: newReason.code.trim(), label: newReason.label.trim() };
    if (!reason.code || !reason.label) return;
    if (editingReasonCode) {
      const updated = demandReasons.map((r) => (r.code === editingReasonCode ? { ...r, ...reason, code: editingReasonCode } : r));
      updateDemandReasons(updated);
      setIsAddReasonOpen(false);
      showToast(t('reasons.saved', { code: editingReasonCode, label: reason.label }));
      return;
    }
    if (!/^[A-Za-z0-9_/-]{1,20}$/.test(reason.code)) {
      setReasonError(t('reasons.codeFormat'));
      return;
    }
    if (demandReasons.some((r) => r.code.toUpperCase() === reason.code.toUpperCase())) {
      setReasonError(t('reasons.codeExists', { code: reason.code }));
      return;
    }
    const updated = [...demandReasons, reason];
    updateDemandReasons(updated);
    setIsAddReasonOpen(false);
    showToast(t('reasons.added', { code: reason.code, label: reason.label }));
  };

  const handleDeleteReason = async (code: string) => {
    // A reason purchases point at stays: deleting it would leave them without one.
    const inUse = requisitions.filter((r) => r.demandType === code).length;
    if (inUse) {
      showToast(t('reasons.inUse', { code, n: inUse }), true);
      return;
    }
    if (await confirm({ title: t('reasons.deleteConfirm', { code }), danger: true, confirmLabel: t('common.delete') })) {
      const updated = demandReasons.filter(r => r.code !== code);
      updateDemandReasons(updated);
      showToast(t('reasons.deleted', { code }));
    }
  };

  return (
    <>
      <DemandReasonsTab
        demandReasons={demandReasons}
        onOpenAddModal={openAddReason}
        onEditReason={openEditReason}
        onDeleteReason={handleDeleteReason}
        canEdit={perms.editReasons}
      />
      <DemandReasonModal
        isOpen={isAddReasonOpen}
        isEditing={editingReasonCode !== null}
        error={reasonError}
        newReason={newReason}
        setNewReason={setNewReason}
        onClose={() => setIsAddReasonOpen(false)}
        onSubmit={handleAddReasonSubmit}
      />
    </>
  );
};
