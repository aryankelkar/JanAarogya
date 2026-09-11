/**
 * Global session and ephemeral state store.
 * Aligned with Architecture.md §2, Decisions.md §State Management, and production sync engine.
 */

import { create } from 'zustand';
import { UserRole, LanguageCode } from '../types/domain';

export type SyncState = 'idle' | 'syncing' | 'success' | 'partial_failure' | 'failed' | 'offline';
export type AuthStatus = 'BOOTSTRAPPING' | 'AUTHENTICATED' | 'UNAUTHENTICATED' | 'SIGNING_OUT' | 'AUTH_ERROR';

export interface SyncStats {
  pushed: number;
  pulled: number;
  failed: number;
  conflicts: number;
  remaining: number;
  errorMessage?: string | null;
  timestamp: string;
}

interface SessionStore {
  currentRole: UserRole;
  isAuthenticated: boolean;
  authStatus: AuthStatus;
  sessionEpoch: number;
  userId: string | null;
  userName: string | null;
  facilityId: string | null;
  assignedCatchment: string | null;
  assignedBlock: string | null;
  administrativeScope: string | null;
  activePatientId: string | null;
  language: LanguageCode;
  isOnline: boolean;
  syncState: SyncState;
  pendingSyncCount: number;
  conflictCount: number;
  permanentErrorCount: number;
  lastSyncedAt: string | null;
  syncStatusMessage: string | null;
  lastSyncStats: SyncStats | null;
  staffIdentifier: string | null;
  setRole: (role: UserRole) => void;
  setAuthStatus: (status: AuthStatus) => void;
  incrementSessionEpoch: () => number;
  setAuthenticated: (isAuth: boolean, userId?: string | null) => void;
  setUserProfile: (profile: {
    id: string;
    role: UserRole;
    name: string;
    facilityId?: string;
    assignedCatchment?: string;
    assignedBlock?: string;
    administrativeScope?: string;
    staffIdentifier?: string;
  }) => void;
  setActivePatientId: (patientId: string | null) => void;
  setFacilityId: (facilityId: string | null) => void;
  setLanguage: (lang: LanguageCode) => void;
  setOnlineStatus: (isOnline: boolean) => void;
  setSyncState: (state: SyncState) => void;
  setPendingSyncCount: (count: number) => void;
  setConflictCount: (count: number) => void;
  setPermanentErrorCount: (count: number) => void;
  setLastSyncedAt: (timestamp: string) => void;
  setSyncStatusMessage: (msg: string | null) => void;
  setLastSyncStats: (stats: SyncStats | null) => void;
  resetSession: () => void;
}

export const useSessionStore = create<SessionStore>((set, get) => ({
  currentRole: 'asha',
  isAuthenticated: false,
  authStatus: 'BOOTSTRAPPING',
  sessionEpoch: 1,
  userId: null,
  userName: null,
  facilityId: null,
  assignedCatchment: null,
  assignedBlock: null,
  administrativeScope: null,
  activePatientId: null,
  language: 'en',
  isOnline: true,
  syncState: 'idle',
  pendingSyncCount: 0,
  conflictCount: 0,
  permanentErrorCount: 0,
  lastSyncedAt: null,
  syncStatusMessage: null,
  lastSyncStats: null,
  staffIdentifier: null,
  setRole: (role: UserRole) => set({ currentRole: role }),
  setAuthStatus: (authStatus: AuthStatus) => set({ authStatus }),
  incrementSessionEpoch: () => {
    const nextEpoch = get().sessionEpoch + 1;
    set({ sessionEpoch: nextEpoch });
    return nextEpoch;
  },
  setAuthenticated: (isAuthenticated: boolean, userId: string | null = null) =>
    set((state) => ({
      isAuthenticated,
      authStatus: isAuthenticated ? 'AUTHENTICATED' : 'UNAUTHENTICATED',
      userId,
      userName: isAuthenticated ? state.userName : null,
      facilityId: isAuthenticated ? state.facilityId : null,
      assignedCatchment: isAuthenticated ? state.assignedCatchment : null,
      assignedBlock: isAuthenticated ? state.assignedBlock : null,
      administrativeScope: isAuthenticated ? state.administrativeScope : null,
      activePatientId: isAuthenticated ? state.activePatientId : null,
      staffIdentifier: isAuthenticated ? state.staffIdentifier : null,
    })),
  setUserProfile: (profile) =>
    set((state) => ({
      userId: profile.id,
      currentRole: profile.role,
      userName: profile.name,
      facilityId: profile.facilityId || null,
      assignedCatchment: profile.assignedCatchment || null,
      assignedBlock: profile.assignedBlock || null,
      administrativeScope: profile.administrativeScope || null,
      staffIdentifier: profile.staffIdentifier || state.staffIdentifier || null,
      activePatientId: profile.role === 'patient' ? (state.activePatientId || profile.id) : null,
      isAuthenticated: true,
      authStatus: 'AUTHENTICATED',
    })),
  setActivePatientId: (activePatientId: string | null) => set({ activePatientId }),
  setFacilityId: (facilityId: string | null) => set({ facilityId }),
  setLanguage: (language: LanguageCode) => set({ language }),
  setOnlineStatus: (isOnline: boolean) =>
    set((state) => ({
      isOnline,
      syncState: isOnline ? (state.syncState === 'offline' ? 'idle' : state.syncState) : 'offline',
    })),
  setSyncState: (syncState: SyncState) => set({ syncState }),
  setPendingSyncCount: (pendingSyncCount: number) => set({ pendingSyncCount }),
  setConflictCount: (conflictCount: number) => set({ conflictCount }),
  setPermanentErrorCount: (permanentErrorCount: number) => set({ permanentErrorCount }),
  setLastSyncedAt: (lastSyncedAt: string) => set({ lastSyncedAt }),
  setSyncStatusMessage: (syncStatusMessage: string | null) => set({ syncStatusMessage }),
  setLastSyncStats: (lastSyncStats: SyncStats | null) => set({ lastSyncStats }),
  resetSession: () =>
    set((state) => ({
      sessionEpoch: state.sessionEpoch + 1,
      authStatus: 'UNAUTHENTICATED',
      isAuthenticated: false,
      userId: null,
      userName: null,
      facilityId: null,
      assignedCatchment: null,
      assignedBlock: null,
      administrativeScope: null,
      activePatientId: null,
      staffIdentifier: null,
      syncState: 'idle',
      pendingSyncCount: 0,
      conflictCount: 0,
      permanentErrorCount: 0,
      syncStatusMessage: null,
      lastSyncStats: null,
    })),
}));
