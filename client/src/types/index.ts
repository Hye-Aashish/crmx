export interface User {
  id: string;
  name: string;
  email: string;
  role: string;
  permissions?: string[];
  phone?: string;
  avatar?: string;
  status: string;
}

export interface Role {
  id: string;
  name: string;
  slug: string;
  description?: string;
  color?: string;
  is_system: number;
  permissions: string[];
  user_count?: number;
  created_at?: string;
}

export interface PermissionDef {
  id: string;
  name: string;
  description: string;
  category: string;
}

export interface FunnelStage {
  id: string;
  name: string;
  order_index: number;
  color: string;
  is_active: number;
  lead_count?: number;
  total_deal_value?: number;
}

export interface LeadSource {
  id: string;
  name: string;
  icon?: string;
  is_active: number;
}

export interface LeadTag {
  id: string;
  name: string;
  color: string;
  is_active?: number;
  lead_count?: number;
  created_at?: string;
}

export interface Lead {
  id: string;
  lead_code: string;
  customer_name: string;
  phone: string;
  phone_normalized: string;
  alternate_phone?: string;
  email?: string;
  company_name?: string;
  city?: string;
  lead_source: string;
  campaign_name?: string;
  assigned_agent_id?: string;
  assigned_agent_name?: string;
  created_by?: string;
  created_by_name?: string;
  created_by_role?: string;
  stage_id: string;
  stage_name?: string;
  stage_color?: string;
  priority: 'Low' | 'Medium' | 'High' | 'Urgent';
  conversion_likelihood: 'Low' | 'Medium' | 'High';
  estimated_deal_value: number;
  is_converted: number;
  converted_customer_id?: string;
  converted_at?: string;
  converted_by?: string;
  lost_reason?: string;
  next_followup_at?: string;
  last_contacted_at?: string;
  notes?: string;
  tags?: LeadTag[];
  created_at: string;
  updated_at: string;
}

export interface LeadActivity {
  id: string;
  lead_id: string;
  activity_type: 'call' | 'whatsapp' | 'email' | 'meeting' | 'note' | 'status_change' | 'agent_assignment' | 'stage_change' | 'system';
  title: string;
  notes?: string;
  outcome?: string;
  user_id?: string;
  user_name?: string;
  created_at: string;
}

export interface FollowUp {
  id: string;
  lead_id?: string;
  customer_id?: string;
  lead_name?: string;
  lead_phone?: string;
  lead_code?: string;
  customer_name?: string;
  customer_phone?: string;
  customer_code?: string;
  assigned_user_id: string;
  assigned_user_name?: string;
  scheduled_at: string;
  purpose: string;
  notes?: string;
  status: 'pending' | 'completed' | 'rescheduled' | 'cancelled';
  completed_at?: string;
  outcome?: string;
  created_at: string;
  tags?: LeadTag[];
}

export interface Customer {
  id: string;
  customer_code: string;
  name: string;
  phone: string;
  phone_normalized: string;
  alternate_phone?: string;
  email?: string;
  company?: string;
  city?: string;
  address?: string;
  linked_lead_id?: string;
  original_lead_code?: string;
  original_lead_source?: string;
  assigned_agent_id?: string;
  assigned_agent_name?: string;
  created_by?: string;
  created_by_name?: string;
  created_by_role?: string;
  total_orders: number;
  total_order_value: number;
  latest_order_date?: string;
  latest_order_status?: string;
  notes?: string;
  created_at: string;
  linked_orders?: Order[];
}

export interface Order {
  id: string;
  order_code: string;
  customer_id: string;
  customer_name: string;
  customer_phone: string;
  customer_phone_normalized: string;
  customer_code?: string;
  customer_email?: string;
  customer_address?: string;
  delivery_address?: string;
  order_date: string;
  product_name: string;
  product_details?: string;
  quantity: number;
  order_amount: number;
  payment_status: 'Pending' | 'Partial' | 'Paid' | 'Refunded';
  payment_method?: string;
  deposit_amount?: number;
  due_balance?: number;
  shipping_date?: string;
  invoice_sent?: number;
  order_status: string;
  start_location: string;
  current_location: string;
  end_location: string;
  last_location_update: string;
  expected_delivery_date?: string;
  delivery_notes?: string;
  assigned_staff_id?: string;
  assigned_staff_name?: string;
  created_at: string;
}

export interface OrderTracking {
  id: string;
  order_id: string;
  order_status: string;
  location: string;
  remarks?: string;
  is_manual: number;
  courier_reference?: string;
  updated_by_id?: string;
  updated_by_name?: string;
  recorded_at: string;
}

export interface DashboardMetrics {
  totalLeads: number;
  newLeads?: number;
  hotLeads?: number;
  totalCalls?: number;
  newLeadCalls?: number;
  followUpCalls?: number;
  leadInvoicesSent?: number;
  pendingFollowUps: number;
  overdueFollowUpsCount: number;
  invoicesSent: number;
  invoicesPending: number;
  duePayments: number;
  duePaymentAmount: number;
  totalOrders: number;
  totalRevenue: number;
  convertedLeads?: number;
  conversionRate?: string;
}

export interface ScoreWeights {
  leadGenerated: number;
  callConnected: number;
  followupCompleted: number;
  taskCompleted: number;
  leadConverted: number;
  overduePenalty: number;
}

export interface EmployeeOverviewStats {
  totalActiveEmployees: number;
  onlineEmployeesNow: number;
  totalLeadsGenerated: number;
  totalLeadsAssigned: number;
  totalLeadsPending: number;
  totalLeadsFollowedUp: number;
  totalLeadsConverted: number;
  totalCallsMade: number;
  totalConnectedCalls: number;
  totalMissedCalls: number;
  totalTasksCompleted: number;
  totalPendingTasks: number;
  overdueTasks: number;
  totalMeetingsScheduled: number;
  totalMeetingsCompleted: number;
}

export interface EmployeeMetric {
  employeeId: string;
  employeeCode: string;
  name: string;
  email: string;
  role: string;
  department: string;
  designation: string;
  avatar?: string;
  status: string;
  isOnline: boolean;
  lastSeenAt: string | null;
  lastActivity: string;
  lastActivityAt: string | null;
  leadsGenerated: number;
  leadsAssigned: number;
  callsMade: number;
  connectedCalls: number;
  missedCalls: number;
  followupsCompleted: number;
  pendingLeads: number;
  convertedLeads: number;
  tasksCompleted: number;
  pendingTasks: number;
  overdueTasks: number;
  meetingsScheduled: number;
  meetingsCompleted: number;
  conversionRate: number;
  productivityScore: number;
}

export interface AuthorizedEmployee {
  id: string;
  name: string;
  email: string;
  role: string;
  department: string;
  designation: string;
  avatar?: string;
  status: string;
  online: boolean;
  lastSeenAt: string | null;
  lastAction?: string;
}

export interface ActivityTimelineItem {
  id: string;
  userId: string;
  employeeName: string;
  action: string;
  activityType: string;
  entityType: string;
  entityId: string;
  description: string;
  previousData?: any;
  updatedData?: any;
  metadata?: any;
  timestamp: string;
}

export interface TaskItem {
  id: string;
  title: string;
  description?: string;
  priority: 'Low' | 'Medium' | 'High' | 'Urgent';
  status: 'pending' | 'in_progress' | 'completed' | 'cancelled';
  due_date?: string;
  assigned_to: string;
  assigned_to_name?: string;
  created_by?: string;
  lead_id?: string;
  lead_name?: string;
  lead_code?: string;
  customer_id?: string;
  customer_name?: string;
  completed_at?: string;
  created_at: string;
}

