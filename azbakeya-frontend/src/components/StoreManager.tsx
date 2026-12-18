"use client";

import { useState } from "react";
import { PlusIcon, TrashIcon } from "@/components/icons";
import { districtsOf, useLocations } from "@/components/use-locations";
import { SELLERS } from "@/data/sellers";
import type { Branch } from "@/data/types";
import { cx, field, label, pill, pillBase, pillSize, sectionTitle } from "@/lib/ui";

export function StoreManager({ storeId }: { storeId: string }) {
  const store = SELLERS.find((seller) => seller.id === storeId);
  const { locations } = useLocations();
  const [branches, setBranches] = useState<Branch[]>(store?.branches ?? []);
  const [draft, setDraft] = useState({
    name: "",
    governorate: "",
    district: "",
    street: "",
    hours: "",
  });

  const districts = districtsOf(locations, draft.governorate);

  return (
    <div className="space-y-4">
      <section className="rounded-none bg-white p-5 border border-rule">
        <h2 className={cx(sectionTitle, "text-[20px]")}>Store information</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="store-name" className={label}>
              Store name
            </label>
            <input
              id="store-name"
              defaultValue={store?.name ?? ""}
              className={field}
            />
          </div>
          <div>
            <label htmlFor="store-phone" className={label}>
              Store phone
            </label>
            <input
              id="store-phone"
              type="tel"
              inputMode="tel"
              defaultValue={store?.whatsapp ?? ""}
              className={field}
            />
          </div>
        </div>
        <div className="mt-4">
          <label htmlFor="store-bio" className={label}>
            Store description
          </label>
          <textarea
            id="store-bio"
            rows={3}
            defaultValue={store?.bio ?? ""}
            className={field}
          />
        </div>
        <button
          type="button"
          className={cx(pillBase, pillSize.md, pill.lavender, "mt-4")}
        >
          Save store information
        </button>
      </section>

      <section className="rounded-none bg-white p-5 border border-rule">
        <h2 className={cx(sectionTitle, "text-[20px]")}>Branches</h2>
        <p className="mt-1.5 text-[13px] text-taupe">
          Buyers see every branch on your public profile.
        </p>

        <ul className="mt-4 space-y-2.5">
          {branches.map((branch) => (
            <li
              key={branch.id}
              className="flex items-start justify-between gap-3 rounded-none bg-oatmeal px-4 py-3"
            >
              <div className="min-w-0">
                <p className="text-[13.5px] font-semibold text-charcoal">
                  {branch.name}
                </p>
                <p className="mt-0.5 text-[12.5px] text-taupe">
                  {branch.street}, {branch.district}, {branch.governorate}
                </p>
                <p className="mt-0.5 text-[12px] text-taupe">{branch.hours}</p>
              </div>
              <button
                type="button"
                onClick={() =>
                  setBranches((current) =>
                    current.filter((item) => item.id !== branch.id),
                  )
                }
                aria-label={`Remove ${branch.name} branch`}
                className="flex size-8 shrink-0 items-center justify-center rounded-none text-coral transition-colors duration-[140ms] hover:bg-coral/10"
              >
                <TrashIcon size={15} />
              </button>
            </li>
          ))}
        </ul>

        <form
          className="mt-5 grid gap-3 sm:grid-cols-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (!draft.name.trim() || !draft.street.trim()) return;
            setBranches((current) => [
              ...current,
              {
                id: `branch-${Date.now()}`,
                name: draft.name.trim(),
                governorate: draft.governorate,
                district: draft.district,
                street: draft.street.trim(),
                hours: draft.hours.trim() || "Hours not set",
              },
            ]);
            setDraft({ ...draft, name: "", street: "", hours: "" });
          }}
        >
          <div>
            <label htmlFor="branch-name" className={label}>
              Branch name
            </label>
            <input
              id="branch-name"
              value={draft.name}
              onChange={(event) => setDraft({ ...draft, name: event.target.value })}
              className={field}
              placeholder="Heliopolis"
            />
          </div>
          <div>
            <label htmlFor="branch-street" className={label}>
              Street
            </label>
            <input
              id="branch-street"
              value={draft.street}
              onChange={(event) =>
                setDraft({ ...draft, street: event.target.value })
              }
              className={field}
              placeholder="Baghdad Street"
            />
          </div>
          <div>
            <label htmlFor="branch-governorate" className={label}>
              Governorate
            </label>
            <select
              id="branch-governorate"
              value={draft.governorate}
              onChange={(event) =>
                setDraft({
                  ...draft,
                  governorate: event.target.value,
                  district: districtsOf(locations, event.target.value)[0]?.name ?? "",
                })
              }
              className={field}
            >
              <option value="">Choose</option>
              {locations.governorates.map((g) => (
                <option key={g.id} value={g.name}>
                  {g.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="branch-district" className={label}>
              District
            </label>
            <select
              id="branch-district"
              value={draft.district}
              onChange={(event) =>
                setDraft({ ...draft, district: event.target.value })
              }
              className={field}
            >
              {districts.map((d) => (
                <option key={d.id} value={d.name}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="branch-hours" className={label}>
              Opening hours
            </label>
            <input
              id="branch-hours"
              value={draft.hours}
              onChange={(event) => setDraft({ ...draft, hours: event.target.value })}
              className={field}
              placeholder="10:00 – 22:00, daily"
            />
          </div>
          <div className="flex items-end">
            <button
              type="submit"
              className={cx(pillBase, pillSize.md, pill.coral, "w-full")}
            >
              <PlusIcon size={16} />
              Add branch
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
