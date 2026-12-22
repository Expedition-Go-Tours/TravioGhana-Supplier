import { useCallback, useContext, useEffect, useRef, useState } from "react";
import {
  X,
  Loader2,
  AlertTriangle,
  RefreshCw,
  MessageCircle,
  CalendarDays,
  Users,
  Mail,
  Phone,
  MapPinned,
  CreditCard,
  Check,
  Ban,
  Star,
  StickyNote,
  CheckCircle2,
  Undo2,
} from "lucide-react";
import { toast } from "sonner";
import { motion, useReducedMotion } from "framer-motion";
import { addDays } from "date-fns";
import { PANEL_SPRING } from "@/lib/motion";
import StatusBadge from "@/components/shared/StatusBadge";
import OptimizedImage from "@/components/shared/OptimizedImage";
import DatePicker from "@/components/forms/DatePicker";
import AmPmTimePicker from "@/components/shared/AmPmTimePicker";
import { BOOKING_STATUSES } from "@/lib/constants";
import { TeamRoleContext } from "@/contexts/teamRoleContext";
import { DENIED_ACTION_REASON } from "@/config/pageAccess";
import {
  formatCurrency,
  formatDate,
  formatTravelDate,
  formatTime,
  cn,
  toActivityDate,
} from "@/lib/utils";
import { formatPickerDate } from "@/lib/datePickerUtils";
import {
  fetchBookingDetail,
  fetchBookingCollections,
  updateBookingNotes,
  rescheduleBooking,
  sendBookingPaymentLink,
  decideCustomerCancellation,
} from "../api";
import { isCancellationClosed } from "../lib/cancellationWindow";
import BookingAttentionPanel, { AttentionBadge } from "./BookingAttention";
import {
  formatPartySummary,
  formatTravelerDetails,
} from "../lib/formatTravelers";
import { pickupDisplay } from "../lib/pickupHelpers";
import useBodyScrollLock from "@/hooks/useBodyScrollLock";
import { describeActionError } from "@/lib/errorHandler";

/**
 * Booking detail panel — the GYG-style slide-over that opens from a booking
 * row. The list rows carry what the list needs; this fetches the booking in
 * full (customer contact, applied offer, the customer's review, cancellation
 * detail) from `GET /supplier/bookings/:id`.
 *
 * Truthfulness rules it must keep:
 *  - a failed fetch shows an error with Retry; it never falls back to a stale
 *    row and calls it "the booking";
 *  - the notes editor is dirty-tracked and only says "Saved" after the server
 *    confirms;
 *  - destructive actions route through the caller's existing handlers so the
 *    cancellation wizard and its approval gate are unchanged.
 */

/**
 * A block of the booking.
 *
 * Deliberately not a card: the drawer is one long document, and ten bordered
 * boxes inside it read as clutter. A tracked micro-label and a hairline do the
 * same job of separation at a fraction of the ink.
 */
function Section({ title, icon: Icon, children }) {
  return (
    <section className="border-b border-slate-100 py-4 last:border-b-0">
      <h3 className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
        {Icon && <Icon size={13} className="text-slate-400" />}
        {title}
      </h3>
      <div className="mt-2.5">{children}</div>
    </section>
  );
}

function Fact({ label, children }) {
  return (
    <div>
      <p className="mb-0.5 text-[11px] text-slate-400">{label}</p>
      <div className="text-sm font-medium text-slate-800">{children}</div>
    </div>
  );
}

