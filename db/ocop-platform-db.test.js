'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const { createOcopPlatformDb, generateTotp } = require('./ocop-platform-db');
const dongNaiCertified = require('../data/dong-nai-ocop-certified');

function loadCatalog252() {
    const code = fs.readFileSync(path.join(__dirname, '..', 'data.js'), 'utf8');
    const sb = { window: {} };
    sb.globalThis = sb;
    vm.runInNewContext(code, sb);
    return sb.window.PRODUCTS || sb.PRODUCTS || [];
}

function createTempPlatform() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ocop-platform-db-test-'));
    const db = createOcopPlatformDb({ databaseFile: path.join(dir, 'test.sqlite') });
    return { dir, db };
}

test('All 18 OCOP Platform DB, RBAC, Security, Audit & 252-Product Migration scenarios', () => {
    const { dir, db } = createTempPlatform();
    try {
        const products252 = loadCatalog252();
        assert.equal(products252.length, 252);

        // 17. Migration preserves all 252 products + 25 local Dong Nai certified records
        const mig = db.migrateCatalogProducts(products252, dongNaiCertified);
        assert.equal(mig.importedProducts, 252);
        assert.equal(mig.localCertifiedRecords, 25);
        const sampleProd = db.db.prepare('SELECT id, name, price, stars, province_name FROM products WHERE id = 336').get();
        assert.equal(sampleProd.id, 336);
        assert.equal(sampleProd.price, 2000000);
        assert.equal(sampleProd.province_name, 'Hà Nội');

        // 10. Bootstrap Super Admin (with MFA, refuses second bootstrap)
        const saBoot = db.bootstrapSuperAdmin({ email: 'superadmin@ocop.vn', password: 'SuperStrongPassword!2026' });
        assert.ok(saBoot.userId && saBoot.mfaSecret);
        assert.throws(() => db.bootstrapSuperAdmin({ email: 'sa2@ocop.vn', password: 'AnotherStrongPassword!2026' }), /đã tồn tại/);

        // Super Admin login requires valid 6-digit RFC 6238 TOTP MFA (rejects missing or static raw secret)
        assert.throws(() => db.login({ email: 'superadmin@ocop.vn', password: 'SuperStrongPassword!2026' }), /MFA/);
        assert.throws(() => db.login({ email: 'superadmin@ocop.vn', password: 'SuperStrongPassword!2026', mfaCode: saBoot.mfaSecret }), /MFA/);
        const saLogin = db.login({ email: 'superadmin@ocop.vn', password: 'SuperStrongPassword!2026', mfaCode: generateTotp(saBoot.mfaSecret) });
        const superAdmin = db.authenticateSession(saLogin.token);
        assert.ok(superAdmin.mfaVerified);

        // 1 & 2. Customer registration, login, and logout
        const custReg = db.registerCustomer({ email: 'khach1@ocop.vn', password: 'CustomerPass123!', displayName: 'Nguyễn Minh' });
        assert.ok(custReg.token);
        const custActor = db.authenticateSession(custReg.token);
        assert.equal(custActor.email, 'khach1@ocop.vn');
        db.logout(custReg.token);
        assert.equal(db.authenticateSession(custReg.token), null, 'Logged-out session must be revoked');

        const custLogin = db.login({ email: 'khach1@ocop.vn', password: 'CustomerPass123!' });
        const customer1 = db.authenticateSession(custLogin.token);

        // 8. Customer cannot access admin dashboard / audit logs / analytics
        assert.throws(() => db.listAuditLogs(customer1), /không có quyền/);
        assert.throws(() => db.getAnalytics(customer1), /không có quyền/);

        // 3 & 4. Same account registers as Seller (multi-role: customer + seller)
        const sellerOrg1 = db.registerSellerOrganization(customer1, {
            organization_name: 'HTX Trà Thái Nguyên',
            business_type: 'cooperative',
            representative_name: 'Nguyễn Minh',
            contact_phone: '0912345678',
            address_detail: 'Xã Tân Cương, TP Thái Nguyên',
            province_code: 'Thái Nguyên'
        });
        assert.equal(sellerOrg1.verification_status, 'pending');
        const rolesAfter = db.getUserRoles(customer1.userId).map(r => r.role);
        assert.ok(rolesAfter.includes('customer') && rolesAfter.includes('seller'), 'One account must hold both customer and seller roles');

        // 5. Pending seller CANNOT publish public products
        assert.throws(
            () => db.createSellerProduct(customer1, sellerOrg1.id, { name: 'Trà Tân Cương', price: 250000, publication_status: 'published' }),
            /chờ duyệt không được đăng sản phẩm công khai/
        );

        // 9. Role-scoped Admin: seller_moderator approves seller, but CANNOT view audit logs; analyst can view analytics but CANNOT moderate sellers
        const modUser = db.registerCustomer({ email: 'mod@ocop.vn', password: 'ModeratorPass123!' });
        db.assignRole(modUser.user.id, 'seller_moderator', { scopeType: 'platform', grantedBy: superAdmin.userId });
        const sellerModerator = db.authenticateSession(modUser.token);

        const analystUser = db.registerCustomer({ email: 'analyst@ocop.vn', password: 'AnalystPass123!' });
        db.assignRole(analystUser.user.id, 'analyst', { scopeType: 'platform', grantedBy: superAdmin.userId });
        const analyst = db.authenticateSession(analystUser.token);

        assert.throws(() => db.reviewSellerOrganization(analyst, sellerOrg1.id, { status: 'approved' }), /không có quyền/);
        assert.throws(() => db.listAuditLogs(sellerModerator), /không có quyền/);
        assert.ok(db.getAnalytics(analyst).totalProducts === 252);

        const approvedOrg1 = db.reviewSellerOrganization(sellerModerator, sellerOrg1.id, { status: 'approved', note: 'Hồ sơ hợp lệ' });
        assert.equal(approvedOrg1.verification_status, 'approved');

        // 6. Approved seller creates store and publishes product in their own org
        const store1 = db.createSellerStore(customer1, sellerOrg1.id, { store_name: 'Showroom Trà Tân Cương' });
        assert.equal(store1.store_status, 'active');
        const sellerProd = db.createSellerProduct(customer1, sellerOrg1.id, {
            store_id: store1.id, name: 'Trà móc câu đặc biệt', price: 320000, stars: 4, publication_status: 'published'
        });
        assert.equal(sellerProd.publication_status, 'published');

        // 7 & 18. Cross-seller isolation & IDOR protection (Seller 2 cannot read Seller 1 dashboard or forge user_id/seller_id)
        const cust2Reg = db.registerCustomer({ email: 'seller2@ocop.vn', password: 'SellerTwoPass123!' });
        const seller2 = db.authenticateSession(cust2Reg.token);
        const sellerOrg2 = db.registerSellerOrganization(seller2, {
            organization_name: 'HTX Cà Phê Đắk Lắk',
            business_type: 'cooperative',
            representative_name: 'Trần B',
            contact_phone: '0988777666',
            address_detail: 'TP Buôn Ma Thuột',
            province_code: 'Đắk Lắk'
        });
        assert.throws(() => db.getSellerDashboard(seller2, sellerOrg1.id), /không có quyền/);
        assert.throws(() => db.createSellerStore(seller2, sellerOrg1.id, { store_name: 'Fake Store' }), /không có quyền/);

        // 11. OCOP certification verification (local Dong Nai record verified by content_admin/super_admin)
        const certRow = db.db.prepare('SELECT id FROM product_certifications LIMIT 1').get();
        const verifiedCert = db.verifyCertification(superAdmin, certRow.id, { status: 'verified' });
        assert.equal(verifiedCert.verification_status, 'verified');

        // 12. Product media management (seller adds media to own product; blocked on other seller's product)
        const media = db.addProductMedia(customer1, sellerProd.id, {
            media_type: 'image', src: `assets/products/${sellerProd.id}/pack.webp`, alt_text: 'Bao bì trà', media_kind: 'packaging'
        });
        assert.equal(media.product_id, sellerProd.id);
        assert.throws(() => db.addProductMedia(seller2, sellerProd.id, { src: 'assets/fake.jpg' }), /không có quyền/);

        // 13 & 18. Order creation preserves price snapshot, rejects raw card/CVV, and binds strictly to actor.userId (ignores spoofed user_id)
        assert.throws(
            () => db.createOrder(seller2, { items: [{ product_id: sellerProd.id, quantity: 1 }], recipient_name: 'A', recipient_phone: '0911222333', province_code: 'Hà Nội', shipping_address: '123 Hoàn Kiếm', card_number: '4111' }),
            /không lưu số thẻ/
        );
        const orderRes = db.createOrder(seller2, {
            user_id: customer1.userId, // spoofed client user_id — must be ignored!
            items: [{ product_id: sellerProd.id, quantity: 2 }],
            recipient_name: 'Trần B',
            recipient_phone: '0988777666',
            province_code: 'Đắk Lắk',
            shipping_address: '10 Lê Duẩn, Buôn Ma Thuột',
            payment_provider: 'vietqr',
            provider_transaction_ref: 'VQR-2026-0001'
        });
        assert.equal(orderRes.order.customer_user_id, seller2.userId, 'Order must belong to authenticated actor, not spoofed client user_id');
        assert.equal(orderRes.items[0].unit_price_snapshot, 320000);
        assert.equal(orderRes.order.total_amount, 640000);

        // 14. Review creation & moderation RBAC (customer cannot moderate; content_admin / super_admin can)
        const review = db.createReview(seller2, sellerProd.id, { rating: 5, comment: 'Trà thơm, đóng gói kỹ lưỡng!', orderId: orderRes.order.id });
        assert.equal(review.moderation_status, 'pending');
        assert.throws(() => db.moderateReview(seller2, review.id, { status: 'approved' }), /không có quyền/);
        const approvedReview = db.moderateReview(superAdmin, review.id, { status: 'approved' });
        assert.equal(approvedReview.moderation_status, 'approved');

        // 15. Password reset revokes all active sessions
        const resetReq = db.requestPasswordReset('khach1@ocop.vn');
        assert.ok(resetReq.resetToken);
        db.confirmPasswordReset(resetReq.resetToken, 'NewStrongPass456!');
        assert.equal(db.authenticateSession(custLogin.token), null, 'Old session must be revoked immediately after password reset');
        assert.throws(() => db.login({ email: 'khach1@ocop.vn', password: 'CustomerPass123!' }), /không đúng/);
        const relogin = db.login({ email: 'khach1@ocop.vn', password: 'NewStrongPass456!' });
        assert.ok(relogin.token);

        // 16. Audit logs record sensitive admin actions
        const logs = db.listAuditLogs(superAdmin, 50);
        const actions = logs.map(l => l.action);
        assert.ok(actions.includes('SUPER_ADMIN_BOOTSTRAPPED'));
        assert.ok(actions.includes('SELLER_VERIFICATION_UPDATED'));
        assert.ok(actions.includes('CERTIFICATION_VERIFIED'));
        assert.ok(actions.includes('REVIEW_MODERATED'));
    } finally {
        db.close();
        fs.rmSync(dir, { recursive: true, force: true });
    }
});
