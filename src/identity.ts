import type { Role, Feature, Query } from "./configuration";
export type LinkState = "unlinked" | "requested" | "linked" | "rejected";
export type Link = {
  account: string;
  state: LinkState;
  member?: number;
  donor?: string;
};
export type Assignment = {
  target: string;
  organization: string;
  tasks: Feature[];
  from: string;
  until: string;
  download: boolean;
};
export type Extra = {
  key: string;
  title: string;
  type: "number" | "text" | "choice" | "date";
  options: string[];
  mode: "required" | "optional" | "hidden" | "readonly";
  readers: Role[];
  writers: Role[];
};
export type IdentityCommand =
  | { action: "request" }
  | { action: "approve" | "correct"; account: string; member: number }
  | { action: "reject" | "unlink" | "detach"; account: string }
  | { action: "bind"; account: string; donor: string }
  | { action: "assign"; assignment: Assignment }
  | { action: "revoke"; target: string }
  | { action: "define"; field: Extra }
  | { action: "fill"; key: string; member: number; value: string };
export type Trail = {
  at: string;
  by: string;
  reason: string;
  action: IdentityCommand["action"] | "withdraw";
  subject: string;
  before?: Link;
  after?: Link;
  assignment?: Assignment;
};
export type IdentityView = {
  verified: boolean;
  self?: Link;
  review: boolean;
  finance: boolean;
  manage: boolean;
  queue: Link[];
  assignments: Assignment[];
  audit: Trail[];
  fields: Extra[];
  editable: string[];
  aggregate: boolean;
  download: boolean;
};
export type Statement = {
  year: number;
  total: number;
  application: "applied" | "withdrawn" | "none";
  receipt: "pending" | "issued" | "none";
};
export interface IdentityPort {
  view(q: Query): Promise<IdentityView>;
  change(
    q: Query,
    command: IdentityCommand,
    reason: string,
  ): Promise<{ version: number }>;
  statement(q: Query, year: number, withdraw?: boolean): Promise<Statement>;
  values(
    q: Query,
    key: string,
    action: "search" | "export" | "count",
    match?: string,
  ): Promise<{ count: number; rows: { member: number; value: string }[] }>;
}
