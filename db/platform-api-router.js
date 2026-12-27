'use strict';

const express = require('express');

function createPlatformApiRouter(platformDb) {
    const router = express.Router();

    function extractBearer(req) {
        const header = String(req.headers.authorization || '');
        return header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    }

    function requireAuth(req, res, next) {
        const token = extractBearer(req);
        const actor = platformDb.authenticateSession(token);
        if (!actor) return res.status(401).json({ error: 'Vui lòng đăng nhập bằng phiên hợp lệ.' });
        req.actor = actor;
        req.sessionToken = token;
        next();
    }

    // 1. Authentication
    router.post('/auth/register', (req, res, next) => {
        try {
            const result = platformDb.registerCustomer(req.body || {});
            res.status(201).json(result);
        } catch (err) { next(err); }
    });

    router.post('/auth/login', (req, res, next) => {
        try {
            const result = platformDb.login({
                ...(req.body || {}),
                ipAddress: req.ip,
                userAgent: req.get('user-agent') || null
            });
            res.json(result);
        } catch (err) { next(err); }
    });

    router.post('/auth/logout', requireAuth, (req, res) => {
        platformDb.logout(req.sessionToken);
        res.json({ loggedOut: true });
    });

    router.get('/auth/me', requireAuth, (req, res) => {
        res.json({ user: req.actor });
    });

    router.get('/auth/sessions', requireAuth, (req, res, next) => {
        try { res.json({ sessions: platformDb.listMySessions(req.actor) }); } catch (err) { next(err); }
    });

    router.post('/auth/sessions/revoke-all', requireAuth, (req, res) => {
        platformDb.revokeAllUserSessions(req.actor.userId);
        res.json({ revokedAll: true });
    });

    router.post('/auth/password-reset/request', (req, res, next) => {
        try {
            const out = platformDb.requestPasswordReset(req.body?.email);
            // Never expose raw resetToken in production HTTP response
            res.json({ requested: out.requested });
        } catch (err) { next(err); }
    });

    router.post('/auth/password-reset/confirm', (req, res, next) => {
        try {
            res.json(platformDb.confirmPasswordReset(req.body?.token, req.body?.newPassword));
        } catch (err) { next(err); }
    });

    // 2. Customer profile & addresses (actor.userId derived strictly from session — anti-IDOR)
    router.get('/customer/profile', requireAuth, (req, res, next) => {
        try { res.json(platformDb.getCustomerProfile(req.actor)); } catch (err) { next(err); }
    });

    router.patch('/customer/profile', requireAuth, (req, res, next) => {
        try { res.json(platformDb.updateCustomerProfile(req.actor, req.body || {})); } catch (err) { next(err); }
    });

    router.post('/customer/addresses', requireAuth, (req, res, next) => {
        try { res.status(201).json({ address: platformDb.upsertCustomerAddress(req.actor, req.body || {}) }); } catch (err) { next(err); }
    });

    router.get('/orders/mine', requireAuth, (req, res, next) => {
        try { res.json(platformDb.listMyOrders(req.actor, req.query)); } catch (err) { next(err); }
    });

    // 3 & 4. Seller registration & dashboard
    router.get('/sellers/mine', requireAuth, (req, res, next) => {
        try { res.json({ organizations: platformDb.listMySellerOrganizations(req.actor) }); } catch (err) { next(err); }
    });

    router.post('/sellers/register', requireAuth, (req, res, next) => {
        try { res.status(201).json({ organization: platformDb.registerSellerOrganization(req.actor, req.body || {}) }); } catch (err) { next(err); }
    });

    router.get('/sellers/:orgId/dashboard', requireAuth, (req, res, next) => {
        try { res.json(platformDb.getSellerDashboard(req.actor, req.params.orgId)); } catch (err) { next(err); }
    });

    router.post('/sellers/:orgId/stores', requireAuth, (req, res, next) => {
        try { res.status(201).json({ store: platformDb.createSellerStore(req.actor, req.params.orgId, req.body || {}) }); } catch (err) { next(err); }
    });

    // 5 & 6. Seller product & media management
    router.post('/sellers/:orgId/products', requireAuth, (req, res, next) => {
        try { res.status(201).json({ product: platformDb.createSellerProduct(req.actor, req.params.orgId, req.body || {}) }); } catch (err) { next(err); }
    });

    router.patch('/sellers/:orgId/products/:productId', requireAuth, (req, res, next) => {
        try { res.json({ product: platformDb.updateSellerProduct(req.actor, req.params.orgId, req.params.productId, req.body || {}) }); } catch (err) { next(err); }
    });

    router.post('/products/:productId/media', requireAuth, (req, res, next) => {
        try { res.status(201).json({ media: platformDb.addProductMedia(req.actor, req.params.productId, req.body || {}) }); } catch (err) { next(err); }
    });

    // 7 & 8. Product approval & OCOP certification verification
    router.patch('/admin/sellers/:orgId/verify', requireAuth, (req, res, next) => {
        try { res.json({ organization: platformDb.reviewSellerOrganization(req.actor, req.params.orgId, req.body || {}) }); } catch (err) { next(err); }
    });

    router.patch('/admin/products/:productId/moderate', requireAuth, (req, res, next) => {
        try { res.json({ product: platformDb.moderateProduct(req.actor, req.params.productId, req.body || {}) }); } catch (err) { next(err); }
    });

    router.patch('/admin/certifications/:certId/verify', requireAuth, (req, res, next) => {
        try { res.json({ certification: platformDb.verifyCertification(req.actor, req.params.certId, req.body || {}) }); } catch (err) { next(err); }
    });

    // 9 & 10. Orders & Reviews
    router.post('/orders', requireAuth, (req, res, next) => {
        try { res.status(201).json(platformDb.createOrder(req.actor, req.body || {})); } catch (err) { next(err); }
    });

    router.post('/products/:productId/reviews', requireAuth, (req, res, next) => {
        try { res.status(201).json({ review: platformDb.createReview(req.actor, req.params.productId, req.body || {}) }); } catch (err) { next(err); }
    });

    router.patch('/admin/reviews/:reviewId/moderate', requireAuth, (req, res, next) => {
        try { res.json({ review: platformDb.moderateReview(req.actor, req.params.reviewId, req.body || {}) }); } catch (err) { next(err); }
    });

    // 11 & 12. Admin management, Audit logs & Analytics
    router.get('/admin/sellers', requireAuth, (req, res, next) => {
        try { res.json(platformDb.listAdminSellers(req.actor, req.query)); } catch (err) { next(err); }
    });

    router.get('/admin/products', requireAuth, (req, res, next) => {
        try { res.json(platformDb.listAdminProducts(req.actor, req.query)); } catch (err) { next(err); }
    });

    router.get('/admin/certifications', requireAuth, (req, res, next) => {
        try { res.json(platformDb.listAdminCertifications(req.actor, req.query)); } catch (err) { next(err); }
    });

    router.get('/admin/orders', requireAuth, (req, res, next) => {
        try { res.json(platformDb.listAdminOrders(req.actor, req.query)); } catch (err) { next(err); }
    });

    router.get('/admin/users', requireAuth, (req, res, next) => {
        try { res.json(platformDb.listAdminUsers(req.actor, req.query)); } catch (err) { next(err); }
    });

    router.post('/admin/users/:userId/roles', requireAuth, (req, res, next) => {
        try { res.json(platformDb.adminAssignUserRole(req.actor, req.params.userId, req.body || {})); } catch (err) { next(err); }
    });

    router.get('/admin/audit-logs', requireAuth, (req, res, next) => {
        try { res.json({ logs: platformDb.listAuditLogs(req.actor, req.query.limit) }); } catch (err) { next(err); }
    });

    router.get('/admin/analytics', requireAuth, (req, res, next) => {
        try { res.json({ analytics: platformDb.getAnalytics(req.actor) }); } catch (err) { next(err); }
    });

    return router;
}

module.exports = { createPlatformApiRouter };
