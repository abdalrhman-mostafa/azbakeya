"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  BellIcon,
  ChevronDownIcon,
  HeartIcon,
  LogOutIcon,
  MenuIcon,
  MessageIcon,
  StoreIcon,
  ShieldIcon,
  SwapIcon,
  UserIcon,
  XIcon,
} from "@/components/icons";
import { NotificationMenu } from "@/components/NotificationMenu";
import { UnreadBadge } from "@/components/UnreadBadge";
import { useNotifications } from "@/components/notifications-store";
import { Wordmark, WordmarkLatin } from "@/components/Wordmark";
import { hrefFor, LOCALE_LABEL, hasTranslation, otherLocale, otherLocalePath } from "@/lib/i18n/locales";
import { t } from "@/lib/i18n/dictionary";
import { useLocale } from "@/lib/i18n/use-locale";
import { usePresence } from "@/lib/motion";
import { useSession } from "@/components/session";import { cx } from "@/lib/ui";

/**
 * The language switch. It sits on the pages that exist in both languages and shows only the language
 * the reader would switch to, named in that language, so nobody has to read a language name they
 * cannot read. The current language is not shown: the page already says what it is, and two words
 * with a bar between them read as a label rather than as something to press.
 */
function LocaleSwitch({ locale, current }: { locale: "ar" | "en"; current: "ar" | "en" }) {
  // The switch names the other language, so it has to land on the same page in it rather than on a
  // home page: a reader who is browsing the catalogue switches the catalogue.
  const pathname = usePathname();
  const href = otherLocalePath(pathname);

  // Two square cells: the language you are reading, filled and not clickable, and the other one a
  // door. No rounding, a hairline border and the small uppercase the rest of the strip uses, so it
  // belongs to the page rather than sitting on top of it. The accessible name of the clickable half
  // says what pressing it does, not what it says.
  return (
    <span className="flex w-[124px] shrink-0 border border-rule-2">
      {/* Each cell carries the size its own script needs to look the same weight as the other one:
          Arabic letterforms are drawn smaller than Latin capitals at the same pixel size, so the
          Arabic cell is set larger. Neither is ever shrunk to match the other. */}
      <span
        aria-current="true"
        className={cx(
          "flex h-[22px] flex-1 items-center justify-center bg-brown px-1 text-cream-2",
          current === "ar"
            ? "text-[11px] tracking-[0.04em]"
            : "text-[9.5px] tracking-[0.16em] uppercase",
        )}
      >
        {LOCALE_LABEL[current]}
      </span>
      <Link
        href={href}
        hrefLang={locale}
        lang={locale}
        aria-label={t(current, locale === "ar" ? "switch.to.ar" : "switch.to.en")}
        className={cx(
          "flex h-[22px] flex-1 items-center justify-center px-1 text-brown-2 transition-colors duration-[140ms] hover:bg-oatmeal hover:text-brown focus-visible:bg-oatmeal",
          locale === "ar" ? "text-[11px] tracking-[0.04em]" : "text-[9.5px] tracking-[0.16em] uppercase",
        )}
      >
        {LOCALE_LABEL[locale]}
      </Link>
    </span>
  );
}


/** Two initials for the account button, in the script the page is written in. */
function initialsFor(name: string, email: string, locale: "ar" | "en"): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const arabic = words.map((part) => part[0]).join("").slice(0, 2);
  if (/[A-Za-z]/.test(name)) {
    return words.slice(0, 2).map((part) => part[0]).join("").toUpperCase();
  }
  if (locale === "en") {
    const local = email.split("@")[0] ?? "";
    const parts = local.split(/[._-]+/).filter(Boolean);
    const latin = parts.length >= 2 ? parts[0][0] + parts[1][0] : local.slice(0, 2);
    if (/^[A-Za-z]{2}$/.test(latin)) return latin.toUpperCase();
  }
  return arabic;
}

const LINKS = [
  { href: "/", id: "nav.home" },
  { href: "/browse", id: "nav.browse" },
  { href: "/sell", id: "nav.sell" },
  { href: "/about", id: "nav.about" },
] as const;

