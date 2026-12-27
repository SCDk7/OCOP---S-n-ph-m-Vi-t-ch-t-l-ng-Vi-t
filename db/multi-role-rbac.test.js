'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const express = require('express');
const { spawnSync } = require('node:child_process');

const { createOcopPlatformDb, generateTotp } = require('./ocop-platform-db');
const { createPlatformApiRouter } = require('./platform-api-router');

function parseLocalCreds(filePath) {
    const txt = fs.readFileSync(filePath, 'utf8');
    const creds = {};
    let cur = null;
    for (const line of txt.split(/\r?\n/)) {
        const m = line.match(/^\[([A-Z0-9_]+)\]/);
        if (m) { cur = m[1].toLowerCase(); creds[cur] = {}; continue; }
        if (!cur) continue;
        const em = line.match(/^Email:\s+(.+)$/);
        if (em) creds[cur].email = em[1].trim();
        const un = line.match(/^Username:\s+(.+)$/);
        if (un) creds[cur].username = un[1].trim();
        const pw = line.match(/^Password:\s+(.+)$/);
        if (pw) creds[cur].password = pw[1].trim();
        const mf = line.match(/^MFASecret:(.+)$/);
        if (mf) creds[cur].mfaSecret = mf[1].trim();
        const org = line.match(/^Demo Org:\s+(.+)$/);
        if (org) creds[cur].demoOrgId = org[1].trim();
    }
    return creds;
}

async function api(base, ep, { method = 'GET', token = null, body = null } = {}) {
    const headers = { Accept: 'application/json', 'X-OCOP-CSRF': '1' };
    if (token) headers.Authorization = `Bearer ${token}`;
    if (body !== null) headers['Content-Type'] = 'application/json';
    const r = await fetch(`${base}${ep}`, { method, headers, body: body !== null ? JSON.stringify(body) : undefined });
    const data = await r.json().catch(() => ({}));
    return { status: r.status, data };
}

