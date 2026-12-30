import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { DbMenuItem, StoreOffer, DbOrder } from '../types';
import { RESTAURANT_INFO, MENU_CATEGORIES } from '../data/restaurantData';
import {
  OrderBucket,
  PrintJob,
  getOrderBucket,
  getOrderKey,
  getKotStorageKey,
  getCreatedTimestamp,
  getIstDateKey,
  formatIstTime,
  formatIstDateTime,
  formatRelativeAge,
  extractGoogleMapsUrl,
  cleanAddressNotes,
  parseOrderItemsForPrint,
  loadKotPrintCounts,
  saveKotPrintCounts,
} from '../utils/receiptPrint';
import {
  fetchMenuItems,
  fetchMenuItemsWithStatus,
  updateMenuItem,
  morningResetAllMenuItems,
  adminAddMenuItem,
  adminEditMenuItemDetails,
  adminSetMenuItemDeleted,
  VALID_MENU_CATEGORY_SLUGS,
  fetchStoreOffer,
  updateStoreOffer,
  fetchOrders,
  fetchOrdersWithStatus,
  updateOrderStatus,
  adminUpdatePaymentStatus,
  verifyAdminPin,
  changeAdminPin,
  WHATSAPP_NUMBER
} from '../utils/supabaseClient';
import { Head } from 'vite-react-ssg';
import {
  Lock,
  Unlock,
  RotateCcw,
  Search,
  CheckCircle2,
  XCircle,
  Clock,
  Flame,
  ShoppingBag,
  Phone,
  Calendar,
  Save,
  LogOut,
  RefreshCw,
  ExternalLink,
  Shield,
  KeyRound,
  Sliders,
  DollarSign,
  Gift,
  Check,
  AlertTriangle,
  Printer,
  MapPin,
  X,
  Ban,
  Plus,
  Pencil,
  Trash2
} from 'lucide-react';

interface AdminDashboardProps {
  onBackToSite: () => void;
}

