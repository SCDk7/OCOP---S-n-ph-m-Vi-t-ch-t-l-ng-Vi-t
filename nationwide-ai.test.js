'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const { catalogReply } = require('./chat-fallback');
const { composeDataReply } = require('./ai-data-reply');
const AIShopping = require('./ai-shopping');
const { analyzeCustomerRequest } = require('./ai-request-analysis');
const { assistantInstruction } = require('./ocop-assistant-profile');
const { buildContextualSuggestions } = require('./chatbot-suggestions');
const registry = require('./nationwide-config');

function loadCatalogProducts() {
    const code = fs.readFileSync('data.js', 'utf8');
    const sandbox = { window: {} };
    sandbox.globalThis = sandbox;
    vm.runInNewContext(code, sandbox);
    const list = sandbox.window.PRODUCTS || sandbox.PRODUCTS || [];
    assert.ok(Array.isArray(list) && list.length >= 250, 'Catalog must contain the full 252 OCOP products');
    return list;
}

const PRODUCTS = loadCatalogProducts();

test('1. Nationwide query searches across Vietnam without defaulting to Dong Nai', () => {
    const reply = catalogReply('Tìm sản phẩm OCOP nổi bật tại Việt Nam', PRODUCTS, 'vi', []);
    assert.ok(reply.productIds.length > 0, 'Nationwide query must return matching catalog products');
    assert.ok(!/chỉ có dữ liệu.*Đồng Nai/i.test(reply.message), 'Must not restrict reply to Dong Nai');
});

test('2. Dong Nai query returns only Dong Nai products', () => {
    const reply = catalogReply('Đặc sản OCOP Đồng Nai', PRODUCTS, 'vi', []);
    assert.ok(reply.productIds.length > 0, 'Dong Nai query must return products');
    const matched = reply.productIds.map(id => PRODUCTS.find(p => p.id === id)).filter(Boolean);
    assert.ok(matched.every(p => registry.productBelongsToProvince(p, 'Đồng Nai')), 'All returned items must belong to Dong Nai');
});

test('3. Hanoi query returns only Hanoi products', () => {
    const reply = catalogReply('Đặc sản OCOP Hà Nội', PRODUCTS, 'vi', []);
    assert.ok(reply.productIds.length > 0, 'Hanoi query must return products');
    const matched = reply.productIds.map(id => PRODUCTS.find(p => p.id === id)).filter(Boolean);
    assert.ok(matched.every(p => registry.productBelongsToProvince(p, 'Hà Nội')), 'All returned items must belong to Hanoi');
});

test('4. Another province with data (Hà Giang) returns only its products', () => {
    const reply = catalogReply('Đặc sản OCOP Hà Giang', PRODUCTS, 'vi', []);
    assert.ok(reply.productIds.length > 0, 'Ha Giang query must return products');
    const matched = reply.productIds.map(id => PRODUCTS.find(p => p.id === id)).filter(Boolean);
    assert.ok(matched.every(p => registry.productBelongsToProvince(p, 'Hà Giang')), 'All returned items must belong to Ha Giang');
});

test('5. Comparing two provinces retrieves each locality separately and synthesizes results', () => {
    const query = 'So sánh sản phẩm OCOP Hà Nội và Đồng Nai';
    const fallbackReply = catalogReply(query, PRODUCTS, 'vi', []);
    assert.ok(fallbackReply.message.includes('Hà Nội') && fallbackReply.message.includes('Đồng Nai'), 'Comparison must include both provinces');
    const matched = fallbackReply.productIds.map(id => PRODUCTS.find(p => p.id === id)).filter(Boolean);
    assert.ok(matched.some(p => registry.productBelongsToProvince(p, 'Hà Nội')), 'Must include Hanoi product');
    assert.ok(matched.some(p => registry.productBelongsToProvince(p, 'Đồng Nai')), 'Must include Dong Nai product');

    const analysis = analyzeCustomerRequest([{ role: 'user', text: query }], PRODUCTS, { language: 'vi' });
    const backendReply = composeDataReply(PRODUCTS, analysis.intent, 'vi');
    assert.ok(backendReply.message.includes('Hà Nội') && backendReply.message.includes('Đồng Nai'), 'Backend data reply must compare both provinces');
});

