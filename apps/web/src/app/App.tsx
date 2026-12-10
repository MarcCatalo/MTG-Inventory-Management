import { ArrowLeft, LogOut, Moon, Plus, RefreshCw, Settings, ShoppingCart, Store, Upload } from "lucide-react";
import { QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { addCartItem, removeCartItem, updateCartQuantity, type CartItem } from "../features/customer/cart";
import { CustomerCardDetailPage } from "../features/customer/CustomerCardDetailPage";
import { CustomerCartPage } from "../features/customer/CustomerCartPage";
import { CustomerCatalogPage } from "../features/customer/CustomerCatalogPage";
import { AddCardPanel } from "../features/inventory/AddCardPanel";
import { InventoryPage } from "../features/inventory/InventoryPage";
import { SalesLogPage } from "../features/sales/SalesLogPage";
import { SettingsPage } from "../features/settings/SettingsPage";
import { fetchSettings, updateSettings } from "./apiClient";
import { signOut, useAdminSession } from "./auth";
import { LoginPage } from "./LoginPage";
import { queryClient } from "./queryClient";

type AdminPage = "Inventory" | "Sales Log" | "Import Review" | "Settings";
type CustomerPage = "Customer Catalog" | "Customer Cart";
type Page = AdminPage | CustomerPage;
type Portal = "admin" | "customer";

const adminPages: AdminPage[] = ["Inventory", "Sales Log", "Import Review", "Settings"];
const customerPages: CustomerPage[] = ["Customer Catalog", "Customer Cart"];

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AppContent />
    </QueryClientProvider>
  );
}