test('7-Role Strict RBAC Matrix: khachhang, nppdemo, admin1, admin2, admin3, admin4, admin (MFA)', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ocop-7roles-'));
    const prodCopy = path.join(tmpDir, 'commerce.sqlite');
    const demoDbPath = path.join(tmpDir, 'commerce-demo.sqlite');
    fs.copyFileSync(path.resolve(__dirname, '..', '.private-data', 'commerce.sqlite'), prodCopy);

    const seedRes = spawnSync(process.execPath, [path.resolve(__dirname, '..', 'scripts', 'seed-demo-accounts.cjs')], {
        env: { ...process.env, PRIVATE_DATA_DIR: tmpDir, OCOP_DATABASE_PATH: demoDbPath },
        encoding: 'utf8'
    });
    assert.equal(seedRes.status, 0, seedRes.stderr || seedRes.stdout);
    const creds = parseLocalCreds(path.join(tmpDir, 'demo-accounts.local.txt'));

    const platformDb = createOcopPlatformDb({ databaseFile: demoDbPath });
    const app = express();
    app.use(express.json());
    app.use('/api/v2', createPlatformApiRouter(platformDb));
    app.use((err, _req, res, _next) => res.status(err.status || 500).json({ error: err.message }));
    const server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    const base = `http://127.0.0.1:${server.address().port}/api/v2`;

    try {
        // Unauthenticated requests -> 401
        assert.equal((await api(base, '/auth/me')).status, 401);
        assert.equal((await api(base, '/admin/analytics')).status, 401);

        // 1. khachhang -> CUSTOMER (login via username alias!)
        const cLogin = await api(base, '/auth/login', { method: 'POST', body: { email: 'khachhang', password: creds.khachhang.password } });
        assert.equal(cLogin.status, 200);
        const cTok = cLogin.data.token;
        assert.equal((await api(base, '/customer/profile', { token: cTok })).status, 200);
        assert.equal((await api(base, '/orders/mine', { token: cTok })).status, 200);
        // Customer DENIED Seller & Admin APIs
        assert.equal((await api(base, `/sellers/${creds.nppdemo.demoOrgId}/dashboard`, { token: cTok })).status, 403);
        assert.equal((await api(base, '/admin/sellers', { token: cTok })).status, 403);
        assert.equal((await api(base, '/admin/products', { token: cTok })).status, 403);
        assert.equal((await api(base, '/admin/orders', { token: cTok })).status, 403);
        assert.equal((await api(base, '/admin/analytics', { token: cTok })).status, 403);
        assert.equal((await api(base, '/admin/users', { token: cTok })).status, 403);

        // 2. nppdemo -> SELLER
        const sLogin = await api(base, '/auth/login', { method: 'POST', body: { email: 'nppdemo', password: creds.nppdemo.password } });
        assert.equal(sLogin.status, 200);
        const sTok = sLogin.data.token;
        assert.equal((await api(base, `/sellers/${creds.nppdemo.demoOrgId}/dashboard`, { token: sTok })).status, 200);
        // Seller DENIED other org & Admin APIs
        assert.equal((await api(base, '/sellers/00000000-0000-0000-0000-000000000123/dashboard', { token: sTok })).status, 403);
        assert.equal((await api(base, '/admin/sellers', { token: sTok })).status, 403);
        assert.equal((await api(base, '/admin/analytics', { token: sTok })).status, 403);

        // 3. admin1 -> SELLER_MODERATOR (ONLY seller moderation!)
        const a1Login = await api(base, '/auth/login', { method: 'POST', body: { email: 'admin1', password: creds.admin1.password } });
        assert.equal(a1Login.status, 200);
        const a1Tok = a1Login.data.token;
        assert.equal((await api(base, '/admin/sellers', { token: a1Tok })).status, 200);
        assert.equal((await api(base, `/admin/sellers/${creds.nppdemo.demoOrgId}/details`, { token: a1Tok })).status, 200);
        assert.equal((await api(base, `/admin/sellers/${creds.nppdemo.demoOrgId}/verify`, { method: 'PATCH', token: a1Tok, body: { status: 'needs_info', note: 'Yêu cầu bổ sung ảnh kho' } })).status, 200);
        // admin1 DENIED content, support, analytics, super admin
        assert.equal((await api(base, '/admin/products', { token: a1Tok })).status, 403);
        assert.equal((await api(base, '/admin/orders', { token: a1Tok })).status, 403);
        assert.equal((await api(base, '/admin/analytics', { token: a1Tok })).status, 403);
        assert.equal((await api(base, '/admin/users', { token: a1Tok })).status, 403);

        // 4. admin2 -> CONTENT_ADMIN (ONLY products, media, certifications!)
        const a2Login = await api(base, '/auth/login', { method: 'POST', body: { email: 'admin2', password: creds.admin2.password } });
        assert.equal(a2Login.status, 200);
        const a2Tok = a2Login.data.token;
        assert.equal((await api(base, '/admin/products', { token: a2Tok })).status, 200);
        assert.equal((await api(base, '/admin/certifications', { token: a2Tok })).status, 200);
        // admin2 DENIED seller moderation, support orders, analytics, super admin
        assert.equal((await api(base, '/admin/sellers', { token: a2Tok })).status, 403);
        assert.equal((await api(base, '/admin/orders', { token: a2Tok })).status, 403);
        assert.equal((await api(base, '/admin/analytics', { token: a2Tok })).status, 403);
        assert.equal((await api(base, '/admin/users', { token: a2Tok })).status, 403);

        // 5. admin3 -> CUSTOMER_SUPPORT (ONLY support orders & notes!)
        const a3Login = await api(base, '/auth/login', { method: 'POST', body: { email: 'admin3', password: creds.admin3.password } });
        assert.equal(a3Login.status, 200);
        const a3Tok = a3Login.data.token;
        assert.equal((await api(base, '/admin/orders', { token: a3Tok })).status, 200);
        // admin3 DENIED seller moderation, product moderation, analytics, super admin
        assert.equal((await api(base, '/admin/sellers', { token: a3Tok })).status, 403);
        assert.equal((await api(base, '/admin/products', { token: a3Tok })).status, 403);
        assert.equal((await api(base, '/admin/analytics', { token: a3Tok })).status, 403);
        assert.equal((await api(base, '/admin/users', { token: a3Tok })).status, 403);
        assert.equal((await api(base, `/admin/users/${a3Login.data.user.id}/roles`, { method: 'POST', token: a3Tok, body: { roleCode: 'super_admin' } })).status, 403);

        // 6. admin4 -> ANALYST (ONLY read-only analytics!)
        const a4Login = await api(base, '/auth/login', { method: 'POST', body: { email: 'admin4', password: creds.admin4.password } });
        assert.equal(a4Login.status, 200);
        const a4Tok = a4Login.data.token;
        const anRes = await api(base, '/admin/analytics', { token: a4Tok });
        assert.equal(anRes.status, 200);
        assert.equal(anRes.data.analytics.totalProducts, 252);
        // admin4 DENIED all operational & admin write/read routes
        assert.equal((await api(base, '/admin/sellers', { token: a4Tok })).status, 403);
        assert.equal((await api(base, '/admin/products', { token: a4Tok })).status, 403);
        assert.equal((await api(base, '/admin/orders', { token: a4Tok })).status, 403);
        assert.equal((await api(base, '/admin/users', { token: a4Tok })).status, 403);
        assert.equal((await api(base, '/admin/audit-logs', { token: a4Tok })).status, 403);

        // 7. admin -> SUPER_ADMIN (Mandatory RFC 6238 TOTP MFA!)
        const saNoMfa = await api(base, '/auth/login', { method: 'POST', body: { email: 'admin', password: creds.admin.password } });
        assert.equal(saNoMfa.status, 401);
        const saLogin = await api(base, '/auth/login', { method: 'POST', body: { email: 'admin', password: creds.admin.password, mfaCode: generateTotp(creds.admin.mfaSecret) } });
        assert.equal(saLogin.status, 200);
        const saTok = saLogin.data.token;
        assert.equal((await api(base, '/admin/analytics', { token: saTok })).status, 200);
        assert.equal((await api(base, '/admin/users', { token: saTok })).status, 200);
        assert.equal((await api(base, '/admin/roles', { token: saTok })).status, 200);
        assert.equal((await api(base, '/admin/audit-logs', { token: saTok })).status, 200);
        assert.equal((await api(base, '/admin/security-events', { token: saTok })).status, 200);
    } finally {
        server.close();
        platformDb.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
});

test('portal-app.js defines 7 distinct role landing pages and 403 Forbidden screen', () => {
    const src = fs.readFileSync(path.resolve(__dirname, '..', 'portal-app.js'), 'utf8');
    for (const marker of ['customer-home', 'seller-dashboard', 'mod-sellers', 'content-products', 'support-orders', 'analyst-dashboard', 'super-overview', 'renderForbidden', '403']) {
        assert.ok(src.includes(marker), `portal-app.js must include ${marker}`);
    }
});
