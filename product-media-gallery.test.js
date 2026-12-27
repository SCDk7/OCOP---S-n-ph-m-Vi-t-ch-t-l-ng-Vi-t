'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const gallery = require('./product-media-gallery');

function createMockDom() {
    class MockElement {
        constructor(tag) {
            this.tagName = String(tag || 'div').toUpperCase();
            this.children = [];
            this.parentNode = null;
            this.attributes = new Map();
            this.dataset = {};
            this.listeners = new Map();
            this.classSet = new Set();
            this.hidden = false;
            this.textContent = '';
            this._innerHTML = '';
            this.src = '';
            this.alt = '';
            this.poster = '';
            this.controls = false;
            this.playsInline = false;
            this.preload = '';
            this.autoplay = false;
            this.scrollLeft = 0;
            this.scrollWidth = 500;
            this.clientWidth = 240;
            this._paused = 0;
            this._loaded = 0;
            this.classList = {
                add: (...cls) => cls.forEach(c => c && this.classSet.add(c)),
                remove: (...cls) => cls.forEach(c => this.classSet.delete(c)),
                contains: c => this.classSet.has(c),
                toggle: (c, force) => {
                    const next = typeof force === 'boolean' ? force : !this.classSet.has(c);
                    if (next) this.classSet.add(c); else this.classSet.delete(c);
                    return next;
                }
            };
        }
        get className() { return [...this.classSet].join(' '); }
        set className(val) { this.classSet = new Set(String(val || '').split(/\s+/).filter(Boolean)); }
        get innerHTML() { return this._innerHTML; }
        set innerHTML(val) { this._innerHTML = String(val || ''); this.children = []; }
        appendChild(child) {
            child.parentNode = this;
            this.children.push(child);
            return child;
        }
        replaceChildren(...nodes) {
            this.children = [];
            nodes.forEach(n => this.appendChild(n));
        }
        remove() {
            if (!this.parentNode) return;
            this.parentNode.children = this.parentNode.children.filter(c => c !== this);
            this.parentNode = null;
        }
        setAttribute(k, v) { this.attributes.set(k, String(v)); }
        getAttribute(k) { return this.attributes.get(k) ?? null; }
        removeAttribute(k) { this.attributes.delete(k); if (k === 'src') this.src = ''; }
        addEventListener(type, fn) {
            if (!this.listeners.has(type)) this.listeners.set(type, []);
            this.listeners.get(type).push(fn);
        }
        removeEventListener(type, fn) {
            if (!this.listeners.has(type)) return;
            this.listeners.set(type, this.listeners.get(type).filter(f => f !== fn));
        }
        dispatch(type, event = {}) {
            const list = this.listeners.get(type) || [];
            event.target = event.target || this;
            event.preventDefault = event.preventDefault || (() => {});
            event.stopPropagation = event.stopPropagation || (() => {});
            list.forEach(fn => fn(event));
        }
        scrollBy({ left = 0 } = {}) { this.scrollLeft = Math.max(0, this.scrollLeft + left); }
        scrollIntoView() {}
        pause() { this._paused++; }
        load() { this._loaded++; }
        matches(sel) {
            if (sel === 'video') return this.tagName === 'VIDEO';
            if (sel === 'source') return this.tagName === 'SOURCE';
            if (sel === 'iframe[data-ocop-video-embed]') return this.tagName === 'IFRAME' && this.dataset.ocopVideoEmbed === '1';
            if (sel.startsWith('.')) return sel.slice(1).split('.').every(c => this.classSet.has(c));
            return this.tagName === sel.toUpperCase();
        }
        querySelectorAll(sel) {
            const out = [];
            const walk = node => {
                for (const c of node.children) {
                    if (c.matches(sel)) out.push(c);
                    walk(c);
                }
            };
            walk(this);
            return out;
        }
        querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    }

    const body = new MockElement('body');
    const docListeners = new Map();
    const document = {
        body,
        activeElement: body,
        createElement: tag => new MockElement(tag),
        addEventListener(type, fn) {
            if (!docListeners.has(type)) docListeners.set(type, []);
            docListeners.get(type).push(fn);
        },
        removeEventListener(type, fn) {
            if (!docListeners.has(type)) return;
            docListeners.set(type, docListeners.get(type).filter(f => f !== fn));
        },
        dispatch(type, event = {}) {
            (docListeners.get(type) || []).forEach(fn => fn(event));
        }
    };
    const windowObj = {
        addEventListener() {},
        removeEventListener() {},
        requestAnimationFrame: fn => fn()
    };
    const sandbox = { document, window: windowObj, globalThis: null, requestAnimationFrame: fn => fn() };
    sandbox.globalThis = sandbox;
    vm.runInNewContext(fs.readFileSync('product-media-gallery.js', 'utf8'), sandbox);
    return { MockElement, document, body, api: sandbox.OcopProductGallery };
}

