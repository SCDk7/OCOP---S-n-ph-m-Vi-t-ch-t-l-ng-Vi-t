'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const SCHEMA_PATH = path.join(__dirname, '..', 'migrations', '002-ocop-platform-sqlite.sql');

const ROLES_SEED = [
    ['customer', 'Khách hàng', 'Mua sắm, quản lý hồ sơ cá nhân, đơn hàng và đánh giá'],
    ['seller', 'Người bán / Chủ thể OCOP', 'Quản lý tổ chức bán hàng, cửa hàng, sản phẩm và đơn hàng trong phạm vi được phân công'],
    ['super_admin', 'Quản trị cấp cao (Super Admin)', 'Quản trị toàn nền tảng, phân quyền, bảo mật và cấu hình hệ thống'],
    ['content_admin', 'Quản trị nội dung & Media', 'Kiểm duyệt sản phẩm, quản lý media và kiểm duyệt đánh giá'],
    ['seller_moderator', 'Kiểm duyệt người bán & Chứng nhận', 'Xét duyệt hồ sơ người bán, cửa hàng và đối chiếu chứng nhận OCOP'],
    ['customer_support', 'Chăm sóc khách hàng', 'Hỗ trợ đơn hàng, khiếu nại và tra cứu hồ sơ hỗ trợ theo quyền'],
    ['analyst', 'Phân tích dữ liệu', 'Xem báo cáo thống kê tổng hợp toàn quốc (chỉ đọc, không sửa dữ liệu)']
];

const PERMISSIONS_SEED = [
    ['customer:self', 'customer', 'Quản lý hồ sơ, địa chỉ và đơn hàng cá nhân'],
    ['order:create', 'orders', 'Tạo đơn hàng'],
    ['review:create', 'reviews', 'Gửi đánh giá sản phẩm'],
    ['seller:register', 'sellers', 'Đăng ký hồ sơ tổ chức người bán'],
    ['seller:manage_own', 'sellers', 'Quản lý cửa hàng, sản phẩm, media và đơn của tổ chức được phân công'],
    ['seller:moderate', 'sellers', 'Xét duyệt hồ sơ người bán và cửa hàng'],
    ['product:moderate', 'products', 'Kiểm duyệt sản phẩm đăng bán'],
    ['media:manage_all', 'media', 'Quản lý media toàn nền tảng'],
    ['certification:verify', 'certifications', 'Đối chiếu và xác minh chứng nhận OCOP'],
    ['review:moderate', 'reviews', 'Kiểm duyệt đánh giá sản phẩm'],
    ['support:orders_read', 'support', 'Tra cứu hỗ trợ đơn hàng khách hàng'],
    ['analytics:read', 'analytics', 'Xem báo cáo thống kê tổng hợp'],
    ['audit:read', 'admin', 'Xem nhật ký kiểm toán quản trị'],
    ['admin:platform_all', 'admin', 'Toàn quyền quản trị nền tảng và phân quyền']
];

const ROLE_PERMISSION_MAP = {
    customer: ['customer:self', 'order:create', 'review:create', 'seller:register'],
    seller: ['seller:manage_own'],
    super_admin: PERMISSIONS_SEED.map(p => p[0]),
    content_admin: ['product:moderate', 'media:manage_all', 'review:moderate', 'certification:verify'],
    seller_moderator: ['seller:moderate'],
    customer_support: ['support:orders_read', 'review:moderate'],
    analyst: ['analytics:read']
};

const CATEGORIES_SEED = [
    ['tea', 'Trà & Đồ uống', 'Tea & Beverages', 1],
    ['food', 'Thực phẩm chế biến', 'Processed Food', 2],
    ['spice', 'Gia vị & Mật ong', 'Spices & Honey', 3],
    ['gift', 'Quà tặng & Thủ công', 'Gifts & Handicrafts', 4],
    ['herb', 'Thảo dược', 'Herbs & Wellness', 5],
    ['other', 'Đặc sản vùng miền khác', 'Other Regional Specialties', 6]
];

function fail(message, status = 400) {
    const err = new Error(message);
    err.status = status;
    throw err;
}

function normalizeEmail(email) {
    const clean = String(email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean) || clean.length > 160) {
        fail('Email không hợp lệ.', 400);
    }
    return clean;
}

function hashPassword(password) {
    const raw = String(password || '');
    if (raw.length < 8 || raw.length > 128) fail('Mật khẩu phải từ 8 đến 128 ký tự.', 400);
    const salt = crypto.randomBytes(16).toString('hex');
    const derived = crypto.scryptSync(raw, salt, 64).toString('hex');
    return `scrypt$16384$8$1$${salt}$${derived}`;
}

