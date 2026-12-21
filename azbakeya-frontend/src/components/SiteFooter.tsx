import { allChannels } from "@/lib/site-contact";
import { FooterBody } from "@/components/FooterBody";

/**
 * The footer's channels come from the host's environment, which only the server can read, so this
 * component reads them and the body renders the words in the page's language.
 */
export function SiteFooter() {
  return <FooterBody channels={allChannels()} />;
}
