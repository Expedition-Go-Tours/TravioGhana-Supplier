import { useState, useRef, useEffect, useMemo, useCallback, Fragment } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { motion, AnimatePresence } from "framer-motion";
import { Search, Clock, X, CornerDownLeft, Package, Loader2, Users, MessageCircle } from "lucide-react";
import { useTeamRole } from "@/hooks/useTeamRole";
import { PAGE_ACCESS, canOpenSettingsTab } from "@/config/pageAccess";
import { cn } from "@/lib/utils";
import { productsListQuery } from "@/features/products/api";
import { searchTours, tourSubtitle } from "@/features/products/tourSearch";
import { fetchSupplierBookings } from "@/features/bookings/api";
import {
  groupCustomerResults,
  customerBookingsPath,
  customerChatPath,
} from "@/features/bookings/customerSearch";
import { getAuthToken } from "@/stores/authStore";
import OptimizedImage from "@/components/shared/OptimizedImage";

// Same rules as the sidebar (PAGE_ACCESS) so search can never offer a page the
// sidebar hides, nor a settings tab the page would refuse to open.
const allNavItems = [
  { label: "Dashboard", path: "/", iconName: "LayoutDashboard", permission: PAGE_ACCESS["/"], keywords: ["home", "overview"] },
  { label: "Products", path: "/products", iconName: "Package", permission: PAGE_ACCESS["/products"], keywords: ["tour", "listing", "package"] },
  { label: "Bookings", path: "/bookings", iconName: "Ticket", permission: PAGE_ACCESS["/bookings"], keywords: ["reservation", "order", "customer booking"] },
  { label: "Pickup Planner", path: "/pickup-planner", iconName: "MapPinned", permission: PAGE_ACCESS["/pickup-planner"], keywords: ["pickup", "map", "transport"] },
  { label: "Special Offers", path: "/special-offers", iconName: "BadgePercent", permission: PAGE_ACCESS["/special-offers"], keywords: ["discount", "deal", "promo", "offer"] },
  { label: "Cancellation", path: "/cancellation-rate", iconName: "CalendarX2", permission: PAGE_ACCESS["/cancellation-rate"], keywords: ["cancel", "refund", "rate"] },
  { label: "Availability", path: "/availability", iconName: "CalendarDays", permission: PAGE_ACCESS["/availability"], keywords: ["calendar", "slots", "schedule"] },
  { label: "Customers", path: "/chat", iconName: "Users", permission: PAGE_ACCESS["/chat"], keywords: ["chat", "messages", "inbox"] },
  {
    label: "Finance", path: "/finance", iconName: "DollarSign", permission: PAGE_ACCESS["/finance"],
    keywords: ["money", "payout", "bank", "paypal", "withdraw", "earnings"],
    children: [
      { label: "Earnings", tab: "earnings", keywords: ["revenue", "income", "commission"] },
      { label: "Payouts", tab: "payouts", keywords: ["paid", "transfer", "payment"] },
      { label: "Payout Methods", tab: "methods", keywords: ["bank", "paypal", "account", "withdraw"] },
    ],
  },
  { label: "Reviews", path: "/reviews", iconName: "Star", permission: PAGE_ACCESS["/reviews"], keywords: ["rating", "feedback"] },
  { label: "Notifications", path: "/notifications", iconName: "Bell", permission: PAGE_ACCESS["/notifications"], keywords: ["alerts", "updates"] },
  { label: "Verification", path: "/verification", iconName: "ShieldCheck", permission: PAGE_ACCESS["/verification"], keywords: ["verify", "identity", "badge"] },
  { label: "Performance", path: "/analytics", iconName: "BarChart3", permission: PAGE_ACCESS["/analytics"], keywords: ["analytics", "stats", "reports", "insights"] },
  {
    label: "Settings", path: "/settings", iconName: "Settings", permission: PAGE_ACCESS["/settings"],
    keywords: ["account", "preferences", "configuration"],
    children: [
      { label: "Profile", tab: "profile", keywords: ["business", "contact", "info"] },
      { label: "Notifications", tab: "notifications", keywords: ["alerts", "email"] },
      { label: "Payout Settings", tab: "payouts", keywords: ["bank", "paypal", "payout", "withdraw"] },
      { label: "Security", tab: "security", keywords: ["password", "two factor", "login"] },
      { label: "Tax Information", tab: "tax", keywords: ["vat", "tin", "registration"] },
      { label: "Team", tab: "team", keywords: ["members", "roles", "invite", "staff"] },
    ],
  },
];

