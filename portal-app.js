(function () {
    'use strict';

    const api = window.OcopPlatformApi;
    const state = {
        user: null,
        section: 'auth',
        loading: false,
        customerProfile: null,
        customerOrders: { orders: [], total: 0, page: 1 },
        sessions: [],
        sellerOrgs: [],
        activeSellerOrgId: null,
        sellerDashboard: null,
        adminAnalytics: null,
        adminSellers: { sellers: [], total: 0, page: 1, search: '', status: 'all' },
        adminProducts: { products: [], total: 0, page: 1, search: '', status: 'all' },
        adminCerts: { certifications: [], total: 0, page: 1, search: '' },
        adminOrders: { orders: [], total: 0, page: 1 },
        adminUsers: { users: [], total: 0, page: 1, search: '' },
        adminAuditLogs: []
    };

    function esc(v) {
        return String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
    }

    function money(n) {
        return Number(n || 0).toLocaleString('vi-VN') + ' ₫';
    }

    function hasRole(code) {
        if (!state.user || !Array.isArray(state.user.roles)) return false;
        return state.user.roles.some(r => r.role === code || r.role === 'super_admin');
    }

    function isAnyAdmin() {
        return ['super_admin', 'content_admin', 'seller_moderator', 'customer_support', 'analyst'].some(r =>
            state.user?.roles?.some(ur => ur.role === r)
        );
    }

    function isSuperAdmin() {
        return Boolean(state.user?.roles?.some(ur => ur.role === 'super_admin'));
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
        state.section = section;
        state.loading = true;
        render();
        try {
            if (!state.user) {
                state.section = 'auth';
                return;
            }
            if (section === 'customer-profile') {
                const [prof, sess] = await Promise.all([api.getCustomerProfile(), api.sessions()]);
                state.customerProfile = prof;
                state.sessions = sess.sessions || [];
            } else if (section === 'customer-orders') {
                state.customerOrders = await api.myOrders({ page: state.customerOrders.page, pageSize: 15 });
            } else if (section === 'seller-center') {
                const res = await api.mySellers();
                state.sellerOrgs = res.organizations || [];
                if (state.sellerOrgs.length && !state.activeSellerOrgId) {
                    state.activeSellerOrgId = state.sellerOrgs[0].id;
                }
                if (state.activeSellerOrgId) {
                    state.sellerDashboard = await api.sellerDashboard(state.activeSellerOrgId);
                } else {
                    state.sellerDashboard = null;
                }
            } else if (section === 'admin-overview') {
                state.adminAnalytics = (await api.adminAnalytics()).analytics;
            } else if (section === 'admin-sellers') {
                state.adminSellers = { ...state.adminSellers, ...(await api.adminSellers({ search: state.adminSellers.search, status: state.adminSellers.status, page: state.adminSellers.page })) };
            } else if (section === 'admin-products') {
                state.adminProducts = { ...state.adminProducts, ...(await api.adminProducts({ search: state.adminProducts.search, status: state.adminProducts.status, page: state.adminProducts.page })) };
            } else if (section === 'admin-certs') {
                state.adminCerts = { ...state.adminCerts, ...(await api.adminCertifications({ search: state.adminCerts.search, page: state.adminCerts.page })) };
            } else if (section === 'admin-orders') {
                state.adminOrders = await api.adminOrders({ page: state.adminOrders.page });
            } else if (section === 'admin-users') {
                state.adminUsers = { ...state.adminUsers, ...(await api.adminUsers({ search: state.adminUsers.search, page: state.adminUsers.page })) };
            } else if (section === 'admin-audit') {
                state.adminAuditLogs = (await api.adminAuditLogs({ limit: 60 })).logs || [];
            }
        } catch (err) {
            toast(err.message, 'error');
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
            items.push({ group: 'Khách hàng' });
            items.push({ id: 'customer-profile', icon: 'fa-user', label: 'Hồ sơ & Địa chỉ' });
            items.push({ id: 'customer-orders', icon: 'fa-bag-shopping', label: 'Đơn hàng & Đánh giá' });
            items.push({ group: 'Người bán OCOP' });
            items.push({ id: 'seller-center', icon: 'fa-store', label: 'Kênh Người bán' });

            if (isAnyAdmin()) {
                items.push({ group: 'Quản trị toàn quốc' });
                if (hasRole('analyst')) items.push({ id: 'admin-overview', icon: 'fa-chart-column', label: 'Tổng quan & Thống kê' });
                if (hasRole('seller_moderator')) items.push({ id: 'admin-sellers', icon: 'fa-building-circle-check', label: 'Duyệt người bán' });
                if (hasRole('content_admin') || hasRole('seller_moderator')) items.push({ id: 'admin-products', icon: 'fa-boxes-stacked', label: 'Duyệt sản phẩm' });
                if (hasRole('seller_moderator')) items.push({ id: 'admin-certs', icon: 'fa-award', label: 'Chứng nhận OCOP' });
                if (hasRole('customer_support')) items.push({ id: 'admin-orders', icon: 'fa-headset', label: 'Đơn hàng & Hỗ trợ' });
                if (isSuperAdmin()) {
                    items.push({ id: 'admin-users', icon: 'fa-users-gear', label: 'Tài khoản & Phân quyền' });
                    items.push({ id: 'admin-audit', icon: 'fa-shield-halved', label: 'Nhật ký kiểm toán' });
                }
            }
        }

        navEl.innerHTML = items.map(item => {
            if (item.group) return `<div class="portal-nav-group-label">${esc(item.group)}</div>`;
            return `<button type="button" class="portal-nav-btn ${state.section === item.id ? 'is-active' : ''}" onclick="OcopPortal.go('${item.id}')">
                <i class="fa-solid ${item.icon}" aria-hidden="true"></i>
                <span class="portal-nav-label">${esc(item.label)}</span>
            </button>`;
        }).join('') + `<div style="margin-top:auto;padding-top:0.75rem;border-top:1px solid rgba(255,255,255,0.14);">
            <a href="/" class="portal-nav-btn"><i class="fa-solid fa-arrow-left" aria-hidden="true"></i><span class="portal-nav-label">Về trang chủ OCOP</span></a>
        </div>`;
    }

    function renderTopbar() {
        const userEl = document.getElementById('portal-topbar-user');
        if (!userEl) return;
        if (!state.user) {
            userEl.innerHTML = '<span class="portal-badge is-gold">Chưa đăng nhập</span>';
            return;
        }
        const roleBadges = (state.user.roles || []).map(r => `<span class="portal-badge is-green">${esc(r.role)}</span>`).join(' ');
        userEl.innerHTML = `<div style="display:flex;flex-wrap:wrap;align-items:center;gap:0.45rem;">
            <span style="font-size:0.82rem;font-weight:700;">${esc(state.user.email)}</span>
            ${roleBadges}
            <button type="button" class="portal-btn is-secondary" onclick="OcopPortal.logout()"><i class="fa-solid fa-right-from-bracket"></i> Đăng xuất</button>
        </div>`;
    }

    function renderAuth() {
        return `<div class="portal-form-grid" style="align-items:start;">
            <form class="portal-card" onsubmit="OcopPortal.handleLogin(event)">
                <h2 style="margin:0 0 0.75rem;color:var(--ocop-green);font-size:1.1rem;">Đăng nhập tài khoản OCOP</h2>
                <div style="display:grid;gap:0.65rem;">
                    <input name="email" type="email" required class="portal-input" placeholder="Email đăng nhập">
                    <input name="password" type="password" required class="portal-input" placeholder="Mật khẩu">
                    <input name="mfaCode" type="text" class="portal-input" placeholder="Mã MFA (bắt buộc cho Super Admin, bỏ trống nếu tài khoản thường)">
                    <button type="submit" class="portal-btn"><i class="fa-solid fa-right-to-bracket"></i> Đăng nhập</button>
                </div>
            </form>
            <form class="portal-card" onsubmit="OcopPortal.handleRegister(event)">
                <h2 style="margin:0 0 0.75rem;color:var(--ocop-green);font-size:1.1rem;">Đăng ký khách hàng mới</h2>
                <div style="display:grid;gap:0.65rem;">
                    <input name="displayName" type="text" required class="portal-input" placeholder="Họ và tên hiển thị">
                    <input name="email" type="email" required class="portal-input" placeholder="Email">
                    <input name="phone" type="tel" class="portal-input" placeholder="Số điện thoại (tùy chọn)">
                    <input name="password" type="password" required minlength="8" class="portal-input" placeholder="Mật khẩu (tối thiểu 8 ký tự)">
                    <button type="submit" class="portal-btn is-gold"><i class="fa-solid fa-user-plus"></i> Tạo tài khoản</button>
                </div>
            </form>
        </div>`;
    }

    function renderCustomerProfile() {
        const p = state.customerProfile?.profile || {};
        const addrs = state.customerProfile?.addresses || [];
        return `
        <div class="portal-card">
            <h2 style="margin:0 0 0.75rem;color:var(--ocop-green);font-size:1.05rem;">Hồ sơ cá nhân (${esc(p.customer_code || '')})</h2>
            <form class="portal-form-grid" onsubmit="OcopPortal.saveProfile(event)">
                <input name="display_name" value="${esc(p.display_name || '')}" class="portal-input" placeholder="Tên hiển thị" required>
                <input name="preferred_province_code" value="${esc(p.preferred_province_code || '')}" class="portal-input" placeholder="Tỉnh/thành quan tâm (VD: Hà Nội, Lâm Đồng...)">
                <button type="submit" class="portal-btn">Lưu hồ sơ</button>
            </form>
        </div>
        <div class="portal-card">
            <h2 style="margin:0 0 0.75rem;color:var(--ocop-green);font-size:1.05rem;">Địa chỉ nhận hàng toàn quốc (${addrs.length})</h2>
            <form class="portal-form-grid" onsubmit="OcopPortal.addAddress(event)" style="margin-bottom:0.9rem;">
                <input name="recipient_name" required class="portal-input" placeholder="Tên người nhận">
                <input name="phone" required class="portal-input" placeholder="Số điện thoại">
                <input name="province_code" required class="portal-input" placeholder="Tỉnh / Thành phố">
                <input name="address_detail" required class="portal-input" placeholder="Số nhà, đường, phường/xã">
                <label style="display:flex;align-items:center;gap:0.4rem;font-size:0.8rem;"><input type="checkbox" name="is_default" checked> Đặt mặc định</label>
                <button type="submit" class="portal-btn">Thêm địa chỉ</button>
            </form>
            <div style="display:grid;gap:0.5rem;">
                ${addrs.map(a => `<div style="padding:0.65rem;border:1px solid var(--ocop-border);border-radius:10px;font-size:0.82rem;">
                    <strong>${esc(a.recipient_name)}</strong> · ${esc(a.phone)} ${a.is_default ? '<span class="portal-badge is-green">Mặc định</span>' : ''}<br>
                    ${esc(a.address_detail)}, ${esc(a.province_code)}
                </div>`).join('') || '<p style="font-size:0.82rem;color:var(--ocop-muted);">Chưa có địa chỉ nhận hàng.</p>'}
            </div>
        </div>
        <div class="portal-card">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:0.65rem;">
                <h2 style="margin:0;color:var(--ocop-green);font-size:1.05rem;">Phiên đăng nhập (${state.sessions.length})</h2>
                <button type="button" class="portal-btn is-danger" onclick="OcopPortal.revokeAllSessions()">Thu hồi toàn bộ phiên</button>
            </div>
            <div class="portal-table-wrap"><table class="portal-table">
                <thead><tr><th>Tạo lúc</th><th>Hết hạn</th><th>Trạng thái</th></tr></thead>
                <tbody>${state.sessions.map(s => `<tr><td>${esc(s.createdAt)}</td><td>${esc(s.expiresAt)}</td><td>${s.revokedAt ? '<span class="portal-badge is-red">Đã thu hồi</span>' : s.isCurrent ? '<span class="portal-badge is-green">Phiên hiện tại</span>' : '<span class="portal-badge is-gold">Đang hoạt động</span>'}</td></tr>`).join('')}</tbody>
            </table></div>
        </div>`;
    }

    function renderCustomerOrders() {
        const orders = state.customerOrders?.orders || [];
        return `<div class="portal-card">
            <h2 style="margin:0 0 0.75rem;color:var(--ocop-green);font-size:1.05rem;">Đơn hàng của tôi (${state.customerOrders.total || 0})</h2>
            ${orders.map(o => `<div style="border:1px solid var(--ocop-border);border-radius:12px;padding:0.85rem;margin-bottom:0.75rem;font-size:0.82rem;">
                <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:0.5rem;">
                    <strong>${esc(o.order_code)}</strong>
                    <span class="portal-badge is-gold">${esc(o.order_status)} · ${esc(o.payment_status)}</span>
                </div>
                <div style="color:var(--ocop-muted);margin:0.3rem 0;">Nhận hàng: ${esc(o.recipient_name)} — ${esc(o.shipping_address)}, ${esc(o.province_code)}</div>
                <div>${(o.items || []).map(i => `• ${esc(i.product_name_snapshot)} × ${i.quantity} (${money(i.unit_price_snapshot)})`).join('<br>')}</div>
                <div style="margin-top:0.4rem;font-weight:800;color:var(--ocop-green);">Tổng cộng: ${money(o.total_amount)}</div>
            </div>`).join('') || '<p style="font-size:0.84rem;color:var(--ocop-muted);">Bạn chưa có đơn hàng nào trên hệ thống v2. <a href="/">Khám phá 252 đặc sản OCOP</a>.</p>'}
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

    function renderSellerCenter() {
        const dash = state.sellerDashboard;
        return `<div class="portal-card">
            <h2 style="margin:0 0 0.75rem;color:var(--ocop-green);font-size:1.05rem;">Đăng ký tổ chức / Chủ thể OCOP mới</h2>
            <form class="portal-form-grid" onsubmit="OcopPortal.registerSeller(event)">
                <input name="organization_name" required class="portal-input" placeholder="Tên hợp tác xã / Doanh nghiệp / Chủ thể">
                <select name="business_type" class="portal-select"><option value="cooperative">Hợp tác xã</option><option value="enterprise">Doanh nghiệp</option><option value="household_business">Hộ kinh doanh</option><option value="craft_village">Làng nghề</option></select>
                <input name="representative_name" required class="portal-input" placeholder="Người đại diện">
                <input name="contact_phone" required class="portal-input" placeholder="Số điện thoại liên hệ">
                <input name="province_code" required class="portal-input" placeholder="Tỉnh / Thành phố">
                <input name="address_detail" required class="portal-input" placeholder="Địa chỉ trụ sở">
                <button type="submit" class="portal-btn">Gửi hồ sơ xét duyệt</button>
            </form>
        </div>
        ${state.sellerOrgs.length ? `
        <div class="portal-card">
            <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:0.6rem;margin-bottom:0.8rem;">
                <h2 style="margin:0;color:var(--ocop-green);font-size:1.05rem;">Tổ chức của bạn</h2>
                <select class="portal-select" style="width:auto;" onchange="OcopPortal.selectSellerOrg(this.value)">
                    ${state.sellerOrgs.map(o => `<option value="${esc(o.id)}" ${o.id === state.activeSellerOrgId ? 'selected' : ''}>${esc(o.organization_name)} (${esc(o.verification_status)})</option>`).join('')}
                </select>
            </div>
            ${dash ? `
                <div class="portal-kpi-grid" style="margin-bottom:0.9rem;">
                    <div class="portal-kpi"><div class="portal-kpi-label">Trạng thái duyệt</div><div class="portal-kpi-value" style="font-size:1.05rem;">${esc(dash.organization.verification_status)}</div></div>
                    <div class="portal-kpi"><div class="portal-kpi-label">Cửa hàng</div><div class="portal-kpi-value">${dash.metrics.totalStores}</div></div>
                    <div class="portal-kpi"><div class="portal-kpi-label">Sản phẩm</div><div class="portal-kpi-value">${dash.metrics.totalProducts}</div></div>
                    <div class="portal-kpi"><div class="portal-kpi-label">Doanh số đã xác nhận</div><div class="portal-kpi-value">${money(dash.metrics.confirmedRevenue)}</div></div>
                </div>
                ${dash.organization.verification_status !== 'approved' ? '<div style="padding:0.65rem;border-radius:10px;background:#FEF7E0;border:1px solid #E5C158;font-size:0.8rem;margin-bottom:0.8rem;">⚠️ Hồ sơ đang chờ duyệt: bạn chỉ có thể lưu sản phẩm nháp, chưa được đăng công khai.</div>' : ''}
                <form class="portal-form-grid" onsubmit="OcopPortal.createStore(event)" style="margin-bottom:0.9rem;">
                    <input name="store_name" required class="portal-input" placeholder="Tên cửa hàng / điểm bán mới">
                    <input name="province_code" required class="portal-input" placeholder="Tỉnh / Thành phố">
                    <input name="address_detail" required class="portal-input" placeholder="Địa chỉ cửa hàng">
                    <button type="submit" class="portal-btn is-secondary">Thêm cửa hàng</button>
                </form>
                <form class="portal-form-grid" onsubmit="OcopPortal.createSellerProduct(event)" style="margin-bottom:0.9rem;">
                    <input name="name" required class="portal-input" placeholder="Tên sản phẩm OCOP">
                    <input name="price" type="number" required min="1000" class="portal-input" placeholder="Giá bán (VNĐ)">
                    <input name="packaging" class="portal-input" placeholder="Quy cách (VD: hộp 200g)">
                    <select name="publication_status" class="portal-select">
                        <option value="draft">Lưu nháp</option>
                        <option value="pending_approval">Gửi duyệt</option>
                        ${dash.organization.verification_status === 'approved' ? '<option value="published">Đăng công khai</option>' : ''}
                    </select>
                    <button type="submit" class="portal-btn">Thêm sản phẩm</button>
                </form>
                <div class="portal-table-wrap" style="margin-bottom:0.9rem;"><table class="portal-table">
                    <thead><tr><th>Mã</th><th>Sản phẩm</th><th>Giá (VNĐ)</th><th>Tồn kho</th><th>Trạng thái</th><th>Cập nhật</th></tr></thead>
                    <tbody>${(dash.products || []).map(p => `<tr>
                        <td>${esc(p.product_code)}</td>
                        <td>${esc(p.name)}</td>
                        <td><input type="number" min="1000" id="sp-price-${p.id}" class="portal-input" style="max-width:110px;" value="${p.price}"></td>
                        <td><input type="number" min="0" id="sp-stock-${p.id}" class="portal-input" style="max-width:85px;" value="${p.stockQuantity ?? 0}"></td>
                        <td><span class="portal-badge is-gold">${esc(p.publication_status)}</span></td>
                        <td><button type="button" class="portal-btn is-secondary" onclick="OcopPortal.updateProductPriceStock(${p.id})">Lưu</button></td>
                    </tr>`).join('') || '<tr><td colspan="6">Chưa có sản phẩm nào thuộc tổ chức này.</td></tr>'}</tbody>
                </table></div>
                ${(dash.products || []).length ? `
                <h3 style="margin:0.8rem 0 0.5rem;color:var(--ocop-green);font-size:0.95rem;">Bổ sung ảnh / video sản phẩm</h3>
                <form class="portal-form-grid" onsubmit="OcopPortal.addSellerMedia(event)" style="margin-bottom:0.9rem;">
                    <select name="productId" class="portal-select">${dash.products.map(p => `<option value="${p.id}">${esc(p.name)} (#${p.id})</option>`).join('')}</select>
                    <select name="media_type" class="portal-select"><option value="image">Hình ảnh</option><option value="video">Video</option></select>
                    <input name="src" required class="portal-input" placeholder="Đường dẫn ảnh/video (VD: assets/products/...)">
                    <input name="alt_text" class="portal-input" placeholder="Mô tả ảnh/video">
                    <button type="submit" class="portal-btn">Thêm media</button>
                </form>` : ''}
                ${(dash.orders || []).length ? `
                <h3 style="margin:0.8rem 0 0.5rem;color:var(--ocop-green);font-size:0.95rem;">Đơn hàng của tổ chức (${dash.orders.length})</h3>
                <div class="portal-table-wrap"><table class="portal-table">
                    <thead><tr><th>Mã đơn</th><th>Người nhận</th><th>Trạng thái</th><th>Tổng tiền</th></tr></thead>
                    <tbody>${dash.orders.map(o => `<tr><td>${esc(o.order_code)}</td><td>${esc(o.recipient_name)}</td><td><span class="portal-badge is-gold">${esc(o.order_status)}</span></td><td>${money(o.total_amount)}</td></tr>`).join('')}</tbody>
                </table></div>` : ''}
            ` : ''}
        </div>` : ''}`;
    }

    function renderAdminOverview() {
        const a = state.adminAnalytics || {};
        const maxCount = Math.max(1, ...(a.productsByProvince || []).map(r => r.count));
        return `<div class="portal-kpi-grid">
            <div class="portal-kpi"><div class="portal-kpi-label">Sản phẩm toàn quốc</div><div class="portal-kpi-value">${a.totalProducts ?? 0}</div></div>
            <div class="portal-kpi"><div class="portal-kpi-label">Tài khoản</div><div class="portal-kpi-value">${a.totalUsers ?? 0}</div></div>
            <div class="portal-kpi"><div class="portal-kpi-label">Chủ thể / Người bán</div><div class="portal-kpi-value">${a.totalSellers ?? 0} (${a.pendingSellers ?? 0} chờ)</div></div>
            <div class="portal-kpi"><div class="portal-kpi-label">Đơn hàng</div><div class="portal-kpi-value">${a.totalOrders ?? 0}</div></div>
            <div class="portal-kpi"><div class="portal-kpi-label">Hồ sơ OCOP đã đối chiếu</div><div class="portal-kpi-value">${a.localCertifiedRecords ?? 0}</div></div>
        </div>
        <div class="portal-card">
            <h2 style="margin:0 0 0.85rem;color:var(--ocop-green);font-size:1.05rem;">Thống kê sản phẩm theo tỉnh/thành (Top 15)</h2>
            ${(a.productsByProvince || []).map(r => `<div class="portal-bar-row">
                <strong style="truncate;">${esc(r.province)}</strong>
                <div class="portal-bar-track"><div class="portal-bar-fill" style="width:${Math.round((r.count / maxCount) * 100)}%;"></div></div>
                <span style="text-align:right;font-weight:700;">${r.count}</span>
            </div>`).join('')}
        </div>`;
    }

    function renderAdminSellers() {
        return `<div class="portal-card">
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
                <thead><tr><th>Mã</th><th>Chủ thể</th><th>Tỉnh/thành</th><th>Trạng thái</th><th>Thao tác</th></tr></thead>
                <tbody>${(state.adminSellers.sellers || []).map(s => `<tr>
                    <td>${esc(s.seller_code)}</td><td><strong>${esc(s.organization_name)}</strong><br><small>${esc(s.representative_name)}</small></td>
                    <td>${esc(s.province_code)}</td>
                    <td><span class="portal-badge ${s.verification_status === 'approved' ? 'is-green' : s.verification_status === 'rejected' ? 'is-red' : 'is-gold'}">${esc(s.verification_status)}</span></td>
                    <td style="display:flex;gap:0.3rem;">
                        <button class="portal-btn" onclick="OcopPortal.verifySeller('${esc(s.id)}','approved')">Duyệt</button>
                        <button class="portal-btn is-danger" onclick="OcopPortal.verifySeller('${esc(s.id)}','rejected')">Từ chối</button>
                    </td>
                </tr>`).join('') || '<tr><td colspan="5">Chưa có tổ chức người bán nào.</td></tr>'}</tbody>
            </table></div>
        </div>`;
    }

    function renderAdminProducts() {
        const d = state.adminProducts;
        return `<div class="portal-card">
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
                    <td style="display:flex;gap:0.3rem;">
                        <button class="portal-btn" onclick="OcopPortal.moderateProduct(${p.id},'published')">Công khai</button>
                        <button class="portal-btn is-secondary" onclick="OcopPortal.moderateProduct(${p.id},'archived')">Ẩn</button>
                    </td>
                </tr>`).join('')}</tbody>
            </table></div>
        </div>`;
    }

    function renderAdminCerts() {
        return `<div class="portal-card">
            <h2 style="margin:0 0 0.75rem;color:var(--ocop-green);font-size:1.05rem;">Hồ sơ chứng nhận OCOP (${state.adminCerts.total || 0})</h2>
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

    function renderAdminOrders() {
        return `<div class="portal-card">
            <h2 style="margin:0 0 0.75rem;color:var(--ocop-green);font-size:1.05rem;">Đơn hàng toàn quốc (${state.adminOrders.total || 0})</h2>
            <div class="portal-table-wrap"><table class="portal-table">
                <thead><tr><th>Mã đơn</th><th>Người nhận</th><th>Tỉnh</th><th>Tổng tiền</th><th>Trạng thái</th></tr></thead>
                <tbody>${(state.adminOrders.orders || []).map(o => `<tr><td>${esc(o.order_code)}</td><td>${esc(o.recipient_name)}</td><td>${esc(o.province_code)}</td><td>${money(o.total_amount)}</td><td><span class="portal-badge is-gold">${esc(o.order_status)}</span></td></tr>`).join('') || '<tr><td colspan="5">Chưa có đơn hàng nào.</td></tr>'}</tbody>
            </table></div>
        </div>`;
    }

    function renderAdminUsers() {
        return `<div class="portal-card">
            <h2 style="margin:0 0 0.75rem;color:var(--ocop-green);font-size:1.05rem;">Quản lý tài khoản & Phân quyền (Super Admin)</h2>
            <div class="portal-table-wrap"><table class="portal-table">
                <thead><tr><th>Email</th><th>Vai trò</th><th>Cấp vai trò</th></tr></thead>
                <tbody>${(state.adminUsers.users || []).map(u => `<tr>
                    <td>${esc(u.email)}</td>
                    <td>${(u.roles || []).map(r => `<span class="portal-badge is-green">${esc(r.role)}</span>`).join(' ')}</td>
                    <td>
                        <select class="portal-select" style="width:auto;" onchange="if(this.value) OcopPortal.assignRole('${esc(u.id)}', this.value)">
                            <option value="">+ Thêm vai trò...</option>
                            <option value="content_admin">content_admin</option>
                            <option value="seller_moderator">seller_moderator</option>
                            <option value="customer_support">customer_support</option>
                            <option value="analyst">analyst</option>
                        </select>
                    </td>
                </tr>`).join('')}</tbody>
            </table></div>
        </div>`;
    }

    function renderAdminAudit() {
        return `<div class="portal-card">
            <h2 style="margin:0 0 0.75rem;color:var(--ocop-green);font-size:1.05rem;">Nhật ký kiểm toán quản trị (${state.adminAuditLogs.length})</h2>
            <div class="portal-table-wrap"><table class="portal-table">
                <thead><tr><th>Thời gian</th><th>Hành động</th><th>Tài nguyên</th><th>Chi tiết</th></tr></thead>
                <tbody>${state.adminAuditLogs.map(l => `<tr><td>${esc(l.created_at)}</td><td><strong>${esc(l.action)}</strong></td><td>${esc(l.resource_type)} ${esc(l.resource_id || '')}</td><td><code>${esc(l.metadata)}</code></td></tr>`).join('') || '<tr><td colspan="4">Chưa có bản ghi kiểm toán.</td></tr>'}</tbody>
            </table></div>
        </div>`;
    }

    function render() {
        renderSidebar();
        renderTopbar();
        const host = document.getElementById('portal-content');
        if (!host) return;
        if (state.loading) {
            host.innerHTML = '<div class="portal-card">Đang tải dữ liệu từ máy chủ...</div>';
            return;
        }
        const map = {
            auth: renderAuth,
            'customer-profile': renderCustomerProfile,
            'customer-orders': renderCustomerOrders,
            'seller-center': renderSellerCenter,
            'admin-overview': renderAdminOverview,
            'admin-sellers': renderAdminSellers,
            'admin-products': renderAdminProducts,
            'admin-certs': renderAdminCerts,
            'admin-orders': renderAdminOrders,
            'admin-users': renderAdminUsers,
            'admin-audit': renderAdminAudit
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
                loadSectionData(isAnyAdmin() ? 'admin-overview' : 'customer-profile');
            } catch (err) { toast(err.message, 'error'); }
        },
        async handleRegister(e) {
            e.preventDefault();
            const fd = new FormData(e.target);
            try {
                await api.register({ displayName: fd.get('displayName'), email: fd.get('email'), phone: fd.get('phone') || null, password: fd.get('password') });
                state.user = (await api.me()).user;
                toast('Tạo tài khoản thành công!');
                loadSectionData('customer-profile');
            } catch (err) { toast(err.message, 'error'); }
        },
        async logout() {
            await api.logout();
            state.user = null;
            toast('Đã đăng xuất an toàn.');
            loadSectionData('auth');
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
        async registerSeller(e) {
            e.preventDefault();
            const fd = new FormData(e.target);
            try {
                const res = await api.registerSeller(Object.fromEntries(fd.entries()));
                state.activeSellerOrgId = res.organization.id;
                state.user = (await api.me()).user;
                toast('Đã gửi hồ sơ đăng ký chủ thể OCOP!');
                loadSectionData('seller-center');
            } catch (err) { toast(err.message, 'error'); }
        },
        selectSellerOrg(id) {
            state.activeSellerOrgId = id;
            loadSectionData('seller-center');
        },
        async createStore(e) {
            e.preventDefault();
            const fd = new FormData(e.target);
            try {
                await api.createStore(state.activeSellerOrgId, {
                    store_name: fd.get('store_name'), province_code: fd.get('province_code'), address_detail: fd.get('address_detail')
                });
                toast('Đã thêm cửa hàng mới.');
                loadSectionData('seller-center');
            } catch (err) { toast(err.message, 'error'); }
        },
        async createSellerProduct(e) {
            e.preventDefault();
            const fd = new FormData(e.target);
            try {
                await api.createSellerProduct(state.activeSellerOrgId, {
                    name: fd.get('name'), price: Number(fd.get('price')), packaging: fd.get('packaging'), publication_status: fd.get('publication_status')
                });
                toast('Đã thêm sản phẩm mới.');
                loadSectionData('seller-center');
            } catch (err) { toast(err.message, 'error'); }
        },
        async updateProductPriceStock(productId) {
            const priceEl = document.getElementById(`sp-price-${productId}`);
            const stockEl = document.getElementById(`sp-stock-${productId}`);
            try {
                await api.updateSellerProduct(state.activeSellerOrgId, productId, {
                    price: Number(priceEl?.value || 0),
                    stock_quantity: Number(stockEl?.value || 0)
                });
                toast('Đã cập nhật giá và tồn kho.');
                loadSectionData('seller-center');
            } catch (err) { toast(err.message, 'error'); }
        },
        async addSellerMedia(e) {
            e.preventDefault();
            const fd = new FormData(e.target);
            try {
                await api.addProductMedia(Number(fd.get('productId')), {
                    media_type: fd.get('media_type'),
                    src: fd.get('src'),
                    alt_text: fd.get('alt_text') || ''
                });
                toast('Đã bổ sung media sản phẩm.');
                e.target.reset();
            } catch (err) { toast(err.message, 'error'); }
        },
        filterSellers(v) { state.adminSellers.search = v; state.adminSellers.page = 1; loadSectionData('admin-sellers'); },
        filterSellerStatus(v) { state.adminSellers.status = v; state.adminSellers.page = 1; loadSectionData('admin-sellers'); },
        async verifySeller(orgId, status) {
            try { await api.adminVerifySeller(orgId, { status }); toast('Đã cập nhật trạng thái chủ thể.'); loadSectionData('admin-sellers'); }
            catch (err) { toast(err.message, 'error'); }
        },
        filterProducts(v) { state.adminProducts.search = v; state.adminProducts.page = 1; loadSectionData('admin-products'); },
        pageProducts(delta) { state.adminProducts.page = Math.max(1, state.adminProducts.page + delta); loadSectionData('admin-products'); },
        async moderateProduct(id, status) {
            try { await api.adminModerateProduct(id, { status }); toast('Đã cập nhật kiểm duyệt sản phẩm.'); loadSectionData('admin-products'); }
            catch (err) { toast(err.message, 'error'); }
        },
        async assignRole(userId, roleCode) {
            try { await api.adminAssignRole(userId, { roleCode }); toast('Đã cấp vai trò ' + roleCode); loadSectionData('admin-users'); }
            catch (err) { toast(err.message, 'error'); }
        }
    };

    window.addEventListener('ocop:v2-auth-expired', () => {
        state.user = null;
        state.section = 'auth';
        toast('Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.', 'error');
        render();
    });

    async function init() {
        if (api.getToken()) {
            try {
                state.user = (await api.me()).user;
                loadSectionData(isAnyAdmin() ? 'admin-overview' : 'customer-profile');
                return;
            } catch {
                api.clearToken();
            }
        }
        render();
    }

    document.addEventListener('DOMContentLoaded', init);
})();
