import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { TeamRoleContext } from "@/contexts/teamRoleContext";
import { mapBookingRow } from "../api";
import BookingCard from "../components/BookingCard";

const apiBooking = {
  id: "b-chat-1",
  bookingNumber: "TRG-90123456-2026-02",
  customer: {
    id: "u-1",
    name: "Ruby-Tina Pinkrah",
    email: "customer@example.com",
    phone: "+233201234567",
    photoURL: "",
  },
  guest: null,
  tour: { id: "t-1", title: "Cape Coast Castle Tour", coverPhoto: "", photos: [] },
  travelDate: "2999-11-04T00:00:00.000Z",
  createdAt: "2026-10-01T00:00:00.000Z",
  grossAmount: 420,
  currency: "USD",
  status: "CONFIRMED",
  paymentTiming: "now",
  paymentStatus: "SUCCEEDED",
  travelers: 1,
  selectedTime: "09:00",
};

const noop = () => {};

async function renderWithPermissions(permissions) {
  const onMessageCustomer = vi.fn();
  const user = userEvent.setup();
  render(
    <TeamRoleContext.Provider
      value={{ isOwner: false, hasPermission: (key) => permissions.includes(key) }}
    >
      <BookingCard
        booking={mapBookingRow(apiBooking)}
        onStatusUpdate={noop}
        onMessageCustomer={onMessageCustomer}
        onWithdrawRequest={noop}
      />
    </TeamRoleContext.Provider>,
  );
  await user.click(screen.getAllByRole("button", { expanded: false })[0]);
  return { user, onMessageCustomer };
}

describe("BookingCard — customer messaging permission", () => {
  it("disables Message customer and explains why when the role has no chat access", async () => {
    const { user, onMessageCustomer } = await renderWithPermissions(["bookings.view", "bookings.manage"]);

    const button = screen.getByRole("button", { name: /message customer/i });
    expect(button).toBeDisabled();
    expect(button.parentElement?.getAttribute("title")).toMatch(/Ask the business owner/i);

    await user.click(button);
    expect(onMessageCustomer).not.toHaveBeenCalled();
  });

  it("enables Message customer for a role with chat.view and chat.respond", async () => {
    const { user, onMessageCustomer } = await renderWithPermissions([
      "bookings.view",
      "bookings.manage",
      "chat.view",
      "chat.respond",
    ]);

    const button = screen.getByRole("button", { name: /message customer/i });
    expect(button).toBeEnabled();
    await user.click(button);
    expect(onMessageCustomer).toHaveBeenCalledTimes(1);
  });
});
