import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { pathForView, viewFromPath } from '../routes/config';
import { usePersistentState } from '../hooks/usePersistentState';
import { 
  NavView, 
  UserRole, 
  ProcessType, 
  TeamType, 
  RequisitionItem, 
  RequisitionStatus,
  UserProfile,
  DemandReasonConfig,
  TeamConfig,
  LecReviewerConfig,
  PolicySettings,
  PersonnelMember,
  EmNoRecord
} from '../types';
import { offlineRequisitions } from '../data/offlineRequisitions';
import { ReviewPayload, applyReview, isOpenForReview, pickReviewer } from '../utils/review';
import { resolveCurrentTeam, scopeMode } from '../utils/currentScope';
import type { ReviewAction } from '../types/requisition';
import { closeAsQuoted, isQuoteOnly, linkedTo, quoteCloseBlock, type PurposeStep } from '../utils/requisitionPurpose';
import { applyLeaderSession, type LeaderSession, type SessionResult } from '../utils/leaderReview';
import { lookupQCode } from '../data/nexacroItems';
import { useAuth } from './AuthContext';
import { ApiError } from '../services/procurementApi';
import { listAllRequisitions, requisitionApi } from '../services/requisitionApi';
import { RequisitionSync, errorText } from '../services/requisitionSync';
import { useEmNoRecords } from '../hooks/useEmNoRecords';
import { usePersonnelStore } from '../hooks/usePersonnelStore';
import { useProcurementSettings } from '../hooks/useProcurementSettings';
import { useCurrentPersona, type ActingRequestor } from '../hooks/useCurrentPersona';
import { useBatchActions } from '../hooks/useBatchActions';
import { useStableActions } from '../hooks/useStableActions';

/** What the screens read: changes when the data changes. */
interface ProcurementData {
  activeView: NavView;
  currentRole: UserRole;
  /** The requestor an admin tests as (registers for); null: none. */
  actingAs: ActingRequestor | null;
  currentProcess: ProcessType;
  currentTeam: TeamType;
  currentUser: UserProfile;
  isSidebarCollapsed: boolean;
  requisitions: RequisitionItem[];
  /** Last error reading the requisitions from procurement-api (signed in), else null. */
  requisitionsError: string | null;
  /** Lead of a part: show the requisitions of the whole team (server mode). */
  leadWide: boolean;
  personnelList: PersonnelMember[];
  /**
   * 'server': the list comes from procurement-api and changes are saved there (they reject
   * with an ApiError when the server refuses). 'local': nobody is on the server yet, the list
   * is the one kept in this browser.
   */
  personnelSource: 'server' | 'local';
  /** Last error reading the list from procurement-api (null when fine). */
  personnelError: string | null;
  emNoList: EmNoRecord[];
  demandReasons: DemandReasonConfig[];
  teamsList: TeamConfig[];
  lecReviewers: LecReviewerConfig[];
  activeLecReviewerId: string;
  policySettings: PolicySettings;
}

