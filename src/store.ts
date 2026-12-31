import { supabase, isSupabaseConfigured } from './supabaseClient';
import { DEFAULT_SETTINGS, SEED_CATALOG, SEED_JOBS, SEED_SALES } from './seedData';
import type {
  CatalogItem,
  Expense,
  JobOrder,
  JobStatus,
  NewSalePayload,
  Sale,
  ShopSettings,
  StaffProfile,
  UserRole,
} from './types';
import { generateExpenseNo, generateJobNo, generateReceiptNo } from './utils';

const STORAGE_KEYS = {
  settings: 'cyberpos_settings_v1',
  catalog: 'cyberpos_catalog_v1',
  sales: 'cyberpos_sales_v1',
  jobs: 'cyberpos_jobs_v1',
  staff: 'cyberpos_staff_v1',
  expenses: 'cyberpos_expenses_v1',
};

function readLocal<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return structuredClone(fallback);
    return JSON.parse(raw) as T;
  } catch {
    return structuredClone(fallback);
  }
}

function writeLocal<T>(key: string, data: T): void {
  localStorage.setItem(key, JSON.stringify(data));
}

export class PosRepository {
  public readonly isCloud = isSupabaseConfigured;

  async getSession() {
    if (!supabase) return { user: { email: 'demo@karibucyber.co.ke', id: 'demo-user' } };
    const { data } = await supabase.auth.getSession();
    return data.session;
  }

  async signIn(email: string, password: string): Promise<void> {
    if (!supabase) return;
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw new Error(error.message);
  }

  async signUp(email: string, password: string): Promise<void> {
    if (!supabase) return;
    const { error } = await supabase.auth.signUp({ email, password });
    if (error) throw new Error(error.message);
  }

  async signOut(): Promise<void> {
    if (!supabase) return;
    await supabase.auth.signOut();
  }

  // -------------------- Staff Profiles & Roles --------------------
  async ensureStaffProfile(userId: string, email: string): Promise<StaffProfile> {
    if (!supabase) {
      const list = readLocal<StaffProfile[]>(STORAGE_KEYS.staff, [
        { id: 'demo-user', email: 'demo@karibucyber.co.ke', full_name: 'Admin', role: 'admin' },
      ]);
      const existing = list.find((s) => s.id === userId) || list[0];
      return existing;
    }

    const { data: existing, error: selErr } = await supabase
      .from('staff_profiles')
      .select('*')
      .eq('id', userId)
      .maybeSingle();

    if (selErr) throw new Error(`Failed to load staff profile: ${selErr.message}`);
    if (existing) return existing as StaffProfile;

    // Check if any staff profile exists yet; first user becomes admin, others default to staff
    const { count } = await supabase
      .from('staff_profiles')
      .select('id', { count: 'exact', head: true });

    const role: UserRole = !count || count === 0 ? 'admin' : 'staff';
    const defaultName = email.split('@')[0] || (role === 'admin' ? 'Admin' : 'Sales Staff');

    const { data: created, error: insErr } = await supabase
      .from('staff_profiles')
      .insert({
        id: userId,
        email,
        full_name: defaultName,
        role,
      })
      .select()
      .single();

    if (insErr) throw new Error(`Failed to create staff profile: ${insErr.message}`);
    return created as StaffProfile;
  }

  async getStaffProfiles(): Promise<StaffProfile[]> {
    if (!supabase) {
      return readLocal<StaffProfile[]>(STORAGE_KEYS.staff, [
        { id: 'demo-user', email: 'demo@karibucyber.co.ke', full_name: 'Admin', role: 'admin' },
      ]);
    }
    const { data, error } = await supabase
      .from('staff_profiles')
      .select('*')
      .order('created_at', { ascending: true });
    if (error) throw new Error(`Failed to load staff list: ${error.message}`);
    return (data ?? []) as StaffProfile[];
  }

  async updateStaffRole(id: string, role: UserRole): Promise<void> {
    if (!supabase) {
      const list = readLocal<StaffProfile[]>(STORAGE_KEYS.staff, []);
      const found = list.find((s) => s.id === id);
      if (found) {
        found.role = role;
        writeLocal(STORAGE_KEYS.staff, list);
      }
      return;
    }
    const { error } = await supabase
      .from('staff_profiles')
      .update({ role, updated_at: new Date().toISOString() })
      .eq('id', id);
    if (error) throw new Error(error.message);
  }

