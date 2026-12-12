import { toast } from "sonner";
import api from "@/lib/axios";
import { canAccessSupplierDashboard, getAuthToken } from "@/stores/authStore";

const AUTH_REQUEST_OPTIONS = {
  skipGlobalErrorHandler: true,
  // Do not replay a sign-in. The interceptor retries network/timeout errors,
  // which is right for a list fetch and wrong here: a retried POST /auth/login
  // submits the same wrong password again, spends three seconds before the user
  // sees anything, and burns the 20-per-15-minute `/auth` budget on one click.
  skipRetry: true,
};

async function fetchSupplierStatusPayload(authToken) {
  if (!authToken) {
    return null;
  }

  try {
    const response = await api.get("/suppliers/application/status", {
      skipGlobalErrorHandler: true,
      headers: {
        Authorization: `Bearer ${authToken}`,
      },
    });
    return response.data?.data || null;
  } catch {
    return null;
  }
}

export async function loadSupplierProfile(authToken = getAuthToken()) {
  const data = await fetchSupplierStatusPayload(authToken);
  const profile = data?.supplierProfile || null;
  if (!profile) return data || null;

  // The endpoint returns the OWNER's business identity alongside the profile.
  // It has to live on the returned object because the shell reads
  // `supplierProfile.logoUrl` — and a team member's own account has no logo,
  // name or join date of its own. Dropping these fields left every team
  // member's sidebar card showing an initial instead of the company logo.
  return {
    ...profile,
    logoUrl: data.logoUrl ?? profile.logoUrl ?? null,
    businessName: data.businessName ?? profile.businessName ?? null,
    supplierSince: data.supplierSince ?? profile.supplierSince ?? null,
  };
}

/**
 * The supplier profile plus the per-operator verification requirements
 * (`verificationRequirements`), which drive the dynamic Verification page.
 */
export async function loadSupplierVerification(authToken = getAuthToken()) {
  const data = await fetchSupplierStatusPayload(authToken);
  return {
    profile: data?.supplierProfile || null,
    requirements: data?.verificationRequirements || null,
  };
}

/**
 * The same payload, but it THROWS when the request fails.
 *
 * `loadSupplierVerification` swallows failures (the route guard must not lock
 * anyone out over a hiccup), which made the Verification page render "No
 * documents required for your type" and "All clear" out of a failed fetch —
 * a supplier would read that as "I am compliant" while nobody knew. The KYC
 * page must distinguish "nothing required" from "we could not find out".
 */
export async function fetchSupplierVerification(authToken = getAuthToken()) {
  const response = await api.get("/suppliers/application/status", {
    skipGlobalErrorHandler: true,
    ...(authToken ? { headers: { Authorization: `Bearer ${authToken}` } } : {}),
  });
  const data = response.data?.data || null;
  return {
    profile: data?.supplierProfile || data || null,
    requirements: data?.verificationRequirements || null,
  };
}

export async function requestPasswordReset(email) {
  const response = await api.post(
    "/auth/forgot-password",
    { email },
    AUTH_REQUEST_OPTIONS
  );
  return response.data;
}

export async function resetPasswordWithToken(token, password) {
  const response = await api.post(
    "/auth/reset-password",
    { token, password },
    AUTH_REQUEST_OPTIONS
  );
  return response.data;
}

/** Set a password for a Google-only account (or change one, with the current password). */
export async function setAccountPassword(newPassword, currentPassword) {
  const response = await api.post(
    "/auth/set-password",
    currentPassword ? { newPassword, currentPassword } : { newPassword },
    AUTH_REQUEST_OPTIONS
  );
  return response.data;
}

/**
 * Ask which sign-in step this address needs.
 *
 * Returns `{ state }` — `password`, `google_only` or `new`. The server sends no
 * profile and no token, so this cannot be used to read an account; the only
 * thing it reveals is which credential the address already has, which the
 * sign-in flow cannot route without.
 */
export async function identifyAccount(email) {
  const response = await api.post(
    "/auth/identify",
    { email },
    AUTH_REQUEST_OPTIONS
  );
  return response.data?.data || response.data;
}

export async function loginWithEmail(email, password) {
  const response = await api.post(
    "/auth/login",
    { email, password },
    AUTH_REQUEST_OPTIONS
  );

  return response.data?.data || response.data;
}

export async function fetchCurrentUser(token) {
  const config = { skipGlobalErrorHandler: true };
  if (token) {
    config.headers = { Authorization: `Bearer ${token}` };
  }
  const response = await api.get("/users/me", config);
  return response.data?.data?.user || null;
}

export function getSupplierLoginToast(supplierProfile, user) {
  const name = user?.name || user?.email || "there";
  const status = supplierProfile?.status;

  if (canAccessSupplierDashboard(supplierProfile)) {
    if (status === "ACTIVE") {
      return {
        type: "success",
        message: `Welcome back, ${name}! Your supplier account is active.`,
      };
    }

    return {
      type: "success",
      message: `Welcome back, ${name}! Your supplier account has been approved.`,
    };
  }

  if (!supplierProfile) {
    return {
      type: "success",
      message: `Welcome back, ${name}! Signed in successfully.`,
    };
  }

  if (status === "PENDING" || status === "UNDER_REVIEW") {
    return {
      type: "success",
      message: `Welcome back, ${name}! Your supplier application is being reviewed.`,
    };
  }

  if (status === "REJECTED") {
    return {
      type: "warning",
      message: "Signed in, but your supplier application was not approved.",
    };
  }

  if (status === "SUSPENDED") {
    return {
      type: "error",
      message: "Your supplier account is suspended. Please contact support.",
    };
  }

  return {
    type: "success",
    message: `Welcome back, ${name}! Signed in successfully.`,
  };
}

let lastToastTime = 0;

export function showSupplierLoginToast(supplierProfile, user) {
  const now = Date.now();
  if (now - lastToastTime < 5000) return;
  lastToastTime = now;

  const { type, message } = getSupplierLoginToast(supplierProfile, user);

  if (type === "success") {
    toast.success(message);
  } else if (type === "warning") {
    toast.warning(message);
  } else if (type === "error") {
    toast.error(message);
  } else {
    toast.info(message);
  }
}

export async function loginWithGoogleOneTap(credential) {
  const response = await api.post("/auth/google/onetap", { credential }, {
    skipGlobalErrorHandler: true,
  });
  return response.data?.data || response.data;
}

export function getLoginErrorMessage(error) {
  return (
    error?.response?.data?.message ||
    error?.response?.data?.error ||
    error?.message ||
    "Sign in failed. Please try again."
  );
}