const SEARCHABLE_TEXT = (item) => [item.label, item.parent, item.keywords || []].flat().join(" ").toLowerCase();

function flattenNavItems(items) {
  const out = [];
  for (const item of items) {
    out.push(item);
    if (item.children) {
      for (const child of item.children) {
        out.push({
          label: child.label,
          parent: item.label,
          path: `${item.path}?tab=${child.tab}`,
          iconName: item.iconName,
          permission: item.permission,
          keywords: [...(item.keywords || []), ...(child.keywords || [])],
        });
      }
    }
  }
  return out;
}

const RECENT_KEY = "supplier-search-recent";
const RECENT_TOURS_KEY = "supplier-search-recent-tours";
const MAX_RECENT = 6;
const MAX_RECENT_TOURS = 4;

function getRecent() {
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function persistRecent(recent) {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(recent.slice(0, MAX_RECENT)));
  } catch { /* ignore */ }
}

function saveRecent(path, validPaths) {
  if (!validPaths.has(path)) return;
  const recent = getRecent().filter((p) => p !== path);
  recent.unshift(path);
  persistRecent(recent);
}

function getRecentTours() {
  try {
    const raw = localStorage.getItem(RECENT_TOURS_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveRecentTour(tour) {
  try {
    const recent = getRecentTours().filter((t) => t.id !== tour.id);
    recent.unshift({
      id: tour.id,
      label: tour.label,
      subtitle: tour.subtitle || "",
      coverPhoto: tour.coverPhoto || null,
      status: tour.status || "",
      path: tour.path || `/products/${tour.id}`,
    });
    localStorage.setItem(RECENT_TOURS_KEY, JSON.stringify(recent.slice(0, MAX_RECENT_TOURS)));
  } catch { /* ignore */ }
}

function highlightMatch(text, query) {
  if (!query) return text;
  const idx = text.toLowerCase().indexOf(query.toLowerCase());
  if (idx === -1) return text;
  return (
    <>
      {text.slice(0, idx)}
      <mark className="bg-emerald-600/10 text-emerald-700 dark:bg-[#00d67f]/20 dark:text-[#00d67f] rounded px-0.5">{text.slice(idx, idx + query.length)}</mark>
      {text.slice(idx + query.length)}
    </>
  );
}

function SectionHeader({ children }) {
  return (
    <div className="flex items-center gap-2 px-3 pt-2 pb-1">
      <span className="text-[11px] font-semibold uppercase tracking-wider text-[#94a3a3]">{children}</span>
    </div>
  );
}

export default function SearchDropdown() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [highlight, setHighlight] = useState(0);
  const inputRef = useRef(null);
  const containerRef = useRef(null);
  const navigate = useNavigate();
  const { hasPermission } = useTeamRole();

  const canSearchTours = hasPermission("tours.view") && Boolean(getAuthToken());
  // Customers come from the bookings search — same key the Bookings page is
  // gated by. A support member without it gets no customer section at all:
  // the palette must not leak people the sidebar's pages would refuse.
  const canSearchCustomers = hasPermission("bookings.view") && Boolean(getAuthToken());
  // Searching customers follows bookings visibility, but the message shortcut
  // opens /chat, which also needs chat.view and chat.respond.
  const canMessageCustomers = canSearchCustomers
    && hasPermission("chat.view")
    && hasPermission("chat.respond");

  // Bookings are searched server-side (there can be thousands), debounced so
  // typing a name is one request rather than one per keystroke. Every setState
  // happens inside the timer, so the effect body stays synchronous.
  const [debouncedQuery, setDebouncedQuery] = useState("");
  useEffect(() => {
    const q = query.trim();
    const timer = setTimeout(
      () => setDebouncedQuery(q.length >= 2 ? q : ""),
      250,
    );
    return () => clearTimeout(timer);
  }, [query]);

  const customerQuery = useQuery({
    queryKey: ["header-search", "customers", debouncedQuery],
    queryFn: () => fetchSupplierBookings({ search: debouncedQuery, limit: 25 }),
    enabled: canSearchCustomers && debouncedQuery.length >= 2,
    staleTime: 30 * 1000,
  });

  // Shared with the Products page (same query key) so the list is fetched once
  // and cached. Independent of Redis — data comes straight from Postgres.
  const tourQuery = useQuery({
    ...productsListQuery(canSearchTours),
    enabled: canSearchTours,
    staleTime: 5 * 60 * 1000,
  });

  const navItems = useMemo(() => {
    // Pages first, then the settings tabs this role can actually open.
    const filtered = allNavItems
      .filter((item) => {
        if (!item.permission) return true;
        return hasPermission(item.permission);
      })
      .map((item) => (item.children
        ? { ...item, children: item.children.filter((child) => canOpenSettingsTab(hasPermission, child.tab)) }
        : item))
      .filter((item) => !item.children || item.children.length > 0);
    return flattenNavItems(filtered);
  }, [hasPermission]);

  const validPaths = useMemo(() => new Set(navItems.map((i) => i.path)), [navItems]);

  const recentPaths = useMemo(() => {
    if (!open) return [];
    const raw = getRecent();
    const valid = raw.filter((p) => validPaths.has(p));
    if (valid.length !== raw.length) {
      persistRecent(valid);
    }
    return valid;
  }, [open, validPaths]);

  const recentItems = useMemo(() => {
    return recentPaths
      .map((path) => navItems.find((i) => i.path === path))
      .filter(Boolean);
  }, [recentPaths, navItems]);

  const recentTourItems = useMemo(() => {
    if (!open) return [];
    return getRecentTours().map((t) => ({ ...t, kind: "tour" }));
  }, [open]);

  const pageResults = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return navItems.filter((i) => SEARCHABLE_TEXT(i).includes(q));
  }, [navItems, query]);

  const tourResults = useMemo(() => {
    if (!canSearchTours || !query.trim()) return [];
    const tours = tourQuery.data?.tours || [];
    return searchTours(tours, query).map((tour) => ({
      kind: "tour",
      id: tour.id,
      path: `/products/${tour.id}`,
      label: tour.title || "Untitled tour",
      subtitle: tourSubtitle(tour),
      status: tour.status,
      coverPhoto: tour.coverPhoto || tour.photos?.find(Boolean) || null,
    }));
  }, [canSearchTours, query, tourQuery.data]);

  const customerResults = useMemo(() => {
    if (!canSearchCustomers || !query.trim()) return [];
    return groupCustomerResults(customerQuery.data?.bookings || [])
      .slice(0, 5)
      .map((customer) => ({
        kind: "customer",
        id: customer.id,
        label: customer.name,
        subtitle: customer.subtitle,
        path: customerBookingsPath(customer),
        chatPath: customerChatPath(customer),
      }));
  }, [canSearchCustomers, query, customerQuery.data]);

  // Combined, flat list of results for keyboard navigation. Recent shows
  // pages only (tours and customers are discoverable by typing).
  const displayItems = useMemo(() => {
    if (!query.trim()) return [...recentItems, ...recentTourItems];
    return [
      ...pageResults.map((i) => ({ ...i, kind: "page" })),
      ...tourResults,
      ...customerResults,
    ];
  }, [query, pageResults, tourResults, customerResults, recentItems, recentTourItems]);

  // A search that is still running has no verdict yet: "No results for X"
  // while the bookings request is in flight is a claim the app cannot make.
  const customerPending =
    canSearchCustomers &&
    query.trim().length >= 2 &&
    (customerQuery.isFetching || debouncedQuery !== query.trim());
  const isEmpty = query.trim()
    ? displayItems.length === 0 && !customerPending
    : (recentItems.length === 0 && recentTourItems.length === 0);
  const tourCount = tourQuery.data?.tours?.length ?? 0;

  useEffect(() => {
    function handleKeyDown(e) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
        setHighlight(0);
        setQuery("");
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => inputRef.current?.focus(), 50);
    return () => clearTimeout(t);
  }, [open]);

  useEffect(() => {
    function handleClickOutside(e) {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setOpen(false);
      }
    }
    if (open) {
      document.addEventListener("mousedown", handleClickOutside);
      return () => document.removeEventListener("mousedown", handleClickOutside);
    }
  }, [open]);

  const close = useCallback(() => {
    setOpen(false);
    setQuery("");
    setHighlight(0);
  }, []);

  const goTo = useCallback(
    (path) => {
      if (!validPaths.has(path)) {
        console.warn(`[SearchDropdown] Navigation blocked: path "${path}" not in permission-filtered items`);
        return;
      }
      saveRecent(path, validPaths);
      close();
      navigate(path);
    },
    [navigate, validPaths, close],
  );

  const goToTour = useCallback(
    (id) => {
      const tour = displayItems.find((item) => item.kind === "tour" && item.id === id);
      if (tour) saveRecentTour(tour);
      close();
      navigate(`/products/${id}`);
    },
    [navigate, close, displayItems],
  );

  // Customer rows carry their own target (a filtered bookings list), which is
  // not a nav path — so unlike pages they must not go through goTo(), which
  // rejects anything outside the sidebar's permission-filtered set.
  const goToCustomer = useCallback(
    (customer) => {
      close();
      navigate(customer.path);
    },
    [navigate, close],
  );

  const goToChat = useCallback(
    (customer) => {
      close();
      navigate(customer.chatPath);
    },
    [navigate, close],
  );

  const handleKeyDown = (e) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlight((h) => Math.min(h + 1, displayItems.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlight((h) => Math.max(h - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const target = displayItems[highlight];
      if (target) {
        if (target.kind === "tour") goToTour(target.id);
        else if (target.kind === "customer") goToCustomer(target);
        else goTo(target.path);
      }
    } else if (e.key === "Escape") {
      close();
    }
  };

  return (
    <div className="relative w-auto sm:w-full" ref={containerRef}>
      <button
        onClick={() => {
          if (!open) {
            setHighlight(0);
            setQuery("");
          }
          setOpen(!open);
        }}
        className={cn(
          "flex h-9 items-center gap-2 rounded-xl text-sm transition-all duration-200",
          "border-0 bg-transparent px-1.5 sm:border sm:bg-white sm:px-3 sm:w-full",
          open
            ? "text-emerald-700 sm:border-emerald-600/40 sm:ring-2 sm:ring-emerald-500/10 sm:text-[#1e293b] sm:shadow"
            : "text-[#64748b] sm:border-[#eaeaea] sm:hover:border-emerald-600/30 sm:hover:text-[#1e293b]",
        )}
        aria-label="Search pages, products and customers"
        aria-expanded={open}
        aria-haspopup="dialog"
      >
        <span className="hidden sm:inline">{query || "Search…"}</span>
        {!open && (
          <kbd className="hidden sm:inline-block rounded-md border border-[#eaeaea] bg-[#f8fafc] px-1.5 py-0.5 text-[10px] font-medium text-[#64748b]">
            ⌘K
          </kbd>
        )}
        <Search className="h-3.5 w-3.5 ml-auto" />
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -6, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.97 }}
            transition={{ duration: 0.15, ease: [0.32, 0.72, 0, 1] }}
            className="fixed sm:absolute top-16 sm:top-full sm:mt-2 left-4 sm:left-0 right-4 sm:right-auto sm:w-full min-w-0 sm:min-w-[280px] max-w-[calc(100vw-2rem)] overflow-hidden rounded-2xl border border-[#eaeaea] bg-white shadow-lg z-50"
            role="dialog"
            aria-modal="true"
            aria-label="Search pages, products and customers"
          >
            {/* Search Input */}
            <div className="flex items-center gap-3 border-b border-[#eaeaea] px-4">
              <Search className="h-4 w-4 shrink-0 text-[#94a3a0]" />
              <input
                ref={inputRef}
                value={query}
                onChange={(e) => { setQuery(e.target.value); setHighlight(0); }}
                onKeyDown={handleKeyDown}
                placeholder="Search pages, products, customers…"
                className="h-12 w-full bg-transparent py-3 text-sm text-[#1e293b] placeholder:text-[#94a3a0] outline-none"
              />
              {query && (
                <button
                  onClick={() => { setQuery(""); setHighlight(0); }}
                  className="flex h-6 w-6 items-center justify-center rounded-md text-[#94a3a3] hover:bg-[#f1f5f5] hover:text-[#1e293b] transition-colors"
                  aria-label="Clear search"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
              <kbd className="hidden shrink-0 rounded-md border border-[#eaeaea] bg-[#f8fafc] px-1.5 py-0.5 text-[10px] font-medium text-[#64748b] sm:block">
                ESC
              </kbd>
            </div>

            {/* Results / Recent */}
            <div className="max-h-[400px] overflow-y-auto p-1.5">
              {isEmpty ? (
                <div className="flex flex-col items-center justify-center py-10 text-center">
                  <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[#f8fafc] border border-[#eaeaea] mb-3">
                    <Search className="h-4 w-4 text-[#94a3a3]" />
                  </div>
                  <p className="text-sm font-medium text-[#64748b]">
                    {query.trim() ? `No results for "${query}"` : "No recent searches"}
                  </p>
                  <p className="text-xs text-[#94a3a3] mt-1">
                    {query.trim() ? "Try a different search term" : "Start typing to search pages, products and customers"}
                  </p>
                </div>
              ) : (
                <>
                  {customerPending && (
                    <div className="flex items-center gap-2 px-3 py-2 text-xs text-[#94a3a3]">
                      <Loader2 className="h-3 w-3 animate-spin" />
                      Searching customers&hellip;
                    </div>
                  )}
                  {!query.trim() && recentItems.length > 0 && (
                    <div className="flex items-center gap-2 px-3 py-1.5">
                      <Clock className="h-3 w-3 text-[#94a3a3]" />
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-[#94a3a3]">
                        Recent
                      </span>
                    </div>
                  )}
                  {displayItems.map((item, idx) => {
                    const isTour = item.kind === "tour";
                    const isCustomer = item.kind === "customer";
                    const showPagesHeader = query.trim() && item.kind === "page" && idx === 0;
                    const showProductsHeader = query.trim() && isTour && (idx === 0 || displayItems[idx - 1]?.kind !== "tour");
                    const showCustomersHeader = query.trim() && isCustomer && (idx === 0 || displayItems[idx - 1]?.kind !== "customer");
                    const showRecentToursHeader = !query.trim() && isTour && recentTourItems.length > 0 && idx === recentItems.length;
                    return (
                      <Fragment key={isTour ? `tour-${item.id}` : isCustomer ? `customer-${item.id || item.path}` : item.path}>
                        {showPagesHeader && <SectionHeader>Pages</SectionHeader>}
                        {showProductsHeader && <SectionHeader>Products</SectionHeader>}
                        {showCustomersHeader && <SectionHeader>Customers</SectionHeader>}
                        {showRecentToursHeader && (
                          <div className="flex items-center gap-2 px-3 pt-2 pb-1 mt-1 border-t border-[#eaeaea]">
                            <Clock className="h-3 w-3 text-[#94a3a3]" />
                            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#94a3a3]">
                              Recent Products
                            </span>
                          </div>
                        )}
                        {isCustomer ? (
                          // Two buttons, not one with a nested button: the row
                          // opens their bookings, the icon opens the
                          // conversation. Both are things a supplier wants
                          // from a name they typed.
                          <div className="flex items-center gap-1 px-1">
                            <button
                              type="button"
                              onClick={() => goToCustomer(item)}
                              onMouseEnter={() => setHighlight(idx)}
                              className={cn(
                                "flex min-w-0 flex-1 items-center gap-3 rounded-xl px-2 py-2.5 text-left text-sm transition-colors",
                                idx === highlight
                                  ? "bg-emerald-600/5 text-emerald-700"
                                  : "text-[#1e293b] hover:bg-[#f8fafc]",
                              )}
                            >
                              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#eaeaea] bg-[#f8fafc] text-xs font-semibold text-emerald-700">
                                {(item.label || "?").trim().charAt(0).toUpperCase()}
                              </span>
                              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                                <span className="truncate font-medium">
                                  {highlightMatch(item.label, query.trim())}
                                </span>
                                {item.subtitle && (
                                  <span className="truncate text-[11px] text-[#94a3a3]">{item.subtitle}</span>
                                )}
                              </span>
                              <Users className="h-3.5 w-3.5 shrink-0 opacity-60" />
                            </button>
                            {canMessageCustomers && (
                              <button
                                type="button"
                                aria-label={`Message ${item.label}`}
                                title="Message customer"
                                onClick={() => goToChat(item)}
                                className="shrink-0 rounded-lg p-2 text-[#94a3a3] transition-colors hover:bg-[#f8fafc] hover:text-emerald-700"
                              >
                                <MessageCircle className="h-4 w-4" />
                              </button>
                            )}
                          </div>
                        ) : (
                        <button
                          onClick={() => (isTour ? goToTour(item.id) : goTo(item.path))}
                          onMouseEnter={() => setHighlight(idx)}
                          className={cn(
                            "flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm transition-colors",
                            idx === highlight
                              ? "bg-emerald-600/5 text-emerald-700"
                              : "text-[#1e293b] hover:bg-[#f8fafc]",
                          )}
                        >
                          {isTour ? (
                            <>
                              <span className="relative flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[#eaeaea] bg-[#f8fafc]">
                                {item.coverPhoto ? (
                                  <OptimizedImage
                                    src={item.coverPhoto}
                                    alt=""
                                    width={36}
                                    className="h-full w-full object-cover"
                                  />
                                ) : (
                                  <Package className="h-4 w-4 text-[#94a3a3]" />
                                )}
                              </span>
                              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                                <span className="truncate font-medium">
                                  {highlightMatch(item.label, query.trim())}
                                </span>
                                {item.subtitle && (
                                  <span className="truncate text-[11px] text-[#94a3a3]">{item.subtitle}</span>
                                )}
                              </span>
                            </>
                          ) : (
                            <>
                              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                                <span className="truncate font-medium">
                                  {highlightMatch(item.label, query.trim())}
                                </span>
                                {item.parent && (
                                  <span className="truncate text-[11px] text-[#94a3a3]">
                                    in {item.parent}
                                  </span>
                                )}
                              </span>
                              <span className="shrink-0 text-xs text-[#94a3a3]">{item.iconName.replace(/([A-Z])/g, " $1").trim()}</span>
                            </>
                          )}
                          {idx === highlight && (
                            <CornerDownLeft className="h-3.5 w-3.5 shrink-0 opacity-60" />
                          )}
                        </button>
                        )}
                      </Fragment>
                    );
                  })}
                  {query.trim() && canSearchTours && tourQuery.isLoading && tourResults.length === 0 && (
                    <div className="flex items-center gap-2.5 px-3 py-2.5 text-sm text-[#94a3a3]">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Loading products…
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Footer */}
            <div className="flex items-center justify-between border-t border-[#eaeaea] px-4 py-2.5 bg-[#f8fafc]">
              <div className="flex items-center gap-3 text-[11px] text-[#64748b]">
                <span className="flex items-center gap-1">
                  <kbd className="rounded border border-[#eaeaea] bg-white px-1 py-0.5 text-[10px] font-medium">↑</kbd>
                  <kbd className="rounded border border-[#eaeaea] bg-white px-1 py-0.5 text-[10px] font-medium">↓</kbd>
                  navigate
                </span>
                <span className="flex items-center gap-1">
                  <kbd className="rounded border border-[#eaeaea] bg-white px-1 py-0.5 text-[10px] font-medium">↵</kbd>
                  select
                </span>
              </div>
              <span className="text-[10px] text-[#94a3a3]">
                {navItems.length} pages{canSearchTours ? ` · ${tourCount} products` : ""}
              </span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
