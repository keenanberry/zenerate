import { cookies, headers } from "next/headers";
import { DISMISS_COOKIE, isDismissed } from "./dismissal";
import { detectInstallPlatform } from "./platform";

/**
 * The Library's install card, decided on the server so it is in the first
 * paint and nothing below it moves: the platform from the user agent, the
 * dismissal from its cookie. The server cannot see the installed app; the
 * card hides itself there with CSS. The Library and its loading state both
 * read it, so the card is in place before the Library's data arrives.
 */
export async function installCardState() {
  const [requestHeaders, cookieStore] = await Promise.all([headers(), cookies()]);
  return {
    platform: detectInstallPlatform({
      userAgent: requestHeaders.get("user-agent") ?? "",
      displayModeStandalone: false,
    }),
    dismissed: isDismissed(cookieStore.get(DISMISS_COOKIE)?.value, Date.now()),
  };
}
