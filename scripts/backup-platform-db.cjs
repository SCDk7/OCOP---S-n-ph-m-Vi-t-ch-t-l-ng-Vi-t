'use strict';

/**
 * Online hot backup for OCOP Platform SQLite database using VACUUM INTO.
 * Safe while server is running in WAL mode; verifies integrity_check on output.
 * Usage: node scripts/backup-platform-db.cjs
 */
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const dataDir = process.env.PRIVATE_DATA_DIR || path.join(__dirname, '..', '.private-data');
const dbFile = path.resolve(dataDir, 'commerce.sqlite');
const backupDir = path.resolve(dataDir, 'backups');

if (!fs.existsSync(dbFile)) {
    console.error('Database file not found:', dbFile);
    process.exit(1);
}

fs.mkdirSync(backupDir, { recursive: true, mode: 0o700 });
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const outFile = path.join(backupDir, `commerce-hot-${stamp}.sqlite.bak`);

const db = new DatabaseSync(dbFile, { timeout: 5000 });
try {
    db.exec('PRAGMA busy_timeout = 5000;');
    db.exec(`VACUUM INTO '${outFile.replace(/\\/g, '/').replace(/'/g, "''")}'`);
} finally {
    db.close();
}

const verify = new DatabaseSync(outFile, { readOnly: true });
try {
    const check = verify.prepare('PRAGMA integrity_check').get();
    const products = verify.prepare('SELECT COUNT(*) AS c FROM products').get().c;
    const certs = verify.prepare("SELECT COUNT(*) AS c FROM product_certifications WHERE verification_status='verified'").get().c;
    if (check.integrity_check !== 'ok') {
        throw new Error('Backup integrity check failed: ' + check.integrity_check);
    }
    console.log(JSON.stringify({ backupFile: outFile, integrity: check.integrity_check, products, verifiedCerts: certs }, null, 2));
} finally {
    verify.close();
}
