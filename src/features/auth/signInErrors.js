/**
 * Copy for a failed email/password sign-in.
 *
 * The backend sends three deliberate 401s where the credentials were not
 * wrong — the account simply cannot sign in this way. A generic "Email or
 * password is incorrect." is a dead end there: a Google-only user is stuck on
 * a password box with no idea the button they need is right next to it.
 *
 * Everything else stays generic. Never say which of the two credentials was
 * wrong, and never echo a server string that is not on this list.
 */

const SAFE_SIGN_IN_MESSAGES = {
  "This account uses social login. Please sign in with Google.":
    "This account uses Google sign-in. Use Continue with Google below — the password box cannot work for this account.",
  "Password not set. Please use the forgot password option to create one.":
    "This account has no password yet. Use Forgot password? to set one, then sign in with it.",
  "Account has been deactivated":
    "This account has been deactivated. Contact an administrator if you think this is a mistake.",
}

export function getSignInErrorMessage(error) {
  const status = error?.response?.status
  const serverMessage = error?.response?.data?.message

  // Axios has no response to read when the request never left the tab. Its
  // own `message` is the literal string "Network Error", which is not a
  // sentence a supplier should be shown.
  if (!error?.response) {
    if (
      error?.code === "ERR_NETWORK" ||
      error?.code === "ECONNABORTED" ||
      /network|timeout/i.test(error?.message || "")
    ) {
      return "We cannot reach Travio Ghana right now. Check your connection and try again."
    }
    return "Something went wrong. Please try again."
  }

  if (status === 429) {
    return "Too many attempts. Wait a few minutes, then try again."
  }

  if (status === 401) {
    return (serverMessage && SAFE_SIGN_IN_MESSAGES[serverMessage]) || "Email or password is incorrect."
  }

  // A 5xx from the API is our problem, not the supplier's password. Prefer the
  // sentence the server wrote; fall back to ours when it sent none.
  if (status >= 500) {
    return (
      serverMessage ||
      "Travio Ghana is having trouble right now. Try again in a moment."
    )
  }

  return (
    serverMessage ||
    error?.response?.data?.error ||
    "Sign in failed. Please try again."
  )
}