function verifyPassword(password, storedHash) {
    const parts = String(storedHash || '').split('$');
    if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
    const salt = parts[4];
    const expected = Buffer.from(parts[5], 'hex');
    const actual = crypto.scryptSync(String(password || ''), salt, expected.length);
    return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

function hashToken(token) {
    return crypto.createHash('sha256').update(String(token || '')).digest('hex');
}

// RFC 6238 TOTP (HMAC-SHA1, 6 digits, 30s period) for Super Admin MFA
function generateTotp(hexSecret, timestampMs = Date.now()) {
    const key = Buffer.from(String(hexSecret || ''), 'hex');
    const counter = Math.floor(timestampMs / 1000 / 30);
    const buf = Buffer.alloc(8);
    buf.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
    buf.writeUInt32BE(counter >>> 0, 4);
    const hmac = crypto.createHmac('sha1', key).update(buf).digest();
    const offset = hmac[hmac.length - 1] & 0x0f;
    const code = (((hmac[offset] & 0x7f) << 24) |
        ((hmac[offset + 1] & 0xff) << 16) |
        ((hmac[offset + 2] & 0xff) << 8) |
        (hmac[offset + 3] & 0xff)) % 1000000;
    return String(code).padStart(6, '0');
}

function verifyTotp(hexSecret, rawCode, timestampMs = Date.now()) {
    const clean = String(rawCode || '').replace(/\s+/g, '');
    if (!/^\d{6}$/.test(clean)) return false;
    const actualBuf = Buffer.from(clean, 'utf8');
    for (const drift of [-1, 0, 1]) {
        const expected = generateTotp(hexSecret, timestampMs + drift * 30000);
        const expectedBuf = Buffer.from(expected, 'utf8');
        if (actualBuf.length === expectedBuf.length && crypto.timingSafeEqual(actualBuf, expectedBuf)) {
            return true;
        }
    }
    return false;
}

function validateSafeMediaUrl(rawUrl, fieldName = 'src') {
    const clean = String(rawUrl || '').trim();
    if (!clean) fail(`Thiếu đường dẫn ${fieldName}.`, 400);
    if (/^(?:javascript|data|vbscript|file):/i.test(clean)) {
        fail(`Đường dẫn ${fieldName} không hợp lệ (giao thức không được phép).`, 400);
    }
    if (clean.includes('..') || clean.includes('\0') || /\.private-data/i.test(clean)) {
        fail(`Đường dẫn ${fieldName} không được phép truy cập thư mục nội bộ.`, 400);
    }
    if (!/^(?:https:\/\/|\/?(?:assets|images|img|logos)\/)/i.test(clean)) {
        fail(`Đường dẫn ${fieldName} phải là HTTPS hoặc đường dẫn media nội bộ hợp lệ.`, 400);
    }
    return clean;
}

function nowIso() {
    return new Date().toISOString();
}

function createOcopPlatformDb(options = {}) {
    const dbFile = path.resolve(options.databaseFile || path.join(__dirname, '..', '.private-data', 'commerce.sqlite'));
    fs.mkdirSync(path.dirname(dbFile), { recursive: true, mode: 0o700 });
    const db = new DatabaseSync(dbFile, { timeout: 5000 });
    db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;');
    db.exec(fs.readFileSync(SCHEMA_PATH, 'utf8'));

    const loginAttempts = new Map();

    // Seed RBAC roles, permissions, role_permissions, and product_categories idempotently
    function seedCoreReferenceData() {
        const ts = nowIso();
        const insertRole = db.prepare('INSERT OR IGNORE INTO roles(id, code, name, description, created_at) VALUES (?, ?, ?, ?, ?)');
        for (const [code, name, description] of ROLES_SEED) {
            insertRole.run(crypto.randomUUID(), code, name, description, ts);
        }
        const insertPerm = db.prepare('INSERT OR IGNORE INTO permissions(id, code, module, description, created_at) VALUES (?, ?, ?, ?, ?)');
        for (const [code, mod, description] of PERMISSIONS_SEED) {
            insertPerm.run(crypto.randomUUID(), code, mod, description, ts);
        }
        const getRole = db.prepare('SELECT id FROM roles WHERE code = ?');
        const getPerm = db.prepare('SELECT id FROM permissions WHERE code = ?');
        const clearRP = db.prepare('DELETE FROM role_permissions WHERE role_id = ?');
        const insertRP = db.prepare('INSERT OR IGNORE INTO role_permissions(role_id, permission_id) VALUES (?, ?)');
        for (const [roleCode, permCodes] of Object.entries(ROLE_PERMISSION_MAP)) {
            const role = getRole.get(roleCode);
            if (!role) continue;
            clearRP.run(role.id);
            for (const pCode of permCodes) {
                const perm = getPerm.get(pCode);
                if (perm) insertRP.run(role.id, perm.id);
            }
        }
        const insertCat = db.prepare('INSERT OR IGNORE INTO product_categories(id, slug, name_vi, name_en, display_order) VALUES (?, ?, ?, ?, ?)');
        for (const [slug, nameVi, nameEn, order] of CATEGORIES_SEED) {
            insertCat.run(crypto.randomUUID(), slug, nameVi, nameEn, order);
        }
    }
    seedCoreReferenceData();

    function recordAudit(actorUserId, action, resourceType, resourceId = null, metadata = {}, scope = {}) {
        db.prepare(`
            INSERT INTO admin_audit_logs(id, actor_user_id, action, resource_type, resource_id, scope_type, scope_id, metadata, ip_address, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
            crypto.randomUUID(),
            actorUserId || null,
            action,
            resourceType,
            resourceId == null ? null : String(resourceId),
            scope.scopeType || 'platform',
            scope.scopeId || null,
            JSON.stringify(metadata || {}),
            scope.ipAddress || null,
            nowIso()
        );
    }

    function recordSecurityEvent(userId, eventType, severity = 'info', details = {}, ipAddress = null) {
        db.prepare(`
            INSERT INTO security_events(id, user_id, event_type, severity, ip_address, details, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
        `).run(crypto.randomUUID(), userId || null, eventType, severity, ipAddress, JSON.stringify(details || {}), nowIso());
    }

    function getUserRoles(userId) {
        return db.prepare(`
            SELECT r.code AS role, ur.scope_type AS scopeType, ur.scope_id AS scopeId
            FROM user_roles ur
            JOIN roles r ON r.id = ur.role_id
            WHERE ur.user_id = ?
        `).all(userId);
    }

    function hasRole(userId, roleCode, scopeType = null, scopeId = null) {
        const roles = getUserRoles(userId);
        return roles.some(r => {
            if (r.role === 'super_admin' && r.scopeType === 'platform') return true;
            if (r.role !== roleCode) return false;
            if (scopeType && r.scopeType !== scopeType) return false;
            if (scopeId && r.scopeId !== scopeId) return false;
            return true;
        });
    }

    function hasPermission(userId, permissionCode, { scopeType = 'platform', scopeId = null } = {}) {
        const rows = db.prepare(`
            SELECT DISTINCT r.code AS roleCode, ur.scope_type AS scopeType, ur.scope_id AS scopeId, p.code AS permCode
            FROM user_roles ur
            JOIN roles r ON r.id = ur.role_id
            JOIN role_permissions rp ON rp.role_id = r.id
            JOIN permissions p ON p.id = rp.permission_id
            WHERE ur.user_id = ? AND (p.code = ? OR p.code = 'admin:platform_all')
        `).all(userId, permissionCode);
        return rows.some(row => {
            if (row.roleCode === 'super_admin' && row.scopeType === 'platform') return true;
            if (row.permCode !== permissionCode) return false;
            if (scopeType === 'platform') return row.scopeType === 'platform';
            if (row.scopeType === 'platform') return true;
            return row.scopeType === scopeType && (!scopeId || row.scopeId === scopeId);
        });
    }

    function requirePermission(actor, permissionCode, scope = {}) {
        if (!actor || !actor.userId) fail('Vui lòng đăng nhập để tiếp tục.', 401);
        if (!hasPermission(actor.userId, permissionCode, scope)) {
            recordSecurityEvent(actor.userId, 'UNAUTHORIZED_ACCESS_ATTEMPT', 'warning', { permissionCode, scope });
            fail('Bạn không có quyền thực hiện thao tác này.', 403);
        }
    }

    function assignRole(userId, roleCode, { scopeType = 'platform', scopeId = null, grantedBy = null } = {}) {
        const role = db.prepare('SELECT id FROM roles WHERE code = ?').get(roleCode);
        if (!role) fail('Vai trò không hợp lệ.', 400);
        db.prepare(`
            INSERT OR IGNORE INTO user_roles(id, user_id, role_id, scope_type, scope_id, granted_by, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
        `).run(crypto.randomUUID(), userId, role.id, scopeType, scopeId, grantedBy, nowIso());
        return getUserRoles(userId);
    }

    function issueSession(userId, { userAgent = null, ipAddress = null, mfaVerified = false, ttlMs = 7 * 86400000 } = {}) {
        const rawToken = crypto.randomBytes(32).toString('hex');
        const ts = nowIso();
        const expiresAt = new Date(Date.now() + ttlMs).toISOString();
        db.prepare(`
            INSERT INTO user_sessions(id, user_id, token_hash, user_agent, ip_address, mfa_verified, expires_at, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `).run(crypto.randomUUID(), userId, hashToken(rawToken), userAgent, ipAddress, mfaVerified ? 1 : 0, expiresAt, ts);
        return { token: rawToken, expiresAt };
    }

    function authenticateSession(rawToken) {
        if (typeof rawToken !== 'string' || !/^[0-9a-f]{64}$/.test(rawToken)) return null;
        const row = db.prepare(`
            SELECT s.id AS sessionId, s.user_id AS userId, s.mfa_verified AS mfaVerified, s.expires_at AS expiresAt, s.revoked_at AS revokedAt,
                   u.email, u.account_status AS accountStatus
            FROM user_sessions s
            JOIN users u ON u.id = s.user_id
            WHERE s.token_hash = ?
        `).get(hashToken(rawToken));
        if (!row || row.revokedAt || row.accountStatus !== 'active') return null;
        if (Date.parse(row.expiresAt) <= Date.now()) return null;
        return {
            sessionId: row.sessionId,
            userId: row.userId,
            email: row.email,
            mfaVerified: Boolean(row.mfaVerified),
            roles: getUserRoles(row.userId)
        };
    }

    function revokeAllUserSessions(userId) {
        db.prepare('UPDATE user_sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL').run(nowIso(), userId);
    }

    // B & D. Customer Registration & Unified Login
    function registerCustomer({ email, password, displayName, phone = null, preferredProvinceCode = null }) {
        const normEmail = normalizeEmail(email);
        if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(normEmail)) {
            fail('Email đã được đăng ký.', 409);
        }
        const userId = crypto.randomUUID();
        const ts = nowIso();
        const customerCode = 'KH' + crypto.randomBytes(5).toString('hex').toUpperCase();
        db.exec('BEGIN IMMEDIATE');
        try {
            db.prepare(`
                INSERT INTO users(id, email, phone, password_hash, account_status, created_at, updated_at)
                VALUES (?, ?, ?, ?, 'active', ?, ?)
            `).run(userId, normEmail, phone ? String(phone).trim() : null, hashPassword(password), ts, ts);
            db.prepare(`
                INSERT INTO customer_profiles(user_id, customer_code, display_name, preferred_province_code, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?)
            `).run(userId, customerCode, String(displayName || normEmail.split('@')[0]).trim().slice(0, 120), preferredProvinceCode, ts, ts);
            db.prepare(`
                INSERT INTO customer_preferences(user_id, language, currency, preferred_categories, updated_at)
                VALUES (?, 'vi', 'VND', '[]', ?)
            `).run(userId, ts);
            assignRole(userId, 'customer', { scopeType: 'platform' });
            db.exec('COMMIT');
        } catch (err) {
            db.exec('ROLLBACK');
            throw err;
        }
        const session = issueSession(userId);
        return { user: { id: userId, email: normEmail, customerCode, roles: getUserRoles(userId) }, ...session };
    }

    function login({ email, password, mfaCode = null, ipAddress = null, userAgent = null }) {
        const rawIdentifier = String(email || '').trim().toLowerCase();
        const resolvedEmail = (!rawIdentifier.includes('@') && /^[a-z0-9._-]{2,40}$/.test(rawIdentifier))
            ? `${rawIdentifier}@ocop.test`
            : rawIdentifier;
        const normEmail = normalizeEmail(resolvedEmail);
        const key = `${ipAddress || 'local'}:${normEmail}`;
        const now = Date.now();
        const bucket = (loginAttempts.get(key) || []).filter(ts => now - ts < 15 * 60 * 1000);
        if (bucket.length >= 10) {
            recordSecurityEvent(null, 'LOGIN_RATE_LIMITED', 'warning', { email: normEmail }, ipAddress);
            fail('Quá nhiều lần đăng nhập thất bại. Vui lòng thử lại sau.', 429);
        }

        const user = db.prepare('SELECT * FROM users WHERE email = ? AND deleted_at IS NULL').get(normEmail);
        if (!user || !verifyPassword(password, user.password_hash)) {
            bucket.push(now);
            loginAttempts.set(key, bucket);
            recordSecurityEvent(user?.id || null, 'LOGIN_FAILED', 'warning', { email: normEmail }, ipAddress);
            fail('Email hoặc mật khẩu không đúng.', 401);
        }
        if (user.account_status !== 'active') fail('Tài khoản hiện không hoạt động.', 403);

        let mfaVerified = false;
        if (user.mfa_enabled) {
            const validTotp = verifyTotp(user.mfa_secret_encrypted, mfaCode);
            if (!validTotp) {
                recordSecurityEvent(user.id, 'MFA_FAILED', 'warning', { email: normEmail }, ipAddress);
                fail('Yêu cầu mã TOTP MFA 6 chữ số hợp lệ cho tài khoản quản trị.', 401);
            }
            mfaVerified = true;
        }

        loginAttempts.delete(key);
        db.prepare('UPDATE users SET last_login_at = ?, updated_at = ? WHERE id = ?').run(nowIso(), nowIso(), user.id);
        const session = issueSession(user.id, { userAgent, ipAddress, mfaVerified });
        recordSecurityEvent(user.id, 'LOGIN_SUCCESS', 'info', { mfaVerified }, ipAddress);
        return {
            user: { id: user.id, email: user.email, roles: getUserRoles(user.id) },
            ...session
        };
    }

    function logout(rawToken) {
        if (!rawToken) return;
        db.prepare('UPDATE user_sessions SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL').run(nowIso(), hashToken(rawToken));
    }

    function changePassword(actor, { currentPassword, newPassword }) {
        if (!actor || !actor.userId) fail('Vui lòng đăng nhập.', 401);
        const user = db.prepare('SELECT id, password_hash FROM users WHERE id = ? AND deleted_at IS NULL').get(actor.userId);
        if (!user || !verifyPassword(currentPassword, user.password_hash)) {
            fail('Mật khẩu hiện tại không đúng.', 400);
        }
        const ts = nowIso();
        db.exec('BEGIN IMMEDIATE');
        try {
            db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?')
                .run(hashPassword(newPassword), ts, user.id);
            db.prepare('UPDATE user_sessions SET revoked_at = ? WHERE user_id = ? AND id != ? AND revoked_at IS NULL')
                .run(ts, user.id, actor.sessionId || '');
            recordSecurityEvent(user.id, 'PASSWORD_CHANGED', 'info', {});
            db.exec('COMMIT');
        } catch (err) {
            db.exec('ROLLBACK');
            throw err;
        }
        return { changed: true };
    }

    function requestPasswordReset(email) {
        const normEmail = normalizeEmail(email);
        const user = db.prepare('SELECT id FROM users WHERE email = ? AND deleted_at IS NULL').get(normEmail);
        if (!user) return { requested: true };
        const rawResetToken = crypto.randomBytes(24).toString('hex');
        const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();
        db.prepare(`
            INSERT INTO password_reset_tokens(id, user_id, token_hash, expires_at, created_at)
            VALUES (?, ?, ?, ?, ?)
        `).run(crypto.randomUUID(), user.id, hashToken(rawResetToken), expiresAt, nowIso());
        recordSecurityEvent(user.id, 'PASSWORD_RESET_REQUESTED', 'info', {});
        return { requested: true, resetToken: rawResetToken, expiresAt };
    }

    function confirmPasswordReset(rawResetToken, newPassword) {
        const row = db.prepare(`
            SELECT * FROM password_reset_tokens WHERE token_hash = ? AND used_at IS NULL
        `).get(hashToken(rawResetToken));
        if (!row || Date.parse(row.expires_at) <= Date.now()) {
            fail('Liên kết đặt lại mật khẩu không hợp lệ hoặc đã hết hạn.', 400);
        }
        const ts = nowIso();
        db.exec('BEGIN IMMEDIATE');
        try {
            db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?').run(hashPassword(newPassword), ts, row.user_id);
            db.prepare('UPDATE password_reset_tokens SET used_at = ? WHERE id = ?').run(ts, row.id);
            revokeAllUserSessions(row.user_id);
            recordSecurityEvent(row.user_id, 'PASSWORD_RESET_COMPLETED_SESSIONS_REVOKED', 'info', {});
            db.exec('COMMIT');
        } catch (err) {
            db.exec('ROLLBACK');
            throw err;
        }
        return { reset: true };
    }

    // Secure Super Admin Bootstrap (refuses if a super_admin already exists; never hardcoded!)
    function bootstrapSuperAdmin({ email, password, displayName = 'Super Admin OCOP' }) {
        const existing = db.prepare(`
            SELECT 1 FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE r.code = 'super_admin' LIMIT 1
        `).get();
        if (existing) fail('Super Admin đã tồn tại; không thể bootstrap lần thứ hai.', 409);
        if (String(password || '').length < 12) fail('Mật khẩu Super Admin phải dài tối thiểu 12 ký tự.', 400);

        const normEmail = normalizeEmail(email);
        const userId = crypto.randomUUID();
        const mfaSecret = crypto.randomBytes(16).toString('hex');
        const ts = nowIso();
        db.exec('BEGIN IMMEDIATE');
        try {
            db.prepare(`
                INSERT INTO users(id, email, password_hash, account_status, mfa_enabled, mfa_secret_encrypted, created_at, updated_at)
                VALUES (?, ?, ?, 'active', 1, ?, ?, ?)
            `).run(userId, normEmail, hashPassword(password), mfaSecret, ts, ts);
            assignRole(userId, 'super_admin', { scopeType: 'platform', grantedBy: userId });
            recordAudit(userId, 'SUPER_ADMIN_BOOTSTRAPPED', 'user', userId, { displayName });
            db.exec('COMMIT');
        } catch (err) {
            db.exec('ROLLBACK');
            throw err;
        }
        return { userId, email: normEmail, mfaSecret };
    }

    // D. Customer Profile & Addresses (strictly scoped to actor.userId — anti-IDOR!)
    function getCustomerProfile(actor) {
        requirePermission(actor, 'customer:self');
        const profile = db.prepare('SELECT * FROM customer_profiles WHERE user_id = ?').get(actor.userId);
        const addresses = db.prepare('SELECT * FROM customer_addresses WHERE user_id = ? ORDER BY is_default DESC, created_at DESC').all(actor.userId);
        return { profile, addresses };
    }

    function upsertCustomerAddress(actor, payload = {}) {
        requirePermission(actor, 'customer:self');
        const recipientName = String(payload.recipient_name || payload.recipientName || '').trim();
        const phone = String(payload.phone || '').trim();
        const provinceCode = String(payload.province_code || payload.provinceCode || '').trim();
        const addressDetail = String(payload.address_detail || payload.addressDetail || '').trim();
        if (!recipientName || !phone || !provinceCode || !addressDetail) {
            fail('Thiếu thông tin địa chỉ giao hàng bắt buộc.', 400);
        }
        const id = crypto.randomUUID();
        const ts = nowIso();
        const isDefault = payload.is_default ? 1 : 0;
        db.exec('BEGIN IMMEDIATE');
        try {
            if (isDefault) db.prepare('UPDATE customer_addresses SET is_default = 0 WHERE user_id = ?').run(actor.userId);
            db.prepare(`
                INSERT INTO customer_addresses(id, user_id, recipient_name, phone, province_code, district_code, ward_code, address_detail, is_default, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `).run(id, actor.userId, recipientName, phone, provinceCode, payload.district_code || null, payload.ward_code || null, addressDetail, isDefault, ts, ts);
            db.exec('COMMIT');
        } catch (err) {
            db.exec('ROLLBACK');
            throw err;
        }
        return db.prepare('SELECT * FROM customer_addresses WHERE id = ?').get(id);
    }

    // E. Seller Registration, Verification, Stores & Isolation
    function registerSellerOrganization(actor, payload = {}) {
        requirePermission(actor, 'seller:register');
        const orgName = String(payload.organization_name || payload.organizationName || '').trim();
        const businessType = String(payload.business_type || payload.businessType || 'cooperative');
        const repName = String(payload.representative_name || payload.representativeName || '').trim();
        const contactEmail = normalizeEmail(payload.contact_email || actor.email);
        const contactPhone = String(payload.contact_phone || '').trim();
        const addressDetail = String(payload.address_detail || '').trim();
        const provinceCode = String(payload.province_code || '').trim();
        if (!orgName || !repName || !contactPhone || !addressDetail || !provinceCode) {
            fail('Vui lòng nhập đầy đủ thông tin hồ sơ người bán.', 400);
        }
        const orgId = crypto.randomUUID();
        const sellerCode = 'OCOP-SL-' + crypto.randomBytes(4).toString('hex').toUpperCase();
        const ts = nowIso();
        db.exec('BEGIN IMMEDIATE');
        try {
            db.prepare(`
                INSERT INTO seller_organizations(id, seller_code, organization_name, business_type, representative_name, contact_email, contact_phone, address_detail, province_code, tax_or_registration_code, verification_status, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)
            `).run(orgId, sellerCode, orgName, businessType, repName, contactEmail, contactPhone, addressDetail, provinceCode, payload.tax_or_registration_code || null, ts, ts);
            db.prepare(`
                INSERT INTO seller_members(id, seller_org_id, user_id, member_role, status, created_at)
                VALUES (?, ?, ?, 'owner', 'active', ?)
            `).run(crypto.randomUUID(), orgId, actor.userId, ts);
            assignRole(actor.userId, 'seller', { scopeType: 'seller_organization', scopeId: orgId, grantedBy: actor.userId });
            db.prepare(`
                INSERT INTO seller_verification_history(id, seller_org_id, previous_status, new_status, actor_user_id, note, created_at)
                VALUES (?, ?, NULL, 'pending', ?, 'Đăng ký hồ sơ người bán mới', ?)
            `).run(crypto.randomUUID(), orgId, actor.userId, ts);
            db.exec('COMMIT');
        } catch (err) {
            db.exec('ROLLBACK');
            throw err;
        }
        return db.prepare('SELECT * FROM seller_organizations WHERE id = ?').get(orgId);
    }

    function requireSellerOrgAccess(actor, sellerOrgId) {
        if (!actor || !actor.userId) fail('Vui lòng đăng nhập.', 401);
        if (hasPermission(actor.userId, 'admin:platform_all')) return true;
        const member = db.prepare(`
            SELECT 1 FROM seller_members WHERE seller_org_id = ? AND user_id = ? AND status = 'active'
        `).get(sellerOrgId, actor.userId);
        if (!member || !hasPermission(actor.userId, 'seller:manage_own', { scopeType: 'seller_organization', scopeId: sellerOrgId })) {
            recordSecurityEvent(actor.userId, 'CROSS_SELLER_ACCESS_BLOCKED', 'warning', { sellerOrgId });
            fail('Bạn không có quyền truy cập dữ liệu của tổ chức bán hàng này.', 403);
        }
        return true;
    }

    function reviewSellerOrganization(actor, sellerOrgId, { status, note = '' }) {
        requirePermission(actor, 'seller:moderate');
        if (!['approved', 'rejected', 'suspended', 'needs_info'].includes(status)) fail('Trạng thái xét duyệt không hợp lệ.', 400);
        const org = db.prepare('SELECT * FROM seller_organizations WHERE id = ?').get(sellerOrgId);
        if (!org) fail('Không tìm thấy tổ chức bán hàng.', 404);
        const dbStatus = status === 'needs_info' ? 'pending' : status;
        const ts = nowIso();
        db.exec('BEGIN IMMEDIATE');
        try {
            db.prepare(`
                UPDATE seller_organizations
                SET verification_status = ?, reviewed_by = ?, reviewed_at = ?, rejection_reason = ?, updated_at = ?
                WHERE id = ?
            `).run(dbStatus, actor.userId, ts, (status === 'rejected' || status === 'needs_info') ? (note || null) : null, ts, sellerOrgId);
            db.prepare(`
                INSERT INTO seller_verification_history(id, seller_org_id, previous_status, new_status, actor_user_id, note, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
            `).run(crypto.randomUUID(), sellerOrgId, org.verification_status, status, actor.userId, note || null, ts);
            if (dbStatus === 'approved') {
                db.prepare("UPDATE seller_stores SET store_status = 'active', updated_at = ? WHERE seller_org_id = ? AND store_status = 'pending'").run(ts, sellerOrgId);
            }
            recordAudit(actor.userId, 'SELLER_VERIFICATION_UPDATED', 'seller_organization', sellerOrgId, { previous: org.verification_status, next: status, note });
            db.exec('COMMIT');
        } catch (err) {
            db.exec('ROLLBACK');
            throw err;
        }
        return db.prepare('SELECT * FROM seller_organizations WHERE id = ?').get(sellerOrgId);
    }

    function getSellerVerificationDetails(actor, sellerOrgId) {
        requirePermission(actor, 'seller:moderate');
        const organization = db.prepare('SELECT * FROM seller_organizations WHERE id = ?').get(sellerOrgId);
        if (!organization) fail('Không tìm thấy tổ chức bán hàng.', 404);
        const stores = db.prepare('SELECT * FROM seller_stores WHERE seller_org_id = ? ORDER BY created_at DESC').all(sellerOrgId);
        const history = db.prepare('SELECT * FROM seller_verification_history WHERE seller_org_id = ? ORDER BY created_at DESC').all(sellerOrgId);
        return { organization, stores, history };
    }

    function createSellerStore(actor, sellerOrgId, payload = {}) {
        requireSellerOrgAccess(actor, sellerOrgId);
        const org = db.prepare('SELECT * FROM seller_organizations WHERE id = ?').get(sellerOrgId);
        if (!org) fail('Không tìm thấy tổ chức bán hàng.', 404);
        const storeId = crypto.randomUUID();
        const storeCode = 'ST-' + crypto.randomBytes(4).toString('hex').toUpperCase();
        const ts = nowIso();
        db.prepare(`
            INSERT INTO seller_stores(id, seller_org_id, store_code, store_name, province_code, address_detail, hotline, opening_hours, store_status, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
            storeId, sellerOrgId, storeCode,
            String(payload.store_name || org.organization_name).trim(),
            String(payload.province_code || org.province_code).trim(),
            String(payload.address_detail || org.address_detail).trim(),
            payload.hotline || org.contact_phone,
            payload.opening_hours || null,
            org.verification_status === 'approved' ? 'active' : 'pending',
            ts, ts
        );
        return db.prepare('SELECT * FROM seller_stores WHERE id = ?').get(storeId);
    }

    function updateCustomerProfile(actor, payload = {}) {
        requirePermission(actor, 'customer:self');
        const displayName = payload.display_name !== undefined ? String(payload.display_name || '').trim().slice(0, 120) : null;
        const preferredProvince = payload.preferred_province_code !== undefined ? String(payload.preferred_province_code || '').trim().slice(0, 80) : null;
        const ts = nowIso();
        db.prepare(`
            UPDATE customer_profiles
            SET display_name = COALESCE(NULLIF(?, ''), display_name),
                preferred_province_code = COALESCE(?, preferred_province_code),
                updated_at = ?
            WHERE user_id = ?
        `).run(displayName, preferredProvince, ts, actor.userId);
        return getCustomerProfile(actor);
    }

    function listMySessions(actor) {
        if (!actor || !actor.userId) fail('Vui lòng đăng nhập.', 401);
        return db.prepare(`
            SELECT id, user_agent AS userAgent, ip_address AS ipAddress, mfa_verified AS mfaVerified, expires_at AS expiresAt, revoked_at AS revokedAt, created_at AS createdAt
            FROM user_sessions WHERE user_id = ? ORDER BY created_at DESC LIMIT 20
        `).all(actor.userId).map(s => ({ ...s, isCurrent: s.id === actor.sessionId }));
    }

    function listMyOrders(actor, { page = 1, pageSize = 20 } = {}) {
        requirePermission(actor, 'customer:self');
        const limit = Math.min(50, Math.max(1, Number(pageSize) || 20));
        const offset = (Math.max(1, Number(page) || 1) - 1) * limit;
        const total = db.prepare('SELECT COUNT(*) AS c FROM orders WHERE customer_user_id = ?').get(actor.userId).c;
        const rows = db.prepare('SELECT * FROM orders WHERE customer_user_id = ? ORDER BY created_at DESC LIMIT ? OFFSET ?').all(actor.userId, limit, offset);
        const itemsStmt = db.prepare('SELECT * FROM order_items WHERE order_id = ?');
        const histStmt = db.prepare('SELECT * FROM order_status_history WHERE order_id = ? ORDER BY created_at ASC');
        const orders = rows.map(o => ({ ...o, items: itemsStmt.all(o.id), history: histStmt.all(o.id) }));
        return { orders, total, page: Math.max(1, Number(page) || 1), pageSize: limit };
    }

    function listMySellerOrganizations(actor) {
        if (!actor || !actor.userId) fail('Vui lòng đăng nhập.', 401);
        return db.prepare(`
            SELECT o.*, m.member_role AS memberRole, m.status AS memberStatus
            FROM seller_members m
            JOIN seller_organizations o ON o.id = m.seller_org_id
            WHERE m.user_id = ? AND m.status = 'active'
            ORDER BY o.created_at DESC
        `).all(actor.userId);
    }

    function updateSellerProduct(actor, sellerOrgId, productId, payload = {}) {
        requireSellerOrgAccess(actor, sellerOrgId);
        const prod = db.prepare('SELECT * FROM products WHERE id = ? AND seller_org_id = ?').get(Number(productId), sellerOrgId);
        if (!prod) fail('Không tìm thấy sản phẩm thuộc tổ chức của bạn.', 404);
        const ts = nowIso();
        const nextName = payload.name !== undefined ? String(payload.name).trim() : prod.name;
        const nextPrice = payload.price !== undefined ? Number(payload.price) : prod.price;
        if (!nextName || !Number.isFinite(nextPrice) || nextPrice <= 0) fail('Tên hoặc giá sản phẩm không hợp lệ.', 400);
        db.exec('BEGIN IMMEDIATE');
        try {
            db.prepare(`
                UPDATE products
                SET name = ?, price = ?, packaging = COALESCE(?, packaging), description = COALESCE(?, description), updated_at = ?
                WHERE id = ? AND seller_org_id = ?
            `).run(nextName, nextPrice, payload.packaging ?? null, payload.description ?? null, ts, prod.id, sellerOrgId);
            if (payload.stock_quantity !== undefined) {
                const stock = Number(payload.stock_quantity);
                if (!Number.isInteger(stock) || stock < 0) fail('Số lượng tồn kho không hợp lệ.', 400);
                db.prepare(`
                    INSERT INTO product_inventory(product_id, stock_quantity, reserved_quantity, updated_by, updated_at)
                    VALUES (?, ?, 0, ?, ?)
                    ON CONFLICT(product_id) DO UPDATE SET stock_quantity = excluded.stock_quantity, updated_by = excluded.updated_by, updated_at = excluded.updated_at
                `).run(prod.id, stock, actor.userId, ts);
            }
            db.exec('COMMIT');
        } catch (err) {
            db.exec('ROLLBACK');
            throw err;
        }
        return db.prepare(`
            SELECT p.*, inv.stock_quantity AS stockQuantity
            FROM products p LEFT JOIN product_inventory inv ON inv.product_id = p.id
            WHERE p.id = ?
        `).get(prod.id);
    }

    function getSellerDashboard(actor, sellerOrgId) {
        requireSellerOrgAccess(actor, sellerOrgId);
        const organization = db.prepare('SELECT * FROM seller_organizations WHERE id = ?').get(sellerOrgId);
        const stores = db.prepare('SELECT * FROM seller_stores WHERE seller_org_id = ?').all(sellerOrgId);
        const products = db.prepare(`
            SELECT p.*, inv.stock_quantity AS stockQuantity
            FROM products p LEFT JOIN product_inventory inv ON inv.product_id = p.id
            WHERE p.seller_org_id = ? ORDER BY p.updated_at DESC
        `).all(sellerOrgId);
        const orders = db.prepare('SELECT * FROM orders WHERE seller_org_id = ? ORDER BY created_at DESC').all(sellerOrgId);
        const confirmedRevenue = orders
            .filter(o => ['confirmed', 'shipped', 'completed'].includes(o.order_status))
            .reduce((sum, o) => sum + Number(o.total_amount || 0), 0);
        return { organization, stores, products, orders, metrics: { totalStores: stores.length, totalProducts: products.length, totalOrders: orders.length, confirmedRevenue } };
    }

    // F. Products, Media & Certifications
    function createSellerProduct(actor, sellerOrgId, payload = {}) {
        requireSellerOrgAccess(actor, sellerOrgId);
        const org = db.prepare('SELECT * FROM seller_organizations WHERE id = ?').get(sellerOrgId);
        if (!org) fail('Không tìm thấy tổ chức bán hàng.', 404);
        const requestedStatus = payload.publication_status || 'pending_approval';
        if (org.verification_status !== 'approved' && requestedStatus === 'published') {
            fail('Người bán đang chờ duyệt không được đăng sản phẩm công khai.', 403);
        }
        const finalStatus = org.verification_status === 'approved' ? requestedStatus : 'draft';
        const maxId = db.prepare('SELECT COALESCE(MAX(id), 1000) AS m FROM products').get().m;
        const productId = Number(payload.id) || (maxId + 1);
        const productCode = payload.product_code || ('SP' + String(productId).padStart(5, '0'));
        const ts = nowIso();
        db.prepare(`
            INSERT INTO products(id, product_code, seller_org_id, store_id, name, name_en, province_code, province_name, price, packaging, stars, description, publication_status, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
            productId, productCode, sellerOrgId, payload.store_id || null,
            String(payload.name || '').trim(), payload.name_en || null,
            String(payload.province_code || org.province_code),
            String(payload.province_name || org.province_code),
            Number(payload.price), payload.packaging || 'gói',
            payload.stars || null, payload.description || '',
            finalStatus, ts, ts
        );
        return db.prepare('SELECT * FROM products WHERE id = ?').get(productId);
    }

    function moderateProduct(actor, productId, { status, reason = '' }) {
        requirePermission(actor, 'product:moderate');
        if (!['published', 'rejected', 'archived'].includes(status)) fail('Trạng thái kiểm duyệt không hợp lệ.', 400);
        const product = db.prepare('SELECT * FROM products WHERE id = ?').get(Number(productId));
        if (!product) fail('Không tìm thấy sản phẩm.', 404);
        const ts = nowIso();
        db.exec('BEGIN IMMEDIATE');
        try {
            db.prepare('UPDATE products SET publication_status = ?, updated_at = ? WHERE id = ?').run(status, ts, product.id);
            db.prepare(`
                INSERT INTO product_moderation_history(id, product_id, previous_status, new_status, moderator_user_id, reason, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
            `).run(crypto.randomUUID(), product.id, product.publication_status, status, actor.userId, reason, ts);
            recordAudit(actor.userId, 'PRODUCT_MODERATED', 'product', product.id, { previous: product.publication_status, next: status, reason });
            db.exec('COMMIT');
        } catch (err) {
            db.exec('ROLLBACK');
            throw err;
        }
        return db.prepare('SELECT * FROM products WHERE id = ?').get(product.id);
    }

    function addProductMedia(actor, productId, payload = {}) {
        const product = db.prepare('SELECT * FROM products WHERE id = ?').get(Number(productId));
        if (!product) fail('Không tìm thấy sản phẩm.', 404);
        const isPlatformMediaAdmin = hasPermission(actor?.userId, 'media:manage_all');
        if (!isPlatformMediaAdmin) {
            if (!product.seller_org_id) fail('Bạn không có quyền quản lý media cho sản phẩm này.', 403);
            requireSellerOrgAccess(actor, product.seller_org_id);
        }
        const safeSrc = validateSafeMediaUrl(payload.src, 'src');
        const safePoster = payload.poster ? validateSafeMediaUrl(payload.poster, 'poster') : null;
        const mediaId = crypto.randomUUID();
        const ts = nowIso();
        db.prepare(`
            INSERT INTO product_media(id, product_id, media_type, src, poster, alt_text, caption, media_kind, source_attribution, rights_status, is_primary, display_order, published, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
            mediaId, product.id,
            payload.media_type === 'video' ? 'video' : 'image',
            safeSrc,
            safePoster,
            payload.alt_text || '',
            payload.caption || '',
            payload.media_kind || 'product',
            payload.source_attribution || 'Chủ thể sản xuất cung cấp',
            payload.rights_status === 'verified' ? 'verified' : 'pending_review',
            payload.is_primary ? 1 : 0,
            Number(payload.display_order || 0),
            payload.published === false ? 0 : 1,
            ts
        );
        recordAudit(actor.userId, 'PRODUCT_MEDIA_ADDED', 'product_media', mediaId, { productId: product.id, type: payload.media_type || 'image' });
        return db.prepare('SELECT * FROM product_media WHERE id = ?').get(mediaId);
    }

    function verifyCertification(actor, certificationId, { status, certificateNumber = null, issuingAuthority = null, sourceReference = null }) {
        requirePermission(actor, 'certification:verify');
        if (!['verified', 'unverified', 'expired', 'revoked'].includes(status)) fail('Trạng thái chứng nhận không hợp lệ.', 400);
        const cert = db.prepare('SELECT * FROM product_certifications WHERE id = ?').get(certificationId);
        if (!cert) fail('Không tìm thấy bản ghi chứng nhận.', 404);
        const ts = nowIso();
        db.prepare(`
            UPDATE product_certifications
            SET verification_status = ?, certificate_number = COALESCE(?, certificate_number),
                issuing_authority = COALESCE(?, issuing_authority),
                source_reference = COALESCE(?, source_reference),
                verified_at = ?, verified_by = ?
            WHERE id = ?
        `).run(status, certificateNumber, issuingAuthority, sourceReference, ts, actor.userId, certificationId);
        recordAudit(actor.userId, 'CERTIFICATION_VERIFIED', 'product_certification', certificationId, { status });
        return db.prepare('SELECT * FROM product_certifications WHERE id = ?').get(certificationId);
    }

    // G. Orders & Reviews (always derives customer_user_id from actor.userId, NEVER client payload!)
    function createOrder(actor, payload = {}) {
        requirePermission(actor, 'order:create');
        const items = Array.isArray(payload.items) ? payload.items : [];
        if (!items.length) fail('Đơn hàng phải có ít nhất 1 sản phẩm.', 400);
        if (!payload.recipient_name || !payload.recipient_phone || !payload.province_code || !payload.shipping_address) {
            fail('Thiếu thông tin người nhận hoặc địa chỉ giao hàng.', 400);
        }
        // Reject raw card/CVV fields if client attempts to send them
        if ('card_number' in payload || 'cvv' in payload || 'cardNumber' in payload) {
            fail('Hệ thống không lưu số thẻ ngân hàng hoặc mã CVV.', 400);
        }

        const orderId = crypto.randomUUID();
        const orderCode = 'OCOP-' + crypto.randomBytes(4).toString('hex').toUpperCase();
        const ts = nowIso();
        let subtotal = 0;
        let sellerOrgId = null;

        db.exec('BEGIN IMMEDIATE');
        try {
            const resolvedLines = items.map(line => {
                const product = db.prepare('SELECT * FROM products WHERE id = ? AND publication_status = ?').get(Number(line.product_id || line.productId), 'published');
                if (!product) fail('Sản phẩm không tồn tại hoặc chưa công khai.', 404);
                const qty = Number(line.quantity || 0);
                if (!Number.isInteger(qty) || qty < 1 || qty > 99) fail('Số lượng sản phẩm không hợp lệ.', 400);
                if (!sellerOrgId && product.seller_org_id) sellerOrgId = product.seller_org_id;
                const lineTotal = product.price * qty;
                subtotal += lineTotal;
                return { product, qty, lineTotal };
            });

            const shippingFee = Math.max(0, Number(payload.shipping_fee || 0));
            const discountAmount = Math.max(0, Math.min(subtotal, Number(payload.discount_amount || 0)));
            const totalAmount = subtotal - discountAmount + shippingFee;

            db.prepare(`
                INSERT INTO orders(id, order_code, customer_user_id, seller_org_id, recipient_name, recipient_phone, province_code, shipping_address, subtotal, discount_amount, shipping_fee, total_amount, order_status, payment_status, idempotency_key, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_confirmation', 'unpaid', ?, ?, ?)
            `).run(
                orderId, orderCode, actor.userId, sellerOrgId,
                String(payload.recipient_name).trim(), String(payload.recipient_phone).trim(),
                String(payload.province_code).trim(), String(payload.shipping_address).trim(),
                subtotal, discountAmount, shippingFee, totalAmount,
                payload.idempotency_key || null, ts, ts
            );

            const insertLine = db.prepare(`
                INSERT INTO order_items(id, order_id, product_id, product_code_snapshot, product_name_snapshot, unit_price_snapshot, quantity, line_total)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            `);
            for (const { product, qty, lineTotal } of resolvedLines) {
                insertLine.run(crypto.randomUUID(), orderId, product.id, product.product_code, product.name, product.price, qty, lineTotal);
            }

            db.prepare(`
                INSERT INTO order_status_history(id, order_id, previous_status, new_status, actor_user_id, note, created_at)
                VALUES (?, ?, NULL, 'pending_confirmation', ?, 'Khách hàng đặt đơn', ?)
            `).run(crypto.randomUUID(), orderId, actor.userId, ts);

            if (payload.payment_provider && payload.provider_transaction_ref) {
                db.prepare(`
                    INSERT INTO payment_transactions(id, order_id, provider, provider_transaction_ref, amount, status, recorded_at)
                    VALUES (?, ?, ?, ?, ?, 'initiated', ?)
                `).run(crypto.randomUUID(), orderId, payload.payment_provider, String(payload.provider_transaction_ref).trim(), totalAmount, ts);
            }
            db.exec('COMMIT');
        } catch (err) {
            db.exec('ROLLBACK');
            throw err;
        }
        const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
        const orderItems = db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(orderId);
        return { order, items: orderItems };
    }

    function createReview(actor, productId, { rating, comment, orderId = null }) {
        requirePermission(actor, 'review:create');
        const product = db.prepare('SELECT id FROM products WHERE id = ?').get(Number(productId));
        if (!product) fail('Không tìm thấy sản phẩm.', 404);
        const numRating = Number(rating);
        if (!Number.isInteger(numRating) || numRating < 1 || numRating > 5) fail('Số sao đánh giá phải từ 1 đến 5.', 400);
        const cleanComment = String(comment || '').trim();
        if (cleanComment.length < 3 || cleanComment.length > 1000) fail('Nội dung đánh giá không hợp lệ.', 400);
        const reviewId = crypto.randomUUID();
        db.prepare(`
            INSERT INTO product_reviews(id, product_id, user_id, order_id, rating, comment, moderation_status, created_at)
            VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)
        `).run(reviewId, product.id, actor.userId, orderId, numRating, cleanComment, nowIso());
        return db.prepare('SELECT * FROM product_reviews WHERE id = ?').get(reviewId);
    }

    function moderateReview(actor, reviewId, { status }) {
        requirePermission(actor, 'review:moderate');
        if (!['approved', 'rejected', 'hidden'].includes(status)) fail('Trạng thái kiểm duyệt đánh giá không hợp lệ.', 400);
        const review = db.prepare('SELECT * FROM product_reviews WHERE id = ?').get(reviewId);
        if (!review) fail('Không tìm thấy đánh giá.', 404);
        const ts = nowIso();
        db.prepare('UPDATE product_reviews SET moderation_status = ?, moderated_by = ?, moderated_at = ? WHERE id = ?')
            .run(status, actor.userId, ts, reviewId);
        recordAudit(actor.userId, 'REVIEW_MODERATED', 'product_review', reviewId, { status });
        return db.prepare('SELECT * FROM product_reviews WHERE id = ?').get(reviewId);
    }

    function listAdminSellers(actor, { search = '', status = 'all', page = 1, pageSize = 20 } = {}) {
        requirePermission(actor, 'seller:moderate');
        const limit = Math.min(50, Math.max(1, Number(pageSize) || 20));
        const offset = (Math.max(1, Number(page) || 1) - 1) * limit;
        const q = '%' + String(search || '').trim() + '%';
        const where = [];
        const params = [];
        if (status && status !== 'all') { where.push('verification_status = ?'); params.push(status); }
        if (search && String(search).trim()) { where.push('(organization_name LIKE ? OR seller_code LIKE ? OR province_code LIKE ?)'); params.push(q, q, q); }
        const clause = where.length ? 'WHERE ' + where.join(' AND ') : '';
        const total = db.prepare(`SELECT COUNT(*) AS c FROM seller_organizations ${clause}`).get(...params).c;
        const sellers = db.prepare(`SELECT * FROM seller_organizations ${clause} ORDER BY created_at DESC LIMIT ? OFFSET ?`).all(...params, limit, offset);
        return { sellers, total, page: Math.max(1, Number(page) || 1), pageSize: limit };
    }

    function listAdminProducts(actor, { search = '', province = '', status = 'all', page = 1, pageSize = 25 } = {}) {
        if (!hasPermission(actor?.userId, 'product:moderate') && !hasPermission(actor?.userId, 'media:manage_all')) {
            fail('Bạn không có quyền kiểm duyệt sản phẩm.', 403);
        }
        const limit = Math.min(100, Math.max(1, Number(pageSize) || 25));
        const offset = (Math.max(1, Number(page) || 1) - 1) * limit;
        const where = [];
        const params = [];
        if (status && status !== 'all') { where.push('publication_status = ?'); params.push(status); }
        if (province && String(province).trim()) { where.push('province_name LIKE ?'); params.push('%' + String(province).trim() + '%'); }
        if (search && String(search).trim()) {
            const q = '%' + String(search).trim() + '%';
            where.push('(name LIKE ? OR product_code LIKE ? OR province_name LIKE ?)');
            params.push(q, q, q);
        }
        const clause = where.length ? 'WHERE ' + where.join(' AND ') : '';
        const total = db.prepare(`SELECT COUNT(*) AS c FROM products ${clause}`).get(...params).c;
        const products = db.prepare(`SELECT * FROM products ${clause} ORDER BY id ASC LIMIT ? OFFSET ?`).all(...params, limit, offset);
        return { products, total, page: Math.max(1, Number(page) || 1), pageSize: limit };
    }

    function listAdminCertifications(actor, { search = '', page = 1, pageSize = 30 } = {}) {
        requirePermission(actor, 'certification:verify');
        const limit = Math.min(100, Math.max(1, Number(pageSize) || 30));
        const offset = (Math.max(1, Number(page) || 1) - 1) * limit;
        const where = search && String(search).trim() ? 'WHERE product_name_record LIKE ? OR producer_name LIKE ? OR province_code LIKE ?' : '';
        const q = '%' + String(search || '').trim() + '%';
        const params = where ? [q, q, q] : [];
        const total = db.prepare(`SELECT COUNT(*) AS c FROM product_certifications ${where}`).get(...params).c;
        const certifications = db.prepare(`SELECT * FROM product_certifications ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`).all(...params, limit, offset);
        return { certifications, total, page: Math.max(1, Number(page) || 1), pageSize: limit };
    }

    function addOrderSupportNote(actor, orderId, { note = '', status = null }) {
        requirePermission(actor, 'support:orders_read');
        const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
        if (!order) fail('Không tìm thấy đơn hàng.', 404);
        const cleanNote = String(note || '').trim();
        if (cleanNote.length < 3) fail('Vui lòng nhập nội dung ghi nhận xử lý hỗ trợ (tối thiểu 3 ký tự).', 400);
        const nextStatus = status && ['pending_confirmation', 'confirmed', 'shipped', 'completed', 'cancelled', 'disputed'].includes(status)
            ? status : order.order_status;
        const ts = nowIso();
        db.exec('BEGIN IMMEDIATE');
        try {
            if (nextStatus !== order.order_status) {
                db.prepare('UPDATE orders SET order_status = ?, updated_at = ? WHERE id = ?').run(nextStatus, ts, orderId);
            }
            db.prepare(`
                INSERT INTO order_status_history(id, order_id, previous_status, new_status, actor_user_id, note, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
            `).run(crypto.randomUUID(), orderId, order.order_status, nextStatus, actor.userId, cleanNote, ts);
            recordAudit(actor.userId, 'SUPPORT_ORDER_NOTE_ADDED', 'order', orderId, { previous: order.order_status, next: nextStatus, note: cleanNote });
            db.exec('COMMIT');
        } catch (err) {
            db.exec('ROLLBACK');
            throw err;
        }
        const history = db.prepare('SELECT * FROM order_status_history WHERE order_id = ? ORDER BY created_at DESC').all(orderId);
        return { order: db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId), history };
    }

    function listSecurityEvents(actor, limit = 50) {
        requirePermission(actor, 'audit:read');
        return db.prepare('SELECT * FROM security_events ORDER BY created_at DESC LIMIT ?').all(Math.min(200, Math.max(1, Number(limit) || 50)));
    }

    function listRolesMatrix(actor) {
        requirePermission(actor, 'admin:platform_all');
        const roles = db.prepare('SELECT id, code, name, description FROM roles ORDER BY code ASC').all();
        const permStmt = db.prepare('SELECT p.code, p.module, p.description FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id WHERE rp.role_id = ? ORDER BY p.code ASC');
        return roles.map(r => ({ ...r, permissions: permStmt.all(r.id) }));
    }

    function listAdminOrders(actor, { status = 'all', page = 1, pageSize = 25 } = {}) {
        requirePermission(actor, 'support:orders_read');
        const limit = Math.min(100, Math.max(1, Number(pageSize) || 25));
        const offset = (Math.max(1, Number(page) || 1) - 1) * limit;
        const where = status && status !== 'all' ? 'WHERE order_status = ?' : '';
        const params = where ? [status] : [];
        const total = db.prepare(`SELECT COUNT(*) AS c FROM orders ${where}`).get(...params).c;
        const orders = db.prepare(`SELECT * FROM orders ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`).all(...params, limit, offset);
        return { orders, total, page: Math.max(1, Number(page) || 1), pageSize: limit };
    }

    function listAdminUsers(actor, { search = '', page = 1, pageSize = 25 } = {}) {
        requirePermission(actor, 'admin:platform_all');
        const limit = Math.min(100, Math.max(1, Number(pageSize) || 25));
        const offset = (Math.max(1, Number(page) || 1) - 1) * limit;
        const where = search && String(search).trim() ? 'WHERE deleted_at IS NULL AND email LIKE ?' : 'WHERE deleted_at IS NULL';
        const params = search && String(search).trim() ? ['%' + String(search).trim() + '%'] : [];
        const total = db.prepare(`SELECT COUNT(*) AS c FROM users ${where}`).get(...params).c;
        const rows = db.prepare(`SELECT id, email, phone, account_status AS accountStatus, mfa_enabled AS mfaEnabled, last_login_at AS lastLoginAt, created_at AS createdAt FROM users ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`).all(...params, limit, offset);
        const users = rows.map(u => ({ ...u, roles: getUserRoles(u.id) }));
        return { users, total, page: Math.max(1, Number(page) || 1), pageSize: limit };
    }

    function adminAssignUserRole(actor, targetUserId, { roleCode, scopeType = 'platform', scopeId = null }) {
        requirePermission(actor, 'admin:platform_all');
        const user = db.prepare('SELECT id, email FROM users WHERE id = ? AND deleted_at IS NULL').get(targetUserId);
        if (!user) fail('Không tìm thấy người dùng.', 404);
        const roles = assignRole(targetUserId, roleCode, { scopeType, scopeId, grantedBy: actor.userId });
        recordAudit(actor.userId, 'USER_ROLE_ASSIGNED', 'user', targetUserId, { roleCode, scopeType, scopeId });
        return { userId: targetUserId, roles };
    }

    function listAuditLogs(actor, limit = 50) {
        requirePermission(actor, 'audit:read');
        return db.prepare('SELECT * FROM admin_audit_logs ORDER BY created_at DESC LIMIT ?').all(Math.min(200, Math.max(1, Number(limit) || 50)));
    }

    function getAnalytics(actor) {
        requirePermission(actor, 'analytics:read');
        const productsByProvince = db.prepare(`
            SELECT province_name AS province, COUNT(*) AS count
            FROM products
            GROUP BY province_name
            ORDER BY count DESC, province_name ASC
            LIMIT 15
        `).all();
        const totalRevenue = db.prepare("SELECT COALESCE(SUM(total_amount), 0) AS total FROM orders WHERE order_status IN ('confirmed','shipped','completed')").get().total;
        const sellersByStatus = db.prepare('SELECT verification_status AS status, COUNT(*) AS count FROM seller_organizations GROUP BY verification_status').all();
        const ordersByStatus = db.prepare('SELECT order_status AS status, COUNT(*) AS count FROM orders GROUP BY order_status').all();
        return {
            totalProducts: db.prepare('SELECT COUNT(*) AS c FROM products').get().c,
            publishedProducts: db.prepare("SELECT COUNT(*) AS c FROM products WHERE publication_status = 'published'").get().c,
            totalUsers: db.prepare('SELECT COUNT(*) AS c FROM users WHERE deleted_at IS NULL').get().c,
            totalSellers: db.prepare('SELECT COUNT(*) AS c FROM seller_organizations').get().c,
            pendingSellers: db.prepare("SELECT COUNT(*) AS c FROM seller_organizations WHERE verification_status = 'pending'").get().c,
            totalOrders: db.prepare('SELECT COUNT(*) AS c FROM orders').get().c,
            confirmedRevenue: totalRevenue,
            localCertifiedRecords: db.prepare("SELECT COUNT(*) AS c FROM product_certifications WHERE verification_status = 'verified'").get().c,
            productsByProvince,
            sellersByStatus,
            ordersByStatus
        };
    }

    // I. Idempotent Catalog & Local Certification Migration (preserves all 252 IDs, prices, stars, provinces)
    function migrateCatalogProducts(products = [], dongNaiCertified = null) {
        const ts = nowIso();
        const catMap = new Map(db.prepare('SELECT slug, id FROM product_categories').all().map(r => [r.slug, r.id]));
        const upsertProduct = db.prepare(`
            INSERT INTO products(id, product_code, category_id, name, name_en, province_code, province_name, macro_region, price, price_min, price_max, price_is_reference, packaging, stars, description, description_en, publication_status, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'published', ?, ?)
            ON CONFLICT(id) DO UPDATE SET
                product_code = excluded.product_code,
                name = excluded.name,
                province_name = excluded.province_name,
                price = excluded.price,
                stars = excluded.stars,
                updated_at = excluded.updated_at
        `);
        const hasPrimaryMedia = db.prepare('SELECT 1 FROM product_media WHERE product_id = ? AND is_primary = 1 LIMIT 1');
        const insertMedia = db.prepare(`
            INSERT INTO product_media(id, product_id, media_type, src, alt_text, media_kind, source_attribution, rights_status, is_primary, display_order, published, created_at)
            VALUES (?, ?, 'image', ?, ?, 'product', ?, ?, 1, 0, 1, ?)
        `);

        db.exec('BEGIN IMMEDIATE');
        try {
            for (const p of products) {
                const catId = catMap.get(p.category) || catMap.get('other') || null;
                upsertProduct.run(
                    p.id,
                    p.productCode || ('SP' + String(p.id).padStart(5, '0')),
                    catId,
                    p.name,
                    p.nameEn || null,
                    p.provinceId || p.region || 'VN',
                    p.region || 'Việt Nam',
                    p.macroRegion || null,
                    Number(p.price),
                    p.priceMin ? Number(p.priceMin) : Number(p.price),
                    p.priceMax ? Number(p.priceMax) : Number(p.price),
                    p.priceIsReference === false ? 0 : 1,
                    p.packaging || null,
                    p.stars || null,
                    p.desc || p.description || null,
                    p.descEn || null,
                    ts,
                    ts
                );
                if (p.img && !hasPrimaryMedia.get(p.id)) {
                    insertMedia.run(
                        crypto.randomUUID(),
                        p.id,
                        p.img,
                        p.name,
                        p.imageSource || 'Danh sách chủ shop cung cấp',
                        p.imageIsSample ? 'pending_review' : 'verified',
                        ts
                    );
                }
            }

            if (dongNaiCertified && Array.isArray(dongNaiCertified.records)) {
                const existsCert = db.prepare("SELECT 1 FROM product_certifications WHERE product_name_record = ? AND COALESCE(producer_name, '') = ? AND certificate_number = ? LIMIT 1");
                const insertCert = db.prepare(`
                    INSERT INTO product_certifications(id, product_name_record, producer_name, province_code, scope_level, star_rating, score, certificate_number, issuing_authority, issue_date, source_reference, verification_status, verified_at, created_at)
                    VALUES (?, ?, ?, 'Đồng Nai', 'local_province', ?, ?, ?, 'UBND tỉnh Đồng Nai', ?, ?, 'verified', ?, ?)
                `);
                for (const rec of dongNaiCertified.records) {
                    if (!existsCert.get(rec.name, rec.producer || '', dongNaiCertified.source.decisionNumber)) {
                        insertCert.run(
                            crypto.randomUUID(),
                            rec.name,
                            rec.producer || null,
                            rec.stars || 3,
                            rec.score || null,
                            dongNaiCertified.source.decisionNumber,
                            dongNaiCertified.source.decisionDate,
                            dongNaiCertified.source.url,
                            ts,
                            ts
                        );
                    }
                }
            }
            db.exec('COMMIT');
        } catch (err) {
            db.exec('ROLLBACK');
            throw err;
        }

        const count = db.prepare('SELECT COUNT(*) AS c FROM products').get().c;
        const certs = db.prepare("SELECT COUNT(*) AS c FROM product_certifications WHERE scope_level = 'local_province'").get().c;
        return { importedProducts: count, localCertifiedRecords: certs };
    }

    function close() {
        db.close();
    }

    return {
        db,
        dbFile,
        hashPassword,
        verifyPassword,
        getUserRoles,
        hasRole,
        hasPermission,
        assignRole,
        registerCustomer,
        login,
        logout,
        changePassword,
        authenticateSession,
        revokeAllUserSessions,
        requestPasswordReset,
        confirmPasswordReset,
        bootstrapSuperAdmin,
        getCustomerProfile,
        updateCustomerProfile,
        upsertCustomerAddress,
        listMySessions,
        listMyOrders,
        listMySellerOrganizations,
        registerSellerOrganization,
        reviewSellerOrganization,
        getSellerVerificationDetails,
        createSellerStore,
        getSellerDashboard,
        createSellerProduct,
        updateSellerProduct,
        moderateProduct,
        addProductMedia,
        verifyCertification,
        createOrder,
        createReview,
        moderateReview,
        listAdminSellers,
        listAdminProducts,
        listAdminCertifications,
        listAdminOrders,
        addOrderSupportNote,
        listAdminUsers,
        adminAssignUserRole,
        listAuditLogs,
        listSecurityEvents,
        listRolesMatrix,
        getAnalytics,
        migrateCatalogProducts,
        close
    };
}

module.exports = { createOcopPlatformDb, hashPassword, generateTotp, verifyTotp, ROLES_SEED, PERMISSIONS_SEED, ROLE_PERMISSION_MAP };
