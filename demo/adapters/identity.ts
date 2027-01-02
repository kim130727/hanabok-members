import type {
  Role,
  Query,
  Settings,
  Grant,
  Feature,
} from "../../src/configuration";
import type {
  Link,
  Trail,
  Assignment,
  Extra,
  IdentityPort,
} from "../../src/identity";
import type { Person } from "./migration";
import { checkedStatement, confirmed, type Bridge } from "./erpSelf";
type Duty = Assignment & { revoked?: boolean };
export type IdentityData = {
  links: Link[];
  duties: Duty[];
  audit: Trail[];
  fields: Extra[];
  values: { key: string; member: number; value: string }[];
  withdrawn: string[];
};
export function initial(): IdentityData {
  return {
    links: [{ account: "U0", state: "linked", member: 2 }],
    duties: [],
    audit: [],
    fields: [],
    values: [],
    withdrawn: [],
  };
}
export function provider(role: Role, fixture: string) {
  if (role !== "member") return { verified: true, account: "" };
  check(["U0", "U1", "U2", "unverified"].includes(fixture));
  return { verified: fixture !== "unverified", account: fixture };
}
type Principal = ReturnType<typeof provider>;
function check(ok: unknown, why = "연결 또는 권한 확인 필요"): asserts ok {
  if (!ok) throw Error(why);
}
const text = (v: string) =>
  typeof v === "string" && !!v.trim() && v.length <= 100;
const date = (v: string) =>
  typeof v === "string" &&
  /^\d{4}-\d\d-\d\d$/.test(v) &&
  Number.isFinite(Date.parse(v)) &&
  new Date(v).toISOString().slice(0, 10) === v;
const org = (g: Grant, organization: string) =>
  g.scope === "all" ||
  (g.scope === "assigned" && g.organization === organization);
const covered = (s: Settings, d: Assignment) => {
  const a = s.grants.admin;
  return (
    a.scope === "all" &&
    a.edit &&
    org(a, d.organization) &&
    (!d.download || a.export) &&
    d.tasks.every((k) => s.modules[k] === "enabled" && a.allowed.includes(k))
  );
};
export function effective(
  s: Settings,
  data: IdentityData,
  role: Role,
  actor: string,
  user: Principal,
  today: string,
): Grant {
  const g = structuredClone(s.grants[role]);
  const deny = () => ({
    ...g,
    allowed: [],
    scope: "none" as const,
    create: false,
    edit: false,
    export: false,
  });
  if (
    !user.verified ||
    (role === "member" &&
      !data.links.some(
        (l) => l.account === user.account && l.state === "linked",
      ))
  )
    return deny();
  const d = data.duties.find((x) => x.target === actor);
  if (!d) return g;
  if (d.revoked || d.from > today || d.until <= today || !covered(s, d))
    return deny();
  if (role === "none")
    return {
      scope: "assigned",
      organization: d.organization,
      allowed: d.tasks,
      edit: false,
      create: false,
      export: d.download,
      hidden: [
        "member_no",
        "phone",
        "email",
        "position",
        ...s.grants.admin.hidden,
      ],
    };
  if (g.scope !== "assigned" || g.organization !== d.organization)
    return deny();
  return { ...g, allowed: g.allowed.filter((k) => d.tasks.includes(k)) };
}
export const supports = (f: Extra, v: string) =>
  typeof v === "string" &&
  v.length <= 100 &&
  (v.trim()
    ? f.type === "number"
      ? /^[+-]?\d+(?:\.\d+)?$/.test(v) && Number.isFinite(Number(v))
      : f.type === "date"
        ? date(v)
        : f.type === "choice"
          ? f.options.includes(v)
          : true
    : f.mode !== "required");