/** What the screens call: one object for the whole session (useStableActions). */
interface ProcurementActions {
  setActiveView: (view: NavView) => void;
  setCurrentRole: (role: UserRole) => void;
  actAsRequestor: (person: ActingRequestor | null) => void;
  setCurrentProcess: (process: ProcessType) => void;
  setCurrentTeam: (team: TeamType) => void;
  setCurrentUser: React.Dispatch<React.SetStateAction<UserProfile>>;
  setIsSidebarCollapsed: React.Dispatch<React.SetStateAction<boolean>>;
  /** Read the requisitions from procurement-api again (signed in only). */
  reloadRequisitions: () => Promise<void>;
  setLeadWide: (wide: boolean) => void;
  addRequisition: (item: Omit<RequisitionItem, 'id' | 'createdAt'>) => string;
  updateStatus: (
    id: string, 
    status: RequisitionStatus, 
    note?: string, 
    reviewer?: string,
    approvedQty?: number,
    strategy?: 'PURCHASE_NEW' | 'WH_TRANSFER' | 'WORKSHOP_REPAIR' | 'CI_SUBSTITUTE',
    costSaving?: number
  ) => string | null;
  addFeedback: (
    requisitionId: string, 
    author: string, 
    role: 'REQUESTOR' | 'REVIEWER' | 'ADMIN', 
    message: string, 
    actionTaken?: 'REQUEST_INFO' | 'PROVIDE_INFO' | 'APPROVE' | 'REJECT',
    employeeId?: string
  ) => string | null;
  /**
   * One review step between requestor and LEC (utils/review.ts). Returns an
   * error message when the step is not allowed, otherwise null.
   */
  reviewRequisition: (id: string, action: ReviewAction, payload?: ReviewPayload, validate?: (req: RequisitionItem) => string[]) => string | null;
  /** Record a leader review meeting for the given requisitions (all or nothing, utils/leaderReview.ts). */
  recordLeaderSession: (ids: string[], session: LeaderSession) => SessionResult;
  deleteRequisition: (id: string) => void;
  /** Merge fields into one requisition (usage plan, ETA/ETD, EMS references). */
  updateRequisition: (id: string, patch: Partial<RequisitionItem>) => void;
  /** Read the list from procurement-api again (after an EMS load, a role change...). */
  reloadPersonnel: () => Promise<void>;
  addPersonnel: (member: Omit<PersonnelMember, 'id'>) => Promise<void>;
  updatePersonnel: (id: string, member: Partial<PersonnelMember>) => Promise<void>;
  deletePersonnel: (id: string) => Promise<void>;
  importPersonnelFromExcel: (members: Omit<PersonnelMember, 'id'>[]) => Promise<void>;
  /** Save the browser's list to procurement-api (people already there are kept). */
  uploadLocalPersonnel: () => Promise<{ created: number; skipped: number }>;
  addEmNo: (record: Omit<EmNoRecord, 'id'>) => void;
  updateEmNo: (id: string, record: Partial<EmNoRecord>) => void;
  deleteEmNo: (id: string) => void;
  importEmNoRecords: (records: Omit<EmNoRecord, 'id'>[]) => void;
  /** The whole list at once (loaded from procurement-api). */
  replaceEmNoList: (records: EmNoRecord[]) => void;
  batchAssignReviewer: (reqIds: string[], reviewerName: string, reviewerId: string) => void;
  batchSystemRequest: (reqIds: string[]) => void;
  batchSendEmail: (reqIds: string[], subject?: string) => void;
  batchAddToMonthlyAppraisal: (reqIds: string[], month: string) => void;
  batchUpdateStatus: (reqIds: string[], status: RequisitionStatus, note: string) => { done: number; errors: string[] };
  updateDemandReasons: (reasons: DemandReasonConfig[]) => void;
  updateTeamsList: (teams: TeamConfig[]) => void;
  updateLecReviewers: (reviewers: LecReviewerConfig[]) => void;
  setActiveLecReviewerId: (id: string) => void;
  updatePolicySettings: (settings: Partial<PolicySettings>) => void;
  resetToDefaultSettings: () => void;
}

type ProcurementContextType = ProcurementData & ProcurementActions;

const ProcurementDataContext = createContext<ProcurementData | undefined>(undefined);
const ProcurementActionsContext = createContext<ProcurementActions | undefined>(undefined);

