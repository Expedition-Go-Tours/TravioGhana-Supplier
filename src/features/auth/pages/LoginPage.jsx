import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { AlertCircle, Eye, EyeOff, Loader2, Lock, Mail, ShieldCheck } from "lucide-react";
import { GoogleOAuthProvider, useGoogleOneTapLogin } from "@react-oauth/google";
import AuthShell from "@/features/auth/AuthShell";
import { useSupplierLogin } from "@/features/auth/hooks/useSupplierLogin";
import { identifyAccount, loginWithGoogleOneTap } from "@/features/auth/api";
import { getSignInErrorMessage } from "@/features/auth/signInErrors";
import config from "@/config";

const googleClientId = config.google.clientId;

// Only used to reject an obviously malformed address before the request. The
// backend is the authority on whether an account exists, and it answers the
// same way for every address it has never seen.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const STOREFRONT = "https://www.travioghana.com";

function OneTapHandler({ onSuccess }) {
  useGoogleOneTapLogin({
    onSuccess: async (credentialResponse) => {
      const credential = credentialResponse.credential;
      if (!credential) return;
      await onSuccess(credential);
    },
    onError: () => {},
    // An identity prompt that cannot be dismissed sits on top of the form the
    // user came here to fill in. The admin sign-in already allows dismissal.
    cancel_on_tap_outside: true,
  });

  return null;
}

const CONTROL =
  "h-[52px] w-full rounded-xl text-[15px] transition-[background-color,border-color,box-shadow,transform] duration-150 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60";

const INPUT = `${CONTROL} border bg-white pl-11 pr-3.5 text-[16px] text-slate-900 placeholder:text-slate-400 shadow-[0_1px_2px_rgba(15,23,42,0.04)] disabled:bg-slate-50 sm:text-[15px]`;

/**
 * The border carries the focus state, not the ring.
 *
 * A 20%-opacity ring on white is about 1.4:1, which is decoration, not an
 * indicator. The border goes to emerald-600 (#059669, 3.8:1 on white) which
 * clears the 3:1 focus-appearance minimum on its own; the ring only widens the
 * target.
 */
function fieldBorder(hasError) {
  return hasError
    ? "border-red-300 hover:border-red-400 focus:border-red-400"
    : "border-slate-200 hover:border-slate-300 focus:border-emerald-600";
}

const SUBTITLES = {
  email: "Manage your tours, bookings and payouts.",
  password: "Enter your password to continue.",
  google: "This account signs in with Google.",
};

/**
 * Sign-in, in two steps.
 *
 * The backend has had `POST /auth/identify` for a while: post an address, get
 * back the one thing the client needs to render next — `password`,
 * `google_only` or `new`. This page never used it, so a Google-only account
 * landed on a password box that could not work, and the only way to find out
 * was to fail. Asking for the address first means the second step is always
 * the step that can succeed, and the address stays visible above it so nobody
 * signs into the wrong account.
 */
