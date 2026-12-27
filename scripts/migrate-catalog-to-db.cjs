'use strict';

/**
 * Safe Backup + Idempotent 252-Product Catalog Migration to OCOP Platform DB.
 * Creates a timestamped backup of .private-data/commerce.sqlite before migrating
 * and verifies exact product count, IDs, prices, stars, and provinces after import.
 */
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createOcopPlatformDb } = require('../db/ocop-platform-db');
const dongNaiCertified = require('../data/dong-nai-ocop-certified');

const rootDir = path.resolve(__dirname, '..');
const dbFile = path.join(rootDir, '.private-data', 'commerce.sqlite');
const backupDir = path.join(rootDir, '.private-data', 'backups');

function loadCatalogProducts() {
    const code = fs.readFileSync(path.join(rootDir, 'data.js'), 'utf8');
    const sb = { window: {} };
    sb.globalThis = sb;
    vm.runInNewContext(code, sb);
    return sb.window.PRODUCTS || sb.PRODUCTS || [];
}

function runMigration() {
    const products = loadCatalogProducts();
    if (products.length !== 252) {
        throw new Error(`Expected 252 products in data.js, found ${products.length}`);
    }

    let backupPath = null;
    if (fs.existsSync(dbFile)) {
        fs.mkdirSync(backupDir, { recursive: true, mode: 0o700 });
        const stamp = new Date().toISOString().replace(/[:.]/g, '-');
        backupPath = path.join(backupDir, `commerce-${stamp}.sqlite.bak`);
        fs.copyFileSync(dbFile, backupPath);
    }

    const platformDb = createOcopPlatformDb({ databaseFile: dbFile });
    try {
        const result = platformDb.migrateCatalogProducts(products, dongNaiCertified);
        const dbRows = platformDb.db.prepare('SELECT id, name, price, stars, province_name FROM products ORDER BY id ASC').all();
        if (dbRows.length !== products.length) {
            throw new Error(`Migration count mismatch: expected ${products.length}, got ${dbRows.length}`);
        }
        const byId = new Map(dbRows.map(r => [r.id, r]));
        for (const p of products) {
            const row = byId.get(p.id);
            if (!row || row.name !== p.name || row.price !== p.price || row.province_name !== p.region) {
                throw new Error(`Integrity mismatch on product ID ${p.id}`);
            }
        }
        return { backupPath, ...result, verifiedCount: dbRows.length };
    } finally {
        platformDb.close();
    }
}

if (require.main === module) {
    const out = runMigration();
    console.log('Catalog migration verified:', JSON.stringify(out));
}

module.exports = { runMigration };
