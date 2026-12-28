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
import { uploadListingPhoto } from "@/lib/listing-photos";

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

type ListingDetail = {
  id: string; sellerId: string; title: string; status: string; authorText: string | null;
  isbn13: string | null; language: string; genreId: number; governorateId: number; districtId: number;
  listingType: string; condition: string; description: string | null; priceEgp: number | null;
  quantity: number; publisher: string | null; coverUrl: string | null; edition: string | null;
  pageCount: number | null; publicationYear: number | null; whatsappNumber: string | null;
  facebookUrl: string | null; photos: { id: string; imageUrl: string; sortOrder: number }[];
};

type PlaceOption = { id: number; name: string; governorateId?: number };

const LANGUAGES = [["ar", "Arabic"], ["en", "English"], ["fr", "French"], ["de", "German"], ["other", "Other"]] as const;
const TYPES = [["SALE", "For sale"], ["EXCHANGE", "For exchange"], ["BOTH", "Sale or exchange"]] as const;

/**
 * The edit form: every field a seller can set, and the photos.
 *
 * It opens on what the listing really holds, read from the API rather than from the row that opened
 * it, because a row in a list is a summary. Only what the admin changed is sent, so the audit line
 * names the real edits; a field they emptied is named in `clear`, because an empty number and an
 * untouched number both arrive as nothing.
 *
 * The labels are written here in English rather than added to the dictionary: the console is an
 * English surface, and a second language for it is a decision nobody has made.
 */
