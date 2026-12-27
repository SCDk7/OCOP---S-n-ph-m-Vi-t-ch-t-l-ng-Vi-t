(function () {
    'use strict';

    const api = window.OcopPlatformApi;
    const ROLE_META = {
        customer: { label: 'Khách hàng (CUSTOMER)', home: 'customer-home', subtitle: 'Không gian mua sắm, đơn hàng & hồ sơ cá nhân' },
        seller: { label: 'Người bán (SELLER)', home: 'seller-dashboard', subtitle: 'Kênh Quản lý Cửa hàng, Sản phẩm & Doanh thu OCOP' },
        seller_moderator: { label: 'Kiểm duyệt Người bán (SELLER_MODERATOR)', home: 'mod-sellers', subtitle: 'Xét duyệt hồ sơ đăng ký chủ thể & cửa hàng toàn quốc' },
        content_admin: { label: 'Kiểm duyệt Nội dung (CONTENT_ADMIN)', home: 'content-products', subtitle: 'Kiểm duyệt sản phẩm, hình ảnh & thông tin OCOP' },
        customer_support: { label: 'Chăm sóc Khách hàng (CUSTOMER_SUPPORT)', home: 'support-orders', subtitle: 'Tra cứu đơn hàng, xử lý khiếu nại & đổi trả' },
        analyst: { label: 'Phân tích Dữ liệu (ANALYST)', home: 'analyst-dashboard', subtitle: 'Báo cáo thống kê toàn quốc (Chế độ chỉ đọc)' },
        super_admin: { label: 'Quản trị Hệ thống (SUPER_ADMIN)', home: 'super-overview', subtitle: 'Quản trị toàn nền tảng, phân quyền, kiểm toán & bảo mật MFA' }
    };

    const state = {
        user: null,
        section: 'auth',
        forbiddenTarget: null,
        loading: false,
        customerProfile: null,
        customerOrders: { orders: [], total: 0, page: 1 },
        sessions: [],
        sellerOrgs: [],
        activeSellerOrgId: null,
        sellerDashboard: null,
        adminAnalytics: null,
        adminSellers: { sellers: [], total: 0, page: 1, search: '', status: 'all' },
        selectedSellerDetail: null,
        adminProducts: { products: [], total: 0, page: 1, search: '', status: 'all' },
        adminCerts: { certifications: [], total: 0, page: 1, search: '' },
        adminOrders: { orders: [], total: 0, page: 1 },
        adminUsers: { users: [], total: 0, page: 1, search: '' },
        adminRoles: [],
        adminAuditLogs: [],
        adminSecurityEvents: []
    };

    function esc(v) {
        return String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
    }

    function money(n) {
        return Number(n || 0).toLocaleString('vi-VN') + ' ₫';
    }

    function userRoleCodes() {
        return (state.user?.roles || []).map(r => r.role);
    }

    function hasExactRole(code) {
        return userRoleCodes().includes(code);
    }

    function hasRoleOrSuper(code) {
        return hasExactRole(code) || hasExactRole('super_admin');
    }

    function primaryRole() {
        const order = ['super_admin', 'seller_moderator', 'content_admin', 'customer_support', 'analyst', 'seller', 'customer'];
        return order.find(r => hasExactRole(r)) || 'customer';
    }

    function defaultSectionForUser() {
        if (!state.user) return 'auth';
        return (ROLE_META[primaryRole()] || ROLE_META.customer).home;
    }

    function canAccessSection(section) {
        if (!state.user) return section === 'auth';
        if (section === 'account-security' || section === 'forbidden') return true;
        if (['customer-home', 'customer-orders', 'customer-profile'].includes(section)) {
            return hasExactRole('customer');
        }
        if (['seller-dashboard', 'seller-products', 'seller-orders'].includes(section)) {
            return hasExactRole('seller');
        }
        if (section === 'mod-sellers') return hasRoleOrSuper('seller_moderator');
        if (section === 'content-products' || section === 'content-certs') return hasRoleOrSuper('content_admin');
        if (section === 'support-orders') return hasRoleOrSuper('customer_support');
        if (section === 'analyst-dashboard') return hasRoleOrSuper('analyst');
        if (['super-overview', 'admin-users', 'admin-roles', 'admin-audit'].includes(section)) {
            return hasExactRole('super_admin');
        }
        return false;
    }

    function toast(message, type = 'success') {
        const old = document.querySelector('.portal-toast');
        if (old) old.remove();
        const el = document.createElement('div');
        el.className = 'portal-toast ' + (type === 'error' ? 'is-error' : 'is-success');
        el.setAttribute('role', 'status');
        el.textContent = message;
        document.body.appendChild(el);
        setTimeout(() => el.remove(), 3600);
    }

    async function loadSectionData(section) {
        if (!state.user) {
            state.section = 'auth';
            render();
            return;
        }
        if (!canAccessSection(section)) {
            state.forbiddenTarget = section;
            state.section = 'forbidden';
            state.loading = false;
            render();
            return;
        }

        state.section = section;
        state.forbiddenTarget = null;
        state.loading = true;
        if (location.hash !== '#' + section) {
            try { history.replaceState(null, '', '#' + section); } catch {}
        }
        render();

        try {
            if (section === 'customer-home' || section === 'customer-profile') {
                const [prof, ord, sess] = await Promise.all([
                    api.getCustomerProfile(),
                    api.myOrders({ page: 1, pageSize: 5 }),
                    api.sessions()
                ]);
                state.customerProfile = prof;
                state.customerOrders = ord;
                state.sessions = sess.sessions || [];
            } else if (section === 'customer-orders') {
                state.customerOrders = await api.myOrders({ page: state.customerOrders.page, pageSize: 15 });
            } else if (section === 'account-security') {
                state.sessions = (await api.sessions()).sessions || [];
            } else if (['seller-dashboard', 'seller-products', 'seller-orders'].includes(section)) {
                const res = await api.mySellers();
                state.sellerOrgs = res.organizations || [];
                if (state.sellerOrgs.length && !state.activeSellerOrgId) {
                    state.activeSellerOrgId = state.sellerOrgs[0].id;
                }
                state.sellerDashboard = state.activeSellerOrgId
                    ? await api.sellerDashboard(state.activeSellerOrgId)
                    : null;
            } else if (section === 'mod-sellers') {
                state.adminSellers = {
                    ...state.adminSellers,
                    ...(await api.adminSellers({ search: state.adminSellers.search, status: state.adminSellers.status, page: state.adminSellers.page }))
                };
            } else if (section === 'content-products') {
                state.adminProducts = {
                    ...state.adminProducts,
                    ...(await api.adminProducts({ search: state.adminProducts.search, status: state.adminProducts.status, page: state.adminProducts.page }))
                };
            } else if (section === 'content-certs') {
                state.adminCerts = {
                    ...state.adminCerts,
                    ...(await api.adminCertifications({ search: state.adminCerts.search, page: state.adminCerts.page }))
                };
            } else if (section === 'support-orders') {
                state.adminOrders = await api.adminOrders({ page: state.adminOrders.page });
            } else if (section === 'analyst-dashboard' || section === 'super-overview') {
                state.adminAnalytics = (await api.adminAnalytics()).analytics;
            } else if (section === 'admin-users') {
                state.adminUsers = {
                    ...state.adminUsers,
                    ...(await api.adminUsers({ search: state.adminUsers.search, page: state.adminUsers.page }))
                };
            } else if (section === 'admin-roles') {
                state.adminRoles = (await api.adminRoles()).roles || [];
            } else if (section === 'admin-audit') {
                const [logs, events] = await Promise.all([
                    api.adminAuditLogs({ limit: 50 }),
                    api.adminSecurityEvents({ limit: 50 })
                ]);
                state.adminAuditLogs = logs.logs || [];
                state.adminSecurityEvents = events.events || [];
            }
        } catch (err) {
            if (err.status === 403) {
                state.forbiddenTarget = section;
                state.section = 'forbidden';
            } else {
                toast(err.message, 'error');
            }
        } finally {
            state.loading = false;
            render();
        }
    }

    function renderSidebar() {
        const navEl = document.getElementById('portal-nav');
        if (!navEl) return;
        const items = [];
        if (!state.user) {
            items.push({ id: 'auth', icon: 'fa-right-to-bracket', label: 'Đăng nhập / Đăng ký' });
        } else {
            if (hasExactRole('customer')) {
                items.push({ group: 'Khách hàng (CUSTOMER)' });
                items.push({ id: 'customer-home', icon: 'fa-house-user', label: 'Tổng quan cá nhân' });
                items.push({ id: 'customer-orders', icon: 'fa-bag-shopping', label: 'Đơn hàng & Đánh giá' });
                items.push({ id: 'customer-profile', icon: 'fa-address-card', label: 'Hồ sơ & Địa chỉ' });
            }
            if (hasExactRole('seller')) {
                items.push({ group: 'Kênh Người bán (SELLER)' });
                items.push({ id: 'seller-dashboard', icon: 'fa-chart-line', label: 'Seller Dashboard' });
                items.push({ id: 'seller-products', icon: 'fa-boxes-stacked', label: 'Sản phẩm & Media' });
                items.push({ id: 'seller-orders', icon: 'fa-truck-fast', label: 'Đơn hàng cửa hàng' });
            }
            if (hasExactRole('super_admin')) {
                items.push({ group: 'Quản trị Hệ thống (SUPER_ADMIN)' });
                items.push({ id: 'super-overview', icon: 'fa-gauge-high', label: 'Tổng quan hệ thống' });
                items.push({ id: 'admin-users', icon: 'fa-users-gear', label: 'Tài khoản & Phân quyền' });
                items.push({ id: 'admin-roles', icon: 'fa-key', label: 'Quản lý vai trò' });
                items.push({ id: 'admin-audit', icon: 'fa-shield-halved', label: 'Nhật ký & Bảo mật' });
            }
            if (hasRoleOrSuper('seller_moderator')) {
                items.push({ group: 'Kiểm duyệt Người bán' });
                items.push({ id: 'mod-sellers', icon: 'fa-building-circle-check', label: 'Duyệt hồ sơ người bán' });
            }
            if (hasRoleOrSuper('content_admin')) {
                items.push({ group: 'Kiểm duyệt Nội dung' });
                items.push({ id: 'content-products', icon: 'fa-list-check', label: 'Duyệt sản phẩm & Ảnh' });
                items.push({ id: 'content-certs', icon: 'fa-award', label: 'Thông tin OCOP' });
            }
            if (hasRoleOrSuper('customer_support')) {
                items.push({ group: 'Chăm sóc Khách hàng' });
                items.push({ id: 'support-orders', icon: 'fa-headset', label: 'Đơn hàng & Khiếu nại' });
            }
            if (hasRoleOrSuper('analyst')) {
                items.push({ group: 'Phân tích & Thống kê' });
                items.push({ id: 'analyst-dashboard', icon: 'fa-chart-column', label: 'Báo cáo toàn quốc' });
            }
            items.push({ group: 'Bảo mật tài khoản' });
            items.push({ id: 'account-security', icon: 'fa-lock', label: 'Mật khẩu & Phiên' });
        }

        navEl.innerHTML = items.map(item => {
            if (item.group) return `<div class="portal-nav-group-label">${esc(item.group)}</div>`;
            return `<button type="button" class="portal-nav-btn ${state.section === item.id ? 'is-active' : ''}" onclick="OcopPortal.go('${item.id}')">
                <i class="fa-solid ${item.icon}" aria-hidden="true"></i>
                <span class="portal-nav-label">${esc(item.label)}</span>
            </button>`;
        }).join('') + `<div style="margin-top:auto;padding-top:0.75rem;border-top:1px solid rgba(255,255,255,0.14);">
            <a href="index.html" class="portal-nav-btn"><i class="fa-solid fa-arrow-left" aria-hidden="true"></i><span class="portal-nav-label">Về trang chủ OCOP</span></a>
        </div>`;
    }

    function renderTopbar() {
        const userEl = document.getElementById('portal-topbar-user');
        if (!userEl) return;
        if (!state.user) {
            userEl.innerHTML = '<span class="portal-badge is-gold">Chưa đăng nhập</span>';
            return;
        }
        const meta = ROLE_META[primaryRole()] || ROLE_META.customer;
        const roleBadges = userRoleCodes().map(r => `<span class="portal-badge is-green">${esc(r.toUpperCase())}</span>`).join(' ');
        const statusBadge = state.user.mfaVerified
            ? '<span class="portal-badge is-gold">MFA đã xác thực</span>'
            : '<span class="portal-badge is-green">Đang hoạt động</span>';
        userEl.innerHTML = `<div style="display:flex;flex-wrap:wrap;align-items:center;gap:0.45rem;">
            <span style="font-size:0.82rem;font-weight:700;" title="${esc(meta.subtitle)}">${esc(state.user.email)}</span>
            ${roleBadges}
            ${statusBadge}
            <button type="button" class="portal-btn is-secondary" onclick="OcopPortal.logout()"><i class="fa-solid fa-right-from-bracket"></i> Đăng xuất</button>
        </div>`;
    }

    function renderAuth() {
        return `<div class="portal-form-grid" style="align-items:start;">
            <form class="portal-card" onsubmit="OcopPortal.handleLogin(event)">
                <h2 style="margin:0 0 0.75rem;color:var(--ocop-green);font-size:1.1rem;">Đăng nhập tài khoản OCOP</h2>
                <div style="display:grid;gap:0.65rem;">
                    <input name="email" type="text" required class="portal-input" placeholder="Tên đăng nhập (khachhang, nppdemo, admin1..4, admin) hoặc Email">
                    <input name="password" type="password" required class="portal-input" placeholder="Mật khẩu">
                    <input name="mfaCode" type="text" inputmode="numeric" maxlength="6" class="portal-input" placeholder="Mã TOTP MFA 6 số (bắt buộc cho SUPER_ADMIN)">
                    <button type="submit" class="portal-btn"><i class="fa-solid fa-right-to-bracket"></i> Đăng nhập</button>
                </div>
                <p style="margin:0.75rem 0 0;font-size:0.78rem;color:var(--ocop-muted);">Sau khi đăng nhập, hệ thống tự động điều hướng tới đúng không gian làm việc theo vai trò được xác thực từ máy chủ.</p>
            </form>
            <form class="portal-card" onsubmit="OcopPortal.handleRegister(event)">
                <h2 style="margin:0 0 0.75rem;color:var(--ocop-green);font-size:1.1rem;">Đăng ký tài khoản khách hàng mới</h2>
                <div style="display:grid;gap:0.65rem;">
                    <input name="displayName" required class="portal-input" placeholder="Họ tên hiển thị">
                    <input name="email" type="email" required class="portal-input" placeholder="Email của bạn">
                    <input name="phone" class="portal-input" placeholder="Số điện thoại (tùy chọn)">
                    <input name="password" type="password" required minlength="8" class="portal-input" placeholder="Mật khẩu (tối thiểu 8 ký tự)">
                    <button type="submit" class="portal-btn is-secondary"><i class="fa-solid fa-user-plus"></i> Tạo tài khoản Khách hàng</button>
                </div>
            </form>
        </div>`;
    }

    function renderForbidden() {
        const home = defaultSectionForUser();
        return `<div class="portal-card" style="text-align:center;padding:2.2rem 1.2rem;">
            <div style="font-size:2.4rem;font-weight:900;color:#B91C1C;">403</div>
            <h2 style="margin:0.4rem 0;color:var(--ocop-green);">Không có quyền truy cập khu vực này</h2>
            <p style="font-size:0.86rem;color:var(--ocop-muted);max-width:480px;margin:0.5rem auto 1.2rem;">
                Tài khoản <strong>${esc(state.user?.email)}</strong> (${esc(userRoleCodes().join(', '))}) không được cấp quyền truy cập mục <code>${esc(state.forbiddenTarget || '')}</code>. Quyền hạn được kiểm soát chặt chẽ tại máy chủ.
            </p>
            <button type="button" class="portal-btn" onclick="OcopPortal.go('${home}')">Quay về không gian của tôi</button>
        </div>`;
    }

    // 1. CUSTOMER VIEWS
    function renderCustomerHome() {
        const p = state.customerProfile?.profile || {};
        const addrs = state.customerProfile?.addresses || [];
        return `<div class="portal-card">
            <h2 style="margin:0 0 0.4rem;color:var(--ocop-green);font-size:1.15rem;">Xin chào, ${esc(p.display_name || state.user?.email)}</h2>
            <p style="margin:0 0 0.9rem;font-size:0.84rem;color:var(--ocop-muted);">Không gian Khách hàng OCOP Việt Nam — theo dõi đơn hàng, địa chỉ giao hàng và đánh giá sản phẩm.</p>
            <div class="portal-kpi-grid" style="margin-bottom:0.9rem;">
                <div class="portal-kpi"><div class="portal-kpi-label">Đơn hàng của tôi</div><div class="portal-kpi-value">${state.customerOrders.total || 0}</div></div>
                <div class="portal-kpi"><div class="portal-kpi-label">Địa chỉ giao hàng</div><div class="portal-kpi-value">${addrs.length}</div></div>
                <div class="portal-kpi"><div class="portal-kpi-label">Khu vực ưu tiên</div><div class="portal-kpi-value" style="font-size:1rem;">${esc(p.preferred_province_code || 'Toàn quốc')}</div></div>
            </div>
            <div style="display:flex;flex-wrap:wrap;gap:0.5rem;">
                <a href="index.html#catalog" class="portal-btn"><i class="fa-solid fa-magnifying-glass"></i> Tìm kiếm &amp; lọc 252 sản phẩm OCOP</a>
                <a href="index.html" class="portal-btn is-secondary"><i class="fa-solid fa-cart-shopping"></i> Mở giỏ hàng &amp; đặt hàng</a>
                <button type="button" class="portal-btn is-secondary" onclick="OcopPortal.go('customer-orders')">Theo dõi đơn hàng</button>
            </div>
        </div>`;
    }

    function renderCustomerProfile() {
        const p = state.customerProfile?.profile || {};
        const addrs = state.customerProfile?.addresses || [];
        return `<div class="portal-card">
            <h2 style="margin:0 0 0.75rem;color:var(--ocop-green);font-size:1.05rem;">Hồ sơ cá nhân</h2>
            <form class="portal-form-grid" onsubmit="OcopPortal.saveProfile(event)">
                <input name="display_name" class="portal-input" value="${esc(p.display_name || '')}" placeholder="Tên hiển thị">
                <input name="preferred_province_code" class="portal-input" value="${esc(p.preferred_province_code || '')}" placeholder="Tỉnh/thành ưu tiên (VD: Toàn quốc, Hà Nội...)">
                <button type="submit" class="portal-btn">Lưu hồ sơ</button>
            </form>
        </div>
        <div class="portal-card">
            <h2 style="margin:0 0 0.75rem;color:var(--ocop-green);font-size:1.05rem;">Địa chỉ nhận hàng toàn quốc (${addrs.length})</h2>
            <form class="portal-form-grid" onsubmit="OcopPortal.addAddress(event)" style="margin-bottom:0.9rem;">
                <input name="recipient_name" required class="portal-input" placeholder="Người nhận">
                <input name="phone" required class="portal-input" placeholder="Số điện thoại">
                <input name="province_code" required class="portal-input" placeholder="Tỉnh / Thành phố">
                <input name="address_detail" required class="portal-input" placeholder="Số nhà, đường, phường/xã">
                <label style="display:flex;align-items:center;gap:0.4rem;font-size:0.82rem;"><input type="checkbox" name="is_default" value="1"> Đặt mặc định</label>
                <button type="submit" class="portal-btn">Thêm địa chỉ</button>
            </form>
            <div class="portal-table-wrap"><table class="portal-table">
                <thead><tr><th>Người nhận</th><th>SĐT</th><th>Địa chỉ</th><th>Tỉnh/thành</th><th>Mặc định</th></tr></thead>
                <tbody>${addrs.map(a => `<tr><td>${esc(a.recipient_name)}</td><td>${esc(a.phone)}</td><td>${esc(a.address_detail)}</td><td>${esc(a.province_code)}</td><td>${a.is_default ? '<span class="portal-badge is-green">Mặc định</span>' : ''}</td></tr>`).join('') || '<tr><td colspan="5">Chưa có địa chỉ nhận hàng.</td></tr>'}</tbody>
            </table></div>
        </div>`;
    }

    function renderCustomerOrders() {
        const orders = state.customerOrders.orders || [];
        return `<div class="portal-card">
            <h2 style="margin:0 0 0.75rem;color:var(--ocop-green);font-size:1.05rem;">Lịch sử &amp; theo dõi đơn hàng (${state.customerOrders.total || 0})</h2>
            ${orders.map(o => `<div style="border:1px solid var(--ocop-border);border-radius:12px;padding:0.85rem;margin-bottom:0.7rem;font-size:0.83rem;">
                <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:0.5rem;">
                    <strong>${esc(o.order_code)}</strong>
                    <span class="portal-badge is-gold">${esc(o.order_status)} · ${esc(o.payment_status)}</span>
                </div>
                <div style="color:var(--ocop-muted);margin:0.3rem 0;">Nhận hàng: ${esc(o.recipient_name)} — ${esc(o.shipping_address)}, ${esc(o.province_code)}</div>
                <div>${(o.items || []).map(i => `• ${esc(i.product_name_snapshot)} × ${i.quantity} (${money(i.unit_price_snapshot)})`).join('<br>')}</div>
                <div style="margin-top:0.4rem;font-weight:800;color:var(--ocop-green);">Tổng cộng: ${money(o.total_amount)}</div>
            </div>`).join('') || '<p style="font-size:0.84rem;color:var(--ocop-muted);">Chưa có đơn hàng nào. <a href="index.html">Khám phá 252 sản phẩm OCOP</a>.</p>'}
        </div>
        <div class="portal-card">
            <h2 style="margin:0 0 0.75rem;color:var(--ocop-green);font-size:1.05rem;">Gửi đánh giá sản phẩm</h2>
            <form class="portal-form-grid" onsubmit="OcopPortal.submitReview(event)">
                <input name="productId" type="number" required class="portal-input" placeholder="ID sản phẩm (VD: 336)">
                <select name="rating" class="portal-select"><option value="5">5 sao</option><option value="4">4 sao</option><option value="3">3 sao</option><option value="2">2 sao</option><option value="1">1 sao</option></select>
                <input name="comment" required minlength="3" class="portal-input" placeholder="Nhận xét thực tế về sản phẩm...">
                <button type="submit" class="portal-btn">Gửi đánh giá</button>
            </form>
        </div>`;
    }

    // 2. SELLER VIEWS
    function renderSellerOrgSelector() {
        if (!state.sellerOrgs.length) return '';
        return `<div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:0.6rem;margin-bottom:0.9rem;">
            <strong style="color:var(--ocop-green);">Tổ chức bán hàng đang chọn:</strong>
            <select class="portal-select" style="width:auto;" onchange="OcopPortal.selectSellerOrg(this.value)">
                ${state.sellerOrgs.map(o => `<option value="${esc(o.id)}" ${o.id === state.activeSellerOrgId ? 'selected' : ''}>${esc(o.organization_name)} (${esc(o.verification_status)})</option>`).join('')}
            </select>
        </div>`;
    }

    function renderSellerDashboard() {
        const dash = state.sellerDashboard;
        return `<div class="portal-card">
            <h2 style="margin:0 0 0.75rem;color:var(--ocop-green);font-size:1.1rem;">Seller Dashboard — Hiệu quả kinh doanh &amp; Cửa hàng</h2>
            ${renderSellerOrgSelector()}
            ${dash ? `
                <div class="portal-kpi-grid" style="margin-bottom:0.9rem;">
                    <div class="portal-kpi"><div class="portal-kpi-label">Trạng thái duyệt</div><div class="portal-kpi-value" style="font-size:1.05rem;">${esc(dash.organization.verification_status)}</div></div>
                    <div class="portal-kpi"><div class="portal-kpi-label">Cửa hàng / Điểm bán</div><div class="portal-kpi-value">${dash.metrics.totalStores}</div></div>
                    <div class="portal-kpi"><div class="portal-kpi-label">Sản phẩm đang quản lý</div><div class="portal-kpi-value">${dash.metrics.totalProducts}</div></div>
                    <div class="portal-kpi"><div class="portal-kpi-label">Doanh thu đã xác nhận</div><div class="portal-kpi-value">${money(dash.metrics.confirmedRevenue)}</div></div>
                </div>
                ${dash.organization.verification_status !== 'approved' ? '<div style="padding:0.65rem;border-radius:10px;background:#FEF7E0;border:1px solid #E5C158;font-size:0.8rem;margin-bottom:0.85rem;">⚠️ Hồ sơ đang chờ xét duyệt: không thể tự đăng sản phẩm công khai.</div>' : ''}
                <h3 style="margin:0.6rem 0 0.5rem;color:var(--ocop-green);font-size:0.95rem;">Quản lý cửa hàng (${(dash.stores || []).length})</h3>
                <form class="portal-form-grid" onsubmit="OcopPortal.createStore(event)" style="margin-bottom:0.8rem;">
                    <input name="store_name" required class="portal-input" placeholder="Tên cửa hàng / điểm bán mới">
                    <input name="province_code" required class="portal-input" placeholder="Tỉnh / Thành phố">
                    <input name="address_detail" required class="portal-input" placeholder="Địa chỉ cửa hàng">
                    <button type="submit" class="portal-btn is-secondary">Thêm cửa hàng</button>
                </form>
                <div class="portal-table-wrap"><table class="portal-table">
                    <thead><tr><th>Mã</th><th>Tên cửa hàng</th><th>Tỉnh/thành</th><th>Địa chỉ</th><th>Trạng thái</th></tr></thead>
                    <tbody>${(dash.stores || []).map(s => `<tr><td>${esc(s.store_code)}</td><td>${esc(s.store_name)}</td><td>${esc(s.province_code)}</td><td>${esc(s.address_detail)}</td><td><span class="portal-badge is-green">${esc(s.store_status)}</span></td></tr>`).join('') || '<tr><td colspan="5">Chưa có cửa hàng nào.</td></tr>'}</tbody>
                </table></div>
            ` : '<p style="font-size:0.84rem;color:var(--ocop-muted);">Tài khoản chưa gắn với tổ chức bán hàng nào.</p>'}
        </div>`;
    }

    function renderSellerProducts() {
        const dash = state.sellerDashboard;
        if (!dash) return '<div class="portal-card">Chưa có tổ chức bán hàng để quản lý sản phẩm.</div>';
        return `<div class="portal-card">
            <h2 style="margin:0 0 0.75rem;color:var(--ocop-green);font-size:1.05rem;">Quản lý Sản phẩm, Giá, Tồn kho &amp; Media</h2>
            ${renderSellerOrgSelector()}
            <form class="portal-form-grid" onsubmit="OcopPortal.createSellerProduct(event)" style="margin-bottom:0.9rem;">
                <input name="name" required class="portal-input" placeholder="Tên sản phẩm">
                <input name="price" type="number" required min="1000" class="portal-input" placeholder="Giá bán (VNĐ)">
                <input name="packaging" class="portal-input" placeholder="Quy cách (VD: hộp 200g)">
                <select name="publication_status" class="portal-select">
                    <option value="draft">Lưu nháp</option>
                    <option value="pending_approval">Gửi duyệt</option>
                    ${dash.organization.verification_status === 'approved' ? '<option value="published">Đăng công khai</option>' : ''}
                </select>
                <button type="submit" class="portal-btn">Đăng sản phẩm mới</button>
            </form>
            <div class="portal-table-wrap" style="margin-bottom:0.9rem;"><table class="portal-table">
                <thead><tr><th>Mã</th><th>Sản phẩm</th><th>Giá (VNĐ)</th><th>Tồn kho</th><th>Trạng thái</th><th>Thao tác</th></tr></thead>
                <tbody>${(dash.products || []).map(p => `<tr>
                    <td>${esc(p.product_code)}</td>
                    <td>${esc(p.name)}</td>
                    <td><input type="number" min="1000" id="sp-price-${p.id}" class="portal-input" style="max-width:110px;" value="${p.price}"></td>
                    <td><input type="number" min="0" id="sp-stock-${p.id}" class="portal-input" style="max-width:85px;" value="${p.stockQuantity ?? 0}"></td>
                    <td><span class="portal-badge is-gold">${esc(p.publication_status)}</span></td>
                    <td style="display:flex;gap:0.3rem;">
                        <button type="button" class="portal-btn is-secondary" onclick="OcopPortal.updateProductPriceStock(${p.id})">Lưu</button>
                        <button type="button" class="portal-btn is-secondary" onclick="OcopPortal.toggleHideProduct(${p.id}, '${p.publication_status === 'archived' ? 'draft' : 'archived'}')">${p.publication_status === 'archived' ? 'Mở nháp' : 'Ẩn'}</button>
                    </td>
                </tr>`).join('') || '<tr><td colspan="6">Chưa có sản phẩm nào thuộc cửa hàng này.</td></tr>'}</tbody>
            </table></div>
            ${(dash.products || []).length ? `
            <h3 style="margin:0.8rem 0 0.5rem;color:var(--ocop-green);font-size:0.95rem;">Bổ sung ảnh / video sản phẩm</h3>
            <form class="portal-form-grid" onsubmit="OcopPortal.addSellerMedia(event)">
                <select name="productId" class="portal-select">${dash.products.map(p => `<option value="${p.id}">${esc(p.name)} (#${p.id})</option>`).join('')}</select>
                <select name="media_type" class="portal-select"><option value="image">Hình ảnh</option><option value="video">Video</option></select>
                <input name="src" required class="portal-input" placeholder="Đường dẫn ảnh/video (VD: assets/products/...)">
                <input name="alt_text" class="portal-input" placeholder="Mô tả ảnh/video">
                <button type="submit" class="portal-btn">Thêm media</button>
            </form>` : ''}
        </div>`;
    }

    function renderSellerOrders() {
        const dash = state.sellerDashboard;
        if (!dash) return '<div class="portal-card">Chưa có tổ chức bán hàng.</div>';
        return `<div class="portal-card">
            <h2 style="margin:0 0 0.75rem;color:var(--ocop-green);font-size:1.05rem;">Đơn hàng tiếp nhận (${(dash.orders || []).length})</h2>
            <div class="portal-table-wrap"><table class="portal-table">
                <thead><tr><th>Mã đơn</th><th>Người nhận</th><th>Tỉnh/thành</th><th>Tổng tiền</th><th>Trạng thái</th></tr></thead>
                <tbody>${(dash.orders || []).map(o => `<tr><td>${esc(o.order_code)}</td><td>${esc(o.recipient_name)}</td><td>${esc(o.province_code)}</td><td>${money(o.total_amount)}</td><td><span class="portal-badge is-gold">${esc(o.order_status)}</span></td></tr>`).join('') || '<tr><td colspan="5">Chưa có đơn hàng nào thuộc cửa hàng của bạn.</td></tr>'}</tbody>
            </table></div>
        </div>`;
    }

    // 3. ADMIN1 — SELLER_MODERATOR
    function renderModSellers() {
        const det = state.selectedSellerDetail;
        return `<div class="portal-card">
            <h2 style="margin:0 0 0.75rem;color:var(--ocop-green);font-size:1.08rem;">Kiểm duyệt Hồ sơ Người bán (SELLER_MODERATOR)</h2>
            <div style="display:flex;flex-wrap:wrap;gap:0.5rem;margin-bottom:0.8rem;">
                <input class="portal-input" style="max-width:260px;" value="${esc(state.adminSellers.search)}" onchange="OcopPortal.filterSellers(this.value)" placeholder="Tìm tên chủ thể, mã hoặc tỉnh...">
                <select class="portal-select" style="max-width:180px;" onchange="OcopPortal.filterSellerStatus(this.value)">
                    <option value="all" ${state.adminSellers.status === 'all' ? 'selected' : ''}>Tất cả trạng thái</option>
                    <option value="pending" ${state.adminSellers.status === 'pending' ? 'selected' : ''}>Chờ duyệt</option>
                    <option value="approved" ${state.adminSellers.status === 'approved' ? 'selected' : ''}>Đã duyệt</option>
                    <option value="rejected" ${state.adminSellers.status === 'rejected' ? 'selected' : ''}>Từ chối</option>
                </select>
            </div>
            <div class="portal-table-wrap"><table class="portal-table">
                <thead><tr><th>Mã</th><th>Chủ thể</th><th>Tỉnh/thành</th><th>Trạng thái</th><th>Xét duyệt</th></tr></thead>
                <tbody>${(state.adminSellers.sellers || []).map(s => `<tr>
                    <td>${esc(s.seller_code)}</td>
                    <td><strong>${esc(s.organization_name)}</strong><br><small>${esc(s.representative_name)}</small></td>
                    <td>${esc(s.province_code)}</td>
                    <td><span class="portal-badge ${s.verification_status === 'approved' ? 'is-green' : s.verification_status === 'rejected' ? 'is-red' : 'is-gold'}">${esc(s.verification_status)}</span></td>
                    <td style="display:flex;flex-wrap:wrap;gap:0.3rem;">
                        <button class="portal-btn is-secondary" onclick="OcopPortal.viewSellerDetail('${esc(s.id)}')">Hồ sơ &amp; Lịch sử</button>
                        <button class="portal-btn" onclick="OcopPortal.verifySeller('${esc(s.id)}','approved')">Duyệt</button>
                        <button class="portal-btn is-secondary" onclick="OcopPortal.verifySeller('${esc(s.id)}','needs_info')">Yêu cầu bổ sung</button>
                        <button class="portal-btn is-danger" onclick="OcopPortal.verifySeller('${esc(s.id)}','rejected')">Từ chối</button>
                    </td>
                </tr>`).join('') || '<tr><td colspan="5">Chưa có hồ sơ người bán nào.</td></tr>'}</tbody>
            </table></div>
        </div>
        ${det ? `<div class="portal-card">
            <h3 style="margin:0 0 0.5rem;color:var(--ocop-green);font-size:1rem;">Chi tiết hồ sơ: ${esc(det.organization.organization_name)}</h3>
            <p style="font-size:0.82rem;color:var(--ocop-muted);">Địa chỉ: ${esc(det.organization.address_detail)} · Cửa hàng: ${(det.stores || []).length}</p>
            <div class="portal-table-wrap"><table class="portal-table">
                <thead><tr><th>Thời gian</th><th>Trước</th><th>Sau</th><th>Ghi chú</th></tr></thead>
                <tbody>${(det.history || []).map(h => `<tr><td>${esc(h.created_at)}</td><td>${esc(h.previous_status || '-')}</td><td><strong>${esc(h.new_status)}</strong></td><td>${esc(h.note || '')}</td></tr>`).join('') || '<tr><td colspan="4">Chưa có lịch sử xét duyệt.</td></tr>'}</tbody>
            </table></div>
        </div>` : ''}`;
    }

    // 4. ADMIN2 — CONTENT_ADMIN
    function renderContentProducts() {
        const d = state.adminProducts;
        return `<div class="portal-card">
            <h2 style="margin:0 0 0.75rem;color:var(--ocop-green);font-size:1.08rem;">Kiểm duyệt Sản phẩm, Nội dung &amp; Hình ảnh (CONTENT_ADMIN)</h2>
            <div style="display:flex;flex-wrap:wrap;gap:0.5rem;margin-bottom:0.8rem;align-items:center;">
                <input class="portal-input" style="max-width:260px;" value="${esc(d.search)}" onchange="OcopPortal.filterProducts(this.value)" placeholder="Tìm tên sản phẩm, mã, tỉnh...">
                <span style="font-size:0.8rem;color:var(--ocop-muted);">Tổng: <strong>${d.total}</strong> sản phẩm (Trang ${d.page})</span>
                <button class="portal-btn is-secondary" ${d.page <= 1 ? 'disabled' : ''} onclick="OcopPortal.pageProducts(-1)">← Trước</button>
                <button class="portal-btn is-secondary" ${d.page * (d.pageSize || 25) >= d.total ? 'disabled' : ''} onclick="OcopPortal.pageProducts(1)">Sau →</button>
            </div>
            <div class="portal-table-wrap"><table class="portal-table">
                <thead><tr><th>ID</th><th>Mã SP</th><th>Tên sản phẩm</th><th>Tỉnh/thành</th><th>Giá</th><th>Trạng thái</th><th>Kiểm duyệt</th></tr></thead>
                <tbody>${(d.products || []).map(p => `<tr>
                    <td>${p.id}</td><td>${esc(p.product_code)}</td><td>${esc(p.name)}</td><td>${esc(p.province_name)}</td><td>${money(p.price)}</td>
                    <td><span class="portal-badge ${p.publication_status === 'published' ? 'is-green' : 'is-gold'}">${esc(p.publication_status)}</span></td>
                    <td style="display:flex;flex-wrap:wrap;gap:0.3rem;">
                        <button class="portal-btn" onclick="OcopPortal.moderateProduct(${p.id},'published')">Phê duyệt</button>
                        <button class="portal-btn is-secondary" onclick="OcopPortal.moderateProduct(${p.id},'archived')">Yêu cầu chỉnh sửa / Ẩn</button>
                        <button class="portal-btn is-danger" onclick="OcopPortal.moderateProduct(${p.id},'rejected')">Từ chối</button>
                    </td>
                </tr>`).join('')}</tbody>
            </table></div>
        </div>`;
    }

    function renderContentCerts() {
        return `<div class="portal-card">
            <h2 style="margin:0 0 0.5rem;color:var(--ocop-green);font-size:1.05rem;">Kiểm tra thông tin chứng nhận OCOP (${state.adminCerts.total || 0})</h2>
            <p style="margin:0 0 0.75rem;font-size:0.8rem;color:var(--ocop-muted);">Chỉ hiển thị hồ sơ đã đối chiếu từ nguồn chính thức. Không tự tạo chứng nhận OCOP giả.</p>
            <div class="portal-table-wrap"><table class="portal-table">
                <thead><tr><th>Sản phẩm</th><th>Chủ thể</th><th>Tỉnh</th><th>Phạm vi</th><th>Số QĐ</th><th>Trạng thái</th></tr></thead>
                <tbody>${(state.adminCerts.certifications || []).map(c => `<tr>
                    <td>${esc(c.product_name_record)}</td><td>${esc(c.producer_name)}</td><td>${esc(c.province_code)}</td>
                    <td>${esc(c.scope_level)}</td><td>${esc(c.certificate_number)}</td>
                    <td><span class="portal-badge is-green">${esc(c.verification_status)}</span></td>
                </tr>`).join('')}</tbody>
            </table></div>
        </div>`;
    }

    // 5. ADMIN3 — CUSTOMER_SUPPORT
    function renderSupportOrders() {
        return `<div class="portal-card">
            <h2 style="margin:0 0 0.5rem;color:var(--ocop-green);font-size:1.08rem;">Hỗ trợ Khách hàng, Khiếu nại &amp; Đổi trả (CUSTOMER_SUPPORT)</h2>
            <p style="margin:0 0 0.8rem;font-size:0.8rem;color:var(--ocop-muted);">Tra cứu đơn hàng và ghi nhận lịch sử xử lý hỗ trợ. Tài khoản CSKH không có quyền thay đổi phân quyền hệ thống.</p>
            <div class="portal-table-wrap"><table class="portal-table">
                <thead><tr><th>Mã đơn</th><th>Người nhận</th><th>Tỉnh</th><th>Tổng tiền</th><th>Trạng thái</th><th>Ghi nhận xử lý</th></tr></thead>
                <tbody>${(state.adminOrders.orders || []).map(o => `<tr>
                    <td>${esc(o.order_code)}</td><td>${esc(o.recipient_name)}</td><td>${esc(o.province_code)}</td>
                    <td>${money(o.total_amount)}</td><td><span class="portal-badge is-gold">${esc(o.order_status)}</span></td>
                    <td><button class="portal-btn is-secondary" onclick="OcopPortal.addSupportNote('${esc(o.id)}')">Ghi nhận xử lý</button></td>
                </tr>`).join('') || '<tr><td colspan="6">Chưa có đơn hàng nào cần xử lý hỗ trợ.</td></tr>'}</tbody>
            </table></div>
        </div>`;
    }

    // 6. ADMIN4 — ANALYST (Read-only)
    function renderAnalystDashboard(isSuper = false) {
        const a = state.adminAnalytics || {};
        const maxCount = Math.max(1, ...(a.productsByProvince || []).map(r => r.count));
        return `<div class="portal-card" style="margin-bottom:0.9rem;">
            <h2 style="margin:0 0 0.3rem;color:var(--ocop-green);font-size:1.1rem;">${isSuper ? 'Tổng quan Hệ thống OCOP Toàn quốc (SUPER_ADMIN)' : 'Báo cáo Phân tích & Thống kê Toàn quốc (ANALYST — Chỉ đọc)'}</h2>
            <p style="margin:0;font-size:0.8rem;color:var(--ocop-muted);">${isSuper ? 'Toàn quyền quản trị hệ thống, phân quyền RBAC và giám sát bảo mật (MFA đã xác thực).' : 'Chế độ xem thống kê độc lập; không có quyền chỉnh sửa dữ liệu nghiệp vụ.'}</p>
        </div>
        <div class="portal-kpi-grid">
            <div class="portal-kpi"><div class="portal-kpi-label">Sản phẩm toàn quốc</div><div class="portal-kpi-value">${a.totalProducts ?? 0}</div></div>
            <div class="portal-kpi"><div class="portal-kpi-label">Tài khoản</div><div class="portal-kpi-value">${a.totalUsers ?? 0}</div></div>
            <div class="portal-kpi"><div class="portal-kpi-label">Người bán</div><div class="portal-kpi-value">${a.totalSellers ?? 0} (${a.pendingSellers ?? 0} chờ)</div></div>
            <div class="portal-kpi"><div class="portal-kpi-label">Đơn hàng</div><div class="portal-kpi-value">${a.totalOrders ?? 0}</div></div>
            <div class="portal-kpi"><div class="portal-kpi-label">Doanh thu xác nhận</div><div class="portal-kpi-value">${money(a.confirmedRevenue)}</div></div>
            <div class="portal-kpi"><div class="portal-kpi-label">Hồ sơ OCOP đối chiếu</div><div class="portal-kpi-value">${a.localCertifiedRecords ?? 0}</div></div>
        </div>
        <div class="portal-card">
            <h3 style="margin:0 0 0.85rem;color:var(--ocop-green);font-size:1rem;">Phân bổ sản phẩm theo tỉnh/thành (Top 15)</h3>
            ${(a.productsByProvince || []).map(r => `<div class="portal-bar-row">
                <strong>${esc(r.province)}</strong>
                <div class="portal-bar-track"><div class="portal-bar-fill" style="width:${Math.round((r.count / maxCount) * 100)}%;"></div></div>
                <span style="text-align:right;font-weight:700;">${r.count}</span>
            </div>`).join('')}
        </div>`;
    }

    // 7. SUPER_ADMIN VIEWS
    function renderAdminUsers() {
        return `<div class="portal-card">
            <h2 style="margin:0 0 0.75rem;color:var(--ocop-green);font-size:1.05rem;">Quản lý Tài khoản &amp; Phân quyền (SUPER_ADMIN)</h2>
            <div class="portal-table-wrap"><table class="portal-table">
                <thead><tr><th>Email</th><th>Trạng thái</th><th>MFA</th><th>Vai trò</th><th>Cấp vai trò</th></tr></thead>
                <tbody>${(state.adminUsers.users || []).map(u => `<tr>
                    <td>${esc(u.email)}</td>
                    <td><span class="portal-badge is-green">${esc(u.accountStatus || 'active')}</span></td>
                    <td>${u.mfaEnabled ? '<span class="portal-badge is-gold">Bật</span>' : 'Tắt'}</td>
                    <td>${(u.roles || []).map(r => `<span class="portal-badge is-green">${esc(r.role)}</span>`).join(' ')}</td>
                    <td>
                        <select class="portal-select" style="width:auto;" onchange="if(this.value) OcopPortal.assignRole('${esc(u.id)}', this.value)">
                            <option value="">+ Thêm vai trò...</option>
                            <option value="seller_moderator">seller_moderator</option>
                            <option value="content_admin">content_admin</option>
                            <option value="customer_support">customer_support</option>
                            <option value="analyst">analyst</option>
                        </select>
                    </td>
                </tr>`).join('')}</tbody>
            </table></div>
        </div>`;
    }

    function renderAdminRoles() {
        return `<div class="portal-card">
            <h2 style="margin:0 0 0.75rem;color:var(--ocop-green);font-size:1.05rem;">Ma trận Vai trò &amp; Quyền hạn Hệ thống (SUPER_ADMIN)</h2>
            <div class="portal-table-wrap"><table class="portal-table">
                <thead><tr><th>Mã vai trò</th><th>Tên vai trò</th><th>Quyền hạn (Permissions)</th></tr></thead>
                <tbody>${(state.adminRoles || []).map(r => `<tr>
                    <td><strong>${esc(r.code)}</strong></td>
                    <td>${esc(r.name)}<br><small style="color:var(--ocop-muted);">${esc(r.description)}</small></td>
                    <td>${(r.permissions || []).map(p => `<span class="portal-badge is-gold" style="margin:2px;">${esc(p.code)}</span>`).join(' ')}</td>
                </tr>`).join('')}</tbody>
            </table></div>
        </div>`;
    }

    function renderAdminAudit() {
        return `<div class="portal-card">
            <h2 style="margin:0 0 0.75rem;color:var(--ocop-green);font-size:1.05rem;">Nhật ký hoạt động quản trị (${state.adminAuditLogs.length})</h2>
            <div class="portal-table-wrap"><table class="portal-table">
                <thead><tr><th>Thời gian</th><th>Hành động</th><th>Tài nguyên</th><th>Chi tiết</th></tr></thead>
                <tbody>${state.adminAuditLogs.map(l => `<tr><td>${esc(l.created_at)}</td><td><strong>${esc(l.action)}</strong></td><td>${esc(l.resource_type)} ${esc(l.resource_id || '')}</td><td><code>${esc(l.metadata)}</code></td></tr>`).join('') || '<tr><td colspan="4">Chưa có bản ghi kiểm toán.</td></tr>'}</tbody>
            </table></div>
        </div>
        <div class="portal-card">
            <h2 style="margin:0 0 0.75rem;color:var(--ocop-green);font-size:1.05rem;">Sự kiện bảo mật (${state.adminSecurityEvents.length})</h2>
            <div class="portal-table-wrap"><table class="portal-table">
                <thead><tr><th>Thời gian</th><th>Sự kiện</th><th>Mức độ</th><th>Chi tiết</th></tr></thead>
                <tbody>${state.adminSecurityEvents.map(e => `<tr><td>${esc(e.created_at)}</td><td><strong>${esc(e.event_type)}</strong></td><td><span class="portal-badge ${e.severity === 'warning' ? 'is-red' : 'is-green'}">${esc(e.severity)}</span></td><td><code>${esc(e.details)}</code></td></tr>`).join('') || '<tr><td colspan="4">Chưa có sự kiện bảo mật.</td></tr>'}</tbody>
            </table></div>
        </div>`;
    }

    // Shared Account Security (Password & Sessions)
    function renderAccountSecurity() {
        return `<div class="portal-card">
            <h2 style="margin:0 0 0.75rem;color:var(--ocop-green);font-size:1.05rem;">Đổi mật khẩu tài khoản</h2>
            <form class="portal-form-grid" onsubmit="OcopPortal.changePassword(event)">
                <input name="currentPassword" type="password" required class="portal-input" placeholder="Mật khẩu hiện tại">
                <input name="newPassword" type="password" required minlength="8" class="portal-input" placeholder="Mật khẩu mới (tối thiểu 8 ký tự)">
                <button type="submit" class="portal-btn">Cập nhật mật khẩu</button>
            </form>
        </div>
        <div class="portal-card">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:0.5rem;margin-bottom:0.75rem;">
                <h2 style="margin:0;color:var(--ocop-green);font-size:1.05rem;">Quản lý phiên đăng nhập (${state.sessions.length})</h2>
                <button type="button" class="portal-btn is-danger" onclick="OcopPortal.revokeAllSessions()">Thu hồi tất cả phiên</button>
            </div>
            <div class="portal-table-wrap"><table class="portal-table">
                <thead><tr><th>Thiết bị / Trình duyệt</th><th>IP</th><th>Hết hạn</th><th>Trạng thái</th></tr></thead>
                <tbody>${state.sessions.map(s => `<tr><td>${esc(s.userAgent || 'Trình duyệt')}</td><td>${esc(s.ipAddress || '-')}</td><td>${esc(s.expiresAt)}</td><td>${s.revokedAt ? '<span class="portal-badge is-red">Đã thu hồi</span>' : (s.isCurrent ? '<span class="portal-badge is-green">Phiên hiện tại</span>' : '<span class="portal-badge is-gold">Đang hoạt động</span>')}</td></tr>`).join('')}</tbody>
            </table></div>
        </div>`;
    }

    function render() {
        renderSidebar();
        renderTopbar();
        const host = document.getElementById('portal-content');
        if (!host) return;
        if (state.loading) {
            host.innerHTML = '<div class="portal-card">Đang tải dữ liệu theo quyền hạn từ máy chủ...</div>';
            return;
        }
        const map = {
            auth: renderAuth,
            forbidden: renderForbidden,
            'customer-home': renderCustomerHome,
            'customer-profile': renderCustomerProfile,
            'customer-orders': renderCustomerOrders,
            'seller-dashboard': renderSellerDashboard,
            'seller-products': renderSellerProducts,
            'seller-orders': renderSellerOrders,
            'mod-sellers': renderModSellers,
            'content-products': renderContentProducts,
            'content-certs': renderContentCerts,
            'support-orders': renderSupportOrders,
            'analyst-dashboard': () => renderAnalystDashboard(false),
            'super-overview': () => renderAnalystDashboard(true),
            'admin-users': renderAdminUsers,
            'admin-roles': renderAdminRoles,
            'admin-audit': renderAdminAudit,
            'account-security': renderAccountSecurity
        };
        host.innerHTML = (map[state.section] || renderAuth)();
    }

    window.OcopPortal = {
        go: section => loadSectionData(section),
        toggleSidebar() {
            document.getElementById('portal-shell')?.classList.toggle('sidebar-collapsed');
        },
        async handleLogin(e) {
            e.preventDefault();
            const fd = new FormData(e.target);
            try {
                await api.login({ email: fd.get('email'), password: fd.get('password'), mfaCode: fd.get('mfaCode') || null });
                state.user = (await api.me()).user;
                toast('Đăng nhập thành công!');
                loadSectionData(defaultSectionForUser());
            } catch (err) { toast(err.message, 'error'); }
        },
        async handleRegister(e) {
            e.preventDefault();
            const fd = new FormData(e.target);
            try {
                await api.register({ displayName: fd.get('displayName'), email: fd.get('email'), phone: fd.get('phone') || null, password: fd.get('password') });
                state.user = (await api.me()).user;
                toast('Tạo tài khoản thành công!');
                loadSectionData(defaultSectionForUser());
            } catch (err) { toast(err.message, 'error'); }
        },
        async logout() {
            await api.logout();
            state.user = null;
            state.selectedSellerDetail = null;
            toast('Đã đăng xuất an toàn.');
            loadSectionData('auth');
        },
        async changePassword(e) {
            e.preventDefault();
            const fd = new FormData(e.target);
            try {
                await api.changePassword({ currentPassword: fd.get('currentPassword'), newPassword: fd.get('newPassword') });
                toast('Đã đổi mật khẩu và thu hồi các phiên khác.');
                e.target.reset();
                loadSectionData('account-security');
            } catch (err) { toast(err.message, 'error'); }
        },
        async revokeAllSessions() {
            try {
                await api.revokeAllSessions();
                api.clearToken();
                state.user = null;
                toast('Đã thu hồi toàn bộ phiên đăng nhập.');
                loadSectionData('auth');
            } catch (err) { toast(err.message, 'error'); }
        },
        async saveProfile(e) {
            e.preventDefault();
            const fd = new FormData(e.target);
            try {
                state.customerProfile = await api.updateCustomerProfile({ display_name: fd.get('display_name'), preferred_province_code: fd.get('preferred_province_code') });
                toast('Đã lưu hồ sơ cá nhân.');
                render();
            } catch (err) { toast(err.message, 'error'); }
        },
        async addAddress(e) {
            e.preventDefault();
            const fd = new FormData(e.target);
            try {
                await api.addAddress({ recipient_name: fd.get('recipient_name'), phone: fd.get('phone'), province_code: fd.get('province_code'), address_detail: fd.get('address_detail'), is_default: Boolean(fd.get('is_default')) });
                toast('Đã thêm địa chỉ giao hàng.');
                loadSectionData('customer-profile');
            } catch (err) { toast(err.message, 'error'); }
        },
        async submitReview(e) {
            e.preventDefault();
            const fd = new FormData(e.target);
            try {
                await api.createReview(Number(fd.get('productId')), { rating: Number(fd.get('rating')), comment: fd.get('comment') });
                toast('Đã gửi đánh giá (chờ kiểm duyệt).');
                e.target.reset();
            } catch (err) { toast(err.message, 'error'); }
        },
        selectSellerOrg(id) {
            state.activeSellerOrgId = id;
            loadSectionData(state.section);
        },
        async createStore(e) {
            e.preventDefault();
            const fd = new FormData(e.target);
            try {
                await api.createStore(state.activeSellerOrgId, { store_name: fd.get('store_name'), province_code: fd.get('province_code'), address_detail: fd.get('address_detail') });
                toast('Đã thêm cửa hàng mới.');
                loadSectionData('seller-dashboard');
            } catch (err) { toast(err.message, 'error'); }
        },
        async createSellerProduct(e) {
            e.preventDefault();
            const fd = new FormData(e.target);
            try {
                await api.createSellerProduct(state.activeSellerOrgId, { name: fd.get('name'), price: Number(fd.get('price')), packaging: fd.get('packaging'), publication_status: fd.get('publication_status') });
                toast('Đã thêm sản phẩm mới.');
                loadSectionData('seller-products');
            } catch (err) { toast(err.message, 'error'); }
        },
        async updateProductPriceStock(productId) {
            const priceEl = document.getElementById(`sp-price-${productId}`);
            const stockEl = document.getElementById(`sp-stock-${productId}`);
            try {
                await api.updateSellerProduct(state.activeSellerOrgId, productId, { price: Number(priceEl?.value || 0), stock_quantity: Number(stockEl?.value || 0) });
                toast('Đã cập nhật giá và tồn kho.');
                loadSectionData('seller-products');
            } catch (err) { toast(err.message, 'error'); }
        },
        async toggleHideProduct(productId, status) {
            try {
                await api.updateSellerProduct(state.activeSellerOrgId, productId, { publication_status: status });
                toast('Đã cập nhật trạng thái hiển thị sản phẩm.');
                loadSectionData('seller-products');
            } catch (err) { toast(err.message, 'error'); }
        },
        async addSellerMedia(e) {
            e.preventDefault();
            const fd = new FormData(e.target);
            try {
                await api.addProductMedia(Number(fd.get('productId')), { media_type: fd.get('media_type'), src: fd.get('src'), alt_text: fd.get('alt_text') || '' });
                toast('Đã bổ sung media sản phẩm.');
                e.target.reset();
            } catch (err) { toast(err.message, 'error'); }
        },
        filterSellers(v) { state.adminSellers.search = v; state.adminSellers.page = 1; loadSectionData('mod-sellers'); },
        filterSellerStatus(v) { state.adminSellers.status = v; state.adminSellers.page = 1; loadSectionData('mod-sellers'); },
        async viewSellerDetail(orgId) {
            try {
                state.selectedSellerDetail = await api.adminSellerDetails(orgId);
                render();
            } catch (err) { toast(err.message, 'error'); }
        },
        async verifySeller(orgId, status) {
            const note = status === 'approved' ? 'Đạt yêu cầu xét duyệt' : (window.prompt('Nhập lý do / yêu cầu bổ sung:') || 'Cần bổ sung hồ sơ');
            try {
                await api.adminVerifySeller(orgId, { status, note });
                toast('Đã cập nhật trạng thái xét duyệt người bán.');
                loadSectionData('mod-sellers');
            } catch (err) { toast(err.message, 'error'); }
        },
        filterProducts(v) { state.adminProducts.search = v; state.adminProducts.page = 1; loadSectionData('content-products'); },
        pageProducts(delta) { state.adminProducts.page = Math.max(1, state.adminProducts.page + delta); loadSectionData('content-products'); },
        async moderateProduct(id, status) {
            try { await api.adminModerateProduct(id, { status }); toast('Đã cập nhật kiểm duyệt sản phẩm.'); loadSectionData('content-products'); }
            catch (err) { toast(err.message, 'error'); }
        },
        async addSupportNote(orderId) {
            const note = window.prompt('Nhập nội dung xử lý hỗ trợ / khiếu nại / đổi trả:');
            if (!note) return;
            try { await api.adminOrderSupportNote(orderId, { note }); toast('Đã ghi nhận lịch sử xử lý hỗ trợ.'); loadSectionData('support-orders'); }
            catch (err) { toast(err.message, 'error'); }
        },
        async assignRole(userId, roleCode) {
            try { await api.adminAssignRole(userId, { roleCode }); toast('Đã cấp vai trò ' + roleCode); loadSectionData('admin-users'); }
            catch (err) { toast(err.message, 'error'); }
        }
    };

    window.addEventListener('hashchange', () => {
        if (!state.user) return;
        const target = location.hash.replace(/^#/, '');
        if (target && target !== state.section) loadSectionData(target);
    });

    window.addEventListener('ocop:v2-auth-expired', () => {
        state.user = null;
        state.section = 'auth';
        toast('Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.', 'error');
        render();
    });

    async function init() {
        try {
            state.user = (await api.me()).user;
            const requested = location.hash.replace(/^#/, '');
            loadSectionData(requested || defaultSectionForUser());
            return;
        } catch {
            api.clearToken();
        }
        render();
    }

    document.addEventListener('DOMContentLoaded', init);
})();
