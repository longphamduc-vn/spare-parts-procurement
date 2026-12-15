import { useCallback, useMemo } from 'react';
import { useAuth } from '../../../context/AuthContext';
import { useProcurement } from '../../../context/ProcurementContext';
import { contactsApi } from '../../../services/contactsApi';
import type { EmsEmployee } from '../../../services/procurementApi';
import type { PersonnelMember } from '../../../types/personnel';

export interface PersonFound {
  /** The person in People with that employee number. */
  person?: PersonnelMember;
  /** The same number in the EMS directory: its personId names the buyer of a code (names repeat). */
  ems?: EmsEmployee;
}

/** Looks an employee number up in People and in the EMS directory (signed in only). */
export function usePersonLookup(): (employeeNo: string) => Promise<PersonFound> {
  const { personnelList } = useProcurement();
  const { session, getToken } = useAuth();
  const personByNo = useMemo(() => new Map(personnelList.map((p) => [p.employeeId.toUpperCase(), p])), [personnelList]);
  return useCallback(
    async (employeeNo: string) => {
      const no = employeeNo.trim().toUpperCase();
      const token = session ? getToken() : null;
      let ems: EmsEmployee | undefined;
      if (token) {
        try {
          const { employees } = await contactsApi.emsSearch(token, { employee_no: no });
          ems = employees.find((e) => e.employee_no.toUpperCase() === no);
        } catch {
          // No EMS answer: the caller says the EMS ID is missing.
          ems = undefined;
        }
      }
      return { person: personByNo.get(no), ems };
    },
    [personByNo, session, getToken],
  );
}
