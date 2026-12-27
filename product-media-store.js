'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ALLOWED_IMAGE_MIMES = new Map([
    ['image/webp', '.webp'],
    ['image/jpeg', '.jpg'],
    ['image/jpg', '.jpg'],
    ['image/png', '.png']
]);

const ALLOWED_VIDEO_MIMES = new Map([
    ['video/mp4', '.mp4'],
    ['video/webm', '.webm']
]);

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;  // 5 MB
const MAX_VIDEO_BYTES = 25 * 1024 * 1024; // 25 MB

const ALLOWED_KINDS = new Set([
    'product', 'packaging', 'ingredients', 'process', 'origin',
    'video-intro', 'video-process', 'video-packing', 'video-review', 'video'
]);

function detectBufferMime(buffer) {
    if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;
    // JPEG: FF D8 FF
    if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) return 'image/png';
    // WebP: RIFF....WEBP
    if (buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
    // WebM/Matroska: 1A 45 DF A3
    if (buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3) return 'video/webm';
    // MP4/ISO BMFF: ....ftyp
    if (buffer.subarray(4, 8).toString('ascii') === 'ftyp') return 'video/mp4';
    return null;
}

function sanitizeText(value, maxLen = 240) {
    return String(value == null ? '' : value).replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function createProductMediaStore(options = {}) {
    const rootDir = path.resolve(options.rootDir || __dirname);
    const assetsRoot = path.resolve(options.assetsRoot || path.join(rootDir, 'assets', 'products'));
    const manifestPath = path.resolve(options.manifestPath || path.join(rootDir, 'data', 'product-media-manifest.json'));
    const validProductIds = options.validProductIds instanceof Set ? options.validProductIds : null;

    function assertValidProductId(productId) {
        const id = Number(productId);
        if (!Number.isInteger(id) || id <= 0) {
            const err = new Error('Invalid productId');
            err.status = 400;
            throw err;
        }
        if (validProductIds && !validProductIds.has(id)) {
            const err = new Error('Product not found in catalog');
            err.status = 404;
            throw err;
        }
        return id;
    }

    function readManifest() {
        try {
            if (!fs.existsSync(manifestPath)) return { version: 1, updatedAt: null, products: {} };
            const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
            if (!parsed || typeof parsed !== 'object' || typeof parsed.products !== 'object') {
                return { version: 1, updatedAt: null, products: {} };
            }
            return parsed;
        } catch {
            return { version: 1, updatedAt: null, products: {} };
        }
    }

    function writeManifest(manifest) {
        fs.mkdirSync(path.dirname(manifestPath), { recursive: true });
        manifest.updatedAt = new Date().toISOString();
        const tmp = manifestPath + '.tmp';
        fs.writeFileSync(tmp, JSON.stringify(manifest, null, 2), 'utf8');
        fs.renameSync(tmp, manifestPath);
    }

    function listForProduct(productId, { includeUnpublished = false } = {}) {
        const id = assertValidProductId(productId);
        const manifest = readManifest();
        const items = Array.isArray(manifest.products[String(id)]) ? manifest.products[String(id)] : [];
        const filtered = includeUnpublished ? items : items.filter(item => item && item.published === true);
        return filtered
            .slice()
            .sort((a, b) => (b.isPrimary ? 1 : 0) - (a.isPrimary ? 1 : 0) || (a.order ?? 0) - (b.order ?? 0));
    }

    function publicMediaMap() {
        const manifest = readManifest();
        const result = {};
        for (const [id, items] of Object.entries(manifest.products || {})) {
            if (!Array.isArray(items)) continue;
            const published = items
                .filter(item => item && item.published === true && item.src)
                .sort((a, b) => (b.isPrimary ? 1 : 0) - (a.isPrimary ? 1 : 0) || (a.order ?? 0) - (b.order ?? 0))
                .map(item => ({
                    id: item.id,
                    type: item.type,
                    src: item.src,
                    poster: item.poster || '',
                    alt: item.alt || '',
                    caption: item.caption || '',
                    kind: item.kind || (item.type === 'video' ? 'video-intro' : 'product'),
                    mimeType: item.mimeType || '',
                    isPrimary: Boolean(item.isPrimary)
                }));
            if (published.length) result[id] = published;
        }
        return result;
    }

    function decodeBase64Payload(dataUrlOrBase64) {
        const raw = String(dataUrlOrBase64 || '').trim();
        const match = raw.match(/^data:([^;]+);base64,(.+)$/i);
        const declaredMime = match ? match[1].toLowerCase().trim() : '';
        const base64 = match ? match[2] : raw;
        if (!base64 || base64.length > 40 * 1024 * 1024) {
            const err = new Error('Missing or oversized media payload');
            err.status = 400;
            throw err;
        }
        return { declaredMime, buffer: Buffer.from(base64, 'base64') };
    }

    function saveUpload(productId, payload = {}) {
        const id = assertValidProductId(productId);
        const { declaredMime, buffer } = decodeBase64Payload(payload.data || payload.base64);
        const detectedMime = detectBufferMime(buffer);
        const mime = detectedMime || declaredMime;

        const isImage = ALLOWED_IMAGE_MIMES.has(mime);
        const isVideo = ALLOWED_VIDEO_MIMES.has(mime);
        if (!isImage && !isVideo) {
            const err = new Error('Unsupported media format. Allowed: WebP, JPEG, PNG, MP4, WebM.');
            err.status = 400;
            throw err;
        }
        if (!detectedMime) {
            const err = new Error('File content signature does not match an allowed image or video format.');
            err.status = 400;
            throw err;
        }
        if (isImage && buffer.length > MAX_IMAGE_BYTES) {
            const err = new Error('Image exceeds 5 MB limit.');
            err.status = 413;
            throw err;
        }
        if (isVideo && buffer.length > MAX_VIDEO_BYTES) {
            const err = new Error('Video exceeds 25 MB limit.');
            err.status = 413;
            throw err;
        }

        const ext = isImage ? ALLOWED_IMAGE_MIMES.get(mime) : ALLOWED_VIDEO_MIMES.get(mime);
        const productDir = path.join(assetsRoot, String(id));
        if (!productDir.startsWith(assetsRoot + path.sep)) {
            const err = new Error('Invalid storage path');
            err.status = 400;
            throw err;
        }
        fs.mkdirSync(productDir, { recursive: true });

        const mediaId = 'm_' + crypto.randomBytes(6).toString('hex');
        const kind = ALLOWED_KINDS.has(payload.kind) ? payload.kind : (isVideo ? 'video-intro' : 'product');
        const filename = `${kind}-${mediaId}${ext}`;
        const absPath = path.join(productDir, filename);
        fs.writeFileSync(absPath, buffer);
        const relPath = path.relative(rootDir, absPath).split(path.sep).join('/');

        // Optional video poster image upload
        let posterRelPath = sanitizeText(payload.poster || '', 300);
        if (isVideo && payload.posterData) {
            const decodedPoster = decodeBase64Payload(payload.posterData);
            const posterMime = detectBufferMime(decodedPoster.buffer);
            if (posterMime && ALLOWED_IMAGE_MIMES.has(posterMime) && decodedPoster.buffer.length <= MAX_IMAGE_BYTES) {
                const posterExt = ALLOWED_IMAGE_MIMES.get(posterMime);
                const posterAbs = path.join(productDir, `poster-${mediaId}${posterExt}`);
                fs.writeFileSync(posterAbs, decodedPoster.buffer);
                posterRelPath = path.relative(rootDir, posterAbs).split(path.sep).join('/');
            }
        }

        const manifest = readManifest();
        const key = String(id);
        const list = Array.isArray(manifest.products[key]) ? manifest.products[key] : [];
        const isPrimary = Boolean(payload.isPrimary) && isImage;
        if (isPrimary) {
            list.forEach(item => { item.isPrimary = false; });
        }

        const entry = {
            id: mediaId,
            productId: id,
            type: isVideo ? 'video' : 'image',
            src: relPath,
            poster: posterRelPath,
            alt: sanitizeText(payload.alt || '', 220),
            caption: sanitizeText(payload.caption || '', 260),
            kind,
            source: sanitizeText(payload.source || 'Cửa hàng / Chủ thể sản xuất cung cấp', 180),
            rightsStatus: payload.rightsStatus === 'verified' ? 'verified' : 'pending_review',
            published: Boolean(payload.published),
            isPrimary,
            order: list.length,
            mimeType: mime,
            sizeBytes: buffer.length,
            createdAt: new Date().toISOString()
        };

        list.push(entry);
        manifest.products[key] = list;
        writeManifest(manifest);
        return entry;
    }

    function updateItem(productId, mediaId, patch = {}) {
        const id = assertValidProductId(productId);
        const manifest = readManifest();
        const list = Array.isArray(manifest.products[String(id)]) ? manifest.products[String(id)] : [];
        const target = list.find(item => item.id === mediaId);
        if (!target) {
            const err = new Error('Media item not found');
            err.status = 404;
            throw err;
        }
        if ('alt' in patch) target.alt = sanitizeText(patch.alt, 220);
        if ('caption' in patch) target.caption = sanitizeText(patch.caption, 260);
        if ('kind' in patch && ALLOWED_KINDS.has(patch.kind)) target.kind = patch.kind;
        if ('source' in patch) target.source = sanitizeText(patch.source, 180);
        if ('rightsStatus' in patch && ['verified', 'pending_review'].includes(patch.rightsStatus)) {
            target.rightsStatus = patch.rightsStatus;
        }
        if ('published' in patch) target.published = Boolean(patch.published);
        if ('isPrimary' in patch && target.type === 'image') {
            if (patch.isPrimary) {
                list.forEach(item => { item.isPrimary = item.id === target.id; });
            } else {
                target.isPrimary = false;
            }
        }
        writeManifest(manifest);
        return target;
    }

    function reorderItems(productId, orderedIds = []) {
        const id = assertValidProductId(productId);
        if (!Array.isArray(orderedIds)) {
            const err = new Error('orderedIds must be an array');
            err.status = 400;
            throw err;
        }
        const manifest = readManifest();
        const list = Array.isArray(manifest.products[String(id)]) ? manifest.products[String(id)] : [];
        const rank = new Map(orderedIds.map((mId, idx) => [String(mId), idx]));
        list.sort((a, b) => {
            const ra = rank.has(a.id) ? rank.get(a.id) : 99999;
            const rb = rank.has(b.id) ? rank.get(b.id) : 99999;
            return ra - rb;
        });
        list.forEach((item, idx) => { item.order = idx; });
        manifest.products[String(id)] = list;
        writeManifest(manifest);
        return list;
    }

    function removeItem(productId, mediaId) {
        const id = assertValidProductId(productId);
        const manifest = readManifest();
        const key = String(id);
        const list = Array.isArray(manifest.products[key]) ? manifest.products[key] : [];
        const idx = list.findIndex(item => item.id === mediaId);
        if (idx === -1) {
            const err = new Error('Media item not found');
            err.status = 404;
            throw err;
        }
        const [removed] = list.splice(idx, 1);
        list.forEach((item, i) => { item.order = i; });
        if (list.length) manifest.products[key] = list;
        else delete manifest.products[key];
        writeManifest(manifest);

        // Safely delete local uploaded file(s) inside assets/products/{productId}/
        for (const rel of [removed.src, removed.poster]) {
            if (!rel) continue;
            const abs = path.resolve(rootDir, rel);
            if (abs.startsWith(assetsRoot + path.sep) && fs.existsSync(abs)) {
                try { fs.unlinkSync(abs); } catch (_) {}
            }
        }
        return removed;
    }

    return {
        MAX_IMAGE_BYTES,
        MAX_VIDEO_BYTES,
        detectBufferMime,
        readManifest,
        listForProduct,
        publicMediaMap,
        saveUpload,
        updateItem,
        reorderItems,
        removeItem
    };
}

module.exports = {
    createProductMediaStore,
    detectBufferMime,
    MAX_IMAGE_BYTES,
    MAX_VIDEO_BYTES
};