export default function LoginPage() {
  const {
    completeLoginWithEmail,
    completeLoginFromToken,
    loading,
    error,
    setError,
  } = useSupplierLogin();
  const [searchParams] = useSearchParams();
  const redirect = searchParams.get("redirect");

  // "email" → address only. "password" → address + password. "google" → the
  // address belongs to a social account, so only the Google button applies.
  const [step, setStep] = useState("email");

  const [email, setEmail] = useState(() => searchParams.get("email") || "");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [checking, setChecking] = useState(false);
  const [notice, setNotice] = useState("");
  const [fieldErrors, setFieldErrors] = useState({});

  const emailRef = useRef(null);
  const passwordRef = useRef(null);
  const errorRef = useRef(null);

  useEffect(() => {
    document.title = "Sign in | Travio Ghana Supplier";
  }, []);

  useEffect(() => {
    if (redirect) {
      localStorage.setItem("auth_return_url", redirect);
    }
  }, [redirect]);

  // A failed sign-in must reach the person who cannot see the red box.
  useEffect(() => {
    if (error) errorRef.current?.focus();
  }, [error]);

  // Move the caret with the step, so keyboard users are never left behind on a
  // field that was just unmounted. Runs on a step CHANGE only: on first mount
  // this would race the error effect above and pull focus off an alert that
  // arrived with the page.
  const previousStep = useRef(step);
  useEffect(() => {
    if (previousStep.current === step) return;
    previousStep.current = step;

    if (step === "password") passwordRef.current?.focus();
    if (step === "email") emailRef.current?.focus();
  }, [step]);

  useEffect(() => {
    const onPageShow = (e) => {
      if (e.persisted) setGoogleLoading(false);
    };
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, []);

  const busy = loading || googleLoading || checking;

  const handleOneTapSuccess = useCallback(
    async (credential) => {
      setGoogleLoading(true);
      setError("");

      try {
        const data = await loginWithGoogleOneTap(credential);
        const { accessToken, refreshToken } = data;

        if (refreshToken) {
          localStorage.setItem("refresh_token", refreshToken);
        }

        await completeLoginFromToken(accessToken, refreshToken);
      } catch (err) {
        setError(getSignInErrorMessage(err));
        setGoogleLoading(false);
      }
    },
    [completeLoginFromToken, setError]
  );

  const handleGoogleSignIn = () => {
    setError("");
    setGoogleLoading(true);
    try {
      const baseUrl = config.api.baseURL;
      const state = encodeURIComponent(window.location.origin);
      window.location.href = `${baseUrl}/auth/google?state=${state}`;
    } catch {
      setGoogleLoading(false);
    }
  };

  async function identify() {
    const cleanEmail = email.trim();

    if (!cleanEmail) {
      setFieldErrors({ email: "Enter your email address." });
      emailRef.current?.focus();
      return;
    }
    if (!EMAIL_RE.test(cleanEmail)) {
      setFieldErrors({ email: "Enter a valid email address." });
      emailRef.current?.focus();
      return;
    }

    setFieldErrors({});
    setChecking(true);

    try {
      const data = await identifyAccount(cleanEmail);
      const state = data?.state;

      if (state === "password") {
        setStep("password");
        return;
      }
      if (state === "google_only") {
        setStep("google");
        return;
      }

      // "new" — and anything the API has not taught us yet. Never claim the
      // address is unregistered beyond what the server actually said.
      setNotice(
        "We could not find an account for that email address. If you are new, apply to become a supplier below."
      );
    } catch (err) {
      setError(getSignInErrorMessage(err));
    } finally {
      setChecking(false);
    }
  }

  async function signInWithPassword() {
    if (!password) {
      setFieldErrors({ password: "Enter your password." });
      passwordRef.current?.focus();
      return;
    }

    setFieldErrors({});

    try {
      await completeLoginWithEmail(email.trim(), password);
    } catch {
      // The hook already set the message; see useSupplierLogin.
    }
  }

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (busy || step === "google") return;

    setError("");
    setNotice("");

    if (step === "email") await identify();
    else await signInWithPassword();
  };

  const backToEmail = () => {
    setStep("email");
    setPassword("");
    setFieldErrors({});
    setNotice("");
    setError("");
  };

  return (
    <GoogleOAuthProvider clientId={googleClientId}>
      <OneTapHandler onSuccess={handleOneTapSuccess} />

      <AuthShell
        title="Supplier sign in"
        subtitle={SUBTITLES[step]}
        footer={
          <>
            <p>
              New to Travio Ghana?{" "}
              <a
                href="https://www.travioghana.com/supplier/register"
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-emerald-700 underline-offset-2 transition-colors hover:text-emerald-800 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/40"
              >
                Apply to become a supplier
              </a>
            </p>
            <p className="mt-3 flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
              <a
                href={`${STOREFRONT}/help-centre`}
                target="_blank"
                rel="noopener noreferrer"
                className="underline-offset-2 transition-colors hover:text-slate-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/40"
              >
                Get help
              </a>
              <span aria-hidden="true">·</span>
              <a
                href={`${STOREFRONT}/supplier-terms`}
                target="_blank"
                rel="noopener noreferrer"
                className="underline-offset-2 transition-colors hover:text-slate-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/40"
              >
                Supplier terms
              </a>
              <span aria-hidden="true">·</span>
              <a
                href={`${STOREFRONT}/privacy-policy`}
                target="_blank"
                rel="noopener noreferrer"
                className="underline-offset-2 transition-colors hover:text-slate-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/40"
              >
                Privacy
              </a>
            </p>
            <p className="mt-2 text-[11px] text-slate-500">
              Looking to book a tour?
              <span aria-hidden="true"> · </span>
              <a
                href={STOREFRONT}
                className="underline-offset-2 transition-colors hover:text-slate-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/40"
              >
                travioghana.com
              </a>
            </p>
          </>
        }
      >
        {error && (
          <div
            ref={errorRef}
            tabIndex={-1}
            role="alert"
            className="mb-5 flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-3 text-[12.5px] leading-5 text-red-700 outline-none focus-visible:ring-2 focus-visible:ring-red-400/40 sm:text-[13px]"
          >
            <AlertCircle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {notice && (
          <p
            role="status"
            className="mb-5 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-3 text-[12.5px] leading-5 text-slate-600 sm:text-[13px]"
          >
            {notice}
          </p>
        )}

        {step !== "email" && (
          <div className="mb-5 flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5">
            <p className="min-w-0 truncate text-[13px] font-medium text-slate-700">
              {email.trim()}
            </p>
            <button
              type="button"
              onClick={backToEmail}
              disabled={busy}
              className="shrink-0 rounded-md px-1 text-xs font-semibold text-emerald-700 transition-colors hover:text-emerald-800 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/40 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
            >
              Change email
            </button>
          </div>
        )}

        <form onSubmit={handleSubmit} noValidate className="space-y-5">
          {step === "email" && (
            <div>
              <label
                htmlFor="email"
                className="mb-2 block text-[12.5px] font-medium text-slate-700 sm:text-[13px]"
              >
                Email address
              </label>
              <div className="relative">
                <Mail
                  size={17}
                  className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  ref={emailRef}
                  id="email"
                  type="email"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (fieldErrors.email) {
                      setFieldErrors((prev) => ({ ...prev, email: undefined }));
                    }
                  }}
                  placeholder="you@example.com"
                  autoComplete="email"
                  autoFocus
                  spellCheck={false}
                  autoCapitalize="none"
                  inputMode="email"
                  disabled={busy}
                  aria-invalid={fieldErrors.email ? "true" : undefined}
                  aria-describedby={fieldErrors.email ? "email-error" : undefined}
                  className={`${INPUT} ${fieldBorder(fieldErrors.email)}`}
                />
              </div>
              {fieldErrors.email && (
                <p id="email-error" className="mt-2 text-[12px] leading-4 text-red-600">
                  {fieldErrors.email}
                </p>
              )}
            </div>
          )}

          {step === "password" && (
            <div>
              <label
                htmlFor="password"
                className="mb-2 block text-[12.5px] font-medium text-slate-700 sm:text-[13px]"
              >
                Password
              </label>
              <div className="relative">
                <Lock
                  size={17}
                  className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  ref={passwordRef}
                  id="password"
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (fieldErrors.password) {
                      setFieldErrors((prev) => ({ ...prev, password: undefined }));
                    }
                  }}
                  placeholder="Enter your password"
                  autoComplete="current-password"
                  disabled={busy}
                  aria-invalid={fieldErrors.password ? "true" : undefined}
                  aria-describedby={
                    fieldErrors.password ? "password-error" : undefined
                  }
                  className={`${INPUT} pr-12 ${fieldBorder(fieldErrors.password)}`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-md p-2 text-slate-400 transition-colors hover:text-slate-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/40"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </div>
              {fieldErrors.password && (
                <p id="password-error" className="mt-2 text-[12px] leading-4 text-red-600">
                  {fieldErrors.password}
                </p>
              )}
              <p className="mt-2.5 text-right">
                <Link
                  to={`/forgot-password${
                    email.trim()
                      ? `?email=${encodeURIComponent(email.trim())}`
                      : ""
                  }`}
                  className="rounded-md text-xs font-semibold text-emerald-700 transition-colors hover:text-emerald-800 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/40"
                >
                  Forgot password?
                </Link>
              </p>
            </div>
          )}

          {step !== "google" && (
            <button
              type="submit"
              disabled={busy}
              className={`${CONTROL} mt-1 flex items-center justify-center gap-2 bg-emerald-700 font-semibold text-white shadow-sm shadow-slate-900/10 hover:bg-emerald-800 active:translate-y-px focus-visible:ring-2 focus-visible:ring-emerald-700/40 focus-visible:ring-offset-2`}
            >
              {busy && (
                <Loader2 size={17} className="animate-spin" aria-hidden="true" />
              )}
              {step === "email"
                ? checking
                  ? "Checking..."
                  : "Continue"
                : loading
                  ? "Signing in..."
                  : "Sign in"}
            </button>
          )}
        </form>

        {step === "google" ? (
          <div className="mb-6" />
        ) : (
          <div className="my-6 flex items-center gap-3">
            <span className="h-px flex-1 bg-slate-200" aria-hidden="true" />
            <span className="text-[12px] text-slate-400">or continue with</span>
            <span className="h-px flex-1 bg-slate-200" aria-hidden="true" />
          </div>
        )}

        <button
          type="button"
          onClick={handleGoogleSignIn}
          disabled={busy}
          className={`${CONTROL} flex items-center justify-center gap-3 border border-slate-200 bg-white font-medium text-slate-700 shadow-[0_1px_2px_rgba(15,23,42,0.04)] hover:border-slate-300 hover:bg-slate-50 active:translate-y-px focus-visible:ring-2 focus-visible:ring-emerald-600/30 focus-visible:ring-offset-2`}
        >
          {googleLoading ? (
            <Loader2
              size={18}
              className="animate-spin text-emerald-700"
              aria-hidden="true"
            />
          ) : (
            <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
              <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z" />
              <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
              <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
              <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
            </svg>
          )}
          {googleLoading
            ? "Redirecting..."
            : step === "google"
              ? "Continue with Google"
              : "Sign in with Google"}
        </button>

        <p className="mt-7 flex items-start justify-center gap-1.5 text-[11px] leading-[1.45] text-slate-400">
          <ShieldCheck
            size={13}
            className="mt-px shrink-0 text-slate-400"
            aria-hidden="true"
          />
          <span className="text-left">
            <span className="block font-medium text-slate-600">
              Bookmark supplier.travioghana.com
            </span>
            <span className="block">We never ask for your password by email.</span>
          </span>
        </p>
      </AuthShell>
    </GoogleOAuthProvider>
  );
}
