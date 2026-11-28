const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

function getHeaders() {
  const token = localStorage.getItem('crmx_token');
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {})
  };
}

/** Drop empty / undefined params so URLSearchParams never sends "undefined" */
function toQuery(params: Record<string, any> = {}): string {
  const cleaned: Record<string, string> = {};
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue;
    if (value === 'undefined' || value === 'null') continue;
    cleaned[key] = String(value);
  }
  return new URLSearchParams(cleaned).toString();
}

async function handleResponse(res: Response, isAuthRequest = false) {
  if (res.status === 401) {
    if (!isAuthRequest) {
      localStorage.removeItem('crmx_token');
      localStorage.removeItem('crmx_user');
      window.dispatchEvent(new Event('crmx:unauthorized'));
      throw new Error('Session expired. Please log in again.');
    }
    const authErr = await res.json().catch(() => ({}));
    throw new Error(authErr.error || 'Invalid email or password');
  }
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Request failed');
  }
  return data;
}

export const api = {
  // Auth
  login: async (creds: { email: string; password: string }) => {
    const res = await fetch(`${API_URL}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(creds)
    });
    return handleResponse(res, true);
  },
  getMe: async () => {
    const res = await fetch(`${API_URL}/auth/me`, { headers: getHeaders() });
    return handleResponse(res);
  },

  // Users
  getUsers: async () => {
    const res = await fetch(`${API_URL}/users`, { headers: getHeaders() });
    return handleResponse(res);
  },
  createUser: async (payload: any) => {
    const res = await fetch(`${API_URL}/users`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify(payload)
    });
    return handleResponse(res);
  },
  updateUserRole: async (id: string, role: string) => {
    const res = await fetch(`${API_URL}/users/${id}/role`, {
      method: 'PUT',
      headers: getHeaders(),
      body: JSON.stringify({ role })
    });
    return handleResponse(res);
  },
  deleteUser: async (id: string) => {
    const res = await fetch(`${API_URL}/users/${id}`, {
      method: 'DELETE',
      headers: getHeaders()
    });
    return handleResponse(res);
  },

  // Roles & Permissions
  getRoles: async () => {
    const res = await fetch(`${API_URL}/roles`, { headers: getHeaders() });
    return handleResponse(res);
  },
  getPermissions: async () => {
    const res = await fetch(`${API_URL}/permissions`, { headers: getHeaders() });
    return handleResponse(res);
  },
  createRole: async (payload: { name: string; slug?: string; description?: string; color?: string; permissions?: string[] }) => {
    const res = await fetch(`${API_URL}/roles`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify(payload)
    });
    return handleResponse(res);
  },
  updateRole: async (id: string, payload: { name?: string; description?: string; color?: string }) => {
    const res = await fetch(`${API_URL}/roles/${id}`, {
      method: 'PUT',
      headers: getHeaders(),
      body: JSON.stringify(payload)
    });
    return handleResponse(res);
  },
  updateRolePermissions: async (id: string, permissions: string[]) => {
    const res = await fetch(`${API_URL}/roles/${id}/permissions`, {
      method: 'PUT',
      headers: getHeaders(),
      body: JSON.stringify({ permissions })
    });
    return handleResponse(res);
  },
  deleteRole: async (id: string) => {
    const res = await fetch(`${API_URL}/roles/${id}`, {
      method: 'DELETE',
      headers: getHeaders()
    });
    return handleResponse(res);
  },

  // Sources & Stages
  getSources: async () => {
    const res = await fetch(`${API_URL}/sources`, { headers: getHeaders() });
    return handleResponse(res);
  },

  // Lead Tags
  getTags: async (all = false) => {
    const qs = all ? '?all=1' : '';
    const res = await fetch(`${API_URL}/tags${qs}`, { headers: getHeaders() });
    return handleResponse(res);
  },
  createTag: async (payload: { name: string; color?: string }) => {
    const res = await fetch(`${API_URL}/tags`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify(payload)
    });
    return handleResponse(res);
  },
  updateTag: async (id: string, payload: { name?: string; color?: string; is_active?: boolean | number }) => {
    const res = await fetch(`${API_URL}/tags/${id}`, {
      method: 'PUT',
      headers: getHeaders(),
      body: JSON.stringify(payload)
    });
    return handleResponse(res);
  },
  deleteTag: async (id: string) => {
    const res = await fetch(`${API_URL}/tags/${id}`, {
      method: 'DELETE',
      headers: getHeaders()
    });
    return handleResponse(res);
  },

  getFunnelStages: async () => {
    const res = await fetch(`${API_URL}/funnel/stages`, { headers: getHeaders() });
    return handleResponse(res);
  },
  createFunnelStage: async (payload: { name: string; color?: string }) => {
    const res = await fetch(`${API_URL}/funnel/stages`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify(payload)
    });
    return handleResponse(res);
  },
  updateFunnelStage: async (id: string, payload: { name: string; color?: string; order_index?: number }) => {
    const res = await fetch(`${API_URL}/funnel/stages/${id}`, {
      method: 'PUT',
      headers: getHeaders(),
      body: JSON.stringify(payload)
    });
    return handleResponse(res);
  },
  deleteFunnelStage: async (id: string, fallback_stage_id?: string) => {
    const res = await fetch(`${API_URL}/funnel/stages/${id}`, {
      method: 'DELETE',
      headers: getHeaders(),
      body: JSON.stringify({ fallback_stage_id })
    });
    return handleResponse(res);
  },
  updateFunnelStages: async (stages: any[]) => {
    const res = await fetch(`${API_URL}/funnel/stages/reorder`, {
      method: 'PUT',
      headers: getHeaders(),
      body: JSON.stringify({ stages })
    });
    return handleResponse(res);
  },

  // Leads
  getLeads: async (params: Record<string, any> = {}) => {
    const qs = toQuery(params);
    const res = await fetch(`${API_URL}/leads${qs ? `?${qs}` : ''}`, { headers: getHeaders() });
    return handleResponse(res);
  },
  getLeadById: async (id: string) => {
    const res = await fetch(`${API_URL}/leads/${id}`, { headers: getHeaders() });
    return handleResponse(res);
  },
  createLead: async (payload: any) => {
    const res = await fetch(`${API_URL}/leads`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify(payload)
    });
    return handleResponse(res);
  },
  updateLead: async (id: string, payload: any) => {
    const res = await fetch(`${API_URL}/leads/${id}`, {
      method: 'PUT',
      headers: getHeaders(),
      body: JSON.stringify(payload)
    });
    return handleResponse(res);
  },
  updateLeadTags: async (id: string, tag_ids: string[]) => {
    const res = await fetch(`${API_URL}/leads/${id}/tags`, {
      method: 'PUT',
      headers: getHeaders(),
      body: JSON.stringify({ tag_ids })
    });
    return handleResponse(res);
  },
  updateLeadStage: async (id: string, stage_id: string, lost_reason?: string) => {
    const res = await fetch(`${API_URL}/leads/${id}/stage`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify({ stage_id, lost_reason })
    });
    return handleResponse(res);
  },
  addLeadActivity: async (id: string, payload: any) => {
    const res = await fetch(`${API_URL}/leads/${id}/activity`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify(payload)
    });
    return handleResponse(res);
  },
  bulkAssignLeads: async (lead_ids: string[], agent_id: string) => {
    const res = await fetch(`${API_URL}/leads/bulk-assign`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify({ lead_ids, agent_id })
    });
    return handleResponse(res);
  },
  bulkStatusUpdate: async (lead_ids: string[], stage_id: string) => {
    const res = await fetch(`${API_URL}/leads/bulk-status`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify({ lead_ids, stage_id })
    });
    return handleResponse(res);
  },
  convertLeadToCustomer: async (id: string) => {
    const res = await fetch(`${API_URL}/leads/${id}/convert`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify({})
    });
    return handleResponse(res);
  },
  deleteLead: async (id: string) => {
    const res = await fetch(`${API_URL}/leads/${id}`, {
      method: 'DELETE',
      headers: getHeaders()
    });
    return handleResponse(res);
  },
  importLeads: async (payload: { leads: any[]; lead_source?: string; assigned_agent_id?: string; skip_duplicates?: boolean }) => {
    const res = await fetch(`${API_URL}/leads/import`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify(payload)
    });
    return handleResponse(res);
  },

  // Customers
  getCustomers: async (params: Record<string, any> = {}) => {
    const qs = toQuery(params);
    const res = await fetch(`${API_URL}/customers${qs ? `?${qs}` : ''}`, { headers: getHeaders() });
    return handleResponse(res);
  },
  getCustomerById: async (id: string) => {
    const res = await fetch(`${API_URL}/customers/${id}`, { headers: getHeaders() });
    return handleResponse(res);
  },
  createCustomer: async (payload: any) => {
    const res = await fetch(`${API_URL}/customers`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify(payload)
    });
    return handleResponse(res);
  },
  updateCustomer: async (id: string, payload: any) => {
    const res = await fetch(`${API_URL}/customers/${id}`, {
      method: 'PUT',
      headers: getHeaders(),
      body: JSON.stringify(payload)
    });
    return handleResponse(res);
  },

  // Orders & Tracking
  getOrders: async (params: Record<string, any> = {}) => {
    const qs = toQuery(params);
    const res = await fetch(`${API_URL}/orders${qs ? `?${qs}` : ''}`, { headers: getHeaders() });
    return handleResponse(res);
  },
  getOrderById: async (id: string) => {
    const res = await fetch(`${API_URL}/orders/${id}`, { headers: getHeaders() });
    return handleResponse(res);
  },
  createOrder: async (payload: any) => {
    const res = await fetch(`${API_URL}/orders`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify(payload)
    });
    return handleResponse(res);
  },
  updateOrderLocation: async (id: string, payload: {
    current_location?: string;
    start_location?: string;
    end_location?: string;
    order_status?: string;
    remarks?: string;
    payment_status?: string;
    invoice_sent?: boolean | number;
    customer_email?: string;
    customer_phone?: string;
    delivery_address?: string;
    product_details?: string;
    order_amount?: number;
    payment_method?: string;
    deposit_amount?: number;
    shipping_date?: string;
  }) => {
    const res = await fetch(`${API_URL}/orders/${id}/location`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify(payload)
    });
    return handleResponse(res);
  },

  // Follow-ups
  getFollowUps: async (params: Record<string, any> = {}) => {
    const todayStr = new Date().toISOString().split('T')[0];
    const queryParams: Record<string, string> = { client_date: todayStr, ...params };
    const qs = new URLSearchParams(queryParams).toString();
    const res = await fetch(`${API_URL}/follow-ups?${qs}`, { headers: getHeaders() });
    return handleResponse(res);
  },
  createFollowUp: async (payload: { lead_id?: string; customer_id?: string; assigned_user_id?: string; scheduled_at: string; purpose: string; notes?: string; tag_ids?: string[] }) => {
    const res = await fetch(`${API_URL}/follow-ups`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify(payload)
    });
    return handleResponse(res);
  },
  completeFollowUp: async (id: string, payload: any) => {
    const res = await fetch(`${API_URL}/follow-ups/${id}/complete`, {
      method: 'PUT',
      headers: getHeaders(),
      body: JSON.stringify(payload)
    });
    return handleResponse(res);
  },
  rescheduleFollowUp: async (id: string, payload: any) => {
    const res = await fetch(`${API_URL}/follow-ups/${id}/reschedule`, {
      method: 'PUT',
      headers: getHeaders(),
      body: JSON.stringify(payload)
    });
    return handleResponse(res);
  },
  updateFollowUpTags: async (id: string, tag_ids: string[]) => {
    const res = await fetch(`${API_URL}/follow-ups/${id}/tags`, {
      method: 'PUT',
      headers: getHeaders(),
      body: JSON.stringify({ tag_ids })
    });
    return handleResponse(res);
  },

  // Global Search
  search: async (q: string) => {
    const res = await fetch(`${API_URL}/search?q=${encodeURIComponent(q)}`, { headers: getHeaders() });
    return handleResponse(res);
  },

  // Analytics
  getAnalytics: async (range: string = '30d', from?: string, to?: string) => {
    const params = new URLSearchParams({ range });
    if (range === 'custom' && from && to) {
      params.set('from', from);
      params.set('to', to);
    }
    const res = await fetch(`${API_URL}/analytics/overview?${params.toString()}`, { headers: getHeaders() });
    return handleResponse(res);
  },

  // Employee Activity Tracking & Performance Monitoring
  getEmployeeAnalytics: async (params: Record<string, any> = {}) => {
    const qs = toQuery(params);
    const res = await fetch(`${API_URL}/employees/analytics${qs ? `?${qs}` : ''}`, { headers: getHeaders() });
    return handleResponse(res);
  },
  getEmployeeDetail: async (id: string, params: Record<string, any> = {}) => {
    const qs = toQuery(params);
    const res = await fetch(`${API_URL}/employees/${id}/activity${qs ? `?${qs}` : ''}`, { headers: getHeaders() });
    return handleResponse(res);
  },
  getActivityTimeline: async (params: Record<string, any> = {}) => {
    const qs = toQuery(params);
    const res = await fetch(`${API_URL}/employees/timeline${qs ? `?${qs}` : ''}`, { headers: getHeaders() });
    return handleResponse(res);
  },
  getEmployeeExport: async (params: Record<string, any> = {}) => {
    const qs = toQuery(params);
    const res = await fetch(`${API_URL}/employees/export${qs ? `?${qs}` : ''}`, { headers: getHeaders() });
    return handleResponse(res);
  },
  getTasks: async (params: Record<string, any> = {}) => {
    const qs = toQuery(params);
    const res = await fetch(`${API_URL}/tasks${qs ? `?${qs}` : ''}`, { headers: getHeaders() });
    return handleResponse(res);
  },
  createTask: async (payload: any) => {
    const res = await fetch(`${API_URL}/tasks`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify(payload)
    });
    return handleResponse(res);
  },
  updateTask: async (id: string, payload: any) => {
    const res = await fetch(`${API_URL}/tasks/${id}`, {
      method: 'PATCH',
      headers: getHeaders(),
      body: JSON.stringify(payload)
    });
    return handleResponse(res);
  },
  deleteTask: async (id: string) => {
    const res = await fetch(`${API_URL}/tasks/${id}`, {
      method: 'DELETE',
      headers: getHeaders()
    });
    return handleResponse(res);
  },
  sendHeartbeat: async (action?: string) => {
    const res = await fetch(`${API_URL}/auth/heartbeat`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify({ action })
    });
    if (!res.ok) return null;
    return res.json();
  },
  subscribeActivityStream: (
    onEvent: (eventName: string, data: any) => void,
    onStatusChange?: (connected: boolean) => void
  ): (() => void) => {
    const controller = new AbortController();
    let closed = false;

    const connect = async () => {
      const token = localStorage.getItem('crmx_token');
      if (!token || closed) return;

      try {
        const res = await fetch(`${API_URL}/activity-stream`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal
        });
        if (!res.ok || !res.body) {
          onStatusChange?.(false);
          return;
        }
        onStatusChange?.(true);

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (!closed) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          const blocks = buffer.split('\n\n');
          buffer = blocks.pop() || '';

          for (const block of blocks) {
            if (!block.trim() || block.startsWith(':')) continue;
            let eventName = 'message';
            let dataStr = '';
            for (const line of block.split('\n')) {
              if (line.startsWith('event:')) eventName = line.slice(6).trim();
              else if (line.startsWith('data:')) dataStr += line.slice(5).trim();
            }
            if (dataStr) {
              try {
                onEvent(eventName, JSON.parse(dataStr));
              } catch {
                // ignore malformed chunk
              }
            }
          }
        }
      } catch {
        // aborted or disconnected
      } finally {
        onStatusChange?.(false);
        if (!closed) {
          setTimeout(connect, 4000);
        }
      }
    };

    connect();
    return () => {
      closed = true;
      controller.abort();
    };
  }
};
