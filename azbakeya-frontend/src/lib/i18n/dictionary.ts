import type { Locale } from "@/lib/i18n/locales";

/**
 * The site's words, in both languages.
 *
 * The English here is the copy the site already ships, moved across unchanged, so nothing on the
 * English site moves when a surface starts reading from this file. The Arabic is the copy deck:
 * simple MSA, written as Arabic rather than translated from the English, so the two are not
 * expected to be word-for-word. Where the deck has no line for something, the Arabic is missing on
 * purpose and the surface must not fall back to English silently: it stays out until there is copy.
 */
export const dictionary = {
  en: {
    "cond.New": "New",
    "cond.Like New": "Like New",
    "cond.Good": "Good",
    "cond.Acceptable": "Acceptable",
    "type.For Sale": "For Sale",
    "type.Exchange": "Exchange",
    "type.Sale or Exchange": "Sale or Exchange",
    "status.Active": "Active",
    "status.Sold": "Sold",
    "status.Reserved": "Reserved",
    "status.Expired": "Expired",
    "status.Deleted": "Deleted",
    "seller.Individual": "Individual",
    "seller.Bookstore": "Bookstore",
    "seller.verified": "Verified Bookstore",
    "strip.archive": "Azbakeya — Second-hand book archive",
    "strip.place": "Cairo · Egypt — Free to list",

    "nav.home": "Home",
    "nav.browse": "Browse Books",
    "nav.sell": "Sell a Book",
    "nav.about": "About Us",
    "nav.signIn": "Sign In",
    "nav.signUp": "Sign Up",
    "nav.signOut": "Sign out",
    "nav.favorites": "Favorites",
    "nav.messages": "Messages",
    "nav.notifications": "Notifications",
    "nav.exchanges": "Book exchanges",
    "nav.profile": "My Profile",
    "nav.dashboard": "My Listings",
    "nav.moderation": "Moderation",
    "nav.language": "Language",

    "footer.tagline": "Give Books a Second Life. Egypt's archive of pre-loved books, kept by the people who read them.",
    "footer.prices":
      "Sellers set their own prices. Azbakeya takes no commission on a sale and never changes a seller's price.",
    "footer.marketplace": "Marketplace",
    "footer.about": "About Azbakeya",
    "footer.legal": "Legal",
    "footer.contact": "Contact Us",
    "footer.help": "Help Center",
    "footer.trust": "Trust and safety",
    "footer.terms": "Terms of Service",
    "footer.privacy": "Privacy Policy",
    "footer.rules": "Listing rules",
    "footer.report": "Report a listing",
    "footer.bookstores": "Bookstores",
    "footer.plans": "Plans for bookstores",
    "footer.exchanges": "Book exchanges",
    "footer.copyright": "© 2026 Azbakeya · Give Books a Second Life.",
    "footer.colophon": "Set in Fraunces and Aref Ruqaa, Cairo.",
  },
  ar: {
    "cond.New": "جديد",
    "cond.Like New": "شبه جديد",
    "cond.Good": "جيد",
    "cond.Acceptable": "مقبول",
    "type.For Sale": "للبيع",
    "type.Exchange": "للتبادل",
    "type.Sale or Exchange": "للبيع أو التبادل",
    "status.Active": "متاح",
    "status.Sold": "تم البيع",
    "status.Reserved": "غير متاح الآن",
    "status.Expired": "لم يعد هذا العرض موجودًا",
    "status.Deleted": "لم يعد هذا العرض موجودًا",
    "seller.Individual": "فرد",
    "seller.Bookstore": "مكتبة",
    "seller.verified": "مكتبة موثّقة",
    "strip.archive": "أزبكية — سوق الكتب المستعملة",
    "strip.place": "القاهرة · مصر — العرض مجاني",

    "nav.home": "الرئيسية",
    "nav.browse": "تصفّح الكتب",
    "nav.sell": "اعرض كتابك",
    "nav.about": "عن أزبكية",
    "nav.signIn": "تسجيل الدخول",
    "nav.signUp": "حساب جديد",
    "nav.signOut": "خروج",
    "nav.favorites": "محفوظاتي",
    "nav.messages": "الرسائل",
    "nav.notifications": "الإشعارات",
    "nav.exchanges": "تبادل الكتب",
    "nav.profile": "حسابي",
    "nav.dashboard": "عروضي",
    "nav.moderation": "الإدارة",
    "nav.language": "اللغة",

    "footer.tagline": "سوق مصر للكتب المستعملة، يحفظها من قرأها.",
    "footer.prices": "السعر سعر صاحب الكتاب. لا نأخذ عمولة على البيع، ولا نغيّر سعر أحد.",
    "footer.marketplace": "السوق",
    "footer.about": "عن أزبكية",
    "footer.legal": "السياسات",
    "footer.contact": "تواصل معنا",
    "footer.help": "مركز المساعدة",
    "footer.trust": "الأمان والثقة",
    "footer.terms": "شروط الاستخدام",
    "footer.privacy": "سياسة الخصوصية",
    "footer.rules": "قواعد العرض",
    "footer.report": "الإبلاغ عن إعلان",
    "footer.bookstores": "المكتبات",
    "footer.plans": "خطط المكتبات",
    "footer.exchanges": "تبادل الكتب",
    "footer.copyright": "© 2026 أزبكية",
    "footer.colophon": "الخطوط: عارف رقعة و IBM Plex Sans Arabic، القاهرة.",
  },
} as const;

export type StringId = keyof typeof dictionary.en;

/**
 * One string in one language. A key that only exists in English comes back in English, which is a
 * placeholder during the work and never a shipped state: the audit script lists every such key.
 */
export function t(locale: Locale, id: StringId): string {
  const table = dictionary[locale] as Record<string, string | undefined>;
  return table[id] ?? dictionary.en[id];
}

/** Whether the deck has this line in that language yet. */
export function has(locale: Locale, id: StringId): boolean {
  return (dictionary[locale] as Record<string, string | undefined>)[id] !== undefined;
}
