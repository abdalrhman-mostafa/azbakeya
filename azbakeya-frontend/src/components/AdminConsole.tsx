"use client";

import { formatDate } from "@/lib/format";
import { useLocale } from "@/lib/i18n/use-locale";
import { t } from "@/lib/i18n/dictionary";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { apiGet, apiMutate } from "@/lib/api";
import { AdminClient, type AdminReport } from "@/components/AdminClient";
import { PlanPanel, type PlanOption, type PlanState } from "@/components/PlanPanel";
import { cx, field, label, pill, pillBase, pillSize } from "@/lib/ui";
import { hrefFor } from "@/lib/i18n/locales";
import { CONDITION_WORD } from "@/lib/i18n/words";
import { listingTitle } from "@/lib/listing-title";

/**
 * The moderation console: what the site looks like from above, who is on it, and the actions an
 * administrator takes on a listing or an account.
 *
 * Every action here is a call to /api/moderation/admin/*, which enforces the Admin policy itself, so
 * hiding a button is a convenience and never the thing that stops an action. The destructive ones
 * (delete a listing, delete an account) open a confirmation that names exactly what is about to
 * happen and asks for a reason, because the console has no undo: the server keeps the row, but
 * nothing in this page can bring it back.
 */

type Stats = {
  users: number; listings: number; activeListings: number; hiddenListings: number;
  soldListings: number; draftListings: number; expiredListings: number; deletedListings: number;
  conversations: number; messages: number; openReports: number;
  newUsers7d: number; newListings7d: number; newMessages7d: number; newReports7d: number;
};

type UserRow = {
  id: string; fullName: string; email: string | null; accountType: string;
  accountStatus: string; createdAt: string; listingCount: number;
};

type ListingRow = {
  id: string; title: string; status: string; priceEgp: number; createdAt: string;
  deleted: boolean; authorText: string | null; genreId: number | null;
  condition: string | null; description: string | null;
};

type UserDetail = { user: UserRow; listings: ListingRow[] };
type Genre = { id: number; name: string };

type Tab = "overview" | "users" | "reports";

const CONDITIONS = [
  ["NEW", "New"], ["LIKE_NEW", "Like New"], ["GOOD", "Good"], ["ACCEPTABLE", "Acceptable"],
] as const;

function number(value: number) {
  return new Intl.NumberFormat("en-GB").format(value);
}

// Cairo, formatted the same on the server and in the browser, so the console hydrates cleanly.
function day(value: string) {
  return formatDate(value);
}

/**
 * The state's own name, not the database's spelling of it. The console used to print the raw
 * column, so an administrator read "HIDDEN_UNDER_REVIEW" where the site says "Hidden".
 */
const STATUS_WORDS: Record<string, string> = {
  DRAFT: "Draft",
  ACTIVE: "Active",
  RESERVED: "Reserved",
  SOLD: "Sold",
  EXCHANGED: "Sold",
  HIDDEN_UNDER_REVIEW: "Hidden",
  EXPIRED: "Expired",
};

