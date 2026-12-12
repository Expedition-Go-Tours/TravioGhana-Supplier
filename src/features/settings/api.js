import api from "@/lib/axios";

export async function fetchCurrentUser() {
  const response = await api.get("/users/me", { skipGlobalErrorHandler: true });
  return response.data?.data?.user || null;
}

export function updateCurrentUser(data) {
  return api.patch("/users/updateMe", data, { skipGlobalErrorHandler: true });
}

export async function uploadSupplierLogo(formData) {
  const response = await api.post("/suppliers/logo", formData, {
    headers: { "Content-Type": "multipart/form-data" },
    skipGlobalErrorHandler: true,
  });
  return response.data?.data || null;
}

/**
 * Clear the BUSINESS logo. Separate from PATCH /users/updateMe: that updates
 * the viewer's own account, which for a team member is not the business.
 */
export async function deleteSupplierLogo() {
  const response = await api.delete("/suppliers/logo", { skipGlobalErrorHandler: true });
  return response.data?.data || null;
}

export async function fetchBusinessProfile() {
  const response = await api.get("/suppliers/settings/business-profile", { skipGlobalErrorHandler: true });
  return response.data?.data || null;
}

export async function updateBusinessProfile(data) {
  const response = await api.patch("/suppliers/settings/business-profile", data, { skipGlobalErrorHandler: true });
  return response.data?.data || null;
}

export async function fetchNotificationPreferences() {
  const response = await api.get("/suppliers/settings/notification-preferences", { skipGlobalErrorHandler: true });
  return response.data?.data || null;
}

export async function updateNotificationPreferences(data) {
  const response = await api.put("/suppliers/settings/notification-preferences", data, { skipGlobalErrorHandler: true });
  return response.data?.data || null;
}

export async function fetchNotificationRecipients() {
  const response = await api.get("/suppliers/settings/notification-recipients", { skipGlobalErrorHandler: true });
  return response.data?.data?.recipients || [];
}

export async function addNotificationRecipient(data) {
  const response = await api.post("/suppliers/settings/notification-recipients", data, { skipGlobalErrorHandler: true });
  return response.data?.data?.recipient || null;
}

export async function updateNotificationRecipient(id, data) {
  const response = await api.patch(`/suppliers/settings/notification-recipients/${id}`, data, { skipGlobalErrorHandler: true });
  return response.data?.data?.recipient || null;
}

export async function resendNotificationRecipient(id) {
  const response = await api.post(`/suppliers/settings/notification-recipients/${id}/resend`, {}, { skipGlobalErrorHandler: true });
  return response.data?.data?.recipient || null;
}

export async function removeNotificationRecipient(id) {
  await api.delete(`/suppliers/settings/notification-recipients/${id}`, { skipGlobalErrorHandler: true });
}

export async function fetchTaxInfo() {
  const response = await api.get("/suppliers/settings/tax-info", { skipGlobalErrorHandler: true });
  return response.data?.data || null;
}

export async function updateTaxInfo(data) {
  const response = await api.patch("/suppliers/settings/tax-info", data, { skipGlobalErrorHandler: true });
  return response.data?.data || null;
}

export async function fetchBookingRules() {
  const response = await api.get("/suppliers/settings/booking-rules", { skipGlobalErrorHandler: true });
  return response.data?.data || null;
}

export async function updateBookingRules(data) {
  const response = await api.put("/suppliers/settings/booking-rules", data, { skipGlobalErrorHandler: true });
  return response.data?.data || null;
}

export async function fetchTeamMembers() {
  const response = await api.get("/suppliers/settings/team/members", { skipGlobalErrorHandler: true });
  return response.data?.data?.members || [];
}

export async function inviteTeamMember(data) {
  const response = await api.post("/suppliers/settings/team/invite", data, { skipGlobalErrorHandler: true });
  // emailSent is false when the invitation row was created but the mail
  // provider failed — the caller must surface that instead of "sent".
  return {
    member: response.data?.data?.member || null,
    emailSent: response.data?.data?.emailSent !== false,
    message: response.data?.message,
  };
}

export async function resendInvite(email) {
  const response = await api.post("/suppliers/settings/team/invite/resend", { email }, { skipGlobalErrorHandler: true });
  return {
    emailSent: response.data?.data?.emailSent !== false,
    message: response.data?.message,
  };
}

