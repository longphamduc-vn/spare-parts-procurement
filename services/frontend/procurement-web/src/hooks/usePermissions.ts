import { useAuth } from '../context/AuthContext';
import { useProcurement } from '../context/ProcurementContext';
import { Permissions, permissionsFor, readOnly } from '../utils/permissions';

/**
 * What the current user may do. Signed in, the permissions the API listed in the session;
 * offline, the table copy for the role. An ADMIN viewing the app as another role only reads.
 */
export function usePermissions(): Permissions {
  const { currentRole } = useProcurement();
  const { session } = useAuth();
  if (!session) return permissionsFor(currentRole);
  if (session.role !== currentRole) return readOnly(permissionsFor(currentRole));
  return permissionsFor(currentRole, session.permissions);
}