test('1. Single-image product hides arrows and thumbnail strip without fake thumbnails', () => {
    const { MockElement, api } = createMockDom();
    const root = new MockElement('div');
    api.mount(root, { id: 1, name: 'Trà Shan Tuyết', img: 'images/catalog/web-latest-1.jpg' }, { badgeText: 'OCOP 5 SAO' });
    assert.equal(root.querySelector('.ocop-gallery-nav.is-prev').hidden, true);
    assert.equal(root.querySelector('.ocop-gallery-nav.is-next').hidden, true);
    assert.equal(root.querySelector('.ocop-gallery-thumbs-row').hidden, true);
    assert.equal(root.querySelectorAll('.ocop-gallery-thumb').length, 0);
    assert.equal(root.querySelector('.ocop-gallery-main-img').src, 'images/catalog/web-latest-1.jpg');
    api.destroy();
});

test('2-8. Multi-image + video gallery supports thumbnails, VIDEO badge, arrows, swipe, zoom lightbox, and lazy video cleanup', () => {
    const { MockElement, body, api } = createMockDom();
    const root = new MockElement('div');
    const product = {
        id: 336,
        name: 'Trà Phúc / Trà Lộc / Trà Thọ',
        img: 'images/p-main.jpg',
        media: [
            { type: 'image', src: 'images/p-pack.jpg', alt: 'Bao bì' },
            { type: 'image', src: 'images/p-detail.jpg', alt: 'Chi tiết' },
            { type: 'video', src: 'videos/intro.mp4', poster: 'images/p-poster.jpg', caption: 'Video giới thiệu' }
        ]
    };

    api.mount(root, product, { badgeText: 'OCOP 5 SAO' });

    // Counter & thumbnails
    assert.equal(root.querySelector('.ocop-gallery-counter').textContent, '1 / 4');
    const thumbs = root.querySelectorAll('.ocop-gallery-thumb');
    assert.equal(thumbs.length, 4);
    assert.equal(thumbs[3].querySelector('.ocop-gallery-thumb-video-tag').textContent, 'VIDEO');
    assert.ok(thumbs[3].querySelector('.ocop-gallery-thumb-play'));

    // 4. Switch by thumbnail
    thumbs[1].dispatch('click');
    assert.equal(root.querySelector('.ocop-gallery-counter').textContent, '2 / 4');
    assert.equal(root.querySelector('.ocop-gallery-main-img').src, 'images/p-pack.jpg');

    // 5. Switch by next arrow
    root.querySelector('.ocop-gallery-nav.is-next').dispatch('click');
    assert.equal(root.querySelector('.ocop-gallery-counter').textContent, '3 / 4');
    assert.equal(root.querySelector('.ocop-gallery-main-img').src, 'images/p-detail.jpg');

    // 7. Lightbox zoom open & toggle & close
    root.querySelector('.ocop-gallery-zoom-btn').dispatch('click');
    const lightbox = body.querySelector('.ocop-gallery-lightbox');
    assert.ok(lightbox, 'Lightbox must open on zoom button click');
    const lbImg = lightbox.querySelector('.ocop-lightbox-img');
    lbImg.dispatch('click');
    assert.equal(lbImg.classList.contains('is-zoomed'), true, 'Clicking lightbox image must toggle zoom');
    lightbox.querySelector('.ocop-lightbox-close').dispatch('click');
    assert.equal(body.querySelector('.ocop-gallery-lightbox'), null, 'Closing lightbox removes overlay');

    // 6. Mobile touch swipe left advances to slide 4 (video)
    const stage = root.querySelector('.ocop-gallery-stage');
    stage.dispatch('touchstart', { touches: [{ clientX: 220, clientY: 100 }] });
    stage.dispatch('touchend', { changedTouches: [{ clientX: 120, clientY: 105 }] });
    assert.equal(root.querySelector('.ocop-gallery-counter').textContent, '4 / 4');

    // 8. Video slide has controls, no autoplay audio, lazy preload="none", and stops on slide change
    const videoEl = root.querySelector('video');
    assert.ok(videoEl, 'Video slide must render native HTML5 video');
    assert.equal(videoEl.controls, true);
    assert.equal(videoEl.autoplay, false);
    assert.equal(videoEl.preload, 'none');

    // Switching back to image 1 stops & releases video resources
    thumbs[0].dispatch('click');
    assert.equal(videoEl._paused, 1, 'Video must pause when switching slides');
    assert.equal(videoEl._loaded, 1, 'Video resources must release via load()');
    assert.equal(root.querySelector('.ocop-gallery-counter').textContent, '1 / 4');

    // 9. Broken image fallback
    const mainImg = root.querySelector('.ocop-gallery-main-img');
    mainImg.onerror();
    assert.equal(mainImg.src, 'assets/ocop-logo.svg', 'Broken image must fall back cleanly');

    // 10. Switching to another product replaces media completely (never retains old media)
    api.mount(root, { id: 999, name: 'Mật ong rừng', image: 'images/honey.jpg' });
    assert.equal(root.querySelectorAll('.ocop-gallery-thumb').length, 0);
    assert.equal(root.querySelector('.ocop-gallery-main-img').src, 'images/honey.jpg');

    // 11. Closing modal calls destroy() and cleans up
    api.destroy();
});

