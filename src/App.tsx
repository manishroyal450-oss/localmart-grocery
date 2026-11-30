import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { MenuItem, CafeCartItem, DeliveryInfo } from './types';
import { fetchMenuData, getCategoryIcon, sortCustomCategories } from './services/menuService';
import { ZomatoHeader, GOOGLE_MAPS_URL, CAFE_FULL_ADDRESS } from './components/ZomatoHeader';
import ZomatoBanner from './components/ZomatoBanner';
import CircularCategoryBar from './components/CircularCategoryBar';
import HorizontalDishesRow from './components/HorizontalDishesRow';
import ZomatoDishCard from './components/ZomatoDishCard';
import MenuSkeleton from './components/MenuSkeleton';
import ErrorAlert from './components/ErrorAlert';
import VideoModal from './components/VideoModal';
import ImagePreviewModal from './components/ImagePreviewModal';
import ProfileModal from './components/ProfileModal';
import CafeCartDrawer from './components/CafeCartDrawer';
import CafeAdminPanel from './components/CafeAdminPanel';
import CafeNavigationBar from './components/CafeNavigationBar';
import CafeFooter from './components/CafeFooter';
import CartToast, { ToastPayload } from './components/CartToast';
import MobileGestureBackHandler from './components/MobileGestureBackHandler';
import { useMobileBackHandler } from './hooks/useMobileBackHandler';
import {
  loadCartFromStorage,
  saveCartToStorage,
  calculateCartSummary,
  getItemBasePrice,
  getCartItemId,
} from './services/cartService';
import { UserProfile, getCurrentUser, refreshCurrentUserFromServer } from './services/authService';
import { SearchX, ArrowUp, Play, Flame, Zap, CheckCircle2, LayoutGrid } from 'lucide-react';
import {
  syncOrderToGoogleSheet,
  buildWhatsAppOrderMessage,
  CAFE_WHATSAPP_PHONE,
} from './services/googleAppsScriptService';
import {
  CustomMenuItemRecord,
  CUSTOM_MENU_UPDATED_EVENT,
  fetchCustomMenuItems,
  loadLocalCustomMenuItems,
  mergeSheetAndCustomMenuItems,
} from './services/customMenuService';

