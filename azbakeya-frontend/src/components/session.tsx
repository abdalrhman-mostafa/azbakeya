"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import { apiGet, apiMutate } from "@/lib/api";
import type { UserProfile } from "@/data/user";

export interface ApiUser {
  id: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  accountType: "INDIVIDUAL" | "BOOKSTORE" | "ADMIN";
  whatsappNumber: string | null;
  districtId?: number | null;
  /** "en" or "ar": the language this account reads in, which its email follows. */
  preferredLanguage?: string;
}

interface SessionValue {
  user: UserProfile | null;
  hydrated: boolean;
  /** True during SSR/first paint when the browser sent an azb_session cookie. */
  hasServerSession: boolean;
  /** The language the signed-in account reads in, or null when nobody is signed in. */
  accountLanguage: string | null;
  signIn: (email: string, password: string) => Promise<void>;
  /** Used right after registering: the API already set the cookie and returned the user. */
  adoptUser: (user: ApiUser) => void;
  signOut: () => Promise<void>;
  refresh: () => Promise<void>;
  updateProfile: (patch: { name?: string; whatsapp?: string }) => Promise<void>;
}

const SessionContext = createContext<SessionValue | null>(null);

const TONES = ["coral", "slate", "sage", "lavender"] as const;

function toProfile(user: ApiUser): UserProfile {
  let hash = 0;
  for (let i = 0; i < user.id.length; i++) hash = (hash * 31 + user.id.charCodeAt(i)) | 0;

  return {
    id: user.id,
    name: user.fullName,
    email: user.email ?? "",
    phone: user.phone ?? "",
    whatsapp: user.whatsappNumber ?? "",
    governorate: "",
    district: "",
    bio: "",
    sellerType: user.accountType === "BOOKSTORE" ? "Bookstore" : "Individual",
    role: user.accountType === "ADMIN" ? "admin" : "seller",
    photoTone: TONES[Math.abs(hash) % TONES.length],
  };
}

export function SessionProvider({
  children,
  initialHasSession = false,
}: {
  children: ReactNode;
  initialHasSession?: boolean;
}) {
  const router = useRouter();
  const [user, setUser] = useState<UserProfile | null>(null);
  const [accountLanguage, setAccountLanguage] = useState<string | null>(null);
  const [hydrated, setHydrated] = useState(false);

  // The session lives in an HttpOnly cookie; this asks the API who is signed in. /api/auth/session
  // answers 200 with a null user for a visitor who is not signed in, so a page load never leaves a
  // failed request in the browser's console.
  const load = useCallback(async () => {
    const body = await apiGet<{ user: ApiUser | null }>("/api/auth/session");
    setUser(body?.user ? toProfile(body.user) : null);
    setAccountLanguage(body?.user?.preferredLanguage ?? null);
    setHydrated(true);
  }, []);

  useEffect(() => {
    let cancelled = false;
    apiGet<{ user: ApiUser | null }>("/api/auth/session").then((body) => {
      if (cancelled) return;
      setUser(body?.user ? toProfile(body.user) : null);
      setAccountLanguage(body?.user?.preferredLanguage ?? null);
      setHydrated(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Server-rendered pages read the same cookie, so a sign-in or sign-out has to refresh them too.
  const signIn = useCallback(
    async (email: string, password: string) => {
      const body = await apiMutate<{ user: ApiUser }>("/api/auth/login", "POST", { email, password });
      setUser(toProfile(body.user));
      setAccountLanguage(body.user.preferredLanguage ?? null);
      setHydrated(true);
      router.refresh();
    },
    [router],
  );

  const adoptUser = useCallback(
    (next: ApiUser) => {
      setUser(toProfile(next));
      setAccountLanguage(next.preferredLanguage ?? null);
      setHydrated(true);
      router.refresh();
    },
    [router],
  );

  const signOut = useCallback(async () => {
    await apiMutate("/api/auth/logout", "POST");
    setUser(null);
    setAccountLanguage(null);
    router.refresh();
  }, [router]);

  const refresh = useCallback(async () => {
    await load();
    router.refresh();
  }, [load, router]);

  const updateProfile = useCallback(async (patch: { name?: string; whatsapp?: string }) => {
    await apiMutate("/api/users/me", "PATCH", {
      fullName: patch.name,
      whatsappNumber: patch.whatsapp,
    });
    setUser((current) =>
      current
        ? { ...current, name: patch.name ?? current.name, whatsapp: patch.whatsapp ?? current.whatsapp }
        : current,
    );
  }, []);

  const value = useMemo<SessionValue>(
    () => ({
      user,
      hydrated,
      hasServerSession: initialHasSession,
      accountLanguage,
      signIn,
      adoptUser,
      signOut,
      refresh,
      updateProfile,
    }),
    [user, hydrated, initialHasSession, accountLanguage, signIn, adoptUser, signOut, refresh, updateProfile],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionValue {
  const value = useContext(SessionContext);
  if (!value) throw new Error("useSession must be used inside SessionProvider");
  return value;
}
