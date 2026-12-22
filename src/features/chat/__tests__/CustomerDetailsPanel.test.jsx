import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";

const fetchCustomerBookings = vi.fn();

vi.mock("react-router-dom", () => ({ useNavigate: () => vi.fn() }));
vi.mock("@/features/bookings/api", () => ({
  fetchCustomerBookings: (...args) => fetchCustomerBookings(...args),
}));
vi.mock("@/components/shared/OptimizedImage", () => ({
  default: ({ src, alt }) => (src ? <img src={src} alt={alt || ""} /> : null),
}));

import CustomerDetailsPanel from "../components/CustomerDetailsPanel";

beforeEach(() => {
  fetchCustomerBookings.mockReset().mockResolvedValue([]);
});

describe("CustomerDetailsPanel identity", () => {
  it("uses the backend customer stamp for a team member viewing a supplier thread", async () => {
    const conversation = {
      id: "conv-1",
      type: "SUPPLIER_CUSTOMER",
      customerUserId: "customer-1",
      participants: [
        {
          userId: "owner-1",
          user: { id: "owner-1", name: "Expedition-Go Tours LTD", email: "supplier@example.com", roles: ["supplier"] },
        },
        {
          userId: "customer-1",
          user: { id: "customer-1", name: "Anita Aning", email: "anita@example.com", roles: ["customer"] },
        },
      ],
    };

    render(
      <CustomerDetailsPanel
        conversation={conversation}
        currentUserId="team-member-1"
        onClose={() => {}}
      />,
    );

    expect(screen.getByText("Anita Aning")).toBeInTheDocument();
    expect(screen.queryByText("Expedition-Go Tours LTD")).not.toBeInTheDocument();
    await waitFor(() => {
      expect(fetchCustomerBookings).toHaveBeenCalledWith("customer-1");
    });
  });

  it("keeps the legacy non-viewer fallback when no customer is stamped", async () => {
    const conversation = {
      id: "conv-legacy",
      type: "SUPPLIER_CUSTOMER",
      participants: [
        {
          userId: "supplier-1",
          user: { id: "supplier-1", name: "Expedition-Go Tours LTD", email: "supplier@example.com", roles: ["supplier"] },
        },
        {
          userId: "customer-1",
          user: { id: "customer-1", name: "Veronica Cavazos", email: "veronica@example.com", roles: ["customer"] },
        },
      ],
    };

    render(
      <CustomerDetailsPanel
        conversation={conversation}
        currentUserId="supplier-1"
        onClose={() => {}}
      />,
    );

    expect(screen.getByText("Veronica Cavazos")).toBeInTheDocument();
    await waitFor(() => {
      expect(fetchCustomerBookings).toHaveBeenCalledWith("customer-1");
    });
  });
});
