import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { CompleteRegistration } from "@/components/CompleteRegistration";
import { apiGetServer } from "@/lib/api-server";
import { liveLocations } from "@/lib/live-locations";
import { BookmarkIcon } from "@/components/icons";
import { readParam } from "@/lib/browse";
import { cookies } from "next/headers";
import { readSignupTypeCookie } from "@/lib/signup-type";

export const metadata: Metadata = {
  title: "Finish your account",
  description: "The last details of your Azbakeya account: your phone and where you sell from.",
};

interface SessionUser {
  fullName: string;
  email: string | null;
  phone: string | null;
  districtId: number | null;
  accountType: string;
  needsOnboarding?: boolean;
}

/**
 * The rest of registration, for an account that signed up with Google.
 *
 * Google gives a name and a confirmed address and stops there, so this is where the phone and the
 * governorate are asked for, with the same rules the email form uses. The step is shown once: an
 * account that has finished it, or answered "later", goes straight on to where it was headed.
 */
export default async function CompleteRegistrationPage({
  searchParams,
}: PageProps<"/register/complete">) {
  const sp = await searchParams;
  const returnTo = safeReturnTo(readParam(sp.returnTo));

  const me = await apiGetServer<{ user: SessionUser }>("/api/auth/me");
  // The sign-in form reads next, not returnTo, and the destination is this step: bouncing someone
  // from here to /dashboard would make the step unreachable.
  if (!me?.user) redirect("/en/login?next=/en/register/complete");
  if (!me.user.needsOnboarding) redirect(returnTo);

  const locations = await liveLocations();
  // The type chosen before the Google round trip, if the register form left it: a shop that picked
  // "bookshop" is finished as a shop, with the store name the form asks for, instead of being asked
  // to pick again and quietly becoming an individual.
  const chosenType = readSignupTypeCookie((await cookies()).toString());

  return (
    <div className="mx-auto max-w-lg px-4 py-14 sm:py-16">
      <div className="border border-rule bg-white p-7 sm:p-8">
        <span className="flex size-11 items-center justify-center rounded-none bg-lavender/14">
          <BookmarkIcon size={21} className="text-lavender" />
        </span>
        <h1 className="mt-4 text-[26px] font-bold tracking-[-0.02em] text-charcoal">
          One more step, {firstName(me.user.fullName)}
        </h1>
        <p className="mt-1.5 text-[13.5px] leading-relaxed text-taupe">
          Google gave us your name and your email. Add the phone number buyers can reach you on. A
          shop also gives its name, and can leave the address for later.
        </p>

        <div className="mt-6">
          <CompleteRegistration
            locations={locations}
            accountType={chosenType ?? me.user.accountType}
            returnTo={returnTo}
          />
        </div>
      </div>
    </div>
  );
}

/** Only a path on this site is a legal place to land: never another host. */
function safeReturnTo(value: string | undefined): string {
  if (!value || !value.startsWith("/") || value.startsWith("//")) return "/dashboard";
  if (value.includes("\\") || value.includes(":")) return "/dashboard";
  return value;
}

function firstName(fullName: string): string {
  return fullName.trim().split(/\s+/)[0] || "welcome";
}
