import React from 'react';
import { PersonnelMember, PersonnelRole, ProcessType, TeamConfig } from '../../../types';
import { User, X } from 'lucide-react';

interface PersonnelModalProps {
  isOpen: boolean;
  isEditing: boolean;
  formData: Omit<PersonnelMember, 'id'>;
  setFormData: React.Dispatch<React.SetStateAction<Omit<PersonnelMember, 'id'>>>;
  teamsList: TeamConfig[];
  allProcesses: ProcessType[];
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
}

export const PersonnelModal: React.FC<PersonnelModalProps> = ({
  isOpen,
  isEditing,
  formData,
  setFormData,
  teamsList,
  allProcesses,
  onClose,
  onSubmit,
}) => {
  if (!isOpen) return null;
  // Loaded from EMS: the EMS data (name, title, e-mail, phone) follows EMS, only refreshed from it.
  const emsLocked = formData.source === 'EMS';
  // Processes: only those of the team picked (all when the team has none set).
  const team = teamsList.find((t) => t.name === formData.team);
  const processOptions = team?.assignedProcesses.length ? allProcesses.filter((p) => team.assignedProcesses.includes(p)) : allProcesses;
  const lockedClass = emsLocked ? ' opacity-70 cursor-not-allowed' : '';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fadeIn">
      <div className="bg-surface dark:bg-slate-900 rounded-2xl max-w-xl w-full p-6 border border-slate-200 dark:border-slate-800 shadow-2xl space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
          <h3 className="font-bold text-slate-900 dark:text-slate-100 text-base flex items-center gap-2">
            <User className="w-5 h-5 text-blue-600" />
            <span>{isEditing ? 'Edit Shopfloor Employee' : 'Add New Employee'}</span>
          </h3>
          <button
            onClick={onClose}
            className="text-slate-500 hover:text-slate-600 p-1 rounded-lg dark:text-slate-400"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={onSubmit} className="space-y-3.5 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1">
                Employee ID *
              </label>
              <input
                type="text"
                required
                readOnly={isEditing}
                value={formData.employeeId}
                onChange={(e) => setFormData({ ...formData, employeeId: e.target.value.toUpperCase() })}
                placeholder="e.g. VH900000"
                className={`w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono font-bold outline-none${isEditing ? ' opacity-70' : ''}`}
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1">
                Full Name *
              </label>
              <input
                type="text"
                required
                readOnly={emsLocked}
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                placeholder="e.g. David Kim"
                className={`w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-semibold outline-none${lockedClass}`}
              />
            </div>
          </div>

          {/* Designation / Title with Presets */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider text-[11px]">
                Designation / Title *
              </label>
              {!emsLocked && <div className="flex items-center gap-1 flex-wrap">
                <button
                  type="button"
                  onClick={() => setFormData({ ...formData, title: 'Part Leader', role: 'LEADER' })}
                  className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-100 hover:bg-amber-200 text-amber-800 border border-amber-300 transition-colors"
                >
                  + Part Leader
                </button>
                <button
                  type="button"
                  onClick={() => setFormData({ ...formData, title: 'Team Leader', role: 'LEADER' })}
                  className="px-2 py-0.5 rounded text-[10px] font-bold bg-indigo-100 hover:bg-indigo-200 text-indigo-800 border border-indigo-300 transition-colors"
                >
                  + Team Leader
                </button>
                <button
                  type="button"
                  onClick={() => setFormData({ ...formData, title: 'Technician / LEC Reviewer', role: 'LEC' })}
                  className="px-2 py-0.5 rounded text-[10px] font-bold bg-purple-100 hover:bg-purple-200 text-purple-800 border border-purple-300 transition-colors"
                >
                  + LEC Reviewer
                </button>
                <button
                  type="button"
                  onClick={() => setFormData({ ...formData, title: 'Senior Engineer', role: 'ENGINEER' })}
                  className="px-2 py-0.5 rounded text-[10px] font-bold bg-blue-100 hover:bg-blue-200 text-blue-800 border border-blue-300 transition-colors"
                >
                  + Senior Engineer
                </button>
              </div>}
            </div>
            <input
              type="text"
              required={!emsLocked}
              readOnly={emsLocked}
              value={formData.title || ''}
              onChange={(e) => setFormData({ ...formData, title: e.target.value })}
              placeholder="e.g. Part Leader, Team Leader, Senior Engineer, Technician"
              className={`w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-semibold outline-none${lockedClass}`}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1">
                Role Category *
              </label>
              <select
                value={formData.role}
                onChange={(e) => setFormData({ ...formData, role: e.target.value as PersonnelRole })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-bold outline-none"
              >
                <option value="ENGINEER">ENGINEER</option>
                <option value="LEC">LEC REVIEWER (Gatekeeper)</option>
                <option value="LEADER">LEADER (Part Leader / Team Leader)</option>
              </select>
            </div>

            <div>
              <label className="block font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1">
                Process Step *
              </label>
              <select
                required
                aria-label="Process"
                value={formData.process}
                onChange={(e) => setFormData({ ...formData, process: e.target.value as ProcessType })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono font-bold outline-none"
              >
                <option value="">— Pick —</option>
                {processOptions.map(p => (
                  <option key={p} value={p}>{p} Process</option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1">
              Team / Department *
            </label>
            <select
              required
              aria-label="Team"
              value={formData.team}
              onChange={(e) => {
                // A process outside the new team is cleared, to be picked again.
                const next = teamsList.find((t) => t.name === e.target.value);
                const keep = !next?.assignedProcesses.length || next.assignedProcesses.includes(formData.process);
                setFormData({ ...formData, team: e.target.value, process: keep ? formData.process : ('' as ProcessType) });
              }}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-semibold outline-none"
            >
              <option value="">— Pick —</option>
              {teamsList.filter((t) => t.active || t.name === formData.team).map(t => (
                <option key={t.id} value={t.name}>{t.name}</option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1">
                Corporate Email
              </label>
              <input
                type="email"
                readOnly={emsLocked}
                value={formData.email || ''}
                onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                placeholder="user001@example.corp"
                className={`w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 outline-none${lockedClass}`}
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1">
                Phone / Extension
              </label>
              <input
                type="text"
                readOnly={emsLocked}
                value={formData.phone || ''}
                onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                placeholder="e.g. 0900000003"
                className={`w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 outline-none font-mono${lockedClass}`}
              />
            </div>
          </div>

          <div>
            <label className="block font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1">
              Notes / Engineering Focus
            </label>
            <input
              type="text"
              value={formData.notes || ''}
              onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
              placeholder="e.g. Part Leader - SITE-A Assy Technology PE/PF Part"
              className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 outline-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 font-semibold text-slate-600 dark:text-slate-400 hover:bg-slate-100"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold shadow-sm"
            >
              {isEditing ? 'Save Changes' : 'Add Employee'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