test('12-13. Both index.html and index_2.html integrate gallery, destroy on close, and keep all 4 purchase/cart buttons intact', () => {
    for (const page of ['index.html', 'index_2.html']) {
        const html = fs.readFileSync(page, 'utf8');
        assert.ok(html.includes('product-media-gallery.js'), `${page} must load product-media-gallery.js`);
        assert.ok(html.includes('id="quickview-media-gallery"'), `${page} must render #quickview-media-gallery in QuickView`);
        assert.ok(html.includes('window.OcopProductGallery.mount('), `${page} must mount gallery on openQuickView`);
        assert.ok(html.includes('window.OcopProductGallery?.destroy?.()'), `${page} must destroy gallery and stop video on closeQuickView`);
        assert.ok(html.includes('openStoreLocator(${p.id})'));
        assert.ok(html.includes('openOnlineOrderModal(${p.id})'));
        assert.ok(html.includes('consultProductWithAI(${p.id})'));
        assert.ok(html.includes('addToCart(${p.id})'));
    }
});

test('normalizeProductMedia supports both .img and .image fields without duplicates and keeps safe embed autoplay=0', () => {
    const items = gallery.normalizeProductMedia({
        id: 10,
        name: 'Gốm Bát Tràng',
        img: 'images/a.jpg',
        image: 'images/a.jpg',
        videos: ['https://youtu.be/dQw4w9WgXcQ']
    });
    assert.equal(items.length, 2);
    assert.equal(items[0].type, 'image');
    assert.equal(items[1].type, 'video');
    assert.ok(gallery.toSafeEmbedUrl(items[1].src).includes('autoplay=0'));
});