function AppContent() {
  const session = useAdminSession();
  const isSignedIn = session.status === "signedIn";
  const initialRoute = getRouteState();
  const [portal, setPortal] = useState<Portal>(initialRoute.portal);
  const [page, setPage] = useState<Page>(initialRoute.page);
  const [isDarkMode, setIsDarkMode] = useState(false);
  const [isAddCardOpen, setIsAddCardOpen] = useState(false);
  const [inventoryRefreshKey, setInventoryRefreshKey] = useState(0);
  const [defaultMultiplier, setDefaultMultiplier] = useState("50");
  // True when the previous history entry is the catalog list, so Back can restore its filters.
  const cameFromCatalog = useRef(false);
  const [selectedCustomerListingId, setSelectedCustomerListingId] = useState<string | null>(
    initialRoute.selectedCustomerListingId
  );
  const [cart, setCart] = useState<CartItem[]>([]);
  const [cartConfirmationItem, setCartConfirmationItem] = useState<string | null>(null);

  useEffect(() => {
    document.documentElement.dataset.theme = isDarkMode ? "dark" : "light";
  }, [isDarkMode]);

  useEffect(() => {
    // Settings are admin-only; load them once the admin is signed in.
    if (!isSignedIn) {
      return;
    }
    fetchSettings()
      .then((settings) => {
        setDefaultMultiplier(settings.default_multiplier);
        setIsDarkMode(settings.theme === "dark");
      })
      .catch(() => undefined);
  }, [isSignedIn]);

  useEffect(() => {
    function handlePopState() {
      const nextRoute = getRouteState();
      setPortal(nextRoute.portal);
      setPage(nextRoute.page);
      setSelectedCustomerListingId(nextRoute.selectedCustomerListingId);
    }

    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  async function handleThemeChange(nextDarkMode: boolean) {
    setIsDarkMode(nextDarkMode);
    try {
      await updateSettings({ theme: nextDarkMode ? "dark" : "light" });
    } catch {
      // The Settings page save button remains the source of truth if the local API is unavailable.
    }
  }

  const actions = useMemo(() => {
    if (page === "Inventory") {
      return (
        <div className="top-actions" aria-label="Inventory actions">
          <button
            className="button button-primary"
            onClick={() => setIsAddCardOpen(true)}
            type="button"
          >
            <Plus size={16} />
            Add Card
          </button>
          <button
            className="button"
            onClick={() => window.dispatchEvent(new Event("inventory:import"))}
            type="button"
          >
            <Upload size={16} />
            Import CSV
          </button>
          <button
            className="button"
            onClick={() => window.dispatchEvent(new Event("inventory:refresh"))}
            type="button"
          >
            <RefreshCw size={16} />
            Refresh Prices
          </button>
        </div>
      );
    }

    if (page === "Customer Catalog") {
      return (
        <div className="top-actions" aria-label="Customer catalog actions">
          <button className="button" onClick={() => navigateToPage("Customer Cart")} type="button">
            <ShoppingCart size={16} />
            View cart
          </button>
        </div>
      );
    }

    if (page === "Customer Cart") {
      return (
        <div className="top-actions" aria-label="Customer cart actions">
          <button
            className="button"
            onClick={() => {
              navigateToPage("Customer Catalog");
            }}
            type="button"
          >
            <ArrowLeft size={16} />
            Continue browsing
          </button>
        </div>
      );
    }

    return null;
  }, [page]);

  function openCustomerDetails(listingId: string) {
    cameFromCatalog.current = page === "Customer Catalog" && !selectedCustomerListingId;
    setPortal("customer");
    setSelectedCustomerListingId(listingId);
    setPage("Customer Catalog");
    pushPath(`/customer/cards/${listingId}`);
  }

  function backToCatalog() {
    if (cameFromCatalog.current) {
      cameFromCatalog.current = false;
      window.history.back();
    } else {
      navigateToPage("Customer Catalog");
    }
  }

  function navigateToPage(nextPage: Page) {
    const nextPortal = isCustomerPage(nextPage) ? "customer" : "admin";
    setPortal(nextPortal);
    setPage(nextPage);
    setSelectedCustomerListingId(null);
    pushPath(pathForPage(nextPage));
  }

  function switchPortal(nextPortal: Portal) {
    navigateToPage(nextPortal === "customer" ? "Customer Catalog" : "Inventory");
  }

  function addCustomerCartItem(item: Omit<CartItem, "quantity">) {
    setCart((currentCart) => addCartItem(currentCart, item));
    setCartConfirmationItem(item.name);
  }

  function continueCustomerBrowsing() {
    setCartConfirmationItem(null);
    navigateToPage("Customer Catalog");
  }

  const pageTitle =
    selectedCustomerListingId && page === "Customer Catalog"
      ? "Card Details"
      : page === "Customer Catalog"
        ? "Mana Hub"
        : page;
  const pages = portal === "customer" ? customerPages : adminPages;

  if (portal === "admin" && session.status === "loading") {
    return <div className="login-shell" aria-busy="true" />;
  }

  if (portal === "admin" && session.status === "signedOut") {
    return <LoginPage onBrowseStore={() => switchPortal("customer")} />;
  }

  return (
    <div className="app-shell">
      <aside className="sidebar" aria-label="Primary">
        <div className="brand">
          <div className="brand-mark">{portal === "customer" ? "C" : "M"}</div>
          <div>
            <strong>{portal === "customer" ? "Mana Hub" : "MTG Inventory"}</strong>
            <span>{portal === "customer" ? "Customer storefront" : "Admin console"}</span>
          </div>
        </div>

        <nav className="nav-list" aria-label="Sections">
          {pages.map((item) => (
            <button
              className={item === page ? "nav-item active" : "nav-item"}
              key={item}
              onClick={() => {
                navigateToPage(item);
              }}
              type="button"
            >
              {item === "Settings" ? <Settings size={16} /> : null}
              {item === "Customer Catalog" ? <Store size={16} /> : null}
              {item === "Customer Cart" ? <ShoppingCart size={16} /> : null}
              {portal === "customer" ? item.replace("Customer ", "") : item}
            </button>
          ))}
        </nav>

        <button
          className="button portal-switch"
          onClick={() => switchPortal(portal === "customer" ? "admin" : "customer")}
          type="button"
        >
          {portal === "customer" ? "Admin side" : "Customer side"}
        </button>

        {portal === "admin" && session.status === "signedIn" ? (
          <div className="session-box">
            <span className="muted" title={session.email}>{session.email}</span>
            <button className="button" onClick={() => void signOut()} type="button">
              <LogOut size={16} />
              Sign out
            </button>
          </div>
        ) : null}

        <label className="theme-toggle">
          <Moon size={16} />
          <span>Dark mode</span>
          <input
            aria-label="Quick dark mode"
            checked={isDarkMode}
            onChange={(event) => void handleThemeChange(event.target.checked)}
            role="switch"
            type="checkbox"
          />
        </label>
      </aside>

      <main className="workspace">
        <header className="page-header">
          <div>
            <p className="eyebrow">{portal === "customer" ? "Customer storefront" : "Admin console"}</p>
            <h1>{pageTitle}</h1>
          </div>
          {actions}
        </header>

        {page === "Inventory" ? (
          <InventoryPage refreshKey={inventoryRefreshKey} />
        ) : null}
        {page === "Settings" ? (
          <SettingsPage
            isDarkMode={isDarkMode}
            setIsDarkMode={handleThemeChange}
            onSettingsSaved={(settings) => {
              setDefaultMultiplier(settings.default_multiplier);
              setIsDarkMode(settings.theme === "dark");
            }}
          />
        ) : null}
        {page === "Sales Log" ? (
          <SalesLogPage />
        ) : null}
        {page === "Customer Catalog" && !selectedCustomerListingId ? (
          <CustomerCatalogPage onAddToCart={addCustomerCartItem} onViewDetails={openCustomerDetails} />
        ) : null}
        {page === "Customer Catalog" && selectedCustomerListingId ? (
          <CustomerCardDetailPage
            scryfallId={selectedCustomerListingId}
            onAddToCart={addCustomerCartItem}
            onBackToCatalog={backToCatalog}
            onViewDetails={openCustomerDetails}
          />
        ) : null}
        {page === "Customer Cart" ? (
          <CustomerCartPage
            cart={cart}
            onQuantityChange={(itemId, quantity) =>
              setCart((currentCart) => updateCartQuantity(currentCart, itemId, quantity))
            }
            onRemove={(itemId) => setCart((currentCart) => removeCartItem(currentCart, itemId))}
          />
        ) : null}
        {page === "Import Review" ? (
          <PlaceholderPage
            title="CSV review queue"
            text="Ambiguous or unresolved import rows will land here so valid rows can still import immediately."
          />
        ) : null}
      </main>
      {isAddCardOpen ? (
        <AddCardPanel
          defaultMultiplier={defaultMultiplier}
          onClose={() => setIsAddCardOpen(false)}
          onSaved={() => {
            setIsAddCardOpen(false);
            setInventoryRefreshKey((value) => value + 1);
          }}
        />
      ) : null}
      {cartConfirmationItem ? (
        <div className="modal-backdrop" role="presentation">
          <section
            aria-labelledby="cart-confirmation-title"
            aria-modal="true"
            className="modal confirm-dialog"
            role="dialog"
          >
            <p className="eyebrow">Cart updated</p>
            <h2 id="cart-confirmation-title">Successfully added to cart</h2>
            <p className="muted">{cartConfirmationItem} is now in your cart.</p>
            <div className="drawer-actions">
              <button className="button button-primary" onClick={continueCustomerBrowsing} type="button">
                Continue browsing
              </button>
              <button className="button" onClick={() => setCartConfirmationItem(null)} type="button">
                Stay here
              </button>
            </div>
          </section>
        </div>
      ) : null}
    </div>
  );
}

function getRouteState(): {
  portal: Portal;
  page: Page;
  selectedCustomerListingId: string | null;
} {
  const path = window.location.pathname;

  if (path.startsWith("/customer/cart")) {
    return { portal: "customer", page: "Customer Cart", selectedCustomerListingId: null };
  }

  if (path.startsWith("/customer/cards/")) {
    return {
      portal: "customer",
      page: "Customer Catalog",
      selectedCustomerListingId: decodeURIComponent(path.replace("/customer/cards/", ""))
    };
  }

  if (path.startsWith("/customer")) {
    return { portal: "customer", page: "Customer Catalog", selectedCustomerListingId: null };
  }

  return { portal: "admin", page: "Inventory", selectedCustomerListingId: null };
}

function isCustomerPage(page: Page): page is CustomerPage {
  return page === "Customer Catalog" || page === "Customer Cart";
}

function pathForPage(page: Page): string {
  if (page === "Customer Catalog") {
    return "/customer";
  }

  if (page === "Customer Cart") {
    return "/customer/cart";
  }

  return "/";
}

function pushPath(path: string) {
  if (window.location.pathname !== path) {
    window.history.pushState(null, "", path);
  }
}

function PlaceholderPage({ title, text }: { title: string; text: string }) {
  return (
    <section className="panel empty-state">
      <h2>{title}</h2>
      <p>{text}</p>
    </section>
  );
}
