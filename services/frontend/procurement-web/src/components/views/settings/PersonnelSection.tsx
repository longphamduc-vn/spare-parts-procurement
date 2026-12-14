import React, { useMemo, useState } from 'react';
import { useProcurement } from '../../../context/ProcurementContext';
import { useMasterData } from '../../../context/MasterDataContext';
import type { PersonnelMember, ProcessType } from '../../../types';
import { useToast } from '../../common/Toast';
import { useConfirm } from '../../common/Confirm';
import { downloadCsv } from '../../../utils/csv';
import { parsePersonnelRows } from '../../../utils/personnelImport';
import { PersonnelTab } from './PersonnelTab';
import { PersonnelModal } from './PersonnelModal';
import { PersonnelExcelImportModal } from './PersonnelExcelImportModal';

/** Settings > People: the list, its filters, the person form and the Excel paste (offline). */
export const PersonnelSection: React.FC = () => {
  const { teamsList, personnelList, addPersonnel, updatePersonnel, deletePersonnel, importPersonnelFromExcel } = useProcurement();
  const { activeProcessCodes } = useMasterData();
  const notify = useToast();
  const confirm = useConfirm();
  const showToast = (msg: string, warning = false) => notify(msg, warning ? { tone: 'warning' } : undefined);

  const [personnelRoleFilter, setPersonnelRoleFilter] = useState<string>('ALL');
  const [personnelProcessFilter, setPersonnelProcessFilter] = useState<string>('ALL');
  const [personnelSearch, setPersonnelSearch] = useState<string>('');

  const [isPersonnelModalOpen, setIsPersonnelModalOpen] = useState(false);
  const [editingPersonnelId, setEditingPersonnelId] = useState<string | null>(null);
  // A new person starts empty: no made-up employee number, team or process.
  const blankPerson: Omit<PersonnelMember, 'id'> = {
    employeeId: '',
    name: '',
    role: 'ENGINEER',
    title: '',
    process: '' as ProcessType,
    team: '',
    email: '',
    phone: '',
    isActive: true,
    notes: ''
  };
  const [personnelForm, setPersonnelForm] = useState<Omit<PersonnelMember, 'id'>>(blankPerson);

  const [isExcelImportOpen, setIsExcelImportOpen] = useState(false);
  const [rawExcelText, setRawExcelText] = useState('');
  const [excelParseError, setExcelParseError] = useState<string | null>(null);

  // Processes come from Settings > Processes.
  const allProcesses: ProcessType[] = activeProcessCodes;

  const filteredPersonnel = useMemo(() => {
    return personnelList.filter(p => {
      if (personnelRoleFilter !== 'ALL' && p.role !== personnelRoleFilter) return false;
      if (personnelProcessFilter !== 'ALL' && p.process !== personnelProcessFilter) return false;
      if (personnelSearch.trim()) {
        const q = personnelSearch.toLowerCase();
        return (
          p.employeeId.toLowerCase().includes(q) ||
          p.name.toLowerCase().includes(q) ||
          (p.title && p.title.toLowerCase().includes(q)) ||
          p.team.toLowerCase().includes(q) ||
          (p.notes && p.notes.toLowerCase().includes(q))
        );
      }
      return true;
    });
  }, [personnelList, personnelRoleFilter, personnelProcessFilter, personnelSearch]);

  const handleOpenAddPersonnel = () => {
    setEditingPersonnelId(null);
    setPersonnelForm(blankPerson);
    setIsPersonnelModalOpen(true);
  };

  const handleOpenEditPersonnel = (person: PersonnelMember) => {
    setEditingPersonnelId(person.id);
    setPersonnelForm({
      employeeId: person.employeeId,
      name: person.name,
      role: person.role,
      title: person.title ?? '',
      process: person.process,
      team: person.team,
      email: person.email || '',
      phone: person.phone || '',
      isActive: person.isActive,
      notes: person.notes || '',
      source: person.source,
    });
    setIsPersonnelModalOpen(true);
  };

  const handlePersonnelFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!personnelForm.employeeId.trim() || !personnelForm.name.trim() || !personnelForm.team || !personnelForm.process) return;

    if (editingPersonnelId) {
      // The source is not a field to save; EMS data the server keeps is sent back unchanged.
      const { source: _source, ...patch } = personnelForm;
      updatePersonnel(editingPersonnelId, patch);
      showToast(`Updated employee: ${personnelForm.name} (${personnelForm.employeeId})`);
    } else {
      addPersonnel(personnelForm);
      showToast(`Added employee: ${personnelForm.name} (${personnelForm.employeeId})`);
    }
    setIsPersonnelModalOpen(false);
  };

  const handleDeletePersonnelConfirm = async (id: string, name: string) => {
    if (await confirm({ title: `Delete ${name}?`, message: 'The person leaves the list; to keep their history, make them inactive instead.', danger: true, confirmLabel: 'Delete' })) {
      deletePersonnel(id);
      showToast(`Deleted employee: ${name}`);
    }
  };

  const handleImportExcelSubmit = () => {
    if (!rawExcelText.trim()) return;
    const { members, errors } = parsePersonnelRows(rawExcelText, {
      teams: teamsList,
      processes: allProcesses,
      existing: new Set(personnelList.map((p) => p.employeeId.toUpperCase())),
    });
    if (members.length === 0) {
      setExcelParseError(errors.length ? errors.slice(0, 8).join(' · ') : 'No rows found: paste the columns from Excel.');
      return;
    }
    importPersonnelFromExcel(members);
    setIsExcelImportOpen(false);
    setRawExcelText('');
    setExcelParseError(null);
    showToast(`Imported ${members.length} people${errors.length ? `; ${errors.length} rows left out (${errors[0]}${errors.length > 1 ? ', ...' : ''})` : ''}`);
  };

  const handleExportPersonnelCSV = () => {
    const headers = ['Employee ID', 'Name', 'Role', 'Title', 'Process', 'Team', 'Email', 'Phone', 'Notes'];
    const rows = filteredPersonnel.map((p) => [
      p.employeeId, p.name, p.role, p.title ?? '', p.process, p.team, p.email ?? '', p.phone ?? '', p.notes ?? '',
    ]);
    // Quoted cells, a UTF-8 BOM for Excel (Vietnamese names), no URL-encoding limits.
    downloadCsv(`Personnel_Roster_${new Date().toISOString().slice(0, 10)}.csv`, [headers, ...rows]);
    showToast(`Exported ${filteredPersonnel.length} personnel records to CSV.`);
  };

  return (
    <>
      <PersonnelTab
        personnelList={personnelList}
        filteredPersonnel={filteredPersonnel}
        personnelRoleFilter={personnelRoleFilter}
        setPersonnelRoleFilter={setPersonnelRoleFilter}
        personnelProcessFilter={personnelProcessFilter}
        setPersonnelProcessFilter={setPersonnelProcessFilter}
        personnelSearch={personnelSearch}
        setPersonnelSearch={setPersonnelSearch}
        allProcesses={allProcesses}
        onOpenAdd={handleOpenAddPersonnel}
        onOpenEdit={handleOpenEditPersonnel}
        onDelete={handleDeletePersonnelConfirm}
        onOpenExcelImport={() => setIsExcelImportOpen(true)}
        onExportCsv={handleExportPersonnelCSV}
      />
      <PersonnelModal
        isOpen={isPersonnelModalOpen}
        isEditing={!!editingPersonnelId}
        formData={personnelForm}
        setFormData={setPersonnelForm}
        teamsList={teamsList}
        allProcesses={allProcesses}
        onClose={() => setIsPersonnelModalOpen(false)}
        onSubmit={handlePersonnelFormSubmit}
      />

      <PersonnelExcelImportModal
        isOpen={isExcelImportOpen}
        rawText={rawExcelText}
        setRawText={setRawExcelText}
        parseError={excelParseError}
        onClose={() => setIsExcelImportOpen(false)}
        onImport={handleImportExcelSubmit}
      />

    </>
  );
};
