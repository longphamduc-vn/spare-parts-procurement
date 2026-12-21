import React, { useEffect, useState } from 'react';
import { useProcurement } from '../../context/ProcurementContext';
import { useLanguage } from '../../context/LanguageContext';
import { Priority, RequisitionStatus } from '../../types';
import { Modal } from '../common/Modal';
import { buttonClass, inputClass, labelClass } from '../common/Drawer';
import { PlusCircle } from 'lucide-react';

interface NewRequisitionModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const NewRequisitionModal: React.FC<NewRequisitionModalProps> = ({ isOpen, onClose }) => {
  const { addRequisition, currentUser, currentTeam, teamsList } = useProcurement();
  const { t } = useLanguage();
  const defaultDepartment = teamsList.find((tm) => tm.id === currentTeam)?.name ?? '';
  const defaultRequestedBy = currentUser?.name ?? '';

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [unit, setUnit] = useState('EA');
  const [estimatedPrice, setEstimatedPrice] = useState(0);
  const [priority, setPriority] = useState<Priority>('MEDIUM');
  const [department, setDepartment] = useState(defaultDepartment);
  const [requestedBy, setRequestedBy] = useState(defaultRequestedBy);
  const [notes, setNotes] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setDepartment(defaultDepartment);
    setRequestedBy(defaultRequestedBy);
  }, [isOpen, defaultDepartment, defaultRequestedBy]);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;

    const randomSuffix = Math.floor(100 + Math.random() * 900);
    const code = `REQ-2026-${randomSuffix}`;

    addRequisition({
      code,
      title: title.trim(),
      category,
      quantity: Number(quantity) || 1,
      unit,
      estimatedPrice: Number(estimatedPrice) || 0,
      currency: 'USD',
      status: 'PENDING' as RequisitionStatus,
      priority,
      department,
      requestedBy,
      notes: notes.trim() || undefined,
    });

    onClose();
  };

  return (
    <Modal
      open={isOpen}
      onClose={onClose}
      width="max-w-lg"
      closeOnBackdrop={false}
      icon={<PlusCircle className="w-4 h-4 text-blue-600 dark:text-blue-400" />}
      title={t('requisitions.quick.title')}
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass.secondary}>
            {t('common.cancel')}
          </button>
          <button type="submit" form="new-requisition-form" className={buttonClass.primary}>
            {t('requisitions.quick.submit')}
          </button>
        </>
      }
    >
      <form id="new-requisition-form" onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className={labelClass}>{t('requisitions.quick.description')} *</label>
          <input
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={t('requisitions.quick.descriptionPlaceholder')}
            className={inputClass}
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={labelClass}>{t('requisitions.quick.category')}</label>
            <input
              type="text"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              placeholder={t('requisitions.quick.categoryPlaceholder')}
              className={inputClass}
            />
          </div>

          <div>
            <label className={labelClass}>{t('requisitions.quick.priority')}</label>
            <select value={priority} onChange={(e) => setPriority(e.target.value as Priority)} className={inputClass}>
              <option value="LOW">{t('requisitions.quick.priorityLow')}</option>
              <option value="MEDIUM">{t('requisitions.quick.priorityMedium')}</option>
              <option value="HIGH">{t('requisitions.quick.priorityHigh')}</option>
              <option value="URGENT">{t('requisitions.quick.priorityUrgent')}</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-3">
          <div>
            <label className={labelClass}>{t('requisitions.quick.quantity')} *</label>
            <input
              type="number"
              min="1"
              required
              value={quantity}
              onChange={(e) => setQuantity(Math.max(1, parseInt(e.target.value) || 1))}
              className={`${inputClass} font-mono tabular-nums`}
            />
          </div>

          <div>
            <label className={labelClass}>{t('requisitions.quick.unit')}</label>
            <input type="text" value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="EA" className={inputClass} />
          </div>

          <div>
            <label className={labelClass}>{t('requisitions.quick.unitPrice')}</label>
            <input
              type="number"
              min="0"
              step="0.01"
              value={estimatedPrice}
              onChange={(e) => setEstimatedPrice(parseFloat(e.target.value) || 0)}
              className={`${inputClass} font-mono tabular-nums`}
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={labelClass}>{t('requisitions.quick.department')}</label>
            <input type="text" value={department} onChange={(e) => setDepartment(e.target.value)} className={inputClass} />
          </div>

          <div>
            <label className={labelClass}>{t('requisitions.quick.requestedBy')}</label>
            <input type="text" value={requestedBy} onChange={(e) => setRequestedBy(e.target.value)} className={inputClass} />
          </div>
        </div>

        <div>
          <label className={labelClass}>{t('requisitions.quick.notes')}</label>
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder={t('requisitions.quick.notesPlaceholder')}
            className={`${inputClass} resize-none`}
          />
        </div>
      </form>
    </Modal>
  );
};
