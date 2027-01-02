import type { Query } from "./configuration";
export type Totals = {
  people: number;
  imported: number;
  households: number;
  family: number;
  org: number;
  seats: number;
  attendance: number;
  education: number;
  fields: number;
  accounts: number;
  donors: number;
};
export type Checkpoint = {
  id: string;
  at: string;
  version: number;
  revision: number;
  kind: "backup" | "before";
  church: string;
};
export type Progress = {
  counts: Totals;
  errors: string[];
  checkpoints: Checkpoint[];
  revision: number;
  last?: { at: string; source: string; before: string; protected: boolean };
};
export type RestoreReview = {
  token: string;
  then: Totals;
  now: Totals;
  protected: boolean;
  errors: string[];
};
export interface RecoveryPort {
  inspect(q: Query): Promise<Progress>;
  backup(q: Query): Promise<Checkpoint>;
  preview(q: Query, id: string): Promise<RestoreReview>;
  cancel(q: Query, token: string): Promise<void>;
  restore(
    q: Query,
    token: string,
  ): Promise<{ version: number; before: string }>;
}
