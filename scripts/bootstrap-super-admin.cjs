'use strict';

/**
 * Secure one-time Super Admin Bootstrap CLI.
 * Usage:
 *   OCOP_BOOTSTRAP_EMAIL=admin@ocop.vn OCOP_BOOTSTRAP_PASSWORD="StrongPassword123!" node scripts/bootstrap-super-admin.cjs
 */
const { createOcopPlatformDb } = require('../db/ocop-platform-db');

const email = process.env.OCOP_BOOTSTRAP_EMAIL || '';
const password = process.env.OCOP_BOOTSTRAP_PASSWORD || '';
const displayName = process.env.OCOP_BOOTSTRAP_NAME || 'Super Admin OCOP';

if (!email || !password) {
    console.error('Missing required env vars: OCOP_BOOTSTRAP_EMAIL and OCOP_BOOTSTRAP_PASSWORD (min 12 chars).');
    process.exit(1);
}

const platformDb = createOcopPlatformDb();
try {
    const res = platformDb.bootstrapSuperAdmin({ email, password, displayName });
    console.log('Super Admin bootstrapped successfully.');
    console.log('User ID:', res.userId);
    console.log('Email:', res.email);
    console.log('MFA Secret (save securely, shown once):', res.mfaSecret);
} catch (err) {
    console.error('Bootstrap failed:', err.message);
    process.exitCode = 1;
} finally {
    platformDb.close();
}