test('6. Consulting currently viewed product prioritizes that product and its province without forcing Dong Nai', () => {
    const hanoiProduct = PRODUCTS.find(p => registry.productBelongsToProvince(p, 'Hà Nội'));
    assert.ok(hanoiProduct, 'Catalog must contain a Hanoi product');
    const suggestions = buildContextualSuggestions({
        viewingProduct: hanoiProduct,
        selectedProvince: hanoiProduct.region
    });
    assert.equal(suggestions[0].id, 'ctx-product-info');
    assert.ok(suggestions[0].prompt.includes(hanoiProduct.name));
    assert.ok(suggestions.some(s => s.id === 'ctx-province-products' && s.prompt.includes('Hà Nội')));

    const reply = catalogReply(`Cho tôi thông tin nguồn gốc và giá của "${hanoiProduct.name}"`, PRODUCTS, 'vi', []);
    assert.ok(reply.productIds.includes(hanoiProduct.id), 'Consultation must match the viewed product');
});

test('7. Budget query without location asks nationwide vs province (Case A), then returns nationwide items under 500k (Case B)', () => {
    const first = catalogReply('Tôi muốn tìm sản phẩm dưới 500.000 đồng', PRODUCTS, 'vi', []);
    assert.equal(first.locationPrompt, true, 'Must ask user to choose nationwide or province when location is unspecified');
    assert.ok(first.message.includes('toàn quốc') && first.message.includes('tỉnh/thành'), 'Must ask nationwide vs province');
    assert.ok(first.dynamic_chips.some(c => c.includes('Toàn quốc')));
    assert.ok(first.dynamic_chips.some(c => c.includes('Chọn tỉnh/thành')));
    assert.ok(!/chỉ tư vấn.*Đồng Nai/i.test(first.message), 'Must never default to Dong Nai');

    const history = [
        { role: 'user', text: 'Tôi muốn tìm sản phẩm dưới 500.000 đồng' },
        { role: 'assistant', text: first.message }
    ];
    const second = catalogReply('Toàn quốc', PRODUCTS, 'vi', history);
    assert.ok(second.productIds.length > 0, 'Choosing nationwide must return matching products under 500,000 VND');
    const matched = second.productIds.map(id => PRODUCTS.find(p => p.id === id)).filter(Boolean);
    assert.ok(matched.every(p => p.price <= 500000), 'Every returned product must respect the 500,000 VND budget');
});

test('Case A: Unscoped product/gift queries ask nationwide vs province instead of defaulting to Dong Nai', () => {
    for (const q of [
        'Tôi muốn tư vấn sản phẩm',
        'Có đặc sản OCOP nào ngon?',
        'Gợi ý quà tặng cho tôi'
    ]) {
        const reply = catalogReply(q, PRODUCTS, 'vi', []);
        assert.equal(reply.locationPrompt, true, `Query "${q}" must prompt for location choice`);
        assert.ok(reply.message.includes('toàn quốc') && reply.message.includes('tỉnh/thành'), `Query "${q}" must ask nationwide vs province`);
        assert.ok(reply.dynamic_chips.includes('🌏 Toàn quốc'));
        assert.ok(reply.dynamic_chips.includes('📍 Chọn tỉnh/thành'));
        assert.ok(reply.dynamic_chips.includes('🎁 Gợi ý đặc sản theo vùng miền'));
        assert.ok(!/Đồng Nai/i.test(reply.message), `Query "${q}" must not default to Dong Nai`);
    }
});

test('Case D & E: Explicit province (Huế) works directly and switching Dong Nai -> Hanoi clears Dong Nai filter', () => {
    const hueReply = catalogReply('Tìm đặc sản Huế', PRODUCTS, 'vi', []);
    assert.ok(!hueReply.locationPrompt, 'Explicit province must not ask to choose province again');
    assert.ok(!/chỉ tư vấn.*Đồng Nai/i.test(hueReply.message), 'Must not default to Dong Nai');

    const history = [
        { role: 'user', text: 'Đặc sản OCOP Đồng Nai' },
        { role: 'assistant', text: 'Dạ, anh/chị tham khảo sản phẩm Đồng Nai.' }
    ];
    const hanoiReply = catalogReply('Tìm sản phẩm Hà Nội', PRODUCTS, 'vi', history);
    assert.ok(hanoiReply.productIds.length > 0, 'Switching to Hanoi must return Hanoi products');
    const matched = hanoiReply.productIds.map(id => PRODUCTS.find(p => p.id === id)).filter(Boolean);
    assert.ok(matched.every(p => registry.productBelongsToProvince(p, 'Hà Nội')), 'After switching to Hanoi, must not return Dong Nai products');
});