export const ProcurementProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { session, getToken } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const activeView = viewFromPath(location.pathname);
  const [currentProcess, setCurrentProcessState] = usePersistentState<ProcessType>('ops_procurement_current_process', '', { raw: true });
  const [currentTeam, setCurrentTeamState] = usePersistentState<TeamType>('ops_procurement_current_team', '', { raw: true });
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(false);
  const [requisitions, setRequisitions] = useState<RequisitionItem[]>(() => offlineRequisitions());

  // Settings: reasons, teams, LEC reviewers, the active reviewer and the policy.
  const {
    demandReasons, updateDemandReasons, teamsList, updateTeamsList, lecReviewers, updateLecReviewers,
    activeLecReviewerId, setActiveLecReviewerId, policySettings, updatePolicySettings, resetToDefaultSettings,
  } = useProcurementSettings();

  const currentTeamName = teamsList.find((tm) => tm.id === currentTeam)?.name ?? '';
  const currentTeamInfo = useMemo(() => ({ id: currentTeam, name: currentTeamName }), [currentTeam, currentTeamName]);
  const { currentRole, setCurrentRole, currentUser, setCurrentUser, actingAs, actAsRequestor } = useCurrentPersona(session, lecReviewers, activeLecReviewerId, currentTeamInfo);

  // The current team is always one Settings has (a stored id may be gone after an org change) or,
  // for an admin, "all teams"; signed in as a non-admin it is the user's own position team.
  // Testing as a requestor, the position is theirs.
  const positionTeam = actingAs?.team || session?.position?.team_id;
  const mode = scopeMode(session?.role, currentRole);
  useEffect(() => {
    const next = resolveCurrentTeam(teamsList, currentTeam, positionTeam, mode);
    if (next !== currentTeam) setCurrentTeamState(next as TeamType);
  }, [teamsList, currentTeam, positionTeam, mode, setCurrentTeamState]);

  const setActiveView = useCallback((view: NavView) => {
    navigate(pathForView(view));
  }, [navigate]);

  const setCurrentProcess = useCallback((proc: ProcessType) => {
    setCurrentProcessState(proc);
  }, [setCurrentProcessState]);

  const setCurrentTeam = useCallback((team: TeamType) => {
    setCurrentTeamState(team);
  }, [setCurrentTeamState]);

  const lastReqSeqRef = useRef(0);

  // Latest requisitions for synchronous checks (state updates are async).
  const requisitionsRef = useRef(requisitions);
  requisitionsRef.current = requisitions;

  const addRequisition = (item: Omit<RequisitionItem, 'id' | 'createdAt'>): string => {
    // Batch callers invoke this several times before React re-renders, so the
    // `requisitions` closure is stale; track issued numbers in a ref instead.
    const seq = Math.max(lastReqSeqRef.current, requisitions.length) + 1;
    lastReqSeqRef.current = seq;
    const newId = `req-${Date.now()}-${seq}`;
    const newCode = `REQ-2026-${String(seq).padStart(3, '0')}`;
    const nowIso = new Date().toISOString();

    const newItem: RequisitionItem = {
      ...item,
      id: newId,
      code: item.code.startsWith('REQ-') ? item.code : newCode,
      itemCode: item.itemCode || (item.code.startsWith('REQ-') ? undefined : item.code),
      createdAt: nowIso,
      requestorEmployeeId: item.requestorEmployeeId || currentUser.employeeId,
      requestorName: item.requestorName || currentUser.name,
      requestedBy: item.requestedBy || `${currentUser.employeeId} (${currentUser.name})`,
      department: item.department || currentUser.teamLabel || teamsList.find((tm) => tm.id === currentTeam)?.name || '',
      processStep: item.processStep || currentProcess,
      revision: 1,
      ...autoAssign(item),
      feedbacks: item.feedbacks || [
        {
          id: `fb-init-${Date.now()}`,
          author: currentUser.name,
          employeeId: currentUser.employeeId,
          role: 'REQUESTOR',
          message: `Requisition registered by ${currentUser.employeeId} (${currentUser.name}) for ${item.title}. Submitted for LEC reviewer inspection.${item.urgent ? ' Urgent.' : ' For the monthly appraisal.'}`,
          timestamp: nowIso,
          actionTaken: 'PROVIDE_INFO'
        }
      ]
    };
    const quote = item.fromQuoteRequisitionId ? requisitionsRef.current.find((r) => r.code === item.fromQuoteRequisitionId) : undefined;
    const added = quote ? linkedTo(newItem, quote.code, purposeStep(newItem)) : newItem;
    requisitionsRef.current = [added, ...requisitionsRef.current];
    setRequisitions((prev) => [added, ...prev]);
    if (quote) {
      const linked = linkedTo(quote, added.code, purposeStep(quote));
      requisitionsRef.current = requisitionsRef.current.map((r) => (r.id === quote.id ? linked : r));
      setRequisitions((prev) => prev.map((r) => (r.id === quote.id ? linked : r)));
    }
    return added.code;
  };

  /** The signed-in user as the author of a quote-only step on `req`. */
  const purposeStep = (req: RequisitionItem): PurposeStep => ({
    by: currentUser.name,
    byEmployeeId: currentUser.employeeId,
    role: req.requestorEmployeeId === currentUser.employeeId ? 'REQUESTOR' : currentRole === 'ADMIN' ? 'ADMIN' : 'REVIEWER',
    at: new Date().toISOString(),
  });

  // Reviewer load for auto-assignment; a ref so several requisitions created in one batch spread out.
  const assignedLoadRef = useRef<Map<string, number> | null>(null);
  function autoAssign(item: Omit<RequisitionItem, 'id' | 'createdAt'>): Partial<RequisitionItem> {
    if (item.assignedReviewerEmployeeId) return {};
    if (!assignedLoadRef.current) {
      const load = new Map<string, number>();
      requisitions.filter((r) => isOpenForReview(r.status) && r.assignedReviewerEmployeeId).forEach((r) => load.set(r.assignedReviewerEmployeeId!, (load.get(r.assignedReviewerEmployeeId!) ?? 0) + 1));
      assignedLoadRef.current = load;
      setTimeout(() => (assignedLoadRef.current = null), 0);
    }
    const pick = pickReviewer(item.processStep || currentProcess, lecReviewers, assignedLoadRef.current);
    if (!pick) return {};
    assignedLoadRef.current.set(pick.employeeId, (assignedLoadRef.current.get(pick.employeeId) ?? 0) + 1);
    return { assignedReviewer: pick.name, assignedReviewerEmployeeId: pick.employeeId };
  }


  const actor = () => ({ employeeId: currentUser.employeeId, name: currentUser.name, role: currentRole });

  const reviewRequisition = (
    id: string,
    action: ReviewAction,
    payload: ReviewPayload = {},
    validate?: (req: RequisitionItem) => string[],
  ): string | null => {
    const current = requisitionsRef.current.find((r) => r.id === id);
    if (!current) return 'Requisition not found';
    const env = { now: new Date(), reviewers: lecReviewers, validate, lookup: lookupQCode };
    const who = actor();
    const result = applyReview(current, action, payload, who, env);
    if (!result.ok) return result.error;
    requisitionsRef.current = requisitionsRef.current.map((r) => (r.id === id ? result.req : r));
    // Re-apply on the latest state so changes made just before (e.g. ETA saved, then a comment) are kept.
    setRequisitions((prev) =>
      prev.map((r) => {
        if (r.id !== id) return r;
        const again = applyReview(r, action, payload, who, env);
        return again.ok ? again.req : r;
      }),
    );
    return null;
  };

  const recordLeaderSession = (ids: string[], session: LeaderSession): SessionResult => {
    const env = { now: new Date(), reviewers: lecReviewers };
    const result = applyLeaderSession(requisitionsRef.current, ids, session, actor(), env);
    if (!result.ok) return result;
    const byId = new Map(result.reqs.filter((r) => ids.includes(r.id)).map((r) => [r.id, r]));
    requisitionsRef.current = result.reqs;
    setRequisitions((prev) => prev.map((r) => byId.get(r.id) ?? r));
    return result;
  };

  /** Older screens set a status directly; route it through the review rules. */
  const updateStatus = (
    id: string,
    status: RequisitionStatus,
    note?: string,
    _reviewer?: string,
    approvedQty?: number,
    strategy?: 'PURCHASE_NEW' | 'WH_TRANSFER' | 'WORKSHOP_REPAIR' | 'CI_SUBSTITUTE',
    costSaving?: number
  ): string | null => {
    void _reviewer;
    if (status === 'APPROVED') return reviewRequisition(id, 'APPROVE', { note, approvedQty, strategy, costSaving });
    if (status === 'REJECTED') return reviewRequisition(id, 'REJECT', { note });
    if (status === 'FEEDBACK_PENDING') return reviewRequisition(id, 'REQUEST_INFO', { note, fields: [] });
    if (status === 'UNDER_REVIEW') return reviewRequisition(id, 'START_REVIEW', { note });
    if (status === 'WITHDRAWN') return reviewRequisition(id, 'WITHDRAW', { note });
    // Purchasing states after approval (ORDERED, FULFILLED) are not review decisions.
    const current = requisitionsRef.current.find((r) => r.id === id);
    if (!current) return 'Requisition not found';
    if (status === 'QUOTED') return closeQuoted(current);
    if (isQuoteOnly(current)) return `${current.code} is a quote-only requisition: it is never ordered`;
    if (current.status !== 'APPROVED' && current.status !== 'ORDERED') return `${current.code} must be approved first`;
    setRequisitions((prev) => prev.map((r) => (r.id === id ? { ...r, status } : r)));
    return null;
  };

  const closeQuoted = (current: RequisitionItem): string | null => {
    const block = quoteCloseBlock(current);
    if (block) return block === 'noPrice' ? `${current.code}: the price is not known yet` : `${current.code} cannot be closed as quoted`;
    if (currentRole !== 'LEC' && currentRole !== 'ADMIN') return 'Only LEC closes a requisition as quoted';
    const closed = closeAsQuoted(current, purposeStep(current));
    requisitionsRef.current = requisitionsRef.current.map((r) => (r.id === current.id ? closed : r));
    setRequisitions((prev) => prev.map((r) => (r.id === current.id ? closed : r)));
    return null;
  };

  /**
   * Conversation entry. A requestor's answer while LEC waits resubmits the
   * requisition; any other message is a plain comment and never changes the status.
   */
  const addFeedback = (
    requisitionId: string,
    _author: string,
    _role: 'REQUESTOR' | 'REVIEWER' | 'ADMIN',
    message: string,
    actionTaken?: 'REQUEST_INFO' | 'PROVIDE_INFO' | 'APPROVE' | 'REJECT',
    _employeeId?: string
  ): string | null => {
    void _author;
    void _role;
    void _employeeId;
    const current = requisitionsRef.current.find((r) => r.id === requisitionId);
    if (!current) return 'Requisition not found';
    if (actionTaken === 'REQUEST_INFO') return reviewRequisition(requisitionId, 'REQUEST_INFO', { note: message, fields: [] });
    if (actionTaken === 'APPROVE') return reviewRequisition(requisitionId, 'APPROVE', { note: message });
    if (actionTaken === 'REJECT') return reviewRequisition(requisitionId, 'REJECT', { note: message });
    if (actionTaken === 'PROVIDE_INFO' && current.status === 'FEEDBACK_PENDING' && current.requestorEmployeeId === currentUser.employeeId) {
      return reviewRequisition(requisitionId, 'RESUBMIT', { note: message });
    }
    return reviewRequisition(requisitionId, 'COMMENT', { note: message });
  };

  const deleteRequisition = useCallback((id: string) => {
    setRequisitions((prev) => prev.filter((r) => r.id !== id));
  }, []);

  const updateRequisition = useCallback((id: string, patch: Partial<RequisitionItem>) => {
    requisitionsRef.current = requisitionsRef.current.map((r) => (r.id === id ? { ...r, ...patch } : r));
    setRequisitions((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  }, []);

  const signedInAs = session?.user.employee_number ?? null;
  // 6. People (engineers, LEC reviewers, leaders): procurement-api once it has them, else the browser's list.
  const {
    personnelList, personnelSource, personnelError, reloadPersonnel, addPersonnel, updatePersonnel,
    deletePersonnel, importPersonnelFromExcel, uploadLocalPersonnel,
  } = usePersonnelStore(getToken, signedInAs);

  // Requisitions are kept by procurement-api: read once signed in; every change made on the
  // screens is then saved there (services/requisitionSync.ts, step 4 of
  // docs/sso-simulation-and-api-data-plan.md). Signed out (tests, no API) they stay in memory.
  const [requisitionsError, setRequisitionsError] = useState<string | null>(null);
  const [requisitionsOnServer, setRequisitionsOnServer] = useState(false);
  const reloadRef = useRef<() => Promise<void>>(async () => {});
  const syncRef = useRef<RequisitionSync | null>(null);
  if (!syncRef.current) {
    const token = () => {
      const t = getToken();
      if (!t) throw new ApiError(401, 'SESSION_INVALID', 'Not signed in to procurement-api.');
      return t;
    };
    syncRef.current = new RequisitionSync(
      {
        create: (items) => requisitionApi.create(token(), items),
        save: (id, version, req, events) => requisitionApi.save(token(), id, version, req, events),
      },
      {
        onSaved: (sent, saved) => {
          requisitionsRef.current = requisitionsRef.current.map((r) => (r === sent ? saved : r));
          setRequisitions((prev) => prev.map((r) => (r === sent ? saved : r)));
        },
        onError: (req, err) => {
          // Show what the server keeps, then say why the change was not saved.
          const text = errorText(req, err);
          void reloadRef.current().then(() => setRequisitionsError(text));
        },
      },
    );
  }
  const [leadWide, setLeadWide] = usePersistentState<boolean>('ops_procurement_lead_wide', false);
  const leadWideRef = useRef(leadWide);
  const reloadRequisitions = useCallback(async () => {
    const token = getToken();
    if (!token) return;
    try {
      const rows = await listAllRequisitions(token, { wide: leadWideRef.current });
      syncRef.current!.reset(rows);
      const list = rows.map((r) => r.requisition);
      requisitionsRef.current = list;
      setRequisitions(list);
      setRequisitionsOnServer(true);
      setRequisitionsError(null);
    } catch (err) {
      setRequisitionsError(err instanceof ApiError ? err.detail : String(err));
    }
  }, [getToken]);
  reloadRef.current = reloadRequisitions;
  useEffect(() => {
    if (leadWideRef.current === leadWide) return;
    leadWideRef.current = leadWide;
    if (signedInAs) void reloadRequisitions();
  }, [leadWide]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (requisitionsOnServer) syncRef.current!.push(requisitions);
  }, [requisitions, requisitionsOnServer]);
  useEffect(() => {
    if (signedInAs) void reloadRequisitions();
  }, [signedInAs, reloadRequisitions]);

  // 6b. Equipment & EM No master records
  const { emNoList, addEmNo, updateEmNo, replaceEmNoList, deleteEmNo, importEmNoRecords } = useEmNoRecords();

  // 7. LEC batch actions on requisitions
  const batch = useBatchActions(setRequisitions, currentUser, updateStatus);

  const data = useMemo<ProcurementData>(() => ({
    activeView, currentRole, currentProcess, currentTeam, currentUser, isSidebarCollapsed,
    requisitions, requisitionsError, leadWide, personnelList, personnelSource, personnelError,
    emNoList, demandReasons, teamsList, lecReviewers, activeLecReviewerId, policySettings, actingAs,
  }), [
    activeView, currentRole, currentProcess, currentTeam, currentUser, isSidebarCollapsed,
    requisitions, requisitionsError, leadWide, personnelList, personnelSource, personnelError,
    emNoList, demandReasons, teamsList, lecReviewers, activeLecReviewerId, policySettings, actingAs,
  ]);

  const actions = useStableActions<ProcurementActions>({
    setActiveView, setCurrentRole, actAsRequestor, setCurrentProcess, setCurrentTeam, setCurrentUser,
    setIsSidebarCollapsed, reloadRequisitions, setLeadWide, addRequisition, updateStatus,
    addFeedback, reviewRequisition, recordLeaderSession, deleteRequisition, updateRequisition,
    reloadPersonnel, addPersonnel, updatePersonnel, deletePersonnel, importPersonnelFromExcel,
    uploadLocalPersonnel, addEmNo, updateEmNo, deleteEmNo, importEmNoRecords, replaceEmNoList,
    updateDemandReasons, updateTeamsList, updateLecReviewers, setActiveLecReviewerId,
    updatePolicySettings, resetToDefaultSettings,
    ...batch,
  });

  return (
    <ProcurementDataContext.Provider value={data}>
      <ProcurementActionsContext.Provider value={actions}>{children}</ProcurementActionsContext.Provider>
    </ProcurementDataContext.Provider>
  );
};

/** The data only: for components that must not re-render on every action call. */
export function useProcurementData(): ProcurementData {
  const data = useContext(ProcurementDataContext);
  if (!data) throw new Error('useProcurementData must be used within a ProcurementProvider');
  return data;
}

/** The actions only: the same object for the whole session, so it never re-renders the caller. */
export function useProcurementActions(): ProcurementActions {
  const actions = useContext(ProcurementActionsContext);
  if (!actions) throw new Error('useProcurementActions must be used within a ProcurementProvider');
  return actions;
}

/** Data and actions together, as the screens have always read them. */
export const useProcurement = (): ProcurementContextType => {
  const data = useContext(ProcurementDataContext);
  const actions = useContext(ProcurementActionsContext);
  if (!data || !actions) throw new Error('useProcurement must be used within a ProcurementProvider');
  return useMemo(() => ({ ...data, ...actions }), [
    data, actions
  ]);
};
