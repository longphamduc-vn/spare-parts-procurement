import { afterEach, describe, expect, it, vi } from 'vitest';
import React, { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { PersonnelModal } from './PersonnelModal';
import { translator } from '../../../i18n/translate';
import type { PersonnelMember, TeamConfig } from '../../../types';
import type { PartConfig } from '../../../types/masterData';

vi.mock('../../../context/LanguageContext', () => ({ useLanguage: () => ({ t: translator('en') }) }));

const team = (name: string, assignedProcesses: string[]): TeamConfig => ({
  id: name, name, code: name, leadName: '', leadEmployeeId: '', assignedProcesses, assignedLines: [], location: '', active: true,
});
const TEAMS = [team('Team A', ['PE', 'PF']), team('Team B', ['PF', 'WB'])];
const blank: Omit<PersonnelMember, 'id'> = {
  employeeId: 'EMP-S001', name: 'Nguyen Van A', role: 'ENGINEER', title: 'Engineer', process: '', processes: [], team: 'Team A', isActive: true,
};

const PARTS: PartConfig[] = [{ code: 'P1', name: 'Wire', team: 'Team A', processes: ['PF', 'WB'], active: true }];

let latest: Omit<PersonnelMember, 'id'> = blank;
const Harness: React.FC<{ initial?: Omit<PersonnelMember, 'id'>; part?: string }> = ({ initial = blank, part }) => {
  const [form, setForm] = useState(initial);
  latest = form;
  return (
    <PersonnelModal
      isOpen isEditing={false} formData={form} setFormData={setForm} teamsList={TEAMS} allProcesses={['PE', 'PF', 'WB']} parts={PARTS} part={part} onClose={vi.fn()} onSubmit={vi.fn()}
    />
  );
};
const offered = () =>
  Array.from(screen.getByRole('group', { name: 'Processes' }).querySelectorAll('button'))
    .map((b) => b.textContent)
    .filter((name) => name === 'PE' || name === 'PF' || name === 'WB');

describe('PersonnelModal', () => {
  afterEach(cleanup);

  it('offers every workflow role, Technician included', () => {
    render(<Harness />);
    const options = Array.from((screen.getByLabelText('Workflow role') as HTMLSelectElement).options).map((o) => o.value);
    expect(options).toEqual(['ENGINEER', 'LEC', 'LEADER', 'TECHNICIAN']);
  });

  it('picks several processes of the team and keeps the current one among them', () => {
    render(<Harness />);
    expect(screen.queryByRole('button', { name: 'WB' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'PE' }));
    fireEvent.click(screen.getByRole('button', { name: 'PF' }));
    expect(latest).toMatchObject({ processes: ['PE', 'PF'], process: 'PE' });
    const current = screen.getByLabelText('Current process') as HTMLSelectElement;
    expect(Array.from(current.options).map((o) => o.value)).toEqual(['', 'PE', 'PF']);
    fireEvent.change(current, { target: { value: 'PF' } });
    fireEvent.click(screen.getByRole('button', { name: 'PF' }));
    expect(latest).toMatchObject({ processes: ['PE'], process: 'PE' });
  });

  it('drops the processes the new team does not run', () => {
    render(<Harness initial={{ ...blank, processes: ['PE', 'PF'], process: 'PE' }} />);
    fireEvent.change(screen.getByLabelText('Team'), { target: { value: 'Team B' } });
    expect(latest).toMatchObject({ team: 'Team B', processes: ['PF'], process: 'PF' });
  });

  it("offers the processes of the person's part, shown read only, and keeps them when the team changes", () => {
    render(<Harness part="P1" />);
    expect(screen.getByText('Wire')).toBeTruthy();
    expect(screen.getByText(/^Set in Users & roles/)).toBeTruthy();
    expect(offered()).toEqual(['PF', 'WB']);
    fireEvent.click(screen.getByRole('button', { name: 'WB' }));
    fireEvent.change(screen.getByLabelText('Team'), { target: { value: 'Team B' } });
    expect(latest).toMatchObject({ team: 'Team B', processes: ['WB'] });
    expect(latest).not.toHaveProperty('part');
  });

  it("says there is no part and offers the team's processes without one", () => {
    render(<Harness />);
    expect(screen.getByText('No part: the whole team')).toBeTruthy();
    expect(offered()).toEqual(['PE', 'PF']);
  });

  it('leaves the current process empty without processes', () => {
    render(<Harness />);
    expect((screen.getByLabelText('Current process') as HTMLSelectElement).disabled).toBe(true);
  });
});
