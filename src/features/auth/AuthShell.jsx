import wordmark from "@/assets/travio-ghana-wordmark.png";

const STOREFRONT_URL = "https://www.travioghana.com";

/** The icon chip is the only place a status colour is allowed. */
const ICON_TONES = {
  primary: "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100",
  amber: "bg-amber-50 text-amber-600 ring-1 ring-amber-100",
  red: "bg-red-50 text-red-600 ring-1 ring-red-100",
};

/**
 * The one shell every auth screen renders inside.
 *
 * Login, forgot-password, reset-password and the OAuth callback each used to
 * build their own page, so the product had three cards, three logo treatments
 * and three focus conventions. This is the fourth and only one.
 *
 * One column, centred, at every width: the wordmark sits above the card, the
 * card holds the form, and the links live under it. No side panel, no split —
 * a supplier signs in on a laptop between bookings and on a phone at a
 * pickup, and both get the same screen.
 *
 * The wordmark links to the public site, not `/`: nobody is signed in on this
 * screen, and `/` would bounce them straight back here.
 */
export default function AuthShell({
  icon: Icon,
  iconTone = "primary",
  iconClassName = "",
  title,
  subtitle,
  children,
  footer,
  titleId = "auth-heading",
}) {
  return (
    <div className="flex min-h-[100dvh] flex-col items-center justify-center bg-slate-50 px-4 py-10 sm:px-6">
      <div className="w-full max-w-[440px]">
        <a
          href={STOREFRONT_URL}
          className="mx-auto mb-6 flex w-fit sm:mb-8 rounded-lg p-1 transition-opacity hover:opacity-70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/40 focus-visible:ring-offset-2"
        >
          <img
            src={wordmark}
            alt="Travio Ghana, an Expedition-Go Tours company"
            className="h-12 w-auto sm:h-14 lg:h-16"
          />
        </a>

        <main className="rounded-[20px] border border-slate-200/80 bg-white p-6 shadow-[0_1px_2px_rgba(16,24,40,0.05),0_18px_40px_-24px_rgba(16,24,40,0.28)] sm:rounded-[22px] sm:p-8 lg:p-9">
          {Icon && (
            <div
              className={`mb-5 flex h-10 w-10 items-center justify-center rounded-xl sm:h-11 sm:w-11 ${
                ICON_TONES[iconTone] || ICON_TONES.primary
              }`}
            >
              <Icon size={20} className={iconClassName} aria-hidden="true" />
            </div>
          )}

          {title && (
            <h1
              id={titleId}
              className="text-[24px] font-bold leading-[1.28] tracking-[-0.03em] text-slate-900 sm:text-[27px] lg:text-[29px]"
            >
              {title}
            </h1>
          )}

          {subtitle && (
            <p className="mt-2 text-[12px] leading-[19px] text-slate-500 min-[360px]:text-[13px] min-[360px]:leading-[21px] sm:mt-2.5 sm:text-[14px] sm:leading-6">
              {subtitle}
            </p>
          )}

          <div className={title ? "mt-7 sm:mt-8" : "mt-0"}>{children}</div>
        </main>

        {footer && (
          <div className="mt-5 text-center text-[11.5px] leading-5 text-slate-500 sm:text-[12px]">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