  async updateOwnProfileName(id: string, fullName: string): Promise<void> {
    if (!supabase) {
      const list = readLocal<StaffProfile[]>(STORAGE_KEYS.staff, []);
      const found = list.find((s) => s.id === id);
      if (found) {
        found.full_name = fullName;
        writeLocal(STORAGE_KEYS.staff, list);
      }
      return;
    }
    const { error } = await supabase
      .from('staff_profiles')
      .update({ full_name: fullName, updated_at: new Date().toISOString() })
      .eq('id', id);
    if (error) throw new Error(error.message);
  }

  // -------------------- Shop Settings --------------------
  async getSettings(): Promise<ShopSettings> {
    if (!supabase) {
      return readLocal(STORAGE_KEYS.settings, DEFAULT_SETTINGS);
    }
    const { data, error } = await supabase
      .from('shop_settings')
      .select('*')
      .limit(1)
      .maybeSingle();

    if (error) throw new Error(`Failed to load settings: ${error.message}`);
    if (!data) return DEFAULT_SETTINGS;
    return data as ShopSettings;
  }

  async saveSettings(settings: ShopSettings): Promise<ShopSettings> {
    if (!supabase) {
      writeLocal(STORAGE_KEYS.settings, settings);
      return settings;
    }

    const payload = {
      shop_name: settings.shop_name,
      tagline: settings.tagline,
      location: settings.location,
      phone: settings.phone,
      mpesa_type: settings.mpesa_type,
      mpesa_number: settings.mpesa_number,
      mpesa_account: settings.mpesa_account,
      receipt_footer: settings.receipt_footer,
      updated_at: new Date().toISOString(),
    };

    if (settings.id && settings.id !== 'local-settings') {
      const { data, error } = await supabase
        .from('shop_settings')
        .update(payload)
        .eq('id', settings.id)
        .select()
        .maybeSingle();
      if (error) throw new Error(error.message);
      if (!data) {
        throw new Error('Could not save settings. Make sure you are signed in as an Admin.');
      }
      return data as ShopSettings;
    } else {
      const { data, error } = await supabase
        .from('shop_settings')
        .insert(payload)
        .select()
        .single();
      if (error) throw new Error(error.message);
      return data as ShopSettings;
    }
  }

  // -------------------- Catalog Items --------------------
  async getCatalog(): Promise<CatalogItem[]> {
    if (!supabase) {
      return readLocal(STORAGE_KEYS.catalog, SEED_CATALOG);
    }
    const { data, error } = await supabase
      .from('catalog_items')
      .select('*')
      .eq('is_active', true)
      .order('category', { ascending: true })
      .order('name', { ascending: true });

    if (error) throw new Error(`Failed to load catalog: ${error.message}`);
    return (data ?? []).map((row) => ({
      ...row,
      price: Number(row.price),
      cost_price: Number(row.cost_price),
      stock_qty: Number(row.stock_qty),
      low_stock_threshold: Number(row.low_stock_threshold),
    })) as CatalogItem[];
  }

  async upsertItem(item: Omit<CatalogItem, 'id'> & { id?: string }): Promise<CatalogItem> {
    if (!supabase) {
      const list = readLocal<CatalogItem[]>(STORAGE_KEYS.catalog, SEED_CATALOG);
      if (item.id) {
        const idx = list.findIndex((i) => i.id === item.id);
        const updated: CatalogItem = { ...item, id: item.id };
        if (idx >= 0) list[idx] = updated;
        else list.unshift(updated);
        writeLocal(STORAGE_KEYS.catalog, list);
        return updated;
      } else {
        const created: CatalogItem = { ...item, id: `item-${Date.now()}` };
        list.unshift(created);
        writeLocal(STORAGE_KEYS.catalog, list);
        return created;
      }
    }

    const payload = {
      name: item.name,
      sku: item.sku || null,
      category: item.category,
      item_type: item.item_type,
      price: item.price,
      cost_price: item.cost_price,
      unit: item.unit,
      stock_qty: item.item_type === 'product' ? item.stock_qty : 0,
      low_stock_threshold: item.item_type === 'product' ? item.low_stock_threshold : 0,
      allow_custom_price: item.allow_custom_price,
      is_active: item.is_active,
      updated_at: new Date().toISOString(),
    };

    if (item.id) {
      const { data, error } = await supabase
        .from('catalog_items')
        .update(payload)
        .eq('id', item.id)
        .select()
        .single();
      if (error) throw new Error(error.message);
      return {
        ...data,
        price: Number(data.price),
        cost_price: Number(data.cost_price),
      } as CatalogItem;
    } else {
      const { data, error } = await supabase
        .from('catalog_items')
        .insert(payload)
        .select()
        .single();
      if (error) throw new Error(error.message);
      return {
        ...data,
        price: Number(data.price),
        cost_price: Number(data.cost_price),
      } as CatalogItem;
    }
  }

