/**
 * The booking detail panel (the GYG-style slide-over).
 *
 * Three rules it must keep, all of which are about not telling a supplier
 * something untrue:
 *  1. a failed fetch shows an error with Retry — it never falls back to a stale
 *     list row and calls it "the booking";
 *  2. the notes editor is honest about save state: "Saved" only after the
 *     server confirms, and an unsaved draft is labelled as such;
 *  3. post-activity actions (complete / no-show) are unavailable before the
 *     activity date, and unavailable actions say why instead of sitting there
 *     grey and mute.
 */
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, cleanup, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const fetchBookingDetail = vi.fn();
const updateBookingNotes = vi.fn();
const rescheduleBooking = vi.fn();
const decideCustomerCancellation = vi.fn();

vi.mock('../api', async (importOriginal) => ({
  // mapBookingRow is the real mapper: the panel is only as truthful as the
  // mapping it feeds on, so the tests walk raw API rows through it.
  ...(await importOriginal()),
  fetchBookingDetail: (...args) => fetchBookingDetail(...args),
  updateBookingNotes: (...args) => updateBookingNotes(...args),
  rescheduleBooking: (...args) => rescheduleBooking(...args),
  decideCustomerCancellation: (...args) => decideCustomerCancellation(...args),
}));

const { toast } = vi.hoisted(() => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));
vi.mock('sonner', () => ({ toast }));

// The real pickers own their calendar/12-hour behaviour and are covered by
// their own suites. Here they are test seams, so the panel's wiring — prefill,
// the same-date guard, the min date and the payload — stays deterministic.
vi.mock('@/components/forms/DatePicker', () => ({
  default: ({ value, onChange, id, placeholder, minDate }) => (
    <input
      id={id}
      placeholder={placeholder}
      data-min-date={minDate}
      value={value ?? ''}
      onChange={(event) => onChange(event.target.value)}
    />
  ),
}));

vi.mock('@/components/shared/AmPmTimePicker', () => ({
  default: ({ value, onChange, label }) => (
    <input
      aria-label={label || 'Start time'}
      value={value || ''}
      onChange={(event) => onChange(event.target.value)}
    />
  ),
}));

import { TeamRoleContext } from '@/contexts/teamRoleContext';
import BookingDetailDrawer from '../components/BookingDetailDrawer';
import { mapBookingRow } from '../api';

const FUTURE = '2999-06-15T00:00:00.000Z';
const PAST = '2026-06-15T00:00:00.000Z';

const rawBooking = (over = {}) => ({
  id: 'b-1',
  bookingNumber: 'TRG-10000001-2026-01',
  createdAt: '2026-10-18T09:00:00.000Z',
  travelDate: FUTURE,
  status: 'CONFIRMED',
  paymentStatus: 'SUCCEEDED',
  paymentTiming: 'now',
  grossAmount: 420,
  subtotal: 420,
  currency: 'USD',
  source: 'GHANA',
  customer: {
    id: 'u-1',
    name: 'Kwame Mensah',
    email: 'kwame@example.com',
    phone: '+233201111111',
    photoURL: '',
  },
  leadTravelerName: 'Kwame Mensah',
  tour: { id: 't-1', title: 'Shai Hills Safari', coverPhoto: '', photos: [] },
  travelers: { adults: 2, children: 0, infants: 0 },
  supplierNotes: '',
  ...over,
});

const noop = () => {};

function renderDrawer(props = {}) {
  return render(
    <BookingDetailDrawer
      bookingId="b-1"
      onClose={props.onClose || noop}
      onMessageCustomer={props.onMessageCustomer || noop}
      onStatusUpdate={props.onStatusUpdate || noop}
      isUpdating={false}
    />,
  );
}

beforeEach(() => {
  fetchBookingDetail.mockReset();
  updateBookingNotes.mockReset().mockResolvedValue({});
  rescheduleBooking.mockReset().mockResolvedValue({ data: { data: { booking: {} } } });
  decideCustomerCancellation.mockReset().mockResolvedValue({ data: { data: { booking: {} } } });
  toast.success.mockReset();
  toast.error.mockReset();
});

afterEach(() => {
  cleanup();
});

