import React, { useState, useEffect } from 'react';
import {
  PackageCheck,
  Search,
  Plus,
  MapPin,
  Clock,
  Phone,
  User,
  Filter,
  CheckCircle2,
  AlertCircle,
  Truck,
  RotateCcw,
  Navigation,
  X,
  History,
  Building,
  ArrowRight,
  ShieldCheck,
  Calendar,
  Send,
  Flag
} from 'lucide-react';
import { api } from '../services/api';
import { Order, OrderTracking, Customer } from '../types';
import { useAuth } from '../context/AuthContext';

interface OrdersProps {
  initialOrderId?: string;
  preselectedCustomerId?: string;
  initialFilter?: string;
}

const parseUtcAwareDate = (value?: string | null): Date => {
  if (!value) return new Date();
  const trimmed = value.trim();
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(trimmed)) {
    return new Date(trimmed.replace(' ', 'T') + 'Z');
  }
  return new Date(trimmed);
};

export const Orders: React.FC<OrdersProps> = ({
  initialOrderId,
  preselectedCustomerId,
  initialFilter
}) => {
  const { hasPermission } = useAuth();
  const canCreateOrders = hasPermission('create_orders');
  const canUpdateLocation = hasPermission('update_order_location');
  const [orders, setOrders] = useState<Order[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [paymentFilter, setPaymentFilter] = useState(initialFilter === 'due_payment' ? 'due' : '');
  const [invoiceFilter, setInvoiceFilter] = useState(
    initialFilter === 'invoice_pending' ? '0' : initialFilter === 'invoice_sent' ? '1' : ''
  );
  const [dateRange, setDateRange] = useState<string>('all');
  const [customFrom, setCustomFrom] = useState<string>('');
  const [customTo, setCustomTo] = useState<string>('');
  const [appliedFrom, setAppliedFrom] = useState<string>('');
  const [appliedTo, setAppliedTo] = useState<string>('');

  const todayISO = () => new Date().toISOString().split('T')[0];

  const handleSelectRange = (id: string) => {
    setDateRange(id);
    if (id !== 'custom') {
      setAppliedFrom('');
      setAppliedTo('');
    }
  };

  const handleApplyCustom = () => {
    if (!customFrom || !customTo) return;
    const from = customFrom <= customTo ? customFrom : customTo;
    const to = customFrom <= customTo ? customTo : customFrom;
    setCustomFrom(from);
    setCustomTo(to);
    setAppliedFrom(from);
    setAppliedTo(to);
    setDateRange('custom');
  };

  // Selected Order for Tracking Timeline View
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [trackingHistory, setTrackingHistory] = useState<OrderTracking[]>([]);
  const [loadingTracking, setLoadingTracking] = useState(false);
  const [activatingCheckpointId, setActivatingCheckpointId] = useState<string | null>(null);

  // Update Location Modal
  const [showLocationModal, setShowLocationModal] = useState(false);
  const [updateLocForm, setUpdateLocForm] = useState({
    start_location: '',
    current_location: '',
    end_location: '',
    order_status: 'In Transit',
    remarks: '',
    payment_status: 'Paid',
    invoice_sent: false,
    customer_email: '',
    customer_phone: '',
    delivery_address: '',
    product_details: '',
    order_amount: 0,
    payment_method: 'Bank Transfer',
    deposit_amount: 0,
    shipping_date: ''
  });

  // Create Order Modal
  const [showCreateModal, setShowCreateModal] = useState(
    () => !!preselectedCustomerId && canCreateOrders
  );
  const [newOrder, setNewOrder] = useState({
    customer_id: preselectedCustomerId || '',
    order_date: new Date().toISOString().split('T')[0],
    customer_email: '',
    customer_phone: '',
    delivery_address: '',
    product_name: '',
    product_details: '',
    quantity: 1,
    order_amount: 0,
    payment_method: 'Bank Transfer',
    deposit_amount: 0,
    shipping_date: '',
    payment_status: 'Pending',
    invoice_sent: false,
    order_status: 'Order Placed',
    start_location: 'New York Logistics Center',
    current_location: 'New York Logistics Center',
    end_location: '',
    delivery_notes: '',
    expected_delivery_date: ''
  });

  const loadOrders = async () => {
    setLoading(true);
    try {
      const dateParams: Record<string, string> = {};
      if (dateRange === 'custom') {
        if (appliedFrom && appliedTo) {
          dateParams.from_date = appliedFrom;
          dateParams.to_date = appliedTo;
        }
      } else if (dateRange && dateRange !== 'all') {
        dateParams.range = dateRange;
      }

      const [ordersRes, custRes] = await Promise.all([
        api.getOrders({
          search,
          order_status: statusFilter,
          payment_status: paymentFilter,
          limit: 1000,
          ...dateParams,
          ...(invoiceFilter !== '' ? { invoice_sent: invoiceFilter } : {})
        }),
        api.getCustomers({ limit: 1000 })
      ]);

      setOrders(ordersRes.data || []);
      setCustomers(custRes.data || []);
    } catch (err) {
      console.error('Failed to load orders:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (initialFilter === 'due_payment') {
      setPaymentFilter('due');
      setInvoiceFilter('');
    } else if (initialFilter === 'invoice_pending') {
      setInvoiceFilter('0');
      setPaymentFilter('');
    } else if (initialFilter === 'invoice_sent') {
      setInvoiceFilter('1');
      setPaymentFilter('');
    } else if (!initialFilter) {
      // keep current filters when opening a specific order
    }
  }, [initialFilter]);

  useEffect(() => {
    if (dateRange === 'custom' && (!appliedFrom || !appliedTo)) {
      return;
    }
    loadOrders();
  }, [search, statusFilter, paymentFilter, invoiceFilter, dateRange, appliedFrom, appliedTo]);

  useEffect(() => {
    if (initialOrderId) {
      handleViewOrder(initialOrderId);
    }
  }, [initialOrderId]);

  // When preselected customer changes, auto-fill destination & contact details
  useEffect(() => {
    if (preselectedCustomerId && customers.length > 0) {
      const c = customers.find((cust) => cust.id === preselectedCustomerId);
      if (c) {
        const fullAddr = [c.address, c.city].filter(Boolean).join(', ');
        setNewOrder((prev) => ({
          ...prev,
          customer_id: c.id,
          customer_email: c.email || '',
          customer_phone: c.phone || '',
          delivery_address: fullAddr || prev.delivery_address,
          end_location: fullAddr || (c.city ? `${c.city} Delivery Address` : prev.end_location)
        }));
      }
    }
  }, [preselectedCustomerId, customers]);

  const handleCustomerSelect = (customerId: string) => {
    const cust = customers.find((c) => c.id === customerId);
    const fullAddr = cust ? [cust.address, cust.city].filter(Boolean).join(', ') : '';
    setNewOrder((prev) => ({
      ...prev,
      customer_id: customerId,
      customer_email: cust?.email || '',
      customer_phone: cust?.phone || '',
      delivery_address: fullAddr || prev.delivery_address,
      end_location: fullAddr || (cust?.city ? `${cust.city} Delivery Address` : prev.end_location)
    }));
  };

  const handleViewOrder = async (orderId: string) => {
    setLoadingTracking(true);
    try {
      const res = await api.getOrderById(orderId);
      setSelectedOrder(res.order);
      setTrackingHistory(res.trackingHistory || []);
    } catch (err: any) {
      alert(err.message);
    } finally {
      setLoadingTracking(false);
    }
  };

  const handleOpenLocationModal = (ord: Order, presetLocation?: string, presetStatus?: string) => {
    setSelectedOrder(ord);
    const totalAmt = Number(ord.order_amount || 0);
    const defaultDeposit = ord.deposit_amount ?? (ord.payment_status === 'Paid' ? totalAmt : 0);
    setUpdateLocForm({
      start_location: ord.start_location || 'Central Origin Hub',
      current_location: presetLocation || ord.current_location || ord.start_location || 'In Transit Hub',
      end_location: ord.end_location || 'Customer Delivery Address',
      order_status: presetStatus || ord.order_status,
      remarks: presetLocation ? `Checkpoint updated to ${presetLocation}` : '',
      payment_status: ord.payment_status,
      invoice_sent: !!ord.invoice_sent,
      customer_email: ord.customer_email || '',
      customer_phone: ord.customer_phone || '',
      delivery_address: ord.delivery_address || ord.end_location || '',
      product_details: ord.product_details || '',
      order_amount: totalAmt,
      payment_method: ord.payment_method || 'Bank Transfer',
      deposit_amount: Number(defaultDeposit),
      shipping_date: ord.shipping_date ? String(ord.shipping_date).slice(0, 10) : ''
    });
    setShowLocationModal(true);
  };

  const handleToggleInvoice = async (ord: Order) => {
    try {
      await api.updateOrderLocation(ord.id, {
        current_location: ord.current_location,
        start_location: ord.start_location,
        end_location: ord.end_location,
        order_status: ord.order_status,
        payment_status: ord.payment_status,
        invoice_sent: !ord.invoice_sent,
        remarks: !ord.invoice_sent ? 'Invoice marked as sent' : 'Invoice marked as not sent'
      });
      loadOrders();
      if (selectedOrder?.id === ord.id) {
        handleViewOrder(ord.id);
      }
    } catch (err: any) {
      alert(err.message);
    }
  };

  const handleSaveLocationUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOrder) return;

    try {
      await api.updateOrderLocation(selectedOrder.id, updateLocForm);
      setShowLocationModal(false);
      loadOrders();
      handleViewOrder(selectedOrder.id);
    } catch (err: any) {
      alert(err.message);
    }
  };

  const handleActivateCheckpoint = async (trk: OrderTracking) => {
    if (!selectedOrder || !canUpdateLocation) return;
    setActivatingCheckpointId(trk.id);
    try {
      await api.updateOrderLocation(selectedOrder.id, {
        start_location: selectedOrder.start_location,
        end_location: selectedOrder.end_location,
        current_location: trk.location,
        order_status: trk.order_status,
        payment_status: selectedOrder.payment_status,
        invoice_sent: !!selectedOrder.invoice_sent,
        remarks: `Checkpoint set active: ${trk.location} (Status: ${trk.order_status})`
      });
      await loadOrders();
      await handleViewOrder(selectedOrder.id);
    } catch (err: any) {
      alert(err.message || 'Failed to activate checkpoint');
    } finally {
      setActivatingCheckpointId(null);
    }
  };

  const handleCreateOrderSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await api.createOrder(newOrder);
      setShowCreateModal(false);
      setNewOrder({
        customer_id: '',
        order_date: new Date().toISOString().split('T')[0],
        customer_email: '',
        customer_phone: '',
        delivery_address: '',
        product_name: '',
        product_details: '',
        quantity: 1,
        order_amount: 0,
        payment_method: 'Bank Transfer',
        deposit_amount: 0,
        shipping_date: '',
        payment_status: 'Pending',
        invoice_sent: false,
        order_status: 'Order Placed',
        start_location: 'New York Logistics Center',
        current_location: 'New York Logistics Center',
        end_location: '',
        delivery_notes: '',
        expected_delivery_date: ''
      });
      loadOrders();
      handleViewOrder(res.id);
    } catch (err: any) {
      alert(err.message);
    }
  };

  // Quick checkpoint helper for admin
  const applyQuickCheckpoint = (locName: string, status?: string) => {
    setUpdateLocForm((prev) => ({
      ...prev,
      current_location: locName,
      order_status: status || prev.order_status,
      remarks: prev.remarks || `Checkpoint reached: ${locName}`
    }));
  };

  const orderStatuses = [
    'Order Placed',
    'Processing',
    'Confirmed',
    'Dispatched',
    'In Transit',
    'Reached Local Hub',
    'Out for Delivery',
    'Delivered',
    'On Hold',
    'Cancelled'
  ];

  // Aggregate stats
  const totalOrdersCount = orders.length;
  const inTransitCount = orders.filter((o) =>
    ['Dispatched', 'In Transit', 'Reached Local Hub', 'Out for Delivery'].includes(o.order_status)
  ).length;
  const deliveredCount = orders.filter((o) => o.order_status === 'Delivered').length;
  const totalRevenue = orders.reduce((acc, o) => acc + (Number(o.order_amount) || 0), 0);

  return (
    <div className="page-wrap">
      {/* Top Header & Date Range Filter */}
      <div className="space-y-3">
        <div className="page-header">
          <div>
            <h1 className="page-title">
              <span className="title-icon">
                <PackageCheck className="w-5 h-5" />
              </span>
              <span className="leading-tight">Order Management & Tracking</span>
            </h1>
            <p className="page-subtitle sm:ml-[3.25rem]">
              Track shipments across start, current, and delivery locations.
            </p>
          </div>

          <div className="flex flex-col lg:flex-row lg:items-center gap-2.5 self-start sm:self-auto w-full lg:w-auto">
            {/* Date Filter Pills */}
            <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-white/95 backdrop-blur-sm border border-emerald-900/10 rounded-2xl shadow-[0_8px_24px_rgba(16,185,129,0.06)] w-fit max-w-full shrink-0">
              {[
                { id: 'today', label: 'Today' },
                { id: '7d', label: 'Last 7 Days' },
                { id: '30d', label: 'This Month' },
                { id: 'last_month', label: 'Last Month' },
                { id: 'all', label: 'All Time' },
                { id: 'custom', label: 'Custom' }
              ].map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelectRange(item.id)}
                  className={`px-2.5 sm:px-3 py-1.5 rounded-xl text-[11px] sm:text-xs font-semibold whitespace-nowrap transition-all ${
                    dateRange === item.id
                      ? 'bg-emerald-600 text-white shadow-md shadow-emerald-600/25'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                  }`}
                >
                  {item.id === 'custom' ? (
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="w-3 h-3" />
                      {item.label}
                    </span>
                  ) : (
                    item.label
                  )}
                </button>
              ))}
            </div>

            {canCreateOrders && (
              <button
                onClick={() => setShowCreateModal(true)}
                className="btn-primary self-start sm:self-auto w-full sm:w-auto shrink-0"
              >
                <Plus className="w-4 h-4" />
                Create Order
              </button>
            )}
          </div>
        </div>

        {dateRange === 'custom' && (
          <div className="flex flex-col sm:flex-row sm:items-end gap-2 p-3 bg-white border border-emerald-200 rounded-xl shadow-xs">
            <div className="flex-1 min-w-0">
              <label className="block text-[11px] font-bold text-slate-500 mb-1">From Date</label>
              <input
                type="date"
                value={customFrom}
                max={customTo || todayISO()}
                onChange={(e) => setCustomFrom(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium text-slate-800 focus:outline-none focus:border-emerald-600"
              />
            </div>
            <div className="flex-1 min-w-0">
              <label className="block text-[11px] font-bold text-slate-500 mb-1">To Date</label>
              <input
                type="date"
                value={customTo}
                min={customFrom}
                max={todayISO()}
                onChange={(e) => setCustomTo(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium text-slate-800 focus:outline-none focus:border-emerald-600"
              />
            </div>
            <button
              type="button"
              onClick={handleApplyCustom}
              disabled={!customFrom || !customTo}
              className="w-full sm:w-auto px-4 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-bold rounded-lg transition-colors"
            >
              Apply Range
            </button>
            {appliedFrom && appliedTo && (
              <p className="text-[11px] text-emerald-700 font-semibold sm:pb-2 sm:whitespace-nowrap">
                {appliedFrom} → {appliedTo}
              </p>
            )}
          </div>
        )}
      </div>

      {/* KPI Cards (Clean Green Theme) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="kpi-tile">
          <div className="text-xs font-semibold text-slate-500">Total Orders</div>
          <div className="font-display text-2xl font-black text-slate-900 mt-1">{totalOrdersCount}</div>
          <div className="text-[11px] text-emerald-700 font-medium mt-0.5">All customer orders</div>
        </div>

        <div className="kpi-tile border-emerald-100">
          <div className="text-xs font-semibold text-emerald-800 flex items-center gap-1.5">
            <Truck className="w-3.5 h-3.5 text-emerald-600" />
            In Transit / Active
          </div>
          <div className="font-display text-2xl font-black text-emerald-700 mt-1">{inTransitCount}</div>
          <div className="text-[11px] text-emerald-600 font-medium mt-0.5">Moving between hubs</div>
        </div>

        <div className="kpi-tile">
          <div className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
            Delivered Orders
          </div>
          <div className="font-display text-2xl font-black text-slate-900 mt-1">{deliveredCount}</div>
          <div className="text-[11px] text-slate-500 font-medium mt-0.5">Successfully fulfilled</div>
        </div>

        <div className="kpi-tile">
          <div className="text-xs font-semibold text-slate-500">Total Order Volume</div>
          <div className="font-display text-2xl font-black font-mono text-emerald-800 mt-1">
            ${totalRevenue.toLocaleString()}
          </div>
          <div className="text-[11px] text-slate-500 font-medium mt-0.5">Cumulative billing</div>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="filter-bar flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2 sm:gap-3">
        <div className="relative flex-1 min-w-0 sm:min-w-[200px]">
          <Search className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search order, customer, phone..."
            className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600"
          />
        </div>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-700 focus:outline-none focus:border-emerald-600"
        >
          <option value="">All Fulfillment Statuses</option>
          {orderStatuses.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>

        <select
          value={paymentFilter}
          onChange={(e) => setPaymentFilter(e.target.value)}
          className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-700 focus:outline-none focus:border-emerald-600"
        >
          <option value="">All Payment Statuses</option>
          <option value="due">Due Payment (Pending / Partial)</option>
          <option value="Paid">Paid</option>
          <option value="Pending">Pending</option>
          <option value="Partial">Partial</option>
          <option value="Refunded">Refunded</option>
        </select>

        <select
          value={invoiceFilter}
          onChange={(e) => setInvoiceFilter(e.target.value)}
          className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-700 focus:outline-none focus:border-emerald-600"
        >
          <option value="">All Invoice Status</option>
          <option value="1">Invoice Sent</option>
          <option value="0">Invoice Not Sent</option>
        </select>
      </div>

      {/* Orders Table with 3 Locations */}
      <div className="panel-flush">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs min-w-[1650px]">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold uppercase tracking-wider text-[11px] whitespace-nowrap">
                <th className="py-3 px-3">SR NO</th>
                <th className="py-3 px-3">Order Code</th>
                <th className="py-3 px-3">Customer Name</th>
                <th className="py-3 px-3">Order Date</th>
                <th className="py-3 px-3">Email</th>
                <th className="py-3 px-3">Contact</th>
                <th className="py-3 px-3">Address</th>
                <th className="py-3 px-3">Product Details</th>
                <th className="py-3 px-3">Total Payment</th>
                <th className="py-3 px-3">Payment Method</th>
                <th className="py-3 px-3">Deposit</th>
                <th className="py-3 px-3">Due Balance</th>
                <th className="py-3 px-3">Shipping Date</th>
                <th className="py-3 px-3">Status</th>
                <th className="py-3 px-3">3-Point Route Journey</th>
                <th className="py-3 px-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
              {loading ? (
                <tr>
                  <td colSpan={16} className="py-10 text-center text-slate-400">
                    Loading orders...
                  </td>
                </tr>
              ) : orders.length === 0 ? (
                <tr>
                  <td colSpan={16} className="py-10 text-center text-slate-400">
                    No orders found matching filters.
                  </td>
                </tr>
              ) : (
                orders.map((ord, idx) => {
                  const totalPayment = Number(ord.order_amount || 0);
                  const deposit = Number(ord.deposit_amount ?? (ord.payment_status === 'Paid' ? totalPayment : 0));
                  const dueBalance = Number(ord.due_balance ?? Math.max(0, totalPayment - deposit));
                  return (
                  <tr key={ord.id} className="hover:bg-slate-50/70 transition-colors">
                    {/* SR NO */}
                    <td className="py-3 px-3 font-mono font-bold text-slate-500">
                      {idx + 1}
                    </td>

                    {/* Order Code */}
                    <td className="py-3 px-3 whitespace-nowrap">
                      <button
                        onClick={() => handleViewOrder(ord.id)}
                        className="font-mono font-bold text-emerald-700 hover:text-emerald-900 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200"
                      >
                        {ord.order_code}
                      </button>
                    </td>

                    {/* Customer Name */}
                    <td className="py-3 px-3 whitespace-nowrap">
                      <div className="font-semibold text-slate-900">{ord.customer_name}</div>
                    </td>

                    {/* Order Date */}
                    <td className="py-3 px-3 whitespace-nowrap text-slate-600">
                      {ord.order_date ? new Date(ord.order_date).toLocaleDateString() : '—'}
                    </td>

                    {/* Email */}
                    <td className="py-3 px-3 max-w-[180px] truncate text-slate-600" title={ord.customer_email || ''}>
                      {ord.customer_email || '—'}
                    </td>

                    {/* Contact */}
                    <td className="py-3 px-3 whitespace-nowrap font-mono text-slate-600">
                      {ord.customer_phone || '—'}
                    </td>

                    {/* Address */}
                    <td className="py-3 px-3 max-w-[200px]">
                      <div className="truncate text-slate-600" title={ord.delivery_address || ord.end_location || ''}>
                        {ord.delivery_address || ord.end_location || '—'}
                      </div>
                    </td>

                    {/* Product Details */}
                    <td className="py-3 px-3 max-w-[200px]">
                      <div className="font-medium text-slate-800 truncate" title={ord.product_name}>
                        {ord.product_name}
                      </div>
                      {ord.product_details && (
                        <div className="text-[11px] text-slate-500 truncate" title={ord.product_details}>
                          {ord.product_details}
                        </div>
                      )}
                      <div className="text-[11px] text-slate-400">Qty: {ord.quantity}</div>
                    </td>

                    {/* Total Payment & Invoice/Status */}
                    <td className="py-3 px-3 whitespace-nowrap">
                      <div className="font-mono font-bold text-slate-900">
                        ${totalPayment.toLocaleString()}
                      </div>
                      <div className="flex flex-wrap items-center gap-1 mt-0.5">
                        <span
                          className={`inline-block px-1.5 py-0.2 rounded text-[10px] font-bold ${
                            ord.payment_status === 'Paid'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {ord.payment_status}
                        </span>
                        <button
                          type="button"
                          disabled={!canUpdateLocation}
                          onClick={() => handleToggleInvoice(ord)}
                          title={canUpdateLocation ? 'Toggle invoice sent' : 'No permission to update order'}
                          className={`inline-block px-1.5 py-0.2 rounded text-[10px] font-bold border transition-colors disabled:opacity-60 disabled:cursor-not-allowed ${
                            ord.invoice_sent
                              ? 'bg-sky-100 text-sky-800 border-sky-200 hover:bg-sky-200'
                              : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200'
                          }`}
                        >
                          {ord.invoice_sent ? 'Invoice Sent' : 'Invoice Pending'}
                        </button>
                      </div>
                    </td>

                    {/* Payment Method */}
                    <td className="py-3 px-3 whitespace-nowrap">
                      <span className="inline-block px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[11px] font-semibold border border-slate-200">
                        {ord.payment_method || 'Bank Transfer'}
                      </span>
                    </td>

                    {/* Deposit */}
                    <td className="py-3 px-3 whitespace-nowrap font-mono font-semibold text-emerald-700">
                      ${deposit.toLocaleString()}
                    </td>

                    {/* Due Balance */}
                    <td className="py-3 px-3 whitespace-nowrap font-mono font-bold">
                      <span className={dueBalance > 0 ? 'text-rose-600' : 'text-emerald-700'}>
                        ${dueBalance.toLocaleString()}
                      </span>
                    </td>

                    {/* Shipping Date */}
                    <td className="py-3 px-3 whitespace-nowrap text-slate-600">
                      {ord.shipping_date ? new Date(ord.shipping_date).toLocaleDateString() : '—'}
                    </td>

                    {/* Order Status */}
                    <td className="py-3 px-3">
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold border ${
                          ord.order_status === 'Delivered'
                            ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                            : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        }`}
                      >
                        {ord.order_status === 'Delivered' && <CheckCircle2 className="w-3 h-3" />}
                        {ord.order_status}
                      </span>
                    </td>

                    {/* 3 Locations Route */}
                    <td className="py-3 px-3">
                      <div className="space-y-1 text-[11px] max-w-[280px]">
                        {/* Start to End line */}
                        <div className="flex items-center gap-1 text-slate-500 truncate">
                          <span className="font-semibold text-slate-700">Start:</span>
                          <span className="truncate">{ord.start_location || 'Origin Hub'}</span>
                        </div>
                        {/* Current Checkpoint */}
                        <div className="flex items-center gap-1 font-bold text-emerald-800 bg-emerald-50/80 px-2 py-0.5 rounded border border-emerald-200 truncate">
                          <MapPin className="w-3 h-3 text-emerald-600 shrink-0" />
                          <span className="truncate">Current: {ord.current_location}</span>
                        </div>
                        {/* Delivery End */}
                        <div className="flex items-center gap-1 text-slate-500 truncate">
                          <span className="font-semibold text-slate-700">End:</span>
                          <span className="truncate">{ord.end_location || 'Delivery Address'}</span>
                        </div>
                      </div>
                    </td>

                    {/* Tracking Actions */}
                    <td className="py-3 px-3 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        {canUpdateLocation && (
                          <button
                            onClick={() => handleOpenLocationModal(ord)}
                            className="px-2.5 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-lg text-xs font-bold transition-all flex items-center gap-1"
                            title="Update current checkpoint or location"
                          >
                            <Navigation className="w-3 h-3 text-emerald-600" />
                            Update Hub
                          </button>
                        )}
                        <button
                          onClick={() => handleViewOrder(ord.id)}
                          className="p-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg transition-all"
                          title="View Full Tracking Timeline"
                        >
                          <History className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* MODAL 1: CREATE NEW ORDER (With Start, Current, End Locations) */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-xl w-full p-6 shadow-2xl border border-slate-100 max-h-[92vh] overflow-y-auto animate-fade-in space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                <Plus className="w-5 h-5 text-emerald-600" />
                Create New Order & Initiate Tracking
              </h2>
              <button onClick={() => setShowCreateModal(false)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateOrderSubmit} className="space-y-4 text-xs">
              {/* Customer selection */}
              <div>
                <label className="block font-bold text-slate-700 mb-1">Select Customer *</label>
                <select
                  required
                  value={newOrder.customer_id}
                  onChange={(e) => handleCustomerSelect(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-800 focus:outline-none focus:border-emerald-600"
                >
                  <option value="">-- Choose Customer Account --</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.customer_code}) • {c.phone} {c.city ? `• ${c.city}` : ''}
                    </option>
                  ))}
                </select>
              </div>

              {/* Order Date, Shipping Date, Email, Contact & Address */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Order Date</label>
                  <input
                    type="date"
                    value={newOrder.order_date}
                    onChange={(e) => setNewOrder({ ...newOrder, order_date: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-800 focus:outline-none focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Shipping Date</label>
                  <input
                    type="date"
                    value={newOrder.shipping_date}
                    onChange={(e) => setNewOrder({ ...newOrder, shipping_date: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-800 focus:outline-none focus:border-emerald-600"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Email</label>
                  <input
                    type="email"
                    value={newOrder.customer_email}
                    onChange={(e) => setNewOrder({ ...newOrder, customer_email: e.target.value })}
                    placeholder="customer@example.com"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:outline-none focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Contact</label>
                  <input
                    type="text"
                    value={newOrder.customer_phone}
                    onChange={(e) => setNewOrder({ ...newOrder, customer_phone: e.target.value })}
                    placeholder="+91 9876543210"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:outline-none focus:border-emerald-600"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Address</label>
                <input
                  type="text"
                  value={newOrder.delivery_address}
                  onChange={(e) =>
                    setNewOrder({
                      ...newOrder,
                      delivery_address: e.target.value,
                      end_location: newOrder.end_location || e.target.value
                    })
                  }
                  placeholder="Full delivery / billing address"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:outline-none focus:border-emerald-600"
                />
              </div>

              {/* Product and Amount */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block font-bold text-slate-700 mb-1">Product / Service Name *</label>
                  <input
                    type="text"
                    required
                    value={newOrder.product_name}
                    onChange={(e) => setNewOrder({ ...newOrder, product_name: e.target.value })}
                    placeholder="e.g. Enterprise CRM Package"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:outline-none focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Quantity</label>
                  <input
                    type="number"
                    min="1"
                    value={newOrder.quantity}
                    onChange={(e) => setNewOrder({ ...newOrder, quantity: Number(e.target.value) })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:outline-none focus:border-emerald-600"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Product Details</label>
                <input
                  type="text"
                  value={newOrder.product_details}
                  onChange={(e) => setNewOrder({ ...newOrder, product_details: e.target.value })}
                  placeholder="Variant, specs, SKU, configuration..."
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:outline-none focus:border-emerald-600"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Total Payment ($) *</label>
                  <input
                    type="number"
                    required
                    min="0"
                    value={newOrder.order_amount}
                    onChange={(e) => setNewOrder({ ...newOrder, order_amount: Number(e.target.value) })}
                    placeholder="e.g. 50000"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:outline-none focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Deposit ($)</label>
                  <input
                    type="number"
                    min="0"
                    value={newOrder.deposit_amount}
                    onChange={(e) => setNewOrder({ ...newOrder, deposit_amount: Number(e.target.value) })}
                    placeholder="e.g. 15000"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:outline-none focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Due Balance ($)</label>
                  <input
                    type="text"
                    readOnly
                    value={`$${Math.max(0, Number(newOrder.order_amount || 0) - Number(newOrder.deposit_amount || 0)).toLocaleString()}`}
                    className="w-full px-3 py-2 bg-slate-100 border border-slate-200 rounded-xl text-xs font-mono font-bold text-rose-600 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Payment Method</label>
                  <select
                    value={newOrder.payment_method}
                    onChange={(e) => setNewOrder({ ...newOrder, payment_method: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-800 focus:outline-none focus:border-emerald-600"
                  >
                    <option value="Bank Transfer">Bank Transfer</option>
                    <option value="UPI">UPI</option>
                    <option value="Cash">Cash</option>
                    <option value="Card">Card</option>
                    <option value="Cheque">Cheque</option>
                    <option value="Online">Online</option>
                    <option value="Other">Other</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Payment Status</label>
                  <select
                    value={newOrder.payment_status}
                    onChange={(e) => setNewOrder({ ...newOrder, payment_status: e.target.value as any })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-800 focus:outline-none focus:border-emerald-600"
                  >
                    <option value="Paid">Paid</option>
                    <option value="Pending">Pending</option>
                    <option value="Partial">Partial</option>
                  </select>
                </div>
              </div>

              <label className="flex items-center gap-2 p-3 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer">
                <input
                  type="checkbox"
                  checked={newOrder.invoice_sent}
                  onChange={(e) => setNewOrder({ ...newOrder, invoice_sent: e.target.checked })}
                  className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                />
                <span className="text-xs font-bold text-slate-700">Invoice already sent to customer</span>
              </label>

              {/* 3 LOCATIONS SECTION */}
              <div className="p-3 bg-emerald-50/50 rounded-xl border border-emerald-200/80 space-y-3">
                <div className="text-xs font-bold text-emerald-900 flex items-center gap-1.5">
                  <Navigation className="w-4 h-4 text-emerald-600" />
                  Define 3-Point Tracking Locations
                </div>

                {/* 1. Start Location */}
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    🟢 1. Start Location (Initiate / Origin Hub) *
                  </label>
                  <input
                    type="text"
                    required
                    value={newOrder.start_location}
                    onChange={(e) => setNewOrder({ ...newOrder, start_location: e.target.value })}
                    placeholder="e.g. New York Logistics Center (Warehouse A)"
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-medium focus:outline-none focus:border-emerald-600"
                  />
                </div>

                {/* 2. End Location */}
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    🏁 2. End Location (Delivery Destination / Customer Address) *
                  </label>
                  <input
                    type="text"
                    required
                    value={newOrder.end_location}
                    onChange={(e) => setNewOrder({ ...newOrder, end_location: e.target.value })}
                    placeholder="e.g. 742 Evergreen Terrace, New York, NY (Customer Doorstep)"
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-medium focus:outline-none focus:border-emerald-600"
                  />
                </div>

                {/* 3. Current Location */}
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    📍 3. Current Checkpoint Location *
                  </label>
                  <input
                    type="text"
                    required
                    value={newOrder.current_location}
                    onChange={(e) => setNewOrder({ ...newOrder, current_location: e.target.value })}
                    placeholder="e.g. New York Logistics Center"
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-medium focus:outline-none focus:border-emerald-600"
                  />
                  <span className="text-[10px] text-slate-500 mt-0.5 block">
                    Initial order placement default matches Start location.
                  </span>
                </div>
              </div>

              {/* Status and Notes */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Fulfillment Status</label>
                  <select
                    value={newOrder.order_status}
                    onChange={(e) => setNewOrder({ ...newOrder, order_status: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-800 focus:outline-none focus:border-emerald-600"
                  >
                    {orderStatuses.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Expected Delivery Date</label>
                  <input
                    type="date"
                    value={newOrder.expected_delivery_date}
                    onChange={(e) => setNewOrder({ ...newOrder, expected_delivery_date: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-800 focus:outline-none focus:border-emerald-600"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Dispatch / Delivery Remarks</label>
                <textarea
                  rows={2}
                  value={newOrder.delivery_notes}
                  onChange={(e) => setNewOrder({ ...newOrder, delivery_notes: e.target.value })}
                  placeholder="Optional notes or instructions..."
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:outline-none focus:border-emerald-600"
                ></textarea>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="btn-secondary"
                >
                  Cancel
                </button>
                <button type="submit" className="btn-primary">
                  Create Order & Start Tracking
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: UPDATE CHECKPOINT / LOCATION MODAL (Admin Workflow) */}
      {showLocationModal && selectedOrder && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-slate-100 max-h-[92vh] overflow-y-auto animate-fade-in space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs font-bold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                    {selectedOrder.order_code}
                  </span>
                  <span className="text-xs text-slate-500 font-medium">
                    {selectedOrder.customer_name}
                  </span>
                </div>
                <h2 className="text-lg font-bold text-slate-900 mt-1 flex items-center gap-2">
                  <Navigation className="w-5 h-5 text-emerald-600" />
                  Update Order Location & Checkpoint
                </h2>
              </div>
              <button onClick={() => setShowLocationModal(false)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveLocationUpdate} className="space-y-4 text-xs">
              {/* Route Summary (Start ➔ End) */}
              <div className="bg-slate-50 p-3 rounded-xl border border-slate-200/80 space-y-2">
                <div className="text-[11px] font-bold text-slate-700 uppercase tracking-wider">
                  Configured Journey Route
                </div>
                <div className="grid grid-cols-2 gap-2 text-[11px]">
                  <div>
                    <label className="text-slate-500 block font-semibold">🟢 Start Location</label>
                    <input
                      type="text"
                      value={updateLocForm.start_location}
                      onChange={(e) => setUpdateLocForm({ ...updateLocForm, start_location: e.target.value })}
                      className="w-full mt-0.5 px-2 py-1 bg-white border border-slate-200 rounded-lg text-slate-800 text-[11px] font-medium"
                    />
                  </div>
                  <div>
                    <label className="text-slate-500 block font-semibold">🏁 End Location (Delivery)</label>
                    <input
                      type="text"
                      value={updateLocForm.end_location}
                      onChange={(e) => setUpdateLocForm({ ...updateLocForm, end_location: e.target.value })}
                      className="w-full mt-0.5 px-2 py-1 bg-white border border-slate-200 rounded-lg text-slate-800 text-[11px] font-medium"
                    />
                  </div>
                </div>
              </div>

              {/* NEW CURRENT LOCATION / CHECKPOINT */}
              <div className="p-3 bg-emerald-50/60 rounded-xl border border-emerald-200 space-y-2">
                <label className="block font-bold text-emerald-950">
                  📍 Current Checkpoint Location *
                </label>
                <input
                  type="text"
                  required
                  value={updateLocForm.current_location}
                  onChange={(e) => setUpdateLocForm({ ...updateLocForm, current_location: e.target.value })}
                  placeholder="e.g. Chicago Distribution Center"
                  className="w-full px-3 py-2 bg-white border border-emerald-300 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                />

                {/* Quick Checkpoint Buttons */}
                <div className="pt-1">
                  <span className="text-[10px] font-bold text-emerald-800 block mb-1">
                    Quick Checkpoint Suggestions:
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => applyQuickCheckpoint('Highway Cargo Checkpoint 1', 'In Transit')}
                      className="px-2 py-0.5 rounded-md bg-white border border-emerald-200 text-emerald-800 text-[10px] font-semibold hover:bg-emerald-100"
                    >
                      🚚 Highway Transit Hub
                    </button>
                    <button
                      type="button"
                      onClick={() => applyQuickCheckpoint('Local City Sorting Terminal', 'Reached Local Hub')}
                      className="px-2 py-0.5 rounded-md bg-white border border-emerald-200 text-emerald-800 text-[10px] font-semibold hover:bg-emerald-100"
                    >
                      🏢 Local City Hub
                    </button>
                    <button
                      type="button"
                      onClick={() => applyQuickCheckpoint('Local Delivery Partner Van (Out for Delivery)', 'Out for Delivery')}
                      className="px-2 py-0.5 rounded-md bg-white border border-emerald-200 text-emerald-800 text-[10px] font-semibold hover:bg-emerald-100"
                    >
                      🛵 Out for Delivery
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        applyQuickCheckpoint(
                          updateLocForm.end_location || 'Customer Delivery Address',
                          'Delivered'
                        )
                      }
                      className="px-2 py-0.5 rounded-md bg-emerald-700 text-white text-[10px] font-bold hover:bg-emerald-800"
                    >
                      ✅ Delivered at End Location
                    </button>
                  </div>
                </div>
              </div>

              {/* Status and Payment */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Fulfillment Status</label>
                  <select
                    value={updateLocForm.order_status}
                    onChange={(e) => setUpdateLocForm({ ...updateLocForm, order_status: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-800 focus:outline-none focus:border-emerald-600"
                  >
                    {orderStatuses.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Payment Status</label>
                  <select
                    value={updateLocForm.payment_status}
                    onChange={(e) => setUpdateLocForm({ ...updateLocForm, payment_status: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-800 focus:outline-none focus:border-emerald-600"
                  >
                    <option value="Paid">Paid</option>
                    <option value="Pending">Pending</option>
                    <option value="Partial">Partial</option>
                    <option value="Refunded">Refunded</option>
                  </select>
                </div>
              </div>

              {/* Payment, Deposit, Due Balance & Shipping Date */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Total Payment ($)</label>
                  <input
                    type="number"
                    min="0"
                    value={updateLocForm.order_amount}
                    onChange={(e) => setUpdateLocForm({ ...updateLocForm, order_amount: Number(e.target.value) })}
                    className="w-full px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:outline-none focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Deposit ($)</label>
                  <input
                    type="number"
                    min="0"
                    value={updateLocForm.deposit_amount}
                    onChange={(e) => setUpdateLocForm({ ...updateLocForm, deposit_amount: Number(e.target.value) })}
                    className="w-full px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:outline-none focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Due Balance</label>
                  <input
                    type="text"
                    readOnly
                    value={`$${Math.max(0, Number(updateLocForm.order_amount || 0) - Number(updateLocForm.deposit_amount || 0)).toLocaleString()}`}
                    className="w-full px-2.5 py-2 bg-slate-100 border border-slate-200 rounded-xl text-xs font-mono font-bold text-rose-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Payment Method</label>
                  <select
                    value={updateLocForm.payment_method}
                    onChange={(e) => setUpdateLocForm({ ...updateLocForm, payment_method: e.target.value })}
                    className="w-full px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-800 focus:outline-none focus:border-emerald-600"
                  >
                    <option value="Bank Transfer">Bank Transfer</option>
                    <option value="UPI">UPI</option>
                    <option value="Cash">Cash</option>
                    <option value="Card">Card</option>
                    <option value="Cheque">Cheque</option>
                    <option value="Online">Online</option>
                    <option value="Other">Other</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Email</label>
                  <input
                    type="email"
                    value={updateLocForm.customer_email}
                    onChange={(e) => setUpdateLocForm({ ...updateLocForm, customer_email: e.target.value })}
                    className="w-full px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:outline-none focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Contact</label>
                  <input
                    type="text"
                    value={updateLocForm.customer_phone}
                    onChange={(e) => setUpdateLocForm({ ...updateLocForm, customer_phone: e.target.value })}
                    className="w-full px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:outline-none focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Shipping Date</label>
                  <input
                    type="date"
                    value={updateLocForm.shipping_date}
                    onChange={(e) => setUpdateLocForm({ ...updateLocForm, shipping_date: e.target.value })}
                    className="w-full px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:outline-none focus:border-emerald-600"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Delivery Address</label>
                  <input
                    type="text"
                    value={updateLocForm.delivery_address}
                    onChange={(e) => setUpdateLocForm({ ...updateLocForm, delivery_address: e.target.value })}
                    className="w-full px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:outline-none focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Product Details</label>
                  <input
                    type="text"
                    value={updateLocForm.product_details}
                    onChange={(e) => setUpdateLocForm({ ...updateLocForm, product_details: e.target.value })}
                    className="w-full px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:outline-none focus:border-emerald-600"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 p-3 rounded-xl border border-sky-200 bg-sky-50/60 cursor-pointer">
                <input
                  type="checkbox"
                  checked={updateLocForm.invoice_sent}
                  onChange={(e) => setUpdateLocForm({ ...updateLocForm, invoice_sent: e.target.checked })}
                  className="rounded border-slate-300 text-sky-600 focus:ring-sky-500"
                />
                <span className="text-xs font-bold text-slate-700">Invoice sent to customer</span>
              </label>

              {/* Checkpoint Remarks */}
              <div>
                <label className="block font-bold text-slate-700 mb-1">Checkpoint Remarks / Audit Note</label>
                <textarea
                  rows={2}
                  value={updateLocForm.remarks}
                  onChange={(e) => setUpdateLocForm({ ...updateLocForm, remarks: e.target.value })}
                  placeholder="e.g. Consignment scanned at terminal. Dispatched to local delivery unit."
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:outline-none focus:border-emerald-600"
                ></textarea>
                <span className="text-[10px] text-slate-400 mt-0.5 block">
                  This checkpoint will be permanently recorded in the order tracking history timeline.
                </span>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowLocationModal(false)}
                  className="btn-secondary"
                >
                  Cancel
                </button>
                <button type="submit" className="btn-primary">
                  Save Checkpoint to History
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 3: ORDER DETAILS & COMPLETE 3-LOCATION TRACKING TIMELINE */}
      {selectedOrder && !showLocationModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full p-6 shadow-2xl border border-slate-100 max-h-[92vh] overflow-y-auto animate-fade-in space-y-5">
            {/* Modal Header */}
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs font-bold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                    {selectedOrder.order_code}
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800">
                    {selectedOrder.order_status}
                  </span>
                </div>
                <h2 className="text-xl font-extrabold text-slate-900 mt-1">
                  {selectedOrder.product_name}
                </h2>
              </div>
              <button
                onClick={() => setSelectedOrder(null)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* VISUAL 3-STAGE PROGRESS ROUTE STEPPER */}
            {(() => {
              const st = selectedOrder.order_status;
              const isDelivered = st === 'Delivered';
              const isHoldOrCancelled = st === 'On Hold' || st === 'Cancelled';
              const progressPct = isDelivered
                ? 100
                : st === 'Out for Delivery'
                  ? 78
                  : ['Dispatched', 'In Transit', 'Reached Local Hub'].includes(st)
                    ? 50
                    : ['Order Placed', 'Processing', 'Confirmed'].includes(st)
                      ? 18
                      : 50;
              const lineColor =
                st === 'Cancelled'
                  ? 'bg-red-500'
                  : st === 'On Hold'
                    ? 'bg-amber-500'
                    : 'bg-emerald-600';

              return (
                <div className="bg-emerald-50/70 p-4 rounded-2xl border border-emerald-200 space-y-3.5">
                  <div className="text-xs font-bold text-emerald-950 flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5">
                      <Truck className="w-4 h-4 text-emerald-600" />
                      3-Location Journey Route
                    </span>
                    <div className="flex items-center gap-2">
                      <span
                        className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${
                          st === 'Cancelled'
                            ? 'bg-red-50 text-red-700 border-red-200'
                            : st === 'On Hold'
                              ? 'bg-amber-50 text-amber-800 border-amber-200'
                              : 'bg-white text-emerald-700 border-emerald-200'
                        }`}
                      >
                        {selectedOrder.order_status}
                      </span>
                    </div>
                  </div>

                  {/* Connected Route Progress Track */}
                  <div className="hidden sm:block px-6 pt-1 pb-0.5">
                    <div className="relative flex items-center justify-between">
                      {/* Background track */}
                      <div className="absolute left-0 right-0 top-1/2 -translate-y-1/2 h-1.5 bg-emerald-200/70 rounded-full" />
                      {/* Active progress line */}
                      <div
                        className={`absolute left-0 top-1/2 -translate-y-1/2 h-1.5 rounded-full transition-all duration-500 ${lineColor}`}
                        style={{ width: `${progressPct}%` }}
                      />
                      {/* Node 1: Start */}
                      <div className="relative z-10 w-4 h-4 rounded-full bg-emerald-600 border-2 border-white shadow-xs" title="Start Location" />
                      {/* Node 2: Current */}
                      <div
                        className={`relative z-10 w-5 h-5 rounded-full border-2 border-white shadow-sm flex items-center justify-center ${lineColor}`}
                        title="Current Checkpoint"
                      >
                        {!isDelivered && !isHoldOrCancelled && (
                          <span className="absolute inset-0 rounded-full bg-emerald-500 animate-ping opacity-40" />
                        )}
                        <span className="w-2 h-2 rounded-full bg-white relative z-10" />
                      </div>
                      {/* Node 3: End */}
                      <div
                        className={`relative z-10 w-4 h-4 rounded-full border-2 border-white shadow-xs ${
                          isDelivered ? 'bg-emerald-600' : 'bg-slate-300'
                        }`}
                        title="Delivery Destination"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 relative text-xs">
                    {/* 1. Start */}
                    <button
                      type="button"
                      disabled={!canUpdateLocation}
                      onClick={() => canUpdateLocation && handleOpenLocationModal(selectedOrder)}
                      className="text-left bg-white p-2.5 rounded-xl border border-emerald-200 shadow-2xs hover:border-emerald-400 transition-all disabled:cursor-default"
                    >
                      <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 flex items-center gap-1">
                        <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                        1. Start Location (Origin)
                      </div>
                      <div className="font-bold text-slate-800 mt-1 truncate">
                        {selectedOrder.start_location || 'Central Warehouse'}
                      </div>
                      <div className="text-[10px] text-slate-400">Order Initiated</div>
                    </button>

                    {/* 2. Current Checkpoint */}
                    <button
                      type="button"
                      disabled={!canUpdateLocation}
                      onClick={() => canUpdateLocation && handleOpenLocationModal(selectedOrder)}
                      className={`text-left text-white p-2.5 rounded-xl shadow-xs ring-2 transition-all disabled:cursor-default ${
                        st === 'Cancelled'
                          ? 'bg-red-600 ring-red-400/40 hover:bg-red-700'
                          : st === 'On Hold'
                            ? 'bg-amber-600 ring-amber-400/40 hover:bg-amber-700'
                            : 'bg-emerald-600 ring-emerald-500/30 hover:bg-emerald-700'
                      }`}
                    >
                      <div className="text-[10px] font-bold uppercase tracking-wider text-white/90 flex items-center gap-1">
                        <MapPin className="w-3 h-3 text-white" />
                        2. Current Checkpoint
                      </div>
                      <div className="font-bold text-white mt-1 truncate">
                        {selectedOrder.current_location}
                      </div>
                      <div className="text-[10px] text-white/85">
                        Updated: {parseUtcAwareDate(selectedOrder.last_location_update).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </div>
                    </button>

                    {/* 3. End */}
                    <button
                      type="button"
                      disabled={!canUpdateLocation}
                      onClick={() => canUpdateLocation && handleOpenLocationModal(selectedOrder)}
                      className={`text-left p-2.5 rounded-xl border shadow-2xs transition-all disabled:cursor-default ${
                        isDelivered
                          ? 'bg-emerald-100/70 border-emerald-400'
                          : 'bg-white border-emerald-200 hover:border-emerald-400'
                      }`}
                    >
                      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1">
                        <Flag className={`w-2.5 h-2.5 ${isDelivered ? 'text-emerald-700' : 'text-slate-600'}`} />
                        3. End Location (Delivery)
                      </div>
                      <div className="font-bold text-slate-800 mt-1 truncate">
                        {selectedOrder.end_location || 'Customer Delivery Address'}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        {isDelivered ? 'Delivered' : 'Destination'}
                      </div>
                    </button>
                  </div>
                </div>
              );
            })()}

            {/* Quick Meta Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs bg-slate-50 p-4 rounded-xl border border-slate-100">
              <div>
                <span className="text-slate-400 font-semibold block text-[11px]">Customer Name</span>
                <span className="font-bold text-slate-900">{selectedOrder.customer_name}</span>
                <div className="font-mono text-slate-500 text-[10px]">{selectedOrder.customer_phone || '—'}</div>
                <div className="text-slate-500 text-[10px] truncate">{selectedOrder.customer_email || '—'}</div>
              </div>
              <div>
                <span className="text-slate-400 font-semibold block text-[11px]">Payment Breakdown</span>
                <span className="font-mono font-bold text-emerald-700 text-sm">
                  Total: ${Number(selectedOrder.order_amount || 0).toLocaleString()}
                </span>
                <div className="text-[10px] text-slate-600 font-mono">
                  Deposit: ${Number(selectedOrder.deposit_amount ?? (selectedOrder.payment_status === 'Paid' ? selectedOrder.order_amount : 0)).toLocaleString()}
                </div>
                <div className="text-[10px] text-rose-600 font-mono font-bold">
                  Due: ${Number(selectedOrder.due_balance ?? Math.max(0, Number(selectedOrder.order_amount || 0) - Number(selectedOrder.deposit_amount ?? (selectedOrder.payment_status === 'Paid' ? selectedOrder.order_amount : 0)))).toLocaleString()}
                </div>
              </div>
              <div>
                <span className="text-slate-400 font-semibold block text-[11px]">Dates & Method</span>
                <div className="text-slate-700 font-medium">
                  Order: {selectedOrder.order_date ? new Date(selectedOrder.order_date).toLocaleDateString() : '—'}
                </div>
                <div className="text-slate-700 font-medium">
                  Ship: {selectedOrder.shipping_date ? new Date(selectedOrder.shipping_date).toLocaleDateString() : 'Not Scheduled'}
                </div>
                <div className="text-slate-500 text-[10px]">
                  Method: {selectedOrder.payment_method || 'Bank Transfer'} ({selectedOrder.payment_status})
                </div>
              </div>
              <div>
                <span className="text-slate-400 font-semibold block text-[11px]">Product & Address</span>
                <div className="font-medium text-slate-800 truncate">{selectedOrder.product_name} (Qty {selectedOrder.quantity})</div>
                {selectedOrder.product_details && (
                  <div className="text-[10px] text-slate-500 truncate">{selectedOrder.product_details}</div>
                )}
                <div className="text-[10px] text-slate-500 truncate" title={selectedOrder.delivery_address || selectedOrder.end_location}>
                  {selectedOrder.delivery_address || selectedOrder.end_location || '—'}
                </div>
                <div className="text-[10px] text-slate-400">
                  Staff: {selectedOrder.assigned_staff_name || 'Unassigned'}
                </div>
              </div>
            </div>

            {/* Manual Location Tracking Timeline (Audit-Proof History) */}
            <div>
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <History className="w-4 h-4 text-emerald-600" />
                  Checkpoint History Timeline (Audit Log)
                </h3>
                {canUpdateLocation && (
                  <button
                    onClick={() => handleOpenLocationModal(selectedOrder)}
                    className="text-xs font-bold text-emerald-700 hover:text-emerald-800 flex items-center gap-1 px-3 py-1 bg-emerald-50 hover:bg-emerald-100 rounded-lg border border-emerald-200 transition-all"
                  >
                    <Navigation className="w-3.5 h-3.5" />
                    + Update Checkpoint
                  </button>
                )}
              </div>

              <div className="space-y-4 relative">
                {loadingTracking ? (
                  <p className="text-xs text-slate-400 pl-9">Loading checkpoint history...</p>
                ) : trackingHistory.length === 0 ? (
                  <p className="text-xs text-slate-400 pl-9">No checkpoints recorded yet.</p>
                ) : (
                  trackingHistory.map((trk, idx) => {
                    const isLatest = idx === 0;
                    const hasNext = idx < trackingHistory.length - 1;
                    const isActivating = activatingCheckpointId === trk.id;
                    return (
                      <div key={trk.id} className="relative pl-9 text-xs">
                        {/* Connecting vertical line strictly between dot center and next dot center */}
                        {hasNext && (
                          <div
                            className={`absolute left-[13px] top-5 -bottom-[26px] w-[2px] z-0 rounded-full ${
                              isLatest
                                ? 'bg-gradient-to-b from-emerald-500 via-emerald-400 to-emerald-300'
                                : 'bg-emerald-200'
                            }`}
                          />
                        )}

                        {/* Interactive Timeline Node */}
                        <button
                          type="button"
                          disabled={!canUpdateLocation}
                          onClick={() =>
                            canUpdateLocation &&
                            handleOpenLocationModal(
                              selectedOrder,
                              isLatest ? undefined : trk.location,
                              isLatest ? undefined : trk.order_status
                            )
                          }
                          title={
                            canUpdateLocation
                              ? isLatest
                                ? 'Update active checkpoint'
                                : `Click to update using "${trk.location}"`
                              : trk.location
                          }
                          className="absolute left-1 top-2.5 w-5 h-5 flex items-center justify-center z-10 rounded-full transition-transform hover:scale-110 disabled:cursor-default disabled:hover:scale-100"
                        >
                          {isLatest && (
                            <span className="absolute inset-0 rounded-full bg-emerald-400 animate-ping opacity-45" />
                          )}
                          {isLatest ? (
                            <span className="relative w-4 h-4 rounded-full bg-emerald-600 border-2 border-white ring-4 ring-emerald-100 flex items-center justify-center">
                              <span className="w-1.5 h-1.5 rounded-full bg-white" />
                            </span>
                          ) : (
                            <span className="relative w-4 h-4 rounded-full bg-white border-2 border-emerald-500 flex items-center justify-center shadow-2xs">
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                            </span>
                          )}
                        </button>

                        <div
                          className={`rounded-xl p-3 border transition-colors ${
                            isLatest
                              ? 'bg-emerald-50/50 border-emerald-200'
                              : 'bg-white border-slate-100 hover:border-emerald-200'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2 font-bold text-slate-900">
                            <span className="flex items-center gap-1.5 min-w-0">
                              <MapPin className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                              <span className="truncate">{trk.location}</span>
                              {isLatest && (
                                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-emerald-600 text-white shrink-0">
                                  Active
                                </span>
                              )}
                            </span>
                            <span className="text-[11px] text-slate-400 font-normal shrink-0">
                              {parseUtcAwareDate(trk.recorded_at).toLocaleString([], {
                                month: 'short',
                                day: 'numeric',
                                hour: '2-digit',
                                minute: '2-digit'
                              })}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 mt-1">
                            <span className="text-[11px] font-semibold text-emerald-700">
                              Status: {trk.order_status}
                            </span>
                            {canUpdateLocation && (
                              <div className="flex items-center gap-2 shrink-0">
                                {!isLatest && (
                                  <button
                                    type="button"
                                    disabled={isActivating}
                                    onClick={() => handleActivateCheckpoint(trk)}
                                    className="text-[11px] font-bold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 px-2 py-0.5 rounded-md transition-colors"
                                  >
                                    {isActivating ? 'Updating...' : 'Set Active'}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleOpenLocationModal(
                                      selectedOrder,
                                      isLatest ? undefined : trk.location,
                                      isLatest ? undefined : trk.order_status
                                    )
                                  }
                                  className="text-[11px] font-bold text-emerald-700 hover:text-emerald-900 hover:underline flex items-center gap-1"
                                >
                                  <Navigation className="w-3 h-3" />
                                  {isLatest ? 'Update Hub' : 'Edit & Update'}
                                </button>
                              </div>
                            )}
                          </div>

                          {trk.remarks && (
                            <p className="text-slate-600 text-[11px] mt-1.5 bg-slate-50 p-2 rounded-lg border border-slate-100">
                              {trk.remarks}
                            </p>
                          )}
                          <div className="text-[10px] text-slate-400 mt-1">
                            Recorded by: {trk.updated_by_name || 'Admin'}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