export const AdminDashboard: React.FC<AdminDashboardProps> = ({ onBackToSite }) => {
  // Authentication State
  const [pinInput, setPinInput] = useState('');
  const [currentPin, setCurrentPin] = useState<string>(() => {
    if (typeof window !== 'undefined') {
      return sessionStorage.getItem('vaibhav_admin_pin') || '';
    }
    return '';
  });
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      return sessionStorage.getItem('vaibhav_admin_auth') === 'true';
    }
    return false;
  });
  const [isVerifyingPin, setIsVerifyingPin] = useState(false);
  const [authError, setAuthError] = useState('');
  const [lockoutRemaining, setLockoutRemaining] = useState<number>(0);

  // Check brute-force lockout on mount & tick countdown
  useEffect(() => {
    if (typeof window === 'undefined' || (typeof process !== 'undefined' && Boolean(process.versions?.node))) return;
    const updateLockout = () => {
      const lockoutUntil = Number(localStorage.getItem('vaibhav_admin_lockout_until')) || 0;
      const now = Date.now();
      if (lockoutUntil > now) {
        setLockoutRemaining(Math.ceil((lockoutUntil - now) / 1000));
      } else {
        setLockoutRemaining(0);
        localStorage.removeItem('vaibhav_admin_lockout_until');
      }
    };

    updateLockout();
    const interval = setInterval(updateLockout, 1000);
    return () => clearInterval(interval);
  }, []);

  // 30-minute inactivity auto-logout
  useEffect(() => {
    if (!isAuthenticated || typeof window === 'undefined' || (typeof process !== 'undefined' && Boolean(process.versions?.node))) return;

    let lastActivity = Date.now();
    const resetActivity = () => {
      lastActivity = Date.now();
    };

    const events = ['mousedown', 'keydown', 'touchstart', 'scroll'];
    events.forEach((ev) => window.addEventListener(ev, resetActivity, { passive: true }));

    const checkInterval = setInterval(() => {
      if (Date.now() - lastActivity > 30 * 60 * 1000) {
        handleLogout();
        alert('You have been logged out after 30 minutes of inactivity for security.');
      }
    }, 15000);

    return () => {
      events.forEach((ev) => window.removeEventListener(ev, resetActivity));
      clearInterval(checkInterval);
    };
  }, [isAuthenticated]);

  // Tab 2 PIN Change states
  const [newPinInput, setNewPinInput] = useState('');
  const [pinChangeLoading, setPinChangeLoading] = useState(false);
  const [pinChangeMessage, setPinChangeMessage] = useState<{ text: string; isError: boolean } | null>(null);

  // Active Tab: 1 = Menu Stock, 2 = Flash Offers, 3 = Orders
  const [activeTab, setActiveTab] = useState<'menu' | 'offers' | 'orders'>('menu');

  // Tab 1: Menu Items
  const [menuItems, setMenuItems] = useState<DbMenuItem[]>([]);
  const [deletedMenuItems, setDeletedMenuItems] = useState<DbMenuItem[]>([]);
  const [menuSubTab, setMenuSubTab] = useState<'active' | 'deleted'>('active');
  const [deletedMenuLoading, setDeletedMenuLoading] = useState(false);
  const [menuSearch, setMenuSearch] = useState('');
  const [menuFilter, setMenuFilter] = useState<'all' | 'delivery' | 'completed'>('all');
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [isResettingMorning, setIsResettingMorning] = useState(false);
  const [menuUpdateToast, setMenuUpdateToast] = useState('');
  const [menuToastIsError, setMenuToastIsError] = useState(false);
  const menuToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Add Item Modal State
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [addName, setAddName] = useState('');
  const [addCategory, setAddCategory] = useState<string>(VALID_MENU_CATEGORY_SLUGS[0]);
  const [addIsVeg, setAddIsVeg] = useState<boolean>(true);
  const [addPrice, setAddPrice] = useState('');
  const [addAggregatorPrice, setAddAggregatorPrice] = useState('');
  const [addDirectEligible, setAddDirectEligible] = useState<boolean>(true);
  const [addError, setAddError] = useState('');
  const [isAddingItem, setIsAddingItem] = useState(false);

  // Edit Item Details Modal State (name, category, is_veg only)
  const [editingDetailsDish, setEditingDetailsDish] = useState<DbMenuItem | null>(null);
  const [editDetailsName, setEditDetailsName] = useState('');
  const [editDetailsCategory, setEditDetailsCategory] = useState<string>(VALID_MENU_CATEGORY_SLUGS[0]);
  const [editDetailsIsVeg, setEditDetailsIsVeg] = useState<boolean>(true);
  const [editDetailsError, setEditDetailsError] = useState('');
  const [isSavingEditDetails, setIsSavingEditDetails] = useState(false);

  // Soft-Delete Confirmation & Restore Concurrency State
  const [deletingDish, setDeletingDish] = useState<DbMenuItem | null>(null);
  const [deleteError, setDeleteError] = useState('');
  const [isDeletingDish, setIsDeletingDish] = useState(false);
  const [restoringItemKeys, setRestoringItemKeys] = useState<Set<string>>(() => new Set());

  // Valid 30 category options built strictly from confirmed slugs
  const menuCategoryOptions = useMemo(() => {
    const allowedSet = new Set<string>(VALID_MENU_CATEGORY_SLUGS);
    return MENU_CATEGORIES.filter((c) => c.id !== 'all' && allowedSet.has(c.id));
  }, []);

  const validCategorySlugSet = useMemo(() => new Set<string>(VALID_MENU_CATEGORY_SLUGS), []);

  const categoryLabelMap = useMemo(() => {
    const map = new Map<string, string>();
    menuCategoryOptions.forEach((c) => map.set(c.id, c.label));
    return map;
  }, [menuCategoryOptions]);

  // Dynamically derive unique categories from loaded menu items
  const uniqueCategories = useMemo(() => {
    const cats = new Set<string>();
    menuItems.forEach((item) => {
      if (item.category && item.category.trim()) {
        cats.add(item.category.trim());
      }
    });
    return ['All', ...Array.from(cats)];
  }, [menuItems]);

  // Tab 2: Store Offers
  const [offer, setOffer] = useState<StoreOffer | null>(null);
  const [offerSaving, setOfferSaving] = useState(false);
  const [offerSuccessToast, setOfferSuccessToast] = useState('');

  // Tab 3: Orders
  const [orders, setOrders] = useState<DbOrder[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [orderBucketTab, setOrderBucketTab] = useState<OrderBucket | 'all'>('all');
  const hasInitializedTabRef = useRef(false);
  const [orderSearch, setOrderSearch] = useState('');
  const [updatingOrderIds, setUpdatingOrderIds] = useState<Set<string>>(() => new Set());
  const [orderToast, setOrderToast] = useState<{
    message: string;
    type: 'success' | 'error';
    updatedOrder?: DbOrder;
    targetBucket?: OrderBucket;
  } | null>(null);
  const orderToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Client-only time & thermal printing state (SSR-safe)
  const [hasMounted, setHasMounted] = useState(false);
  const [nowMs, setNowMs] = useState<number | null>(null);
  const [paperWidth, setPaperWidth] = useState<'80mm' | '58mm'>('80mm');
  const [kotPrintCounts, setKotPrintCounts] = useState<Record<string, number>>({});
  const [printJob, setPrintJob] = useState<PrintJob | null>(null);
  const [isPrinting, setIsPrinting] = useState(false);
  const printFallbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined' || (typeof process !== 'undefined' && Boolean(process.versions?.node))) return;
    setHasMounted(true);
    setNowMs(Date.now());
    setKotPrintCounts(loadKotPrintCounts());

    try {
      const savedWidth = localStorage.getItem('vg_paper_width');
      if (savedWidth === '58mm' || savedWidth === '80mm') {
        setPaperWidth(savedWidth);
      }
    } catch {}

    const tickTimer = setInterval(() => {
      setNowMs(Date.now());
    }, 60000);

    const handleAfterPrint = () => {
      if (printFallbackTimerRef.current) {
        clearTimeout(printFallbackTimerRef.current);
        printFallbackTimerRef.current = null;
      }
      setIsPrinting(false);
      setPrintJob(null);
    };

    window.addEventListener('afterprint', handleAfterPrint);

    return () => {
      clearInterval(tickTimer);
      window.removeEventListener('afterprint', handleAfterPrint);
      if (printFallbackTimerRef.current) {
        clearTimeout(printFallbackTimerRef.current);
        printFallbackTimerRef.current = null;
      }
      if (orderToastTimerRef.current) {
        clearTimeout(orderToastTimerRef.current);
        orderToastTimerRef.current = null;
      }
      if (menuToastTimerRef.current) {
        clearTimeout(menuToastTimerRef.current);
        menuToastTimerRef.current = null;
      }
    };
  }, []);

  // Audio Alerts and New Order Detection
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      return sessionStorage.getItem('vaibhav_admin_sound') === 'true';
    }
    return false;
  });
  const soundEnabledRef = useRef(soundEnabled);
  soundEnabledRef.current = soundEnabled;

  const [newOrderHighlight, setNewOrderHighlight] = useState(false);
  const highlightTimerRef = useRef<any>(null);
  const [newOrderAlertCount, setNewOrderAlertCount] = useState(0);
  const knownOrderIdsRef = useRef<Set<string | number>>(new Set());
  const isFirstLoadRef = useRef(true);

  const playChime = () => {
    if (typeof window === 'undefined') return;
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(587.33, ctx.currentTime);
      osc.frequency.setValueAtTime(880, ctx.currentTime + 0.12);
      gain.gain.setValueAtTime(0.2, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.45);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.45);
    } catch {
      // AudioContext blocked or unsupported
    }
  };

  const handleToggleSound = () => {
    const next = !soundEnabled;
    setSoundEnabled(next);
    if (typeof window !== 'undefined') {
      sessionStorage.setItem('vaibhav_admin_sound', String(next));
    }
    if (next) {
      playChime();
    }
  };

  // Clear new order alert count and restore title on interaction
  useEffect(() => {
    if (newOrderAlertCount <= 0 || typeof window === 'undefined') return;
    const handleUserInteraction = () => {
      setNewOrderAlertCount(0);
    };
    const events = ['mousedown', 'keydown', 'touchstart'];
    events.forEach((ev) => window.addEventListener(ev, handleUserInteraction, { passive: true }));
    return () => {
      events.forEach((ev) => window.removeEventListener(ev, handleUserInteraction));
    };
  }, [newOrderAlertCount]);

  // Update browser tab title on new order
  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (newOrderAlertCount > 0) {
      document.title = `(${newOrderAlertCount}) New order - Vaibhav Grand`;
    } else if (isAuthenticated) {
      document.title = 'Admin Dashboard | Vaibhav Grand';
    }
  }, [newOrderAlertCount, isAuthenticated]);

  const loadActiveMenu = async () => {
    const res = await fetchMenuItemsWithStatus();
    setMenuItems(res.items);
  };

  const loadDeletedMenu = async () => {
    setDeletedMenuLoading(true);
    try {
      const res = await fetchMenuItemsWithStatus({ includeDeleted: true });
      setDeletedMenuItems(res.items.filter((item) => item.is_deleted === true));
    } finally {
      setDeletedMenuLoading(false);
    }
  };

  // Fetch initial data
  useEffect(() => {
    let isMounted = true;

    async function loadData() {
      const [activeRes, allRes, fetchedOffer] = await Promise.all([
        fetchMenuItemsWithStatus(),
        fetchMenuItemsWithStatus({ includeDeleted: true }),
        fetchStoreOffer(),
      ]);

      if (!isMounted) return;
      setMenuItems(activeRes.items);
      setDeletedMenuItems(allRes.items.filter((item) => item.is_deleted === true));
      setOffer(fetchedOffer);
    }

    loadData();
    return () => {
      isMounted = false;
    };
  }, []);

  const fetchOrdersData = async (silent = false) => {
    if (!currentPin) return;
    if (!silent) setOrdersLoading(true);

    try {
      const res = await fetchOrdersWithStatus(currentPin, 200);

      if (res.authError) {
        setIsAuthenticated(false);
        sessionStorage.removeItem('vaibhav_admin_auth');
        sessionStorage.removeItem('vaibhav_admin_pin');
        setCurrentPin('');
        setPinInput('');
        knownOrderIdsRef.current.clear();
        isFirstLoadRef.current = true;
        hasInitializedTabRef.current = false;
        setAuthError('Session expired, enter the PIN again.');
        return;
      }

      if (res.isNetworkError) {
        // Keep old list and retry on next tick
        return;
      }

      const fetched = res.orders;

      if (!isFirstLoadRef.current && knownOrderIdsRef.current.size > 0) {
        const newOrders = fetched.filter(
          (o) => !knownOrderIdsRef.current.has(o.id || o.order_code)
        );
        if (newOrders.length > 0) {
          setNewOrderHighlight(true);
          if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
          highlightTimerRef.current = setTimeout(() => {
            setNewOrderHighlight(false);
          }, 4000);

          setNewOrderAlertCount((prev) => prev + newOrders.length);

          if (soundEnabledRef.current) {
            playChime();
          }
        }
      }

      fetched.forEach((o) => knownOrderIdsRef.current.add(o.id || o.order_code));
      isFirstLoadRef.current = false;
      setOrders(fetched);

      if (!hasInitializedTabRef.current) {
        hasInitializedTabRef.current = true;
        const verifyCount = fetched.filter((o) => getOrderBucket(o) === 'verify').length;
        const activeCount = fetched.filter((o) => getOrderBucket(o) === 'active').length;
        setOrderBucketTab(verifyCount > 0 ? 'verify' : activeCount > 0 ? 'active' : 'all');
      }
    } catch {
      // Retain current orders
    } finally {
      if (!silent) setOrdersLoading(false);
    }
  };

  // CRM Dashboard: Fetch orders using RPC and auto-poll every 27 seconds while visible
  useEffect(() => {
    if (!isAuthenticated || !currentPin || typeof window === 'undefined' || (typeof process !== 'undefined' && Boolean(process.versions?.node))) return;

    fetchOrdersData(false);

    const handlePoll = () => {
      if (document.visibilityState === 'visible') {
        fetchOrdersData(true);
      }
    };

    const pollTimer = setInterval(handlePoll, 27000);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        fetchOrdersData(true);
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      clearInterval(pollTimer);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
    };
  }, [isAuthenticated, currentPin]);

  const loadOrders = async () => {
    await fetchOrdersData(false);
  };

  // Authenticate PIN securely on server with brute-force protection
  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');

    if (lockoutRemaining > 0) {
      const mins = Math.floor(lockoutRemaining / 60);
      const secs = lockoutRemaining % 60;
      setAuthError(`Login locked due to too many failed attempts. Try again in ${mins}m ${secs}s.`);
      return;
    }

    const pin = pinInput.trim();
    if (!pin) {
      setAuthError('Please enter your Admin PIN.');
      return;
    }

    setIsVerifyingPin(true);
    try {
      const res = await verifyAdminPin(pin);
      if (res.success) {
        localStorage.removeItem('vaibhav_admin_failed_attempts');
        localStorage.removeItem('vaibhav_admin_lockout_until');
        setIsAuthenticated(true);
        setCurrentPin(pin);
        sessionStorage.setItem('vaibhav_admin_auth', 'true');
        sessionStorage.setItem('vaibhav_admin_pin', pin);
      } else {
        if (res.locked) {
          const lockoutUntil = res.locked_until
            ? new Date(res.locked_until).getTime()
            : Date.now() + 15 * 60 * 1000;
          localStorage.setItem('vaibhav_admin_lockout_until', String(lockoutUntil));
          setLockoutRemaining(Math.max(1, Math.ceil((lockoutUntil - Date.now()) / 1000)));
          setAuthError(res.error || 'Account locked due to too many failed attempts. Try again in 15 minutes.');
        } else {
          const attempts =
            res.failed_attempts !== undefined
              ? res.failed_attempts
              : (Number(localStorage.getItem('vaibhav_admin_failed_attempts')) || 0) + 1;
          localStorage.setItem('vaibhav_admin_failed_attempts', String(attempts));
          setAuthError(res.error || `Incorrect PIN. (Attempt ${attempts} of 5)`);
        }
      }
    } catch {
      setAuthError('Error verifying PIN with server. Please try again.');
    } finally {
      setIsVerifyingPin(false);
    }
  };

  const handleLogout = () => {
    setIsAuthenticated(false);
    sessionStorage.removeItem('vaibhav_admin_auth');
    sessionStorage.removeItem('vaibhav_admin_pin');
    setCurrentPin('');
    setPinInput('');
    hasInitializedTabRef.current = false;
  };

  // Inline Price & Aggregator Price Editing (Tab 1)
  const [editingDishId, setEditingDishId] = useState<number | null>(null);
  const [editPrice, setEditPrice] = useState<string>('');
  const [editAggregatorPrice, setEditAggregatorPrice] = useState<string>('');
  const [isSavingPrice, setIsSavingPrice] = useState<boolean>(false);

  const handleStartEditPrice = (dish: DbMenuItem) => {
    setEditingDishId(dish.id);
    setEditPrice(String(dish.price));
    setEditAggregatorPrice(
      dish.aggregator_price ? String(dish.aggregator_price) : ''
    );
  };

  const handleCancelEditPrice = () => {
    setEditingDishId(null);
    setEditPrice('');
    setEditAggregatorPrice('');
  };

  const handleSavePrice = async (dish: DbMenuItem) => {
    const numPrice = Number(editPrice);
    const numAggPrice = Number(editAggregatorPrice);

    if (isNaN(numPrice) || numPrice <= 0 || numPrice > 10000) {
      alert('Direct Price must be a valid number between ₹1 and ₹10,000.');
      return;
    }

    if (isNaN(numAggPrice) || numAggPrice < numPrice || numAggPrice > 15000) {
      alert(`Aggregator Price must be between ₹${numPrice} (Direct Price) and ₹15,000.`);
      return;
    }

    setIsSavingPrice(true);
    const success = await updateMenuItem(
      dish.id,
      { price: numPrice, aggregator_price: numAggPrice },
      currentPin,
      dish
    );

    if (success) {
      setMenuItems((prev) =>
        prev.map((item) =>
          item.id === dish.id
            ? { ...item, price: numPrice, aggregator_price: numAggPrice }
            : item
        )
      );
      showToast(`Updated "${dish.name}" price to ₹${numPrice} (Swiggy ₹${numAggPrice})`);
      setEditingDishId(null);
    } else {
      alert('Failed to update price. Please check your admin PIN or connection.');
    }
    setIsSavingPrice(false);
  };

  // Toggle Direct Order Eligible
  const handleToggleEligibility = async (dish: DbMenuItem) => {
    const newValue = !dish.direct_order_eligible;
    setMenuItems((prev) =>
      prev.map((item) =>
        item.id === dish.id ? { ...item, direct_order_eligible: newValue } : item
      )
    );

    const success = await updateMenuItem(
      dish.id,
      { direct_order_eligible: newValue },
      currentPin,
      dish
    );
    if (success) {
      showToast(`Updated "${dish.name}" delivery eligibility to ${newValue ? 'ON' : 'OFF'}`);
    }
  };

  // Toggle Completed Stock Status
  const handleToggleCompleted = async (dish: DbMenuItem) => {
    const newValue = !dish.is_completed;
    setMenuItems((prev) =>
      prev.map((item) =>
        item.id === dish.id ? { ...item, is_completed: newValue } : item
      )
    );

    const success = await updateMenuItem(
      dish.id,
      { is_completed: newValue },
      currentPin,
      dish
    );
    if (success) {
      showToast(`Marked "${dish.name}" as ${newValue ? 'Completed (Out of stock)' : 'Available'}`);
    }
  };

  // Morning Reset
  const handleMorningReset = async () => {
    if (!window.confirm('Reset all menu items to "Available" for today?')) return;
    setIsResettingMorning(true);
    const success = await morningResetAllMenuItems(currentPin);
    if (success) {
      const refreshed = await fetchMenuItems();
      setMenuItems(refreshed);
      showToast('Morning Reset Complete: All dishes marked Available!');
    }
    setIsResettingMorning(false);
  };

  const showToast = (msg: string, isError = false) => {
    if (menuToastTimerRef.current) {
      clearTimeout(menuToastTimerRef.current);
      menuToastTimerRef.current = null;
    }
    setMenuToastIsError(isError);
    setMenuUpdateToast(msg);
    menuToastTimerRef.current = setTimeout(() => {
      setMenuUpdateToast('');
      setMenuToastIsError(false);
      menuToastTimerRef.current = null;
    }, 3500);
  };

  const getMenuCrudItemKey = (dish: DbMenuItem) => dish.item_id || String(dish.id);

  // Add Item handlers
  const handleOpenAddModal = () => {
    setAddName('');
    setAddCategory(
      selectedCategory !== 'All' && validCategorySlugSet.has(selectedCategory)
        ? selectedCategory
        : VALID_MENU_CATEGORY_SLUGS[0]
    );
    setAddIsVeg(true);
    setAddPrice('');
    setAddAggregatorPrice('');
    setAddDirectEligible(true);
    setAddError('');
    setIsAddModalOpen(true);
  };

  const handleCloseAddModal = () => {
    if (isAddingItem) return;
    setIsAddModalOpen(false);
    setAddError('');
  };

  const handleSubmitAddItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isAddingItem) return;

    const trimmedName = addName.trim();
    if (trimmedName.length < 2 || trimmedName.length > 120) {
      setAddError('Dish name must be between 2 and 120 characters.');
      return;
    }

    const trimmedCategory = addCategory.trim();
    if (!validCategorySlugSet.has(trimmedCategory)) {
      setAddError('Invalid category slug.');
      return;
    }

    const priceNum = Number(addPrice);
    if (!addPrice.trim() || Number.isNaN(priceNum) || priceNum < 1 || priceNum > 99999) {
      setAddError('Price must be between 1 and 99999.');
      return;
    }

    let aggPriceNum: number | null = null;
    if (addAggregatorPrice.trim() !== '') {
      const parsedAgg = Number(addAggregatorPrice);
      if (Number.isNaN(parsedAgg) || parsedAgg < priceNum) {
        setAddError('Aggregator price must be greater than or equal to direct price.');
        return;
      }
      aggPriceNum = parsedAgg;
    }

    setAddError('');
    setIsAddingItem(true);
    try {
      const res = await adminAddMenuItem(
        {
          name: trimmedName,
          category: trimmedCategory,
          price: priceNum,
          isVeg: addIsVeg,
          aggregatorPrice: aggPriceNum,
          directOrderEligible: addDirectEligible,
        },
        currentPin
      );

      if (!res.success) {
        setAddError(res.error || 'Failed to add menu item.');
        return;
      }

      setIsAddModalOpen(false);
      await loadActiveMenu();
      showToast(`Added ${res.item_id || 'item'}: ${res.name || trimmedName}`);
    } finally {
      setIsAddingItem(false);
    }
  };

  // Edit Item Details handlers (name, category, is_veg only)
  const handleOpenEditDetailsModal = (dish: DbMenuItem) => {
    if (dish.is_deleted) return;
    setEditingDetailsDish(dish);
    setEditDetailsName(dish.name);
    setEditDetailsCategory(dish.category);
    setEditDetailsIsVeg(Boolean(dish.is_veg));
    setEditDetailsError('');
  };

  const handleCloseEditDetailsModal = () => {
    if (isSavingEditDetails) return;
    setEditingDetailsDish(null);
    setEditDetailsError('');
  };

  const handleSubmitEditDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingDetailsDish || isSavingEditDetails) return;

    const trimmedName = editDetailsName.trim();
    if (trimmedName.length < 2 || trimmedName.length > 120) {
      setEditDetailsError('Dish name must be between 2 and 120 characters.');
      return;
    }

    const trimmedCategory = editDetailsCategory.trim();
    if (!validCategorySlugSet.has(trimmedCategory)) {
      setEditDetailsError('Invalid category slug.');
      return;
    }

    const targetDish = editingDetailsDish;
    const itemKey = getMenuCrudItemKey(targetDish);
    setEditDetailsError('');
    setIsSavingEditDetails(true);
    try {
      const res = await adminEditMenuItemDetails(
        {
          itemId: itemKey,
          name: trimmedName,
          category: trimmedCategory,
          isVeg: editDetailsIsVeg,
        },
        currentPin
      );

      if (!res.success) {
        setEditDetailsError(res.error || 'Failed to update menu item details.');
        return;
      }

      setMenuItems((prev) =>
        prev.map((item) =>
          item.id === targetDish.id
            ? {
                ...item,
                name: trimmedName,
                category: trimmedCategory,
                is_veg: editDetailsIsVeg,
              }
            : item
        )
      );
      setEditingDetailsDish(null);
      showToast(`Updated "${trimmedName}" details`);
    } finally {
      setIsSavingEditDetails(false);
    }
  };

  // Soft-Delete & Restore handlers
  const handleOpenDeleteConfirm = (dish: DbMenuItem) => {
    if (dish.is_deleted) return;
    setDeletingDish(dish);
    setDeleteError('');
  };

  const handleCloseDeleteConfirm = () => {
    if (isDeletingDish) return;
    setDeletingDish(null);
    setDeleteError('');
  };

  const handleConfirmDeleteDish = async () => {
    if (!deletingDish || isDeletingDish) return;
    const targetDish = deletingDish;
    const itemKey = getMenuCrudItemKey(targetDish);

    setDeleteError('');
    setIsDeletingDish(true);
    try {
      const res = await adminSetMenuItemDeleted(itemKey, true, currentPin);
      if (!res.success) {
        setDeleteError(res.error || 'Failed to delete menu item.');
        return;
      }

      setDeletingDish(null);
      setMenuItems((prev) => prev.filter((item) => item.id !== targetDish.id));
      await loadDeletedMenu();
      showToast(`${targetDish.name} deleted — restore anytime from the Deleted tab`);
    } finally {
      setIsDeletingDish(false);
    }
  };

  const handleRestoreDish = async (dish: DbMenuItem) => {
    const itemKey = getMenuCrudItemKey(dish);
    if (restoringItemKeys.has(itemKey)) return;

    setRestoringItemKeys((prev) => {
      const next = new Set(prev);
      next.add(itemKey);
      return next;
    });

    try {
      const res = await adminSetMenuItemDeleted(itemKey, false, currentPin);
      if (!res.success) {
        showToast(res.error || `Failed to restore "${dish.name}".`, true);
        return;
      }

      setDeletedMenuItems((prev) => prev.filter((item) => item.id !== dish.id));
      await loadActiveMenu();
      showToast(`${dish.name} restored — now live on the menu again`);
    } finally {
      setRestoringItemKeys((prev) => {
        const next = new Set(prev);
        next.delete(itemKey);
        return next;
      });
    }
  };

  // Save Store Offer changes
  const handleSaveOffer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!offer) return;
    setOfferSaving(true);
    setOfferSuccessToast('');

    const success = await updateStoreOffer(offer, currentPin);
    if (success) {
      setOfferSuccessToast('Flash offer and settings saved successfully!');
      setTimeout(() => setOfferSuccessToast(''), 3500);
    }
    setOfferSaving(false);
  };

  // Change Admin Passcode securely in admin_secrets
  const handleChangePin = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinChangeMessage(null);
    const newPin = newPinInput.trim();
    if (!newPin || newPin.length < 4) {
      setPinChangeMessage({ text: 'PIN must be at least 4 digits.', isError: true });
      return;
    }

    setPinChangeLoading(true);
    const res = await changeAdminPin(currentPin, newPin);
    if (res.success) {
      setCurrentPin(newPin);
      sessionStorage.setItem('vaibhav_admin_pin', newPin);
      setNewPinInput('');
      setPinChangeMessage({ text: 'PIN successfully updated in database!', isError: false });
      setTimeout(() => setPinChangeMessage(null), 4000);
    } else {
      setPinChangeMessage({ text: res.error || 'Failed to update PIN', isError: true });
    }
    setPinChangeLoading(false);
  };

  // Quick Offer Expiration Helpers
  const extendOfferHours = (hours: number) => {
    if (!offer) return;
    const newExpires = new Date(Date.now() + hours * 60 * 60 * 1000).toISOString();
    setOffer({ ...offer, expires_at: newExpires, is_active: true });
  };

  const showOrderToast = (toast: {
    message: string;
    type: 'success' | 'error';
    updatedOrder?: DbOrder;
    targetBucket?: OrderBucket;
  }) => {
    if (orderToastTimerRef.current) {
      clearTimeout(orderToastTimerRef.current);
      orderToastTimerRef.current = null;
    }
    setOrderToast(toast);
    orderToastTimerRef.current = setTimeout(() => {
      setOrderToast(null);
      orderToastTimerRef.current = null;
    }, 6000);
  };

  const setOrderUpdating = (orderKey: string, updating: boolean) => {
    setUpdatingOrderIds((prev) => {
      const next = new Set(prev);
      if (updating) next.add(orderKey);
      else next.delete(orderKey);
      return next;
    });
  };

  const handlePaperWidthChange = (width: '80mm' | '58mm') => {
    setPaperWidth(width);
    if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem('vg_paper_width', width);
      } catch {}
    }
  };

  // Thermal Printing (KOT / ORDER) via dedicated #vg-print-root portal
  const handlePrintOrder = (order: DbOrder, mode: 'kot' | 'order') => {
    if (isPrinting || typeof window === 'undefined') return;

    const bucket = getOrderBucket(order);
    const paymentStatus = String(order.payment_status || 'pending').trim().toLowerCase();
    const kotKey = getKotStorageKey(order);
    const existingCount = kotPrintCounts[kotKey] || 0;

    let reprintNumber = 1;
    let isVoid = false;

    if (mode === 'kot') {
      if (bucket === 'rejected') {
        if (existingCount <= 0) return;
        isVoid = true;
        reprintNumber = existingCount;
      } else {
        if (paymentStatus !== 'confirmed') {
          const confirmed = window.confirm(
            'UPI payment is not marked as received yet. Print KOT anyway?'
          );
          if (!confirmed) return;
        }
        const nextCount = existingCount + 1;
        reprintNumber = nextCount;
        const nextCounts = { ...kotPrintCounts, [kotKey]: nextCount };
        setKotPrintCounts(nextCounts);
        saveKotPrintCounts(nextCounts);
      }
    }

    const frozenOrder: DbOrder = {
      ...order,
      items_snapshot: order.items_snapshot
        ? {
            ...order.items_snapshot,
            lines: Array.isArray(order.items_snapshot.lines)
              ? order.items_snapshot.lines.map((line) => ({ ...line }))
              : [],
          }
        : order.items_snapshot,
    };

    setPrintJob({
      order: frozenOrder,
      mode,
      reprintNumber,
      isVoid,
    });
    setIsPrinting(true);

    if (printFallbackTimerRef.current) {
      clearTimeout(printFallbackTimerRef.current);
    }
    printFallbackTimerRef.current = setTimeout(() => {
      setIsPrinting(false);
      printFallbackTimerRef.current = null;
    }, 15000);

    try {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          try {
            window.print();
          } catch (err) {
            console.error('window.print() failed:', err);
            setIsPrinting(false);
            showOrderToast({
              message: 'Could not open browser print dialog.',
              type: 'error',
            });
          }
        });
      });
    } catch (err) {
      console.error('Failed to schedule print frame:', err);
      setIsPrinting(false);
    }
  };

  // 1-Tap WhatsApp Accept Order
  const handleAcceptOrder = async (order: DbOrder) => {
    if (!order.id) return;
    const orderKey = getOrderKey(order);
    if (updatingOrderIds.has(orderKey)) return;

    setOrderUpdating(orderKey, true);
    try {
      const success = await updateOrderStatus(order.id, 'Confirmed', currentPin);
      if (success) {
        const updatedOrder: DbOrder = { ...order, status: 'Confirmed' };
        setOrders((prev) =>
          prev.map((o) => (o.id === order.id ? updatedOrder : o))
        );
        const targetBucket = getOrderBucket(updatedOrder);
        const movedOutOfTab =
          !orderSearch.trim() && orderBucketTab !== 'all' && orderBucketTab !== targetBucket;
        showOrderToast({
          message: movedOutOfTab
            ? `Order #${order.order_code} moved to Active / Kitchen`
            : `Order #${order.order_code} accepted. Preparing food.`,
          type: 'success',
          updatedOrder,
          targetBucket: movedOutOfTab ? targetBucket : undefined,
        });

        const rawPhone = order.customer_phone.replace(/\D/g, '');
        const targetPhone = rawPhone.length === 10 ? `91${rawPhone}` : rawPhone;
        const acceptMsg = `ORDER ACCEPTED: Hi ${order.customer_name}, we received order #${order.order_code}. Our kitchen is preparing your food. ETA: 30-40 Mins. Amount: Rs ${order.final_total} (${order.payment_method}).`;
        const url = `https://wa.me/${targetPhone}?text=${encodeURIComponent(acceptMsg)}`;
        window.open(url, '_blank', 'noopener,noreferrer');
      } else {
        showOrderToast({
          message: `Failed to accept order #${order.order_code}. Please try again.`,
          type: 'error',
        });
      }
    } catch {
      showOrderToast({
        message: `Network error accepting order #${order.order_code}.`,
        type: 'error',
      });
    } finally {
      setOrderUpdating(orderKey, false);
    }
  };

  // 1-Tap WhatsApp Reject Order (used on Active / Kitchen orders; preserves payment_status)
  const handleRejectOrder = async (order: DbOrder, skipConfirm = false) => {
    if (!order.id) return;
    if (!skipConfirm) {
      const confirmed = window.confirm(
        `Cancel & reject Order #${order.order_code}? Customer will be notified via WhatsApp.`
      );
      if (!confirmed) return;
    }

    const orderKey = getOrderKey(order);
    if (updatingOrderIds.has(orderKey)) return;

    setOrderUpdating(orderKey, true);
    try {
      const success = await updateOrderStatus(order.id, 'Rejected', currentPin);
      if (success) {
        const updatedOrder: DbOrder = { ...order, status: 'Rejected' };
        setOrders((prev) =>
          prev.map((o) => (o.id === order.id ? updatedOrder : o))
        );
        const movedOutOfTab =
          !orderSearch.trim() && orderBucketTab !== 'all' && orderBucketTab !== 'rejected';
        showOrderToast({
          message: movedOutOfTab
            ? `Order #${order.order_code} moved to Rejected`
            : `Order #${order.order_code} marked Rejected.`,
          type: 'success',
          targetBucket: movedOutOfTab ? 'rejected' : undefined,
        });

        const rawPhone = order.customer_phone.replace(/\D/g, '');
        const targetPhone = rawPhone.length === 10 ? `91${rawPhone}` : rawPhone;
        const rejectMsg = `ORDER UPDATE: Hi ${order.customer_name}, we apologize but we cannot accept order #${order.order_code} at this moment (Kitchen busy/Out of stock). Please check our availability on Swiggy/Zomato.`;
        const url = `https://wa.me/${targetPhone}?text=${encodeURIComponent(rejectMsg)}`;
        window.open(url, '_blank', 'noopener,noreferrer');
      } else {
        showOrderToast({
          message: `Failed to reject order #${order.order_code}. Please try again.`,
          type: 'error',
        });
      }
    } catch {
      showOrderToast({
        message: `Network error rejecting order #${order.order_code}.`,
        type: 'error',
      });
    } finally {
      setOrderUpdating(orderKey, false);
    }
  };

  // Reject directly from Needs Verification (calls both payment rejection & order rejection handlers)
  const handleRejectFromVerify = async (order: DbOrder) => {
    if (!order.id) return;
    const confirmed = window.confirm(
      `Reject payment & cancel Order #${order.order_code}? Customer will be notified via WhatsApp.`
    );
    if (!confirmed) return;

    const orderKey = getOrderKey(order);
    if (updatingOrderIds.has(orderKey)) return;

    setOrderUpdating(orderKey, true);
    try {
      const payResult = await adminUpdatePaymentStatus(currentPin, order.id, 'rejected');
      if (!payResult.success) {
        showOrderToast({
          message: payResult.error || `Failed to reject payment for #${order.order_code}.`,
          type: 'error',
        });
        return;
      }

      const statusSuccess = await updateOrderStatus(order.id, 'Rejected', currentPin);
      if (!statusSuccess) {
        const partialOrder: DbOrder = { ...order, payment_status: 'rejected' };
        setOrders((prev) =>
          prev.map((o) => (o.id === order.id ? partialOrder : o))
        );
        showOrderToast({
          message: `Payment rejected for #${order.order_code}, but order status update failed.`,
          type: 'error',
        });
        return;
      }

      const updatedOrder: DbOrder = {
        ...order,
        payment_status: 'rejected',
        status: 'Rejected',
      };
      setOrders((prev) =>
        prev.map((o) => (o.id === order.id ? updatedOrder : o))
      );

      const movedOutOfTab =
        !orderSearch.trim() && orderBucketTab !== 'all' && orderBucketTab !== 'rejected';
      showOrderToast({
        message: movedOutOfTab
          ? `Order #${order.order_code} moved to Rejected`
          : `Order #${order.order_code} rejected.`,
        type: 'success',
        targetBucket: movedOutOfTab ? 'rejected' : undefined,
      });

      const rawPhone = order.customer_phone.replace(/\D/g, '');
      const targetPhone = rawPhone.length === 10 ? `91${rawPhone}` : rawPhone;
      const rejectMsg = `ORDER UPDATE: Hi ${order.customer_name}, we apologize but we cannot accept order #${order.order_code} at this moment (Kitchen busy/Out of stock). Please check our availability on Swiggy/Zomato.`;
      const url = `https://wa.me/${targetPhone}?text=${encodeURIComponent(rejectMsg)}`;
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch {
      showOrderToast({
        message: `Network error rejecting order #${order.order_code}.`,
        type: 'error',
      });
    } finally {
      setOrderUpdating(orderKey, false);
    }
  };

  // Re-open previously rejected paid order back into Active / Kitchen
  const handleReopenOrder = async (order: DbOrder) => {
    if (!order.id) return;
    const confirmed = window.confirm(
      `Re-open paid Order #${order.order_code} back to Active / Kitchen?`
    );
    if (!confirmed) return;
    await handleAcceptOrder(order);
  };

  // Complete Order & WhatsApp Customer
  const handleCompleteOrder = async (order: DbOrder) => {
    if (!order.id) return;
    const orderKey = getOrderKey(order);
    if (updatingOrderIds.has(orderKey)) return;

    setOrderUpdating(orderKey, true);
    try {
      const success = await updateOrderStatus(order.id, 'Completed', currentPin);
      if (success) {
        const updatedOrder: DbOrder = { ...order, status: 'Completed' };
        setOrders((prev) =>
          prev.map((o) => (o.id === order.id ? updatedOrder : o))
        );
        const movedOutOfTab =
          !orderSearch.trim() && orderBucketTab !== 'all' && orderBucketTab !== 'completed';
        showOrderToast({
          message: movedOutOfTab
            ? `Order #${order.order_code} moved to Completed`
            : `Order #${order.order_code} marked Fulfilled.`,
          type: 'success',
          targetBucket: movedOutOfTab ? 'completed' : undefined,
        });

        const rawPhone = order.customer_phone.replace(/\D/g, '');
        const targetPhone = rawPhone.length === 10 ? `91${rawPhone}` : rawPhone;
        const msg = `Hello ${order.customer_name}! Your order #${order.order_code} from Vaibhav Grand is ready and dispatched. Total Bill: Rs ${order.final_total}. Thank you for choosing Vaibhav Grand!`;
        const url = `https://wa.me/${targetPhone}?text=${encodeURIComponent(msg)}`;
        window.open(url, '_blank', 'noopener,noreferrer');
      } else {
        showOrderToast({
          message: `Failed to complete order #${order.order_code}. Please try again.`,
          type: 'error',
        });
      }
    } catch {
      showOrderToast({
        message: `Network error completing order #${order.order_code}.`,
        type: 'error',
      });
    } finally {
      setOrderUpdating(orderKey, false);
    }
  };

  // Payment Status Management (Confirmed / Rejected) with per-order concurrency guard
  const handlePaymentStatusUpdate = async (order: DbOrder, newPaymentStatus: 'confirmed' | 'rejected') => {
    if (!order.id) return;
    if (newPaymentStatus === 'rejected') {
      const confirmed = window.confirm(
        `Are you sure you want to mark payment for Order #${order.order_code} as rejected?`
      );
      if (!confirmed) return;
    }

    const orderKey = getOrderKey(order);
    if (updatingOrderIds.has(orderKey)) return;

    setOrderUpdating(orderKey, true);
    try {
      const result = await adminUpdatePaymentStatus(currentPin, order.id, newPaymentStatus);
      if (!result.success) {
        showOrderToast({
          message: result.error || 'Failed to update payment status',
          type: 'error',
        });
        return;
      }

      const updatedOrder: DbOrder = { ...order, payment_status: newPaymentStatus };
      setOrders((prev) =>
        prev.map((o) => (o.id === order.id ? updatedOrder : o))
      );

      if (newPaymentStatus === 'confirmed') {
        const targetBucket = getOrderBucket(updatedOrder);
        const movedOutOfTab =
          !orderSearch.trim() && orderBucketTab !== 'all' && orderBucketTab !== targetBucket;
        showOrderToast({
          message: movedOutOfTab
            ? `Order #${order.order_code} moved to Active / Kitchen`
            : `Payment confirmed for #${order.order_code}`,
          type: 'success',
          updatedOrder,
          targetBucket: movedOutOfTab ? targetBucket : undefined,
        });
      } else {
        const movedOutOfTab =
          !orderSearch.trim() && orderBucketTab !== 'all' && orderBucketTab !== 'rejected';
        showOrderToast({
          message: movedOutOfTab
            ? `Order #${order.order_code} moved to Rejected`
            : `Payment marked rejected for #${order.order_code}`,
          type: 'success',
          targetBucket: movedOutOfTab ? 'rejected' : undefined,
        });
      }
    } catch {
      showOrderToast({
        message: `Network error updating payment for #${order.order_code}.`,
        type: 'error',
      });
    } finally {
      setOrderUpdating(orderKey, false);
    }
  };

  const formatUtrTimeAgo = (dateStr?: string | null) => {
    const rel = formatRelativeAge(dateStr, nowMs);
    return rel ? `Submitted ${rel}` : '';
  };

  // Filtered Menu Items for Tab 1
  const filteredMenuItems = useMemo(() => {
    return menuItems.filter((dish) => {
      // Category filter
      if (selectedCategory !== 'All' && dish.category !== selectedCategory) {
        return false;
      }

      // Filter tab
      if (menuFilter === 'delivery' && !dish.direct_order_eligible) return false;
      if (menuFilter === 'completed' && !dish.is_completed) return false;

      // Search query
      if (!menuSearch) return true;
      const q = menuSearch.toLowerCase().trim();
      return (
        dish.name.toLowerCase().includes(q) ||
        dish.category.toLowerCase().includes(q)
      );
    });
  }, [menuItems, selectedCategory, menuFilter, menuSearch]);

  // Client-only IST date key for midnight-safe metrics (zero render-time new Date())
  const todayIstKey = useMemo(() => {
    return nowMs !== null ? getIstDateKey(nowMs) : null;
  }, [nowMs]);

  // Bucket counts & daily IST KPIs
  const orderMetrics = useMemo(() => {
    let verify = 0;
    let active = 0;
    let completed = 0;
    let rejected = 0;
    let completedToday = 0;
    let todayRevenue = 0;

    for (const o of orders) {
      const bucket = getOrderBucket(o);
      if (bucket === 'verify') verify += 1;
      else if (bucket === 'active') active += 1;
      else if (bucket === 'completed') completed += 1;
      else rejected += 1;

      const isToday =
        todayIstKey !== null && getIstDateKey(o.created_at ?? '') === todayIstKey;
      if (isToday) {
        if (bucket === 'completed') {
          completedToday += 1;
        }
        const paymentStatus = String(o.payment_status || '').trim().toLowerCase();
        const status = String(o.status || '').trim().toLowerCase();
        if (paymentStatus === 'confirmed' && status !== 'rejected' && status !== 'cancelled') {
          todayRevenue += Number(o.final_total) || 0;
        }
      }
    }

    return {
      verify,
      active,
      completed,
      rejected,
      all: orders.length,
      completedToday,
      todayRevenue,
    };
  }, [orders, todayIstKey]);

  const normalizedOrderSearch = orderSearch.trim();

  // Filtered & Deterministically Sorted Orders for Tab 3 (zero-jump created_at DESC)
  const filteredOrders = useMemo(() => {
    const rawQuery = normalizedOrderSearch.toLowerCase();
    const codeQuery = rawQuery.replace(/^#/, '');
    const phoneDigitsQuery = rawQuery.replace(/[\s\-+]/g, '').replace(/^91(?=\d{10}$)/, '');

    const list = orders.filter((o) => {
      if (rawQuery) {
        const orderCode = String(o.order_code || '').toLowerCase();
        const customerName = String(o.customer_name || '').toLowerCase();
        const cleanPhone = String(o.customer_phone || '').replace(/[\s\-+]/g, '');
        const utr = String(o.utr || '').toLowerCase();

        const matchesCode = codeQuery.length > 0 && orderCode.includes(codeQuery);
        const matchesName = customerName.includes(rawQuery);
        const matchesPhone = phoneDigitsQuery.length > 0 && cleanPhone.includes(phoneDigitsQuery);
        const matchesUtr = utr.length > 0 && utr.includes(rawQuery);

        return matchesCode || matchesName || matchesPhone || matchesUtr;
      }

      if (orderBucketTab === 'all') return true;
      return getOrderBucket(o) === orderBucketTab;
    });

    // Deterministic descending sort by created_at only (never reorder on payment/status mutation)
    return [...list].sort((a, b) => {
      const diff = getCreatedTimestamp(b) - getCreatedTimestamp(a);
      if (diff !== 0) return diff;
      return String(b.id ?? b.order_code).localeCompare(String(a.id ?? a.order_code));
    });
  }, [orders, orderBucketTab, normalizedOrderSearch]);

  // Stats
  const totalCount = menuItems.length;
  const eligibleCount = menuItems.filter((i) => i.direct_order_eligible).length;
  const completedCount = menuItems.filter((i) => i.is_completed).length;

  // -------------------------------------------------------------
  // Screen: PIN Authentication if not logged in
  // -------------------------------------------------------------
  if (!isAuthenticated) {
    return (
      <div className="min-h-screen bg-[#FDFBF7] flex items-center justify-center p-4">
        <Head>
          <title>Admin Dashboard | Vaibhav Grand</title>
          <meta name="robots" content="noindex, nofollow" />
        </Head>
        <div className="max-w-md w-full bg-white rounded-3xl shadow-xl border border-[#2E4823]/15 p-6 sm:p-8 text-center space-y-6">
          <div className="w-16 h-16 rounded-2xl bg-[#2E4823] text-amber-300 flex items-center justify-center mx-auto shadow-md">
            <Shield className="w-8 h-8" />
          </div>

          <div>
            <span className="text-xs uppercase font-bold tracking-[0.2em] text-[#D3452B]">
              Restricted Area
            </span>
            <h1 className="font-['Playfair_Display'] text-2xl sm:text-3xl font-bold text-[#2E4823] mt-1">
              Owner Admin Portal
            </h1>
            <p className="text-xs text-gray-500 mt-1.5">
              Enter the restaurant PIN to manage WhatsApp stock, flash discounts &amp; live incoming orders.
            </p>
          </div>

          {lockoutRemaining > 0 && (
            <div className="bg-red-50 border border-red-200 text-red-800 p-3.5 rounded-2xl text-xs space-y-1 text-center">
              <div className="flex items-center justify-center gap-1.5 font-bold">
                <Lock className="w-4 h-4 text-red-600" />
                <span>Brute-Force Lockout Active</span>
              </div>
              <p className="text-[11px] text-red-600">
                Too many failed attempts. Try again in{' '}
                <strong className="font-mono text-sm">
                  {Math.floor(lockoutRemaining / 60)}m {lockoutRemaining % 60}s
                </strong>
              </p>
            </div>
          )}

          <form onSubmit={handleLogin} className="space-y-4">
            <div className="relative">
              <KeyRound className="w-5 h-5 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="password"
                maxLength={8}
                disabled={lockoutRemaining > 0}
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value)}
                placeholder={lockoutRemaining > 0 ? "Login locked" : "Enter Admin PIN"}
                className="w-full pl-11 pr-4 py-3 text-center text-lg font-mono tracking-widest bg-[#F7F3EB] rounded-2xl border border-gray-300 focus:border-[#2E4823] focus:ring-1 focus:ring-[#2E4823] focus:outline-none disabled:bg-gray-100 disabled:cursor-not-allowed"
                autoFocus
              />
            </div>

            {authError && (
              <p className="text-xs text-red-600 font-semibold">{authError}</p>
            )}

            <button
              type="submit"
              disabled={isVerifyingPin || lockoutRemaining > 0}
              className="w-full py-3 px-6 rounded-2xl bg-[#2E4823] hover:bg-[#223719] disabled:bg-gray-400 text-white font-bold text-sm shadow-md transition-colors flex items-center justify-center gap-2"
            >
              {isVerifyingPin ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span>Verifying PIN...</span>
                </>
              ) : (
                <span>Unlock Dashboard</span>
              )}
            </button>
          </form>

          <div className="pt-2 border-t border-gray-100 flex items-center justify-center text-xs text-gray-500">
            <button
              type="button"
              onClick={onBackToSite}
              className="text-[#D3452B] hover:underline font-semibold"
            >
              Back to Website
            </button>
          </div>
        </div>
      </div>
    );
  }

  // -------------------------------------------------------------
  // Screen: Authenticated 3-Tab Owner Dashboard
  // -------------------------------------------------------------
  return (
    <div className="min-h-screen bg-[#FDFBF7] text-[#1C1C1C] w-full max-w-full overflow-x-hidden">
      <Head>
        <title>
          {newOrderAlertCount > 0
            ? `(${newOrderAlertCount}) New order - Vaibhav Grand`
            : 'Admin Dashboard | Vaibhav Grand'}
        </title>
        <meta name="robots" content="noindex, nofollow" />
      </Head>
      {/* Top Admin Navbar */}
      <header className="sticky top-0 z-40 bg-[#2E4823] text-white shadow-md border-b border-white/10 w-full max-w-full overflow-x-hidden">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-3.5 flex flex-col sm:flex-row items-center justify-between gap-3 w-full max-w-full">
          <div className="flex items-center gap-3 w-full sm:w-auto justify-between sm:justify-start">
            <div className="flex items-center gap-2.5">
              <img
                src="/assets/images/vaibhav-grand-logo-red.png"
                alt="Vaibhav Grand Logo"
                width={1766}
                height={866}
                className="h-9 w-auto object-contain shrink-0"
              />
              <div>
                <h1 className="font-['Playfair_Display'] text-lg font-bold text-white tracking-tight">
                  Vaibhav Grand • Owner Admin
                </h1>
                <p className="text-[11px] text-white/70">
                  Supabase Live Sync (menu_items, store_offers, orders)
                </p>
              </div>
            </div>

            {/* Back to site / Sound / Logout */}
            <div className="flex items-center gap-2 sm:hidden">
              <button
                type="button"
                onClick={handleToggleSound}
                className="text-xs bg-white/10 text-white px-2.5 py-1.5 rounded-lg"
              >
                {soundEnabled ? 'Sound: On' : 'Sound: Off'}
              </button>
              <button
                type="button"
                onClick={onBackToSite}
                className="text-xs bg-white/10 px-2.5 py-1.5 rounded-lg text-white"
              >
                Website
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="text-xs bg-red-500/20 text-red-200 px-2.5 py-1.5 rounded-lg"
              >
                Lock
              </button>
            </div>
          </div>

          {/* 3 Tabs Navigation */}
          <div className="flex items-center gap-1.5 bg-black/20 p-1 rounded-2xl w-full sm:w-auto overflow-x-auto">
            <button
              type="button"
              onClick={() => setActiveTab('menu')}
              className={`flex-1 sm:flex-none px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all whitespace-nowrap flex items-center justify-center gap-1.5 ${
                activeTab === 'menu'
                  ? 'bg-white text-[#2E4823] shadow-sm'
                  : 'text-white/80 hover:text-white'
              }`}
            >
              <span>Stock &amp; Delivery</span>
              <span className="text-[10px] bg-[#2E4823]/20 text-[#2E4823] px-1.5 py-0.2 rounded-full">
                {totalCount}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('offers')}
              className={`flex-1 sm:flex-none px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all whitespace-nowrap flex items-center justify-center gap-1.5 ${
                activeTab === 'offers'
                  ? 'bg-white text-[#2E4823] shadow-sm'
                  : 'text-white/80 hover:text-white'
              }`}
            >
              <span>Flash Offers</span>
              {offer?.is_active && (
                <span className="w-2 h-2 rounded-full bg-amber-400 animate-ping" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('orders')}
              className={`flex-1 sm:flex-none px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all whitespace-nowrap flex items-center justify-center gap-1.5 ${
                activeTab === 'orders'
                  ? 'bg-white text-[#2E4823] shadow-sm'
                  : 'text-white/80 hover:text-white'
              }`}
            >
              <span>Orders</span>
              <span className="text-[10px] bg-[#D3452B] text-white px-1.5 py-0.2 rounded-full font-mono">
                {orders.length}
              </span>
            </button>
          </div>

          {/* Desktop Actions */}
          <div className="hidden sm:flex items-center gap-3">
            <button
              type="button"
              onClick={handleToggleSound}
              className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold text-white transition-colors"
            >
              {soundEnabled ? 'Sound alerts: On' : 'Enable sound alerts'}
            </button>
            <button
              type="button"
              onClick={onBackToSite}
              className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold text-white transition-colors"
            >
              Back to Website
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="p-1.5 rounded-xl bg-white/10 hover:bg-red-500/20 text-white/80 hover:text-red-200 transition-colors"
              title="Lock Admin"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Floating Status Toast */}
      {menuUpdateToast && (
        <div
          className={`fixed top-20 right-4 z-50 px-4 py-2.5 rounded-2xl shadow-xl border text-xs font-semibold flex items-center gap-2 ${
            menuToastIsError
              ? 'bg-[#D3452B] text-white border-red-300/40'
              : 'bg-[#2E4823] text-white border-white/20'
          }`}
        >
          {menuToastIsError ? (
            <AlertTriangle className="w-4 h-4 text-amber-200 shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-amber-300 shrink-0" />
          )}
          <span>{menuUpdateToast}</span>
        </div>
      )}

      {/* Main Content Area */}
      <main className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-8 w-full max-w-full overflow-x-hidden">
        {/* ============================================================= */}
        {/* TAB 1: MENU STOCK & DELIVERY ELIGIBILITY                     */}
        {/* ============================================================= */}
        {activeTab === 'menu' && (
          <div className="space-y-6">
            {/* Header + Stats Banner */}
            <div className="bg-[#F7F3EB] rounded-3xl p-4 sm:p-6 border border-[#2E4823]/15 shadow-xs flex flex-col md:flex-row items-start md:items-center justify-between gap-4 w-full max-w-full">
              <div>
                <h2 className="font-['Playfair_Display'] text-2xl font-bold text-[#2E4823]">
                  Menu Stock &amp; 5 km Delivery Eligibility
                </h2>
                <p className="text-xs sm:text-sm text-gray-600 mt-1">
                  Control which dishes appear with &quot;+ Add&quot; for direct ordering, and mark items Completed when sold out.
                </p>
              </div>

              {/* Menu CRUD & Morning Reset Actions */}
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 w-full md:w-auto">
                <button
                  type="button"
                  onClick={handleOpenAddModal}
                  className="py-2.5 px-5 rounded-2xl bg-[#D3452B] hover:bg-[#B3351E] text-white font-bold text-xs sm:text-sm shadow-md flex items-center justify-center gap-2 transition-transform transform active:scale-95 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>+ Add Item</span>
                </button>

                <button
                  type="button"
                  onClick={handleMorningReset}
                  disabled={isResettingMorning}
                  className="py-2.5 px-5 rounded-2xl bg-[#2E4823] hover:bg-[#223719] disabled:bg-gray-400 text-white font-bold text-xs sm:text-sm shadow-md flex items-center justify-center gap-2 transition-transform transform active:scale-95"
                >
                  <RotateCcw className={`w-4 h-4 ${isResettingMorning ? 'animate-spin' : ''}`} />
                  <span>Morning Reset: Mark All Available</span>
                </button>
              </div>
            </div>

            {/* Active Menu vs Deleted Sub-Tabs */}
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="inline-flex items-center gap-1.5 bg-[#F7F3EB] p-1.5 rounded-2xl border border-[#2E4823]/10">
                <button
                  type="button"
                  onClick={() => setMenuSubTab('active')}
                  className={`px-4 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                    menuSubTab === 'active'
                      ? 'bg-[#2E4823] text-white shadow-xs'
                      : 'text-gray-700 hover:text-[#2E4823]'
                  }`}
                >
                  <span>Active Menu</span>
                  <span
                    className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono ${
                      menuSubTab === 'active'
                        ? 'bg-white/20 text-white'
                        : 'bg-[#2E4823]/10 text-[#2E4823]'
                    }`}
                  >
                    {totalCount}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenuSubTab('deleted');
                    loadDeletedMenu();
                  }}
                  className={`px-4 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                    menuSubTab === 'deleted'
                      ? 'bg-[#D3452B] text-white shadow-xs'
                      : 'text-gray-700 hover:text-[#D3452B]'
                  }`}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Deleted</span>
                  <span
                    className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono ${
                      menuSubTab === 'deleted'
                        ? 'bg-white/20 text-white'
                        : 'bg-red-100 text-[#D3452B]'
                    }`}
                  >
                    {deletedMenuItems.length}
                  </span>
                </button>
              </div>
            </div>

            {menuSubTab === 'active' ? (
              <>

            {/* Quick Stat Badges */}
            <div className="grid grid-cols-3 gap-3 sm:gap-4">
              <div className="bg-white p-4 rounded-2xl border border-gray-200 shadow-2xs text-center">
                <span className="text-[11px] uppercase tracking-wider text-gray-500 font-bold block">
                  Total Dishes
                </span>
                <span className="font-['Playfair_Display'] text-2xl font-bold text-[#2E4823]">
                  {totalCount}
                </span>
              </div>
              <div className="bg-white p-4 rounded-2xl border border-green-200 shadow-2xs text-center">
                <span className="text-[11px] uppercase tracking-wider text-green-700 font-bold block">
                  Delivery Eligible
                </span>
                <span className="font-['Playfair_Display'] text-2xl font-bold text-green-700">
                  {eligibleCount}
                </span>
              </div>
              <div className="bg-white p-4 rounded-2xl border border-red-200 shadow-2xs text-center">
                <span className="text-[11px] uppercase tracking-wider text-red-700 font-bold block">
                  Completed / Out
                </span>
                <span className="font-['Playfair_Display'] text-2xl font-bold text-red-600">
                  {completedCount}
                </span>
              </div>
            </div>

            {/* Search and Filters Bar */}
            <div className="bg-white p-3 sm:p-4 rounded-2xl border border-gray-200 shadow-2xs flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 w-full max-w-full">
              {/* Search input */}
              <div className="relative w-full sm:w-80 min-w-0">
                <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={menuSearch}
                  onChange={(e) => setMenuSearch(e.target.value)}
                  placeholder="Search dish or category..."
                  className="w-full pl-9 pr-3 py-2 text-xs sm:text-sm bg-[#F7F3EB] rounded-xl border border-gray-200 focus:outline-none focus:border-[#2E4823]"
                />
              </div>

              {/* Segmented Filter */}
              <div className="flex items-center gap-1.5 bg-[#F7F3EB] p-1 rounded-xl w-full sm:w-auto overflow-x-auto no-scrollbar">
                <button
                  type="button"
                  onClick={() => setMenuFilter('all')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                    menuFilter === 'all'
                      ? 'bg-[#2E4823] text-white shadow-2xs'
                      : 'text-gray-600 hover:text-[#2E4823]'
                  }`}
                >
                  All ({totalCount})
                </button>
                <button
                  type="button"
                  onClick={() => setMenuFilter('delivery')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                    menuFilter === 'delivery'
                      ? 'bg-green-700 text-white shadow-2xs'
                      : 'text-gray-600 hover:text-green-700'
                  }`}
                >
                  Delivery Eligible ({eligibleCount})
                </button>
                <button
                  type="button"
                  onClick={() => setMenuFilter('completed')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                    menuFilter === 'completed'
                      ? 'bg-red-700 text-white shadow-2xs'
                      : 'text-gray-600 hover:text-red-700'
                  }`}
                >
                  Completed ({completedCount})
                </button>
              </div>
            </div>

            {/* Scrollable Category Bar */}
            <div className="flex items-center gap-2 overflow-x-auto whitespace-nowrap pb-2 max-w-full no-scrollbar">
              {uniqueCategories.map((category) => {
                const isSelected = selectedCategory === category;
                return (
                  <button
                    key={category}
                    type="button"
                    onClick={() => setSelectedCategory(category)}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-all shrink-0 cursor-pointer ${
                      isSelected
                        ? 'bg-[#2E4823] text-white shadow-xs'
                        : 'bg-white text-gray-700 hover:bg-[#F7F3EB] border border-gray-200'
                    }`}
                  >
                    {category}
                  </button>
                );
              })}
            </div>

            {/* Dishes Table */}
            <div className="bg-white rounded-3xl border border-gray-200 shadow-2xs overflow-hidden w-full max-w-full">
              <div className="overflow-x-auto w-full max-w-full">
                <table className="w-full text-left border-collapse text-xs sm:text-sm min-w-full">
                  <thead>
                    <tr className="bg-[#F7F3EB] border-b border-[#2E4823]/10 text-gray-700 font-bold uppercase text-[11px] tracking-wider">
                      <th className="py-3.5 px-4 sm:px-6">Dish Details</th>
                      <th className="py-3.5 px-3">Category</th>
                      <th className="py-3.5 px-3">Price</th>
                      <th className="py-3.5 px-4 text-center">
                        5 km Delivery Eligible
                      </th>
                      <th className="py-3.5 px-4 text-center">
                        Stock Status
                      </th>
                      <th className="py-3.5 px-4 text-right">
                        Actions
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {filteredMenuItems.map((dish) => (
                      <tr
                        key={dish.id}
                        className={`hover:bg-[#FDFBF7] transition-colors ${
                          dish.is_completed ? 'bg-red-50/30' : ''
                        }`}
                      >
                        {/* Dish Details */}
                        <td className="py-3.5 px-4 sm:px-6">
                          <div className="flex items-center gap-2">
                            <span
                              className={`w-3 h-3 rounded-xs border flex items-center justify-center shrink-0 ${
                                dish.is_veg ? 'border-green-600' : 'border-[#D3452B]'
                              }`}
                            >
                              <span
                                className={`w-1.5 h-1.5 rounded-full ${
                                  dish.is_veg ? 'bg-green-600' : 'bg-[#D3452B]'
                                }`}
                              />
                            </span>
                            <div>
                              <span className="font-bold text-[#1C1C1C] block">
                                {dish.name}
                              </span>
                              {dish.portionNote && (
                                <span className="text-[11px] text-gray-500">
                                  {dish.portionNote}
                                </span>
                              )}
                            </div>
                          </div>
                        </td>

                        {/* Category */}
                        <td className="py-3.5 px-3 whitespace-nowrap">
                          <span className="text-[11px] bg-[#2E4823]/10 text-[#2E4823] px-2 py-0.5 rounded-full font-medium uppercase">
                            {dish.category}
                          </span>
                        </td>

                        {/* Price & Live Price Editing */}
                        <td className="py-3.5 px-3 whitespace-nowrap">
                          {editingDishId === dish.id ? (
                            <div className="flex flex-col gap-1.5 p-2 bg-amber-50/90 rounded-xl border border-amber-300 shadow-sm min-w-[150px]">
                              <div className="flex items-center gap-1.5">
                                <span className="text-[10px] font-bold text-gray-500 w-11">Direct:</span>
                                <div className="relative flex-1">
                                  <span className="absolute left-1.5 top-1/2 -translate-y-1/2 text-xs font-bold text-[#D3452B]">₹</span>
                                  <input
                                    type="number"
                                    value={editPrice}
                                    onChange={(e) => setEditPrice(e.target.value)}
                                    className="w-full pl-4 pr-1 py-1 text-xs font-bold bg-white rounded border border-gray-300 focus:outline-none focus:border-[#2E4823]"
                                    min={1}
                                    max={10000}
                                    autoFocus
                                  />
                                </div>
                              </div>
                              <div className="flex items-center gap-1.5">
                                <span className="text-[10px] font-bold text-gray-500 w-11">Swiggy:</span>
                                <div className="relative flex-1">
                                  <span className="absolute left-1.5 top-1/2 -translate-y-1/2 text-xs font-medium text-gray-500">₹</span>
                                  <input
                                    type="number"
                                    value={editAggregatorPrice}
                                    onChange={(e) => setEditAggregatorPrice(e.target.value)}
                                    className="w-full pl-4 pr-1 py-1 text-xs text-gray-700 bg-white rounded border border-gray-300 focus:outline-none focus:border-[#2E4823]"
                                    min={Number(editPrice) || 1}
                                    max={15000}
                                  />
                                </div>
                              </div>
                              <div className="flex items-center justify-end gap-1.5 pt-1">
                                <button
                                  type="button"
                                  onClick={() => handleSavePrice(dish)}
                                  disabled={isSavingPrice}
                                  className="px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold flex items-center gap-0.5 shadow-2xs disabled:opacity-50"
                                  title="Save Price"
                                >
                                  <Check className="w-3 h-3" />
                                  <span>{isSavingPrice ? '...' : 'Save'}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={handleCancelEditPrice}
                                  disabled={isSavingPrice}
                                  className="px-2 py-0.5 rounded bg-gray-200 hover:bg-gray-300 text-gray-700 text-[11px] font-medium"
                                  title="Cancel"
                                >
                                  Cancel
                                </button>
                              </div>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleStartEditPrice(dish)}
                              className="text-left group p-1 -m-1 rounded-lg hover:bg-amber-100/60 transition-colors cursor-pointer block"
                              title="Click to edit Direct & Swiggy prices"
                            >
                              <div className="flex items-center gap-1 font-bold text-[#D3452B]">
                                <span>₹{dish.price}</span>
                                <span className="text-[10px] text-gray-400 group-hover:text-[#2E4823] transition-colors font-medium">Edit</span>
                              </div>
                              {dish.aggregator_price ? (
                                <div className="text-[10px] text-gray-400 line-through">
                                  ₹{dish.aggregator_price} (Swiggy)
                                </div>
                              ) : (
                                <div className="text-[10px] text-gray-400">
                                  No app price set
                                </div>
                              )}
                            </button>
                          )}
                        </td>

                        {/* Switch 1: Delivery Eligible */}
                        <td className="py-3.5 px-4 text-center whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleToggleEligibility(dish)}
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all shadow-2xs ${
                              dish.direct_order_eligible
                                ? 'bg-green-600 text-white hover:bg-green-700'
                                : 'bg-gray-200 text-gray-600 hover:bg-gray-300'
                            }`}
                          >
                            {dish.direct_order_eligible ? (
                              <>
                                <Check className="w-3.5 h-3.5" />
                                <span>Eligible: ON</span>
                              </>
                            ) : (
                              <span>Dine-In: OFF</span>
                            )}
                          </button>
                        </td>

                        {/* Switch 2: Stock Status (Available / Completed) */}
                        <td className="py-3.5 px-4 text-center whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleToggleCompleted(dish)}
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all shadow-2xs ${
                              dish.is_completed
                                ? 'bg-[#D3452B] text-white hover:bg-[#B3351E]'
                                : 'bg-[#2E4823] text-white hover:bg-[#223719]'
                            }`}
                          >
                            {dish.is_completed ? (
                              <>
                                <XCircle className="w-3.5 h-3.5" />
                                <span>Completed (Out)</span>
                              </>
                            ) : (
                              <>
                                <CheckCircle2 className="w-3.5 h-3.5 text-amber-300" />
                                <span>Available</span>
                              </>
                            )}
                          </button>
                        </td>

                        {/* Actions: Edit Details / Soft-Delete */}
                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleOpenEditDetailsModal(dish)}
                              className="px-2.5 py-1.5 rounded-lg bg-[#F7F3EB] hover:bg-amber-100 text-[#2E4823] border border-[#2E4823]/20 text-xs font-bold inline-flex items-center gap-1 transition-colors cursor-pointer"
                              title="Edit name, category, or Veg/Non-Veg"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                              <span>Edit</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleOpenDeleteConfirm(dish)}
                              className="px-2.5 py-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-[#D3452B] border border-red-200 text-xs font-bold inline-flex items-center gap-1 transition-colors cursor-pointer"
                              title="Delete item from live menu"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Delete</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
              </>
            ) : (
              /* Deleted Items Sub-Tab */
              <div className="bg-white rounded-3xl border border-gray-200 shadow-2xs overflow-hidden w-full max-w-full">
                <div className="px-4 sm:px-6 py-4 bg-[#F7F3EB] border-b border-[#2E4823]/10 flex items-center justify-between gap-3">
                  <div>
                    <h3 className="font-['Playfair_Display'] text-base sm:text-lg font-bold text-[#1C1C1C]">
                      Deleted Menu Items
                    </h3>
                    <p className="text-xs text-gray-600">
                      Hidden from customer menu &amp; ordering. Restore any item with one click — original pricing stays intact.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={loadDeletedMenu}
                    disabled={deletedMenuLoading}
                    className="px-3 py-1.5 rounded-xl bg-white hover:bg-gray-50 border border-gray-200 text-xs font-bold text-[#2E4823] flex items-center gap-1.5 disabled:opacity-50 shrink-0 cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${deletedMenuLoading ? 'animate-spin' : ''}`} />
                    <span>Refresh</span>
                  </button>
                </div>

                {deletedMenuLoading && deletedMenuItems.length === 0 ? (
                  <div className="py-12 text-center text-xs sm:text-sm text-gray-500">
                    Loading deleted items...
                  </div>
                ) : deletedMenuItems.length === 0 ? (
                  <div className="py-12 text-center text-sm font-medium text-gray-500">
                    No deleted items.
                  </div>
                ) : (
                  <div className="overflow-x-auto w-full max-w-full">
                    <table className="w-full text-left border-collapse text-xs sm:text-sm min-w-full">
                      <thead>
                        <tr className="bg-[#FDFBF7] border-b border-gray-200 text-gray-600 font-bold uppercase text-[11px] tracking-wider">
                          <th className="py-3 px-4 sm:px-6">Dish</th>
                          <th className="py-3 px-3">Category</th>
                          <th className="py-3 px-3">Price</th>
                          <th className="py-3 px-3">Deleted At (IST)</th>
                          <th className="py-3 px-4 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {deletedMenuItems.map((dish) => {
                          const itemKey = getMenuCrudItemKey(dish);
                          const isRestoring = restoringItemKeys.has(itemKey);
                          const catLabel = categoryLabelMap.get(dish.category) || dish.category;

                          return (
                            <tr key={dish.id} className="hover:bg-[#FDFBF7] transition-colors">
                              <td className="py-3.5 px-4 sm:px-6">
                                <div className="flex items-center gap-2">
                                  <span
                                    className={`w-3 h-3 rounded-xs border flex items-center justify-center shrink-0 ${
                                      dish.is_veg ? 'border-green-600' : 'border-[#D3452B]'
                                    }`}
                                  >
                                    <span
                                      className={`w-1.5 h-1.5 rounded-full ${
                                        dish.is_veg ? 'bg-green-600' : 'bg-[#D3452B]'
                                      }`}
                                    />
                                  </span>
                                  <div>
                                    <span className="font-bold text-[#1C1C1C] block">
                                      {dish.name}
                                    </span>
                                    {dish.item_id && (
                                      <span className="text-[10px] font-mono text-gray-400">
                                        {dish.item_id}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </td>
                              <td className="py-3.5 px-3 whitespace-nowrap">
                                <span className="text-[11px] bg-gray-100 text-gray-700 px-2 py-0.5 rounded-full font-medium">
                                  {catLabel}
                                </span>
                              </td>
                              <td className="py-3.5 px-3 whitespace-nowrap font-bold text-[#1C1C1C]">
                                ₹{dish.price}
                              </td>
                              <td className="py-3.5 px-3 whitespace-nowrap text-xs text-gray-600">
                                {formatIstDateTime(dish.deleted_at) || '—'}
                              </td>
                              <td className="py-3.5 px-4 text-right whitespace-nowrap">
                                <button
                                  type="button"
                                  disabled={isRestoring}
                                  onClick={() => handleRestoreDish(dish)}
                                  className="px-3 py-1.5 rounded-xl bg-[#2E4823] hover:bg-[#223719] disabled:bg-gray-300 disabled:text-gray-500 text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                                >
                                  <RotateCcw className={`w-3.5 h-3.5 ${isRestoring ? 'animate-spin' : ''}`} />
                                  <span>{isRestoring ? 'Restoring...' : 'Restore'}</span>
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* ============================================================= */}
        {/* TAB 2: FLASH OFFERS & TIMER                                  */}
        {/* ============================================================= */}
        {activeTab === 'offers' && offer && (
          <div className="max-w-3xl mx-auto space-y-6">
            <div className="bg-[#F7F3EB] rounded-3xl p-6 border border-[#2E4823]/15 shadow-xs">
              <div className="flex items-center gap-3">
                <span className="w-10 h-10 rounded-2xl bg-[#D3452B] text-white flex items-center justify-center">
                  <Flame className="w-5 h-5 text-amber-200" />
                </span>
                <div>
                  <h2 className="font-['Playfair_Display'] text-2xl font-bold text-[#2E4823]">
                    Time-Limited Flash Offers &amp; Countdown
                  </h2>
                  <p className="text-xs text-gray-600">
                    Row id = 1 in store_offers table. Powers the sticky countdown banner and automatic checkout discounts.
                  </p>
                </div>
              </div>
            </div>

            <form onSubmit={handleSaveOffer} className="bg-white p-6 sm:p-8 rounded-3xl border border-gray-200 shadow-2xs space-y-6">
              {offerSuccessToast && (
                <div className="p-4 rounded-2xl bg-green-50 border border-green-200 text-green-800 text-xs sm:text-sm font-semibold flex items-center gap-2">
                  <CheckCircle2 className="w-5 h-5 text-green-600 shrink-0" />
                  <span>{offerSuccessToast}</span>
                </div>
              )}

              {/* Active Toggle Switch */}
              <div className="flex items-center justify-between p-4 rounded-2xl bg-[#F7F3EB] border border-[#2E4823]/10">
                <div>
                  <span className="font-bold text-sm text-[#2E4823] block">
                    Flash Banner Active Status
                  </span>
                  <span className="text-xs text-gray-500">
                    When active and before expiry, the banner displays with a live countdown.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setOffer({ ...offer, is_active: !offer.is_active })}
                  className={`w-14 h-8 rounded-full transition-colors p-1 flex items-center ${
                    offer.is_active ? 'bg-[#2E4823] justify-end' : 'bg-gray-300 justify-start'
                  }`}
                >
                  <span className="w-6 h-6 rounded-full bg-white shadow-md" />
                </button>
              </div>

              {/* Banner Text */}
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-gray-700 mb-1.5">
                  Top Banner Headline
                </label>
                <input
                  type="text"
                  required
                  value={offer.banner_text}
                  onChange={(e) => setOffer({ ...offer, banner_text: e.target.value })}
                  className="w-full px-4 py-2.5 text-xs sm:text-sm bg-[#F7F3EB] rounded-xl border border-gray-300 focus:border-[#2E4823] focus:outline-none"
                />
              </div>

              {/* Discount Percent & Min Order */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-gray-700 mb-1.5">
                    Discount Percent (%)
                  </label>
                  <div className="relative">
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={offer.discount_percent}
                      onChange={(e) => setOffer({ ...offer, discount_percent: Number(e.target.value) })}
                      className="w-full px-4 py-2.5 text-xs sm:text-sm bg-[#F7F3EB] rounded-xl border border-gray-300 focus:border-[#2E4823] focus:outline-none"
                    />
                    <span className="absolute right-4 top-1/2 -translate-y-1/2 font-bold text-gray-400 text-xs">
                      %
                    </span>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-gray-700 mb-1.5">
                    Min Order for Discount (₹)
                  </label>
                  <div className="relative">
                    <span className="absolute left-4 top-1/2 -translate-y-1/2 font-bold text-gray-400 text-xs">
                      ₹
                    </span>
                    <input
                      type="number"
                      min={0}
                      value={offer.min_order_amount}
                      onChange={(e) => setOffer({ ...offer, min_order_amount: Number(e.target.value) })}
                      className="w-full pl-8 pr-4 py-2.5 text-xs sm:text-sm bg-[#F7F3EB] rounded-xl border border-gray-300 focus:border-[#2E4823] focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              {/* Free Item Name & Min Threshold */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-gray-700 mb-1.5">
                    Free Item Name (₹0 at Checkout)
                  </label>
                  <input
                    type="text"
                    value={offer.free_item_name}
                    onChange={(e) => setOffer({ ...offer, free_item_name: e.target.value })}
                    className="w-full px-4 py-2.5 text-xs sm:text-sm bg-[#F7F3EB] rounded-xl border border-gray-300 focus:border-[#2E4823] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-gray-700 mb-1.5">
                    Min Order for Free Item (₹)
                  </label>
                  <div className="relative">
                    <span className="absolute left-4 top-1/2 -translate-y-1/2 font-bold text-gray-400 text-xs">
                      ₹
                    </span>
                    <input
                      type="number"
                      min={0}
                      value={offer.free_item_min_amount}
                      onChange={(e) => setOffer({ ...offer, free_item_min_amount: Number(e.target.value) })}
                      className="w-full pl-8 pr-4 py-2.5 text-xs sm:text-sm bg-[#F7F3EB] rounded-xl border border-gray-300 focus:border-[#2E4823] focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              {/* Coupon Code & Coupon Flat Discount */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-gray-700 mb-1.5">
                    Coupon Code
                  </label>
                  <input
                    type="text"
                    value={offer.coupon_code}
                    onChange={(e) => setOffer({ ...offer, coupon_code: e.target.value.toUpperCase() })}
                    className="w-full px-4 py-2.5 text-xs sm:text-sm bg-[#F7F3EB] rounded-xl border border-gray-300 focus:border-[#2E4823] focus:outline-none font-mono uppercase"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-gray-700 mb-1.5">
                    Coupon Flat Discount (₹)
                  </label>
                  <div className="relative">
                    <span className="absolute left-4 top-1/2 -translate-y-1/2 font-bold text-gray-400 text-xs">
                      ₹
                    </span>
                    <input
                      type="number"
                      min={0}
                      value={offer.coupon_flat_discount}
                      onChange={(e) => setOffer({ ...offer, coupon_flat_discount: Number(e.target.value) })}
                      className="w-full pl-8 pr-4 py-2.5 text-xs sm:text-sm bg-[#F7F3EB] rounded-xl border border-gray-300 focus:border-[#2E4823] focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              {/* Expiry Timer Section */}
              <div className="p-4 rounded-2xl bg-[#F7F3EB] border border-[#2E4823]/15 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <span className="text-xs font-bold uppercase tracking-wider text-[#2E4823] block">
                      Offer Expiry Time (Countdown Target)
                    </span>
                    <span className="text-xs text-gray-500">
                      Currently set to: {new Date(offer.expires_at).toLocaleString()}
                    </span>
                  </div>
                  <Clock className="w-5 h-5 text-amber-600" />
                </div>

                {/* Quick Add Buttons */}
                <div className="flex flex-wrap gap-2 pt-1">
                  <span className="text-xs font-bold text-gray-500 self-center">Quick Set:</span>
                  <button
                    type="button"
                    onClick={() => extendOfferHours(1)}
                    className="px-3 py-1 bg-white hover:bg-[#2E4823] hover:text-white rounded-lg text-xs font-semibold border border-gray-300 transition-colors"
                  >
                    +1 Hour
                  </button>
                  <button
                    type="button"
                    onClick={() => extendOfferHours(6)}
                    className="px-3 py-1 bg-white hover:bg-[#2E4823] hover:text-white rounded-lg text-xs font-semibold border border-gray-300 transition-colors"
                  >
                    +6 Hours
                  </button>
                  <button
                    type="button"
                    onClick={() => extendOfferHours(12)}
                    className="px-3 py-1 bg-white hover:bg-[#2E4823] hover:text-white rounded-lg text-xs font-semibold border border-gray-300 transition-colors"
                  >
                    +12 Hours
                  </button>
                  <button
                    type="button"
                    onClick={() => extendOfferHours(24)}
                    className="px-3 py-1 bg-white hover:bg-[#2E4823] hover:text-white rounded-lg text-xs font-semibold border border-gray-300 transition-colors"
                  >
                    +24 Hours
                  </button>
                </div>
              </div>

              {/* Submit button for Offers */}
              <button
                type="submit"
                disabled={offerSaving}
                className="w-full py-3.5 px-6 rounded-2xl bg-[#2E4823] hover:bg-[#223719] disabled:bg-gray-400 text-white font-bold text-sm sm:text-base shadow-md flex items-center justify-center gap-2 transition-transform transform active:scale-98"
              >
                <Save className="w-4 h-4" />
                <span>{offerSaving ? 'Saving Changes...' : 'Save Offer Settings to Supabase'}</span>
              </button>
            </form>

            {/* Dedicated Secure Admin PIN Card */}
            <div className="bg-white rounded-3xl p-6 sm:p-8 border border-amber-500/20 shadow-xs space-y-4">
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-xl bg-amber-500/10 text-amber-700">
                  <Shield className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-['Playfair_Display'] text-lg font-bold text-[#2E4823]">
                    Admin Security Passcode (Private)
                  </h3>
                  <p className="text-xs text-gray-500">
                    Stored in a server-side protected table (<code className="font-mono bg-gray-100 px-1 py-0.5 rounded text-[#2E4823]">admin_secrets</code>) hidden from public browsers.
                  </p>
                </div>
              </div>

              <form onSubmit={handleChangePin} className="flex flex-col sm:flex-row items-stretch sm:items-end gap-3 pt-2">
                <div className="flex-1">
                  <label className="block text-xs font-bold uppercase tracking-wider text-gray-700 mb-1.5">
                    New Admin PIN (Min 4 digits)
                  </label>
                  <input
                    type="password"
                    maxLength={12}
                    value={newPinInput}
                    onChange={(e) => setNewPinInput(e.target.value)}
                    placeholder="Enter new secret PIN"
                    className="w-full px-4 py-2.5 text-xs sm:text-sm bg-[#F7F3EB] rounded-xl border border-gray-300 focus:border-[#2E4823] focus:outline-none font-mono"
                  />
                </div>
                <button
                  type="submit"
                  disabled={pinChangeLoading || !newPinInput.trim()}
                  className="py-2.5 px-5 rounded-xl bg-[#2E4823] hover:bg-[#223719] disabled:bg-gray-300 text-white font-bold text-xs sm:text-sm transition-colors flex items-center justify-center gap-2 whitespace-nowrap"
                >
                  <KeyRound className="w-4 h-4" />
                  <span>{pinChangeLoading ? 'Updating PIN...' : 'Change Passcode'}</span>
                </button>
              </form>

              {pinChangeMessage && (
                <div className={`p-3 rounded-xl text-xs font-semibold flex items-center gap-2 ${
                  pinChangeMessage.isError ? 'bg-red-50 text-red-700 border border-red-200' : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                }`}>
                  {pinChangeMessage.isError ? <AlertTriangle className="w-4 h-4 shrink-0" /> : <CheckCircle2 className="w-4 h-4 shrink-0" />}
                  <span>{pinChangeMessage.text}</span>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ============================================================= */}
        {/* TAB 3: INCOMING ORDERS                                       */}
        {/* ============================================================= */}
        {activeTab === 'orders' && (
          <div className="space-y-5">
            {/* Header + Paper Width Selector + Refresh */}
            <div className="bg-[#F7F3EB] rounded-3xl p-4 sm:p-6 border border-[#2E4823]/15 shadow-xs flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
              <div>
                <h2 className="font-['Playfair_Display'] text-2xl font-bold text-[#2E4823]">
                  Incoming Orders &amp; Kitchen Operations
                </h2>
                <p className="text-xs sm:text-sm text-gray-600 mt-1">
                  Orders submitted through checkout are logged in Supabase first, synced every 27s.
                </p>
                <p className="text-[11px] text-amber-900/80 bg-amber-50 border border-amber-200/60 rounded-lg px-2.5 py-1 mt-2 inline-block">
                  Note: Background browser tabs may be throttled by operating systems. Direct WhatsApp notifications remain your primary real-time order alert.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 w-full md:w-auto justify-start md:justify-end">
                {/* Thermal Paper Width Selector */}
                <div
                  className="flex items-center gap-1 bg-white border border-gray-300 rounded-xl p-1 shadow-2xs"
                  title="Thermal receipt paper width"
                >
                  <Printer className="w-3.5 h-3.5 text-gray-500 ml-1.5" />
                  <button
                    type="button"
                    onClick={() => handlePaperWidthChange('80mm')}
                    className={`px-2 py-1 rounded-lg text-[11px] font-bold transition-colors ${
                      paperWidth === '80mm'
                        ? 'bg-[#2E4823] text-white'
                        : 'text-gray-600 hover:bg-gray-100'
                    }`}
                  >
                    80mm
                  </button>
                  <button
                    type="button"
                    onClick={() => handlePaperWidthChange('58mm')}
                    className={`px-2 py-1 rounded-lg text-[11px] font-bold transition-colors ${
                      paperWidth === '58mm'
                        ? 'bg-[#2E4823] text-white'
                        : 'text-gray-600 hover:bg-gray-100'
                    }`}
                  >
                    58mm
                  </button>
                </div>

                <button
                  type="button"
                  onClick={loadOrders}
                  disabled={ordersLoading}
                  className="py-2 px-4 rounded-xl bg-white hover:bg-gray-100 border border-gray-300 text-gray-800 text-xs font-bold flex items-center gap-1.5 shadow-2xs disabled:opacity-60"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${ordersLoading ? 'animate-spin' : ''}`} />
                  <span>Refresh Orders</span>
                </button>
              </div>
            </div>

            {/* Top Operations Summary Bar (IST-Safe) */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
              <button
                type="button"
                onClick={() => setOrderBucketTab('verify')}
                className={`text-left p-4 rounded-2xl border shadow-2xs transition-colors ${
                  orderMetrics.verify > 0
                    ? 'bg-amber-50/80 border-amber-300 hover:border-amber-400'
                    : 'bg-white border-gray-200 hover:border-gray-300'
                }`}
              >
                <span
                  className={`text-[11px] uppercase tracking-wider font-bold block ${
                    orderMetrics.verify > 0 ? 'text-amber-800' : 'text-gray-500'
                  }`}
                >
                  Needs UPI Check
                </span>
                <span
                  className={`font-['Playfair_Display'] text-2xl sm:text-3xl font-bold mt-1 block ${
                    orderMetrics.verify > 0 ? 'text-amber-700' : 'text-gray-700'
                  }`}
                >
                  {orderMetrics.verify}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setOrderBucketTab('active')}
                className="text-left p-4 rounded-2xl border border-emerald-200 bg-white hover:border-emerald-300 shadow-2xs transition-colors"
              >
                <span className="text-[11px] uppercase tracking-wider text-emerald-700 font-bold block">
                  Active / Kitchen
                </span>
                <span className="font-['Playfair_Display'] text-2xl sm:text-3xl font-bold text-emerald-700 mt-1 block">
                  {orderMetrics.active}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setOrderBucketTab('completed')}
                className="text-left p-4 rounded-2xl border border-gray-200 bg-white hover:border-gray-300 shadow-2xs transition-colors"
              >
                <span className="text-[11px] uppercase tracking-wider text-gray-500 font-bold block">
                  Completed Today
                </span>
                <span className="font-['Playfair_Display'] text-2xl sm:text-3xl font-bold text-[#2E4823] mt-1 block">
                  {todayIstKey !== null ? orderMetrics.completedToday : '—'}
                </span>
              </button>

              <div className="p-4 rounded-2xl border border-[#2E4823]/20 bg-white shadow-2xs">
                <span className="text-[11px] uppercase tracking-wider text-gray-500 font-bold block">
                  Today&apos;s Verified Revenue
                </span>
                <span className="font-['Playfair_Display'] text-2xl sm:text-3xl font-bold text-[#2E4823] mt-1 block">
                  {todayIstKey !== null ? `Rs ${orderMetrics.todayRevenue}` : '—'}
                </span>
                {orders.length >= 200 && (
                  <span className="text-[10px] text-gray-400 block mt-0.5">
                    from latest 200 orders
                  </span>
                )}
              </div>
            </div>

            {/* Non-Overflowing Pipeline Toolbar & Cross-Tab Search */}
            <div className="bg-white p-3.5 sm:p-4 rounded-2xl border border-gray-200 shadow-2xs space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="relative w-full sm:max-w-md">
                  <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={orderSearch}
                    onChange={(e) => setOrderSearch(e.target.value)}
                    placeholder="Search #order code, name, phone, UTR..."
                    className="w-full pl-9 pr-9 py-2 text-xs sm:text-sm bg-[#F7F3EB] rounded-xl border border-gray-200 focus:outline-none focus:border-[#2E4823]"
                  />
                  {normalizedOrderSearch && (
                    <button
                      type="button"
                      onClick={() => setOrderSearch('')}
                      aria-label="Clear search"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-gray-400 hover:text-gray-700 rounded-md"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {normalizedOrderSearch && (
                  <div className="flex items-center gap-2 text-xs bg-[#F7F3EB] border border-[#2E4823]/20 text-[#2E4823] px-3 py-1.5 rounded-xl font-medium">
                    <span>
                      Showing {filteredOrders.length}{' '}
                      {filteredOrders.length === 1 ? 'match' : 'matches'} across all orders
                    </span>
                    <button
                      type="button"
                      onClick={() => setOrderSearch('')}
                      className="font-bold text-[#D3452B] hover:underline ml-1"
                    >
                      Clear
                    </button>
                  </div>
                )}
              </div>

              {/* Flex-wrap Pipeline Tabs (zero horizontal clipping) */}
              <div className="flex flex-wrap items-center gap-1.5 bg-[#F7F3EB] p-1.5 rounded-xl">
                <button
                  type="button"
                  onClick={() => setOrderBucketTab('verify')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${
                    orderBucketTab === 'verify'
                      ? `bg-amber-600 text-white shadow-xs ${normalizedOrderSearch ? 'opacity-60' : ''}`
                      : 'text-amber-900 hover:bg-amber-100/80'
                  }`}
                >
                  <span>Needs Verification</span>
                  <span
                    className={`font-mono text-[10px] px-1.5 py-0.5 rounded-full ${
                      orderBucketTab === 'verify'
                        ? 'bg-black/20 text-white'
                        : orderMetrics.verify > 0
                        ? 'bg-amber-500 text-white'
                        : 'bg-black/10 text-gray-600'
                    }`}
                  >
                    {orderMetrics.verify}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setOrderBucketTab('active')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${
                    orderBucketTab === 'active'
                      ? `bg-emerald-700 text-white shadow-xs ${normalizedOrderSearch ? 'opacity-60' : ''}`
                      : 'text-emerald-900 hover:bg-emerald-100/80'
                  }`}
                >
                  <span>Active / Kitchen</span>
                  <span
                    className={`font-mono text-[10px] px-1.5 py-0.5 rounded-full ${
                      orderBucketTab === 'active'
                        ? 'bg-black/20 text-white'
                        : orderMetrics.active > 0
                        ? 'bg-emerald-600 text-white'
                        : 'bg-black/10 text-gray-600'
                    }`}
                  >
                    {orderMetrics.active}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setOrderBucketTab('completed')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${
                    orderBucketTab === 'completed'
                      ? `bg-slate-700 text-white shadow-xs ${normalizedOrderSearch ? 'opacity-60' : ''}`
                      : 'text-slate-700 hover:bg-slate-200/70'
                  }`}
                >
                  <span>Completed</span>
                  <span className="font-mono text-[10px] bg-black/10 px-1.5 py-0.5 rounded-full">
                    {orderMetrics.completed}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setOrderBucketTab('rejected')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${
                    orderBucketTab === 'rejected'
                      ? `bg-red-700 text-white shadow-xs ${normalizedOrderSearch ? 'opacity-60' : ''}`
                      : 'text-red-800 hover:bg-red-100/80'
                  }`}
                >
                  <span>Rejected</span>
                  <span className="font-mono text-[10px] bg-black/10 px-1.5 py-0.5 rounded-full">
                    {orderMetrics.rejected}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setOrderBucketTab('all')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${
                    orderBucketTab === 'all'
                      ? `bg-[#2E4823] text-white shadow-xs ${normalizedOrderSearch ? 'opacity-60' : ''}`
                      : 'text-gray-700 hover:bg-white'
                  }`}
                >
                  <span>All Orders</span>
                  <span className="font-mono text-[10px] bg-black/10 px-1.5 py-0.5 rounded-full">
                    {orderMetrics.all}
                  </span>
                </button>
              </div>
            </div>

            {/* Orders Grid */}
            {filteredOrders.length === 0 ? (
              <div className="text-center py-16 bg-white rounded-3xl border border-dashed border-gray-300 p-8 space-y-3">
                <ShoppingBag className="w-12 h-12 text-gray-300 mx-auto" />
                <p className="font-['Playfair_Display'] text-xl font-bold text-gray-600">
                  {normalizedOrderSearch ? 'No matching orders found' : 'No orders in this queue'}
                </p>
                <p className="text-xs text-gray-400">
                  {normalizedOrderSearch
                    ? `No orders matched "${normalizedOrderSearch}". Try another code, name, or phone number.`
                    : 'Orders submitted through the website or WhatsApp sync automatically every 27 seconds.'}
                </p>
                {normalizedOrderSearch && (
                  <button
                    type="button"
                    onClick={() => setOrderSearch('')}
                    className="mt-2 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#2E4823] text-white text-xs font-bold hover:bg-[#223719] transition-colors"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>Clear Search</span>
                  </button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start w-full max-w-full">
                {filteredOrders.map((order, orderIndex) => {
                  const bucket = getOrderBucket(order);
                  const orderKey = getOrderKey(order);
                  const kotKey = getKotStorageKey(order);
                  const kotCount = kotPrintCounts[kotKey] || 0;
                  const isUpdating = updatingOrderIds.has(orderKey);

                  const normStatus = String(order.status || '').trim().toLowerCase();
                  const normPayment = String(order.payment_status || 'pending').trim().toLowerCase();
                  const isDelivery = order.order_type === 'DELIVERY_5KM';

                  const mapsUrl = extractGoogleMapsUrl(order.address_notes, order.maps_link);
                  const cleanedAddress = cleanAddressNotes(order.address_notes);
                  const parsedItems = parseOrderItemsForPrint(order);
                  const packingFeeDisplay =
                    order.packing_fee !== undefined && order.packing_fee !== null
                      ? order.packing_fee
                      : order.items_snapshot?.packing_fee ?? 5;

                  const istTime = formatIstTime(order.created_at);
                  const relAge = formatRelativeAge(order.created_at, nowMs);

                  const accentBorderClass =
                    bucket === 'verify'
                      ? 'border-l-4 border-l-amber-500 border-amber-200/80'
                      : bucket === 'active'
                      ? 'border-l-4 border-l-emerald-600 border-emerald-200/80'
                      : bucket === 'completed'
                      ? 'border-l-4 border-l-slate-400 border-gray-200 bg-slate-50/40'
                      : 'border-l-4 border-l-red-400 border-red-200/60 bg-slate-50/60 opacity-85';

                  const primaryBadge =
                    bucket === 'verify'
                      ? { label: 'NEEDS UPI CHECK', cls: 'bg-amber-100 text-amber-900 border-amber-300' }
                      : bucket === 'active'
                      ? {
                          label: normStatus === 'confirmed' ? 'PAID · PREPARING' : 'PAID · NEW',
                          cls: 'bg-emerald-100 text-emerald-900 border-emerald-300',
                        }
                      : bucket === 'completed'
                      ? { label: 'COMPLETED', cls: 'bg-slate-200 text-slate-800 border-slate-300' }
                      : { label: 'REJECTED', cls: 'bg-red-100 text-red-900 border-red-300' };

                  return (
                    <div
                      key={orderKey}
                      className={`bg-white rounded-2xl sm:rounded-3xl p-4 sm:p-5 border shadow-2xs space-y-3.5 transition-shadow break-words min-w-0 w-full max-w-full ${accentBorderClass} ${
                        newOrderHighlight && orderIndex === 0 ? 'ring-2 ring-emerald-500 shadow-md' : ''
                      }`}
                    >
                      {/* Header Row: Order Code, Single Lifecycle Pill, Timestamp */}
                      <div className="flex items-start justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono font-bold text-sm sm:text-base bg-[#2E4823]/10 text-[#2E4823] px-2.5 py-1 rounded-lg">
                            #{order.order_code}
                          </span>
                          <span
                            className={`text-[10px] font-bold uppercase px-2.5 py-0.5 rounded-md border ${primaryBadge.cls}`}
                          >
                            {primaryBadge.label}
                          </span>
                          {bucket === 'verify' && normStatus === 'confirmed' && (
                            <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-md border bg-orange-100 text-orange-900 border-orange-300">
                              Accepted — UPI Unverified
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-2 text-[11px] text-gray-500 font-medium">
                          <span>
                            {istTime}
                            {istTime && relAge ? ` · ${relAge}` : relAge}
                          </span>
                          <span className="px-2 py-0.5 rounded-md bg-[#F7F3EB] border border-gray-200 text-gray-700 font-semibold">
                            {isDelivery
                              ? `5km Delivery${order.distance_km ? ` · ${order.distance_km} km` : ''}`
                              : 'Self-Pickup'}
                          </span>
                        </div>
                      </div>

                      {/* Payment / Soundbox Strip */}
                      {bucket === 'verify' && (
                        <div className="bg-amber-50 border border-amber-300 rounded-xl p-3 text-xs font-mono font-semibold text-amber-950 break-words min-w-0">
                          <div>
                            VERIFY ON SOUNDBOX: Rs {order.final_total}
                            {order.utr ? ` | UTR: ${order.utr}` : ' | UTR not submitted yet'}
                          </div>
                          {order.utr && order.utr_submitted_at && formatUtrTimeAgo(order.utr_submitted_at) && (
                            <div className="text-[11px] text-amber-800 font-sans font-normal mt-0.5">
                              {formatUtrTimeAgo(order.utr_submitted_at)}
                            </div>
                          )}
                        </div>
                      )}

                      {bucket === 'active' && (
                        <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2 text-xs font-semibold text-emerald-900 flex items-center justify-between flex-wrap gap-2">
                          <span className="flex items-center gap-1.5">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                            <span>UPI Verified (Rs {order.final_total})</span>
                          </span>
                          {order.utr && (
                            <span className="font-mono text-[11px] text-emerald-800">
                              UTR: {order.utr}
                            </span>
                          )}
                        </div>
                      )}

                      {(bucket === 'completed' || bucket === 'rejected') && order.utr && (
                        <div className="text-[11px] font-mono text-gray-500 bg-gray-50 border border-gray-200 rounded-lg px-2.5 py-1.5 break-all">
                          UPI Ref / UTR: {order.utr}
                        </div>
                      )}

                      {/* Customer & Address Block */}
                      <div className="bg-[#F7F3EB] rounded-2xl p-3 text-xs space-y-1.5 break-words min-w-0">
                        <div className="flex items-center justify-between gap-2 font-bold text-[#1C1C1C]">
                          <span className="break-words min-w-0">{order.customer_name}</span>
                          <a
                            href={`tel:${order.customer_phone}`}
                            className="text-[#D3452B] hover:underline font-mono shrink-0 flex items-center gap-1"
                          >
                            <Phone className="w-3 h-3" />
                            <span>+91 {order.customer_phone}</span>
                          </a>
                        </div>

                        {isDelivery ? (
                          <div className="text-gray-700 text-[11px] pt-1 border-t border-gray-200/80 space-y-1">
                            <p className="break-words">
                              <span className="font-semibold text-gray-600">Address:</span>{' '}
                              {cleanedAddress ||
                                (mapsUrl
                                  ? 'GPS Pin only (see Maps link below)'
                                  : 'No address provided')}
                            </p>
                            {mapsUrl && (
                              <a
                                href={mapsUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-[#2E4823] hover:underline inline-flex items-center gap-1 font-semibold pt-0.5"
                              >
                                <MapPin className="w-3 h-3 shrink-0" />
                                <span>View GPS Location on Google Maps</span>
                                <ExternalLink className="w-3 h-3 shrink-0" />
                              </a>
                            )}
                          </div>
                        ) : (
                          cleanedAddress &&
                          cleanedAddress.toLowerCase() !== 'self-pickup at restaurant' && (
                            <p className="text-gray-700 text-[11px] pt-1 border-t border-gray-200/80 break-words">
                              <span className="font-semibold text-gray-600">Pickup Notes:</span>{' '}
                              {cleanedAddress}
                            </p>
                          )
                        )}
                      </div>

                      {/* Items Breakdown */}
                      <div className="space-y-1.5 text-xs break-words min-w-0">
                        <div className="bg-[#FDFBF7] p-2.5 rounded-xl border border-gray-200 text-gray-800 text-xs font-medium leading-relaxed max-h-40 overflow-y-auto space-y-1">
                          {parsedItems.unavailable ? (
                            <div className="text-gray-500 italic">
                              Items unavailable — check order details on screen
                            </div>
                          ) : parsedItems.items.length === 0 && !parsedItems.freeItem ? (
                            <div className="text-gray-500 italic">No items listed</div>
                          ) : (
                            <>
                              {parsedItems.items.map((item, idx) => (
                                <div
                                  key={idx}
                                  className="flex items-start justify-between gap-2 py-0.5 border-b border-gray-100 last:border-b-0"
                                >
                                  <span className="break-words min-w-0">
                                    <strong>{item.quantity} ×</strong> {item.name}
                                    {item.variant ? ` (${item.variant})` : ''}
                                  </span>
                                  {item.lineTotal !== null && (
                                    <span className="font-mono text-gray-600 shrink-0">
                                      Rs {item.lineTotal}
                                    </span>
                                  )}
                                </div>
                              ))}
                              {parsedItems.freeItem && (
                                <div className="flex items-start justify-between gap-2 py-0.5 text-emerald-700 font-semibold">
                                  <span>1 × [FREE] {parsedItems.freeItem}</span>
                                  <span className="font-mono shrink-0">Rs 0</span>
                                </div>
                              )}
                            </>
                          )}
                        </div>

                        <div className="flex justify-between items-center text-[11px] text-gray-600 pt-1 flex-wrap gap-x-3 gap-y-1 font-mono">
                          <span>Subtotal: Rs {order.subtotal}</span>
                          {Number(order.discount_amount) > 0 && (
                            <span className="text-emerald-700">
                              Disc: -Rs {order.discount_amount}
                            </span>
                          )}
                          <span>Packing: Rs {packingFeeDisplay}</span>
                          <span className="font-bold text-[#2E4823]">
                            Total: Rs {order.final_total}
                          </span>
                        </div>
                      </div>

                      {/* Footer: Thermal Print Controls + State-Driven Lifecycle Actions */}
                      <div className="pt-3 border-t border-gray-100 flex flex-wrap items-center justify-between gap-2.5">
                        {/* Thermal Print Buttons (KOT + ORDER) */}
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {bucket === 'rejected' ? (
                            kotCount > 0 ? (
                              <button
                                type="button"
                                disabled={isPrinting}
                                onClick={() => handlePrintOrder(order, 'kot')}
                                className="py-1.5 px-2.5 rounded-xl bg-red-50 hover:bg-red-100 text-red-800 border border-red-300 text-xs font-bold flex items-center gap-1 transition-colors disabled:opacity-50"
                                title="Print VOID / Cancel ticket for kitchen"
                              >
                                <Printer className="w-3.5 h-3.5" />
                                <span>VOID KOT</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled
                                className="py-1.5 px-2.5 rounded-xl bg-gray-100 text-gray-400 border border-gray-200 text-xs font-bold flex items-center gap-1 cursor-not-allowed"
                                title="No KOT was printed for this order"
                              >
                                <Printer className="w-3.5 h-3.5" />
                                <span>KOT</span>
                              </button>
                            )
                          ) : (
                            <button
                              type="button"
                              disabled={isPrinting}
                              onClick={() => handlePrintOrder(order, 'kot')}
                              className={`py-1.5 px-2.5 rounded-xl text-xs font-bold flex items-center gap-1 border transition-colors disabled:opacity-50 ${
                                bucket === 'active'
                                  ? 'bg-[#2E4823]/10 hover:bg-[#2E4823]/20 text-[#2E4823] border-[#2E4823]/30'
                                  : 'bg-[#F7F3EB] hover:bg-gray-200/70 text-gray-800 border-gray-300'
                              }`}
                              title="Print Kitchen Order Ticket (no prices)"
                            >
                              <Printer className="w-3.5 h-3.5" />
                              <span>{kotCount > 0 ? `KOT (${kotCount})` : 'KOT'}</span>
                            </button>
                          )}

                          <button
                            type="button"
                            disabled={isPrinting}
                            onClick={() => handlePrintOrder(order, 'order')}
                            className="py-1.5 px-2.5 rounded-xl bg-[#F7F3EB] hover:bg-gray-200/70 text-gray-800 border border-gray-300 text-xs font-bold flex items-center gap-1 transition-colors disabled:opacity-50"
                            title="Print full customer / rider receipt"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            <span>ORDER</span>
                          </button>
                        </div>

                        {/* Context-Aware Lifecycle Actions */}
                        <div className="flex flex-wrap items-center gap-2 ml-auto">
                          {bucket === 'verify' && (
                            <>
                              <button
                                type="button"
                                disabled={isUpdating}
                                onClick={() => handleRejectFromVerify(order)}
                                className="py-1.5 px-3 rounded-xl bg-white hover:bg-red-50 text-red-700 border border-red-300 text-xs font-bold flex items-center gap-1 transition-colors disabled:opacity-50"
                              >
                                <XCircle className="w-3.5 h-3.5" />
                                <span>{isUpdating ? 'Wait...' : 'Reject'}</span>
                              </button>
                              <button
                                type="button"
                                disabled={isUpdating}
                                onClick={() => handlePaymentStatusUpdate(order, 'confirmed')}
                                className="py-1.5 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs flex items-center gap-1.5 transition-colors disabled:opacity-50"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>{isUpdating ? 'Saving...' : 'Confirm Payment'}</span>
                              </button>
                            </>
                          )}

                          {bucket === 'active' && (
                            <>
                              <button
                                type="button"
                                disabled={isUpdating}
                                onClick={() => handleRejectOrder(order)}
                                className="py-1.5 px-2.5 rounded-xl text-xs font-semibold text-gray-500 hover:text-red-700 hover:bg-red-50 transition-colors disabled:opacity-50"
                              >
                                Cancel / Reject
                              </button>

                              {normStatus !== 'confirmed' ? (
                                <button
                                  type="button"
                                  disabled={isUpdating}
                                  onClick={() => handleAcceptOrder(order)}
                                  className="py-1.5 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs flex items-center gap-1.5 transition-colors disabled:opacity-50"
                                  title="Accept order and notify customer via WhatsApp"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                  <span>{isUpdating ? 'Saving...' : 'Accept'}</span>
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  disabled={isUpdating}
                                  onClick={() => handleCompleteOrder(order)}
                                  className="py-1.5 px-3.5 rounded-xl bg-[#2E4823] hover:bg-[#223719] text-white text-xs font-bold shadow-xs flex items-center gap-1.5 transition-colors disabled:opacity-50"
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  <span>{isUpdating ? 'Saving...' : 'Mark Fulfilled'}</span>
                                </button>
                              )}
                            </>
                          )}

                          {bucket === 'completed' && (
                            <span className="text-xs text-emerald-800 font-bold flex items-center gap-1 bg-emerald-50 px-2.5 py-1 rounded-xl border border-emerald-200">
                              <Check className="w-3.5 h-3.5" />
                              <span>Order Fulfilled</span>
                            </span>
                          )}

                          {bucket === 'rejected' && (
                            <>
                              {normStatus === 'rejected' && normPayment === 'confirmed' && (
                                <button
                                  type="button"
                                  disabled={isUpdating}
                                  onClick={() => handleReopenOrder(order)}
                                  className="py-1 px-2 rounded-lg text-[11px] font-semibold text-gray-500 hover:text-[#2E4823] hover:bg-gray-100 transition-colors disabled:opacity-50"
                                >
                                  Re-open Order
                                </button>
                              )}
                              <span className="text-xs text-red-800 font-bold flex items-center gap-1 bg-red-50 px-2.5 py-1 rounded-xl border border-red-200">
                                <Ban className="w-3.5 h-3.5" />
                                <span>Order Rejected</span>
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </main>

      {/* Non-blocking Order Transition & Error Toast (Inside #root) */}
      {orderToast && (
        <div
          role="status"
          className={`fixed bottom-4 right-4 z-50 max-w-sm rounded-2xl px-4 py-3 shadow-xl border flex flex-col gap-2 text-xs ${
            orderToast.type === 'error'
              ? 'bg-red-700 text-white border-red-500'
              : 'bg-[#1C1C1C] text-white border-white/15'
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2 font-semibold">
              {orderToast.type === 'error' ? (
                <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              )}
              <span>{orderToast.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setOrderToast(null)}
              aria-label="Dismiss notification"
              className="text-white/60 hover:text-white shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {(orderToast.updatedOrder || orderToast.targetBucket) && (
            <div className="flex items-center gap-2 pl-6">
              {orderToast.updatedOrder && (
                <button
                  type="button"
                  disabled={isPrinting}
                  onClick={() => handlePrintOrder(orderToast.updatedOrder!, 'kot')}
                  className="px-2.5 py-1 rounded-lg bg-white text-[#1C1C1C] font-bold hover:bg-gray-100 flex items-center gap-1 disabled:opacity-50"
                >
                  <Printer className="w-3 h-3" />
                  <span>Print KOT</span>
                </button>
              )}
              {orderToast.targetBucket && (
                <button
                  type="button"
                  onClick={() => {
                    setOrderBucketTab(orderToast.targetBucket!);
                    setOrderToast(null);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-white/15 text-white font-bold hover:bg-white/25"
                >
                  {orderToast.targetBucket === 'active'
                    ? 'View Active'
                    : orderToast.targetBucket === 'completed'
                    ? 'View Completed'
                    : orderToast.targetBucket === 'rejected'
                    ? 'View Rejected'
                    : 'View Queue'}
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Add Menu Item Modal */}
      {isAddModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-item-modal-title"
        >
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-[#2E4823]/15 space-y-4">
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <h3
                id="add-item-modal-title"
                className="font-['Playfair_Display'] text-xl font-bold text-[#2E4823]"
              >
                Add New Menu Item
              </h3>
              <button
                type="button"
                onClick={handleCloseAddModal}
                disabled={isAddingItem}
                aria-label="Close modal"
                className="p-1.5 rounded-xl text-gray-400 hover:text-gray-700 hover:bg-gray-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form noValidate onSubmit={handleSubmitAddItem} className="space-y-3.5 text-sm">
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Dish Name *
                </label>
                <input
                  type="text"
                  value={addName}
                  onChange={(e) => setAddName(e.target.value)}
                  maxLength={120}
                  placeholder="e.g., Special Chicken Fry"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#F7F3EB] border border-gray-200 text-sm focus:outline-none focus:border-[#2E4823]"
                  autoFocus
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Category *
                </label>
                <select
                  value={addCategory}
                  onChange={(e) => setAddCategory(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#F7F3EB] border border-gray-200 text-sm focus:outline-none focus:border-[#2E4823]"
                >
                  {menuCategoryOptions.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.label} ({cat.id})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Dietary Type *
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setAddIsVeg(true)}
                    className={`py-2 px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-2 transition-all cursor-pointer ${
                      addIsVeg
                        ? 'bg-green-50 border-green-600 text-green-800 ring-1 ring-green-600'
                        : 'bg-white border-gray-200 text-gray-600 hover:bg-gray-50'
                    }`}
                  >
                    <span className="w-3 h-3 rounded-xs border border-green-600 flex items-center justify-center">
                      <span className="w-1.5 h-1.5 rounded-full bg-green-600" />
                    </span>
                    <span>Veg</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setAddIsVeg(false)}
                    className={`py-2 px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-2 transition-all cursor-pointer ${
                      !addIsVeg
                        ? 'bg-red-50 border-[#D3452B] text-[#D3452B] ring-1 ring-[#D3452B]'
                        : 'bg-white border-gray-200 text-gray-600 hover:bg-gray-50'
                    }`}
                  >
                    <span className="w-3 h-3 rounded-xs border border-[#D3452B] flex items-center justify-center">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#D3452B]" />
                    </span>
                    <span>Non-Veg</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">
                    Direct Price (₹) *
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={99999}
                    step="1"
                    value={addPrice}
                    onChange={(e) => setAddPrice(e.target.value)}
                    placeholder="e.g., 280"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#F7F3EB] border border-gray-200 text-sm focus:outline-none focus:border-[#2E4823]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">
                    Aggregator Price (₹)
                  </label>
                  <input
                    type="number"
                    min={1}
                    step="1"
                    value={addAggregatorPrice}
                    onChange={(e) => setAddAggregatorPrice(e.target.value)}
                    placeholder="Optional"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#F7F3EB] border border-gray-200 text-sm focus:outline-none focus:border-[#2E4823]"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between bg-[#F7F3EB] px-3.5 py-2.5 rounded-xl border border-gray-200">
                <div>
                  <span className="text-xs font-bold text-[#1C1C1C] block">
                    Direct Delivery Eligible
                  </span>
                  <span className="text-[11px] text-gray-500">
                    Allow customers to order directly online
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setAddDirectEligible((prev) => !prev)}
                  className={`px-3 py-1 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                    addDirectEligible
                      ? 'bg-green-600 text-white'
                      : 'bg-gray-300 text-gray-700'
                  }`}
                >
                  {addDirectEligible ? 'ON' : 'OFF'}
                </button>
              </div>

              {addError && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-semibold text-red-700 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{addError}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={handleCloseAddModal}
                  disabled={isAddingItem}
                  className="px-4 py-2 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-bold disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isAddingItem}
                  className="px-5 py-2 rounded-xl bg-[#2E4823] hover:bg-[#223719] disabled:bg-gray-400 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{isAddingItem ? 'Adding...' : 'Add Item'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Item Details Modal (Name / Category / Veg only) */}
      {editingDetailsDish && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-details-modal-title"
        >
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-[#2E4823]/15 space-y-4">
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <div>
                <h3
                  id="edit-details-modal-title"
                  className="font-['Playfair_Display'] text-xl font-bold text-[#2E4823]"
                >
                  Edit Item Details
                </h3>
                {editingDetailsDish.item_id && (
                  <span className="text-[11px] font-mono text-gray-400">
                    {editingDetailsDish.item_id}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={handleCloseEditDetailsModal}
                disabled={isSavingEditDetails}
                aria-label="Close modal"
                className="p-1.5 rounded-xl text-gray-400 hover:text-gray-700 hover:bg-gray-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form noValidate onSubmit={handleSubmitEditDetails} className="space-y-3.5 text-sm">
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Dish Name *
                </label>
                <input
                  type="text"
                  value={editDetailsName}
                  onChange={(e) => setEditDetailsName(e.target.value)}
                  maxLength={120}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#F7F3EB] border border-gray-200 text-sm focus:outline-none focus:border-[#2E4823]"
                  autoFocus
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Category *
                </label>
                <select
                  value={editDetailsCategory}
                  onChange={(e) => setEditDetailsCategory(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#F7F3EB] border border-gray-200 text-sm focus:outline-none focus:border-[#2E4823]"
                >
                  {!validCategorySlugSet.has(editDetailsCategory) && (
                    <option value={editDetailsCategory}>{editDetailsCategory}</option>
                  )}
                  {menuCategoryOptions.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.label} ({cat.id})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Dietary Type *
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setEditDetailsIsVeg(true)}
                    className={`py-2 px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-2 transition-all cursor-pointer ${
                      editDetailsIsVeg
                        ? 'bg-green-50 border-green-600 text-green-800 ring-1 ring-green-600'
                        : 'bg-white border-gray-200 text-gray-600 hover:bg-gray-50'
                    }`}
                  >
                    <span className="w-3 h-3 rounded-xs border border-green-600 flex items-center justify-center">
                      <span className="w-1.5 h-1.5 rounded-full bg-green-600" />
                    </span>
                    <span>Veg</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditDetailsIsVeg(false)}
                    className={`py-2 px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-2 transition-all cursor-pointer ${
                      !editDetailsIsVeg
                        ? 'bg-red-50 border-[#D3452B] text-[#D3452B] ring-1 ring-[#D3452B]'
                        : 'bg-white border-gray-200 text-gray-600 hover:bg-gray-50'
                    }`}
                  >
                    <span className="w-3 h-3 rounded-xs border border-[#D3452B] flex items-center justify-center">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#D3452B]" />
                    </span>
                    <span>Non-Veg</span>
                  </button>
                </div>
              </div>

              {editDetailsError && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-semibold text-red-700 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{editDetailsError}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={handleCloseEditDetailsModal}
                  disabled={isSavingEditDetails}
                  className="px-4 py-2 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-bold disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingEditDetails}
                  className="px-5 py-2 rounded-xl bg-[#2E4823] hover:bg-[#223719] disabled:bg-gray-400 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{isSavingEditDetails ? 'Saving...' : 'Save Changes'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Soft-Delete Confirmation Dialog */}
      {deletingDish && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-item-modal-title"
        >
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-red-200 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-2xl bg-red-100 text-[#D3452B] flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3
                  id="delete-item-modal-title"
                  className="font-['Playfair_Display'] text-lg font-bold text-[#1C1C1C]"
                >
                  Delete {deletingDish.name}?
                </h3>
                <p className="text-xs text-gray-600 leading-relaxed">
                  It will be hidden from the live menu and from customer ordering, but can be restored later from the Deleted tab.
                </p>
              </div>
            </div>

            {deleteError && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-semibold text-red-700 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{deleteError}</span>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={handleCloseDeleteConfirm}
                disabled={isDeletingDish}
                className="px-4 py-2 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-bold disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteDish}
                disabled={isDeletingDish}
                className="px-5 py-2 rounded-xl bg-[#D3452B] hover:bg-[#B3351E] disabled:bg-gray-400 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{isDeletingDish ? 'Deleting...' : 'Confirm Delete'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Dedicated Sibling Print Root Portal on document.body (SSR-Safe) */}
      {hasMounted &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            id="vg-print-root"
            style={{ '--receipt-width': paperWidth } as React.CSSProperties}
          >
            {printJob && (() => {
              const jobOrder = printJob.order;
              const isKot = printJob.mode === 'kot';
              const isDelivery = jobOrder.order_type === 'DELIVERY_5KM';
              const parsed = parseOrderItemsForPrint(jobOrder);
              const cleanedAddr = cleanAddressNotes(jobOrder.address_notes);
              const paymentConfirmed =
                String(jobOrder.payment_status || '').trim().toLowerCase() === 'confirmed';
              const packingFeeVal =
                jobOrder.packing_fee !== undefined && jobOrder.packing_fee !== null
                  ? jobOrder.packing_fee
                  : jobOrder.items_snapshot?.packing_fee ?? 5;

              if (isKot) {
                return (
                  <div>
                    {printJob.isVoid && (
                      <div
                        style={{
                          border: '1px solid #000',
                          padding: '3px 4px',
                          textAlign: 'center',
                          fontWeight: 700,
                          fontSize: '13px',
                          marginBottom: '6px',
                        }}
                      >
                        ** VOID / CANCEL KOT **
                      </div>
                    )}
                    {!printJob.isVoid && printJob.reprintNumber >= 2 && (
                      <div
                        style={{
                          border: '1px solid #000',
                          padding: '3px 4px',
                          textAlign: 'center',
                          fontWeight: 700,
                          fontSize: '13px',
                          marginBottom: '6px',
                        }}
                      >
                        ** REPRINT #{printJob.reprintNumber} **
                      </div>
                    )}

                    <div style={{ textAlign: 'center', fontWeight: 700 }}>
                      <div style={{ fontSize: '13px' }}>{RESTAURANT_INFO.name}</div>
                      <div style={{ fontSize: '12px', marginTop: '2px' }}>
                        KITCHEN ORDER TICKET
                      </div>
                    </div>

                    <div style={{ borderTop: '1px dashed #000', margin: '6px 0' }} />

                    <div style={{ textAlign: 'center', fontWeight: 700, fontSize: '18px' }}>
                      #{jobOrder.order_code}
                    </div>
                    <div style={{ textAlign: 'center', fontSize: '11px', marginTop: '2px' }}>
                      {formatIstTime(jobOrder.created_at) || '-'}
                    </div>
                    <div
                      style={{
                        textAlign: 'center',
                        fontWeight: 700,
                        fontSize: '13px',
                        marginTop: '4px',
                      }}
                    >
                      {isDelivery ? 'DELIVERY' : 'SELF-PICKUP / TAKEAWAY'}
                    </div>
                    <div style={{ marginTop: '4px', fontWeight: 700 }}>
                      Customer: {jobOrder.customer_name}
                    </div>

                    <div style={{ borderTop: '1px dashed #000', margin: '6px 0' }} />

                    {parsed.unavailable ? (
                      <div style={{ fontWeight: 700 }}>
                        Items unavailable — check order details on screen
                      </div>
                    ) : parsed.items.length === 0 && !parsed.freeItem ? (
                      <div>No items listed</div>
                    ) : (
                      <div>
                        {parsed.items.map((item, idx) => (
                          <div
                            key={idx}
                            style={{
                              fontWeight: 700,
                              fontSize: '13px',
                              marginBottom: '4px',
                            }}
                          >
                            {item.quantity} × {item.name}
                            {item.variant ? ` (${item.variant})` : ''}
                          </div>
                        ))}
                        {parsed.freeItem && (
                          <div
                            style={{
                              fontWeight: 700,
                              fontSize: '13px',
                              marginTop: '4px',
                            }}
                          >
                            1 × [FREE] {parsed.freeItem}
                          </div>
                        )}
                      </div>
                    )}

                    {!isDelivery && cleanedAddr && (
                      <>
                        <div style={{ borderTop: '1px dashed #000', margin: '6px 0' }} />
                        <div style={{ fontWeight: 700 }}>Note: {cleanedAddr}</div>
                      </>
                    )}
                  </div>
                );
              }

              // Full ORDER Receipt
              return (
                <div>
                  <div style={{ textAlign: 'center' }}>
                    <div style={{ fontWeight: 700, fontSize: '13px' }}>
                      {RESTAURANT_INFO.name}
                    </div>
                    <div style={{ fontSize: '10.5px', marginTop: '2px' }}>
                      {RESTAURANT_INFO.address}
                    </div>
                    <div style={{ fontSize: '10.5px' }}>
                      Ph: +91 {RESTAURANT_INFO.whatsapp || RESTAURANT_INFO.phone}
                    </div>
                    <div style={{ fontWeight: 700, fontSize: '12px', marginTop: '4px' }}>
                      ORDER RECEIPT
                    </div>
                  </div>

                  <div style={{ borderTop: '1px dashed #000', margin: '6px 0' }} />

                  <div>
                    <strong>Order:</strong> #{jobOrder.order_code}
                  </div>
                  <div>
                    <strong>Date:</strong> {formatIstDateTime(jobOrder.created_at) || '-'}
                  </div>
                  <div>
                    <strong>Payment:</strong> {jobOrder.payment_method || 'UPI'} |{' '}
                    {String(jobOrder.payment_status || 'pending').toUpperCase()}
                  </div>
                  {jobOrder.utr && (
                    <div>
                      <strong>UTR / UPI Ref:</strong> {jobOrder.utr}
                    </div>
                  )}

                  <div
                    style={{
                      border: '1px solid #000',
                      padding: '4px',
                      textAlign: 'center',
                      fontWeight: 700,
                      marginTop: '6px',
                      marginBottom: '6px',
                    }}
                  >
                    {paymentConfirmed ? (
                      <>
                        <div>PREPAID (UPI) — DO NOT COLLECT CASH</div>
                        {jobOrder.utr && (
                          <div style={{ fontSize: '10.5px', marginTop: '2px' }}>
                            UTR: {jobOrder.utr}
                          </div>
                        )}
                      </>
                    ) : (
                      <div>UPI PAYMENT NOT VERIFIED — CHECK SOUNDBOX</div>
                    )}
                  </div>

                  <div>
                    <strong>Customer:</strong> {jobOrder.customer_name}
                  </div>
                  <div>
                    <strong>Phone:</strong> +91 {jobOrder.customer_phone}
                  </div>
                  <div>
                    <strong>Type:</strong>{' '}
                    {isDelivery
                      ? `5km Delivery${jobOrder.distance_km ? ` (${jobOrder.distance_km} km)` : ''}`
                      : 'Self-Pickup'}
                  </div>
                  {isDelivery ? (
                    <div>
                      <strong>Address:</strong>{' '}
                      {cleanedAddr || 'GPS Pin shared (see dashboard)'}
                    </div>
                  ) : (
                    cleanedAddr &&
                    cleanedAddr.toLowerCase() !== 'self-pickup at restaurant' && (
                      <div>
                        <strong>Notes:</strong> {cleanedAddr}
                      </div>
                    )
                  )}

                  <div style={{ borderTop: '1px dashed #000', margin: '6px 0' }} />

                  {parsed.unavailable ? (
                    <div style={{ fontWeight: 700 }}>
                      Items unavailable — check order details on screen
                    </div>
                  ) : parsed.items.length === 0 && !parsed.freeItem ? (
                    <div>No items listed</div>
                  ) : (
                    <div>
                      {parsed.items.map((item, idx) => (
                        <div key={idx} style={{ marginBottom: '4px' }}>
                          <div
                            style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              gap: '6px',
                            }}
                          >
                            <span style={{ fontWeight: 700 }}>
                              {item.quantity} × {item.name}
                              {item.variant ? ` (${item.variant})` : ''}
                            </span>
                            {item.lineTotal !== null && (
                              <span style={{ whiteSpace: 'nowrap', fontWeight: 700 }}>
                                Rs {item.lineTotal}
                              </span>
                            )}
                          </div>
                          {item.unitPrice !== null && (
                            <div style={{ fontSize: '10px', paddingLeft: '8px' }}>
                              @ Rs {item.unitPrice} each
                            </div>
                          )}
                        </div>
                      ))}
                      {parsed.freeItem && (
                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            gap: '6px',
                            marginTop: '4px',
                            fontWeight: 700,
                          }}
                        >
                          <span>1 × [FREE] {parsed.freeItem}</span>
                          <span style={{ whiteSpace: 'nowrap' }}>Rs 0</span>
                        </div>
                      )}
                    </div>
                  )}

                  <div style={{ borderTop: '1px dashed #000', margin: '6px 0' }} />

                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>Subtotal</span>
                    <span>Rs {jobOrder.subtotal}</span>
                  </div>
                  {Number(jobOrder.discount_amount) > 0 && (
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span>Discount</span>
                      <span>-Rs {jobOrder.discount_amount}</span>
                    </div>
                  )}
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>Packing Fee</span>
                    <span>Rs {packingFeeVal}</span>
                  </div>

                  <div style={{ borderTop: '1px solid #000', margin: '4px 0' }} />

                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      fontWeight: 700,
                      fontSize: '13px',
                    }}
                  >
                    <span>FINAL TOTAL</span>
                    <span>Rs {jobOrder.final_total}</span>
                  </div>

                  <div style={{ borderTop: '1px dashed #000', margin: '6px 0' }} />
                  <div style={{ textAlign: 'center', fontSize: '10.5px' }}>
                    Thank you for ordering direct!
                  </div>
                </div>
              );
            })()}
          </div>,
          document.body
        )}
    </div>
  );
};

export default AdminDashboard;
