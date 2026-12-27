(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.OcopAdminMediaManager = factory();
    }
}(typeof globalThis !== 'undefined' ? globalThis : window, function () {
    'use strict';

    const state = {
        search: '',
        selectedProductId: null,
        items: [],
        loading: false,
        statusMessage: '',
        statusType: 'info'
    };

    function fold(value) {
        return String(value || '')
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/[đĐ]/g, 'd')
            .trim();
    }

    function escapeHtml(value) {
        return String(value == null ? '' : value).replace(/[&<>"']/g, c => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        })[c]);
    }

    function getProducts() {
        return Array.isArray(window.PRODUCTS) ? window.PRODUCTS : [];
    }

    function apiEndpoint(path) {
        return typeof window.getAIEndpoint === 'function' ? window.getAIEndpoint(path) : path;
    }

    async function adminFetch(path, options) {
        const url = apiEndpoint(path);
        const fetcher = window.OCOPAuth && typeof window.OCOPAuth.fetch === 'function'
            ? window.OCOPAuth.fetch
            : fetch;
        const response = await fetcher(url, options);
        const body = await response.json().catch(() => ({}));
        if (!response.ok) {
            throw new Error(body.error || 'Không thể kết nối máy chủ quản lý media (HTTP ' + response.status + ')');
        }
        return body;
    }

    function readFileAsDataUrl(file) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ''));
            reader.onerror = () => reject(new Error('Không thể đọc tệp ' + file.name));
            reader.readAsDataURL(file);
        });
    }

    async function loadProductMedia(productId) {
        state.selectedProductId = Number(productId);
        state.loading = true;
        state.statusMessage = '';
        rerender();
        try {
            const data = await adminFetch('/api/admin/product-media/' + state.selectedProductId, { method: 'GET' });
            state.items = Array.isArray(data.items) ? data.items : [];
        } catch (err) {
            state.items = [];
            state.statusType = 'error';
            state.statusMessage = err.message;
        } finally {
            state.loading = false;
            rerender();
        }
    }

    async function uploadSelectedFiles() {
        if (!state.selectedProductId) return;
        const fileInput = document.getElementById('admin-media-file-input');
        const files = Array.from(fileInput?.files || []);
        if (!files.length) {
            state.statusType = 'error';
            state.statusMessage = 'Vui lòng chọn ít nhất một tệp ảnh (WebP/JPG/PNG) hoặc video (MP4/WebM).';
            rerender();
            return;
        }

        const kind = document.getElementById('admin-media-kind')?.value || 'product';
        const alt = document.getElementById('admin-media-alt')?.value || '';
        const caption = document.getElementById('admin-media-caption')?.value || '';
        const source = document.getElementById('admin-media-source')?.value || 'Chủ thể sản xuất cung cấp';
        const rightsStatus = document.getElementById('admin-media-rights')?.value || 'pending_review';
        const published = Boolean(document.getElementById('admin-media-published')?.checked);

        state.loading = true;
        state.statusType = 'info';
        state.statusMessage = 'Đang tải lên ' + files.length + ' tệp media...';
        rerender();

        try {
            const itemsPayload = [];
            for (const file of files) {
                const isVideo = /^video\//i.test(file.type) || /\.(mp4|webm)$/i.test(file.name);
                if (isVideo && file.size > 25 * 1024 * 1024) {
                    throw new Error('Video "' + file.name + '" vượt quá giới hạn 25 MB.');
                }
                if (!isVideo && file.size > 5 * 1024 * 1024) {
                    throw new Error('Ảnh "' + file.name + '" vượt quá giới hạn 5 MB.');
                }
                const data = await readFileAsDataUrl(file);
                itemsPayload.push({
                    data,
                    kind: isVideo && !kind.startsWith('video') ? 'video-intro' : kind,
                    alt: alt || file.name.replace(/\.[^.]+$/, ''),
                    caption,
                    source,
                    rightsStatus,
                    published
                });
            }

            const res = await adminFetch('/api/admin/product-media/' + state.selectedProductId + '/upload', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ items: itemsPayload })
            });
            state.items = Array.isArray(res.items) ? res.items : [];
            state.statusType = 'success';
            state.statusMessage = 'Đã tải lên thành công ' + (res.uploaded?.length || itemsPayload.length) + ' tệp media.';
            if (fileInput) fileInput.value = '';
            window.OcopProductGallery?.hydratePublicMediaMap?.();
        } catch (err) {
            state.statusType = 'error';
            state.statusMessage = err.message;
        } finally {
            state.loading = false;
            rerender();
        }
    }

    async function patchItem(mediaId, patch) {
        if (!state.selectedProductId) return;
        try {
            const res = await adminFetch('/api/admin/product-media/' + state.selectedProductId + '/items/' + encodeURIComponent(mediaId), {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(patch)
            });
            state.items = Array.isArray(res.items) ? res.items : state.items;
            state.statusType = 'success';
            state.statusMessage = 'Đã cập nhật thông tin media.';
            window.OcopProductGallery?.hydratePublicMediaMap?.();
        } catch (err) {
            state.statusType = 'error';
            state.statusMessage = err.message;
        }
        rerender();
    }

    async function moveItem(mediaId, delta) {
        if (!state.selectedProductId) return;
        const idx = state.items.findIndex(i => i.id === mediaId);
        const targetIdx = idx + delta;
        if (idx === -1 || targetIdx < 0 || targetIdx >= state.items.length) return;
        const copy = state.items.slice();
        const [moved] = copy.splice(idx, 1);
        copy.splice(targetIdx, 0, moved);
        try {
            const res = await adminFetch('/api/admin/product-media/' + state.selectedProductId + '/reorder', {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ orderedIds: copy.map(i => i.id) })
            });
            state.items = Array.isArray(res.items) ? res.items : copy;
            window.OcopProductGallery?.hydratePublicMediaMap?.();
        } catch (err) {
            state.statusType = 'error';
            state.statusMessage = err.message;
        }
        rerender();
    }

    async function deleteItem(mediaId) {
        if (!state.selectedProductId) return;
        if (typeof window.confirm === 'function' && !window.confirm('Xác nhận xóa tệp media này khỏi sản phẩm?')) return;
        try {
            const res = await adminFetch('/api/admin/product-media/' + state.selectedProductId + '/items/' + encodeURIComponent(mediaId), {
                method: 'DELETE'
            });
            state.items = Array.isArray(res.items) ? res.items : [];
            state.statusType = 'success';
            state.statusMessage = 'Đã xóa media thành công.';
            window.OcopProductGallery?.hydratePublicMediaMap?.();
        } catch (err) {
            state.statusType = 'error';
            state.statusMessage = err.message;
        }
        rerender();
    }

    function saveItemMeta(mediaId) {
        const alt = document.getElementById('media-alt-' + mediaId)?.value ?? '';
        const caption = document.getElementById('media-cap-' + mediaId)?.value ?? '';
        patchItem(mediaId, { alt, caption });
    }

    function setSearch(value) {
        state.search = String(value || '');
        rerender();
    }

    function rerender() {
        const host = document.getElementById('admin-media-manager-root');
        if (host) host.innerHTML = renderInnerHtml();
    }

    function renderInnerHtml() {
        const products = getProducts();
        const q = fold(state.search);
        const filtered = q
            ? products.filter(p => fold([p.name, p.productCode, p.region, p.id].join(' ')).includes(q)).slice(0, 40)
            : products.slice(0, 40);

        const selected = products.find(p => p.id === state.selectedProductId) || null;
        const statusCls = state.statusType === 'error'
            ? 'bg-rose-50 text-rose-800 border-rose-200'
            : state.statusType === 'success'
                ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
                : 'bg-sky-50 text-sky-900 border-sky-200';

        return `
            <div class="grid grid-cols-1 lg:grid-cols-12 gap-4 text-xs">
                <div class="lg:col-span-4 border border-slate-200 rounded-2xl p-3 bg-slate-50/70 space-y-2.5">
                    <div class="font-extrabold text-slate-800">1. Chọn sản phẩm (${products.length} SP)</div>
                    <input type="search" value="${escapeHtml(state.search)}" oninput="OcopAdminMediaManager.setSearch(this.value)" placeholder="Tìm theo tên, mã SP hoặc tỉnh/thành..." class="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs outline-none focus:border-emerald-700">
                    <div class="max-h-[420px] overflow-y-auto space-y-1.5 pr-1">
                        ${filtered.map(p => `
                            <button type="button" onclick="OcopAdminMediaManager.loadProductMedia(${p.id})" class="w-full text-left p-2 rounded-xl border transition flex items-center gap-2 cursor-pointer ${p.id === state.selectedProductId ? 'bg-emerald-900 text-white border-emerald-900' : 'bg-white hover:bg-emerald-50 border-slate-200 text-slate-800'}">
                                <img src="${escapeHtml(p.img || 'assets/ocop-logo.svg')}" alt="" class="w-9 h-9 rounded-lg object-cover shrink-0 bg-stone-100">
                                <div class="min-w-0 flex-1">
                                    <div class="font-bold truncate">${escapeHtml(p.name)}</div>
                                    <div class="text-[10px] opacity-80">${escapeHtml(p.productCode || ('ID ' + p.id))} · ${escapeHtml(p.region || '')}</div>
                                </div>
                            </button>
                        `).join('')}
                        ${!filtered.length ? '<p class="text-slate-500 text-center py-4">Không tìm thấy sản phẩm phù hợp.</p>' : ''}
                    </div>
                </div>

                <div class="lg:col-span-8 space-y-3">
                    ${state.statusMessage ? `<div class="p-2.5 rounded-xl border font-semibold ${statusCls}">${escapeHtml(state.statusMessage)}</div>` : ''}
                    ${!selected ? `
                        <div class="border border-dashed border-slate-300 rounded-2xl p-8 text-center text-slate-500">
                            Chọn một sản phẩm ở cột bên trái để xem ảnh chính, tải thêm nhiều ảnh hoặc video giới thiệu và sắp xếp thư viện.
                        </div>
                    ` : `
                        <div class="border border-slate-200 rounded-2xl p-3.5 bg-white flex flex-wrap items-center justify-between gap-3">
                            <div class="flex items-center gap-3 min-w-0">
                                <img src="${escapeHtml(selected.img || 'assets/ocop-logo.svg')}" alt="${escapeHtml(selected.name)}" class="w-14 h-14 rounded-xl object-contain bg-stone-100 border border-stone-200 shrink-0">
                                <div class="min-w-0">
                                    <div class="font-extrabold text-sm text-emerald-950 truncate">${escapeHtml(selected.name)}</div>
                                    <div class="text-[11px] text-slate-600">ID: ${selected.id} · Mã: ${escapeHtml(selected.productCode || '')} · ${escapeHtml(selected.region || '')} · Ảnh chính catalog: <code>${escapeHtml(selected.img || '')}</code></div>
                                </div>
                            </div>
                            <button type="button" onclick="openQuickView(${selected.id})" class="px-3 py-1.5 rounded-xl bg-emerald-900 text-amber-200 font-bold text-xs cursor-pointer">Xem thử Gallery</button>
                        </div>

                        <div class="border border-emerald-200 rounded-2xl p-3.5 bg-emerald-50/40 space-y-2.5">
                            <div class="font-extrabold text-emerald-950">2. Tải thêm ảnh phụ hoặc video (lưu tại <code>assets/products/${selected.id}/</code>)</div>
                            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                <input id="admin-media-file-input" type="file" accept="image/webp,image/jpeg,image/png,video/mp4,video/webm" multiple class="text-xs bg-white border border-slate-300 rounded-xl p-1.5">
                                <select id="admin-media-kind" class="px-2.5 py-2 rounded-xl border border-slate-300 bg-white text-xs">
                                    <option value="product">Ảnh sản phẩm</option>
                                    <option value="packaging">Ảnh bao bì &amp; nhãn mác</option>
                                    <option value="ingredients">Ảnh nguyên liệu</option>
                                    <option value="process">Ảnh quy trình sản xuất</option>
                                    <option value="origin">Ảnh vùng nguyên liệu</option>
                                    <option value="video-intro">Video giới thiệu sản phẩm</option>
                                    <option value="video-process">Video quy trình sản xuất</option>
                                    <option value="video-packing">Video đóng gói &amp; vận chuyển</option>
                                    <option value="video-review">Video trải nghiệm thực tế</option>
                                </select>
                                <input id="admin-media-alt" type="text" placeholder="Văn bản thay thế (alt text)..." class="px-2.5 py-2 rounded-xl border border-slate-300 bg-white text-xs">
                                <input id="admin-media-caption" type="text" placeholder="Mô tả hiển thị trên gallery..." class="px-2.5 py-2 rounded-xl border border-slate-300 bg-white text-xs">
                                <input id="admin-media-source" type="text" value="Chủ thể sản xuất cung cấp" placeholder="Nguồn cung cấp..." class="px-2.5 py-2 rounded-xl border border-slate-300 bg-white text-xs">
                                <select id="admin-media-rights" class="px-2.5 py-2 rounded-xl border border-slate-300 bg-white text-xs">
                                    <option value="verified">Quyền sử dụng: Đã xác nhận</option>
                                    <option value="pending_review">Quyền sử dụng: Chờ kiểm tra</option>
                                </select>
                            </div>
                            <div class="flex flex-wrap items-center justify-between gap-2">
                                <label class="inline-flex items-center gap-1.5 font-semibold text-slate-700 cursor-pointer">
                                    <input id="admin-media-published" type="checkbox" checked>
                                    <span>Công khai ngay lên Product Gallery</span>
                                </label>
                                <button type="button" ${state.loading ? 'disabled' : ''} onclick="OcopAdminMediaManager.uploadSelectedFiles()" class="px-4 py-2 rounded-xl bg-emerald-800 hover:bg-emerald-900 text-white font-bold text-xs cursor-pointer disabled:opacity-50">
                                    <i class="fa-solid fa-cloud-arrow-up mr-1"></i> Tải lên media
                                </button>
                            </div>
                        </div>

                        <div class="border border-slate-200 rounded-2xl p-3.5 bg-white space-y-2.5">
                            <div class="font-extrabold text-slate-800">3. Danh sách media bổ sung (${state.items.length})</div>
                            ${state.loading ? '<p class="text-slate-500">Đang tải danh sách media...</p>' : ''}
                            ${!state.loading && !state.items.length ? '<p class="text-slate-500">Chưa có thêm hình ảnh hoặc video phụ cho sản phẩm này. Website đang hiển thị ảnh chính từ catalog.</p>' : ''}
                            <div class="space-y-2">
                                ${state.items.map((item, idx) => `
                                    <div class="p-2.5 rounded-xl border border-slate-200 bg-slate-50/70 flex flex-col sm:flex-row gap-3 items-start">
                                        <div class="w-20 h-20 rounded-xl overflow-hidden bg-stone-100 border border-stone-200 shrink-0 flex items-center justify-center">
                                            ${item.type === 'video'
                                                ? `<video src="${escapeHtml(item.src)}" preload="metadata" muted class="w-full h-full object-cover"></video>`
                                                : `<img src="${escapeHtml(item.src)}" alt="${escapeHtml(item.alt)}" class="w-full h-full object-contain">`}
                                        </div>
                                        <div class="flex-1 min-w-0 space-y-1.5 w-full">
                                            <div class="flex flex-wrap items-center gap-1.5 text-[10px] font-bold">
                                                <span class="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-900 uppercase">${escapeHtml(item.type)}</span>
                                                <span class="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900">${escapeHtml(item.kind)}</span>
                                                ${item.isPrimary ? '<span class="px-2 py-0.5 rounded-full bg-sky-600 text-white">Ảnh chính ưu tiên</span>' : ''}
                                                <span class="px-2 py-0.5 rounded-full ${item.published ? 'bg-emerald-700 text-white' : 'bg-slate-300 text-slate-700'}">${item.published ? 'Đang công khai' : 'Nháp / Chờ duyệt'}</span>
                                            </div>
                                            <div class="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                                                <input id="media-alt-${escapeHtml(item.id)}" type="text" value="${escapeHtml(item.alt)}" placeholder="Alt text" class="px-2 py-1 rounded-lg border border-slate-300 bg-white text-[11px]">
                                                <input id="media-cap-${escapeHtml(item.id)}" type="text" value="${escapeHtml(item.caption)}" placeholder="Mô tả" class="px-2 py-1 rounded-lg border border-slate-300 bg-white text-[11px]">
                                            </div>
                                            <div class="flex flex-wrap items-center gap-1.5 pt-1">
                                                <button type="button" onclick="OcopAdminMediaManager.saveItemMeta('${escapeHtml(item.id)}')" class="px-2.5 py-1 rounded-lg bg-emerald-800 text-white font-bold text-[11px] cursor-pointer">Lưu mô tả</button>
                                                <button type="button" onclick="OcopAdminMediaManager.patchItem('${escapeHtml(item.id)}', { published: ${!item.published} })" class="px-2.5 py-1 rounded-lg border border-slate-300 bg-white font-bold text-[11px] cursor-pointer">${item.published ? 'Ẩn nháp' : 'Công khai'}</button>
                                                ${item.type === 'image' ? `<button type="button" onclick="OcopAdminMediaManager.patchItem('${escapeHtml(item.id)}', { isPrimary: true })" class="px-2.5 py-1 rounded-lg border border-sky-300 bg-sky-50 text-sky-900 font-bold text-[11px] cursor-pointer">Đặt ảnh chính</button>` : ''}
                                                <button type="button" ${idx === 0 ? 'disabled' : ''} onclick="OcopAdminMediaManager.moveItem('${escapeHtml(item.id)}', -1)" class="px-2 py-1 rounded-lg border border-slate-300 bg-white font-bold text-[11px] cursor-pointer disabled:opacity-40" title="Lên">↑</button>
                                                <button type="button" ${idx === state.items.length - 1 ? 'disabled' : ''} onclick="OcopAdminMediaManager.moveItem('${escapeHtml(item.id)}', 1)" class="px-2 py-1 rounded-lg border border-slate-300 bg-white font-bold text-[11px] cursor-pointer disabled:opacity-40" title="Xuống">↓</button>
                                                <button type="button" onclick="OcopAdminMediaManager.deleteItem('${escapeHtml(item.id)}')" class="px-2.5 py-1 rounded-lg bg-rose-600 text-white font-bold text-[11px] cursor-pointer">Xóa</button>
                                            </div>
                                        </div>
                                    </div>
                                `).join('')}
                            </div>
                        </div>
                    `}
                </div>
            </div>
        `;
    }

    function renderTabHtml() {
        return '<div id="admin-media-manager-root">' + renderInnerHtml() + '</div>';
    }

    return {
        renderTabHtml,
        setSearch,
        loadProductMedia,
        uploadSelectedFiles,
        patchItem,
        saveItemMeta,
        moveItem,
        deleteItem
    };
}));
