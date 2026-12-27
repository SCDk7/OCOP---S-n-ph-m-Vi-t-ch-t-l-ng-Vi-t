'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const express = require('express');

const { createOcopPlatformDb, generateTotp } = require('./ocop-platform-db');
const { createPlatformApiRouter } = require('./platform-api-router');
const dongNaiCertified = require('../data/dong-nai-ocop-certified');

function loadCatalog252() {
    const code = fs.readFileSync(path.join(__dirname, '..', 'data.js'), 'utf8');
    const sb = { window: {} };
    sb.globalThis = sb;
    vm.runInNewContext(code, sb);
    return sb.window.PRODUCTS || sb.PRODUCTS || [];
}

async function apiJson(baseUrl, endpoint, { method = 'GET', token = null, body = null } = {}) {
    const headers = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    if (body !== null) headers['Content-Type'] = 'application/json';
    const res = await fetch(`${baseUrl}${endpoint}`, {
        method,
        headers,
        body: body !== null ? JSON.stringify(body) : undefined
    });
    const data = await res.json().catch(() => ({}));
    return { status: res.status, data };
}

test('Phase 2 HTTP API: Customer Portal, Seller Center, Admin RBAC & Session Lifecycle', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ocop-phase2-http-'));
    const platformDb = createOcopPlatformDb({ databaseFile: path.join(dir, 'commerce.sqlite') });
    const products252 = loadCatalog252();
    const mig = platformDb.migrateCatalogProducts(products252, dongNaiCertified);
    assert.equal(mig.importedProducts, 252);
    assert.equal(mig.localCertifiedRecords, 25);

    const saBoot = platformDb.bootstrapSuperAdmin({
        email: 'sa@ocop.vn',
        password: 'SuperAdminPassword!2026'
    });

    const app = express();
    app.use(express.json());
    app.use('/api/v2', createPlatformApiRouter(platformDb));
    app.use((err, _req, res, _next) => {
        res.status(err.status || 500).json({ error: err.message || 'Internal error' });
    });

    const server = await new Promise(resolve => {
        const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const { port } = server.address();
    const baseUrl = `http://127.0.0.1:${port}/api/v2`;

    try {
        // 1. Customer register, profile, address, order, my orders, review
        const reg = await apiJson(baseUrl, '/auth/register', {
            method: 'POST',
            body: { email: 'khach@ocop.vn', password: 'CustomerPass123!', displayName: 'Trần Anh' }
        });
        assert.equal(reg.status, 201);
        const custToken = reg.data.token;
        assert.ok(custToken);

        const me = await apiJson(baseUrl, '/auth/me', { token: custToken });
        assert.equal(me.status, 200);
        assert.equal(me.data.user.email, 'khach@ocop.vn');

        const profUpd = await apiJson(baseUrl, '/customer/profile', {
            method: 'PATCH',
            token: custToken,
            body: { display_name: 'Trần Anh Tuấn', preferred_province_code: 'Hà Nội' }
        });
        assert.equal(profUpd.status, 200);
        assert.equal(profUpd.data.profile.display_name, 'Trần Anh Tuấn');

        const addrAdd = await apiJson(baseUrl, '/customer/addresses', {
            method: 'POST',
            token: custToken,
            body: {
                recipient_name: 'Trần Anh Tuấn',
                phone: '0901234567',
                province_code: 'Hà Nội',
                address_detail: '12 Tràng Tiền, Hoàn Kiếm',
                is_default: true
            }
        });
        assert.equal(addrAdd.status, 201);

        const orderRes = await apiJson(baseUrl, '/orders', {
            method: 'POST',
            token: custToken,
            body: {
                recipient_name: 'Trần Anh Tuấn',
                recipient_phone: '0901234567',
                province_code: 'Hà Nội',
                shipping_address: '12 Tràng Tiền, Hoàn Kiếm',
                items: [{ productId: 336, quantity: 2 }]
            }
        });
        assert.equal(orderRes.status, 201);
        assert.equal(orderRes.data.order.total_amount, 4000000);

        const myOrders = await apiJson(baseUrl, '/orders/mine', { token: custToken });
        assert.equal(myOrders.status, 200);
        assert.equal(myOrders.data.orders.length, 1);
        assert.equal(myOrders.data.orders[0].items.length, 1);

        const revRes = await apiJson(baseUrl, '/products/336/reviews', {
            method: 'POST',
            token: custToken,
            body: { rating: 5, comment: 'Trà rất thơm, đóng gói đẹp.' }
        });
        assert.equal(revRes.status, 201);

        // 2. Customer cannot access Admin endpoints
        const custAdminAnalytics = await apiJson(baseUrl, '/admin/analytics', { token: custToken });
        assert.equal(custAdminAnalytics.status, 403);
        const custAdminUsers = await apiJson(baseUrl, '/admin/users', { token: custToken });
        assert.equal(custAdminUsers.status, 403);
        const custAudit = await apiJson(baseUrl, '/admin/audit-logs', { token: custToken });
        assert.equal(custAudit.status, 403);

        // 3. Super Admin RFC 6238 TOTP MFA enforcement & role assignment
        const saNoMfa = await apiJson(baseUrl, '/auth/login', {
            method: 'POST',
            body: { email: 'sa@ocop.vn', password: 'SuperAdminPassword!2026' }
        });
        assert.ok(saNoMfa.status === 401 || saNoMfa.status === 403);

        // Static raw secret must also be rejected (real 6-digit TOTP required)
        const saStaticSecret = await apiJson(baseUrl, '/auth/login', {
            method: 'POST',
            body: { email: 'sa@ocop.vn', password: 'SuperAdminPassword!2026', mfaCode: saBoot.mfaSecret }
        });
        assert.equal(saStaticSecret.status, 401);

        const saLogin = await apiJson(baseUrl, '/auth/login', {
            method: 'POST',
            body: { email: 'sa@ocop.vn', password: 'SuperAdminPassword!2026', mfaCode: generateTotp(saBoot.mfaSecret) }
        });
        assert.equal(saLogin.status, 200);
        const saToken = saLogin.data.token;

        // Create a dedicated seller_moderator user
        const modReg = await apiJson(baseUrl, '/auth/register', {
            method: 'POST',
            body: { email: 'mod@ocop.vn', password: 'ModeratorPass123!', displayName: 'Kiểm duyệt viên' }
        });
        assert.equal(modReg.status, 201);
        const modToken = modReg.data.token;
        const modMe = await apiJson(baseUrl, '/auth/me', { token: modToken });

        const assignRes = await apiJson(baseUrl, `/admin/users/${modMe.data.user.userId}/roles`, {
            method: 'POST',
            token: saToken,
            body: { roleCode: 'seller_moderator' }
        });
        assert.equal(assignRes.status, 200);

        // Non-Super Admin (seller_moderator) cannot access Super Admin routes
        const modUsersAttempt = await apiJson(baseUrl, '/admin/users', { token: modToken });
        assert.equal(modUsersAttempt.status, 403);
        const modAuditAttempt = await apiJson(baseUrl, '/admin/audit-logs', { token: modToken });
        assert.equal(modAuditAttempt.status, 403);

        // 4. Seller registration, pending block, moderator approval, store/product/update/media
        const seller1Reg = await apiJson(baseUrl, '/sellers/register', {
            method: 'POST',
            token: custToken,
            body: {
                organization_name: 'HTX Trà Sơn La',
                business_type: 'cooperative',
                representative_name: 'Trần Anh Tuấn',
                contact_phone: '0901234567',
                province_code: 'Sơn La',
                address_detail: 'Mộc Châu, Sơn La'
            }
        });
        assert.equal(seller1Reg.status, 201);
        const org1Id = seller1Reg.data.organization.id;

        const myOrgs = await apiJson(baseUrl, '/sellers/mine', { token: custToken });
        assert.equal(myOrgs.status, 200);
        assert.equal(myOrgs.data.organizations.length, 1);

        // Pending seller blocked from publishing public product
        const pendingPub = await apiJson(baseUrl, `/sellers/${org1Id}/products`, {
            method: 'POST',
            token: custToken,
            body: { name: 'Trà Shan Tuyết', price: 250000, publication_status: 'published' }
        });
        assert.equal(pendingPub.status, 403);

        // Moderator approves seller
        const approveSeller = await apiJson(baseUrl, `/admin/sellers/${org1Id}/verify`, {
            method: 'PATCH',
            token: modToken,
            body: { status: 'approved', note: 'Đủ hồ sơ hợp lệ' }
        });
        assert.equal(approveSeller.status, 200);

        // Approved seller creates store, publishes product, updates price/stock, adds media
        const storeRes = await apiJson(baseUrl, `/sellers/${org1Id}/stores`, {
            method: 'POST',
            token: custToken,
            body: { store_name: 'Điểm bán Trà Mộc Châu', province_code: 'Sơn La', address_detail: 'Thị trấn Mộc Châu' }
        });
        assert.equal(storeRes.status, 201);

        const prodRes = await apiJson(baseUrl, `/sellers/${org1Id}/products`, {
            method: 'POST',
            token: custToken,
            body: { name: 'Trà Shan Tuyết Mộc Châu', price: 280000, packaging: 'hộp 200g', publication_status: 'published' }
        });
        assert.equal(prodRes.status, 201);
        const newProdId = prodRes.data.product.id;

        const prodPatch = await apiJson(baseUrl, `/sellers/${org1Id}/products/${newProdId}`, {
            method: 'PATCH',
            token: custToken,
            body: { price: 320000, stock_quantity: 45 }
        });
        assert.equal(prodPatch.status, 200);
        assert.equal(prodPatch.data.product.price, 320000);
        assert.equal(prodPatch.data.product.stockQuantity, 45);

        const mediaRes = await apiJson(baseUrl, `/products/${newProdId}/media`, {
            method: 'POST',
            token: custToken,
            body: { media_type: 'image', src: 'assets/products/test/main.webp', alt_text: 'Ảnh chính trà' }
        });
        assert.equal(mediaRes.status, 201);

        // Media URL XSS & path traversal must be rejected
        const xssMedia = await apiJson(baseUrl, `/products/${newProdId}/media`, {
            method: 'POST',
            token: custToken,
            body: { media_type: 'image', src: 'javascript:alert(1)' }
        });
        assert.equal(xssMedia.status, 400);
        const traversalMedia = await apiJson(baseUrl, `/products/${newProdId}/media`, {
            method: 'POST',
            token: custToken,
            body: { media_type: 'image', src: '../.private-data/commerce.sqlite' }
        });
        assert.equal(traversalMedia.status, 400);

        // HttpOnly Cookie + CSRF defense test
        const cookieLoginRaw = await fetch(`${baseUrl}/auth/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: 'khach@ocop.vn', password: 'CustomerPass123!' })
        });
        const setCookie = cookieLoginRaw.headers.get('set-cookie') || '';
        assert.ok(setCookie.includes('ocop_v2_session='), 'Login must set HttpOnly session cookie');
        assert.ok(setCookie.includes('HttpOnly'), 'Session cookie must be HttpOnly');
        const cookiePair = setCookie.split(';')[0];

        const cookieMe = await fetch(`${baseUrl}/auth/me`, { headers: { Cookie: cookiePair } });
        assert.equal(cookieMe.status, 200, 'HttpOnly cookie must authenticate GET /auth/me');

        const csrfBlocked = await fetch(`${baseUrl}/customer/profile`, {
            method: 'PATCH',
            headers: { Cookie: cookiePair, 'Content-Type': 'application/json' },
            body: JSON.stringify({ display_name: 'CSRF Attempt' })
        });
        assert.equal(csrfBlocked.status, 403, 'Cookie-authenticated PATCH without X-OCOP-CSRF must be blocked');

        const csrfAllowed = await fetch(`${baseUrl}/customer/profile`, {
            method: 'PATCH',
            headers: { Cookie: cookiePair, 'Content-Type': 'application/json', 'X-OCOP-CSRF': '1' },
            body: JSON.stringify({ display_name: 'Trần Anh Tuấn' })
        });
        assert.equal(csrfAllowed.status, 200, 'Cookie-authenticated PATCH with X-OCOP-CSRF: 1 must succeed');

        // 5. Cross-seller isolation
        const seller2Reg = await apiJson(baseUrl, '/auth/register', {
            method: 'POST',
            body: { email: 'seller2@ocop.vn', password: 'Seller2Pass123!', displayName: 'Chủ thể 2' }
        });
        const seller2Token = seller2Reg.data.token;
        const crossDash = await apiJson(baseUrl, `/sellers/${org1Id}/dashboard`, { token: seller2Token });
        assert.equal(crossDash.status, 403);
        const crossPatch = await apiJson(baseUrl, `/sellers/${org1Id}/products/${newProdId}`, {
            method: 'PATCH',
            token: seller2Token,
            body: { price: 1000 }
        });
        assert.equal(crossPatch.status, 403);

        // 6. Super Admin analytics, users, certs, audit logs
        const analytics = await apiJson(baseUrl, '/admin/analytics', { token: saToken });
        assert.equal(analytics.status, 200);
        assert.ok(analytics.data.analytics.totalProducts >= 252);
        assert.equal(analytics.data.analytics.localCertifiedRecords, 25);
        assert.ok(Array.isArray(analytics.data.analytics.productsByProvince) && analytics.data.analytics.productsByProvince.length > 0);

        const certs = await apiJson(baseUrl, '/admin/certifications', { token: saToken });
        assert.equal(certs.status, 200);
        assert.equal(certs.data.total, 25);

        const auditLogs = await apiJson(baseUrl, '/admin/audit-logs', { token: saToken });
        assert.equal(auditLogs.status, 200);
        assert.ok(auditLogs.data.logs.length > 0);

        // 7. Logout & session revocation return 401
        const logoutRes = await apiJson(baseUrl, '/auth/logout', { method: 'POST', token: custToken });
        assert.equal(logoutRes.status, 200);
        const afterLogout = await apiJson(baseUrl, '/auth/me', { token: custToken });
        assert.equal(afterLogout.status, 401);

        const revokeAll = await apiJson(baseUrl, '/auth/sessions/revoke-all', { method: 'POST', token: seller2Token });
        assert.equal(revokeAll.status, 200);
        const afterRevoke = await apiJson(baseUrl, '/auth/me', { token: seller2Token });
        assert.equal(afterRevoke.status, 401);
    } finally {
        server.close();
        platformDb.close();
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('Phase 2 Frontend Portal files exist, avoid localStorage for tokens, and are linked from index.html & index_2.html', () => {
    const root = path.join(__dirname, '..');
    for (const file of ['portal.html', 'portal.css', 'portal-app.js', 'platform-api-client.js']) {
        assert.ok(fs.existsSync(path.join(root, file)), `${file} must exist`);
    }
    const clientSrc = fs.readFileSync(path.join(root, 'platform-api-client.js'), 'utf8');
    assert.ok(clientSrc.includes('sessionStorage'), 'API client should store session token in sessionStorage');
    assert.ok(!clientSrc.includes('localStorage'), 'API client must not store auth token in localStorage');

    for (const page of ['index.html', 'index_2.html']) {
        const html = fs.readFileSync(path.join(root, page), 'utf8');
        assert.ok(html.includes('href="portal.html"'), `${page} must link to portal.html`);
    }
});
