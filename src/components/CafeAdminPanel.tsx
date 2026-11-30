import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  X,
  RefreshCw,
  CheckCircle2,
  Clock,
  Search,
  IndianRupee,
  ShoppingBag,
  FileSpreadsheet,
  AlertCircle,
  Trash2,
  Calendar,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  History,
  Users,
  Receipt,
  Phone,
  Mail,
  MapPin,
  ShieldCheck,
  UserCheck,
  Image as ImageIcon,
} from 'lucide-react';
import { CafeAdminOrder, CafeOrderStatus, SheetSalesSummary } from '../types';
import {
  CAFE_ORDERS_UPDATED_EVENT,
  clearCafeOrdersStorage,
  deleteCafeOrder,
  fetchCafeAdminOrders,
  fetchSheetSalesSummary,
  getTodayDateKey,
  updateCafeOrderStatus,
} from '../services/cafeOrderAdminService';
import {
  UserProfile,
  USER_PROFILES_UPDATED_EVENT,
  deleteAdminUserProfile,
  fetchAdminUserProfiles,
} from '../services/authService';
import OwnerMenuExcelPanel from './OwnerMenuExcelPanel';
import OwnerCustomBannerPanel from './OwnerCustomBannerPanel';

interface CafeAdminPanelProps {
  isOpen: boolean;
  onClose: () => void;
}

