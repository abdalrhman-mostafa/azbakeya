import { ArrowForwardIcon, ClockIcon, MapPinIcon } from "@/components/icons";
import type { Branch } from "@/data/types";
import { t, type StringId } from "@/lib/i18n/dictionary";
import type { Locale } from "@/lib/i18n/locales";
import { mapHref } from "@/lib/market";
import { cx } from "@/lib/ui";

/**
 * "ازاي توصلها": how a reader actually gets to the copy they are looking at.
 *
 * A shop in a Cairo side street is not found from its street address alone, so a branch carries a
 * note its owner writes by hand and this section prints it as a note in the margin, in the same
 * ruled archive the rest of the page uses. It is a link to a map, not a map dropped into the page:
 * the page stays one page, and the map opens where maps belong.
 *
 * When the shop has not written a note, the address stands on its own. Nothing here is invented to
 * fill the space: an empty directions line would read as if the shop had nothing to say, and a
 * guessed one would send a reader to the wrong corner.
 *
 * A reader's own listing has no branch. It still says where the book is, and it says plainly that
 * the handover point is agreed with the owner, because that is how a sale here ends.
 */
export function HowToGetThere({
  locale,
  branches,
  place,
  placeName,
}: {
  locale: Locale;
  branches: Branch[];
  /** The listing's own district and governorate, already joined, for a listing with no branch. */
  place: string;
  /** Arabic names for the API's English place names, on the Arabic page. */
  placeName?: (name: string) => string;
}) {
  const ar = locale === "ar";
  const tr = (id: StringId) => t(locale, id);
  const named = (name: string) => placeName?.(name) ?? name;

  return (
    <section className="mt-10 border-t border-rule-2 pt-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 className="t-h2 text-brown">{tr("place.heading")}</h2>
        <p className="t-label text-muted">{tr("place.label")}</p>
      </div>

      {branches.length === 0 ? (
        <div className="mt-4 border-t border-rule">
          <div className="flex items-start gap-2 border-b border-rule py-3">
            <MapPinIcon size={14} className="mt-1 shrink-0 text-muted" />
            <div className="min-w-0">
              <p className="t-label text-muted">{tr("place.single")}</p>
              <p className="t-body-sm mt-1 break-words text-brown">{place}</p>
              <p className="t-meta mt-1.5 max-w-[46ch] text-muted">{tr("place.individual")}</p>
            </div>
          </div>
        </div>
      ) : (
        <ol className="mt-4 border-t border-rule">
          {branches.map((branch, index) => {
            const address = [branch.street, named(branch.district), named(branch.governorate)]
              .filter(Boolean)
              .join(ar ? "، " : ", ");
            // The map is asked for by name, in the same words the address uses, so the answer is
            // the place the shop wrote down rather than a pin that a later move leaves behind.
            const query = [branch.street, branch.district, branch.governorate, "Egypt"]
              .filter(Boolean)
              .join(", ");

            return (
              <li key={branch.id} className="border-b border-rule py-5">
                <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                  <span className="t-label folio text-accent">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <h3 className="t-h3 break-words text-brown">
                    {branch.name || tr("store.mainBranch")}
                  </h3>
                </div>

                {address && (
                  <p className="t-body-sm mt-2 flex items-start gap-1.5 break-words text-brown-2">
                    <MapPinIcon size={14} className="mt-1 shrink-0 text-muted" />
                    <span>{address}</span>
                  </p>
                )}

                {branch.hours && (
                  <p className="t-meta mt-1.5 flex items-start gap-1.5 text-muted">
                    <ClockIcon size={13} className="mt-0.5 shrink-0" />
                    <span>{branch.hours}</span>
                  </p>
                )}

                {branch.directions && (
                  <div className="mt-3 border-s-2 border-rule-2 ps-3.5">
                    <p className="t-label text-muted">{tr("place.directions")}</p>
                    <p
                      dir="auto"
                      className={cx(
                        "mt-1 break-words text-brown-2",
                        ar ? "font-arabic text-[17px] leading-[1.9]" : "t-prose",
                      )}
                    >
                      {branch.directions}
                    </p>
                  </div>
                )}

                {query && (
                  <a
                    href={mapHref(query)}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="t-label mt-3 inline-flex items-center gap-1.5 border-b border-rule pb-0.5 text-brown-2 transition-colors duration-[140ms] hover:border-brown hover:text-brown"
                  >
                    {tr("place.map")}
                    <ArrowForwardIcon size={12} />
                  </a>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
