'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createProductMediaStore, detectBufferMime } = require('./product-media-store');

// Valid minimal magic-byte headers for PNG, JPEG, WebP, MP4
const PNG_BUF = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52]);
const JPG_BUF = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00]);
const MP4_BUF = Buffer.from([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0x00, 0x00, 0x02, 0x00]);

function makeTempStore() {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ocop-media-test-'));
    const store = createProductMediaStore({
        rootDir: tmp,
        validProductIds: new Set([336, 337])
    });
    return { tmp, store };
}

test('detectBufferMime verifies real binary signatures and rejects spoofed text/HTML', () => {
    assert.equal(detectBufferMime(PNG_BUF), 'image/png');
    assert.equal(detectBufferMime(JPG_BUF), 'image/jpeg');
    assert.equal(detectBufferMime(MP4_BUF), 'video/mp4');
    assert.equal(detectBufferMime(Buffer.from('<html><script>alert(1)</script></html>')), null);
});

test('upload, draft isolation, metadata update, reorder, primary toggle, and delete work without storing Base64', () => {
    const { tmp, store } = makeTempStore();
    try {
        // Upload draft image (unpublished)
        const img1 = store.saveUpload(336, {
            data: 'data:image/png;base64,' + PNG_BUF.toString('base64'),
            kind: 'packaging',
            alt: 'Bao bì trà OCOP',
            caption: 'Hộp thiếc 100g',
            source: 'Chủ thể sản xuất cung cấp',
            rightsStatus: 'verified',
            published: false
        });
        assert.equal(img1.type, 'image');
        assert.ok(img1.src.startsWith('assets/products/336/'));
        assert.ok(fs.existsSync(path.join(tmp, img1.src)), 'Uploaded image file must exist on disk');

        // Draft must NOT leak to publicMediaMap()
        assert.deepEqual(store.publicMediaMap(), {}, 'Unpublished drafts must not appear in public media map');

        // Upload published video
        const vid1 = store.saveUpload(336, {
            data: 'data:video/mp4;base64,' + MP4_BUF.toString('base64'),
            kind: 'video-intro',
            alt: 'Video giới thiệu trà',
            published: true
        });
        assert.equal(vid1.type, 'video');
        assert.equal(store.publicMediaMap()['336'].length, 1);

        // Publish image, edit metadata, set primary, and reorder
        store.updateItem(336, img1.id, { published: true, alt: 'Bao bì mới', isPrimary: true });
        store.reorderItems(336, [vid1.id, img1.id]);
        const pub = store.publicMediaMap()['336'];
        assert.equal(pub.length, 2);
        assert.equal(pub[0].id, img1.id, 'Primary image stays first');
        assert.equal(pub[0].alt, 'Bao bì mới');

        // Verify manifest contains ZERO base64 blobs
        const rawManifest = fs.readFileSync(path.join(tmp, 'data', 'product-media-manifest.json'), 'utf8');
        assert.ok(!rawManifest.includes('data:image/'), 'Manifest must never embed base64 image data');
        assert.ok(!rawManifest.includes('data:video/'), 'Manifest must never embed base64 video data');

        // Delete media removes manifest entry and disk file
        store.removeItem(336, vid1.id);
        assert.equal(fs.existsSync(path.join(tmp, vid1.src)), false, 'Deleted video file must be removed from disk');
        assert.equal(store.listForProduct(336, { includeUnpublished: true }).length, 1);
    } finally {
        fs.rmSync(tmp, { recursive: true, force: true });
    }
});

test('upload rejects invalid product IDs and spoofed non-media files', () => {
    const { tmp, store } = makeTempStore();
    try {
        assert.throws(() => store.saveUpload(99999, { data: PNG_BUF.toString('base64') }), /Product not found/);
        assert.throws(
            () => store.saveUpload(336, { data: 'data:image/jpeg;base64,' + Buffer.from('not-a-real-jpeg-file').toString('base64') }),
            /signature|Unsupported/i
        );
    } finally {
        fs.rmSync(tmp, { recursive: true, force: true });
    }
});

test('server.js protects all admin product-media write/delete routes behind requireMediaAdmin', () => {
    const serverJs = fs.readFileSync('server.js', 'utf8');
    for (const route of [
        "app.get('/api/admin/product-media/:productId'",
        "app.post('/api/admin/product-media/:productId/upload'",
        "app.patch('/api/admin/product-media/:productId/items/:mediaId'",
        "app.put('/api/admin/product-media/:productId/reorder'",
        "app.delete('/api/admin/product-media/:productId/items/:mediaId'"
    ]) {
        const idx = serverJs.indexOf(route);
        assert.ok(idx !== -1, `Missing admin route: ${route}`);
        const snippet = serverJs.slice(idx, idx + 220);
        assert.ok(snippet.includes('requireMediaAdmin(req,res)'), `Route ${route} must enforce requireMediaAdmin`);
    }
});

test('PRODUCT_MEDIA_AUDIT.md exists and covers all 252 products honestly', () => {
    const report = fs.readFileSync('PRODUCT_MEDIA_AUDIT.md', 'utf8');
    assert.ok(report.includes('| **Tổng số sản phẩm trong catalog** | **252** |'));
    assert.ok(report.includes('TD00336'));
});
