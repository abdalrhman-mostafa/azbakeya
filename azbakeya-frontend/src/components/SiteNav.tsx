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
  const variant = useVariant();
  const label = LOCALE_LABEL[locale];
  const aria = t(current, locale === "ar" ? "switch.to.ar" : "switch.to.en");

  if (variant === "2") {
    // Two words, the live one carrying the nav's own underline, the other one a link.
    return (
      <span className="flex items-center gap-1.5 text-[10px] tracking-[0.18em] uppercase">
        <span aria-current="true" className="border-b border-accent pb-0.5 text-brown">
          {LOCALE_LABEL[current]}
        </span>
        <Link
          href={href}
          hrefLang={locale}
          lang={locale}
          aria-label={aria}
          className="border-b border-transparent pb-0.5 text-muted transition-colors duration-[140ms] hover:border-brown hover:text-brown focus-visible:border-brown focus-visible:text-brown"
        >
          {label}
        </Link>
      </span>
    );
  }

  if (variant === "3") {
    // One square track with a brown knob: the language you would get is printed on the knob, so the
    // control shows where it goes and the state at once.
    return (
      <Link
        href={href}
        hrefLang={locale}
        lang={locale}
        aria-label={aria}
        className="flex items-center gap-0 border border-rule-2 bg-cream-2 p-[2px] transition-colors duration-[140ms] hover:border-brown"
      >
        <span
          className="flex h-[22px] items-center bg-brown px-1.5 text-[9px] tracking-[0.14em] uppercase text-cream-2"
        >
          {label}
        </span>
        <span className="flex h-[22px] items-center px-1.5 text-[9px] tracking-[0.14em] uppercase text-rule-2">
          ·
        </span>
      </Link>
    );
  }

  // Variant 1: two square cells, the live one filled, the other one the door.
  return (
    <span className="flex border border-rule-2 text-[9.5px] tracking-[0.16em] uppercase">
      <span aria-current="true" className="flex h-[22px] items-center bg-brown px-2 text-cream-2">
        {LOCALE_LABEL[current]}
      </span>
      <Link
        href={href}
        hrefLang={locale}
        lang={locale}
        aria-label={aria}
        className="flex h-[22px] items-center px-2 text-brown-2 transition-colors duration-[140ms] hover:bg-oatmeal hover:text-brown focus-visible:bg-oatmeal"
      >
        {label}
      </Link>
    </span>
  );
}

/** Which of the three designs this build is showing: ?toggle=1|2|3, variant 1 unless asked. */
function useVariant(): string {
  const [variant, setVariant] = useState("1");
  useEffect(() => {
    const asked = new URLSearchParams(window.location.search).get("toggle");
    if (asked === "2" || asked === "3") setVariant(asked);
  }, []);
  return variant;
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

  const initials = (user?.name ?? "")
    .split(" ")
    .slice(0, 2)
    .map((part) => part[0])
    .join("");

  return (
    <>
      <div className="relative border-b border-rule">
        {/* The strip leaves room on its physical left for the switch, in both languages, so the
            control does not jump across the screen at the moment you use it. The site name still
            starts at the reading edge; the room is taken from the far side. */}
        <div className="mx-auto flex h-[38px] max-w-[var(--shell)] items-center justify-between ps-4 pe-4 text-[9px] tracking-[0.24em] uppercase text-muted sm:ps-6 sm:pe-6 [padding-left:5.5rem] sm:[padding-left:7rem]">
          <p className="truncate">
            {locale === "ar" ? "أزبكية — " : "Azbakeya — "}
            <span className="text-brown-2">
              {locale === "ar" ? "سوق الكتب المستعملة" : "Second-hand book archive"}
            </span>
          </p>
          <p className="hidden shrink-0 ps-4 sm:block">
            {locale === "ar" ? "القاهرة · مصر — " : "Cairo · Egypt — "}
            <span className="text-brown-2">{locale === "ar" ? "العرض مجاني" : "Free to list"}</span>
          </p>
        </div>
        {switchLocale && (
          <span className="absolute left-4 top-1/2 -translate-y-1/2 sm:left-6">
            <LocaleSwitch locale={switchLocale} current={locale} />
          </span>
        )}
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
                    className="flex h-11 items-center gap-2 border border-rule-2 px-2.5 text-[10px] tracking-[0.2em] uppercase text-brown-2 transition-colors duration-[140ms] ease-out hover:border-brown hover:text-brown"
                  >
                    <span className="flex size-6 items-center justify-center bg-brown text-[9px] tracking-normal text-cream-2">
                      {initials}
                    </span>
                    <span
                      className="hidden max-w-[13rem] truncate sm:block"
                      title={user.name}
                    >
                      {user.name.split(" ")[0]}
                    </span>
                    <ChevronDownIcon size={13} />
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
