import { createContext, useContext } from "react";
import type { BindingPatch, FlagDetailsPatch, NewFlag } from "../api/client";
import type { AuditLogEntry, Environment, Flag, Role, Service, SignedInUser } from "../types";

// The store's shape and the hook to read it; StoreProvider (store.tsx) fills it.

export interface ToggleResult {
  ok: boolean;
  reason?: string;
}

/** `token` is the new credential, to be shown once. */
export interface CredentialResult extends ToggleResult {
  token?: string;
}

/** What the dashboard can change; with the API (serverActions.ts) or, in demo mode, in the browser (demoActions.ts). */
export interface StoreActions {
  toggleEnvironment: (flagKey: string, environment: Environment) => Promise<ToggleResult>;
  updateBinding: (flagKey: string, serviceId: string, patch: BindingPatch) => Promise<ToggleResult>;
  retireFlag: (flagKey: string) => Promise<ToggleResult>;
  createFlag: (input: NewFlag) => Promise<ToggleResult>;
  updateFlagMeta: (flagKey: string, patch: FlagDetailsPatch) => Promise<ToggleResult>;
  setStaleThreshold: (days: number) => Promise<ToggleResult>;
  registerService: (key: string, name: string) => Promise<CredentialResult>;
  rotateCredential: (serviceId: string, revokePrevious: boolean) => Promise<CredentialResult>;
}

export interface StoreValue extends StoreActions {
  loading: boolean;
  /** The API could not be reached: the data is the built-in demo set and changes stay in this browser. */
  demo: boolean;
  /** The API answered the initial load with an error; nothing is shown. */
  loadError: string | null;
  flags: Flag[];
  services: Service[];
  /** The latest audit entries (all of them in demo mode); refreshed after every change made through the API. */
  auditLog: AuditLogEntry[];
  /** The signed-in user's role, or the role picked in demo mode. */
  role: Role;
  /** Demo mode only: with a signed-in user the role comes from the identity provider. */
  setRole: (role: Role) => void;
  /**
   * Moves the signed-in person's session to another of their organizations (any role may); on success the dashboard
   * starts again there, with their role in it. Refused in demo mode.
   */
  switchOrganization: (organization: string) => Promise<ToggleResult>;
  /** The signed-in user; null in demo mode. */
  user: SignedInUser | null;
  /** Who the dashboard names as the author of a change (the signed-in user, or the demo user of the role). */
  currentUser: string;
  /** Days a release flag stays ON everywhere before it is a removal candidate (Settings; 30 until changed). */
  staleThresholdDays: number;
}

export const StoreContext = createContext<StoreValue | null>(null);

export function useStore(): StoreValue {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error("useStore must be used within StoreProvider");
  return ctx;
}
