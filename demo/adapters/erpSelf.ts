import type { Statement } from "../../src/identity";
// H-04E session.memberId -> confirmed donor -> year. Only synthetic references live here.
type Ref = { churchId: string; memberId: number; donor: string };
type Input = Ref & { year: number; withdraw: boolean; withdrawn: boolean };
export type Bridge = (input: Input) => Promise<unknown>;
const donors = [
  { ref: "D3", member: 3, kind: "person", confirmed: true },
  { ref: "D1", member: 1, kind: "person", confirmed: true },
  { ref: "D1B", member: 1, kind: "person", confirmed: true },
  { ref: "D2", member: 2, kind: "person", confirmed: true },
  { ref: "PENDING", member: 1, kind: "person", confirmed: false },
  ...["visitor", "corporation", "group", "payer"].map((kind) => ({
    ref: kind,
    kind,
    member: 0,
    confirmed: true,
  })),
];
export function confirmed(ref: string, member: number) {
  return donors.some(
    (d) =>
      d.ref === ref &&
      d.confirmed &&
      d.kind === "person" &&
      d.member === member,
  );
}
export const syntheticERP: Bridge = async ({
  churchId,
  memberId,
  donor,
  year,
  withdraw,
  withdrawn,
}) => {
  if (!confirmed(donor, memberId) || ![2024, 2025].includes(year))
    return { status: "unsupported" };
  if (withdraw && (withdrawn || year !== 2025)) return { status: "conflict" };
  return {
    status: "ok",
    churchId,
    memberId,
    donor,
    year,
    total: year === 2025 ? 300000 : 100000,
    application:
      year === 2024 ? "none" : withdraw || withdrawn ? "withdrawn" : "applied",
    receipt: year === 2024 ? "issued" : "pending",
  };
};
export async function checkedStatement(
  bridge: Bridge,
  input: Input,
): Promise<Statement> {
  const r = (await bridge({ ...input })) as Partial<
    Statement & Ref & { status: string }
  > | null;
  if (
    r?.status !== "ok" ||
    r.churchId !== input.churchId ||
    r.memberId !== input.memberId ||
    r.donor !== input.donor ||
    r.year !== input.year ||
    typeof r.total !== "number" ||
    !Number.isSafeInteger(r.total) ||
    r.total < 0 ||
    !r.receipt ||
    !["pending", "issued", "none"].includes(r.receipt) ||
    !r.application ||
    !["applied", "withdrawn", "none"].includes(r.application) ||
    ((input.withdraw || input.withdrawn) && r.application !== "withdrawn")
  )
    throw Error("ERP 응답 확인 필요");
  return {
    year: r.year,
    total: r.total,
    receipt: r.receipt,
    application: r.application,
  };
}