describe('loading and failure', () => {
  it('shows an error with Retry when the fetch fails, and no booking', async () => {
    fetchBookingDetail.mockRejectedValue(new Error('boom'));

    renderDrawer();

    await waitFor(() => {
      expect(screen.getByText(/couldn't load this booking/i)).toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: /save note/i })).toBeNull();

    fetchBookingDetail.mockResolvedValue(mapBookingRow(rawBooking()));
    await userEvent.click(screen.getByRole('button', { name: /retry/i }));

    await waitFor(() => {
      expect(screen.getByText('TRG-10000001-2026-01')).toBeInTheDocument();
    });
  });

  it('announces itself as a dialog and closes on Escape', async () => {
    fetchBookingDetail.mockResolvedValue(mapBookingRow(rawBooking()));
    const onClose = vi.fn();

    renderDrawer({ onClose });
    await waitFor(() => {
      expect(screen.getByRole('dialog')).toBeInTheDocument();
    });

    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toHaveAttribute('aria-modal', 'true');
  });
});

describe('what the panel shows', () => {
  it('shows the customer contact details the list does not carry', async () => {
    // The API sends the RELAY address in place of the real inbox (see
    // services/supplierContact): the panel's mailto still reaches the guest,
    // and the reply lands in the app thread. The fixture mirrors what the
    // backend actually returns — no test should assert a real address appears.
    fetchBookingDetail.mockResolvedValue(
      mapBookingRow(rawBooking({
        customer: {
          id: 'u-1',
          name: 'Kwame Mensah',
          email: 'c-0123456789abcdef@messages.travioghana.com',
          phone: '+233201111111',
          photoURL: '',
        },
      })),
    );

    renderDrawer();

    await waitFor(() => {
      expect(
        screen.getByRole('link', { name: /c-0123456789abcdef@messages\.travioghana\.com/i }),
      ).toBeInTheDocument();
    });
    expect(screen.getByRole('link', { name: /\+233201111111/i })).toBeInTheDocument();
    expect(screen.getByText('Shai Hills Safari')).toBeInTheDocument();
    // The guarantee: the guest's real inbox is not on the page at all.
    expect(document.body.innerHTML).not.toContain('kwame@example.com');
  });

  it('falls back to the booking phone when the customer account has none', async () => {
    // The number a guest gives at checkout is stored on the booking row
    // (`leadTravelerPhone`), not on the User account. The list card showed it
    // while this panel said "Not provided", because the panel only read
    // `customer.phone`.
    fetchBookingDetail.mockResolvedValue(
      mapBookingRow(rawBooking({
        customer: { id: 'u-1', name: 'Kwame Mensah', email: '', phone: '', photoURL: '' },
        leadTravelerPhone: '+447723715044',
      })),
    );

    renderDrawer();

    await waitFor(() => {
      expect(screen.getByRole('link', { name: /\+447723715044/i })).toBeInTheDocument();
    });
    expect(screen.getByRole('link', { name: /\+447723715044/i })).toHaveAttribute(
      'href',
      'tel:+447723715044',
    );
  });

  it('shows an honest placeholder when no relay address could be minted', async () => {
    // The relay helper blanks the address rather than ever substituting the
    // customer's real inbox (services/supplierContact). A dangling mailto:
    // with no text next to it is not a contact detail.
    fetchBookingDetail.mockResolvedValue(
      mapBookingRow(rawBooking({
        customer: { id: 'u-1', name: 'Kwame Mensah', email: '', phone: '+233201111111', photoURL: '' },
        leadTravelerEmail: '',
      })),
    );

    renderDrawer();

    await waitFor(() => {
      expect(screen.getByText('Not provided')).toBeInTheDocument();
    });
    expect(document.querySelector('a[href^="mailto:"]')).toBeNull();
  });

  it('renders a structured pickup address instead of crashing on the object', async () => {
    // Storefront snapshots keep `address` as { lat, lng, name, address }; the
    // panel used to hand that object straight to React (error #31).
    fetchBookingDetail.mockResolvedValue(
      mapBookingRow(rawBooking({
        pickup: {
          mode: 'area',
          time: '',
          status: 'selected',
          areaName: 'Cantonments, La',
          pickupLater: false,
          instructions: '',
          address: {
            lat: 5.5555469,
            lng: -0.1705662,
            name: 'Suncity, Omanye Street, Accra, Ghana',
            address: 'Suncity, Omanye Street, Accra, Ghana',
          },
        },
      })),
    );

    renderDrawer();

    await waitFor(() => {
      expect(
        screen.getByText('Suncity, Omanye Street, Accra, Ghana'),
      ).toBeInTheDocument();
    });
    expect(screen.getByText(/Zone: Cantonments, La/)).toBeInTheDocument();
    expect(screen.queryByText('[object Object]')).toBeNull();
  });

  it('marks the payment as taken, not as an estimate', async () => {
    fetchBookingDetail.mockResolvedValue(mapBookingRow(rawBooking()));

    renderDrawer();

    await waitFor(() => {
      expect(screen.getByText(/Payment confirmed by Stripe\. Paid in full\./)).toBeInTheDocument();
    });
  });

  it('says a pay-later booking has NOT been charged', async () => {
    fetchBookingDetail.mockResolvedValue(
      mapBookingRow(rawBooking({ paymentStatus: 'PENDING', paymentTiming: 'later' })),
    );

    renderDrawer();

    await waitFor(() => {
      expect(screen.getByText(/Payment is unconfirmed\. The reservation is held/i)).toBeInTheDocument();
    });
  });
});

describe('supplier notes', () => {
  it('only claims Saved after the server confirms', async () => {
    fetchBookingDetail.mockResolvedValue(mapBookingRow(rawBooking()));
    let resolveSave;
    updateBookingNotes.mockReturnValue(
      new Promise((resolve) => {
        resolveSave = resolve;
      }),
    );

    renderDrawer();
    const box = await screen.findByLabelText(/supplier notes/i);
    await userEvent.type(box, 'Customer arrives at 9am');

    expect(screen.getByText('Unsaved changes')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /save note/i }));
    expect(updateBookingNotes).toHaveBeenCalledWith('b-1', 'Customer arrives at 9am');
    // While the request is out, the draft is still unsaved — no "Saved" yet.
    expect(screen.queryByText(/^Saved /)).toBeNull();

    resolveSave({});
    await waitFor(() => {
      expect(screen.getByText(/^Saved /)).toBeInTheDocument();
    });
    expect(screen.queryByText('Unsaved changes')).toBeNull();
  });

  it('does not claim Saved when the save fails', async () => {
    fetchBookingDetail.mockResolvedValue(mapBookingRow(rawBooking()));
    updateBookingNotes.mockRejectedValue({ response: { data: { message: 'Nope' } } });

    renderDrawer();
    const box = await screen.findByLabelText(/supplier notes/i);
    await userEvent.type(box, 'Draft note');
    await userEvent.click(screen.getByRole('button', { name: /save note/i }));

    await waitFor(() => {
      expect(screen.getByText('Unsaved changes')).toBeInTheDocument();
    });
    expect(screen.queryByText(/^Saved /)).toBeNull();
  });
});

describe('status actions', () => {
  it('hides post-activity actions before the activity date and says why', async () => {
    fetchBookingDetail.mockResolvedValue(mapBookingRow(rawBooking({ travelDate: FUTURE })));

    renderDrawer();

    const complete = await screen.findByRole('button', { name: /mark completed/i });
    expect(complete).toBeDisabled();
    expect(
      screen.getByText(/a future booking cannot be marked completed/i),
    ).toBeInTheDocument();
  });

  it('offers complete and no-show once the activity date has passed', async () => {
    fetchBookingDetail.mockResolvedValue(mapBookingRow(rawBooking({ travelDate: PAST })));

    renderDrawer();

    const complete = await screen.findByRole('button', { name: /mark completed/i });
    expect(complete).toBeEnabled();
    expect(screen.getByRole('button', { name: /mark no-show/i })).toBeEnabled();
    // The reason line is only printed for disabled actions.
    expect(screen.queryByText(/a future booking cannot be marked completed/i)).toBeNull();
  });

  it('routes a status action through the caller, so the wizard stays in charge', async () => {
    fetchBookingDetail.mockResolvedValue(mapBookingRow(rawBooking({ travelDate: PAST })));
    const onStatusUpdate = vi.fn();

    renderDrawer({ onStatusUpdate });
    await userEvent.click(
      await screen.findByRole('button', { name: /mark completed/i }),
    );

    expect(onStatusUpdate).toHaveBeenCalledWith('b-1', 'COMPLETED');
  });
});

describe('moving a booking to another date', () => {
  /** Local calendar date, `yyyy-MM-dd`, the same shape the picker emits. */
  function dayFromNow(offset) {
    const d = new Date();
    d.setDate(d.getDate() + offset);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
      d.getDate(),
    ).padStart(2, '0')}`;
  }

  async function setNewDate(value) {
    const input = await screen.findByLabelText(/new activity date/i);
    fireEvent.change(input, { target: { value } });
    return input;
  }

  it('only offers the move for bookings that can still move', async () => {
    fetchBookingDetail.mockResolvedValue(
      mapBookingRow(rawBooking({ status: 'CANCELLED', travelDate: PAST })),
    );

    renderDrawer();

    await waitFor(() => {
      expect(screen.getByText('Cancellation')).toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: /move this booking/i })).toBeNull();
  });

  it("prefills the booking's activity date and the earliest allowed date", async () => {
    fetchBookingDetail.mockResolvedValue(mapBookingRow(rawBooking({ travelDate: FUTURE })));

    renderDrawer();
    const input = await screen.findByLabelText(/new activity date/i);

    expect(input.value).toBe('2999-06-15');
    expect(input).toHaveAttribute('placeholder', 'dd/mm/yyyy');
    expect(input).toHaveAttribute('data-min-date', dayFromNow(1));
  });

  it('does not offer a move that changes neither the date nor the time', async () => {
    fetchBookingDetail.mockResolvedValue(
      mapBookingRow(rawBooking({ travelDate: FUTURE, selectedTime: '09:00' })),
    );

    renderDrawer();
    await screen.findByLabelText(/new activity date/i);

    expect(screen.getByRole('button', { name: /move this booking/i })).toBeDisabled();
    expect(screen.getByText(/pick a different date or time/i)).toBeInTheDocument();
  });

  it('allows a time-only change without re-entering the date', async () => {
    fetchBookingDetail.mockResolvedValue(
      mapBookingRow(rawBooking({ travelDate: FUTURE, selectedTime: '09:00' })),
    );

    renderDrawer();
    fireEvent.change(await screen.findByLabelText(/start time/i), {
      target: { value: '10:30' },
    });

    expect(screen.getByRole('button', { name: /move this booking/i })).toBeEnabled();
  });

  it('refuses a date before tomorrow even when it is entered directly', async () => {
    fetchBookingDetail.mockResolvedValue(mapBookingRow(rawBooking({ travelDate: FUTURE })));

    renderDrawer();
    await setNewDate(dayFromNow(-2));

    expect(screen.getByText(/choose a date from tomorrow onwards/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /move this booking/i })).toBeDisabled();
  });

  it('confirms before it moves anything', async () => {
    fetchBookingDetail.mockResolvedValue(mapBookingRow(rawBooking({ travelDate: FUTURE })));
    const target = dayFromNow(14);

    renderDrawer();
    await setNewDate(target);
    await userEvent.click(screen.getByRole('button', { name: /move this booking/i }));

    // Nothing has been sent yet — the form shows what will change first.
    expect(rescheduleBooking).not.toHaveBeenCalled();
    expect(screen.getByText(/move booking TRG-10000001-2026-01 from/i)).toBeInTheDocument();
  });

  it('sends the date, the time and the reason after the supplier confirms', async () => {
    fetchBookingDetail.mockResolvedValue(mapBookingRow(rawBooking({ travelDate: FUTURE })));
    const target = dayFromNow(14);

    renderDrawer();
    await setNewDate(target);
    fireEvent.change(screen.getByLabelText(/start time/i), { target: { value: '10:30' } });
    await userEvent.type(screen.getByLabelText(/reason/i), 'Vehicle breakdown');
    await userEvent.click(screen.getByRole('button', { name: /move this booking/i }));
    await userEvent.click(screen.getByRole('button', { name: /yes, move it/i }));

    await waitFor(() => {
      expect(rescheduleBooking).toHaveBeenCalledWith('b-1', {
        travelDate: target,
        selectedTime: '10:30',
        reason: 'Vehicle breakdown',
      });
    });
  });

  it("shows the server's refusal verbatim, and never claims the move happened", async () => {
    fetchBookingDetail.mockResolvedValue(mapBookingRow(rawBooking({ travelDate: FUTURE })));
    rescheduleBooking.mockRejectedValue({
      response: {
        status: 409,
        data: {
          message:
            'That date is priced $500.00 instead of $420.00. A supplier move never changes what the customer paid.',
        },
      },
    });

    renderDrawer();
    await setNewDate(dayFromNow(14));
    await userEvent.click(screen.getByRole('button', { name: /move this booking/i }));
    await userEvent.click(screen.getByRole('button', { name: /yes, move it/i }));

    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(toast.error.mock.calls[0][0]).toMatch(/priced \$500\.00 instead of \$420\.00/i);
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('keeps the failed date on screen so the supplier can retry or adjust it', async () => {
    fetchBookingDetail.mockResolvedValue(mapBookingRow(rawBooking({ travelDate: FUTURE })));
    rescheduleBooking.mockRejectedValue({
      response: { status: 409, data: { message: 'That date is priced differently.' } },
    });
    const attempted = dayFromNow(14);

    renderDrawer();
    await setNewDate(attempted);
    await userEvent.click(screen.getByRole('button', { name: /move this booking/i }));
    await userEvent.click(screen.getByRole('button', { name: /yes, move it/i }));

    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(screen.getByLabelText(/new activity date/i)).toHaveValue(attempted);
  });
});

describe('same-day customer cancellation request', () => {
  it('shows the supplier the request and approves it with no refund', async () => {
    fetchBookingDetail.mockResolvedValue(mapBookingRow(rawBooking({
      customerCancellationStatus: 'PENDING',
      customerCancellationReason: 'SCHEDULE_CHANGED',
      customerCancellationNote: 'Flight was moved',
    })));

    renderDrawer();

    expect(await screen.findByText(/customer asked to cancel on the activity date/i)).toBeInTheDocument();
    expect(screen.getByText(/Flight was moved/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /approve — no refund/i }));

    await waitFor(() => expect(decideCustomerCancellation).toHaveBeenCalledWith('b-1', 'APPROVE', undefined));
  });

  it('declines without cancelling the booking', async () => {
    fetchBookingDetail.mockResolvedValue(mapBookingRow(rawBooking({
      customerCancellationStatus: 'PENDING',
    })));

    renderDrawer();

    await userEvent.click(await screen.findByRole('button', { name: /^decline$/i }));

    await waitFor(() => expect(decideCustomerCancellation).toHaveBeenCalledWith('b-1', 'DECLINE', undefined));
  });
});


describe('customer messaging permission', () => {
  function renderWithRole(permissions, props = {}) {
    return render(
      <TeamRoleContext.Provider
        value={{ isOwner: false, hasPermission: (key) => permissions.includes(key) }}
      >
        <BookingDetailDrawer
          bookingId="b-1"
          onClose={props.onClose || noop}
          onMessageCustomer={props.onMessageCustomer || noop}
          onStatusUpdate={props.onStatusUpdate || noop}
          isUpdating={false}
        />
      </TeamRoleContext.Provider>,
    );
  }

  it('disables Message customer with a reason for a role without chat access', async () => {
    fetchBookingDetail.mockResolvedValue(mapBookingRow(rawBooking()));

    renderWithRole(['bookings.view', 'bookings.manage']);

    const button = await screen.findByRole('button', { name: /message customer/i });
    expect(button).toBeDisabled();
    expect(button.parentElement?.getAttribute('title')).toMatch(/Ask the business owner/i);
  });

  it('calls onMessageCustomer when the role can view and reply to chat', async () => {
    fetchBookingDetail.mockResolvedValue(mapBookingRow(rawBooking()));
    const onMessageCustomer = vi.fn();

    renderWithRole(['bookings.view', 'chat.view', 'chat.respond'], { onMessageCustomer });

    const button = await screen.findByRole('button', { name: /message customer/i });
    expect(button).toBeEnabled();
    await userEvent.click(button);
    expect(onMessageCustomer).toHaveBeenCalledTimes(1);
  });
});