export async function removeTeamMember(id) {
  return api.delete(`/suppliers/settings/team/members/${id}`, { skipGlobalErrorHandler: true });
}

export async function revokeTeamInvite(id) {
  // Cancels a pending invitation (keeps the row, emails the invitee).
  return api.delete(`/suppliers/settings/team/invite/${id}`, { skipGlobalErrorHandler: true });
}

/**
 * Update a member's roles. Accepts an array (up to 2) or a single role string;
 * `role` is sent as well so the request still works against an older API.
 */
export async function updateTeamMemberRole(id, roles) {
  const list = Array.isArray(roles) ? roles : [roles];
  return api.patch(
    `/suppliers/settings/team/members/${id}/role`,
    { roles: list, role: list[0] },
    { skipGlobalErrorHandler: true },
  );
}

export async function directAddTeamMember(data) {
  const response = await api.post("/suppliers/settings/team/direct-add", data, { skipGlobalErrorHandler: true });
  return response.data?.data?.member || null;
}

export async function fetchInviteDetails(token) {
  // The invitee has no session yet — that is the whole point of the link. The
  // auth guard cancels this in the browser before it is sent, so an expired or
  // revoked invitation rendered as "check your connection".
  const response = await api.get(`/suppliers/settings/team/invite/${token}`, {
    skipGlobalErrorHandler: true,
    skipAuthGuard: true,
  });
  return response.data?.data || null;
}

/**
 * Create the invitee's own account from the invitation.
 *
 * The email is deliberately NOT sent: the backend reads it from the token, so
 * a forwarded link can never mint an account for a different address.
 */
export async function registerInvite(token, { name, password }) {
  // Signed out by definition: the invitation has not minted their account yet.
  const response = await api.post(
    `/suppliers/settings/team/invite/${token}/register`,
    { name, password },
    { skipGlobalErrorHandler: true, skipAuthGuard: true },
  );
  return response.data?.data || null;
}

export async function acceptInvite(token) {
  const response = await api.post(
    `/suppliers/settings/team/invite/${token}/accept`,
    {},
    { skipGlobalErrorHandler: true, skipAuthGuard: true },
  );
  return response.data?.data || null;
}

export async function declineInvite(token) {
  return api.post(
    `/suppliers/settings/team/invite/${token}/decline`,
    {},
    { skipGlobalErrorHandler: true, skipAuthGuard: true },
  );
}

/** A copyable invite URL for owners who send links over WhatsApp. */
export async function fetchInviteLink(memberId) {
  const response = await api.get(`/suppliers/settings/team/invite/${memberId}/link`, { skipGlobalErrorHandler: true });
  return response.data?.data || null;
}

// Payout functions are shared from the finance feature to avoid duplication.
export { fetchPayoutMethods, createPayoutMethod, deletePayoutMethod, fetchPayouts, fetchPayoutSettings, fetchFinanceSummary } from "@/features/finance/api";

export async function fetchTeamPermissionCatalog() {
  const response = await api.get("/suppliers/settings/team/permissions", { skipGlobalErrorHandler: true });
  return response.data?.data || null;
}

export async function fetchTeamRoles() {
  const response = await api.get("/suppliers/settings/team/roles", { skipGlobalErrorHandler: true });
  return response.data?.data?.roles || [];
}

export async function createTeamRole(data) {
  const response = await api.post("/suppliers/settings/team/roles", data, { skipGlobalErrorHandler: true });
  return response.data?.data?.role || null;
}

export async function updateTeamRole(id, data) {
  const response = await api.patch(`/suppliers/settings/team/roles/${id}`, data, { skipGlobalErrorHandler: true });
  return response.data?.data?.role || null;
}

export async function archiveTeamRole(id) {
  return api.post(`/suppliers/settings/team/roles/${id}/archive`, {}, { skipGlobalErrorHandler: true });
}

export async function updateTeamMemberRoles(id, { roles, customRoleIds }) {
  const list = Array.isArray(roles) ? roles : [];
  return api.patch(
    `/suppliers/settings/team/members/${id}/roles`,
    { roles: list, role: list[0], customRoleIds },
    { skipGlobalErrorHandler: true },
  );
}

export async function updateTeamMemberAccess(id, data) {
  const response = await api.patch(
    `/suppliers/settings/team/members/${id}/access`,
    data,
    { skipGlobalErrorHandler: true },
  );
  return response.data?.data?.member || null;
}