export const CafeAdminPanel: React.FC<CafeAdminPanelProps> = ({ isOpen, onClose }) => {
  const [orders, setOrders] = useState<CafeAdminOrder[]>([]);
  const [userProfiles, setUserProfiles] = useState<UserProfile[]>([]);
  const [sheetSummary, setSheetSummary] = useState<SheetSalesSummary>({
    sheetCustomTotal: 0,
    sheetGrandTotal: 0,
    entries: [],
  });
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [adminSection, setAdminSection] = useState<
    'orders' | 'profiles' | 'custom-banner' | 'menu-excel'
  >('orders');
  const [profileSearchTerm, setProfileSearchTerm] = useState<string>('');
  const [confirmDeleteProfileId, setConfirmDeleteProfileId] = useState<string | null>(null);
  const [deletingProfileId, setDeletingProfileId] = useState<string | null>(null);
  const [activeView, setActiveView] = useState<'today' | 'history' | 'customers'>('today');
  const [selectedHistoryDate, setSelectedHistoryDate] = useState<string>('all');
  const [orderTypeFilter, setOrderTypeFilter] = useState<'all' | 'delivery' | 'dine-in' | 'takeaway'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | CafeOrderStatus>('all');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [selectedCustomerKey, setSelectedCustomerKey] = useState<string | null>(null);
  const [expandedOrderId, setExpandedOrderId] = useState<string | null>(null);
  const [updatingOrderId, setUpdatingOrderId] = useState<string | null>(null);
  const [confirmDeleteOrderId, setConfirmDeleteOrderId] = useState<string | null>(null);
  const [showClearStorageConfirm, setShowClearStorageConfirm] = useState<boolean>(false);
  const [isClearingStorage, setIsClearingStorage] = useState<boolean>(false);
  const [storageNotice, setStorageNotice] = useState<string | null>(null);
  const [adminActionError, setAdminActionError] = useState<string | null>(null);

  const todayKey = getTodayDateKey();
  const [selectedCalendarDate, setSelectedCalendarDate] = useState<string>(() => getTodayDateKey());
  const [activeCalendarCard, setActiveCalendarCard] = useState<'daily' | 'overall' | null>(null);
  const [calendarMonth, setCalendarMonth] = useState<{ year: number; month: number }>(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  });
  const [clearFocusScope, setClearFocusScope] = useState<'selected-date' | 'all'>('all');
  const [cardDeleteConfirm, setCardDeleteConfirm] = useState<'daily' | 'overall' | null>(null);

  const loadAdminData = useCallback(async (silent = false, includeSheet = !silent) => {
    if (!silent) setIsLoading(true);
    try {
      if (includeSheet) {
        const [fetchedOrders, fetchedProfiles, fetchedSheet] = await Promise.all([
          fetchCafeAdminOrders(),
          fetchAdminUserProfiles(),
          fetchSheetSalesSummary(),
        ]);
        setOrders(fetchedOrders);
        setUserProfiles(fetchedProfiles);
        setSheetSummary(fetchedSheet);
      } else {
        const [fetchedOrders, fetchedProfiles] = await Promise.all([
          fetchCafeAdminOrders(),
          fetchAdminUserProfiles(),
        ]);
        setOrders(fetchedOrders);
        setUserProfiles(fetchedProfiles);
      }
    } finally {
      if (!silent) setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isOpen) {
      loadAdminData(false, true);
      document.body.style.overflow = 'hidden';

      const handleSync = () => loadAdminData(true, false);
      window.addEventListener(CAFE_ORDERS_UPDATED_EVENT, handleSync);
      window.addEventListener(USER_PROFILES_UPDATED_EVENT, handleSync);
      window.addEventListener('storage', handleSync);
      const pollTimer = window.setInterval(() => loadAdminData(true, false), 5000);

      return () => {
        document.body.style.overflow = '';
        window.removeEventListener(CAFE_ORDERS_UPDATED_EVENT, handleSync);
        window.removeEventListener(USER_PROFILES_UPDATED_EVENT, handleSync);
        window.removeEventListener('storage', handleSync);
        window.clearInterval(pollTimer);
      };
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [isOpen, loadAdminData]);

  const handleStatusChange = async (orderId: string, nextStatus: CafeOrderStatus) => {
    setUpdatingOrderId(orderId);
    setAdminActionError(null);
    try {
      const updated = await updateCafeOrderStatus(orderId, nextStatus, false);
      setOrders(updated);
    } catch (err: any) {
      setAdminActionError(err?.message || 'Status update failed. Please try again.');
    } finally {
      setUpdatingOrderId(null);
    }
  };

  const handleDeleteOrder = async (orderId: string) => {
    setUpdatingOrderId(orderId);
    setAdminActionError(null);
    setStorageNotice(null);
    try {
      const updated = await deleteCafeOrder(orderId, false);
      setOrders(updated);
      setConfirmDeleteOrderId(null);
      setStorageNotice(`Order #${orderId} MongoDB aur local storage se delete ho gaya.`);
    } catch (err: any) {
      setAdminActionError(err?.message || 'Order delete failed. Please try again.');
    } finally {
      setUpdatingOrderId(null);
    }
  };

  const handleClearStorage = async (scope: 'date' | 'all', targetDateKey = selectedCalendarDate) => {
    setIsClearingStorage(true);
    setAdminActionError(null);
    setStorageNotice(null);
    try {
      const updated = await clearCafeOrdersStorage(scope, targetDateKey, false);
      setOrders(updated);
      setShowClearStorageConfirm(false);
      setCardDeleteConfirm(null);
      setConfirmDeleteOrderId(null);
      setStorageNotice(
        scope === 'date'
          ? targetDateKey === todayKey
            ? 'Aaj ke sabhi orders MongoDB aur local storage se delete ho gaye.'
            : `${formatDate(targetDateKey)} ke sabhi orders MongoDB aur local storage se delete ho gaye.`
          : 'Poora order storage (MongoDB aur Local) clear ho gaya.'
      );
    } catch (err: any) {
      setAdminActionError(err?.message || 'Storage clear failed. Please try again.');
    } finally {
      setIsClearingStorage(false);
    }
  };

  const handleDeleteUserProfile = async (profile: UserProfile) => {
    setDeletingProfileId(profile.id);
    setAdminActionError(null);
    setStorageNotice(null);
    try {
      const ok = await deleteAdminUserProfile(profile.id);
      if (!ok) {
        setAdminActionError('Profile delete karne me problem aayi. Dubara try karein.');
        return;
      }
      setUserProfiles((prev) => prev.filter((u) => u.id !== profile.id));
      setConfirmDeleteProfileId(null);
      setStorageNotice(`Customer profile (${profile.fullName} · ${profile.email}) MongoDB se delete ho gaya.`);
    } finally {
      setDeletingProfileId(null);
    }
  };

  const getOrderDateKey = useCallback(
    (order: CafeAdminOrder) => order.dateKey || getTodayDateKey(order.createdAt),
    []
  );

  // Pure din (Today), Selected Calendar Date & Overall metrics
  const metrics = useMemo(() => {
    const todayOrders = orders.filter(
      (o) => getOrderDateKey(o) === todayKey || getTodayDateKey(o.createdAt) === todayKey
    );
    const selectedOrders = orders.filter(
      (o) =>
        getOrderDateKey(o) === selectedCalendarDate ||
        getTodayDateKey(o.createdAt) === selectedCalendarDate
    );
    const selectedConfirmed = selectedOrders.filter((o) => o.status === 'confirmed');
    const selectedPending = selectedOrders.filter((o) => o.status === 'pending');

    const selectedGrandTotal = selectedOrders.reduce((sum, o) => sum + (o.grandTotal || 0), 0);
    const selectedConfirmedTotal = selectedConfirmed.reduce((sum, o) => sum + (o.grandTotal || 0), 0);
    const selectedPendingTotal = selectedPending.reduce((sum, o) => sum + (o.grandTotal || 0), 0);

    const overallGrandTotal = orders.reduce((sum, o) => sum + (o.grandTotal || 0), 0);

    return {
      todayCount: todayOrders.length,
      selectedCount: selectedOrders.length,
      selectedConfirmedCount: selectedConfirmed.length,
      selectedPendingCount: selectedPending.length,
      selectedGrandTotal,
      selectedConfirmedTotal,
      selectedPendingTotal,
      overallCount: orders.length,
      overallGrandTotal,
    };
  }, [orders, todayKey, selectedCalendarDate, getOrderDateKey]);

  const ordersByDateMap = useMemo(() => {
    const map = new Map<string, { count: number; total: number }>();
    for (const o of orders) {
      const key = getOrderDateKey(o);
      if (!key) continue;
      const prev = map.get(key) || { count: 0, total: 0 };
      prev.count += 1;
      prev.total += o.grandTotal || 0;
      map.set(key, prev);
    }
    return map;
  }, [orders, getOrderDateKey]);

  const getCustomerIdentityKey = useCallback((order: CafeAdminOrder): string => {
    const uid = (order.firebaseUid || order.userId || '').trim();
    if (uid) return `uid:${uid}`;
    const email = (order.customerEmail || '').trim().toLowerCase();
    if (email) return `email:${email}`;
    const phoneDigits = (order.customerPhone || '').replace(/\D/g, '').slice(-10);
    if (phoneDigits.length === 10) return `phone:${phoneDigits}`;
    return `name:${(order.customerName || 'guest').trim().toLowerCase()}`;
  }, []);

  const availableDates = useMemo(() => {
    const dateSet = new Set<string>();
    for (const o of orders) {
      const key = getOrderDateKey(o);
      if (key) dateSet.add(key);
    }
    return Array.from(dateSet).sort((a, b) => b.localeCompare(a));
  }, [orders, getOrderDateKey]);

  // Filtered list based on activeView, selectedHistoryDate, statusFilter, orderTypeFilter, selectedCustomerKey, and searchTerm
  const scopedOrders = useMemo(() => {
    if (activeView === 'today') {
      return orders.filter(
        (o) => getOrderDateKey(o) === todayKey || getTodayDateKey(o.createdAt) === todayKey
      );
    }
    if (activeView === 'history' && selectedHistoryDate !== 'all') {
      return orders.filter(
        (o) =>
          getOrderDateKey(o) === selectedHistoryDate ||
          getTodayDateKey(o.createdAt) === selectedHistoryDate
      );
    }
    return orders;
  }, [orders, activeView, selectedHistoryDate, todayKey, getOrderDateKey]);

  const statusCounts = useMemo(() => {
    return {
      all: scopedOrders.length,
      pending: scopedOrders.filter((o) => o.status === 'pending').length,
      confirmed: scopedOrders.filter((o) => o.status === 'confirmed').length,
    };
  }, [scopedOrders]);

  const filteredOrders = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return scopedOrders.filter((o) => {
      if (statusFilter !== 'all' && o.status !== statusFilter) return false;
      if (orderTypeFilter !== 'all' && o.orderType !== orderTypeFilter) return false;
      if (selectedCustomerKey && getCustomerIdentityKey(o) !== selectedCustomerKey) return false;
      if (!q) return true;
      const matchesItems = (o.items || []).some((it) =>
        (it.name || '').toLowerCase().includes(q)
      );
      return (
        o.customerName.toLowerCase().includes(q) ||
        o.orderId.toLowerCase().includes(q) ||
        o.customerPhone.toLowerCase().includes(q) ||
        (o.customerEmail || '').toLowerCase().includes(q) ||
        (o.tableOrAddress || '').toLowerCase().includes(q) ||
        o.itemSummary.toLowerCase().includes(q) ||
        (o.notes || '').toLowerCase().includes(q) ||
        matchesItems
      );
    });
  }, [
    scopedOrders,
    statusFilter,
    orderTypeFilter,
    selectedCustomerKey,
    searchTerm,
    getCustomerIdentityKey,
  ]);

  // Customer-wise summary ("Konsa customer kya order kar raha hai")
  const customerInsights = useMemo(() => {
    interface CustomerItemAgg {
      label: string;
      qty: number;
      total: number;
    }
    interface CustomerInsight {
      key: string;
      customerName: string;
      customerPhone: string;
      customerEmail: string;
      lastAddress: string;
      totalOrders: number;
      confirmedCount: number;
      pendingCount: number;
      totalSpent: number;
      lastOrderAt: string;
      lastDateKey: string;
      itemsBreakdown: CustomerItemAgg[];
      orders: CafeAdminOrder[];
    }

    const customerMap = new Map<
      string,
      {
        insight: CustomerInsight;
        itemMap: Map<string, CustomerItemAgg>;
      }
    >();

    for (const order of orders) {
      const key = getCustomerIdentityKey(order);
      let bucket = customerMap.get(key);
      if (!bucket) {
        bucket = {
          insight: {
            key,
            customerName: order.customerName || 'Guest',
            customerPhone: order.customerPhone || '',
            customerEmail: order.customerEmail || '',
            lastAddress: order.tableOrAddress || '',
            totalOrders: 0,
            confirmedCount: 0,
            pendingCount: 0,
            totalSpent: 0,
            lastOrderAt: order.createdAt,
            lastDateKey: order.dateKey,
            itemsBreakdown: [],
            orders: [],
          },
          itemMap: new Map<string, CustomerItemAgg>(),
        };
        customerMap.set(key, bucket);
      }

      const { insight, itemMap } = bucket;
      insight.totalOrders += 1;
      if (order.status === 'confirmed') {
        insight.confirmedCount += 1;
      } else {
        insight.pendingCount += 1;
      }
      insight.totalSpent += order.grandTotal || 0;
      insight.orders.push(order);

      if (!insight.customerPhone && order.customerPhone) insight.customerPhone = order.customerPhone;
      if (!insight.customerEmail && order.customerEmail) insight.customerEmail = order.customerEmail;
      if (!insight.lastAddress && order.tableOrAddress) insight.lastAddress = order.tableOrAddress;

      if (new Date(order.createdAt).getTime() >= new Date(insight.lastOrderAt).getTime()) {
        insight.lastOrderAt = order.createdAt;
        insight.lastDateKey = order.dateKey;
        if (order.customerName) insight.customerName = order.customerName;
        if (order.tableOrAddress) insight.lastAddress = order.tableOrAddress;
      }

      if (Array.isArray(order.items) && order.items.length > 0) {
        for (const it of order.items) {
          const variantSuffix =
            it.variant && it.variant !== 'Standard' ? ` (${it.variant})` : '';
          const label = `${it.name || 'Item'}${variantSuffix}`;
          const prevItem = itemMap.get(label) || { label, qty: 0, total: 0 };
          prevItem.qty += Number(it.qty) || 1;
          prevItem.total += Number(it.total ?? (Number(it.price) || 0) * (Number(it.qty) || 1));
          itemMap.set(label, prevItem);
        }
      } else if (order.itemSummary) {
        const label = order.itemSummary;
        const prevItem = itemMap.get(label) || { label, qty: 0, total: 0 };
        prevItem.qty += 1;
        prevItem.total += order.grandTotal || 0;
        itemMap.set(label, prevItem);
      }
    }

    const q = searchTerm.trim().toLowerCase();
    return Array.from(customerMap.values())
      .map(({ insight, itemMap }) => ({
        ...insight,
        itemsBreakdown: Array.from(itemMap.values()).sort((a, b) => b.qty - a.qty),
        orders: [...insight.orders].sort(
          (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        ),
      }))
      .filter((c) => {
        if (!q) return true;
        return (
          c.customerName.toLowerCase().includes(q) ||
          c.customerPhone.toLowerCase().includes(q) ||
          c.customerEmail.toLowerCase().includes(q) ||
          c.lastAddress.toLowerCase().includes(q) ||
          c.itemsBreakdown.some((it) => it.label.toLowerCase().includes(q))
        );
      })
      .sort(
        (a, b) => new Date(b.lastOrderAt).getTime() - new Date(a.lastOrderAt).getTime()
      );
  }, [orders, searchTerm, getCustomerIdentityKey]);

  const selectedCustomerName = useMemo(() => {
    if (!selectedCustomerKey) return null;
    const match = customerInsights.find((c) => c.key === selectedCustomerKey);
    if (match) return match.customerName;
    const orderMatch = orders.find((o) => getCustomerIdentityKey(o) === selectedCustomerKey);
    return orderMatch?.customerName || 'Selected Customer';
  }, [selectedCustomerKey, customerInsights, orders, getCustomerIdentityKey]);

  const enrichedUserProfiles = useMemo(() => {
    const q = profileSearchTerm.trim().toLowerCase();
    return userProfiles
      .map((profile) => {
        const emailLower = (profile.email || '').trim().toLowerCase();
        const phoneDigits = (profile.contactNumber || '').replace(/\D/g, '').slice(-10);
        const linkedOrders = orders.filter((o) => {
          if (o.userId && o.userId === profile.id) return true;
          if (o.customerEmail && o.customerEmail.trim().toLowerCase() === emailLower) return true;
          const ordDigits = (o.customerPhone || '').replace(/\D/g, '').slice(-10);
          return Boolean(phoneDigits.length === 10 && ordDigits === phoneDigits);
        });
        const totalSpent = linkedOrders.reduce((sum, o) => sum + (o.grandTotal || 0), 0);
        return {
          profile,
          ordersCount: linkedOrders.length,
          totalSpent,
        };
      })
      .filter(({ profile }) => {
        if (!q) return true;
        return (
          profile.fullName.toLowerCase().includes(q) ||
          profile.email.toLowerCase().includes(q) ||
          profile.contactNumber.toLowerCase().includes(q) ||
          profile.address.toLowerCase().includes(q) ||
          profile.pinCode.toLowerCase().includes(q)
        );
      });
  }, [userProfiles, orders, profileSearchTerm]);

  if (!isOpen) return null;

  const formattedToday = new Date().toLocaleDateString('en-IN', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

  const formatDate = (isoOrDateKey: string) => {
    try {
      const d =
        isoOrDateKey && isoOrDateKey.length === 10
          ? new Date(`${isoOrDateKey}T00:00:00`)
          : new Date(isoOrDateKey);
      if (isNaN(d.getTime())) return isoOrDateKey || '—';
      return d.toLocaleDateString('en-IN', {
        weekday: 'short',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      });
    } catch {
      return isoOrDateKey || '—';
    }
  };

  const formatShortDate = (dateKey: string) => {
    try {
      const d = new Date(`${dateKey}T00:00:00`);
      if (isNaN(d.getTime())) return dateKey;
      return d.toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
      });
    } catch {
      return dateKey;
    }
  };

  const formatTime = (iso: string) => {
    try {
      return new Date(iso).toLocaleTimeString('en-IN', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: true,
      });
    } catch {
      return '';
    }
  };

  const isViewingToday = selectedCalendarDate === todayKey;

  const handleSelectCalendarDate = (dateKey: string) => {
    if (!dateKey) return;
    const clippedDate = dateKey > todayKey ? todayKey : dateKey;
    setSelectedCalendarDate(clippedDate);
    setActiveCalendarCard(null);
    setSelectedCustomerKey(null);
    const parsed = new Date(`${clippedDate}T00:00:00`);
    if (!isNaN(parsed.getTime())) {
      setCalendarMonth({ year: parsed.getFullYear(), month: parsed.getMonth() });
    }
    if (clippedDate === todayKey) {
      setActiveView('today');
      setSelectedHistoryDate(clippedDate);
    } else {
      setActiveView('history');
      setSelectedHistoryDate(clippedDate);
    }
  };

  const handleShowAllHistory = () => {
    setActiveCalendarCard(null);
    setSelectedCustomerKey(null);
    setSelectedHistoryDate('all');
    setActiveView('history');
  };

  const openDeletePrompt = (focus: 'selected-date' | 'all') => {
    setActiveCalendarCard(null);
    setClearFocusScope(focus);
    setShowClearStorageConfirm(true);
    setStorageNotice(null);
  };

  const shiftCalendarMonth = (delta: number) => {
    setCalendarMonth((prev) => {
      const next = new Date(prev.year, prev.month + delta, 1);
      return { year: next.getFullYear(), month: next.getMonth() };
    });
  };

  const toggleCalendarForCard = (card: 'daily' | 'overall') => {
    setActiveCalendarCard((prev) => {
      if (prev === card) return null;
      const base = new Date(`${selectedCalendarDate}T00:00:00`);
      if (!isNaN(base.getTime())) {
        setCalendarMonth({ year: base.getFullYear(), month: base.getMonth() });
      }
      return card;
    });
  };

  const renderInlineCalendar = (cardType: 'daily' | 'overall') => {
    const { year, month } = calendarMonth;
    const firstDay = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const monthLabel = new Date(year, month, 1).toLocaleDateString('en-IN', {
      month: 'long',
      year: 'numeric',
    });
    const nowDate = new Date();
    const isAtCurrentMonth =
      year > nowDate.getFullYear() ||
      (year === nowDate.getFullYear() && month >= nowDate.getMonth());

    const dayCells: Array<{ dayNum: number; dateKey: string } | null> = [];
    for (let i = 0; i < firstDay; i++) dayCells.push(null);
    for (let day = 1; day <= daysInMonth; day++) {
      const mStr = String(month + 1).padStart(2, '0');
      const dStr = String(day).padStart(2, '0');
      dayCells.push({ dayNum: day, dateKey: `${year}-${mStr}-${dStr}` });
    }

    const selectedStats = ordersByDateMap.get(selectedCalendarDate);

    return (
      <div className="mt-4 pt-3.5 border-t border-stone-200 space-y-3">
        <div className="bg-stone-50 border border-stone-200 rounded-xl p-3 space-y-2.5">
          {/* Month Navigation + Direct Date Input */}
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => shiftCalendarMonth(-1)}
              className="w-8 h-8 rounded-lg border border-stone-200 bg-white hover:bg-stone-100 text-stone-700 flex items-center justify-center cursor-pointer"
              aria-label="Previous Month"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="text-xs font-bold text-stone-900">{monthLabel}</span>
            <button
              type="button"
              disabled={isAtCurrentMonth}
              onClick={() => shiftCalendarMonth(1)}
              className="w-8 h-8 rounded-lg border border-stone-200 bg-white hover:bg-stone-100 text-stone-700 flex items-center justify-center cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              aria-label="Next Month"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {/* Weekday Headers */}
          <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-bold uppercase text-stone-400">
            {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((w) => (
              <span key={w} className="py-0.5">
                {w}
              </span>
            ))}
          </div>

          {/* Calendar Days */}
          <div className="grid grid-cols-7 gap-1">
            {dayCells.map((cell, idx) => {
              if (!cell) {
                return <div key={`empty-${idx}`} className="h-8" />;
              }
              const isFuture = cell.dateKey > todayKey;
              const isSelected = cell.dateKey === selectedCalendarDate;
              const isToday = cell.dateKey === todayKey;
              const dayOrderInfo = ordersByDateMap.get(cell.dateKey);

              return (
                <button
                  key={cell.dateKey}
                  type="button"
                  disabled={isFuture}
                  onClick={() => handleSelectCalendarDate(cell.dateKey)}
                  title={
                    dayOrderInfo
                      ? `${formatShortDate(cell.dateKey)}: ${dayOrderInfo.count} orders (₹${dayOrderInfo.total.toLocaleString('en-IN')})`
                      : formatShortDate(cell.dateKey)
                  }
                  className={`relative h-8 rounded-lg text-[11px] font-semibold flex flex-col items-center justify-center transition-colors cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed ${
                    isSelected
                      ? 'bg-stone-900 text-white font-bold'
                      : isToday
                        ? 'bg-rose-50 border border-rose-300 text-rose-700 hover:bg-rose-100'
                        : dayOrderInfo
                          ? 'bg-white border border-emerald-200 text-stone-900 hover:bg-emerald-50'
                          : 'text-stone-700 hover:bg-white'
                  }`}
                >
                  <span className="leading-none tabular-nums">{cell.dayNum}</span>
                  {dayOrderInfo && (
                    <span
                      className={`mt-0.5 w-1 h-1 rounded-full ${
                        isSelected ? 'bg-rose-400' : 'bg-emerald-600'
                      }`}
                    />
                  )}
                </button>
              );
            })}
          </div>

          {/* Quick Actions & Jump Input */}
          <div className="pt-2 border-t border-stone-200 flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => handleSelectCalendarDate(todayKey)}
                className="px-2.5 py-1 rounded-lg bg-white border border-stone-200 hover:bg-stone-100 text-stone-800 font-semibold cursor-pointer"
              >
                Today
              </button>
              {cardType === 'overall' && (
                <button
                  type="button"
                  onClick={handleShowAllHistory}
                  className="px-2.5 py-1 rounded-lg bg-white border border-stone-200 hover:bg-stone-100 text-stone-800 font-semibold cursor-pointer"
                >
                  All History ({orders.length})
                </button>
              )}
              {selectedStats && selectedStats.count > 0 && (
                <button
                  type="button"
                  onClick={() => openDeletePrompt('selected-date')}
                  className="px-2.5 py-1 rounded-lg bg-rose-50 border border-rose-200 hover:bg-rose-100 text-rose-700 font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>Delete ({selectedStats.count})</span>
                </button>
              )}
            </div>

            <input
              type="date"
              max={todayKey}
              value={selectedCalendarDate}
              onChange={(e) => {
                if (e.target.value) handleSelectCalendarDate(e.target.value);
              }}
              aria-label="Pick exact calendar date"
              className="px-2 py-1 rounded-lg border border-stone-200 bg-white text-[11px] font-semibold text-stone-700 cursor-pointer"
            />
          </div>
        </div>
      </div>
    );
  };

  return (
    <div
      id="cafe-admin-panel-modal"
      className="fixed inset-0 z-50 bg-stone-50 flex flex-col overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-label="Friends 4 Ever Cafe Admin Panel"
    >
      {/* Top Bar */}
      <header className="bg-white border-b border-stone-200 px-4 sm:px-8 py-3.5 flex items-center justify-between gap-3 shrink-0">
        <div className="min-w-0">
          <h2 className="text-base sm:text-xl font-bold text-stone-900 tracking-tight truncate">
            Admin Panel · Friends 4 Ever Coffee Cafe
          </h2>
          <p className="text-xs text-stone-500 mt-0.5 tabular-nums">
            Daily Sales &amp; Order Confirmation · {formattedToday}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {adminSection === 'orders' && (
            <button
              type="button"
              onClick={() => {
                if (showClearStorageConfirm) {
                  setShowClearStorageConfirm(false);
                } else {
                  openDeletePrompt('all');
                }
              }}
              disabled={orders.length === 0 || isClearingStorage}
              className="min-h-[40px] px-3 py-2 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              title="Delete Stored Orders"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete Storage</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => loadAdminData(false)}
            disabled={isLoading}
            className="min-h-[40px] px-3.5 py-2 rounded-xl border border-stone-200 bg-white hover:bg-stone-100 text-stone-800 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">Refresh</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] px-3 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            aria-label="Close Admin Panel"
          >
            <X className="w-4 h-4" />
            <span className="hidden sm:inline">Close</span>
          </button>
        </div>
      </header>

      {/* Main Scrollable Content */}
      <main className="flex-1 overflow-y-auto px-4 sm:px-8 py-5 sm:py-6">
        <div className="max-w-6xl mx-auto space-y-6">
          {adminActionError && (
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 flex items-center gap-2 text-xs font-medium text-rose-800">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{adminActionError}</span>
            </div>
          )}

          {/* Top-level Section Switcher: Orders & History vs Customer Profiles vs Excel Menu Item Entry */}
          <nav
            aria-label="Admin Panel Sections"
            className="bg-white border border-stone-200 rounded-2xl p-1.5 flex flex-wrap items-center gap-1.5 w-full sm:w-fit shadow-2xs"
          >
            <button
              type="button"
              onClick={() => setAdminSection('orders')}
              className={`flex-1 sm:flex-initial min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                adminSection === 'orders'
                  ? 'bg-stone-900 text-white'
                  : 'text-stone-600 hover:bg-stone-100 hover:text-stone-900'
              }`}
            >
              <ShoppingBag className="w-3.5 h-3.5" />
              <span>Orders &amp; History ({metrics.overallCount})</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setAdminSection('profiles');
                setShowClearStorageConfirm(false);
                setCardDeleteConfirm(null);
              }}
              className={`flex-1 sm:flex-initial min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                adminSection === 'profiles'
                  ? 'bg-stone-900 text-white'
                  : 'text-stone-600 hover:bg-stone-100 hover:text-stone-900'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>Customer Profiles ({userProfiles.length})</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setAdminSection('custom-banner');
                setShowClearStorageConfirm(false);
                setCardDeleteConfirm(null);
              }}
              className={`flex-1 sm:flex-initial min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                adminSection === 'custom-banner'
                  ? 'bg-stone-900 text-white'
                  : 'text-stone-600 hover:bg-stone-100 hover:text-stone-900'
              }`}
            >
              <ImageIcon className="w-3.5 h-3.5" />
              <span>Custom Banner</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setAdminSection('menu-excel');
                setShowClearStorageConfirm(false);
                setCardDeleteConfirm(null);
              }}
              className={`flex-1 sm:flex-initial min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                adminSection === 'menu-excel'
                  ? 'bg-rose-600 text-white'
                  : 'text-stone-600 hover:bg-stone-100 hover:text-stone-900'
              }`}
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Add Items (Excel Sheet)</span>
            </button>
          </nav>

          {adminSection === 'menu-excel' ? (
            <OwnerMenuExcelPanel />
          ) : adminSection === 'custom-banner' ? (
            <OwnerCustomBannerPanel />
          ) : adminSection === 'profiles' ? (
            <div className="space-y-5">
              {storageNotice && (
                <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-between gap-2 text-xs font-medium text-emerald-800">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>{storageNotice}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setStorageNotice(null)}
                    className="text-emerald-700 hover:text-emerald-900 text-[11px] font-bold cursor-pointer"
                  >
                    Dismiss
                  </button>
                </div>
              )}

              {/* Profile Summary Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="bg-white border border-stone-200 rounded-2xl p-5">
                  <div className="flex items-center justify-between text-xs font-medium text-stone-500">
                    <span>Registered Profiles (MongoDB)</span>
                    <Users className="w-4 h-4 text-rose-600" />
                  </div>
                  <p className="mt-2 text-3xl font-bold text-stone-900 font-mono tabular-nums">
                    {userProfiles.length}
                  </p>
                  <p className="mt-1.5 text-xs text-stone-500">
                    Chrome data clear karne par bhi login safe rahega
                  </p>
                </div>

                <div className="bg-white border border-stone-200 rounded-2xl p-5">
                  <div className="flex items-center justify-between text-xs font-medium text-stone-500">
                    <span>Verified Gmail Accounts</span>
                    <ShieldCheck className="w-4 h-4 text-emerald-600" />
                  </div>
                  <p className="mt-2 text-3xl font-bold text-emerald-700 font-mono tabular-nums">
                    {userProfiles.filter((u) => u.emailVerified).length}
                  </p>
                  <p className="mt-1.5 text-xs text-stone-500">
                    OTP verified accounts
                  </p>
                </div>

                <div className="bg-white border border-stone-200 rounded-2xl p-5">
                  <div className="flex items-center justify-between text-xs font-medium text-stone-500">
                    <span>Profiles With Orders</span>
                    <UserCheck className="w-4 h-4 text-stone-700" />
                  </div>
                  <p className="mt-2 text-3xl font-bold text-rose-600 font-mono tabular-nums">
                    {enrichedUserProfiles.filter((e) => e.ordersCount > 0).length}
                  </p>
                  <p className="mt-1.5 text-xs text-stone-500">
                    Active ordering customers
                  </p>
                </div>
              </div>

              {/* Profiles List Card */}
              <section className="bg-white border border-stone-200 rounded-2xl overflow-hidden">
                <div className="p-4 sm:p-5 border-b border-stone-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h3 className="text-base font-bold text-stone-900">
                      Customer Profile Directory (MongoDB)
                    </h3>
                    <p className="text-xs text-stone-500 mt-0.5">
                      Profile section me user dwara fill kiya gaya saara data yahan MongoDB se live dikhta hai
                    </p>
                  </div>

                  <div className="relative w-full sm:w-80">
                    <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={profileSearchTerm}
                      onChange={(e) => setProfileSearchTerm(e.target.value)}
                      placeholder="Search name, Gmail, phone, address..."
                      className="w-full min-h-[40px] pl-9 pr-3 py-2 rounded-xl border border-stone-200 bg-stone-50 focus:bg-white text-xs text-stone-900 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500"
                    />
                  </div>
                </div>

                {enrichedUserProfiles.length === 0 ? (
                  <div className="py-12 px-4 text-center">
                    <p className="text-sm font-semibold text-stone-800">
                      Abhi koi registered customer profile nahi mila
                    </p>
                    <p className="text-xs text-stone-500 mt-1">
                      Jab bhi koi user Profile section me Sign Up ya details update karega, uska naam, Gmail, phone, address aur pin code turant MongoDB me save hokar yahan dikhega.
                    </p>
                  </div>
                ) : (
                  <>
                    {/* Desktop Table */}
                    <div className="hidden md:block overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="border-b border-stone-200 bg-stone-50/70 text-[11px] font-semibold text-stone-500 uppercase tracking-wider">
                            <th className="py-3 px-4">Customer Name</th>
                            <th className="py-3 px-4">Gmail &amp; Phone</th>
                            <th className="py-3 px-4">Delivery Address &amp; PIN</th>
                            <th className="py-3 px-4">Registered On</th>
                            <th className="py-3 px-4 text-right">Orders &amp; Spent</th>
                            <th className="py-3 px-4 text-right">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-stone-100 text-xs">
                          {enrichedUserProfiles.map(({ profile, ordersCount, totalSpent }) => {
                            const isDeleting = deletingProfileId === profile.id;
                            return (
                              <tr key={profile.id} className="hover:bg-stone-50/60 transition-colors">
                                <td className="py-3.5 px-4 align-top">
                                  <div className="flex items-center gap-2.5">
                                    <div className="w-8 h-8 rounded-xl bg-stone-900 text-white font-bold text-xs flex items-center justify-center shrink-0">
                                      {profile.fullName.charAt(0).toUpperCase()}
                                    </div>
                                    <div>
                                      <p className="font-bold text-stone-900">{profile.fullName}</p>
                                      {profile.emailVerified && (
                                        <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-emerald-700">
                                          <ShieldCheck className="w-3 h-3" />
                                          OTP Verified
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                </td>

                                <td className="py-3.5 px-4 align-top space-y-1">
                                  <p className="text-stone-800 font-medium flex items-center gap-1.5">
                                    <Mail className="w-3.5 h-3.5 text-stone-400 shrink-0" />
                                    <span>{profile.email}</span>
                                  </p>
                                  <p className="text-stone-600 font-mono flex items-center gap-1.5">
                                    <Phone className="w-3.5 h-3.5 text-stone-400 shrink-0" />
                                    <span>{profile.contactNumber}</span>
                                  </p>
                                </td>

                                <td className="py-3.5 px-4 align-top max-w-xs">
                                  <p className="text-stone-700 leading-relaxed flex items-start gap-1.5">
                                    <MapPin className="w-3.5 h-3.5 text-stone-400 shrink-0 mt-0.5" />
                                    <span>{profile.address}</span>
                                  </p>
                                  <span className="inline-block mt-1 text-[10px] font-bold text-rose-700 bg-rose-50 border border-rose-200 px-2 py-0.5 rounded">
                                    PIN: {profile.pinCode}
                                  </span>
                                </td>

                                <td className="py-3.5 px-4 align-top whitespace-nowrap tabular-nums">
                                  <p className="font-semibold text-stone-700">
                                    {formatDate(profile.createdAt)}
                                  </p>
                                  <p className="text-[11px] text-stone-500 mt-0.5">
                                    {formatTime(profile.createdAt)}
                                  </p>
                                </td>

                                <td className="py-3.5 px-4 align-top text-right whitespace-nowrap tabular-nums">
                                  <p className="font-mono font-bold text-stone-900">
                                    {ordersCount} {ordersCount === 1 ? 'Order' : 'Orders'}
                                  </p>
                                  <p className="text-[11px] font-mono font-semibold text-rose-600 mt-0.5">
                                    ₹{totalSpent.toLocaleString('en-IN')}
                                  </p>
                                </td>

                                <td className="py-3.5 px-4 align-top text-right whitespace-nowrap">
                                  {confirmDeleteProfileId === profile.id ? (
                                    <div className="inline-flex items-center gap-1">
                                      <button
                                        type="button"
                                        disabled={isDeleting}
                                        onClick={() => handleDeleteUserProfile(profile)}
                                        className="min-h-[34px] px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                                      >
                                        {isDeleting ? '...' : 'Yes'}
                                      </button>
                                      <button
                                        type="button"
                                        disabled={isDeleting}
                                        onClick={() => setConfirmDeleteProfileId(null)}
                                        className="min-h-[34px] px-2.5 py-1 rounded-lg bg-stone-100 hover:bg-stone-200 text-stone-700 text-xs font-semibold cursor-pointer"
                                      >
                                        No
                                      </button>
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteProfileId(profile.id)}
                                      className="min-h-[34px] min-w-[34px] p-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-600 inline-flex items-center justify-center transition-colors cursor-pointer"
                                      title="Delete profile from MongoDB"
                                      aria-label={`Delete profile ${profile.fullName}`}
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    {/* Mobile Cards */}
                    <div className="md:hidden divide-y divide-stone-200">
                      {enrichedUserProfiles.map(({ profile, ordersCount, totalSpent }) => {
                        const isDeleting = deletingProfileId === profile.id;
                        return (
                          <div key={profile.id} className="p-4 space-y-2.5">
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex items-center gap-2.5 min-w-0">
                                <div className="w-9 h-9 rounded-xl bg-stone-900 text-white font-bold text-sm flex items-center justify-center shrink-0">
                                  {profile.fullName.charAt(0).toUpperCase()}
                                </div>
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <h4 className="text-sm font-bold text-stone-900 truncate">
                                      {profile.fullName}
                                    </h4>
                                    {profile.emailVerified && (
                                      <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded">
                                        <ShieldCheck className="w-2.5 h-2.5" />
                                        Verified
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-xs text-stone-600 truncate">{profile.email}</p>
                                </div>
                              </div>

                              <div className="text-right shrink-0">
                                <p className="text-xs font-mono font-bold text-stone-900 tabular-nums">
                                  {ordersCount} Orders
                                </p>
                                <p className="text-xs font-mono font-bold text-rose-600 tabular-nums">
                                  ₹{totalSpent.toLocaleString('en-IN')}
                                </p>
                              </div>
                            </div>

                            <div className="bg-stone-50 border border-stone-200/80 rounded-xl p-3 space-y-1.5 text-xs">
                              <p className="text-stone-700 font-mono flex items-center gap-1.5">
                                <Phone className="w-3.5 h-3.5 text-stone-400 shrink-0" />
                                <span>{profile.contactNumber}</span>
                              </p>
                              <p className="text-stone-700 flex items-start gap-1.5">
                                <MapPin className="w-3.5 h-3.5 text-stone-400 shrink-0 mt-0.5" />
                                <span>
                                  {profile.address} · <strong>PIN: {profile.pinCode}</strong>
                                </span>
                              </p>
                            </div>

                            <div className="flex items-center justify-between gap-2 pt-1 text-[11px] text-stone-500">
                              <span className="tabular-nums">
                                Joined: {formatDate(profile.createdAt)} · {formatTime(profile.createdAt)}
                              </span>

                              {confirmDeleteProfileId === profile.id ? (
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={isDeleting}
                                    onClick={() => handleDeleteUserProfile(profile)}
                                    className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                                  >
                                    {isDeleting ? '...' : 'Yes, Delete'}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isDeleting}
                                    onClick={() => setConfirmDeleteProfileId(null)}
                                    className="px-2.5 py-1 rounded-lg bg-stone-100 hover:bg-stone-200 text-stone-700 text-xs font-semibold cursor-pointer"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteProfileId(profile.id)}
                                  className="px-2.5 py-1 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-600 font-semibold inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Trash2 className="w-3 h-3" />
                                  <span>Delete</span>
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </>
                )}
              </section>
            </div>
          ) : (
            <>
              {storageNotice && (
            <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-between gap-2 text-xs font-medium text-emerald-800">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{storageNotice}</span>
              </div>
              <button
                type="button"
                onClick={() => setStorageNotice(null)}
                className="text-emerald-700 hover:text-emerald-900 text-[11px] font-bold cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          {showClearStorageConfirm && (
            <section
              aria-label="Clear Storage Confirmation"
              className="rounded-2xl border border-rose-200 bg-white p-4 sm:p-5 space-y-3 shadow-xs"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-rose-50 border border-rose-200 text-rose-600 flex items-center justify-center shrink-0">
                    <Trash2 className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-xs sm:text-sm font-bold text-stone-900">
                      {clearFocusScope === 'selected-date'
                        ? isViewingToday
                          ? "Aaj Ke Orders Delete Karein?"
                          : `${formatDate(selectedCalendarDate)} Ke Orders Delete Karein?`
                        : 'Order Storage Delete Karein'}
                    </h3>
                    <p className="text-xs text-stone-600 mt-0.5">
                      Delete karne par orders MongoDB Database aur Local storage dono se permanently remove ho jayenge.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowClearStorageConfirm(false)}
                  className="text-stone-400 hover:text-stone-700 p-1 cursor-pointer"
                  aria-label="Cancel storage delete"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                {metrics.selectedCount > 0 && (
                  <button
                    type="button"
                    disabled={isClearingStorage}
                    onClick={() => handleClearStorage('date', selectedCalendarDate)}
                    className={`min-h-[38px] px-3.5 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer disabled:opacity-50 ${
                      clearFocusScope === 'selected-date'
                        ? 'bg-rose-600 hover:bg-rose-700 text-white'
                        : 'border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700'
                    }`}
                  >
                    {isClearingStorage
                      ? 'Deleting...'
                      : isViewingToday
                        ? `Delete Today's Orders (${metrics.selectedCount})`
                        : `Delete ${formatShortDate(selectedCalendarDate)} Orders (${metrics.selectedCount})`}
                  </button>
                )}
                <button
                  type="button"
                  disabled={isClearingStorage || orders.length === 0}
                  onClick={() => handleClearStorage('all')}
                  className={`min-h-[38px] px-3.5 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer disabled:opacity-50 ${
                    clearFocusScope === 'all' || metrics.selectedCount === 0
                      ? 'bg-rose-600 hover:bg-rose-700 text-white'
                      : 'border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700'
                  }`}
                >
                  {isClearingStorage
                    ? 'Clearing...'
                    : `Clear All Storage (${metrics.overallCount})`}
                </button>
                <button
                  type="button"
                  disabled={isClearingStorage}
                  onClick={() => setShowClearStorageConfirm(false)}
                  className="min-h-[38px] px-3.5 py-2 rounded-xl border border-stone-200 bg-white hover:bg-stone-100 text-stone-700 text-xs font-semibold transition-colors cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </section>
          )}

          {/* 1. Overall Daily Selling Summary & Grand Total */}
          <section aria-label="Daily Selling Overview">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-start">
              {/* Selected Date / Today's Selling Orders */}
              <div className="bg-white border border-stone-200 rounded-2xl p-5">
                <div className="flex items-center justify-between gap-2 text-xs font-medium text-stone-500">
                  <span className="truncate">
                    {isViewingToday
                      ? "Today's Selling Orders (Pure Din)"
                      : `Orders · ${formatShortDate(selectedCalendarDate)}`}
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {!isViewingToday && (
                      <button
                        type="button"
                        onClick={() => handleSelectCalendarDate(todayKey)}
                        className="px-2 py-0.5 rounded-md bg-rose-50 border border-rose-200 text-rose-700 hover:bg-rose-100 text-[10px] font-bold cursor-pointer"
                      >
                        Today
                      </button>
                    )}
                    <ShoppingBag className="w-4 h-4 text-rose-600" />
                  </div>
                </div>
                <p className="mt-2 text-3xl font-bold text-stone-900 font-mono tabular-nums">
                  {metrics.selectedCount}
                </p>
                <p className="mt-2 text-xs text-stone-600 tabular-nums">
                  Confirmed: <strong className="text-emerald-700">{metrics.selectedConfirmedCount}</strong>
                  <span className="mx-2 text-stone-300">|</span>
                  Pending: <strong className="text-amber-700">{metrics.selectedPendingCount}</strong>
                </p>
              </div>

              {/* Selected Date / Today's Grand Total + Calendar & Delete */}
              <div className="bg-white border border-stone-200 rounded-2xl p-5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span className="text-xs font-medium text-stone-500 block truncate">
                      {isViewingToday
                        ? "Today's Grand Total (Pure Din Ka)"
                        : `Grand Total · ${formatShortDate(selectedCalendarDate)}`}
                    </span>
                    <p className="mt-2 text-3xl font-bold text-stone-900 font-mono tabular-nums">
                      ₹{metrics.selectedGrandTotal.toLocaleString('en-IN')}
                    </p>
                  </div>

                  {/* Calendar & Delete Actions on Card Right */}
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setCardDeleteConfirm(null);
                        toggleCalendarForCard('daily');
                      }}
                      className={`min-h-[34px] px-2.5 py-1.5 rounded-xl border text-[11px] font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                        activeCalendarCard === 'daily' || !isViewingToday
                          ? 'border-stone-900 bg-stone-900 text-white'
                          : 'border-stone-200 bg-stone-50 hover:bg-stone-100 text-stone-800'
                      }`}
                      title="Open Calendar to check previous history"
                      aria-label="Select calendar date for daily sales"
                    >
                      <Calendar className="w-3.5 h-3.5 shrink-0" />
                      <span>{isViewingToday ? 'Calendar' : formatShortDate(selectedCalendarDate)}</span>
                    </button>
                    <button
                      type="button"
                      disabled={metrics.selectedCount === 0 || isClearingStorage}
                      onClick={() => {
                        setActiveCalendarCard(null);
                        setStorageNotice(null);
                        setCardDeleteConfirm((prev) => (prev === 'daily' ? null : 'daily'));
                      }}
                      className={`min-h-[34px] min-w-[34px] p-1.5 rounded-xl border inline-flex items-center justify-center transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                        cardDeleteConfirm === 'daily'
                          ? 'border-rose-600 bg-rose-600 text-white'
                          : 'border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-600'
                      }`}
                      title={
                        isViewingToday
                          ? "Delete Today's Orders"
                          : `Delete ${formatShortDate(selectedCalendarDate)} Orders`
                      }
                      aria-label="Delete selected date orders"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <p className="mt-2 text-xs text-stone-600 font-mono tabular-nums flex items-center gap-1 flex-wrap">
                  <IndianRupee className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  <span>
                    Confirmed: <strong className="text-emerald-700">₹{metrics.selectedConfirmedTotal.toLocaleString('en-IN')}</strong>
                  </span>
                  <span className="mx-1 text-stone-300">|</span>
                  <span>
                    Pending: <strong className="text-amber-700">₹{metrics.selectedPendingTotal.toLocaleString('en-IN')}</strong>
                  </span>
                </p>

                {cardDeleteConfirm === 'daily' && (
                  <div className="mt-3 p-3 rounded-xl bg-rose-50 border border-rose-200 flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-rose-900">
                      {isViewingToday
                        ? `Aaj ke ${metrics.selectedCount} orders delete karein?`
                        : `${formatShortDate(selectedCalendarDate)} ke ${metrics.selectedCount} orders delete karein?`}
                    </p>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={isClearingStorage}
                        onClick={() => handleClearStorage('date', selectedCalendarDate)}
                        className="min-h-[32px] px-3 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                      >
                        {isClearingStorage ? 'Deleting...' : 'Yes, Delete'}
                      </button>
                      <button
                        type="button"
                        disabled={isClearingStorage}
                        onClick={() => setCardDeleteConfirm(null)}
                        className="min-h-[32px] px-2.5 py-1 rounded-lg bg-white border border-stone-200 hover:bg-stone-100 text-stone-700 text-[11px] font-semibold cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}

                {activeCalendarCard === 'daily' && renderInlineCalendar('daily')}
              </div>

              {/* Overall Grand Total + Calendar History & Delete */}
              <div className="bg-white border border-stone-200 rounded-2xl p-5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span className="text-xs font-medium text-stone-500 block truncate">
                      Overall Selling Grand Total
                    </span>
                    <p className="mt-2 text-3xl font-bold text-rose-600 font-mono tabular-nums">
                      ₹{metrics.overallGrandTotal.toLocaleString('en-IN')}
                    </p>
                  </div>

                  {/* Calendar History & Delete Actions on Card Right */}
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setCardDeleteConfirm(null);
                        toggleCalendarForCard('overall');
                      }}
                      className={`min-h-[34px] px-2.5 py-1.5 rounded-xl border text-[11px] font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                        activeCalendarCard === 'overall'
                          ? 'border-stone-900 bg-stone-900 text-white'
                          : 'border-stone-200 bg-stone-50 hover:bg-stone-100 text-stone-800'
                      }`}
                      title="Open Calendar to browse previous history"
                      aria-label="Open history calendar"
                    >
                      <Calendar className="w-3.5 h-3.5 shrink-0" />
                      <span>History</span>
                    </button>
                    <button
                      type="button"
                      disabled={metrics.overallCount === 0 || isClearingStorage}
                      onClick={() => {
                        setActiveCalendarCard(null);
                        setStorageNotice(null);
                        setCardDeleteConfirm((prev) => (prev === 'overall' ? null : 'overall'));
                      }}
                      className={`min-h-[34px] min-w-[34px] p-1.5 rounded-xl border inline-flex items-center justify-center transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                        cardDeleteConfirm === 'overall'
                          ? 'border-rose-600 bg-rose-600 text-white'
                          : 'border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-600'
                      }`}
                      title="Delete Overall Order Storage"
                      aria-label="Delete overall order storage"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <p className="mt-2 text-xs text-stone-600 tabular-nums">
                  Total Orders: <strong>{metrics.overallCount}</strong>
                  {sheetSummary.sheetGrandTotal > 0 && (
                    <>
                      <span className="mx-2 text-stone-300">·</span>
                      Sheet Total: <strong className="font-mono">₹{sheetSummary.sheetGrandTotal.toLocaleString('en-IN')}</strong>
                    </>
                  )}
                </p>

                {cardDeleteConfirm === 'overall' && (
                  <div className="mt-3 p-3 rounded-xl bg-rose-50 border border-rose-200 flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-rose-900">
                      Sabhi {metrics.overallCount} orders permanently delete karein?
                    </p>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={isClearingStorage}
                        onClick={() => handleClearStorage('all')}
                        className="min-h-[32px] px-3 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                      >
                        {isClearingStorage ? 'Deleting...' : 'Yes, Delete All'}
                      </button>
                      <button
                        type="button"
                        disabled={isClearingStorage}
                        onClick={() => setCardDeleteConfirm(null)}
                        className="min-h-[32px] px-2.5 py-1 rounded-lg bg-white border border-stone-200 hover:bg-stone-100 text-stone-700 text-[11px] font-semibold cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}

                {activeCalendarCard === 'overall' && renderInlineCalendar('overall')}
              </div>
            </div>
          </section>

          {/* 2. Customer Orders, Full History, Timing & Customer-Wise Tracking */}
          <section className="bg-white border border-stone-200 rounded-2xl overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-stone-200 space-y-4">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-bold text-stone-900">
                    Orders, Full History &amp; Customer Insights
                  </h3>
                  <p className="text-xs text-stone-500 mt-0.5">
                    Order detail, exact date &amp; timing, full history aur konsa customer kya order kar raha hai dekhein
                  </p>
                </div>

                {/* Primary View Switcher: Today | Full History | Customer-Wise */}
                <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-stone-100 rounded-xl self-start lg:self-auto">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveView('today');
                      setSelectedCustomerKey(null);
                    }}
                    className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                      activeView === 'today'
                        ? 'bg-white text-stone-900 shadow-xs'
                        : 'text-stone-600 hover:text-stone-900'
                    }`}
                  >
                    <Clock className="w-3.5 h-3.5" />
                    <span>Today ({metrics.todayCount})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveView('history')}
                    className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                      activeView === 'history'
                        ? 'bg-white text-stone-900 shadow-xs'
                        : 'text-stone-600 hover:text-stone-900'
                    }`}
                  >
                    <History className="w-3.5 h-3.5" />
                    <span>Full History ({metrics.overallCount})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveView('customers');
                      setSelectedCustomerKey(null);
                    }}
                    className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                      activeView === 'customers'
                        ? 'bg-white text-stone-900 shadow-xs'
                        : 'text-stone-600 hover:text-stone-900'
                    }`}
                  >
                    <Users className="w-3.5 h-3.5" />
                    <span>Customer-Wise ({customerInsights.length})</span>
                  </button>
                </div>
              </div>

              {/* Filter Toolbar */}
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                {activeView !== 'customers' ? (
                  <div className="flex flex-wrap items-center gap-2">
                    {/* Status Filter */}
                    <div className="inline-flex items-center gap-1 p-1 bg-stone-100 rounded-xl">
                      <button
                        type="button"
                        onClick={() => setStatusFilter('all')}
                        className={`min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                          statusFilter === 'all'
                            ? 'bg-white text-stone-900 shadow-xs'
                            : 'text-stone-600 hover:text-stone-900'
                        }`}
                      >
                        All ({statusCounts.all})
                      </button>
                      <button
                        type="button"
                        onClick={() => setStatusFilter('pending')}
                        className={`min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                          statusFilter === 'pending'
                            ? 'bg-amber-500 text-white shadow-xs'
                            : 'text-stone-600 hover:text-stone-900'
                        }`}
                      >
                        Pending ({statusCounts.pending})
                      </button>
                      <button
                        type="button"
                        onClick={() => setStatusFilter('confirmed')}
                        className={`min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                          statusFilter === 'confirmed'
                            ? 'bg-emerald-600 text-white shadow-xs'
                            : 'text-stone-600 hover:text-stone-900'
                        }`}
                      >
                        Confirmed ({statusCounts.confirmed})
                      </button>
                    </div>

                    {/* Date Filter in Full History */}
                    {activeView === 'history' && (
                      <div className="relative inline-flex items-center">
                        <Calendar className="w-3.5 h-3.5 text-stone-500 absolute left-2.5 pointer-events-none" />
                        <select
                          aria-label="Filter history by date"
                          value={selectedHistoryDate}
                          onChange={(e) => {
                            const val = e.target.value;
                            setSelectedHistoryDate(val);
                            if (val !== 'all') {
                              setSelectedCalendarDate(val);
                            }
                          }}
                          className="min-h-[38px] pl-8 pr-7 py-1.5 rounded-xl border border-stone-200 bg-stone-50 text-xs font-semibold text-stone-800 focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500 cursor-pointer"
                        >
                          <option value="all">All Dates ({orders.length})</option>
                          {selectedHistoryDate !== 'all' &&
                            !availableDates.includes(selectedHistoryDate) && (
                              <option value={selectedHistoryDate}>
                                {formatDate(selectedHistoryDate)} (0)
                              </option>
                            )}
                          {availableDates.map((dKey) => (
                            <option key={dKey} value={dKey}>
                              {formatDate(dKey)}
                              {dKey === todayKey ? ' (Today)' : ''}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    {/* Order Type Filter */}
                    <select
                      aria-label="Filter by order type"
                      value={orderTypeFilter}
                      onChange={(e) =>
                        setOrderTypeFilter(
                          e.target.value as 'all' | 'delivery' | 'dine-in' | 'takeaway'
                        )
                      }
                      className="min-h-[38px] px-3 py-1.5 rounded-xl border border-stone-200 bg-stone-50 text-xs font-semibold text-stone-800 focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500 cursor-pointer"
                    >
                      <option value="all">All Types</option>
                      <option value="delivery">Delivery</option>
                      <option value="dine-in">Dine-In</option>
                      <option value="takeaway">Takeaway</option>
                    </select>
                  </div>
                ) : (
                  <p className="text-xs font-medium text-stone-600">
                    Har customer ka naam, total orders, total kharch aur unhone kya-kya item order kiya hai:
                  </p>
                )}

                {/* Search Input */}
                <div className="relative w-full md:w-80">
                  <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Search customer, item name, phone, order ID..."
                    className="w-full min-h-[40px] pl-9 pr-3 py-2 rounded-xl border border-stone-200 bg-stone-50 focus:bg-white text-xs text-stone-900 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500"
                  />
                </div>
              </div>

              {/* Active Customer Filter Banner (when drilled down from Customer-Wise tab) */}
              {selectedCustomerKey && activeView !== 'customers' && (
                <div className="px-3.5 py-2.5 rounded-xl bg-rose-50 border border-rose-200 flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-rose-900">
                    Showing order history for customer: <strong>{selectedCustomerName}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelectedCustomerKey(null)}
                    className="px-2.5 py-1 rounded-lg bg-white border border-rose-200 text-rose-700 hover:bg-rose-100 font-semibold text-[11px] cursor-pointer"
                  >
                    Show All Customers
                  </button>
                </div>
              )}
            </div>

            {activeView === 'customers' ? (
              customerInsights.length === 0 ? (
                <div className="py-12 px-4 text-center">
                  <p className="text-sm font-semibold text-stone-800">
                    Abhi koi customer order data nahi mila
                  </p>
                  <p className="text-xs text-stone-500 mt-1">
                    Customers ke order aate hi yahan har customer ki full dish list aur history dikhegi.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-stone-200">
                  {customerInsights.map((cust) => (
                    <div key={cust.key} className="p-4 sm:p-5 space-y-3.5 hover:bg-stone-50/50 transition-colors">
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <h4 className="text-sm sm:text-base font-bold text-stone-900">
                              {cust.customerName}
                            </h4>
                            <span className="text-[11px] font-semibold text-stone-600 bg-stone-100 px-2 py-0.5 rounded-md tabular-nums">
                              {cust.totalOrders} {cust.totalOrders === 1 ? 'Order' : 'Orders'}
                            </span>
                            {cust.pendingCount > 0 && (
                              <span className="text-[11px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-md tabular-nums">
                                {cust.pendingCount} Pending
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-stone-600">
                            {cust.customerPhone && (
                              <span className="inline-flex items-center gap-1 font-mono">
                                <Phone className="w-3 h-3 text-stone-400" />
                                {cust.customerPhone}
                              </span>
                            )}
                            {cust.customerEmail && (
                              <span className="inline-flex items-center gap-1">
                                <Mail className="w-3 h-3 text-stone-400" />
                                {cust.customerEmail}
                              </span>
                            )}
                            {cust.lastAddress && (
                              <span className="inline-flex items-center gap-1">
                                <MapPin className="w-3 h-3 text-stone-400" />
                                {cust.lastAddress}
                              </span>
                            )}
                          </div>

                          <p className="text-[11px] text-stone-500 tabular-nums">
                            Last Order: <strong className="text-stone-700">{formatDate(cust.lastOrderAt)}</strong> ·{' '}
                            {formatTime(cust.lastOrderAt)}
                          </p>
                        </div>

                        <div className="flex sm:flex-col items-center sm:items-end justify-between gap-2 shrink-0">
                          <div className="text-left sm:text-right">
                            <p className="text-[11px] text-stone-500">Customer Total Spent</p>
                            <p className="text-lg font-bold text-rose-600 font-mono tabular-nums">
                              ₹{cust.totalSpent.toLocaleString('en-IN')}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedCustomerKey(cust.key);
                              setSelectedHistoryDate('all');
                              setStatusFilter('all');
                              setOrderTypeFilter('all');
                              setActiveView('history');
                            }}
                            className="min-h-[36px] px-3 py-1.5 rounded-xl border border-stone-200 bg-white hover:bg-stone-100 text-stone-800 text-xs font-semibold transition-colors cursor-pointer"
                          >
                            View Full History ({cust.totalOrders})
                          </button>
                        </div>
                      </div>

                      {/* Kya-Kya Order Kiya Hai (Dishes & Quantities) */}
                      <div className="bg-stone-50 border border-stone-200/80 rounded-xl p-3 space-y-2">
                        <p className="text-[11px] font-bold uppercase tracking-wider text-stone-500">
                          Kya-Kya Order Kiya ({cust.itemsBreakdown.length} Items)
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                          {cust.itemsBreakdown.map((item) => (
                            <div
                              key={item.label}
                              className="bg-white border border-stone-200 rounded-lg px-3 py-2 flex items-center justify-between gap-2 text-xs"
                            >
                              <span className="font-semibold text-stone-900 truncate">
                                {item.label}
                              </span>
                              <span className="font-mono font-bold text-stone-700 shrink-0 tabular-nums">
                                ×{item.qty} · ₹{item.total.toLocaleString('en-IN')}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>

                      {/* Recent Orders Date & Timing Log */}
                      <div className="space-y-1.5">
                        <p className="text-[11px] font-bold uppercase tracking-wider text-stone-500">
                          Recent Order Dates &amp; Timings
                        </p>
                        <div className="flex flex-col gap-1.5">
                          {cust.orders.slice(0, 4).map((ord) => (
                            <div
                              key={ord.orderId}
                              className="text-xs flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-white border border-stone-200"
                            >
                              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                                <span className="font-mono font-bold text-stone-900">
                                  #{ord.orderId}
                                </span>
                                <span className="text-stone-600 tabular-nums">
                                  {formatDate(ord.createdAt)} · {formatTime(ord.createdAt)}
                                </span>
                                <span className="text-stone-400">·</span>
                                <span className="text-stone-700 truncate max-w-xs sm:max-w-md">
                                  {ord.itemSummary}
                                </span>
                              </div>
                              <div className="flex items-center gap-2.5 shrink-0">
                                <span
                                  className={`text-[11px] font-semibold ${
                                    ord.status === 'confirmed'
                                      ? 'text-emerald-700'
                                      : 'text-amber-700'
                                  }`}
                                >
                                  {ord.status === 'confirmed' ? 'Confirmed' : 'Pending'}
                                </span>
                                <span className="font-mono font-bold text-stone-900 tabular-nums">
                                  ₹{ord.grandTotal.toLocaleString('en-IN')}
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )
            ) : filteredOrders.length === 0 ? (
              <div className="py-12 px-4 text-center">
                <p className="text-sm font-semibold text-stone-800">
                  No orders found for this selection
                </p>
                <p className="text-xs text-stone-500 mt-1">
                  Jab bhi customer WhatsApp se order karega, uska naam, order date, exact timing, items aur pending/confirmed status yahan dikhega.
                </p>
              </div>
            ) : (
              <>
                {/* Desktop Table */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-stone-200 bg-stone-50/70 text-[11px] font-semibold text-stone-500 uppercase tracking-wider">
                        <th className="py-3 px-4">Order ID, Date &amp; Timing</th>
                        <th className="py-3 px-4">Customer Info</th>
                        <th className="py-3 px-4">Order Items &amp; Details</th>
                        <th className="py-3 px-4 text-right">Grand Total</th>
                        <th className="py-3 px-4">Order Status</th>
                        <th className="py-3 px-4 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100 text-xs">
                      {filteredOrders.map((order) => {
                        const isConfirmed = order.status === 'confirmed';
                        const isBusy = updatingOrderId === order.orderId;
                        const isExpanded = expandedOrderId === order.orderId;
                        return (
                          <React.Fragment key={order.orderId}>
                            <tr className="hover:bg-stone-50/60 transition-colors">
                              <td className="py-3.5 px-4 align-top whitespace-nowrap">
                                <p className="font-mono font-bold text-stone-900">
                                  #{order.orderId}
                                </p>
                                <p className="text-[11px] font-semibold text-stone-700 mt-1 tabular-nums flex items-center gap-1">
                                  <Calendar className="w-3 h-3 text-stone-400 shrink-0" />
                                  <span>{formatDate(order.createdAt)}</span>
                                  {order.dateKey === todayKey && (
                                    <span className="text-[10px] font-bold text-rose-600 bg-rose-50 px-1.5 py-0.5 rounded">
                                      Today
                                    </span>
                                  )}
                                </p>
                                <p className="text-[11px] text-stone-500 mt-0.5 tabular-nums flex items-center gap-1">
                                  <Clock className="w-3 h-3 text-stone-400 shrink-0" />
                                  <span>
                                    {formatTime(order.createdAt)} ·{' '}
                                    <span className="uppercase font-semibold text-stone-600">
                                      {order.orderType}
                                    </span>
                                  </span>
                                </p>
                              </td>

                              <td className="py-3.5 px-4 align-top">
                                <p className="font-bold text-stone-900">{order.customerName}</p>
                                {order.customerPhone && (
                                  <p className="text-[11px] text-stone-600 font-mono mt-0.5">
                                    {order.customerPhone}
                                  </p>
                                )}
                                {order.customerEmail && (
                                  <p className="text-[11px] text-stone-500 mt-0.5 max-w-[200px] truncate">
                                    {order.customerEmail}
                                  </p>
                                )}
                                {order.tableOrAddress && (
                                  <p className="text-[11px] text-stone-500 mt-0.5 max-w-[220px] truncate">
                                    {order.tableOrAddress}
                                  </p>
                                )}
                              </td>

                              <td className="py-3.5 px-4 align-top max-w-sm">
                                {Array.isArray(order.items) && order.items.length > 0 ? (
                                  <ul className="space-y-1">
                                    {order.items.map((it, idx) => (
                                      <li
                                        key={`${order.orderId}-item-${idx}`}
                                        className="text-stone-800 flex items-center justify-between gap-3"
                                      >
                                        <span className="font-medium">
                                          {it.name}
                                          {it.variant && it.variant !== 'Standard'
                                            ? ` (${it.variant})`
                                            : ''}
                                        </span>
                                        <span className="font-mono text-[11px] text-stone-600 shrink-0 tabular-nums">
                                          {it.qty} × ₹{it.price} = ₹
                                          {(it.total ?? it.price * it.qty).toLocaleString('en-IN')}
                                        </span>
                                      </li>
                                    ))}
                                  </ul>
                                ) : (
                                  <p className="text-stone-800 leading-relaxed">{order.itemSummary}</p>
                                )}
                                {order.notes && (
                                  <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200/80 rounded-md px-2 py-1 mt-1.5">
                                    Note: {order.notes}
                                  </p>
                                )}
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedOrderId(isExpanded ? null : order.orderId)
                                  }
                                  className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-rose-600 hover:text-rose-700 cursor-pointer"
                                >
                                  <Receipt className="w-3 h-3" />
                                  <span>{isExpanded ? 'Hide Full Detail' : 'Full Order Detail'}</span>
                                  {isExpanded ? (
                                    <ChevronUp className="w-3 h-3" />
                                  ) : (
                                    <ChevronDown className="w-3 h-3" />
                                  )}
                                </button>
                              </td>

                              <td className="py-3.5 px-4 align-top text-right whitespace-nowrap">
                                <p className="font-mono font-bold text-sm text-stone-900 tabular-nums">
                                  ₹{order.grandTotal.toLocaleString('en-IN')}
                                </p>
                                <p className="text-[11px] text-stone-500 font-mono mt-0.5 tabular-nums">
                                  Sub: ₹{(order.subtotal ?? order.grandTotal).toLocaleString('en-IN')}
                                  {order.deliveryFee > 0 ? ` + ₹${order.deliveryFee} del` : ''}
                                </p>
                              </td>

                              <td className="py-3.5 px-4 align-top whitespace-nowrap">
                                <span
                                  className={`inline-flex items-center gap-1.5 font-semibold ${
                                    isConfirmed ? 'text-emerald-700' : 'text-amber-700'
                                  }`}
                                >
                                  {isConfirmed ? (
                                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                                  ) : (
                                    <Clock className="w-4 h-4 shrink-0" />
                                  )}
                                  <span>{isConfirmed ? 'Order Confirmed' : 'Pending'}</span>
                                </span>
                              </td>

                              <td className="py-3.5 px-4 align-top text-right whitespace-nowrap">
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={isBusy || isConfirmed}
                                    onClick={() => handleStatusChange(order.orderId, 'confirmed')}
                                    className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                                      isConfirmed
                                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 cursor-default'
                                        : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                                    }`}
                                  >
                                    Confirm
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isBusy || !isConfirmed}
                                    onClick={() => handleStatusChange(order.orderId, 'pending')}
                                    className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                                      !isConfirmed
                                        ? 'bg-amber-50 text-amber-700 border border-amber-200 cursor-default'
                                        : 'bg-stone-100 hover:bg-amber-500 hover:text-white text-stone-700'
                                    }`}
                                  >
                                    Pending
                                  </button>
                                  {confirmDeleteOrderId === order.orderId ? (
                                    <div className="inline-flex items-center gap-1 ml-1">
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() => handleDeleteOrder(order.orderId)}
                                        className="min-h-[38px] px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
                                      >
                                        {isBusy ? '...' : 'Yes'}
                                      </button>
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() => setConfirmDeleteOrderId(null)}
                                        className="min-h-[38px] px-2.5 py-1.5 rounded-lg bg-stone-100 hover:bg-stone-200 text-stone-700 text-xs font-semibold transition-colors cursor-pointer"
                                      >
                                        No
                                      </button>
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => setConfirmDeleteOrderId(order.orderId)}
                                      className="min-h-[38px] min-w-[38px] px-2.5 py-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-600 inline-flex items-center justify-center transition-colors cursor-pointer disabled:opacity-50"
                                      aria-label={`Delete order ${order.orderId}`}
                                      title="Delete Order"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>

                            {isExpanded && (
                              <tr className="bg-stone-50/90">
                                <td colSpan={6} className="px-4 py-4">
                                  <div className="bg-white border border-stone-200 rounded-xl p-4 grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                                    <div className="space-y-1.5">
                                      <p className="text-[11px] font-bold uppercase tracking-wider text-stone-500">
                                        Order Date &amp; Timing
                                      </p>
                                      <p className="text-stone-800">
                                        Date: <strong>{formatDate(order.createdAt)}</strong>
                                      </p>
                                      <p className="text-stone-800 tabular-nums">
                                        Exact Time: <strong>{formatTime(order.createdAt)}</strong>
                                      </p>
                                      <p className="text-stone-800 uppercase">
                                        Order Type: <strong>{order.orderType}</strong>
                                      </p>
                                    </div>

                                    <div className="space-y-1.5">
                                      <p className="text-[11px] font-bold uppercase tracking-wider text-stone-500">
                                        Customer Details
                                      </p>
                                      <p className="text-stone-900 font-bold">{order.customerName}</p>
                                      {order.customerPhone && (
                                        <p className="text-stone-700 font-mono">{order.customerPhone}</p>
                                      )}
                                      {order.customerEmail && (
                                        <p className="text-stone-700">{order.customerEmail}</p>
                                      )}
                                      {order.tableOrAddress && (
                                        <p className="text-stone-700">
                                          Location: {order.tableOrAddress}
                                        </p>
                                      )}
                                      {order.notes && (
                                        <p className="text-amber-800">
                                          Instructions: {order.notes}
                                        </p>
                                      )}
                                    </div>

                                    <div className="space-y-1.5">
                                      <p className="text-[11px] font-bold uppercase tracking-wider text-stone-500">
                                        Bill Breakdown
                                      </p>
                                      <div className="flex justify-between text-stone-700 tabular-nums">
                                        <span>Items Subtotal</span>
                                        <span className="font-mono font-semibold">
                                          ₹{(order.subtotal ?? order.grandTotal).toLocaleString('en-IN')}
                                        </span>
                                      </div>
                                      <div className="flex justify-between text-stone-700 tabular-nums">
                                        <span>Delivery Charges</span>
                                        <span className="font-mono font-semibold">
                                          ₹{(order.deliveryFee ?? 0).toLocaleString('en-IN')}
                                        </span>
                                      </div>
                                      <div className="flex justify-between text-stone-900 font-bold pt-1.5 border-t border-stone-200 tabular-nums">
                                        <span>Grand Total</span>
                                        <span className="font-mono text-rose-600">
                                          ₹{order.grandTotal.toLocaleString('en-IN')}
                                        </span>
                                      </div>
                                    </div>
                                  </div>
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Cards */}
                <div className="md:hidden divide-y divide-stone-200">
                  {filteredOrders.map((order) => {
                    const isConfirmed = order.status === 'confirmed';
                    const isBusy = updatingOrderId === order.orderId;
                    const isExpanded = expandedOrderId === order.orderId;
                    return (
                      <div key={order.orderId} className="p-4 space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <p className="text-sm font-bold text-stone-900">{order.customerName}</p>
                              {order.dateKey === todayKey && (
                                <span className="text-[10px] font-bold text-rose-600 bg-rose-50 px-1.5 py-0.5 rounded">
                                  Today
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-stone-600 font-mono mt-0.5 tabular-nums">
                              #{order.orderId} · <span className="uppercase">{order.orderType}</span>
                            </p>
                            <p className="text-[11px] text-stone-600 mt-1 tabular-nums flex items-center gap-1.5 flex-wrap">
                              <span className="inline-flex items-center gap-1 font-semibold">
                                <Calendar className="w-3 h-3 text-stone-400" />
                                {formatDate(order.createdAt)}
                              </span>
                              <span className="text-stone-300">·</span>
                              <span className="inline-flex items-center gap-1">
                                <Clock className="w-3 h-3 text-stone-400" />
                                {formatTime(order.createdAt)}
                              </span>
                            </p>
                          </div>
                          <div className="text-right shrink-0">
                            <p className="text-base font-bold text-stone-900 font-mono tabular-nums">
                              ₹{order.grandTotal.toLocaleString('en-IN')}
                            </p>
                            {order.deliveryFee > 0 && (
                              <p className="text-[10px] text-stone-500 font-mono tabular-nums">
                                +₹{order.deliveryFee} del
                              </p>
                            )}
                          </div>
                        </div>

                        {/* Itemized Breakdown */}
                        {Array.isArray(order.items) && order.items.length > 0 ? (
                          <div className="bg-stone-50 border border-stone-200/80 rounded-xl p-2.5 space-y-1 text-xs">
                            {order.items.map((it, idx) => (
                              <div
                                key={`${order.orderId}-m-item-${idx}`}
                                className="flex items-center justify-between gap-2"
                              >
                                <span className="text-stone-800 font-medium">
                                  {it.name}
                                  {it.variant && it.variant !== 'Standard' ? ` (${it.variant})` : ''}
                                </span>
                                <span className="font-mono text-[11px] text-stone-600 shrink-0 tabular-nums">
                                  {it.qty} × ₹{it.price} = ₹
                                  {(it.total ?? it.price * it.qty).toLocaleString('en-IN')}
                                </span>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <p className="text-xs text-stone-700 leading-relaxed">{order.itemSummary}</p>
                        )}

                        {(order.customerPhone || order.customerEmail || order.tableOrAddress) && (
                          <p className="text-xs text-stone-500 leading-relaxed">
                            {order.customerPhone}
                            {order.customerPhone && order.customerEmail ? ' · ' : ''}
                            {order.customerEmail}
                            {(order.customerPhone || order.customerEmail) && order.tableOrAddress
                              ? ' · '
                              : ''}
                            {order.tableOrAddress}
                          </p>
                        )}

                        {order.notes && (
                          <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                            Note: {order.notes}
                          </p>
                        )}

                        <button
                          type="button"
                          onClick={() => setExpandedOrderId(isExpanded ? null : order.orderId)}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-rose-600 hover:text-rose-700 cursor-pointer"
                        >
                          <Receipt className="w-3.5 h-3.5" />
                          <span>{isExpanded ? 'Hide Full Order Detail' : 'View Full Order Detail'}</span>
                          {isExpanded ? (
                            <ChevronUp className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5" />
                          )}
                        </button>

                        {isExpanded && (
                          <div className="bg-stone-50 border border-stone-200 rounded-xl p-3 space-y-2 text-xs">
                            <div className="flex justify-between text-stone-700 tabular-nums">
                              <span>Order Date</span>
                              <span className="font-semibold">{formatDate(order.createdAt)}</span>
                            </div>
                            <div className="flex justify-between text-stone-700 tabular-nums">
                              <span>Order Timing</span>
                              <span className="font-semibold">{formatTime(order.createdAt)}</span>
                            </div>
                            <div className="flex justify-between text-stone-700 tabular-nums">
                              <span>Items Subtotal</span>
                              <span className="font-mono font-semibold">
                                ₹{(order.subtotal ?? order.grandTotal).toLocaleString('en-IN')}
                              </span>
                            </div>
                            <div className="flex justify-between text-stone-700 tabular-nums">
                              <span>Delivery Charges</span>
                              <span className="font-mono font-semibold">
                                ₹{(order.deliveryFee ?? 0).toLocaleString('en-IN')}
                              </span>
                            </div>
                            <div className="flex justify-between text-stone-900 font-bold pt-1.5 border-t border-stone-200 tabular-nums">
                              <span>Grand Total</span>
                              <span className="font-mono text-rose-600">
                                ₹{order.grandTotal.toLocaleString('en-IN')}
                              </span>
                            </div>
                          </div>
                        )}

                        <div className="flex items-center justify-between gap-2 pt-1">
                          <span
                            className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                              isConfirmed ? 'text-emerald-700' : 'text-amber-700'
                            }`}
                          >
                            {isConfirmed ? (
                              <CheckCircle2 className="w-4 h-4 shrink-0" />
                            ) : (
                              <Clock className="w-4 h-4 shrink-0" />
                            )}
                            <span>{isConfirmed ? 'Order Confirmed' : 'Pending'}</span>
                          </span>

                          <div className="flex items-center gap-2 flex-wrap justify-end">
                            <button
                              type="button"
                              disabled={isBusy || isConfirmed}
                              onClick={() => handleStatusChange(order.orderId, 'confirmed')}
                              className={`min-h-[40px] px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                                isConfirmed
                                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                  : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                              }`}
                            >
                              Confirm
                            </button>
                            <button
                              type="button"
                              disabled={isBusy || !isConfirmed}
                              onClick={() => handleStatusChange(order.orderId, 'pending')}
                              className={`min-h-[40px] px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                                !isConfirmed
                                  ? 'bg-amber-50 text-amber-700 border border-amber-200'
                                  : 'bg-stone-100 hover:bg-amber-500 hover:text-white text-stone-700'
                              }`}
                            >
                              Pending
                            </button>
                            {confirmDeleteOrderId === order.orderId ? (
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleDeleteOrder(order.orderId)}
                                  className="min-h-[40px] px-3 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
                                >
                                  {isBusy ? '...' : 'Delete'}
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => setConfirmDeleteOrderId(null)}
                                  className="min-h-[40px] px-2.5 py-2 rounded-lg bg-stone-100 hover:bg-stone-200 text-stone-700 text-xs font-semibold transition-colors cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => setConfirmDeleteOrderId(order.orderId)}
                                className="min-h-[40px] min-w-[40px] px-2.5 py-2 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-600 inline-flex items-center justify-center transition-colors cursor-pointer disabled:opacity-50"
                                aria-label={`Delete order ${order.orderId}`}
                                title="Delete Order"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </section>

          {/* 3. Live Google Sheet Columns U, V, W Ledger */}
          {sheetSummary.entries.length > 0 && (
            <section className="bg-white border border-stone-200 rounded-2xl overflow-hidden">
              <div className="p-4 sm:p-5 border-b border-stone-200 flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-stone-900">
                    Google Sheet Synced Log (Columns U · V · W)
                  </h3>
                  <p className="text-xs text-stone-500 mt-0.5">
                    Live entries fetched from Menudata sheet (Customer Name, Item Name, Price)
                  </p>
                </div>
                <span className="text-xs font-mono font-bold text-stone-800 tabular-nums">
                  {sheetSummary.entries.length} Rows
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-stone-200 bg-stone-50/70 text-[11px] font-semibold text-stone-500 uppercase tracking-wider">
                      <th className="py-2.5 px-4">Row</th>
                      <th className="py-2.5 px-4">Customer Name (Col U)</th>
                      <th className="py-2.5 px-4">Item Name (Col V)</th>
                      <th className="py-2.5 px-4 text-right">Price (Col W)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100 text-xs">
                    {sheetSummary.entries.map((entry) => (
                      <tr key={`${entry.rowNumber}-${entry.customerName}-${entry.itemName}`}>
                        <td className="py-2.5 px-4 font-mono text-stone-400 tabular-nums">
                          {entry.rowNumber}
                        </td>
                        <td className="py-2.5 px-4 font-semibold text-stone-900">
                          {entry.customerName}
                        </td>
                        <td className="py-2.5 px-4 text-stone-700">{entry.itemName}</td>
                        <td className="py-2.5 px-4 text-right font-mono font-semibold text-stone-900 tabular-nums">
                          ₹{entry.price.toLocaleString('en-IN')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
            </>
          )}
        </div>
      </main>
    </div>
  );
};

export default CafeAdminPanel;