function EditListing({
  listing, genres, onCancel, onSaved,
}: {
  listing: ListingRow;
  genres: Genre[];
  onCancel: () => void;
  onSaved: (message: string) => Promise<void>;
}) {
  const locale = useLocale();
  const [detail, setDetail] = useState<ListingDetail | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [form, setForm] = useState<Record<string, string>>({});
  const [places, setPlaces] = useState<{ governorates: PlaceOption[]; districts: PlaceOption[] }>({
    governorates: [], districts: [],
  });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileInput = useRef<HTMLInputElement | null>(null);

  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const body = await apiGet<ListingDetail>(`/api/moderation/admin/listings/${listing.id}`);
        if (!live) return;
        if (!body) { setLoadError("This listing could not be read."); return; }
        setDetail(body);
        setForm({
        title: body.title ?? "",
        authorText: body.authorText ?? "",
        isbn13: body.isbn13 ?? "",
        language: body.language,
        genreId: body.genreId ? String(body.genreId) : "",
        governorateId: String(body.governorateId),
        districtId: String(body.districtId),
        listingType: body.listingType,
        condition: body.condition,
        description: body.description ?? "",
        priceEgp: body.priceEgp === null ? "" : String(body.priceEgp),
        quantity: String(body.quantity),
        publisher: body.publisher ?? "",
        coverUrl: body.coverUrl ?? "",
        edition: body.edition ?? "",
        pageCount: body.pageCount === null ? "" : String(body.pageCount),
        publicationYear: body.publicationYear === null ? "" : String(body.publicationYear),
        whatsappNumber: body.whatsappNumber ?? "",
        facebookUrl: body.facebookUrl ?? "",
        });
      } catch (cause) {
        if (!live) return;
        setLoadError(cause instanceof Error ? cause.message : "This listing could not be read.");
      }
    })();
    return () => { live = false; };
  }, [listing.id, attempt]);

  useEffect(() => {
    let live = true;
    void (async () => {
      const [governorates, districts] = await Promise.all([
        apiGet<{ items: { id: number; nameEn: string }[] }>("/api/locations/governorates"),
        apiGet<{ items: { id: number; nameEn: string; governorateId: number }[] }>("/api/locations/districts"),
      ]);
      if (!live) return;
      setPlaces({
        governorates: (governorates?.items ?? []).map((item) => ({ id: item.id, name: item.nameEn })),
        districts: (districts?.items ?? []).map((item) => ({
          id: item.id, name: item.nameEn, governorateId: item.governorateId,
        })),
      });
    })();
    return () => { live = false; };
  }, []);

  const set = (key: string, value: string) => setForm((current) => ({ ...current, [key]: value }));

  // Only what actually changed goes to the server. A text field the admin emptied is sent as an
  // empty string, which the API reads as "clear it"; a number has no empty value, so an emptied
  // number is named in `clear` instead.
  const changes = useMemo(() => {
    if (!detail) return { body: {} as Record<string, unknown>, clear: [] as string[] };
    const body: Record<string, unknown> = {};
    const clear: string[] = [];

    const text = (key: keyof ListingDetail, field: string) => {
      const before = (detail[key] ?? "") as string;
      const after = form[field] ?? "";
      if (after.trim() !== String(before).trim()) body[field] = after.trim();
    };
    const number = (key: keyof ListingDetail, field: string) => {
      const before = detail[key] === null || detail[key] === undefined ? "" : String(detail[key]);
      const after = (form[field] ?? "").trim();
      if (after === String(before)) return;
      if (after === "") clear.push(field); else body[field] = Number(after);
    };
    const pick = (key: keyof ListingDetail, field: string) => {
      const after = form[field] ?? "";
      if (after !== "" && after !== String(detail[key] ?? "")) body[field] = field === "genreId"
        ? Number(after) : after;
    };

    text("title", "title");
    text("authorText", "authorText");
    text("isbn13", "isbn13");
    text("publisher", "publisher");
    text("edition", "edition");
    text("description", "description");
    text("whatsappNumber", "whatsappNumber");
    text("facebookUrl", "facebookUrl");
    text("coverUrl", "coverUrl");
    number("priceEgp", "priceEgp");
    number("quantity", "quantity");
    number("pageCount", "pageCount");
    number("publicationYear", "publicationYear");
    pick("language", "language");
    pick("listingType", "listingType");
    pick("condition", "condition");
    pick("genreId", "genreId");
    pick("governorateId", "governorateId");
    pick("districtId", "districtId");

    return { body, clear };
  }, [detail, form]);

  const count = Object.keys(changes.body).length + changes.clear.length;
  const districts = places.districts.filter(
    (district) => String(district.governorateId) === form.governorateId,
  );

  const act = async (path: string, method: "POST" | "DELETE", message: string) => {
    setError(null);
    try {
      await apiMutate(path, method);
      await onSaved(message);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "That did not work.");
    }
  };

  if (loadError) {
    return (
      <p className="mt-3 border border-rule bg-oatmeal/40 px-4 py-3 text-[12px] text-coral">
        {loadError}{" "}
        <button type="button" onClick={() => { setLoadError(null); setAttempt((value) => value + 1); }} className="underline">Try again</button>
      </p>
    );
  }

  if (!detail) return <p className="mt-3 text-[12px] text-ink/60">Reading the listing…</p>;

  const base = `/api/moderation/admin/listings/${detail.id}`;

  return (
    <form
      className="mt-3 border border-rule bg-oatmeal/40 px-4 py-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (count === 0) { setError(t(locale, "adm.nothingChanged")); return; }
        setSaving(true);
        setError(null);
        apiMutate(`${base}`, "PATCH", { ...changes.body, clear: changes.clear })
          .then(() => onSaved(t(locale, "adm.savedTo").replace("{n}", String(count)).replace("{title}", listingTitle(listing.title, "en"))))
          .catch((cause) => setError(cause instanceof Error ? cause.message : t(locale, "adm.didNotSave")))
          .finally(() => setSaving(false));
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <label><span className={label}>{t(locale, "adm.editTitle")}</span>
          <input className={field} value={form.title} onChange={(event) => set("title", event.target.value)} /></label>
        <label><span className={label}>{t(locale, "adm.editAuthor")}</span>
          <input className={field} value={form.authorText} onChange={(event) => set("authorText", event.target.value)} /></label>
        <label><span className={label}>{t(locale, "adm.editPrice")}</span>
          <input className={field} type="number" min={1} value={form.priceEgp} onChange={(event) => set("priceEgp", event.target.value)} /></label>
        <label><span className={label}>Copies</span>
          <input className={field} type="number" min={0} value={form.quantity} onChange={(event) => set("quantity", event.target.value)} /></label>
        <label><span className={label}>{t(locale, "adm.editCondition")}</span>
          <select className={field} value={form.condition} onChange={(event) => set("condition", event.target.value)}>
            {CONDITIONS.map(([value, text]) => <option key={value} value={value}>{t(locale, CONDITION_WORD[text])}</option>)}
          </select></label>
        <label><span className={label}>Listing type</span>
          <select className={field} value={form.listingType} onChange={(event) => set("listingType", event.target.value)}>
            {TYPES.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
          </select></label>
        <label><span className={label}>Language</span>
          <select className={field} value={form.language} onChange={(event) => set("language", event.target.value)}>
            {LANGUAGES.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
          </select></label>
        {/* The same field the seller sees: the category the listing is actually in, shown as a
            value rather than behind a "leave as is" line, with the same sentence under it. */}
        <label><span className={label}>Category</span>
          <select className={field} value={form.genreId} onChange={(event) => set("genreId", event.target.value)}>
            {genres.map((genre) => <option key={genre.id} value={genre.id}>{genre.name}</option>)}
          </select>
          <span className="mt-1.5 block text-[11.5px] leading-relaxed text-taupe">
            Buyers find the book by its category.
          </span></label>
        <label><span className={label}>Governorate</span>
          <select className={field} value={form.governorateId}
            onChange={(event) => { set("governorateId", event.target.value); set("districtId", ""); }}>
            {places.governorates.map((place) => <option key={place.id} value={place.id}>{place.name}</option>)}
          </select></label>
        <label><span className={label}>District</span>
          <select className={field} value={form.districtId} onChange={(event) => set("districtId", event.target.value)}>
            <option value="">{t(locale, "adm.leaveAsIs")}</option>
            {districts.map((place) => <option key={place.id} value={place.id}>{place.name}</option>)}
          </select></label>
        <label><span className={label}>ISBN-13</span>
          <input className={field} value={form.isbn13} onChange={(event) => set("isbn13", event.target.value)} /></label>
        <label><span className={label}>Publisher</span>
          <input className={field} value={form.publisher} onChange={(event) => set("publisher", event.target.value)} /></label>
        <label><span className={label}>Edition</span>
          <input className={field} value={form.edition} onChange={(event) => set("edition", event.target.value)} /></label>
        <label><span className={label}>Pages</span>
          <input className={field} type="number" min={1} value={form.pageCount} onChange={(event) => set("pageCount", event.target.value)} /></label>
        <label><span className={label}>Publication year</span>
          <input className={field} type="number" min={1500} max={2100} value={form.publicationYear}
            onChange={(event) => set("publicationYear", event.target.value)} /></label>
        <label><span className={label}>Cover link</span>
          <input className={field} value={form.coverUrl} onChange={(event) => set("coverUrl", event.target.value)} /></label>
        <label><span className={label}>WhatsApp number</span>
          <input className={field} value={form.whatsappNumber} onChange={(event) => set("whatsappNumber", event.target.value)} /></label>
        <label><span className={label}>Facebook link</span>
          <input className={field} value={form.facebookUrl} onChange={(event) => set("facebookUrl", event.target.value)} /></label>
        <label className="sm:col-span-2"><span className={label}>{t(locale, "adm.editDescription")}</span>
          <textarea className={cx(field, "min-h-24")} value={form.description}
            onChange={(event) => set("description", event.target.value)} /></label>
      </div>

      <div className="mt-4 border-t border-rule pt-3">
        <span className={label}>Photos</span>
        <ul className="mt-2 flex flex-wrap gap-3">
          {detail.photos.map((photo) => (
            <li key={photo.id} className="w-28">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={photo.imageUrl} alt="" className="h-28 w-28 border border-rule object-cover" />
              <div className="mt-1 flex flex-wrap gap-1">
                {detail.coverUrl === photo.imageUrl
                  ? <span className="text-[11px] text-ink/60">Cover</span>
                  : <button type="button" className="text-[11px] underline"
                      onClick={() => void act(`${base}/photos/${photo.id}/cover`, "POST", "Made a photo the cover.")}>
                      Make cover
                    </button>}
                <button type="button" className="text-[11px] text-coral underline"
                  onClick={() => void act(`${base}/photos/${photo.id}`, "DELETE", "Removed a photo.")}>
                  Remove
                </button>
              </div>
            </li>
          ))}
        </ul>
        <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" className="hidden"
          onChange={async (event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (!file) return;
            setUploading(true);
            setError(null);
            try {
              await uploadListingPhoto(detail.id, file, detail.photos.length + 1, () => {}, base);
              await onSaved("Added a photo.");
            } catch (cause) {
              setError(cause instanceof Error ? cause.message : "That photo did not upload.");
            } finally {
              setUploading(false);
            }
          }} />
        <button type="button" disabled={uploading} onClick={() => fileInput.current?.click()}
          className={cx(pillBase, pillSize.md, pill.outline, "mt-2")}>
          {uploading ? "Uploading…" : "Add a photo"}
        </button>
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