export function AdminConsole({ initialStats }: { initialStats: Stats }) {
  const locale = useLocale();
  // A queue with something in it is the reason to open this page, so that is where it lands.
  const [tab, setTab] = useState<Tab>(initialStats.openReports > 0 ? "reports" : "overview");
  const [stats, setStats] = useState<Stats>(initialStats);
  const [reports, setReports] = useState<AdminReport[] | null>(null);
  const [query, setQuery] = useState("");
  const [users, setUsers] = useState<UserRow[] | null>(null);
  const [detail, setDetail] = useState<UserDetail | null>(null);
  const [genres, setGenres] = useState<Genre[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  const refreshStats = useCallback(async () => {
    const next = await apiGet<Stats>("/api/moderation/admin/stats");
    if (next) setStats(next);
  }, []);

  useEffect(() => {
    if (tab === "reports" && reports === null) {
      apiGet<{ items: AdminReport[] }>("/api/moderation/admin/reports?status=ALL")
        .then((page) => setReports(page?.items ?? []));
    }
  }, [tab, reports]);

  useEffect(() => {
    if (tab === "users" && genres.length === 0) {
      apiGet<{ items: Genre[] }>("/api/genres").then((page) => setGenres(page?.items ?? []));
    }
  }, [tab, genres.length]);

  // The window the console asks for. The endpoint clamps it too; these two numbers have to agree
  // with each other, not with a constant somewhere else.
  const PAGE = 25;

  const search = useCallback(async (value: string) => {
    setBusy(true);
    setNotice(null);
    const page = await apiGet<{ items: UserRow[] }>(
      `/api/moderation/admin/users?q=${encodeURIComponent(value)}&limit=${PAGE}&offset=0`,
    );
    setUsers(page?.items ?? []);
    setDetail(null);
    setBusy(false);
  }, []);

  // "More" asks for the next window and appends it. The count already on screen is the offset, so
  // nothing can be skipped or shown twice as long as the list only grows this way; a new search
  // starts again from zero and replaces what is there.
  const loadMore = useCallback(async () => {
    if (!users || busy) return;
    setBusy(true);
    const page = await apiGet<{ items: UserRow[] }>(
      `/api/moderation/admin/users?q=${encodeURIComponent(query)}&limit=${PAGE}&offset=${users.length}`,
    );
    setUsers([...users, ...(page?.items ?? [])]);
    setBusy(false);
  }, [busy, query, users]);

  const openUser = useCallback(async (id: string) => {
    setBusy(true);
    const next = await apiGet<UserDetail>(`/api/moderation/admin/users/${id}`);
    setDetail(next);
    setBusy(false);
    // The panel renders below the results, which on a phone is a long way down. Bring it into view
    // so a click on a person visibly does something.
    if (next) requestAnimationFrame(() => panelRef.current?.scrollIntoView({ block: "start", behavior: "smooth" }));
  }, []);

  const afterChange = useCallback(async (message: string, userId?: string) => {
    setNotice(message);
    await refreshStats();
    if (userId) await openUser(userId);
    if (users) await search(query);
  }, [openUser, query, refreshStats, search, users]);

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 border-b border-rule pb-3">
        {([["overview", t(locale, "adm.tabOverview")], ["users", t(locale, "adm.tabPeople")], ["reports", t(locale, "adm.tabReports")]] as const).map(([key, text]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={cx(pillBase, pillSize.md, tab === key ? pill.accent : pill.outline)}
          >
            {text}
          </button>
        ))}
        <a
          href="/admin/live"
          className={cx(pillBase, pillSize.md, pill.outline, "ml-auto")}
        >
          {t(locale, "adm.tabLive")}
        </a>
        {stats.openReports > 0 && (
          <span className="text-[12px] text-taupe">
            {number(stats.openReports)} open {stats.openReports === 1 ? "report" : "reports"}
          </span>
        )}
      </div>

      {notice && <p className="mt-4 border border-rule bg-white px-3 py-2 text-[13px] text-charcoal">{notice}</p>}

      {tab === "overview" && <Overview stats={stats} />}

      {tab === "reports" && (
        <div className="mt-6">
          {reports === null ? (
            <p className="text-[13px] text-taupe">{t(locale, "adm.loadingReports")}</p>
          ) : reports.length === 0 ? (
            <p className="text-[13px] text-taupe">{t(locale, "adm.noReports")}</p>
          ) : (
            <AdminClient initial={reports} />
          )}
        </div>
      )}

      {tab === "users" && (
        <div className="mt-6">
          <form
            className="flex flex-wrap items-end gap-3"
            onSubmit={(event) => { event.preventDefault(); void search(query); }}
          >
            <label className="min-w-[16rem] flex-1">
              <span className={label}>{t(locale, "adm.findPerson")}</span>
              <input
                className={field}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t(locale, "adm.emailOrName")}
              />
            </label>
            <button type="submit" className={cx(pillBase, pillSize.md, pill.accent)} disabled={busy}>{t(locale, "adm.search")}</button>
          </form>

          {users === null ? (
            <p className="mt-6 text-[13px] text-taupe">{t(locale, "adm.searchHint")}</p>
          ) : users.length === 0 ? (
            <p className="mt-6 text-[13px] text-taupe">{t(locale, "adm.noMatch")}</p>
          ) : (
            <ul className="mt-4 divide-y divide-rule border border-rule bg-white">
              {users.map((user) => (
                <li key={user.id} className="flex items-center gap-2 pe-3">
                  <button
                    type="button"
                    onClick={() => void openUser(user.id)}
                    aria-label={`Open ${user.fullName}`}
                    className="flex min-w-0 flex-1 cursor-pointer flex-wrap items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-oatmeal/60"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14px] font-medium text-charcoal">{user.fullName}</span>
                      <span className="block truncate text-[12px] text-taupe">{user.email ?? "no email"}</span>
                    </span>
                    <span className="text-[11px] uppercase tracking-wide text-taupe">{user.accountType}</span>
                    <span className="text-[11px] uppercase tracking-wide text-taupe">{user.accountStatus}</span>
                    <span className="text-[12px] tabular-nums text-taupe">{number(user.listingCount)} listings</span>
                    <span className="text-[12px] text-taupe">joined {day(user.createdAt)}</span>
                    <span className="text-[11px] font-medium uppercase tracking-[0.12em] text-accent">{t(locale, "adm.open")}</span>
                  </button>
                  {/* The public page for this account, in a new tab so the console keeps its place
                      and its search. Every existing account has one at /sellers/{id}; an account
                      that has been deleted has no public page, so the action says that instead of
                      pointing at a 404. */}
                  {user.accountStatus.toUpperCase() === "DELETED" ? (
                    <span
                      title="A deleted account has no public page."
                      className="shrink-0 text-[11px] uppercase tracking-[0.12em] text-muted"
                    >
                      No profile
                    </span>
                  ) : (
                    <a
                      href={hrefFor(locale, `/sellers/${user.id}`)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="shrink-0 border border-rule-2 px-2.5 py-1.5 text-[11px] font-medium uppercase tracking-[0.12em] text-brown-2 transition-colors hover:border-brown hover:text-brown"
                    >
                      Show profile
                    </a>
                  )}
                </li>
              ))}
            </ul>
          )}

          {users && users.length > 0 && users.length % PAGE === 0 && (
            <div className="mt-4 flex justify-center">
              <button
                type="button"
                onClick={() => void loadMore()}
                disabled={busy}
                className={cx(pillBase, pillSize.md, pill.outline)}
              >
                {t(locale, "adm.morePeople")}
              </button>
            </div>
          )}

          {detail && (
            <div ref={panelRef} className="scroll-mt-24">
            <UserPanel
              key={detail.user.id}
              detail={detail}
              genres={genres}
              busy={busy}
              onChanged={afterChange}
              onClose={() => setDetail(null)}
            />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Overview({ stats }: { stats: Stats }) {
  const locale = useLocale();
  const in7 = t(locale, "adm.card.in7days");
  const cards: { title: string; value: number; note?: string }[] = [
    { title: t(locale, "adm.card.accounts"), value: stats.users, note: in7.replace("{n}", number(stats.newUsers7d)) },
    { title: t(locale, "adm.card.listings"), value: stats.listings, note: in7.replace("{n}", number(stats.newListings7d)) },
    { title: t(locale, "adm.card.liveListings"), value: stats.activeListings },
    { title: t(locale, "adm.card.sold"), value: stats.soldListings },
    { title: t(locale, "adm.card.hidden"), value: stats.hiddenListings },
    { title: t(locale, "adm.card.drafts"), value: stats.draftListings },
    { title: t(locale, "adm.card.expired"), value: stats.expiredListings },
    { title: t(locale, "adm.card.deleted"), value: stats.deletedListings, note: t(locale, "adm.card.removedByMod") },
    { title: t(locale, "adm.card.conversations"), value: stats.conversations },
    { title: t(locale, "adm.card.messages"), value: stats.messages, note: in7.replace("{n}", number(stats.newMessages7d)) },
    { title: t(locale, "adm.card.openReports"), value: stats.openReports, note: in7.replace("{n}", number(stats.newReports7d)) },
  ];


  return (
    <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
      {cards.map((card) => (
        <div key={card.title} className="border border-rule bg-white px-4 py-3">
          <p className="text-[11px] uppercase tracking-wide text-taupe">{card.title}</p>
          <p className="mt-1 text-[26px] leading-none tabular-nums text-charcoal">{number(card.value)}</p>
          {card.note && <p className="mt-2 text-[11px] text-taupe">{card.note}</p>}
        </div>
      ))}
    </div>
  );
}

function UserPanel({
  detail, genres, busy, onChanged, onClose,
}: {
  detail: UserDetail;
  genres: Genre[];
  busy: boolean;
  onChanged: (message: string, userId?: string) => Promise<void>;
  onClose: () => void;
}) {
  const locale = useLocale();
  const [action, setAction] = useState<null | { kind: "delete-user" | "suspend" | "ban" }>(null);
  const [roleOpen, setRoleOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<ListingRow | null>(null);
  const [deleting, setDeleting] = useState<ListingRow | null>(null);
  const [plan, setPlan] = useState<PlanState | null>(null);
  const [catalogue, setCatalogue] = useState<PlanOption[]>([]);

  // The plan is read for the account that is open, and the menu of plans with it. Both are the
  // server's answer, so the panel never guesses what an account may publish.
  const userId = detail.user.id;
  useEffect(() => {
    let live = true;
    void (async () => {
      const [state, plans] = await Promise.all([
        apiGet<PlanState>(`/api/moderation/admin/users/${userId}/plan`),
        apiGet<{ items: PlanOption[] }>("/api/moderation/admin/plans"),
      ]);
      if (!live) return;
      setPlan(state);
      setCatalogue(plans?.items ?? []);
    })();
    return () => { live = false; };
  }, [userId]);

  const run = async (path: string, body: unknown, message: string) => {
    setError(null);
    try {
      await apiMutate(path, "POST", body);
      await onChanged(message, detail.user.id);
      setAction(null);
      setReason("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t(locale, "adm.failed"));
    }
  };

  return (
    <section className="mt-6 border border-rule bg-white">
      <header className="flex flex-wrap items-center gap-3 border-b border-rule px-4 py-3">
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-[16px] font-medium text-charcoal">{detail.user.fullName}</h2>
          <p className="truncate text-[12px] text-taupe">
            {detail.user.email ?? "no email"} · {detail.user.accountType} · {detail.user.accountStatus} ·
            joined {day(detail.user.createdAt)}
          </p>
        </div>
        <button type="button" onClick={onClose} className={cx(pillBase, pillSize.md, pill.outline)}>{t(locale, "adm.close")}</button>
      </header>

      <div className="flex flex-wrap items-center gap-2 px-4 py-3">
        <button type="button" disabled={busy} onClick={() => setAction({ kind: "suspend" })}
          className={cx(pillBase, pillSize.md, pill.outline)}>{t(locale, "adm.suspend")}</button>
        <button type="button" disabled={busy} onClick={() => setAction({ kind: "ban" })}
          className={cx(pillBase, pillSize.md, pill.outline)}>{t(locale, "adm.ban")}</button>
        <button type="button" disabled={busy} onClick={() => setRoleOpen(true)}
          className={cx(pillBase, pillSize.md, pill.outline)}>
          {detail.user.accountType === "ADMIN" ? "Remove admin" : "Make admin"}
        </button>
        <button type="button" disabled={busy} onClick={() => setAction({ kind: "delete-user" })}
          className={cx(pillBase, pillSize.md, pill.accent)}>{t(locale, "adm.deleteAccount")}</button>
      </div>

      <div className="px-4">
        <PlanPanel
          name={detail.user.fullName}
          email={detail.user.email}
          state={plan}
          catalogue={catalogue}
          busy={busy}
          onGrant={async (planCode, days, why) => {
            await apiMutate(`/api/moderation/admin/users/${detail.user.id}/plan`, "POST", {
              planCode, days, reason: why,
            });
            const state = await apiGet<PlanState>(`/api/moderation/admin/users/${detail.user.id}/plan`);
            setPlan(state);
            await onChanged(`${detail.user.fullName} is now on the plan you chose.`, detail.user.id);
          }}
          onRevoke={async (why) => {
            await apiMutate(`/api/moderation/admin/users/${detail.user.id}/plan/revoke`, "POST", { reason: why });
            const state = await apiGet<PlanState>(`/api/moderation/admin/users/${detail.user.id}/plan`);
            setPlan(state);
            await onChanged(`${detail.user.fullName}'s plan has ended.`, detail.user.id);
          }}
        />
      </div>

      {roleOpen && (
        <RoleDialog
          user={detail.user}
          onCancel={() => setRoleOpen(false)}
          onChanged={onChanged}
          onDone={() => setRoleOpen(false)}
        />
      )}

      {action && (
        <Confirm
          title={
            action.kind === "delete-user"
              ? `Delete ${detail.user.fullName}'s account?`
              : action.kind === "suspend"
                ? `Suspend ${detail.user.fullName}?`
                : `Ban ${detail.user.fullName}?`
          }
          detail={
            action.kind === "delete-user"
              ? `The account and all ${detail.listings.length} of its listings disappear from the site. The rows stay in the database so this can be undone there, but nothing here can undo it.`
              : action.kind === "suspend"
                ? t(locale, "adm.suspendDetail")
                : t(locale, "adm.banDetail")
          }
          reason={reason}
          onReason={setReason}
          error={error}
          onCancel={() => { setAction(null); setReason(""); setError(null); }}
          onConfirm={() => {
            const path = action.kind === "delete-user"
              ? `/api/moderation/admin/users/${detail.user.id}`
              : `/api/moderation/admin/users/${detail.user.id}/${action.kind}`;
            const method = action.kind === "delete-user" ? "DELETE" : "POST";
            void (async () => {
              setError(null);
              try {
                await apiMutate(path, method, { reason });
                await onChanged(
                  action.kind === "delete-user"
                    ? `${detail.user.fullName}'s account was deleted.`
                    : `${detail.user.fullName} is now ${action.kind === "suspend" ? "suspended" : "banned"}.`,
                  action.kind === "delete-user" ? undefined : detail.user.id,
                );
                setAction(null);
                setReason("");
              } catch (cause) {
                setError(cause instanceof Error ? cause.message : t(locale, "adm.failed"));
              }
            })();
          }}
        />
      )}

      <div className="border-t border-rule">
        <p className="px-4 py-2 text-[11px] uppercase tracking-wide text-taupe">
          Their listings ({detail.listings.length})
        </p>
        {detail.listings.length === 0 ? (
          <p className="px-4 pb-4 text-[13px] text-taupe">{t(locale, "adm.noListings")}</p>
        ) : (
          <ul className="divide-y divide-rule">
            {detail.listings.map((listing) => (
              <li key={listing.id} className="px-4 py-3">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13.5px] text-charcoal">{listingTitle(listing.title, "en")}</span>
                    <span className="block text-[11.5px] text-taupe">
                      {STATUS_WORDS[listing.status] ?? "Unknown"} · {number(listing.priceEgp)} EGP ·{" "}
                      {day(listing.createdAt)}
                      {listing.deleted ? " · deleted" : ""}
                    </span>
                  </span>
                  <a href={hrefFor("en", `/books/${listing.id}`)} className={cx(pillBase, pillSize.md, pill.outline)}>{t(locale, "adm.view")}</a>
                  <button type="button" disabled={listing.deleted} onClick={() => { setEditing(listing); setDeleting(null); }}
                    className={cx(pillBase, pillSize.md, pill.outline)}>{t(locale, "adm.edit")}</button>
                  <button type="button" disabled={listing.deleted} onClick={() => { setDeleting(listing); setEditing(null); }}
                    className={cx(pillBase, pillSize.md, pill.accent)}>{t(locale, "adm.delete")}</button>
                </div>

                {editing?.id === listing.id && (
                  <EditListing
                    listing={listing}
                    genres={genres}
                    onCancel={() => setEditing(null)}
                    onSaved={async (message) => { setEditing(null); await onChanged(message, detail.user.id); }}
                  />
                )}

                {deleting?.id === listing.id && (
                  <DeleteListing
                    listing={listing}
                    onCancel={() => setDeleting(null)}
                    onDeleted={async (message) => { setDeleting(null); await onChanged(message, detail.user.id); }}
                  />
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

/**
 * Granting or revoking the administrator role. This is the one control in the console that hands a
 * person the whole catalogue and every moderation power, so it is deliberately harder to press than
 * the others: the account's own email has to be typed out, a reason is required, and the sentence
 * above the field says what the role actually is. English only - admin surfaces stay English.
 */
function RoleDialog({
  user, onCancel, onChanged, onDone,
}: {
  user: UserRow;
  onCancel: () => void;
  onChanged: (message: string, userId?: string) => Promise<void>;
  onDone: () => void;
}) {
  const granting = user.accountType !== "ADMIN";
  const [email, setEmail] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const typed = email.trim().toLowerCase() === (user.email ?? "").toLowerCase() && email.trim().length > 0;

  return (
    <div className="mx-4 my-3 border border-coral/60 bg-oatmeal/60 px-4 py-3">
      <p className="text-[14px] font-medium text-charcoal">
        {granting ? `Make ${user.fullName} an administrator?` : `Remove ${user.fullName} as an administrator?`}
      </p>
      <p className="mt-1 text-[12.5px] leading-relaxed text-taupe">
        {granting
          ? "An administrator sees every listing, every account and every report, and can hide, edit or delete any of them. It is not a badge; it is the console."
          : "They lose the console and keep their account. Their listings stay where they are."}
      </p>
      <label className="mt-3 block">
        <span className={label}>
          Type the account email to confirm: {user.email ?? "this account has no email"}
        </span>
        <input className={field} value={email} onChange={(event) => setEmail(event.target.value)}
          placeholder={user.email ?? ""} autoComplete="off" />
      </label>
      <label className="mt-3 block">
        <span className={label}>Why</span>
        <input className={field} value={reason} onChange={(event) => setReason(event.target.value)}
          placeholder="A sentence for the record" />
      </label>
      {error && <p className="mt-2 text-[12px] text-coral">{error}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          disabled={!typed || reason.trim().length < 3 || saving}
          className={cx(pillBase, pillSize.md, pill.accent)}
          onClick={() => {
            setError(null);
            setSaving(true);
            apiMutate(`/api/moderation/admin/users/${user.id}/role`, "POST", {
              role: granting ? "ADMIN" : "INDIVIDUAL",
              reason,
            })
              .then(async () => {
                await onChanged(
                  granting ? `${user.fullName} is now an administrator.` : `${user.fullName} is no longer an administrator.`,
                  user.id,
                );
                onDone();
              })
              .catch((cause) => setError(cause instanceof Error ? cause.message : "That did not work."))
              .finally(() => setSaving(false));
          }}
        >
          {saving ? "Saving…" : granting ? "Yes, make them an admin" : "Yes, remove the role"}
        </button>
        <button type="button" onClick={onCancel} className={cx(pillBase, pillSize.md, pill.outline)}>Cancel</button>
      </div>
    </div>
  );
}

function Confirm({
  title, detail, reason, onReason, error, onConfirm, onCancel,
}: {
  title: string; detail: string; reason: string; onReason: (value: string) => void;
  error: string | null; onConfirm: () => void; onCancel: () => void;
}) {
  const locale = useLocale();
  return (
    <div className="mx-4 my-3 border border-coral/60 bg-oatmeal/60 px-4 py-3">
      <p className="text-[14px] font-medium text-charcoal">{title}</p>
      <p className="mt-1 text-[12.5px] leading-relaxed text-taupe">{detail}</p>
      <label className="mt-3 block">
        <span className={label}>{t(locale, "adm.why")}</span>
        <input className={field} value={reason} onChange={(event) => onReason(event.target.value)}
          placeholder={t(locale, "adm.reasonPlaceholder")} />
      </label>
      {error && <p className="mt-2 text-[12px] text-coral">{error}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" onClick={onConfirm} disabled={reason.trim().length < 3}
          className={cx(pillBase, pillSize.md, pill.accent)}>{t(locale, "adm.yesDoIt")}</button>
        <button type="button" onClick={onCancel} className={cx(pillBase, pillSize.md, pill.outline)}>{t(locale, "adm.cancel")}</button>
      </div>
    </div>
  );
}

function EditListing({
  listing, genres, onCancel, onSaved,
}: {
  listing: ListingRow;
  genres: Genre[];
  onCancel: () => void;
  onSaved: (message: string) => Promise<void>;
}) {
  const locale = useLocale();
  const [title, setTitle] = useState(listing.title);
  const [author, setAuthor] = useState(listing.authorText ?? "");
  const [price, setPrice] = useState(String(listing.priceEgp));
  const [condition, setCondition] = useState(listing.condition ?? "GOOD");
  const [genreId, setGenreId] = useState(listing.genreId ? String(listing.genreId) : "");
  const [description, setDescription] = useState(listing.description ?? "");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Only what actually changed goes to the server, so the audit line names the real edits.
  const changes = useMemo(() => {
    const body: Record<string, unknown> = {};
    if (title.trim() !== listing.title) body.title = title.trim();
    if (author.trim() !== (listing.authorText ?? "")) body.authorText = author.trim();
    if (Number(price) !== Number(listing.priceEgp)) body.priceEgp = Number(price);
    if (condition !== (listing.condition ?? "GOOD")) body.condition = condition;
    if (genreId && Number(genreId) !== (listing.genreId ?? 0)) body.genreId = Number(genreId);
    if (description.trim() !== (listing.description ?? "")) body.description = description.trim();
    return body;
  }, [author, condition, description, genreId, listing, price, title]);

  const count = Object.keys(changes).length;

  return (
    <form
      className="mt-3 border border-rule bg-oatmeal/40 px-4 py-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (count === 0) { setError(t(locale, "adm.nothingChanged")); return; }
        setSaving(true);
        setError(null);
        apiMutate(`/api/moderation/admin/listings/${listing.id}`, "PATCH", changes)
          .then(() => onSaved(t(locale, "adm.savedTo").replace("{n}", String(count)).replace("{title}", listingTitle(listing.title, "en"))))
          .catch((cause) => setError(cause instanceof Error ? cause.message : t(locale, "adm.didNotSave")))
          .finally(() => setSaving(false));
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <label><span className={label}>{t(locale, "adm.editTitle")}</span>
          <input className={field} value={title} onChange={(event) => setTitle(event.target.value)} /></label>
        <label><span className={label}>{t(locale, "adm.editAuthor")}</span>
          <input className={field} value={author} onChange={(event) => setAuthor(event.target.value)} /></label>
        <label><span className={label}>{t(locale, "adm.editPrice")}</span>
          <input className={field} type="number" min={1} value={price} onChange={(event) => setPrice(event.target.value)} /></label>
        <label><span className={label}>{t(locale, "adm.editCondition")}</span>
          <select className={field} value={condition} onChange={(event) => setCondition(event.target.value)}>
            {CONDITIONS.map(([value, text]) => <option key={value} value={value}>{t(locale, CONDITION_WORD[text])}</option>)}
          </select></label>
        <label className="sm:col-span-2"><span className={label}>{t(locale, "adm.editCategory")}</span>
          <select className={field} value={genreId} onChange={(event) => setGenreId(event.target.value)}>
            <option value="">{t(locale, "adm.leaveAsIs")}</option>
            {genres.map((genre) => <option key={genre.id} value={genre.id}>{genre.name}</option>)}
          </select></label>
        <label className="sm:col-span-2"><span className={label}>{t(locale, "adm.editDescription")}</span>
          <textarea className={cx(field, "min-h-24")} value={description}
            onChange={(event) => setDescription(event.target.value)} /></label>
      </div>
      {error && <p className="mt-2 text-[12px] text-coral">{error}</p>}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button type="submit" disabled={saving || count === 0} className={cx(pillBase, pillSize.md, pill.accent)}>
          {saving
            ? t(locale, "adm.saving")
            : count === 0
              ? t(locale, "adm.nothingChangedShort")
              : count === 1
                ? t(locale, "adm.saveOne")
                : count === 2
                  ? t(locale, "adm.saveTwo")
                  : count <= 10
                    ? t(locale, "adm.saveFew").replace("{n}", String(count))
                    : t(locale, "adm.saveMany").replace("{n}", String(count))}
        </button>
        <button type="button" onClick={onCancel} className={cx(pillBase, pillSize.md, pill.outline)}>{t(locale, "adm.cancel")}</button>
      </div>
    </form>
  );
}

function DeleteListing({
  listing, onCancel, onDeleted,
}: {
  listing: ListingRow;
  onCancel: () => void;
  onDeleted: (message: string) => Promise<void>;
}) {
  const locale = useLocale();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="mt-3 border border-coral/60 bg-oatmeal/60 px-4 py-3">
      <p className="text-[14px] font-medium text-charcoal">
        {t(locale, "adm.deleteConfirmTitle").replace("{title}", listingTitle(listing.title, "en"))}
      </p>
      <p className="mt-1 text-[12.5px] leading-relaxed text-taupe">{t(locale, "adm.deleteConfirmBody")}</p>
      <label className="mt-3 block">
        <span className={label}>{t(locale, "adm.why")}</span>
        <input className={field} value={reason} onChange={(event) => setReason(event.target.value)}
          placeholder={t(locale, "adm.reasonPlaceholder")} />
      </label>
      {error && <p className="mt-2 text-[12px] text-coral">{error}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          disabled={reason.trim().length < 3}
          className={cx(pillBase, pillSize.md, pill.accent)}
          onClick={() => {
            setError(null);
            apiMutate(`/api/moderation/admin/listings/${listing.id}`, "DELETE", { reason })
              .then(() => onDeleted(t(locale, "adm.deletedItem").replace("{title}", listingTitle(listing.title, "en"))))
              .catch((cause) => setError(cause instanceof Error ? cause.message : t(locale, "adm.failed")));
          }}
        >{t(locale, "adm.yesDelete")}</button>
        <button type="button" onClick={onCancel} className={cx(pillBase, pillSize.md, pill.outline)}>{t(locale, "adm.cancel")}</button>
      </div>
    </div>
  );
}