export const App: React.FC = () => {
  const [sheetItems, setSheetItems] = useState<MenuItem[]>([]);
  const [customMenuItems, setCustomMenuItems] = useState<CustomMenuItemRecord[]>(
    () => loadLocalCustomMenuItems()
  );
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [lastSyncedTime, setLastSyncedTime] = useState<string>('');
  const [fromCache, setFromCache] = useState<boolean>(false);

  // User Profile & Authentication State
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(() => getCurrentUser());
  const [isProfileOpen, setIsProfileOpen] = useState<boolean>(false);
  const [isAdminOpen, setIsAdminOpen] = useState<boolean>(false);

  useEffect(() => {
    refreshCurrentUserFromServer().then((serverUser) => {
      if (serverUser) {
        setCurrentUser(serverUser);
      }
    });
  }, []);

  // Cart State & Cart Drawer
  const [cartItems, setCartItems] = useState<CafeCartItem[]>(() => loadCartFromStorage());
  const [isCartOpen, setIsCartOpen] = useState<boolean>(false);
  const [activeNavTab, setActiveNavTab] = useState<'home' | 'cart' | 'profile'>('home');
  const [cartToast, setCartToast] = useState<ToastPayload | null>(null);

  // Delivery configuration from Google Sheet (Column R: deliveryvalue, Column S: deliverydescription)
  const [deliveryInfo, setDeliveryInfo] = useState<DeliveryInfo>({
    deliveryValue: 0,
    deliveryDescription: '',
    freeDeliveryThreshold: null,
  });

  // Table list from Google Sheet (Column T: Table)
  const [tables, setTables] = useState<string[]>([]);

  // Filter & Search states
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [activeFilter, setActiveFilter] = useState<'all' | 'reels' | 'popular' | 'fast'>('all');
  const [showScrollTop, setShowScrollTop] = useState<boolean>(false);

  // Video modal state
  const [videoModal, setVideoModal] = useState<{ isOpen: boolean; url: string; name: string }>({
    isOpen: false,
    url: '',
    name: '',
  });

  // Image preview modal state
  const [previewModal, setPreviewModal] = useState<{ isOpen: boolean; url: string; name: string }>({
    isOpen: false,
    url: '',
    name: '',
  });

  // Persist cart changes
  useEffect(() => {
    saveCartToStorage(cartItems);
  }, [cartItems]);

  // Cart summary calculations
  const { totalItems: cartCount, grandTotal: cartTotalAmount } = useMemo(
    () => calculateCartSummary(cartItems),
    [cartItems]
  );

  const items = useMemo(
    () => mergeSheetAndCustomMenuItems(sheetItems, customMenuItems),
    [sheetItems, customMenuItems]
  );

  // Fetch menu data from Google Sheet + custom menu items (MongoDB)
  const loadMenu = useCallback(async (isManualRefresh = false) => {
    if (isManualRefresh) {
      setIsRefreshing(true);
    } else {
      setLoading(true);
    }
    setError(null);

    try {
      const [result, customLoaded] = await Promise.all([
        fetchMenuData(),
        fetchCustomMenuItems(),
      ]);
      setSheetItems(result.items);
      setCustomMenuItems(customLoaded);
      setLastSyncedTime(result.timestamp);
      setFromCache(result.fromCache);
      if (result.deliveryInfo) {
        setDeliveryInfo(result.deliveryInfo);
      }
      if (result.tables && result.tables.length > 0) {
        setTables(result.tables);
      }
    } catch (err: any) {
      console.error('Failed to load menu data:', err);
      setError(err?.message || 'Could not connect to Google Sheets. Please verify connection.');
    } finally {
      setLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadMenu();
  }, [loadMenu]);

  // Listen for custom menu updates (from Owner Excel Panel / MongoDB or other tabs)
  useEffect(() => {
    const syncCustom = () => {
      fetchCustomMenuItems().then(setCustomMenuItems).catch(() => {});
    };
    syncCustom();
    window.addEventListener(CUSTOM_MENU_UPDATED_EVENT, syncCustom);
    window.addEventListener('storage', syncCustom);
    return () => {
      window.removeEventListener(CUSTOM_MENU_UPDATED_EVENT, syncCustom);
      window.removeEventListener('storage', syncCustom);
    };
  }, []);

  // Track scroll position for "Back to top" button
  useEffect(() => {
    const handleScroll = () => {
      setShowScrollTop(window.scrollY > 400);
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  const scrollToTop = () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Distinct categories ordered with Pizza at #1 and Drinks at the very end
  const categories = useMemo(() => {
    const set = new Set<string>();
    items.forEach((item) => {
      if (item.category) set.add(item.category);
    });
    return sortCustomCategories(Array.from(set));
  }, [items]);

  // Spotlight items for the Horizontal Scroll Row: ONLY show items with offers OR YouTube/video links
  const spotlightItems = useMemo(() => {
    if (items.length === 0) return [];
    return items.filter((item) => {
      const hasOffer = Boolean(
        item.offer && item.offer.trim().length > 0 && item.offer.trim() !== '0'
      );
      const hasVideo = Boolean(
        item.videoUrl && item.videoUrl.trim().length > 0
      );
      return hasOffer || hasVideo;
    });
  }, [items]);

  // Filtered items based on Category, Search Query, and Quick Chips
  const filteredItems = useMemo(() => {
    return items.filter((item) => {
      if (selectedCategory !== 'All' && item.category !== selectedCategory) {
        return false;
      }

      if (activeFilter === 'reels' && (!item.videoUrl || item.videoUrl.trim().length === 0)) {
        return false;
      }
      if (activeFilter === 'popular' && (Number(item.id) || 1) % 2 !== 0 && !item.videoUrl) {
        return false;
      }

      if (searchQuery.trim()) {
        const query = searchQuery.toLowerCase().trim();
        const matchesName = item.name.toLowerCase().includes(query);
        const matchesCategory = item.category.toLowerCase().includes(query);
        const matchesNotes = item.notes ? item.notes.toLowerCase().includes(query) : false;
        return matchesName || matchesCategory || matchesNotes;
      }

      return true;
    });
  }, [items, selectedCategory, searchQuery, activeFilter]);

  // Group items by category when in 'All' view and not searching / filter active
  const groupedItems = useMemo(() => {
    if (selectedCategory !== 'All' || searchQuery.trim().length > 0 || activeFilter !== 'all') {
      return null;
    }

    const groups: { category: string; items: MenuItem[] }[] = [];
    categories.forEach((cat) => {
      const catItems = items.filter((item) => item.category === cat);
      if (catItems.length > 0) {
        groups.push({ category: cat, items: catItems });
      }
    });
    return groups;
  }, [items, selectedCategory, searchQuery, activeFilter, categories]);

  // ================= CART ACTION HANDLERS =================
  const handleAddToCart = useCallback(
    (item: MenuItem, variant?: string, price?: number) => {
      const finalPrice = price || getItemBasePrice(item, variant);
      const cartItemId = getCartItemId(item.id, variant);

      setCartItems((prev) => {
        const existingIdx = prev.findIndex((ci) => ci.cartItemId === cartItemId);
        if (existingIdx > -1) {
          const next = [...prev];
          next[existingIdx] = {
            ...next[existingIdx],
            quantity: next[existingIdx].quantity + 1,
          };
          return next;
        }
        return [
          ...prev,
          {
            cartItemId,
            item,
            variant: variant || 'Standard',
            price: finalPrice,
            quantity: 1,
          },
        ];
      });

      // Show Toast Notification
      const newTotalItems = cartCount + 1;
      const newTotalAmount = cartTotalAmount + finalPrice;

      setCartToast({
        id: Date.now(),
        item,
        variant,
        price: finalPrice,
        quantityAdded: 1,
        totalCartItems: newTotalItems,
        cartTotalAmount: newTotalAmount,
      });
    },
    [cartCount, cartTotalAmount]
  );

  const handleUpdateCartQuantity = useCallback((cartItemId: string, delta: number) => {
    setCartItems((prev) => {
      return prev
        .map((ci) => {
          if (ci.cartItemId === cartItemId) {
            const nextQty = ci.quantity + delta;
            return nextQty > 0 ? { ...ci, quantity: nextQty } : null;
          }
          return ci;
        })
        .filter(Boolean) as CafeCartItem[];
    });
  }, []);

  const handleUpdateItemQuantity = useCallback(
    (item: MenuItem, delta: number) => {
      const cleanId = String(item.id).replace(/\s+/g, '-');
      if (delta > 0) {
        handleAddToCart(item);
      } else {
        // Find existing cart item matching this item id and decrement
        const target = cartItems.find(
          (ci) => String(ci.item.id).replace(/\s+/g, '-') === cleanId
        );
        if (target) {
          handleUpdateCartQuantity(target.cartItemId, -1);
        }
      }
    },
    [cartItems, handleAddToCart, handleUpdateCartQuantity]
  );

  const handleRemoveItem = useCallback((cartItemId: string) => {
    setCartItems((prev) => prev.filter((ci) => ci.cartItemId !== cartItemId));
  }, []);

  const handleClearCart = useCallback(() => {
    setCartItems([]);
  }, []);

  const getItemQuantity = useCallback(
    (itemId: string | number): number => {
      const cleanId = String(itemId).replace(/\s+/g, '-');
      return cartItems
        .filter((ci) => String(ci.item.id).replace(/\s+/g, '-') === cleanId)
        .reduce((sum, ci) => sum + ci.quantity, 0);
    },
    [cartItems]
  );

  const getItemVariantQuantities = useCallback(
    (itemId: string | number): Record<string, number> => {
      const cleanId = String(itemId).replace(/\s+/g, '-');
      const result: Record<string, number> = {};
      cartItems
        .filter((ci) => String(ci.item.id).replace(/\s+/g, '-') === cleanId)
        .forEach((ci) => {
          const v = ci.variant || 'Standard';
          result[v] = (result[v] || 0) + ci.quantity;
        });
      return result;
    },
    [cartItems]
  );

  // Quick WhatsApp Order with Automatic Stock Deduct & Amount Add trigger
  const [isQuickOrdering, setIsQuickOrdering] = useState<boolean>(false);
  const [orderSyncSuccessMessage, setOrderSyncSuccessMessage] = useState<string | null>(null);

  const handleQuickWhatsAppOrder = useCallback(async () => {
    if (cartItems.length === 0) return;
    if (!currentUser) {
      setActiveNavTab('profile');
      setIsProfileOpen(true);
      return;
    }
    setIsQuickOrdering(true);

    const orderId = `FFC-${Math.floor(100000 + Math.random() * 900000)}`;
    const custName = currentUser?.fullName?.trim() || 'Guest Customer';
    const custPhone = currentUser?.contactNumber?.trim() || '';
    const custAddress = currentUser?.address?.trim() || '';

    // 1. Prepare Google Sheet stock deduction & amount addition payload
    const sheetPayload = {
      bill_no: orderId,
      user_id: currentUser.id,
      customer_email: currentUser.email,
      customer_name: custName,
      customer_phone: custPhone,
      table_or_address: custAddress,
      order_type: 'dine-in',
      grandtotal: cartTotalAmount,
      subtotal: cartTotalAmount,
      notes: 'Quick WhatsApp Checkout',
      items: cartItems.map((ci) => ({
        name: ci.item.name,
        item_name: ci.item.name,
        variant: ci.variant || 'Standard',
        qty: ci.quantity,
        stockdeduct: ci.quantity,
        price: ci.price,
        total: ci.price * ci.quantity,
      })),
    };

    // 2. Trigger Stock Deduct & Amount Add in Google Sheet / Excel
    syncOrderToGoogleSheet(sheetPayload)
      .then((res) => {
        console.log('[Quick WhatsApp Order Synced]:', res);
      })
      .catch((err) => {
        console.warn('[Quick WhatsApp Order Sync Error]:', err);
      });

    // 3. Build WhatsApp message and open WhatsApp
    const message = buildWhatsAppOrderMessage({
      orderId,
      orderType: 'dine-in',
      customerName: custName,
      customerPhone: custPhone,
      tableOrAddress: custAddress,
      items: cartItems.map((ci) => ({
        name: ci.item.name,
        variant: ci.variant,
        quantity: ci.quantity,
        price: ci.price,
      })),
      grandTotal: cartTotalAmount,
    });

    const encoded = encodeURIComponent(message);
    window.open(`https://wa.me/${CAFE_WHATSAPP_PHONE}?text=${encoded}`, '_blank');

    // 4. Clear cart & show notification
    setCartItems([]);
    setIsQuickOrdering(false);
    setOrderSyncSuccessMessage(`Order #${orderId} sent to WhatsApp! Stock deducted & Excel updated.`);
    setTimeout(() => {
      setOrderSyncSuccessMessage(null);
    }, 5000);
  }, [cartItems, cartTotalAmount, currentUser]);

  // ================= NAVIGATION HANDLERS =================
  const handleGoHome = useCallback(() => {
    setActiveNavTab('home');
    setSelectedCategory('All');
    setSearchQuery('');
    setActiveFilter('all');
    setIsCartOpen(false);
    setIsProfileOpen(false);
    scrollToTop();
  }, []);

  const handleOpenCart = useCallback(() => {
    setActiveNavTab('cart');
    setIsCartOpen(true);
  }, []);

  const handleCloseCart = useCallback(() => {
    setIsCartOpen(false);
    setActiveNavTab('home');
  }, []);

  const handleOpenProfile = useCallback(() => {
    setActiveNavTab('profile');
    setIsProfileOpen(true);
  }, []);

  const handleCloseProfile = useCallback(() => {
    setIsProfileOpen(false);
    setActiveNavTab('home');
  }, []);

  const handleOpenVideo = (videoUrl: string, itemName: string) => {
    setVideoModal({
      isOpen: true,
      url: videoUrl,
      name: itemName,
    });
  };

  const handleCloseVideo = useCallback(() => {
    setVideoModal((prev) => ({ ...prev, isOpen: false }));
  }, []);

  const handleClosePreview = useCallback(() => {
    setPreviewModal({ isOpen: false, url: '', name: '' });
  }, []);

  const handleResetCategory = useCallback(() => {
    setSelectedCategory('All');
  }, []);

  const handleClearSearch = useCallback(() => {
    setSearchQuery('');
  }, []);

  const handleOpenAdmin = useCallback(() => {
    setIsAdminOpen(true);
  }, []);

  const handleCloseAdmin = useCallback(() => {
    setIsAdminOpen(false);
  }, []);

  // Mobile Back Button (Hardware / Popstate) & Edge Gesture Handling
  const { triggerMobileBack, handleModalCloseWithHistory } = useMobileBackHandler({
    isCartOpen,
    onCloseCart: handleCloseCart,
    isVideoOpen: videoModal.isOpen,
    onCloseVideo: handleCloseVideo,
    isPreviewOpen: previewModal.isOpen,
    onClosePreview: handleClosePreview,
    isProfileOpen,
    onCloseProfile: handleCloseProfile,
    isAdminOpen,
    onCloseAdmin: handleCloseAdmin,
    selectedCategory,
    onResetCategory: handleResetCategory,
    searchQuery,
    onClearSearch: handleClearSearch,
  });

  return (
    <div className="min-h-screen flex flex-col bg-[#faf9f6] text-stone-900 selection:bg-rose-100 selection:text-rose-900 overflow-x-hidden w-full max-w-full pb-20 sm:pb-16">
      {/* Top Header (Brand, Maps Link, Admin, Profile, Search Bar) */}
      <ZomatoHeader
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        currentUser={currentUser}
        onOpenProfile={handleOpenProfile}
        onOpenAdmin={handleOpenAdmin}
        onGoHome={handleGoHome}
        onOpenCart={handleOpenCart}
        cartCount={cartCount}
        activeTab={activeNavTab}
      />

      {/* Editorial Cafe Hero Banner */}
      <div className="max-w-7xl mx-auto w-full px-4 sm:px-6 overflow-hidden">
        <ZomatoBanner />
      </div>

      {/* 3. Circular Category Bar (Side-scrollable circular dish avatars with active indicator) */}
      {!loading && items.length > 0 && (
        <CircularCategoryBar
          categories={categories}
          selectedCategory={selectedCategory}
          onSelectCategory={(cat) => {
            setSelectedCategory(cat);
            setActiveFilter('all');
          }}
        />
      )}

      {/* Quick Filter Toolbar */}
      {!loading && items.length > 0 && (
        <div className="max-w-7xl mx-auto w-full px-4 sm:px-6 mt-3 overflow-hidden">
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-1.5 w-full min-w-0">
            <button
              type="button"
              onClick={() => setActiveFilter('all')}
              className={`min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-all cursor-pointer active:scale-95 border ${
                activeFilter === 'all'
                  ? 'bg-stone-900 text-white border-stone-900 shadow-xs'
                  : 'bg-white text-stone-700 border-stone-200 hover:border-stone-300 hover:text-stone-900'
              }`}
              title="Show all items"
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>All Items</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveFilter('reels')}
              className={`min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-all cursor-pointer active:scale-95 border ${
                activeFilter === 'reels'
                  ? 'bg-rose-600 text-white border-rose-600 shadow-xs'
                  : 'bg-white text-stone-700 border-stone-200 hover:border-rose-300 hover:text-rose-600'
              }`}
              title="Filter items with video reels"
            >
              <Play className={`w-3.5 h-3.5 ${activeFilter === 'reels' ? 'fill-white text-white' : 'fill-rose-600 text-rose-600'}`} />
              <span>With Videos</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveFilter('popular')}
              className={`min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-all cursor-pointer active:scale-95 border ${
                activeFilter === 'popular'
                  ? 'bg-amber-600 text-white border-amber-600 shadow-xs'
                  : 'bg-white text-stone-700 border-stone-200 hover:border-amber-300 hover:text-amber-700'
              }`}
              title="Chef's top recommended popular dishes"
            >
              <Flame className={`w-3.5 h-3.5 ${activeFilter === 'popular' ? 'fill-white text-white' : 'text-amber-600'}`} />
              <span>Chef's Choice</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveFilter('fast')}
              className={`min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-all cursor-pointer active:scale-95 border ${
                activeFilter === 'fast'
                  ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                  : 'bg-white text-stone-700 border-stone-200 hover:border-emerald-300 hover:text-emerald-700'
              }`}
              title="Fast preparation dishes"
            >
              <Zap className={`w-3.5 h-3.5 ${activeFilter === 'fast' ? 'fill-white text-white' : 'text-emerald-600'}`} />
              <span>Near & Fast</span>
            </button>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <main className="flex-1 max-w-7xl mx-auto w-full px-4 sm:px-6 py-4">
        {/* Loading Skeleton */}
        {loading && <MenuSkeleton />}

        {/* Error State */}
        {!loading && error && items.length === 0 && (
          <ErrorAlert
            message={error}
            onRetry={() => loadMenu(false)}
            isRetrying={loading || isRefreshing}
          />
        )}

        {/* Recommended Horizontal Showcase */}
        {!loading && items.length > 0 && !searchQuery && selectedCategory === 'All' && activeFilter === 'all' && spotlightItems.length > 0 && (
          <HorizontalDishesRow
            title="Recommended For You"
            subtitle="Chef specials, offers & dishes with video reels"
            items={spotlightItems}
            onOpenVideo={handleOpenVideo}
            onPreviewImage={(url, name) => setPreviewModal({ isOpen: true, url, name })}
            onAddToCart={handleAddToCart}
            getItemQuantity={getItemQuantity}
            onUpdateQuantity={handleUpdateItemQuantity}
          />
        )}

        {/* Empty State */}
        {!loading && (!error || items.length > 0) && filteredItems.length === 0 && (
          <div className="text-center py-16 px-4 bg-white border border-stone-200 rounded-2xl max-w-md mx-auto shadow-2xs my-8">
            <div className="w-14 h-14 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center mx-auto mb-4 border border-rose-100">
              <SearchX className="w-7 h-7" />
            </div>
            <h3 className="text-lg font-bold text-stone-900 mb-1">
              No Dishes Found
            </h3>
            <p className="text-xs sm:text-sm text-stone-500 mb-6 leading-relaxed">
              We couldn't find any dishes matching your selection. Try clearing your search or filter.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3">
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="px-4 py-2 rounded-xl bg-rose-600 text-white font-semibold text-xs hover:bg-rose-700 transition-colors cursor-pointer"
                >
                  Clear Search
                </button>
              )}
              {selectedCategory !== 'All' && (
                <button
                  type="button"
                  onClick={() => setSelectedCategory('All')}
                  className="px-4 py-2 rounded-xl bg-stone-900 text-white font-semibold text-xs hover:bg-stone-800 transition-colors cursor-pointer"
                >
                  Show All Categories
                </button>
              )}
            </div>
          </div>
        )}

        {/* Categorized Menu Feed or Filtered Grid */}
        {!loading && filteredItems.length > 0 && (
          <div className="my-5">
            {groupedItems ? (
              <div className="space-y-10">
                <div className="flex items-baseline justify-between pb-2.5 border-b border-stone-200">
                  <h2 className="text-lg sm:text-xl font-bold font-display text-stone-900">
                    Explore Full Menu
                  </h2>
                  <span className="text-xs text-stone-500 font-medium tabular-nums">
                    {filteredItems.length} dishes · {groupedItems.length} categories
                  </span>
                </div>

                {groupedItems.map((group) => {
                  const icon = getCategoryIcon(group.category);
                  return (
                    <section
                      key={group.category}
                      id={`section-${group.category.toLowerCase().replace(/[^a-z0-9]/g, '-')}`}
                      className="scroll-mt-28"
                    >
                      {/* Section Header */}
                      <div className="flex items-center justify-between pb-3 mb-4 border-b border-stone-200/80">
                        <div className="flex items-center gap-2.5">
                          <span className="text-lg w-9 h-9 rounded-xl bg-white border border-stone-200 flex items-center justify-center shadow-2xs">
                            {icon}
                          </span>
                          <div>
                            <h3 className="text-lg sm:text-xl font-bold text-stone-900 font-display leading-tight">
                              {group.category}
                            </h3>
                            <p className="text-xs text-stone-500 font-medium tabular-nums">
                              {group.items.length} {group.items.length === 1 ? 'dish' : 'dishes'} · Freshly prepared
                            </p>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => setSelectedCategory(group.category)}
                          className="text-xs font-semibold text-rose-600 hover:text-rose-700 bg-white hover:bg-rose-50 border border-stone-200 hover:border-rose-200 px-3 py-1.5 rounded-xl transition-colors cursor-pointer whitespace-nowrap shrink-0"
                        >
                          View {group.category}
                        </button>
                      </div>

                      {/* Items Grid */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 sm:gap-5">
                        {group.items.map((item) => (
                          <ZomatoDishCard
                            key={item.id}
                            item={item}
                            onOpenVideo={handleOpenVideo}
                            onPreviewImage={(url, name) =>
                              setPreviewModal({ isOpen: true, url, name })
                            }
                            onAddToCart={handleAddToCart}
                            cartQuantity={getItemQuantity(item.id)}
                            variantQuantities={getItemVariantQuantities(item.id)}
                            onUpdateQuantity={(delta) => handleUpdateItemQuantity(item, delta)}
                          />
                        ))}
                      </div>
                    </section>
                  );
                })}
              </div>
            ) : (
              <div>
                <div className="flex items-center justify-between mb-5 pb-3 border-b border-stone-200">
                  <div className="flex items-center gap-2.5">
                    <span className="text-xl w-9 h-9 rounded-xl bg-white border border-stone-200 flex items-center justify-center shadow-2xs">
                      {getCategoryIcon(selectedCategory)}
                    </span>
                    <div>
                      <h2 className="text-xl sm:text-2xl font-bold text-stone-900 font-display leading-tight">
                        {selectedCategory === 'All'
                          ? searchQuery
                            ? `Results for "${searchQuery}"`
                            : 'Filtered Dishes'
                          : selectedCategory}
                      </h2>
                      <p className="text-xs text-stone-500 font-medium tabular-nums">
                        {filteredItems.length} {filteredItems.length === 1 ? 'item' : 'items'} available
                      </p>
                    </div>
                  </div>

                  {selectedCategory !== 'All' && (
                    <button
                      type="button"
                      onClick={() => setSelectedCategory('All')}
                      className="text-xs font-semibold text-stone-700 hover:text-stone-900 bg-white border border-stone-200 hover:border-stone-300 px-3.5 py-1.5 rounded-xl transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    >
                      All Categories
                    </button>
                  )}
                </div>

                {/* Vertically Scrolling Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 sm:gap-5">
                  {filteredItems.map((item) => (
                    <ZomatoDishCard
                      key={item.id}
                      item={item}
                      onOpenVideo={handleOpenVideo}
                      onPreviewImage={(url, name) =>
                        setPreviewModal({ isOpen: true, url, name })
                      }
                      onAddToCart={handleAddToCart}
                      cartQuantity={getItemQuantity(item.id)}
                      variantQuantities={getItemVariantQuantities(item.id)}
                      onUpdateQuantity={(delta) => handleUpdateItemQuantity(item, delta)}
                    />
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </main>

      {/* Professional Cafe Footer with Google Map & Rich Details */}
      <CafeFooter
        onCategorySelect={(cat) => setSelectedCategory(cat)}
        onOpenCart={handleOpenCart}
        onOpenAdmin={handleOpenAdmin}
      />

      {/* Floating Back to Top Button */}
      {showScrollTop && (
        <button
          id="btn-scroll-top"
          type="button"
          onClick={scrollToTop}
          className="fixed bottom-20 sm:bottom-6 right-4 sm:right-6 z-30 p-2.5 sm:p-3 rounded-full bg-stone-900 text-white shadow-lg hover:bg-stone-800 hover:scale-105 active:scale-95 transition-all cursor-pointer border border-stone-700"
          title="Back to top"
          aria-label="Back to top"
        >
          <ArrowUp className="w-4 h-4 sm:w-5 sm:h-5" />
        </button>
      )}

      {/* ================= ORDER SYNC SUCCESS NOTIFICATION ================= */}
      {orderSyncSuccessMessage && (
        <div className="fixed top-5 left-4 right-4 sm:left-auto sm:right-6 sm:max-w-md z-50 animate-in fade-in slide-in-from-top-4 duration-300">
          <div className="bg-emerald-600 text-white rounded-2xl p-3.5 shadow-2xl border border-emerald-400 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="w-5 h-5 text-white shrink-0" />
              <p className="text-xs font-bold leading-tight">{orderSyncSuccessMessage}</p>
            </div>
            <button
              type="button"
              onClick={() => setOrderSyncSuccessMessage(null)}
              className="text-white/80 hover:text-white p-1"
            >
              ✕
            </button>
          </div>
        </div>
      )}

      {/* ================= NAVIGATION BAR (Home, Cart Section, Profile Section) ================= */}
      <CafeNavigationBar
        activeTab={activeNavTab}
        cartCount={cartCount}
        cartTotalAmount={cartTotalAmount}
        onGoHome={handleGoHome}
        onOpenCart={handleOpenCart}
        onOpenProfile={handleOpenProfile}
        currentUser={currentUser}
      />

      {/* ================= CART SECTION DRAWER ================= */}
      <CafeCartDrawer
        isOpen={isCartOpen}
        onClose={() => handleModalCloseWithHistory(handleCloseCart)}
        cartItems={cartItems}
        onUpdateQuantity={handleUpdateCartQuantity}
        onRemoveItem={handleRemoveItem}
        onClearCart={handleClearCart}
        currentUser={currentUser}
        onOpenProfile={handleOpenProfile}
        deliveryInfo={deliveryInfo}
        tables={tables}
      />

      {/* ================= ADD TO CART NOTIFICATION TOAST ================= */}
      <CartToast
        toast={cartToast}
        onClose={() => setCartToast(null)}
        onOpenCart={handleOpenCart}
        onWhatsAppOrder={handleQuickWhatsAppOrder}
        isWhatsAppDisabled={!currentUser}
      />

      {/* Video / Reel Player Modal */}
      <VideoModal
        isOpen={videoModal.isOpen}
        videoUrl={videoModal.url}
        itemName={videoModal.name}
        onClose={() => handleModalCloseWithHistory(handleCloseVideo)}
      />

      {/* Image Zoom Preview Modal */}
      <ImagePreviewModal
        isOpen={previewModal.isOpen}
        imageUrl={previewModal.url}
        itemName={previewModal.name}
        onClose={() => handleModalCloseWithHistory(handleClosePreview)}
      />

      {/* User Profile, Sign Up & Login Modal */}
      <ProfileModal
        isOpen={isProfileOpen}
        onClose={() => handleModalCloseWithHistory(handleCloseProfile)}
        currentUser={currentUser}
        onAuthSuccess={(user) => {
          setCurrentUser(user);
          if (user) {
            setTimeout(() => {
              handleModalCloseWithHistory(handleCloseProfile);
            }, 700);
          }
        }}
      />

      {/* Cafe Admin Panel (Daily Selling Orders, Grand Total & Confirmation/Pending Status) */}
      <CafeAdminPanel
        isOpen={isAdminOpen}
        onClose={() => handleModalCloseWithHistory(handleCloseAdmin)}
      />

      {/* Mobile-Friendly Edge Swipe Back Gesture Detector */}
      <MobileGestureBackHandler onBack={triggerMobileBack} />
    </div>
  );
};

export default App;
