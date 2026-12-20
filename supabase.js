/**
 * SupabaseManager Sync Patch & Orders Fetcher
 * الهدف:
 * 1) تضمين جلب جدول orders في المزامنة العامة (مع دمج آمن في AdminOrdersUI).
 * 2) فصل أخطاء الجداول الثانوية حتى لا تُسقط كامل المزامنة.
 * 3) إضافة دالة تشخيص سريعة لـ Console لفحص RLS وعدد الصفوف لكل جدول.
 */

(function attachSupabaseSyncPatch() {
  if (typeof window === 'undefined' || !window.SupabaseManager) {
    console.warn('[SyncPatch] SupabaseManager غير متوفر بعد.');
    return;
  }

  const SM = window.SupabaseManager;

  /**
   * جلب جدول الطلبيات من Supabase مع معالجة أخطاء واضحة
   * @param {number} limit
   * @returns {Promise<{data: Array, error: any}>}
   */
  SM.fetchOrdersFromCloud = async function fetchOrdersFromCloud(limit = 500) {
    try {
      if (!this.client) {
        await this.init();
      }
      if (!this.client) {
        return { data: [], error: new Error('Supabase client not initialized') };
      }

      const { data, error } = await this.client
        .from('orders')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(limit);

      if (error) {
        console.error('[SupabaseManager] orders fetch error:', error.message, error);
        return { data: [], error };
      }

      const rows = Array.isArray(data) ? data : [];

      // دمج النتائج في AdminOrdersUI إن وجد
      if (window.AdminOrdersUI) {
        window.AdminOrdersUI._orders = rows;
        if (typeof window.AdminOrdersUI.updateBadges === 'function') {
          window.AdminOrdersUI.updateBadges();
        }
        if (typeof window.AdminOrdersUI.render === 'function') {
          window.AdminOrdersUI.render();
        }
      }

      // تحديث عداد الطلبيات في الواجهة إن وُجد
      const statOrders = document.getElementById('admin-stat-orders');
      if (statOrders) statOrders.textContent = String(rows.length);

      const badgeOrders = document.getElementById('admin-menu-orders-badge');
      if (badgeOrders) badgeOrders.textContent = String(rows.length);

      return { data: rows, error: null };
    } catch (err) {
      console.error('[SupabaseManager] fetchOrdersFromCloud exception:', err);
      return { data: [], error: err };
    }
  };

  /**
   * فحص تشخيصي لجميع الجداول الأساسية في Console
   */
  SM.diagnoseCloudTables = async function diagnoseCloudTables() {
    if (!this.client) await this.init();
    const tables = [
      'products',
      'orders',
      'categories',
      'brands',
      'vendors',
      'customers',
      'ads',
      'stories',
      'app_settings'
    ];

    const report = {};
    for (const table of tables) {
      try {
        const { count, error } = await this.client
          .from(table)
          .select('*', { count: 'exact', head: true });

        report[table] = error
          ? { ok: false, error: error.message, code: error.code || null }
          : { ok: true, count: count ?? 0 };
      } catch (e) {
        report[table] = { ok: false, error: String(e && e.message ? e.message : e) };
      }
    }

    console.table(report);
    return report;
  };

  // تغليف syncFromCloud لإضافة جلب orders وعدم إسقاط المزامنة بسبب الجداول الثانوية
  const originalSync = SM.syncFromCloud ? SM.syncFromCloud.bind(SM) : null;
  if (originalSync) {
    SM.syncFromCloud = async function patchedSyncFromCloud(
      forceRefresh = false,
      silent = false,
      includeOrders = true
    ) {
      let baseOk = false;
      try {
        baseOk = await originalSync(forceRefresh, silent);
      } catch (err) {
        console.error('[SupabaseManager] originalSync failed:', err);
        baseOk = false;
      }

      if (includeOrders) {
        const ordersRes = await this.fetchOrdersFromCloud();
        if (ordersRes.error && !silent && typeof window.showToast === 'function') {
          window.showToast('تعذر جلب الطلبيات من السحابة: ' + ordersRes.error.message, 'warning');
        }
      }

      return baseOk;
    };
  }
})();