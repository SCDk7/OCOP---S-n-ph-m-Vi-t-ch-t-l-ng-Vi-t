'use strict';

/**
 * Idempotent Demo Accounts Seeder for OCOP Sales Nationwide.
 * Strictly isolated to a dedicated DEMO SQLite database (.private-data/commerce-demo.sqlite).
 * NEVER modifies the production database (.private-data/commerce.sqlite).
 *
 * Usage:
 *   node scripts/seed-demo-accounts.cjs
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const { createOcopPlatformDb, hashPassword } = require('../db/ocop-platform-db');

const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.resolve(process.env.PRIVATE_DATA_DIR || path.join(ROOT, '.private-data'));
const PROD_DB_PATH = path.resolve(DATA_DIR, 'commerce.sqlite');
const DEMO_DB_PATH = path.resolve(
    process.env.OCOP_DATABASE_PATH
        ? path.resolve(ROOT, process.env.OCOP_DATABASE_PATH)
        : path.join(DATA_DIR, 'commerce-demo.sqlite')
);
const BACKUP_DIR = path.join(DATA_DIR, 'backups');
const CREDENTIALS_FILE = path.join(DATA_DIR, 'demo-accounts.local.txt');

// 1. Strict environment & target-database safety guards
if (process.env.NODE_ENV === 'production' || process.env.RENDER) {
    console.error('ABORT: Demo seeding is strictly forbidden in production / Render environments.');
    process.exit(1);
}
if (DEMO_DB_PATH === PROD_DB_PATH || !/demo/i.test(path.basename(DEMO_DB_PATH))) {
    console.error('ABORT: Target database must be an isolated demo SQLite file containing "demo" in its filename.');
    console.error('Refused target:', DEMO_DB_PATH);
    process.exit(1);
}
if (!fs.existsSync(PROD_DB_PATH)) {
    console.error('ABORT: Base catalog database not found at:', PROD_DB_PATH);
    process.exit(1);
}

// 2. Cryptographically strong unique password generator (>= 20 chars, upper+lower+digit+special)
function generateStrongPassword(length = 24) {
    const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
    const lower = 'abcdefghijkmnopqrstuvwxyz';
    const digits = '23456789';
    const specials = '!@#$%^&*-_=+?';
    const all = upper + lower + digits + specials;
    const chars = [
        upper[crypto.randomInt(upper.length)],
        lower[crypto.randomInt(lower.length)],
        digits[crypto.randomInt(digits.length)],
        specials[crypto.randomInt(specials.length)]
    ];
    while (chars.length < Math.max(20, length)) {
        chars.push(all[crypto.randomInt(all.length)]);
    }
    // Fisher-Yates shuffle with crypto.randomInt
    for (let i = chars.length - 1; i > 0; i--) {
        const j = crypto.randomInt(i + 1);
        [chars[i], chars[j]] = [chars[j], chars[i]];
    }
    return chars.join('');
}

function vacuumClone(sourcePath, targetPath) {
    fs.mkdirSync(path.dirname(targetPath), { recursive: true, mode: 0o700 });
    const src = new DatabaseSync(sourcePath, { timeout: 5000 });
    try {
        src.exec('PRAGMA busy_timeout = 5000;');
        src.exec(`VACUUM INTO '${targetPath.replace(/\\/g, '/').replace(/'/g, "''")}'`);
    } finally {
        src.close();
    }
}

// 3. Create WAL-consistent SQLite backup of production DB first (never raw copy)
fs.mkdirSync(BACKUP_DIR, { recursive: true, mode: 0o700 });
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const prodBackupPath = path.join(BACKUP_DIR, `commerce-pre-demo-seed-${stamp}.sqlite.bak`);
vacuumClone(PROD_DB_PATH, prodBackupPath);

// 4. Create isolated demo DB via WAL-consistent VACUUM INTO if not present
if (!fs.existsSync(DEMO_DB_PATH)) {
    vacuumClone(PROD_DB_PATH, DEMO_DB_PATH);
}

const DEMO_SPECS = [
    {
        key: 'khachhang',
        email: 'khachhang@ocop.test',
        displayName: '[DEMO] Khách hàng OCOP',
        roles: ['customer'],
        customerCode: 'DEMO-KH-0002',
        ensureCustomerProfile: true
    },
    {
        key: 'nppdemo',
        email: 'nppdemo@ocop.test',
        displayName: '[DEMO] Nhà phân phối / Người bán OCOP',
        roles: ['seller'],
        orgCode: 'DEMO-NPP-0001',
        orgName: '[DEMO] Cửa hàng OCOP mẫu (NPP Demo)',
        storeCode: 'DEMO-NPP-STORE-0001',
        storeName: '[DEMO] Điểm bán NPP OCOP mẫu',
        ensureSellerDemoOrg: true
    },
    {
        key: 'admin1',
        email: 'admin1@ocop.test',
        displayName: '[DEMO] Kiểm duyệt Người bán (admin1)',
        roles: ['seller_moderator'],
        forbidSuperAdmin: true
    },
    {
        key: 'admin2',
        email: 'admin2@ocop.test',
        displayName: '[DEMO] Kiểm duyệt Nội dung & Sản phẩm (admin2)',
        roles: ['content_admin'],
        forbidSuperAdmin: true
    },
    {
        key: 'admin3',
        email: 'admin3@ocop.test',
        displayName: '[DEMO] Chăm sóc Khách hàng (admin3)',
        roles: ['customer_support'],
        forbidSuperAdmin: true
    },
    {
        key: 'admin4',
        email: 'admin4@ocop.test',
        displayName: '[DEMO] Phân tích & Thống kê (admin4)',
        roles: ['analyst'],
        forbidSuperAdmin: true
    },
    {
        key: 'admin',
        email: 'admin@ocop.test',
        displayName: '[DEMO] Super Admin OCOP (admin)',
        roles: ['super_admin'],
        requireMfa: true
    }
];

const platformDb = createOcopPlatformDb({ databaseFile: DEMO_DB_PATH });
const db = platformDb.db;
const now = new Date().toISOString();
const generatedCredentials = [];

try {
    // Verify all required roles exist before starting transaction
    const roleMap = new Map();
    const getRoleStmt = db.prepare('SELECT id, code FROM roles WHERE code = ?');
    for (const spec of DEMO_SPECS) {
        for (const roleCode of spec.roles) {
            if (roleCode === 'super_admin' && !spec.requireMfa) {
                throw new Error('SECURITY VIOLATION: super_admin requires mandatory MFA.');
            }
            const row = getRoleStmt.get(roleCode);
            if (!row) throw new Error(`Required role missing in database: ${roleCode}`);
            roleMap.set(roleCode, row.id);
        }
    }

    const usedPasswords = new Set();
    db.exec('BEGIN IMMEDIATE');
    try {
        for (const spec of DEMO_SPECS) {
            let password = generateStrongPassword(24);
            while (usedPasswords.has(password)) password = generateStrongPassword(24);
            usedPasswords.add(password);
            const passwordHash = hashPassword(password);
            const mfaSecret = spec.requireMfa ? crypto.randomBytes(16).toString('hex') : null;

            let user = db.prepare('SELECT id, email, mfa_secret_encrypted FROM users WHERE email = ?').get(spec.email);
            let statusNote = 'updated';
            if (!user) {
                const userId = crypto.randomUUID();
                db.prepare(`
                    INSERT INTO users(id, email, phone, password_hash, account_status, mfa_enabled, mfa_secret_encrypted, created_at, updated_at)
                    VALUES (?, ?, NULL, ?, 'active', ?, ?, ?, ?)
                `).run(userId, spec.email, passwordHash, spec.requireMfa ? 1 : 0, mfaSecret, now, now);
                user = { id: userId, email: spec.email, mfa_secret_encrypted: mfaSecret };
                statusNote = 'created';
            } else {
                const keptMfa = spec.requireMfa ? (user.mfa_secret_encrypted || mfaSecret) : null;
                db.prepare(`
                    UPDATE users
                    SET password_hash = ?, account_status = 'active', mfa_enabled = ?, mfa_secret_encrypted = ?, deleted_at = NULL, updated_at = ?
                    WHERE id = ?
                `).run(passwordHash, spec.requireMfa ? 1 : 0, keptMfa, now, user.id);
                user.mfa_secret_encrypted = keptMfa;
            }

            // Keep exact single-role assignment for role-separated demo accounts
            db.prepare('DELETE FROM user_roles WHERE user_id = ?').run(user.id);
            const insertUserRole = db.prepare(`
                INSERT OR IGNORE INTO user_roles(id, user_id, role_id, scope_type, scope_id, granted_by, created_at)
                VALUES (?, ?, ?, ?, ?, NULL, ?)
            `);

            if (spec.ensureCustomerProfile) {
                const existingProfile = db.prepare('SELECT user_id FROM customer_profiles WHERE user_id = ?').get(user.id);
                if (!existingProfile) {
                    db.prepare(`
                        INSERT INTO customer_profiles(user_id, customer_code, display_name, preferred_province_code, created_at, updated_at)
                        VALUES (?, ?, ?, 'Toàn quốc', ?, ?)
                    `).run(user.id, spec.customerCode || 'DEMO-KH-0001', spec.displayName, now, now);
                } else {
                    db.prepare('UPDATE customer_profiles SET display_name = ?, updated_at = ? WHERE user_id = ?')
                        .run(spec.displayName, now, user.id);
                }
                const existingPref = db.prepare('SELECT user_id FROM customer_preferences WHERE user_id = ?').get(user.id);
                if (!existingPref) {
                    db.prepare('INSERT INTO customer_preferences(user_id, language, currency, preferred_categories, updated_at) VALUES (?, ?, ?, ?, ?)')
                        .run(user.id, 'vi', 'VND', '[]', now);
                }
            }

            let demoOrgId = null;
            let demoStoreId = null;
            if (spec.ensureSellerDemoOrg) {
                const orgCode = spec.orgCode || 'DEMO-ORG-0001';
                const orgName = spec.orgName || '[DEMO] Cửa hàng OCOP mẫu';
                const storeCode = spec.storeCode || 'DEMO-STORE-0001';
                const storeName = spec.storeName || '[DEMO] Điểm bán OCOP mẫu';
                let org = db.prepare('SELECT id FROM seller_organizations WHERE seller_code = ?').get(orgCode);
                if (!org) {
                    demoOrgId = crypto.randomUUID();
                    db.prepare(`
                        INSERT INTO seller_organizations(
                            id, seller_code, organization_name, business_type, representative_name,
                            contact_email, contact_phone, address_detail, province_code,
                            tax_or_registration_code, verification_status, reviewed_by, reviewed_at, created_at, updated_at
                        ) VALUES (?, ?, ?, 'cooperative', ?, ?, '0000000000', '[DEMO] Địa chỉ mẫu (môi trường thử nghiệm)', 'Toàn quốc', NULL, 'approved', NULL, ?, ?, ?)
                    `).run(demoOrgId, orgCode, orgName, spec.displayName, spec.email, now, now, now);
                } else {
                    demoOrgId = org.id;
                    db.prepare(`
                        UPDATE seller_organizations
                        SET organization_name = ?,
                            representative_name = ?,
                            verification_status = 'approved',
                            tax_or_registration_code = NULL,
                            updated_at = ?
                        WHERE id = ?
                    `).run(orgName, spec.displayName, now, demoOrgId);
                }

                let store = db.prepare('SELECT id FROM seller_stores WHERE store_code = ?').get(storeCode);
                if (!store) {
                    demoStoreId = crypto.randomUUID();
                    db.prepare(`
                        INSERT INTO seller_stores(
                            id, seller_org_id, store_code, store_name, province_code,
                            address_detail, hotline, opening_hours, store_status, created_at, updated_at
                        ) VALUES (?, ?, ?, ?, 'Toàn quốc', '[DEMO] Điểm bán thử nghiệm (không phải địa chỉ thật)', '0000000000', '08:00 - 18:00', 'active', ?, ?)
                    `).run(demoStoreId, demoOrgId, storeCode, storeName, now, now);
                } else {
                    demoStoreId = store.id;
                }

                db.prepare(`
                    INSERT OR IGNORE INTO seller_members(id, seller_org_id, user_id, store_id, member_role, status, created_at)
                    VALUES (?, ?, ?, ?, 'owner', 'active', ?)
                `).run(crypto.randomUUID(), demoOrgId, user.id, demoStoreId, now);

                insertUserRole.run(crypto.randomUUID(), user.id, roleMap.get('seller'), 'seller_organization', demoOrgId, now);
            } else {
                for (const roleCode of spec.roles) {
                    insertUserRole.run(crypto.randomUUID(), user.id, roleMap.get(roleCode), 'platform', null, now);
                }
            }

            db.prepare('UPDATE user_sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL').run(now, user.id);

            generatedCredentials.push({
                key: spec.key,
                email: spec.email,
                displayName: spec.displayName,
                password,
                mfaSecret: user.mfa_secret_encrypted || null,
                roles: spec.roles,
                statusNote,
                demoOrgId,
                demoStoreId
            });
        }
        db.exec('COMMIT');
    } catch (err) {
        db.exec('ROLLBACK');
        throw err;
    }

    // Verify 252 products and 25 local Dong Nai certified records remain untouched
    const productCount = db.prepare('SELECT COUNT(*) AS c FROM products').get().c;
    const certCount = db.prepare("SELECT COUNT(*) AS c FROM product_certifications WHERE verification_status = 'verified'").get().c;
    if (productCount !== 252 || certCount !== 25) {
        throw new Error(`Catalog integrity check failed in demo DB: products=${productCount}, verifiedCerts=${certCount}`);
    }

    // Save local credentials file (gitignored in .private-data/, chmod 600)
    const lines = [
        '# OCOP SALES — DEMO ACCOUNTS (LOCAL DEVELOPMENT ONLY — GITIGNORED)',
        `# Generated at: ${now}`,
        `# Demo Database: ${DEMO_DB_PATH}`,
        `# Production Backup: ${prodBackupPath}`,
        '# WARNING: Never commit this file or use these accounts in production.',
        ''
    ];
    for (const c of generatedCredentials) {
        lines.push(`[${c.key.toUpperCase()}] ${c.displayName}`);
        lines.push(`Username: ${c.key}`);
        lines.push(`Email:    ${c.email}`);
        lines.push(`Password: ${c.password}`);
        if (c.mfaSecret) lines.push(`MFASecret:${c.mfaSecret}`);
        lines.push(`Roles:    ${c.roles.join(', ')}`);
        if (c.demoOrgId) lines.push(`Demo Org: ${c.demoOrgId}`);
        if (c.demoStoreId) lines.push(`Store:    ${c.demoStoreId}`);
        lines.push('');
    }
    lines.push('# Rotate passwords or revoke sessions:');
    lines.push('#   - Re-run: node scripts/seed-demo-accounts.cjs (rotates all 3 passwords & revokes active sessions)');
    lines.push('#   - Delete demo DB completely: remove .private-data/commerce-demo.sqlite');
    fs.writeFileSync(CREDENTIALS_FILE, lines.join('\n'), { mode: 0o600 });

    console.log('=== OCOP SALES DEMO ACCOUNTS SEEDED (SHOWN ONCE) ===');
    console.log('Demo Database:', DEMO_DB_PATH);
    console.log('Prod Backup:  ', prodBackupPath);
    console.log('Credentials:  ', CREDENTIALS_FILE);
    console.log(`Catalog check: ${productCount} products, ${certCount} verified Dong Nai OCOP records`);
    console.log('');
    for (const c of generatedCredentials) {
        console.log(`[${c.key.toUpperCase()}] (${c.statusNote}) ${c.displayName}`);
        console.log(`  Email:    ${c.email}`);
        console.log(`  Password: ${c.password}`);
        console.log(`  Roles:    ${c.roles.join(', ')}`);
        if (c.demoOrgId) console.log(`  Demo Org: ${c.demoOrgId}`);
    }
} finally {
    platformDb.close();
}
