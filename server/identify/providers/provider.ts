import type { TraceStep, VisitorProfile } from '../../types.ts';

/** What an IP lookup provider answers. */
export interface ProviderResult {
  profile: VisitorProfile | null;
  status: TraceStep['status'];
  note?: string;
}

/** An IP lookup provider: the visitor's IP → who they are, within the time the signal allows. */
export type IpProvider = (ip: string, signal: AbortSignal) => Promise<ProviderResult>;