export function SiteNav() {
  const pathname = usePathname();
  const locale = useLocale();
  const tr = (id: Parameters<typeof t>[1]) => t(locale, id);
  // The switch only appears on pages that exist in both languages, and it always goes to the same
  // page in the other one, never to a home page.
  const switchLocale = hasTranslation(pathname) ? otherLocale(locale) : null;
  const { user, signOut } = useSession();
  // The count comes from the same poll that feeds the bell, so the two never disagree.
  const { messageUnread } = useNotifications();
  const unreadMessages = messageUnread.messages;
  const [mobileOpen, setMobileOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  // the menu keeps its own open/close state so it can play its exit
  const account = usePresence(accountOpen, 130);
  const [shownOn, setShownOn] = useState(pathname);
  const accountRef = useRef<HTMLDivElement>(null);

  // Both menus belong to the page they were opened on. A navigation closes them during the
  // render that sees the new pathname, so the next page never shows a menu from the last one.
  if (shownOn !== pathname) {
    setShownOn(pathname);
    setMobileOpen(false);
    setAccountOpen(false);
  }

  useEffect(() => {
    document.body.style.overflow = mobileOpen ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [mobileOpen]);

  useEffect(() => {
    if (!accountOpen) return;
    function onPointer(event: PointerEvent) {
      if (!accountRef.current?.contains(event.target as Node)) setAccountOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setAccountOpen(false);
    }
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [accountOpen]);

  // The initials follow the language of the page: a reader on the English site sees Latin initials
  // even when the account's name is Arabic, and the Arabic site keeps the Arabic ones. Latin comes
  // from the name when it has Latin in it, and from the address otherwise, so an Arabic name on the
  // English site does not show two Arabic letters inside a Latin header.
  const initials = initialsFor(user?.name ?? "", user?.email ?? "", locale);

  return (
    <>
      <div className="border-b border-rule">
        {/* A flex row, not a control laid over the text: the switch takes its own width at the
            physical left in both languages, and the tagline takes what is left. Laying the row out
            left-to-right and giving the words their own direction is what pins the control to one
            edge: in a right-to-left row the first child would sit on the right, and the control
            would jump across the screen at the moment you used it. */}
        <div
          dir="ltr"
          className="mx-auto flex h-[38px] max-w-[var(--shell)] items-center gap-2.5 px-4 sm:gap-4 sm:px-6"
        >
          {switchLocale && <LocaleSwitch locale={switchLocale} current={locale} />}
          <div
            dir={locale === "ar" ? "rtl" : "ltr"}
            className="flex min-w-0 flex-1 items-center justify-between gap-2 sm:gap-4"
          >
            {/* Arabic is drawn smaller than Latin at the same pixel size, so it gets a size of its
                own rather than being matched to the Latin one. Nothing here shrinks Arabic to fit:
                if the line runs out of room it is the trailing descriptor that goes, never the
                wordmark, and never below a size you can read. */}
            <p
              className={cx(
                "min-w-0 truncate text-muted",
                locale === "ar"
                  ? "text-[10px] tracking-[0.06em] sm:text-[9.5px] sm:tracking-[0.14em]"
                  : "text-[8.5px] tracking-[0.16em] uppercase sm:text-[9px] sm:tracking-[0.24em]",
              )}
            >
              {/* The wordmark always stays. The descriptor, and the dash that introduces it, are
                  the part that goes when there is no room: Arabic is the more compact of the two
                  and fits at 360px, the English one does not, so the pair is dropped below 480px
                  rather than clipped mid-word. A dash left behind with nothing after it reads as a
                  mistake, so it leaves with the words it introduces. */}
              <span className={cx(locale === "en" && "hidden min-[480px]:inline")}>
                <span>{locale === "ar" ? "أزبكية — " : "Azbakeya — "}</span>
                <span className="text-brown-2">
                  {locale === "ar" ? "سوق الكتب المستعملة" : "Second-hand book archive"}
                </span>
              </span>
              {locale === "en" && <span className="min-[480px]:hidden">Azbakeya</span>}
            </p>
            <p
              className={cx(
                "hidden shrink-0 text-muted sm:block",
                locale === "ar"
                  ? "text-[9.5px] tracking-[0.14em]"
                  : "text-[9px] tracking-[0.24em] uppercase",
              )}
            >
              {locale === "ar" ? "القاهرة · مصر — " : "Cairo · Egypt — "}
              <span className="text-brown-2">{locale === "ar" ? "العرض مجاني" : "Free to list"}</span>
            </p>
          </div>
        </div>
      </div>

      <header className="sticky top-0 z-50 border-b border-rule-2 bg-cream">
        <div className="mx-auto flex h-[74px] max-w-[var(--shell)] items-center justify-between gap-4 px-4 sm:px-6">
          <Link href={hrefFor(locale, "/")} className="flex items-center gap-3.5" aria-label={t(locale, "aria.home")}>
            <Wordmark label={t(locale, "aria.azbakeya")} />
            <span aria-hidden="true" className="hidden h-6 w-px bg-rule-2 sm:block" />
            <WordmarkLatin className="hidden sm:block" />
          </Link>

          <nav aria-label={t(locale, "aria.mainNav")} className="hidden items-center gap-7 lg:flex">
            {LINKS.map((link) => {
              const active = link.href === "/" ? pathname === "/" : pathname.startsWith(link.href);
              return (
                <Link
                  key={link.href}
                  href={hrefFor(locale, link.href)}
                  aria-current={active ? "page" : undefined}
                  className={cx(
                    "flex h-11 items-center border-b text-[11px] transition-colors duration-[140ms] ease-out",
                    locale === "ar" ? "" : "tracking-[0.16em] uppercase",
                    active
                      ? "border-accent text-brown"
                      : "border-transparent text-brown-2 hover:border-rule-2 hover:text-brown",
                  )}
                >
                  {tr(link.id)}
                </Link>
              );
            })}
          </nav>

          <div className="flex items-center gap-1">
            {user ? (
              <>
                <Link
                  href={hrefFor(locale, "/messages")}
                  aria-label={tr("nav.messages")}
                  className="relative hidden size-11 items-center justify-center text-brown-2 transition-colors duration-[140ms] ease-out hover:text-brown sm:flex"
                >
                  <MessageIcon size={17} />
                  {unreadMessages > 0 && <UnreadBadge count={unreadMessages} />}
                </Link>
                <NotificationMenu />

                <div ref={accountRef} className="relative">
                  <button
                    type="button"
                    onClick={() => setAccountOpen((value) => !value)}
                    aria-expanded={accountOpen}
                    aria-controls="account-panel"
                    className="flex h-11 shrink-0 flex-nowrap items-center gap-2 whitespace-nowrap border border-rule-2 px-2.5 text-[10px] tracking-[0.2em] uppercase text-brown-2 transition-colors duration-[140ms] ease-out hover:border-brown hover:text-brown"
                  >
                    <span className="flex size-6 shrink-0 items-center justify-center bg-brown text-[9px] leading-none tracking-normal text-cream-2">
                      {initials}
                    </span>
                    <span
                      className="hidden max-w-[13rem] truncate sm:block"
                      title={user.name}
                    >
                      {user.name.split(" ")[0]}
                    </span>
                    <span className="flex shrink-0 items-center">
                      <ChevronDownIcon size={13} />
                    </span>
                  </button>

                  {account.mounted && (
                    <div
                      id="account-panel"
                      data-origin="top-right"
                      data-state={account.state}
                      className="menu-pop absolute end-0 z-50 mt-1 w-60 border border-rule-2 bg-cream-2 py-1"
                    >
                      <div className="border-b border-rule px-3.5 pt-2 pb-2.5">
                        <p className="truncate text-[12px] font-medium text-brown">{user.name}</p>
                        <p className="truncate text-[11px] text-muted">{user.email}</p>
                      </div>
                      <MenuLink href={hrefFor(locale, "/profile")} icon={<UserIcon size={15} />}>
                        {tr("nav.profile")}
                      </MenuLink>
                      <MenuLink href={hrefFor(locale, "/dashboard")} icon={<StoreIcon size={15} />}>
                        {tr("nav.dashboard")}
                      </MenuLink>
                      <MenuLink href="/favorites" icon={<HeartIcon size={15} />}>
                        {tr("nav.favorites")}
                      </MenuLink>
                      <MenuLink href="/messages" icon={<MessageIcon size={15} />}>
                        {tr("nav.messages")}{unreadMessages > 0 ? ` (${unreadMessages})` : ""}
                      </MenuLink>
                      <MenuLink href="/exchanges" icon={<SwapIcon size={15} />}>
                        {tr("nav.exchanges")}
                      </MenuLink>
                      {user.role === "admin" && (
                        <MenuLink href="/admin" icon={<ShieldIcon size={15} />}>
                          {tr("nav.moderation")}
                        </MenuLink>
                      )}
                      <button
                        type="button"
                        onClick={signOut}
                        className="mt-1 flex w-full items-center gap-2.5 border-t border-rule px-3.5 py-3 text-start text-[10px] tracking-[0.18em] uppercase text-brown-2 transition-colors duration-[140ms] hover:bg-cream"
                      >
                        <LogOutIcon size={15} className="text-muted" />
                        {tr("nav.signOut")}
                      </button>
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div className="hidden items-center gap-3 sm:flex">
                <Link
                  href={hrefFor(locale, `/login?next=${encodeURIComponent(pathname)}`)}
                  className="flex h-11 items-center px-1 text-[10px] tracking-[0.2em] uppercase text-brown-2 transition-colors duration-[140ms] hover:text-brown"
                >
                  {tr("nav.signIn")}
                </Link>
                <Link
                  href={hrefFor(locale, `/register?next=${encodeURIComponent(pathname)}`)}
                  className="flex h-11 items-center border border-brown px-4 text-[10px] tracking-[0.2em] uppercase text-brown transition-colors duration-[140ms] ease-out hover:bg-brown hover:text-cream-2"
                >
                  {tr("nav.signUp")}
                </Link>
              </div>
            )}

            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label={t(locale, "aria.openMenu")}
              aria-expanded={mobileOpen}
              className="flex size-11 items-center justify-center text-brown transition-colors duration-[140ms] ease-out hover:text-brown lg:hidden"
            >
              <MenuIcon size={20} />
            </button>
          </div>
        </div>
      </header>

      <div
        className={cx(
          "fixed inset-0 z-60 overflow-x-clip lg:hidden",
          mobileOpen ? "pointer-events-auto" : "pointer-events-none",
        )}
        aria-hidden={!mobileOpen}
      >
        <div
          onClick={() => setMobileOpen(false)}
          className={cx(
            "absolute inset-0 bg-brown/30 transition-opacity duration-[140ms] ease-out",
            mobileOpen ? "opacity-100" : "opacity-0",
          )}
        />
        <div
          className={cx(
            "absolute inset-y-0 right-0 flex w-[min(20rem,88vw)] flex-col border-l border-rule-2 bg-cream px-5 pt-4 pb-6 transition-transform duration-[240ms] [transition-timing-function:var(--ease-drawer)]",
            mobileOpen ? "translate-x-0" : "translate-x-full",
          )}
        >
          <div className="flex items-center justify-between border-b border-rule pb-3">
            <Wordmark label={t(locale, "aria.azbakeya")} />
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              aria-label={t(locale, "aria.closeMenu")}
              className="flex size-11 items-center justify-center text-brown transition-colors duration-[140ms] hover:text-brown"
            >
              <XIcon size={19} />
            </button>
          </div>

          <nav aria-label={t(locale, "aria.mobileNav")} className="mt-4 flex flex-col">
            {([...LINKS, ...(user ? [
              { href: "/favorites", id: "nav.favorites" },
              {
                href: "/messages",
                id: "nav.messages" as const,
                count: unreadMessages,
              },
              { href: "/exchanges", id: "nav.exchanges" },
              { href: "/notifications", id: "nav.notifications" },
              { href: "/profile", id: "nav.profile" },
              { href: "/dashboard", id: "nav.dashboard" },
            ] : [])] as { href: string; id: Parameters<typeof t>[1]; count?: number }[]).map((link) => (
              <Link
                key={link.href}
                href={hrefFor(locale, link.href)}
                onClick={() => setMobileOpen(false)}
                className={cx(
                  "flex min-h-12 items-center border-b border-rule text-[11px] text-brown-2 transition-colors duration-[140ms] hover:text-brown",
                  locale === "ar" ? "" : "tracking-[0.18em] uppercase",
                )}
              >
                {link.count ? `${tr(link.id)} (${link.count})` : tr(link.id)}
              </Link>
            ))}
          </nav>

          <div className="mt-auto flex flex-col gap-2 pt-6">
            {user ? (
              <button
                type="button"
                onClick={() => {
                  signOut();
                  setMobileOpen(false);
                }}
                className="flex h-12 items-center justify-center border border-rule-2 text-[10px] tracking-[0.2em] uppercase text-brown-2"
              >
                {tr("nav.signOut")}
              </button>
            ) : (
              <>
                <Link
                  href={hrefFor(locale, `/login?next=${encodeURIComponent(pathname)}`)}
                  onClick={() => setMobileOpen(false)}
                  className="flex h-12 items-center justify-center border border-rule-2 text-[10px] tracking-[0.2em] uppercase text-brown-2"
                >
                  {tr("nav.signIn")}
                </Link>
                <Link
                  href={hrefFor(locale, `/register?next=${encodeURIComponent(pathname)}`)}
                  onClick={() => setMobileOpen(false)}
                  className="flex h-12 items-center justify-center bg-brown text-[10px] tracking-[0.2em] uppercase text-cream-2"
                >
                  {tr("nav.signUp")}
                </Link>
              </>
            )}
          </div>
        </div>
      </div>
    </>
  );
}

function MenuLink({
  href,
  icon,
  children,
}: {
  href: string;
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  // The account menu is part of the chrome, so it keeps the reader in their language whenever the
  // page it points at has one. A page without an Arabic twin keeps its English link.
  const locale = useLocale();
  return (
    <Link
      href={hrefFor(locale, href)}
      className="flex items-center gap-2.5 px-3.5 py-2.5 text-[10px] tracking-[0.16em] uppercase text-brown-2 transition-colors duration-[140ms] hover:bg-cream hover:text-brown"
    >
      <span className="text-muted">{icon}</span>
      {children}
    </Link>
  );
}