export function identityPort({
  read,
  settings,
  commit,
  authorize,
  scope,
  role,
  actor,
  user,
  bridge,
  delay,
  organization,
}: {
  read: () => IdentityData;
  settings: () => Settings;
  commit: (state: IdentityData) => void;
  authorize: (q: Query) => Grant;
  scope: (g: Grant) => Person[];
  role: Role;
  actor: string;
  user: Principal;
  bridge: Bridge;
  delay: () => Promise<void>;
  organization: (id: string) => boolean;
}): IdentityPort {
  function access(q: Query) {
    const s = settings();
    check(
      q.churchId === s.churchId &&
        q.feature === "directory" &&
        !q.archive &&
        q.version === s.version &&
        q.person === undefined &&
        q.id === undefined,
      "409 세션 또는 설정 재확인",
    );
    const g = authorize(q);
    const enabled = g.allowed.includes("directory"),
      manage = role === "admin" && enabled && g.scope === "all" && g.edit;
    const finance = role === "finance" && g.scope === "all";
    const aggregate =
      enabled && g.scope === "all" && (role === "clerk" || role === "admin");
    const state = read();
    const self =
      user.verified && user.account
        ? (state.links.find((l) => l.account === user.account) ?? {
            account: user.account,
            state: "unlinked" as const,
          })
        : undefined;
    const fields = state.fields.filter(
      (f) => enabled && f.mode !== "hidden" && f.readers.includes(role),
    );
    const editable = fields
      .filter(
        (f) => g.edit && f.mode !== "readonly" && f.writers.includes(role),
      )
      .map((f) => f.key);
    return { manage, finance, aggregate, fields, editable, g, state, self };
  }
  const stamp = () => ({
    at: new Date().toISOString(),
    by: user.account || actor,
  });
  return {
    async view(q) {
      const { manage, finance, aggregate, g, fields, editable, state, self } =
        access(q);
      return structuredClone({
        verified: user.verified,
        self,
        review: manage,
        manage,
        finance,
        queue: manage
          ? state.links
          : finance
            ? state.links.filter((l) => l.state === "linked")
            : [],
        assignments: manage ? state.duties.filter((d) => !d.revoked) : [],
        audit: manage
          ? state.audit
          : finance
            ? state.audit.filter((t) => ["bind", "detach"].includes(t.action))
            : [],
        fields: manage
          ? state.fields
          : fields.map((f) => ({ ...f, readers: [], writers: [] })),
        editable,
        aggregate,
        download: aggregate && g.export,
      });
    },
    async change(q, c, reason) {
      const { manage, finance, g, editable, state } = access(q);
      check(user.verified && text(reason), "인증과 사유 확인");
      const next = structuredClone(state);
      const who = "account" in c ? c.account : user.account;
      const link = next.links.find((l) => l.account === who);
      const event: Trail = {
        ...stamp(),
        reason: reason.trim(),
        action: c.action,
        subject: who,
      };
      if (who && link) event.before = structuredClone(link);
      switch (c.action) {
        case "request":
          check(
            role === "member" &&
              user.account === who &&
              (!link || ["unlinked", "rejected"].includes(link.state)),
          );
          if (link) link.state = "requested";
          else next.links.push({ account: who, state: "requested" });
          break;
        case "approve":
        case "correct":
          check(
            manage &&
              link &&
              link.state === (c.action === "approve" ? "requested" : "linked"),
          );
          check(
            scope(g).some((p) => p.id === c.member) &&
              !next.links.some((l) => l.member === c.member),
            "교인 중복 또는 대상 확인",
          );
          link.state = "linked";
          link.member = c.member;
          delete link.donor;
          break;
        case "reject":
        case "unlink":
          check(
            manage &&
              link &&
              link.state === (c.action === "reject" ? "requested" : "linked"),
          );
          link.state = c.action === "reject" ? "rejected" : "unlinked";
          delete link.member;
          delete link.donor;
          break;
        case "bind":
          check(
            finance &&
              link?.state === "linked" &&
              link.member &&
              confirmed(c.donor, link.member) &&
              !next.links.some((l) => l.donor === c.donor),
          );
          link.donor = c.donor;
          break;
        case "detach":
          check(finance && link?.donor);
          delete link.donor;
          break;
        case "assign": {
          const d = c.assignment;
          check(
            manage &&
              ["N1", "N2", "education", "P1", "P2", "L1"].includes(d.target) &&
              date(d.from) &&
              date(d.until) &&
              d.from < d.until &&
              typeof d.organization === "string" &&
              organization(d.organization) &&
              typeof d.download === "boolean" &&
              (!d.download || ["N1", "N2"].includes(d.target)) &&
              Array.isArray(d.tasks) &&
              d.tasks.includes("directory") &&
              d.tasks.every((k) =>
                (
                  [
                    "directory",
                    "group",
                    "department",
                    "education",
                    "attendance",
                  ] as Feature[]
                ).includes(k),
              ) &&
              covered(settings(), d),
          );
          if (!["N1", "N2"].includes(d.target)) {
            const gr =
              settings().grants[
                d.target === "education"
                  ? "education"
                  : d.target === "L1"
                    ? "leader"
                    : "pastor"
              ];
            check(
              gr.scope === "assigned" &&
                gr.organization === d.organization &&
                d.tasks.every((k) => gr.allowed.includes(k)),
            );
          }
          event.subject = d.target;
          event.assignment = structuredClone(d);
          next.duties = next.duties.filter((x) => x.target !== d.target);
          next.duties.push({ ...structuredClone(d), revoked: false });
          break;
        }
        case "revoke": {
          const d = next.duties.find((d) => d.target === c.target);
          check(manage && d && !d.revoked);
          event.subject = c.target;
          d.revoked = true;
          break;
        }
        case "define": {
          const f = c.field;
          check(
            manage &&
              typeof f.key === "string" &&
              /^[a-z][a-z0-9_]{0,29}$/.test(f.key) &&
              text(f.title) &&
              ["number", "text", "choice", "date"].includes(f.type) &&
              ["optional", "required", "readonly", "hidden"].includes(f.mode) &&
              Array.isArray(f.readers) &&
              Array.isArray(f.writers) &&
              f.readers.every((r) =>
                [
                  "admin",
                  "clerk",
                  "pastor",
                  "leader",
                  "education",
                  "member",
                ].includes(r),
              ) &&
              f.writers.every(
                (r) =>
                  f.readers.includes(r) &&
                  ["admin", "clerk", "pastor"].includes(r),
              ) &&
              (f.mode !== "required" || f.writers.includes("admin")) &&
              Array.isArray(f.options) &&
              (f.type !== "choice" ||
                (f.options.length > 0 &&
                  f.options.every(text) &&
                  new Set(f.options).size === f.options.length)),
          );
          const old = state.fields.find((x) => x.key === f.key);
          check(
            !old ||
              (old.type === f.type &&
                state.values.every(
                  (v) => v.key !== f.key || !v.value || supports(f, v.value),
                )),
          );
          next.fields = [
            ...next.fields.filter((x) => x.key !== f.key),
            structuredClone(f),
          ];
          event.subject = f.key;
          break;
        }
        case "fill": {
          const field = state.fields.find((f) => f.key === c.key);
          check(
            field &&
              editable.includes(c.key) &&
              scope(g).some((p) => p.id === c.member && (p.adult || manage)) &&
              supports(field, c.value),
          );
          next.values = next.values.filter(
            (v) => v.key !== c.key || v.member !== c.member,
          );
          if (c.value.trim())
            next.values.push({
              member: c.member,
              key: c.key,
              value: c.value.trim(),
            });
          event.subject = c.key + "/" + c.member;
          break;
        }
        default:
          throw Error("미지원 작업");
      }
      if (who)
        event.after = structuredClone(
          next.links.find((l) => l.account === who),
        );
      next.audit.push(event);
      commit(next);
      return { version: q.version + 1 };
    },
    async values(q, key, action, match = "") {
      const { state, g, fields, aggregate } = access(q);
      check(
        fields.some((f) => f.key === key) &&
          (action === "search" ||
            (aggregate &&
              (action === "count" || (action === "export" && g.export)))),
      );
      const visible = new Set(
        scope(g)
          .filter((p) => p.adult || role === "admin")
          .map((p) => p.id),
      );
      const rows = state.values
        .filter(
          (v) =>
            v.key === key && visible.has(v.member) && v.value.includes(match),
        )
        .map(({ member, value }) => ({ member, value }));
      return { rows: action === "count" ? [] : rows, count: rows.length };
    },
    async statement(q, year, withdraw = false) {
      q = { ...q };
      const { self, g, state } = access(q);
      check(
        self?.state === "linked" &&
          self.member &&
          self.donor &&
          g.allowed.includes("directory") &&
          scope(g).some((p) => p.id === self.member) &&
          confirmed(self.donor, self.member) &&
          Number.isInteger(year) &&
          typeof withdraw === "boolean",
      );
      const key = [self.donor, year].join("/");
      check(!withdraw || !state.withdrawn.includes(key));
      await delay();
      check(access(q).state === state);
      const reply = await checkedStatement(bridge, {
        churchId: q.churchId,
        memberId: self.member,
        donor: self.donor,
        year,
        withdraw,
        withdrawn: state.withdrawn.includes(key),
      });
      check(access(q).state === state);
      if (withdraw) {
        const next = structuredClone(state);
        next.withdrawn.push(key);
        next.audit.push({
          ...stamp(),
          action: "withdraw",
          subject: key,
          reason: "본인 신청 취소",
        });
        commit(next);
      }
      return reply;
    },
  };
}
