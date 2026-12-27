(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.OcopPlatformApi = factory();
    }
}(typeof globalThis !== 'undefined' ? globalThis : window, function () {
    'use strict';

    const SESSION_KEY = 'ocop_v2_session_token';
    let inMemoryToken = '';

    function getToken() {
        try {
            const stored = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(SESSION_KEY) : '';
            return stored || inMemoryToken || '';
        } catch {
            return inMemoryToken || '';
        }
    }

    function setToken(token) {
        inMemoryToken = String(token || '');
        try {
            if (typeof sessionStorage !== 'undefined') {
                if (inMemoryToken) sessionStorage.setItem(SESSION_KEY, inMemoryToken);
                else sessionStorage.removeItem(SESSION_KEY);
            }
        } catch {}
    }

    function clearToken() {
        setToken('');
    }

    function resolveApiBase() {
        const metaBase = (typeof document !== 'undefined' && document.querySelector('meta[name="ocop-api-base"]')?.content.trim()) || '';
        if (metaBase) return metaBase.replace(/\/+$/, '');
        if (typeof location !== 'undefined') {
            if (location.hostname.endsWith('.github.io')) return 'https://ocop-sales-copilot.onrender.com';
            if ((location.hostname === '127.0.0.1' || location.hostname === 'localhost') && location.port && location.port !== '3000') {
                return 'http://127.0.0.1:3000';
            }
        }
        return '';
    }

    function apiUrl(path, query) {
        const base = resolveApiBase();
        let url = base ? base + path : path;
        if (query && typeof query === 'object') {
            const params = new URLSearchParams();
            for (const [k, v] of Object.entries(query)) {
                if (v !== undefined && v !== null && v !== '') params.set(k, String(v));
            }
            const qs = params.toString();
            if (qs) url += (url.includes('?') ? '&' : '?') + qs;
        }
        return url;
    }

    async function request(method, path, { body, query, retry = method === 'GET' ? 1 : 0 } = {}) {
        const headers = { Accept: 'application/json', 'X-OCOP-CSRF': '1' };
        const token = getToken();
        if (token) headers.Authorization = 'Bearer ' + token;
        if (body !== undefined) headers['Content-Type'] = 'application/json';

        let lastErr = null;
        for (let attempt = 0; attempt <= retry; attempt++) {
            try {
                const res = await fetch(apiUrl(path, query), {
                    method,
                    headers,
                    credentials: 'include',
                    body: body !== undefined ? JSON.stringify(body) : undefined
                });
                const data = await res.json().catch(() => ({}));
                if (res.status === 401) {
                    clearToken();
                    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
                        window.dispatchEvent(new CustomEvent('ocop:v2-auth-expired', { detail: { path } }));
                    }
                    const err = new Error(data.error || 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.');
                    err.status = 401;
                    throw err;
                }
                if (res.status === 403) {
                    const err = new Error(data.error || 'Bạn không có quyền thực hiện thao tác này.');
                    err.status = 403;
                    throw err;
                }
                if (!res.ok) {
                    const err = new Error(data.error || 'Yêu cầu thất bại (HTTP ' + res.status + ').');
                    err.status = res.status;
                    throw err;
                }
                return data;
            } catch (err) {
                lastErr = err;
                if (err.status || attempt >= retry) throw err;
                await new Promise(r => setTimeout(r, 350));
            }
        }
        throw lastErr;
    }

    return {
        getToken,
        setToken,
        clearToken,
        request,
        // Auth
        async register(payload) {
            const res = await request('POST', '/api/v2/auth/register', { body: payload });
            if (res.token) setToken(res.token);
            return res;
        },
        async login(payload) {
            const res = await request('POST', '/api/v2/auth/login', { body: payload });
            if (res.token) setToken(res.token);
            return res;
        },
        async logout() {
            try { await request('POST', '/api/v2/auth/logout'); } finally { clearToken(); }
        },
        me: () => request('GET', '/api/v2/auth/me'),
        sessions: () => request('GET', '/api/v2/auth/sessions'),
        revokeAllSessions: () => request('POST', '/api/v2/auth/sessions/revoke-all'),
        changePassword: body => request('POST', '/api/v2/auth/change-password', { body }),
        requestPasswordReset: email => request('POST', '/api/v2/auth/password-reset/request', { body: { email } }),
        // Customer
        getCustomerProfile: () => request('GET', '/api/v2/customer/profile'),
        updateCustomerProfile: body => request('PATCH', '/api/v2/customer/profile', { body }),
        addAddress: body => request('POST', '/api/v2/customer/addresses', { body }),
        myOrders: query => request('GET', '/api/v2/orders/mine', { query }),
        createOrder: body => request('POST', '/api/v2/orders', { body }),
        createReview: (productId, body) => request('POST', `/api/v2/products/${productId}/reviews`, { body }),
        // Seller
        mySellers: () => request('GET', '/api/v2/sellers/mine'),
        registerSeller: body => request('POST', '/api/v2/sellers/register', { body }),
        sellerDashboard: orgId => request('GET', `/api/v2/sellers/${encodeURIComponent(orgId)}/dashboard`),
        createStore: (orgId, body) => request('POST', `/api/v2/sellers/${encodeURIComponent(orgId)}/stores`, { body }),
        createSellerProduct: (orgId, body) => request('POST', `/api/v2/sellers/${encodeURIComponent(orgId)}/products`, { body }),
        updateSellerProduct: (orgId, productId, body) => request('PATCH', `/api/v2/sellers/${encodeURIComponent(orgId)}/products/${productId}`, { body }),
        addProductMedia: (productId, body) => request('POST', `/api/v2/products/${productId}/media`, { body }),
        // Admin (role-scoped on backend)
        adminAnalytics: () => request('GET', '/api/v2/admin/analytics'),
        adminSellers: query => request('GET', '/api/v2/admin/sellers', { query }),
        adminSellerDetails: orgId => request('GET', `/api/v2/admin/sellers/${encodeURIComponent(orgId)}/details`),
        adminVerifySeller: (orgId, body) => request('PATCH', `/api/v2/admin/sellers/${encodeURIComponent(orgId)}/verify`, { body }),
        adminProducts: query => request('GET', '/api/v2/admin/products', { query }),
        adminModerateProduct: (productId, body) => request('PATCH', `/api/v2/admin/products/${productId}/moderate`, { body }),
        adminCertifications: query => request('GET', '/api/v2/admin/certifications', { query }),
        adminVerifyCertification: (certId, body) => request('PATCH', `/api/v2/admin/certifications/${encodeURIComponent(certId)}/verify`, { body }),
        adminOrders: query => request('GET', '/api/v2/admin/orders', { query }),
        adminOrderSupportNote: (orderId, body) => request('POST', `/api/v2/admin/orders/${encodeURIComponent(orderId)}/support-note`, { body }),
        adminUsers: query => request('GET', '/api/v2/admin/users', { query }),
        adminRoles: () => request('GET', '/api/v2/admin/roles'),
        adminAssignRole: (userId, body) => request('POST', `/api/v2/admin/users/${encodeURIComponent(userId)}/roles`, { body }),
        adminAuditLogs: query => request('GET', '/api/v2/admin/audit-logs', { query }),
        adminSecurityEvents: query => request('GET', '/api/v2/admin/security-events', { query })
    };
}));