function NotesEditor({ booking, onSaved }) {
  const [value, setValue] = useState(booking.supplierNotes || "");
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState(null);
  // The draft is compared against the last SERVER-ACKNOWLEDGED value, not the
  // prop: after a save the caller refetches the booking, and comparing against
  // the freshly-loaded prop would have flipped the label back to "Unsaved
  // changes" the moment the save succeeded.
  const [baseline, setBaseline] = useState(booking.supplierNotes || "");
  const [lastSeenNotes, setLastSeenNotes] = useState(booking.supplierNotes || "");
  if (lastSeenNotes !== (booking.supplierNotes || "")) {
    setLastSeenNotes(booking.supplierNotes || "");
    setBaseline(booking.supplierNotes || "");
  }
  const dirty = value !== baseline;

  const save = useCallback(async () => {
    setSaving(true);
    try {
      await updateBookingNotes(booking.id, value);
      setBaseline(value);
      setSavedAt(new Date());
      toast.success("Note saved");
      onSaved?.();
    } catch (err) {
      toast.error(describeActionError(err, "Couldn't save the note"));
    } finally {
      setSaving(false);
    }
  }, [booking.id, value, onSaved]);

  return (
    <div>
      <label htmlFor="booking-supplier-notes" className="sr-only">
        Supplier notes
      </label>
      <textarea
        id="booking-supplier-notes"
        rows={3}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder="Private notes for your team — the customer never sees these."
        className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-400"
      />
      <div className="flex items-center justify-between gap-2 mt-2">
        <p className="text-xs text-slate-500">
          {dirty
            ? "Unsaved changes"
            : savedAt
              ? `Saved ${savedAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
              : "Only your team can see this."}
        </p>
        <button
          type="button"
          onClick={save}
          disabled={!dirty || saving}
          className={cn(
            "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors",
            dirty && !saving
              ? "bg-emerald-600 text-white hover:bg-emerald-700"
              : "bg-slate-100 text-slate-400 cursor-not-allowed"
          )}
        >
          {saving ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}
          Save note
        </button>
      </div>
    </div>
  );
}

// The earliest date a supplier may move a booking to: tomorrow as a *calendar
// date*, computed at module load because render must stay pure.
const MIN_RESCHEDULE_DATE = formatPickerDate(addDays(new Date(), 1));

/**
 * Move one booking to another date/time.
 *
 * The server owns the rules (same price or no move; capacity without this
 * booking's own travellers; payout still pending) and its refusal is shown as
 * written — the supplier must never be nudged into a move that changes what
 * the customer paid. Two steps, so a date typed into a box cannot fire.
 *
 * The date and time start at the booking's own activity date and time. A move
 * that changes neither is not offered: the server would accept it, re-price it
 * and notify the customer about nothing.
 */
function RescheduleForm({ booking, onMoved, onRefresh }) {
  const currentDate = toActivityDate(booking.travelDate);
  const currentTime = booking.selectedTime || "";
  const [date, setDate] = useState(currentDate);
  const [time, setTime] = useState(currentTime);
  const [reason, setReason] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  const dateIsInWindow = Boolean(date) && date >= MIN_RESCHEDULE_DATE;
  const changed = date !== currentDate || time !== currentTime;
  const canSubmit = dateIsInWindow && changed && !submitting;

  const submit = async () => {
    setSubmitting(true);
    setError(null);
    try {
      const response = await rescheduleBooking(booking.id, {
        travelDate: date,
        selectedTime: time,
        reason,
      });
      const movedBooking = response.data?.data?.booking;
      const movedTo = movedBooking?.travelDate;
      toast.success(
        movedTo
          ? `Booking moved to ${formatDate(movedTo)}`
          : "Booking moved",
      );
      setConfirming(false);
      setReason("");
      // The panel re-keys on the refreshed booking date; keep the field honest
      // in the meantime rather than blanking it.
      if (movedTo) {
        setDate(toActivityDate(movedTo));
        setTime(movedBooking?.selectedTime || "");
      }
      onMoved?.();
    } catch (err) {
      // Never clear the entered date/time/reason on failure. Keep the last
      // server-confirmed booking above untouched and show the refusal inline;
      // an ambiguous network failure can be reconciled by refreshing first.
      const message = err.response?.data?.message || "Failed to move this booking";
      const ambiguous = !err.response;
      setError(
        ambiguous
          ? "We could not confirm whether the move went through. Refresh the booking to see the latest date before trying again."
          : message,
      );
      if (!ambiguous) toast.error(message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label htmlFor="reschedule-date" className="text-xs text-slate-500 block mb-1">
            New activity date
          </label>
          <DatePicker
            id="reschedule-date"
            value={date}
            onChange={setDate}
            minDate={MIN_RESCHEDULE_DATE}
            placeholder="dd/mm/yyyy"
          />
        </div>
        <div>
          <span className="text-xs text-slate-500 block mb-1">
            Start time (optional)
          </span>
          <AmPmTimePicker
            value={time}
            onChange={setTime}
            allowEmpty
            emptyLabel="No start time"
            label="Start time"
          />
        </div>
      </div>

      {!dateIsInWindow ? (
        <p className="mt-2 text-xs font-medium text-amber-700">
          Choose a date from tomorrow onwards.
        </p>
      ) : !changed ? (
        <p className="mt-2 text-xs text-slate-500">
          Pick a different date or time to move this booking.
        </p>
      ) : null}

      <div className="mt-3">
        <label htmlFor="reschedule-reason" className="text-xs text-slate-500 block mb-1">
          Reason (kept in your team notes)
        </label>
        <input
          id="reschedule-reason"
          type="text"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="e.g. vehicle breakdown"
          className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-400"
        />
      </div>

      <p className="mt-2 text-xs text-slate-500">
        The price never changes on a move. If the new date is priced differently,
        the move is refused and you'll see both figures.
      </p>

      {error && (
        <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5" role="alert">
          <p className="text-sm font-medium text-red-800">{error}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={submit}
              disabled={!canSubmit}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white border border-red-200 text-red-800 hover:bg-red-100 disabled:opacity-50"
            >
              {submitting ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />}
              Try again
            </button>
            <button
              type="button"
              onClick={onRefresh || onMoved}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-red-800 hover:bg-red-100"
            >
              <RefreshCw size={12} /> Refresh booking
            </button>
          </div>
        </div>
      )}

      {confirming ? (
        <div className="mt-3 p-3 rounded-lg border border-amber-200 bg-amber-50">
          <p className="text-sm text-amber-900">
            Move booking {booking.bookingNumber} from{" "}
            <strong>{formatTravelDate(booking.travelDate)}</strong>
            {booking.selectedTime ? ` · ${formatTime(booking.selectedTime)}` : ""} to{" "}
            <strong>{formatTravelDate(date)}</strong>
            {time ? ` · ${formatTime(time)}` : ""}?
          </p>
          <p className="text-xs text-amber-800 mt-1">
            The customer is notified straight away.
          </p>
          <div className="flex gap-2 mt-2.5">
            <button
              type="button"
              onClick={submit}
              disabled={!canSubmit}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-semibold bg-emerald-600 text-white hover:bg-emerald-700 disabled:bg-slate-200 disabled:text-slate-400"
            >
              {submitting && <Loader2 size={13} className="animate-spin" />}
              Yes, move it
            </button>
            <button
              type="button"
              onClick={() => setConfirming(false)}
              className="px-3.5 py-2 rounded-lg text-sm font-semibold text-slate-600 hover:bg-white border border-transparent"
            >
              Keep current date
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setConfirming(true)}
          disabled={!canSubmit}
          className="mt-3 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-semibold bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 disabled:text-slate-400 disabled:cursor-not-allowed"
        >
          <CalendarDays size={14} /> Move this booking
        </button>
      )}
    </div>
  );
}

function StatusActions({ booking, onStatusUpdate, isUpdating, onChanged }) {
  const teamRole = useContext(TeamRoleContext);
  const canManage = !teamRole || teamRole.hasPermission?.("bookings.manage") !== false;
  const canRequestRefund = !teamRole || teamRole.hasPermission?.("bookings.refund.request") !== false;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const travelDatePassed = new Date(booking.travelDate) < today;
  const cancellationClosed = isCancellationClosed(booking);
  const payLaterUnpaid =
    booking.paymentTiming === "later" &&
    booking.status === "PENDING" &&
    booking.paymentStatus !== "SUCCEEDED";

  const actions = [];
  if (!canManage) {
    return (
      <p className="text-xs text-slate-500">
        View-only access — managing this booking needs the bookings.manage permission.
      </p>
    );
  }
  if (booking.status === "PENDING") {
    actions.push({
      value: "CONFIRMED",
      label: "Accept booking",
      variant: "primary",
      disabled: payLaterUnpaid || travelDatePassed,
      disabledReason: payLaterUnpaid
        ? "This booking reserves now and pays later — accept it once the charge lands."
        : travelDatePassed
          ? "The activity date has passed; confirm nothing. Cancel it instead."
          : null,
    });
    actions.push({
      value: "CANCELLED",
      label: "Cancel booking",
      variant: "danger",
      disabled: cancellationClosed,
      disabledReason: "Cancellation is closed after the activity start time.",
    });
  } else if (booking.status === "CONFIRMED") {
    actions.push({
      value: "COMPLETED",
      label: "Mark completed",
      variant: "primary",
      disabled: !travelDatePassed,
      disabledReason: "A future booking cannot be marked completed.",
    });
    actions.push({
      value: "NO_SHOW",
      label: "Mark no-show",
      variant: "secondary",
      disabled: !travelDatePassed,
      disabledReason: "No-show can only be recorded after the activity date.",
    });
    actions.push({
      value: "CANCELLED",
      label: "Cancel booking",
      variant: "danger",
      disabled: cancellationClosed,
      disabledReason: "Cancellation is closed after the activity start time.",
    });
  } else if ((booking.status === "COMPLETED" || booking.status === "NO_SHOW") && canRequestRefund) {
    // Post-activity refund: the supplier asks, an admin approves, and the
    // refund is charged to the supplier's balance. Kept in step with the
    // card's actions — the drawer used to have no branch here at all, so a
    // completed booking dead-ended on "no further actions".
    actions.push({
      value: "REFUND_REQUEST",
      label: "Request refund",
      variant: "secondary",
    });
  }

  if (actions.length === 0) {
    return (
      <p className="text-xs text-slate-500">
        No further actions for a {String(booking.status).toLowerCase()} booking.
      </p>
    );
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {actions.map((action) => (
          <div key={action.value} className="contents">
            <button
              type="button"
              disabled={isUpdating || action.disabled}
              title={action.disabled ? action.disabledReason : undefined}
              onClick={async () => {
                await onStatusUpdate(booking.id, action.value);
                onChanged?.();
              }}
              className={cn(
                "inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-semibold transition-colors",
                action.variant === "primary" &&
                  "bg-emerald-600 text-white hover:bg-emerald-700 disabled:bg-slate-200 disabled:text-slate-400",
                action.variant === "secondary" &&
                  "bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 disabled:text-slate-400",
                action.variant === "danger" &&
                  "bg-white border border-red-200 text-red-600 hover:bg-red-50 disabled:text-slate-400"
              )}
            >
              {action.value === "COMPLETED" && <CheckCircle2 size={14} />}
              {action.value === "NO_SHOW" && <Ban size={14} />}
              {action.value === "REFUND_REQUEST" && <Undo2 size={14} />}
              {action.label}
            </button>
          </div>
        ))}
      </div>
      {actions
        .filter((action) => action.disabled && action.disabledReason)
        .map((action) => (
          <p key={action.value} className="text-xs text-slate-500">
            {action.disabledReason}
          </p>
        ))}
    </div>
  );
}

export default function BookingDetailDrawer({
  bookingId,
  onClose,
  onMessageCustomer,
  onStatusUpdate,
  isUpdating,
  onRefresh,
  onPaymentLinkUpdated,
  mutationError,
}) {
  const [booking, setBooking] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const teamRole = useContext(TeamRoleContext);
  const canSeeRevenue = !teamRole
    || teamRole.hasPermission?.("bookings.revenue.view") !== false
    || teamRole.hasPermission?.("earnings.view") !== false;
  const canManage = !teamRole || teamRole.hasPermission?.("bookings.manage") !== false;
  // Messaging needs both the inbox key and the reply key; editors and finance
  // members manage bookings/money but are intentionally kept out of chat.
  const canMessageCustomer = !teamRole
    || (teamRole.hasPermission?.("chat.view") !== false
      && teamRole.hasPermission?.("chat.respond") !== false);
  // The API sends a dash when there is no separate booker, and repeating the
  // lead traveler's own name as "Booked by" says nothing.
  const leadName = (booking?.leadTravelerName || "").trim();
  const bookerName = (booking?.customerName || "").trim();
  const showBooker = Boolean(
    bookerName
    && bookerName !== "—"
    && bookerName !== "-"
    && bookerName.toLowerCase() !== leadName.toLowerCase()
  );
  const closeRef = useRef(null);
  const panelRef = useRef(null);
  const reduceMotion = useReducedMotion();
  // Only the newest fetch may land: the panel can be pointed at another
  // booking (URL navigation) while a load is still out.
  const loadSeqRef = useRef(0);

  const load = useCallback(async ({ silent = false } = {}) => {
    const requestId = ++loadSeqRef.current;
    if (!silent) setLoading(true);
    setError(null);
    try {
      const detail = await fetchBookingDetail(bookingId);
      if (loadSeqRef.current !== requestId) return;
      setBooking(detail);
    } catch (err) {
      if (loadSeqRef.current !== requestId) return;
      setError(err.response?.data?.message || err.message || "Failed to load this booking");
    } finally {
      if (loadSeqRef.current === requestId) setLoading(false);
    }
  }, [bookingId]);

  useEffect(() => {
    // Deferred so the load's first state write is not synchronous in the
    // effect body (react-hooks/set-state-in-effect).
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) load();
    });
    return () => {
      cancelled = true;
    };
  }, [load]);

  const [cancellationDecisionPending, setCancellationDecisionPending] = useState(false);
  const [cancellationDecisionNote, setCancellationDecisionNote] = useState("");
  const currentBookingId = booking?.id;

  const handleCustomerCancellationDecision = useCallback(async (decision) => {
    if (!currentBookingId) return;
    setCancellationDecisionPending(true);
    try {
      await decideCustomerCancellation(
        currentBookingId,
        decision,
        cancellationDecisionNote.trim() || undefined,
      );
      toast.success(
        decision === "APPROVE"
          ? "Cancellation approved — no refund applies."
          : "Cancellation request declined.",
      );
      setCancellationDecisionNote("");
      await load({ silent: true });
      onRefresh?.();
    } catch (err) {
      toast.error(
        err.response?.data?.message
        || err.message
        || "Could not record the cancellation decision.",
      );
    } finally {
      setCancellationDecisionPending(false);
    }
  }, [currentBookingId, cancellationDecisionNote, load, onRefresh]);

  // Dialog semantics: Escape closes, focus starts on the close button and is
  // returned to the trigger by the caller, and the panel traps nothing behind
  // it visually (the overlay is inert to clicks on the page).
  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e) => {
      if (e.key === "Escape") onClose?.();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  // The panel covers the viewport on phones; freeze the list behind it.
  useBodyScrollLock();

  const handlePaymentLinkAction = useCallback(async (payload) => {
    const mode =
      payload.action === "RESEND_PAYMENT_LINK"
        ? "resend"
        : payload.action === "REGENERATE_PAYMENT_LINK"
          ? "regenerate"
          : "create";
    const response = await sendBookingPaymentLink(bookingId, {
      mode,
      sendInChat: payload.sendInChat,
      idempotencyKey: payload.idempotencyKey,
    });
    // The action response is authoritative for delivery state. Re-read the
    // booking before telling the supplier anything else, and never turn a
    // queued email into "paid": only the Stripe webhook settles payment. If
    // the re-read fails, the action still succeeded, so do not report it as a
    // failed send.
    await load({ silent: true }).catch(() => {});
    onPaymentLinkUpdated?.();
    return response.data?.data || {};
  }, [bookingId, load, onPaymentLinkUpdated]);

  const pickup = booking?.pickup || null;
  // A storefront pickup snapshot stores `address` as an object. Never render
  // raw snapshot fields: the shared helper resolves them to strings in the same
  // priority the Pickup Planner uses.
  const pickupInfo = pickupDisplay(pickup);

  // The commission ledger exists only for money the supplier collected
  // offline. It is fetched with the collection history — "recorded as
  // collected" is the money, commission is what the platform is owed on top of
  // it, and the two must never be conflated on screen.
  const [ledger, setLedger] = useState(null);
  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(async () => {
      if (!booking || booking.origin !== "SUPPLIER_CREATED") {
        if (!cancelled) setLedger(null);
        return;
      }
      try {
        const data = await fetchBookingCollections(booking.id);
        if (!cancelled) setLedger(data);
      } catch {
        // A failed read shows "unavailable" rather than a made-up zero.
        if (!cancelled) setLedger({ error: true });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [booking]);

  return (
    <motion.div
      className="fixed inset-0 z-50 flex justify-end"
      initial={{ opacity: 1 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 1, transition: { duration: reduceMotion ? 0 : 0.24 } }}
    >
      <motion.div
        className="absolute inset-0 bg-slate-900/40"
        initial={{ opacity: reduceMotion ? 1 : 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: reduceMotion ? 1 : 0 }}
        transition={{ duration: reduceMotion ? 0 : 0.18 }}
        onClick={onClose}
        aria-hidden="true"
      />
      <motion.div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={`Booking ${booking?.bookingNumber || bookingId}`}
        initial={{ x: reduceMotion ? 0 : "100%" }}
        animate={{ x: 0 }}
        exit={{ x: reduceMotion ? 0 : "100%" }}
        transition={reduceMotion ? { duration: 0 } : PANEL_SPRING}
        className="relative w-full sm:max-w-xl h-full drawer-viewport bg-white shadow-2xl flex flex-col"
      >
        {/* Header */}
        <div className="flex items-start gap-3 px-5 py-4 border-b border-slate-200">
          <div className="flex-1 min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Booking</p>
            <h2 className="mt-0.5 text-lg font-bold text-slate-900 font-mono truncate">
              {booking?.bookingNumber || bookingId}
            </h2>
            {booking && (
              <>
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  <StatusBadge
                    status={booking.status}
                    label={BOOKING_STATUSES[booking.status]?.label || booking.status}
                    size="sm"
                  />
                  <AttentionBadge attention={booking.attention} />
                </div>
                {/* The three facts a supplier opens this for, on the header
                    instead of buried under six sections. */}
                <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                  <span className="whitespace-nowrap">
                    {formatTravelDate(booking.travelDate)}
                    {booking.selectedTime && ` · ${formatTime(booking.selectedTime)}`}
                  </span>
                  <span className="text-slate-300">·</span>
                  <span className="whitespace-nowrap">
                    {formatPartySummary(booking.travelersRaw) ||
                      `${booking.travelers} traveler${booking.travelers !== 1 ? "s" : ""}`}
                  </span>
                  {canSeeRevenue && (
                    <>
                      <span className="text-slate-300">·</span>
                      <span className="whitespace-nowrap font-semibold tabular-nums text-slate-900">
                        {formatCurrency(booking.total, booking.currency)}
                      </span>
                    </>
                  )}
                </p>
              </>
            )}
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close booking details"
            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-700 transition-colors"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto overflow-x-hidden px-5">
          {loading && (
            <div className="py-16 flex items-center justify-center">
              <Loader2 size={28} className="animate-spin text-emerald-700" />
            </div>
          )}

          {!loading && error && (
            <div className="py-14 text-center">
              <AlertTriangle size={32} className="mx-auto text-red-400 mb-3" />
              <p className="text-sm font-semibold text-slate-800 mb-1">
                We couldn't load this booking
              </p>
              <p className="text-xs text-slate-500 mb-4">{error}</p>
              <button
                type="button"
                onClick={load}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold bg-emerald-600 text-white hover:bg-emerald-700"
              >
                <RefreshCw size={14} /> Retry
              </button>
            </div>
          )}

          {!loading && !error && booking && (
            <>
              <div className="pt-4">
                <BookingAttentionPanel
                  attention={booking.attention}
                  onAction={handlePaymentLinkAction}
                  onRefresh={() => {
                    load({ silent: true });
                    onRefresh?.();
                  }}
                  variant="drawer"
                />
              </div>

              {["PENDING", "APPROVED", "DECLINED"].includes(booking.customerCancellationStatus) && (
                <Section title="Customer cancellation" icon={Ban}>
                  {booking.customerCancellationStatus === "PENDING" ? (
                    <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
                      <p className="text-sm font-semibold text-amber-900">
                        The customer asked to cancel on the activity date.
                      </p>
                      <p className="mt-1 text-xs leading-relaxed text-amber-800">
                        Approval cancels the booking with <strong>no refund</strong> and does not
                        affect your cancellation rate. Decline to keep the booking active.
                        {booking.customerCancellationReason && (
                          <> Reason: {booking.customerCancellationReason}.</>
                        )}
                      </p>
                      {booking.customerCancellationNote && (
                        <p className="mt-1 text-xs italic text-amber-800">
                          “{booking.customerCancellationNote}”
                        </p>
                      )}
                      {canManage ? (
                        <>
                          <textarea
                            rows={2}
                            value={cancellationDecisionNote}
                            onChange={(e) => setCancellationDecisionNote(e.target.value)}
                            maxLength={1000}
                            placeholder="Optional note to the customer"
                            className="mt-2 w-full rounded-lg border border-amber-200 bg-white px-2.5 py-2 text-xs text-slate-700 outline-none focus:border-amber-400"
                          />
                          <div className="mt-2 flex flex-wrap gap-2">
                            <button
                              type="button"
                              disabled={cancellationDecisionPending}
                              onClick={() => handleCustomerCancellationDecision("APPROVE")}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
                            >
                              {cancellationDecisionPending ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}
                              Approve — no refund
                            </button>
                            <button
                              type="button"
                              disabled={cancellationDecisionPending}
                              onClick={() => handleCustomerCancellationDecision("DECLINE")}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-white px-3 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-100 disabled:opacity-50"
                            >
                              <Ban size={13} /> Decline
                            </button>
                          </div>
                        </>
                      ) : (
                        <p className="mt-2 text-xs text-amber-800">
                          View-only access — deciding this needs the bookings.manage permission.
                        </p>
                      )}
                    </div>
                  ) : (
                    <p className="rounded-lg bg-slate-50 p-3 text-sm text-slate-700">
                      {booking.customerCancellationStatus === "APPROVED"
                        ? "Approved — the booking was cancelled with no refund."
                        : "Declined — the booking remains active."}
                      {booking.customerCancellationDecisionNote && (
                        <span className="mt-1 block text-xs text-slate-500">
                          Note: {booking.customerCancellationDecisionNote}
                        </span>
                      )}
                    </p>
                  )}
                </Section>
              )}

              <Section title="Activity" icon={CalendarDays}>
                <div className="flex items-start gap-3">
                  <div className="w-16 h-16 rounded-lg overflow-hidden bg-slate-100 shrink-0">
                    {booking.tourPhoto ? (
                      <OptimizedImage
                        src={booking.tourPhoto}
                        className="w-full h-full object-cover"
                        alt=""
                      />
                    ) : null}
                  </div>
                  <div className="min-w-0 space-y-1">
                    <p className="text-sm font-semibold text-slate-900">{booking.tourName}</p>
                    <p className="text-xs text-slate-500">
                      {formatTravelDate(booking.travelDate)}
                      {booking.selectedTime && ` · ${formatTime(booking.selectedTime)}`}
                    </p>
                    <p className="text-xs text-slate-500">
                      {formatPartySummary(booking.travelersRaw) ||
                        `${booking.travelers} traveler${booking.travelers !== 1 ? "s" : ""}`}
                    </p>
                    <p className="text-xs text-slate-500">
                      {formatTravelerDetails(booking.travelersRaw)}
                    </p>
                  </div>
                </div>
              </Section>

              <Section title="Customer" icon={Users}>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Fact label="Lead traveller">{booking.leadTravelerName || booking.customerName}</Fact>
                  <Fact label="Phone">
                    {booking.contactPhone ? (
                      <a
                        href={`tel:${booking.contactPhone}`}
                        className="inline-flex items-center gap-1 text-emerald-700 hover:underline"
                      >
                        <Phone size={13} /> {booking.contactPhone}
                      </a>
                    ) : (
                      <span className="text-slate-400">Not provided</span>
                    )}
                  </Fact>
                  {/* Contact gets the full width: a relay address is long, and
                      half a column broke it mid-domain. */}
                  <div className="min-w-0 sm:col-span-2">
                    <Fact label="Contact">
                      {booking.contactEmail ? (
                        <a
                          href={`mailto:${booking.contactEmail}`}
                          className="inline-flex items-start gap-1 break-all text-emerald-700 hover:underline"
                        >
                          <Mail size={13} className="mt-0.5 shrink-0" /> {booking.contactEmail}
                        </a>
                      ) : (
                        // The relay helper blanks the address rather than ever
                        // substituting the customer's real inbox. Show the same
                        // honest placeholder the phone row uses instead of an
                        // empty mailto: link.
                        <span className="text-slate-400">Not provided</span>
                      )}
                    </Fact>
                  </div>
                  {showBooker && (
                    <Fact label="Booked by">{bookerName}</Fact>
                  )}
                </div>
                <span className="mt-3 inline-flex" title={canMessageCustomer ? undefined : DENIED_ACTION_REASON}>
                  <button
                    type="button"
                    disabled={!canMessageCustomer}
                    onClick={() => onMessageCustomer?.(booking)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-semibold bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-white"
                  >
                    <MessageCircle size={14} /> Message customer
                  </button>
                </span>
              </Section>

              <Section title="Payment" icon={CreditCard}>
                <div className="divide-y divide-slate-200/60 rounded-lg bg-slate-50 text-sm">
                  {canSeeRevenue && booking.subtotal > 0 && (
                    <div className="flex justify-between px-3 py-2">
                      <span className="text-slate-600">Subtotal</span>
                      <span>{formatCurrency(booking.subtotal, booking.currency)}</span>
                    </div>
                  )}
                  {canSeeRevenue && booking.discount > 0 && (
                    <div className="flex justify-between px-3 py-2">
                      <span className="text-slate-600">
                        Discount{booking.offerName ? ` · ${booking.offerName}` : ""}
                      </span>
                      <span className="text-red-600">
                        −{formatCurrency(booking.discount, booking.currency)}
                      </span>
                    </div>
                  )}
                  {canSeeRevenue ? (
                    <div className="flex justify-between px-3 py-2 bg-slate-50">
                      <span className="font-semibold text-slate-800">Total charged</span>
                      <span className="font-bold text-slate-900">
                        {formatCurrency(booking.total, booking.currency)}
                      </span>
                    </div>
                  ) : (
                    <div className="px-3 py-2 text-xs text-slate-500">
                      Amount details are hidden for your role.
                    </div>
                  )}
                </div>
                <p className="mt-2 text-xs text-slate-500">
                  {booking.paymentStatus === "SUCCEEDED"
                    ? "Payment confirmed by Stripe. Paid in full."
                    : booking.paymentStatus === "PROCESSING"
                      ? "Stripe is still processing this payment. No money is confirmed yet."
                      : booking.paymentTiming === "later"
                        ? "Payment is unconfirmed. The reservation is held, but no successful charge has been recorded."
                        : booking.paymentStatus === "FAILED"
                          ? "The payment attempt failed; no money was taken."
                          : booking.paymentStatus === "REFUNDED"
                            ? "The charge was returned to the customer."
                            : booking.paymentStatus === "PENDING"
                              ? "Payment is unconfirmed. No successful charge has been recorded."
                              : "Payment status unknown."}
                </p>
              </Section>

              {booking.origin === "SUPPLIER_CREATED" && (
                <Section title="Commission on money collected" icon={CreditCard}>
                  {!ledger || ledger.error ? (
                    <p className="text-sm text-slate-500">
                      {ledger?.error ? "Commission could not be loaded right now." : "Loading…"}
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-200/60 rounded-lg bg-slate-50 text-sm">
                      <div className="flex justify-between px-3 py-2">
                        <span className="text-slate-600">Recorded as collected</span>
                        <span className="tabular-nums">
                          {formatCurrency(ledger.collected || 0, ledger.currency || booking.currency)}
                        </span>
                      </div>
                      <div className="flex justify-between px-3 py-2">
                        <span className="text-slate-600">
                          Commission ({(Number(ledger.commission?.rate || 0) * 100).toFixed(2)}%)
                        </span>
                        <span className="tabular-nums">
                          {formatCurrency(ledger.commission?.accrued || 0, ledger.currency || booking.currency)}
                        </span>
                      </div>
                      <div className="flex justify-between px-3 py-2">
                        <span className="text-slate-600">Already settled</span>
                        <span className="tabular-nums">
                          {formatCurrency(ledger.commission?.settled || 0, ledger.currency || booking.currency)}
                        </span>
                      </div>
                      <div className="flex justify-between px-3 py-2 bg-slate-50">
                        <span className="font-semibold text-slate-800">Still to settle</span>
                        <span className="font-bold text-slate-900 tabular-nums">
                          {formatCurrency(ledger.commission?.open || 0, ledger.currency || booking.currency)}
                        </span>
                      </div>
                    </div>
                  )}
                  <p className="mt-2 text-xs text-slate-500">
                    The platform never collected this money — you did. Commission is charged only on
                    what you record as collected, and settles from your next payout or invoice.
                  </p>
                </Section>
              )}

              {pickup && (
                <Section title="Pickup" icon={MapPinned}>
                  <p className="text-sm text-slate-800">
                    {pickupInfo.primary || "Pickup not selected yet."}
                  </p>
                  {pickupInfo.secondary && (
                    <p className="text-xs text-slate-500 mt-0.5">
                      {pickupInfo.secondary}
                    </p>
                  )}
                  {pickupInfo.zone && pickupInfo.zone !== pickupInfo.primary && (
                    <p className="text-xs text-slate-500 mt-0.5">
                      Zone: {pickupInfo.zone}
                    </p>
                  )}
                </Section>
              )}

              {booking.status === "CANCELLED" && (
                <Section title="Cancellation" icon={Ban}>
                  <div className="space-y-1.5 text-sm">
                    <Fact label="Reason">
                      {booking.cancellationReasonLabel || booking.cancellationReason || (
                        <span className="text-slate-400">Not recorded</span>
                      )}
                    </Fact>
                    {booking.cancellationNote && (
                      <Fact label="Customer note">{booking.cancellationNote}</Fact>
                    )}
                    <Fact label="Cancelled">
                      {booking.cancelledAt ? formatDate(booking.cancelledAt) : "—"}
                    </Fact>
                    <Fact label="Refund">
                      {booking.refundStatus || <span className="text-slate-400">Not applicable</span>}
                    </Fact>
                  </div>
                </Section>
              )}

              {booking.review && (
                <Section title="Customer review" icon={Star}>
                  <div className="flex items-center gap-1">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <Star
                        key={star}
                        size={15}
                        className={
                          star <= (booking.review.rating || 0)
                            ? "text-amber-400 fill-amber-400"
                            : "text-slate-200"
                        }
                      />
                    ))}
                    <span className="ml-1 text-xs text-slate-500">
                      {booking.review.rating}/5
                    </span>
                  </div>
                  {booking.review.comment && (
                    <p className="mt-2 text-sm text-slate-700">{booking.review.comment}</p>
                  )}
                </Section>
              )}

              {["PENDING", "CONFIRMED"].includes(booking.status) && (
                <Section title="Change date" icon={CalendarDays}>
                  <RescheduleForm
                    key={`${booking.id}:${booking.travelDate || ""}`}
                    booking={booking}
                    onMoved={() => load({ silent: true })}
                    onRefresh={() => {
                      load({ silent: true });
                      onRefresh?.();
                    }}
                  />
                </Section>
              )}

              <Section title="Notes for your team" icon={StickyNote}>
                <NotesEditor
                  booking={booking}
                  onSaved={() => load()}
                />
              </Section>
            </>
          )}
        </div>

        {/* Sticky action bar */}
        {!loading && !error && booking && (
          <div className="border-t border-slate-200 px-5 py-4 bg-white">
            {mutationError && (
              <div className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5" role="alert">
                <p className="text-sm font-medium text-red-800">{mutationError.message}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {mutationError.retry && mutationError.status && (
                    <button
                      type="button"
                      onClick={async () => {
                        await onStatusUpdate?.(booking.id, mutationError.status);
                        load({ silent: true });
                        onRefresh?.();
                      }}
                      disabled={isUpdating}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white border border-red-200 text-red-800 hover:bg-red-100 disabled:opacity-50"
                    >
                      {isUpdating ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />}
                      Try again
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      load({ silent: true });
                      onRefresh?.();
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-red-800 hover:bg-red-100"
                  >
                    <RefreshCw size={12} /> Refresh booking
                  </button>
                </div>
              </div>
            )}
            <StatusActions
              booking={booking}
              onStatusUpdate={onStatusUpdate}
              onChanged={() => {
                // Re-read only after the caller's mutation settles. On failure
                // this still shows the last server-confirmed booking.
                load({ silent: true });
                onRefresh?.();
              }}
              isUpdating={isUpdating}
            />
          </div>
        )}
      </motion.div>
    </motion.div>
  );
}