  async deleteItem(id: string): Promise<void> {
    if (!supabase) {
      const list = readLocal<CatalogItem[]>(STORAGE_KEYS.catalog, SEED_CATALOG).filter((i) => i.id !== id);
      writeLocal(STORAGE_KEYS.catalog, list);
      return;
    }
    const { error } = await supabase
      .from('catalog_items')
      .update({ is_active: false, updated_at: new Date().toISOString() })
      .eq('id', id);
    if (error) throw new Error(error.message);
  }

  async restockItem(id: string, addQty: number): Promise<void> {
    if (!supabase) {
      const list = readLocal<CatalogItem[]>(STORAGE_KEYS.catalog, SEED_CATALOG);
      const target = list.find((i) => i.id === id);
      if (target && target.item_type === 'product') {
        target.stock_qty = Math.max(0, target.stock_qty + addQty);
        writeLocal(STORAGE_KEYS.catalog, list);
      }
      return;
    }
    const { error } = await supabase.rpc('adjust_item_stock', {
      p_item_id: id,
      p_delta: addQty,
      p_reason: 'restock',
      p_ref: 'manual-restock',
    });
    if (error) throw new Error(error.message);
  }

  // -------------------- Sales --------------------
  async getSales(limit = 500): Promise<Sale[]> {
    if (!supabase) {
      return readLocal<Sale[]>(STORAGE_KEYS.sales, SEED_SALES).sort(
        (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      );
    }

    const { data, error } = await supabase
      .from('sales')
      .select('*, items:sale_items(*)')
      .order('created_at', { ascending: false })
      .limit(limit);

    if (error) throw new Error(`Failed to load sales: ${error.message}`);
    return (data ?? []).map((row) => ({
      ...row,
      subtotal: Number(row.subtotal),
      discount: Number(row.discount),
      total: Number(row.total),
      cash_amount: Number(row.cash_amount),
      mpesa_amount: Number(row.mpesa_amount),
      amount_tendered: Number(row.amount_tendered),
      change_given: Number(row.change_given),
      items: (row.items ?? []).map((it: Record<string, unknown>) => ({
        ...it,
        quantity: Number(it.quantity),
        unit_price: Number(it.unit_price),
        cost_price: Number(it.cost_price),
        line_total: Number(it.line_total),
      })),
    })) as Sale[];
  }

  async createSale(payload: NewSalePayload): Promise<Sale> {
    const receiptNo = generateReceiptNo();

    if (!supabase) {
      const newSale: Sale = {
        id: `sale-${Date.now()}`,
        receipt_no: receiptNo,
        cashier_name: payload.cashier_name,
        customer_name: payload.customer_name || null,
        customer_phone: payload.customer_phone || null,
        subtotal: payload.subtotal,
        discount: payload.discount,
        total: payload.total,
        payment_method: payload.payment_method,
        cash_amount: payload.cash_amount,
        mpesa_amount: payload.mpesa_amount,
        amount_tendered: payload.amount_tendered,
        change_given: payload.change_given,
        mpesa_code: payload.mpesa_code || null,
        status: 'completed',
        notes: payload.notes || null,
        created_at: new Date().toISOString(),
        items: payload.items,
      };

      const sales = readLocal<Sale[]>(STORAGE_KEYS.sales, SEED_SALES);
      sales.unshift(newSale);
      writeLocal(STORAGE_KEYS.sales, sales);

      // Deduct stationery stock
      const catalog = readLocal<CatalogItem[]>(STORAGE_KEYS.catalog, SEED_CATALOG);
      for (const line of payload.items) {
        if (line.item_type === 'product' && line.catalog_item_id) {
          const item = catalog.find((c) => c.id === line.catalog_item_id);
          if (item) {
            item.stock_qty = Math.max(0, item.stock_qty - Math.round(line.quantity));
          }
        }
      }
      writeLocal(STORAGE_KEYS.catalog, catalog);
      return newSale;
    }

    // 1. Insert sale header
    const { data: saleRow, error: saleErr } = await supabase
      .from('sales')
      .insert({
        receipt_no: receiptNo,
        cashier_name: payload.cashier_name,
        customer_name: payload.customer_name || null,
        customer_phone: payload.customer_phone || null,
        subtotal: payload.subtotal,
        discount: payload.discount,
        total: payload.total,
        payment_method: payload.payment_method,
        cash_amount: payload.cash_amount,
        mpesa_amount: payload.mpesa_amount,
        amount_tendered: payload.amount_tendered,
        change_given: payload.change_given,
        mpesa_code: payload.mpesa_code || null,
        status: 'completed',
        notes: payload.notes || null,
      })
      .select()
      .single();

    if (saleErr) throw new Error(`Failed to save sale: ${saleErr.message}`);

    // 2. Insert line items
    const lineRows = payload.items.map((item) => ({
      sale_id: saleRow.id,
      catalog_item_id: item.catalog_item_id,
      item_name: item.item_name,
      category: item.category,
      item_type: item.item_type,
      quantity: item.quantity,
      unit_price: item.unit_price,
      cost_price: item.cost_price,
      line_total: item.line_total,
      notes: item.notes || null,
    }));

    const { error: itemsErr } = await supabase.from('sale_items').insert(lineRows);
    if (itemsErr) throw new Error(`Sale saved but items failed: ${itemsErr.message}`);

    // 3. Decrement stock for stationery products
    for (const item of payload.items) {
      if (item.item_type === 'product' && item.catalog_item_id) {
        await supabase.rpc('adjust_item_stock', {
          p_item_id: item.catalog_item_id,
          p_delta: -Math.round(item.quantity),
          p_reason: 'sale',
          p_ref: receiptNo,
        });
      }
    }

    return {
      ...saleRow,
      subtotal: Number(saleRow.subtotal),
      discount: Number(saleRow.discount),
      total: Number(saleRow.total),
      cash_amount: Number(saleRow.cash_amount),
      mpesa_amount: Number(saleRow.mpesa_amount),
      amount_tendered: Number(saleRow.amount_tendered),
      change_given: Number(saleRow.change_given),
      items: payload.items,
    } as Sale;
  }

  async voidSale(sale: Sale): Promise<void> {
    if (!supabase) {
      const sales = readLocal<Sale[]>(STORAGE_KEYS.sales, SEED_SALES);
      const found = sales.find((s) => s.id === sale.id);
      if (found && found.status !== 'voided') {
        found.status = 'voided';
        writeLocal(STORAGE_KEYS.sales, sales);

        const catalog = readLocal<CatalogItem[]>(STORAGE_KEYS.catalog, SEED_CATALOG);
        for (const line of found.items) {
          if (line.item_type === 'product' && line.catalog_item_id) {
            const item = catalog.find((c) => c.id === line.catalog_item_id);
            if (item) item.stock_qty += Math.round(line.quantity);
          }
        }
        writeLocal(STORAGE_KEYS.catalog, catalog);
      }
      return;
    }

    const { error } = await supabase
      .from('sales')
      .update({ status: 'voided' })
      .eq('id', sale.id);
    if (error) throw new Error(error.message);

    // Return stock for voided stationery products
    for (const line of sale.items) {
      if (line.item_type === 'product' && line.catalog_item_id) {
        await supabase.rpc('adjust_item_stock', {
          p_item_id: line.catalog_item_id,
          p_delta: Math.round(line.quantity),
          p_reason: 'void_return',
          p_ref: sale.receipt_no,
        });
      }
    }
  }

  // -------------------- Job Orders --------------------
  async getJobOrders(): Promise<JobOrder[]> {
    if (!supabase) {
      return readLocal<JobOrder[]>(STORAGE_KEYS.jobs, SEED_JOBS).sort(
        (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      );
    }

    const { data, error } = await supabase
      .from('job_orders')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(100);

    if (error) throw new Error(`Failed to load job orders: ${error.message}`);
    return (data ?? []).map((row) => ({
      ...row,
      total_amount: Number(row.total_amount),
      deposit_paid: Number(row.deposit_paid),
    })) as JobOrder[];
  }

  async createJobOrder(
    order: Omit<JobOrder, 'id' | 'job_no' | 'created_at'>
  ): Promise<JobOrder> {
    const jobNo = generateJobNo();

    if (!supabase) {
      const created: JobOrder = {
        ...order,
        id: `job-${Date.now()}`,
        job_no: jobNo,
        created_at: new Date().toISOString(),
      };
      const jobs = readLocal<JobOrder[]>(STORAGE_KEYS.jobs, SEED_JOBS);
      jobs.unshift(created);
      writeLocal(STORAGE_KEYS.jobs, jobs);
      return created;
    }

    const { data, error } = await supabase
      .from('job_orders')
      .insert({
        job_no: jobNo,
        customer_name: order.customer_name,
        customer_phone: order.customer_phone || null,
        category: order.category,
        title: order.title,
        details: order.details || null,
        total_amount: order.total_amount,
        deposit_paid: order.deposit_paid,
        mpesa_code: order.mpesa_code || null,
        status: order.status,
        due_date: order.due_date || null,
      })
      .select()
      .single();

    if (error) throw new Error(error.message);
    return {
      ...data,
      total_amount: Number(data.total_amount),
      deposit_paid: Number(data.deposit_paid),
    } as JobOrder;
  }

  async updateJobStatus(id: string, status: JobStatus, extraDeposit?: number): Promise<void> {
    if (!supabase) {
      const jobs = readLocal<JobOrder[]>(STORAGE_KEYS.jobs, SEED_JOBS);
      const found = jobs.find((j) => j.id === id);
      if (found) {
        found.status = status;
        if (typeof extraDeposit === 'number') {
          found.deposit_paid = extraDeposit;
        }
        writeLocal(STORAGE_KEYS.jobs, jobs);
      }
      return;
    }

    const patch: Record<string, unknown> = {
      status,
      updated_at: new Date().toISOString(),
    };
    if (typeof extraDeposit === 'number') {
      patch.deposit_paid = extraDeposit;
    }

    const { error } = await supabase.from('job_orders').update(patch).eq('id', id);
    if (error) throw new Error(error.message);
  }

  async deleteJobOrder(id: string): Promise<void> {
    if (!supabase) {
      const jobs = readLocal<JobOrder[]>(STORAGE_KEYS.jobs, SEED_JOBS).filter((j) => j.id !== id);
      writeLocal(STORAGE_KEYS.jobs, jobs);
      return;
    }
    const { error } = await supabase.from('job_orders').delete().eq('id', id);
    if (error) throw new Error(error.message);
  }

  // -------------------- Bills & Daily Expenses --------------------
  async getExpenses(limit = 500): Promise<Expense[]> {
    if (!supabase) {
      return readLocal<Expense[]>(STORAGE_KEYS.expenses, []).sort(
        (a, b) => new Date(b.expense_date).getTime() - new Date(a.expense_date).getTime()
      );
    }

    const { data, error } = await supabase
      .from('expenses')
      .select('*')
      .order('expense_date', { ascending: false })
      .limit(limit);

    if (error) throw new Error(`Failed to load bills/expenses: ${error.message}`);
    return (data ?? []).map((row) => ({
      ...row,
      amount: Number(row.amount),
    })) as Expense[];
  }

  async createExpense(
    expense: Omit<Expense, 'id' | 'expense_no' | 'created_at'>
  ): Promise<Expense> {
    const expenseNo = generateExpenseNo();

    if (!supabase) {
      const created: Expense = {
        ...expense,
        id: `exp-${Date.now()}`,
        expense_no: expenseNo,
        created_at: new Date().toISOString(),
      };
      const list = readLocal<Expense[]>(STORAGE_KEYS.expenses, []);
      list.unshift(created);
      writeLocal(STORAGE_KEYS.expenses, list);
      return created;
    }

    const { data, error } = await supabase
      .from('expenses')
      .insert({
        expense_no: expenseNo,
        title: expense.title,
        category: expense.category,
        amount: expense.amount,
        payment_method: expense.payment_method,
        mpesa_code: expense.mpesa_code || null,
        paid_to: expense.paid_to || null,
        recorded_by: expense.recorded_by,
        notes: expense.notes || null,
        expense_date: expense.expense_date || new Date().toISOString(),
      })
      .select()
      .single();

    if (error) throw new Error(`Failed to save bill: ${error.message}`);
    return {
      ...data,
      amount: Number(data.amount),
    } as Expense;
  }

  async deleteExpense(id: string): Promise<void> {
    if (!supabase) {
      const list = readLocal<Expense[]>(STORAGE_KEYS.expenses, []).filter((e) => e.id !== id);
      writeLocal(STORAGE_KEYS.expenses, list);
      return;
    }
    const { error } = await supabase.from('expenses').delete().eq('id', id);
    if (error) throw new Error(error.message);
  }
}

export const repo = new PosRepository();
