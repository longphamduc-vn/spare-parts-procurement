import { useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import { configStore } from '../../services/configStore';

/** Signed in, the shared settings come from procurement-api (services/configStore.ts). */
export const ServerConfigLoader: React.FC = () => {
  const { session, getToken } = useAuth();
  const signedInAs = session?.user.employee_number ?? null;
  useEffect(() => {
    if (signedInAs) void configStore.load(getToken);
    else configStore.deactivate();
  }, [signedInAs, getToken]);
  return null;
};
