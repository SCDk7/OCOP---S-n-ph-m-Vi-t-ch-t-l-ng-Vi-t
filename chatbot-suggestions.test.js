'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
    BASE_SUGGESTIONS,
    buildContextualSuggestions,
    createController
} = require('./chatbot-suggestions');

test('BASE_SUGGESTIONS covers all 10 required customer suggestion categories', () => {
    const ids = BASE_SUGGESTIONS.map(item => item.id);
    for (const required of [
        'find-product',
        'by-province',
        'by-stars',
        'gift-ideas',
        'by-budget',
        'find-store',
        'verify-ocop',
        'order-shipping',
        'track-order',
        'complaint-return'
    ]) {
        assert.ok(ids.includes(required), `Missing required suggestion: ${required}`);
    }
    // Order tracking must only fill the input (never auto-send personal/order data)
    const track = BASE_SUGGESTIONS.find(item => item.id === 'track-order');
    assert.equal(track.mode, 'fill');
});

test('buildContextualSuggestions prioritizes real product and province context without duplicates', () => {
    const list = buildContextualSuggestions({
        viewingProduct: { id: 101, name: 'Trà khổ qua rừng Hiệp Vân', region: 'Đồng Nai' },
        selectedProvince: 'Đồng Nai',
        hasPlacedOrder: true,
        lastTopic: 'gift-ideas'
    });
    const ids = list.map(i => i.id);
    assert.equal(new Set(ids).size, ids.length, 'Suggestion IDs must be unique');
    assert.equal(ids[0], 'ctx-product-info');
    assert.equal(ids[1], 'ctx-product-verify');
    assert.ok(ids.includes('ctx-province-products'));
    assert.ok(ids.includes('gift-300k'));
});

test('createController blocks rapid duplicate clicks and respects busy/pending state', () => {
    let pending = false;
    const ctrl = createController({ isPending: () => pending, cooldownMs: 800 });

    assert.equal(ctrl.canTrigger('gift-ideas', 1000), true);
    ctrl.markTriggered('gift-ideas', 1000);
    assert.equal(ctrl.canTrigger('gift-ideas', 1200), false, 'Rapid double-click must be blocked');
    assert.equal(ctrl.canTrigger('gift-ideas', 1900), true, 'Allowed after cooldown');

    pending = true;
    assert.equal(ctrl.canTrigger('by-stars', 2000), false, 'Blocked while AI request is pending');
    pending = false;
    ctrl.setBusy(true);
    assert.equal(ctrl.canTrigger('by-stars', 2000), false, 'Blocked while busy');
});

test('both storefront pages synchronize unified AI avatar, pending-state bridge, skeleton hidden rule, and horizontal suggestion scrollbar', () => {
    const fs = require('node:fs');
    const css = fs.readFileSync('skytech-complete.css', 'utf8');
    assert.ok(css.includes('.catalog-skeleton-grid[hidden]'), 'Skeleton grid must explicitly hide when [hidden] is set');
    assert.ok(css.includes('.chat-suggestions-bar.has-more-right'), 'Horizontal suggestions bar must style right-edge fade indicator');
    assert.ok(css.includes('.ocop-chat-avatar--header') && css.includes('.ocop-chat-avatar--message'), 'Unified OCOP AI avatar classes must be styled');

    for (const page of ['index.html', 'index_2.html']) {
        const html = fs.readFileSync(page, 'utf8');
        assert.ok(!html.includes('chat-avatar.jpg'), `${page} must not reference legacy chat-avatar.jpg`);
        assert.ok(html.includes('assets/ocop-ai-avatar.svg'), `${page} must use unified assets/ocop-ai-avatar.svg`);
        assert.ok(html.includes('window.getAIRequestPending'), `${page} must expose safe pending-state getter`);
        assert.ok(html.includes('chat-suggestions-track-wrap'), `${page} must wrap suggestion track for edge fade`);
        assert.ok(!html.includes('.quick-replies-carousel { scrollbar-width: none'), `${page} must not hide suggestion bar scrollbar`);
        // Nationwide Vietnam navigation & copy verification
        for (const item of [
            'Trang chủ — OCOP Việt Nam',
            'Khám phá sản phẩm OCOP toàn quốc',
            'Bản đồ OCOP Việt Nam',
            'Khám phá đặc sản theo tỉnh/thành',
            'Hệ thống cửa hàng và điểm bán',
            'Sản phẩm OCOP theo hạng sao',
            'Kiểm chứng chứng nhận OCOP',
            'Giới thiệu nền tảng',
            'Hỗ trợ khách hàng',
            'Liên hệ và hợp tác toàn quốc'
        ]) {
            assert.ok(html.includes(item), `${page} must include nationwide menu item: ${item}`);
        }
        assert.ok(html.includes('TRỢ LÝ AI OCOP VIỆT NAM'), `${page} must use nationwide AI assistant title`);
        assert.ok(!html.includes('Hỏi về đặc sản hoặc điểm bán Đồng Nai...'), `${page} must not default chat placeholder to Dong Nai`);
    }
});
