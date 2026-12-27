'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createProductMediaStore } = require('../product-media-store');

const rootDir = path.resolve(__dirname, '..');

function loadProducts() {
    const code = fs.readFileSync(path.join(rootDir, 'data.js'), 'utf8');
    const sb = { window: {} };
    sb.globalThis = sb;
    vm.runInNewContext(code, sb);
    return sb.window.PRODUCTS || sb.PRODUCTS || [];
}

function generateMediaAudit() {
    const products = loadProducts();
    const store = createProductMediaStore({ rootDir });
    const manifest = store.readManifest();

    const groups = {
        complete: [],
        mainOnly: [],
        invalidImage: [],
        needsRightsCheck: []
    };

    const rows = products.map(p => {
        const mainPath = String(p.img || p.image || '').trim();
        const absMain = mainPath ? path.resolve(rootDir, mainPath) : '';
        const mainExists = Boolean(mainPath && absMain.startsWith(rootDir + path.sep) && fs.existsSync(absMain));

        const extraItems = Array.isArray(manifest.products?.[String(p.id)])
            ? manifest.products[String(p.id)].filter(item => {
                if (!item || !item.src) return false;
                const abs = path.resolve(rootDir, item.src);
                return abs.startsWith(rootDir + path.sep) && fs.existsSync(abs);
            })
            : [];

        const extraImages = extraItems.filter(i => i.type === 'image').length;
        const videos = extraItems.filter(i => i.type === 'video').length;
        const source = p.imageSource || (extraItems[0]?.source) || 'Danh sách cửa hàng';
        const needsRights = Boolean(p.imageIsSample || p.imageIllustrative || /^https?:\/\//i.test(String(p.imageSource || '')) || extraItems.some(i => i.rightsStatus !== 'verified'));
        const rightsStatus = !mainExists ? 'Thiếu tệp' : needsRights ? 'Cần kiểm tra nguồn & quyền' : 'Đã xác nhận';

        let status;
        if (!mainExists) {
            status = 'Chưa có ảnh hợp lệ';
            groups.invalidImage.push(p.id);
        } else if (extraImages > 0 || videos > 0) {
            status = 'Đã có đầy đủ media';
            groups.complete.push(p.id);
        } else {
            status = 'Chỉ có ảnh chính';
            groups.mainOnly.push(p.id);
        }

        if (mainExists && needsRights) {
            groups.needsRightsCheck.push(p.id);
        }

        return {
            productCode: p.productCode || `SP${p.id}`,
            id: p.id,
            name: p.name,
            region: p.region || 'Chưa rõ',
            mainPath: mainPath || '(chưa có)',
            extraImages,
            videos,
            status,
            source,
            rightsStatus
        };
    });

    const summary = {
        total: products.length,
        complete: groups.complete.length,
        mainOnly: groups.mainOnly.length,
        invalidImage: groups.invalidImage.length,
        needsRightsCheck: groups.needsRightsCheck.length
    };

    const mdLines = [
        '# BÁO CÁO RÀ SOÁT MEDIA 252 SẢN PHẨM OCOP TOÀN QUỐC',
        '',
        `Cập nhật: ${new Date().toISOString()}`,
        '',
        '## Tổng quan phân nhóm',
        '',
        '| Nhóm trạng thái | Số lượng |',
        '|---|---:|',
        `| 1. Đã có đầy đủ media (ảnh chính + ảnh phụ/video thực tế) | ${summary.complete} |`,
        `| 2. Chỉ có ảnh chính | ${summary.mainOnly} |`,
        `| 3. Chưa có ảnh hợp lệ (thiếu tệp trên đĩa) | ${summary.invalidImage} |`,
        `| 4. Media cần kiểm tra nguồn và quyền sử dụng | ${summary.needsRightsCheck} |`,
        `| **Tổng số sản phẩm trong catalog** | **${summary.total}** |`,
        '',
        '## Danh sách chi tiết 252 sản phẩm',
        '',
        '| Mã SP | ID | Tên sản phẩm | Địa phương | Ảnh chính | Ảnh phụ | Video | Trạng thái media | Nguồn cung cấp | Quyền sử dụng |',
        '|---|---:|---|---|---|---:|---:|---|---|---|',
        ...rows.map(r => `| ${r.productCode} | ${r.id} | ${String(r.name).replace(/\|/g, '\\|')} | ${r.region} | \`${r.mainPath}\` | ${r.extraImages} | ${r.videos} | ${r.status} | ${String(r.source).replace(/\|/g, '\\|')} | ${r.rightsStatus} |`)
    ];

    const outPath = path.join(rootDir, 'PRODUCT_MEDIA_AUDIT.md');
    fs.writeFileSync(outPath, mdLines.join('\n') + '\n', 'utf8');
    return { summary, outPath };
}

if (require.main === module) {
    const res = generateMediaAudit();
    console.log('Generated PRODUCT_MEDIA_AUDIT.md:', JSON.stringify(res.summary));
}

module.exports = { generateMediaAudit };