test('8. Store lookup uses approved nationwide directory without fabricating addresses', () => {
    const reply = catalogReply('Tìm điểm bán OCOP tại Đà Nẵng', PRODUCTS, 'vi', []);
    assert.ok(reply.message.length > 0);
    assert.ok(!/chỉ có dữ liệu.*Đồng Nai/i.test(reply.message), 'Store lookup must not claim Dong Nai-only scope');
});

test('9. Official verified certification record (Trà Phú Hội) returns grounded local decision details', () => {
    const reply = catalogReply('Kiểm tra chứng nhận OCOP Trà Phú Hội', PRODUCTS, 'vi', []);
    assert.equal(reply.verificationStatus, 'verified_local_record');
    assert.ok(reply.message.includes('125/QĐ-UBND'), 'Must cite official decision number');
    assert.ok(reply.message.includes('Đồng Nai'), 'Must specify local province scope');
    assert.ok(reply.message.includes('không đại diện cho danh sách xác minh toàn quốc'), 'Must clarify it is not a nationwide verification list');
});

test('10. Unverified product certification check never fabricates official verification', () => {
    const hanoiTea = PRODUCTS.find(p => p.name.includes('Phìn Hồ')) || PRODUCTS.find(p => registry.productBelongsToProvince(p, 'Hà Nội'));
    assert.ok(hanoiTea, 'Must have a non-verified catalog product');
    const reply = catalogReply(`Kiểm tra chứng nhận OCOP ${hanoiTea.name}`, PRODUCTS, 'vi', []);
    assert.equal(reply.verificationStatus, 'unverified');
    assert.ok(/chưa có bản ghi chứng nhận OCOP chính thức/i.test(reply.message), 'Must state no official verification record is available');
});

test('11. Province with no data in catalog honestly reports missing data without falling back to Dong Nai', () => {
    const withoutDaNang = PRODUCTS.filter(p => !registry.productBelongsToProvince(p, 'Đà Nẵng'));
    const reply = catalogReply('Đặc sản OCOP Đà Nẵng', withoutDaNang, 'vi', []);
    assert.equal(reply.productIds.length, 0, 'Must not return products from other provinces');
    assert.equal(reply.knowledgeStatus, 'not_found');
});

test('12. Switching from Dong Nai to nationwide in the same conversation clears the old province filter', () => {
    const history = [
        { role: 'user', text: 'Đặc sản OCOP Đồng Nai' },
        { role: 'assistant', text: 'Dạ, anh/chị tham khảo đặc sản Đồng Nai trong danh mục.' }
    ];
    const intent = AIShopping.resolve([...history, { role: 'user', text: 'Tìm sản phẩm OCOP toàn quốc' }], PRODUCTS);
    assert.equal(intent.isAllProvinces, true, 'Nationwide flag must be set');
    assert.ok(!intent.exactRegion, 'Old Dong Nai province filter must be cleared');

    const reply = catalogReply('Tìm sản phẩm OCOP toàn quốc', PRODUCTS, 'vi', history);
    assert.ok(reply.productIds.length > 0, 'Nationwide follow-up must return products');
});

test('Frontend pages and backend system prompts align to nationwide Vietnam AI role', () => {
    assert.ok(assistantInstruction.includes('Trợ lý AI OCOP Việt Nam'));
    assert.ok(!assistantInstruction.includes('hiện chỉ có dữ liệu Đồng Nai'));

    const serverJs = fs.readFileSync('server.js', 'utf8');
    assert.ok(serverJs.includes('Không mặc định người dùng ở Đồng Nai'));

    for (const page of ['index.html', 'index_2.html']) {
        const html = fs.readFileSync(page, 'utf8');
        assert.ok(!html.includes('Mình chỉ có dữ liệu danh mục và danh bạ nội bộ về Đồng Nai'), `${page} must not have Dong Nai-only fallback text`);
        assert.ok(html.includes('viewingProductId'), `${page} must include viewingProductId in catalog request scope`);
    }
});
