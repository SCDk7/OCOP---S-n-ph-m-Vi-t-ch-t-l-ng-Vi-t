(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.OcopChatSuggestions = factory();
    }
}(typeof globalThis !== 'undefined' ? globalThis : window, function () {
    'use strict';

    const BASE_SUGGESTIONS = [
        {
            id: 'find-product',
            group: 'discover',
            icon: '🌏',
            label: 'Khám phá sản phẩm OCOP toàn quốc',
            mode: 'send',
            prompt: 'Khám phá sản phẩm OCOP nổi bật trên toàn quốc trong danh mục hiện có'
        },
        {
            id: 'by-province',
            group: 'discover',
            icon: '📍',
            label: 'Chọn tỉnh/thành muốn tìm',
            mode: 'pick-province',
            prompt: 'Chọn tỉnh/thành muốn tìm đặc sản OCOP'
        },
        {
            id: 'by-stars',
            group: 'discover',
            icon: '⭐',
            label: 'Khám phá OCOP 3, 4, 5 sao',
            mode: 'send',
            prompt: 'Cho tôi xem các sản phẩm OCOP 3 sao, 4 sao và 5 sao trên toàn quốc trong danh mục'
        },
        {
            id: 'gift-ideas',
            group: 'consult',
            icon: '🎁',
            label: 'Gợi ý quà tặng đặc sản',
            mode: 'send',
            prompt: 'Gợi ý quà tặng đặc sản OCOP toàn quốc phù hợp biếu tặng'
        },
        {
            id: 'by-budget',
            group: 'consult',
            icon: '💰',
            label: 'Tư vấn theo ngân sách',
            mode: 'fill',
            prompt: 'Tư vấn sản phẩm OCOP toàn quốc với ngân sách khoảng 300.000đ - 500.000đ'
        },
        {
            id: 'find-store',
            group: 'discover',
            icon: '🏪',
            label: 'Tìm điểm bán toàn quốc',
            mode: 'send',
            prompt: 'Tìm cửa hàng và điểm bán đặc sản OCOP toàn quốc trong danh bạ nội bộ'
        },
        {
            id: 'verify-ocop',
            group: 'consult',
            icon: '🛡️',
            label: 'Kiểm tra chứng nhận OCOP',
            mode: 'verify',
            prompt: 'Hướng dẫn kiểm tra chứng nhận OCOP chính thức theo nguồn đối chiếu hiện có'
        },
        {
            id: 'order-shipping',
            group: 'support',
            icon: '📦',
            label: 'Hỗ trợ đặt hàng',
            mode: 'send',
            prompt: 'Hướng dẫn đặt hàng online và thông tin vận chuyển toàn quốc hiện có'
        },
        {
            id: 'track-order',
            group: 'support',
            icon: '🔄',
            label: 'Tra cứu đơn hàng',
            mode: 'fill',
            prompt: 'Tôi muốn tra cứu đơn hàng mã: '
        },
        {
            id: 'complaint-return',
            group: 'support',
            icon: '💬',
            label: 'Khiếu nại & đổi trả',
            mode: 'send',
            prompt: 'Tôi cần hỗ trợ khiếu nại, kiểm tra hàng lỗi và đổi trả'
        }
    ];

    const FOLLOW_UP_MAP = {
        'gift-ideas': [
            { id: 'gift-300k', group: 'consult', icon: '💰', label: 'Quà toàn quốc dưới 300K', mode: 'send', prompt: 'Gợi ý quà tặng đặc sản OCOP toàn quốc ngân sách dưới 300.000đ' },
            { id: 'gift-500k', group: 'consult', icon: '🎁', label: 'Quà toàn quốc khoảng 500K', mode: 'send', prompt: 'Gợi ý combo quà tặng đặc sản OCOP toàn quốc khoảng 500.000đ' },
            { id: 'order-shipping', group: 'support', icon: '📦', label: 'Hỗ trợ đặt hàng', mode: 'send', prompt: 'Hướng dẫn đặt hàng online và thông tin vận chuyển toàn quốc hiện có' }
        ],
        'by-stars': [
            { id: 'stars-5', group: 'discover', icon: '⭐', label: 'OCOP 5 sao toàn quốc', mode: 'send', prompt: 'Liệt kê các sản phẩm OCOP 5 sao trên toàn quốc hiện có trong danh mục' },
            { id: 'stars-4', group: 'discover', icon: '⭐', label: 'OCOP 4 sao toàn quốc', mode: 'send', prompt: 'Liệt kê các sản phẩm OCOP 4 sao trên toàn quốc hiện có trong danh mục' },
            { id: 'stars-3', group: 'discover', icon: '⭐', label: 'OCOP 3 sao toàn quốc', mode: 'send', prompt: 'Liệt kê các sản phẩm OCOP 3 sao trên toàn quốc hiện có trong danh mục' }
        ],
        'by-province': [
            { id: 'region-north', group: 'discover', icon: '🏔️', label: 'Đặc sản Miền Bắc', mode: 'send', prompt: 'Gợi ý đặc sản OCOP Miền Bắc trong danh mục' },
            { id: 'region-central', group: 'discover', icon: '🌊', label: 'Đặc sản Miền Trung', mode: 'send', prompt: 'Gợi ý đặc sản OCOP Miền Trung trong danh mục' },
            { id: 'region-south', group: 'discover', icon: '🌴', label: 'Đặc sản Miền Nam', mode: 'send', prompt: 'Gợi ý đặc sản OCOP Miền Nam trong danh mục' }
        ],
        'verify-ocop': [
            { id: 'find-store', group: 'discover', icon: '🏪', label: 'Tìm điểm bán toàn quốc', mode: 'send', prompt: 'Tìm cửa hàng và điểm bán đặc sản OCOP toàn quốc trong danh bạ nội bộ' }
        ]
    };

    function sanitizeText(value) {
        return String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
    }

    function shortName(name, maxLen) {
        const clean = sanitizeText(name);
        if (clean.length <= maxLen) return clean;
        return clean.slice(0, maxLen - 1).trimEnd() + '…';
    }

    function hasValidProduct(product) {
        if (!product || typeof product !== 'object') return false;
        const name = sanitizeText(product.name || product.title);
        return Boolean(name);
    }

    function buildContextualSuggestions(context) {
        const ctx = context && typeof context === 'object' ? context : {};
        const items = [];
        const seenIds = new Set();

        function pushUnique(item) {
            if (!item || !item.id || seenIds.has(item.id)) return;
            seenIds.add(item.id);
            items.push(item);
        }

        // 1. Product currently being viewed
        if (hasValidProduct(ctx.viewingProduct)) {
            const p = ctx.viewingProduct;
            const labelName = shortName(p.name || p.title, 22);
            const fullName = sanitizeText(p.name || p.title);
            pushUnique({
                id: 'ctx-product-info',
                group: 'consult',
                icon: '📋',
                label: 'Hỏi về ' + labelName,
                mode: 'send',
                prompt: `Cho tôi thông tin nguồn gốc, giá và quy cách của sản phẩm "${fullName}" trong danh mục`
            });
            pushUnique({
                id: 'ctx-product-verify',
                group: 'consult',
                icon: '🛡️',
                label: 'Kiểm chứng OCOP SP này',
                mode: 'verify-product',
                productId: p.id,
                prompt: `Kiểm tra trạng thái chứng nhận OCOP chính thức của sản phẩm "${fullName}"`
            });
            pushUnique({
                id: 'ctx-product-store',
                group: 'discover',
                icon: '🏪',
                label: 'Điểm bán SP này',
                mode: 'send',
                prompt: `Tìm điểm bán và thông tin liên hệ cho sản phẩm "${fullName}"`
            });
        }

        // 2. Province currently selected
        const province = sanitizeText(ctx.selectedProvince);
        if (province && province.toLowerCase() !== 'all' && province.toLowerCase() !== 'toàn quốc') {
            const shortProv = shortName(province, 18);
            pushUnique({
                id: 'ctx-province-products',
                group: 'discover',
                icon: '📍',
                label: 'Đặc sản ' + shortProv,
                mode: 'send',
                prompt: `Giới thiệu các đặc sản OCOP của ${province} có trong danh mục`
            });
            pushUnique({
                id: 'ctx-province-stores',
                group: 'discover',
                icon: '🏪',
                label: 'Điểm bán ' + shortProv,
                mode: 'send',
                prompt: `Tìm điểm bán đặc sản OCOP tại ${province}`
            });
        }

        // 3. Recently placed order (never auto-sends personal data)
        if (ctx.hasPlacedOrder) {
            pushUnique({
                id: 'track-order',
                group: 'support',
                icon: '🔄',
                label: 'Tra cứu đơn hàng',
                mode: 'fill',
                prompt: 'Tôi muốn tra cứu đơn hàng mã: '
            });
        }

        // 4. Contextual follow-ups after last selected topic
        const followUps = FOLLOW_UP_MAP[ctx.lastTopic];
        if (Array.isArray(followUps)) {
            followUps.forEach(pushUnique);
        }

        // 5. All base suggestions
        BASE_SUGGESTIONS.forEach(pushUnique);

        return items;
    }

    function createController(options) {
        const opts = options || {};
        const state = {
            context: {
                viewingProduct: null,
                selectedProvince: '',
                hasPlacedOrder: false,
                lastTopic: ''
            },
            lastClickedId: null,
            lastClickedAt: 0,
            busy: false
        };
        const COOLDOWN_MS = typeof opts.cooldownMs === 'number' ? opts.cooldownMs : 800;

        function canTrigger(chipId, now) {
            const ts = typeof now === 'number' ? now : Date.now();
            if (state.busy) return false;
            if (opts.isPending && opts.isPending()) return false;
            if (state.lastClickedId === chipId && (ts - state.lastClickedAt) < COOLDOWN_MS) {
                return false;
            }
            return true;
        }

        function markTriggered(chipId, now) {
            state.lastClickedId = chipId;
            state.lastClickedAt = typeof now === 'number' ? now : Date.now();
            state.context.lastTopic = chipId;
        }

        function setContext(partial) {
            if (!partial || typeof partial !== 'object') return;
            if ('viewingProduct' in partial) state.context.viewingProduct = partial.viewingProduct || null;
            if ('selectedProvince' in partial) state.context.selectedProvince = sanitizeText(partial.selectedProvince);
            if ('hasPlacedOrder' in partial) state.context.hasPlacedOrder = Boolean(partial.hasPlacedOrder);
            if ('lastTopic' in partial) state.context.lastTopic = sanitizeText(partial.lastTopic);
        }

        function setBusy(isBusy) {
            state.busy = Boolean(isBusy);
        }

        function getSuggestions() {
            return buildContextualSuggestions(state.context);
        }

        return {
            state,
            canTrigger,
            markTriggered,
            setContext,
            setBusy,
            getSuggestions
        };
    }

    // Browser DOM integration
    function mountBrowserBar(options) {
        if (typeof document === 'undefined') return null;
        const track = document.getElementById('ai-chat-quick-replies');
        if (!track) return null;
        if (track._ocopSuggestionsInstance) {
            track._ocopSuggestionsInstance.updateScrollArrows();
            return track._ocopSuggestionsInstance;
        }

        const opts = options || {};
        function readHostPending() {
            if (typeof opts.isPending === 'function') return Boolean(opts.isPending());
            if (typeof window === 'undefined') return false;
            if (typeof window.getAIRequestPending === 'function') return Boolean(window.getAIRequestPending());
            if (window.OcopChatPendingState && typeof window.OcopChatPendingState.isPending === 'function') {
                return Boolean(window.OcopChatPendingState.isPending());
            }
            return Boolean(window.isAIRequestPending);
        }

        const controller = createController({
            isPending: readHostPending
        });

        const bar = track.closest('.chat-suggestions-bar');
        const leftBtn = document.getElementById('chat-suggest-scroll-left');
        const rightBtn = document.getElementById('chat-suggest-scroll-right');
        let suppressNextClick = false;

        function updateScrollArrows() {
            const maxScroll = Math.max(0, track.scrollWidth - track.clientWidth);
            const hasOverflow = maxScroll > 4;
            const canScrollLeft = hasOverflow && track.scrollLeft > 4;
            const canScrollRight = hasOverflow && track.scrollLeft < maxScroll - 4;
            if (leftBtn) leftBtn.hidden = !canScrollLeft;
            if (rightBtn) rightBtn.hidden = !canScrollRight;
            if (bar) {
                bar.classList.toggle('has-more-left', canScrollLeft);
                bar.classList.toggle('has-more-right', canScrollRight);
            }
        }

        function syncChipDisabledState(isBusy) {
            const disabled = Boolean(isBusy || controller.state.busy || readHostPending());
            track.querySelectorAll('.chat-prompt').forEach(function (btn) {
                btn.disabled = disabled;
            });
        }

        function handleChipClick(item) {
            if (suppressNextClick) {
                suppressNextClick = false;
                return;
            }
            if (!controller.canTrigger(item.id)) return;
            controller.markTriggered(item.id);

            const inputEl = document.getElementById('ai-chat-input');
            if (item.mode === 'pick-province') {
                if (typeof window.openAIChat === 'function') window.openAIChat();
                if (typeof window.openChatProvincePicker === 'function') {
                    window.openChatProvincePicker();
                } else {
                    openInlineProvincePicker();
                }
                return;
            }
            if (item.mode === 'verify-product' && item.productId && typeof window.openQuickView === 'function') {
                window.openQuickView(item.productId);
                return;
            }
            if (item.mode === 'fill') {
                if (typeof window.openAIChat === 'function') window.openAIChat();
                if (inputEl) {
                    inputEl.value = item.prompt;
                    inputEl.focus();
                    inputEl.setSelectionRange(inputEl.value.length, inputEl.value.length);
                    inputEl.dispatchEvent(new Event('input', { bubbles: true }));
                }
                render();
                return;
            }
            if (typeof window.sendQuickPrompt === 'function') {
                window.sendQuickPrompt(item.prompt);
            }
            render();
        }

        function render() {
            const prevScrollLeft = track.scrollLeft;
            const suggestions = controller.getSuggestions();
            const isBusy = Boolean(controller.state.busy || readHostPending());

            // Keep Admin/CSKH quick button first, followed by contextual + base horizontal chips
            const fragment = document.createDocumentFragment();

            const adminBtn = document.createElement('button');
            adminBtn.type = 'button';
            adminBtn.className = 'quick-reply-pill chat-suggest-chip chat-suggest-chip--admin';
            adminBtn.setAttribute('data-suggest-id', 'admin-cskh');
            adminBtn.textContent = '👨‍💻 Gặp Admin / CSKH';
            adminBtn.addEventListener('click', function () {
                if (suppressNextClick) {
                    suppressNextClick = false;
                    return;
                }
                if (typeof window.escalateToAdmin === 'function') window.escalateToAdmin();
            });
            fragment.appendChild(adminBtn);

            suggestions.forEach(function (item) {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'chat-prompt quick-reply-pill chat-suggest-chip';
                if (item.id.startsWith('ctx-')) btn.classList.add('chat-suggest-chip--context');
                btn.setAttribute('data-suggest-id', item.id);
                btn.setAttribute('data-suggest-group', item.group || 'discover');
                btn.disabled = isBusy;
                btn.title = item.prompt;
                btn.textContent = item.icon + ' ' + item.label;
                btn.addEventListener('click', function () {
                    handleChipClick(item);
                });
                fragment.appendChild(btn);
            });

            track.replaceChildren(fragment);
            if (prevScrollLeft > 0) {
                track.scrollLeft = Math.min(prevScrollLeft, Math.max(0, track.scrollWidth - track.clientWidth));
            }
            requestAnimationFrame(updateScrollArrows);
        }

        // Desktop arrow buttons
        if (leftBtn && !leftBtn.dataset.bound) {
            leftBtn.dataset.bound = '1';
            leftBtn.addEventListener('click', function () {
                track.scrollBy({ left: -210, behavior: 'smooth' });
            });
        }
        if (rightBtn && !rightBtn.dataset.bound) {
            rightBtn.dataset.bound = '1';
            rightBtn.addEventListener('click', function () {
                track.scrollBy({ left: 210, behavior: 'smooth' });
            });
        }

        // Mouse wheel horizontal scroll + desktop drag scroll + keyboard arrow support
        if (!track.dataset.scrollBound) {
            track.dataset.scrollBound = '1';
            track.addEventListener('scroll', updateScrollArrows, { passive: true });
            track.addEventListener('wheel', function (e) {
                if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && track.scrollWidth > track.clientWidth) {
                    e.preventDefault();
                    track.scrollLeft += e.deltaY;
                }
            }, { passive: false });

            // Desktop mouse drag-to-scroll (touch devices use native smooth touch scroll)
            let isPointerDown = false;
            let dragStartX = 0;
            let dragStartScrollLeft = 0;
            let didDrag = false;
            track.addEventListener('mousedown', function (e) {
                if (e.button !== 0 || track.scrollWidth <= track.clientWidth) return;
                isPointerDown = true;
                didDrag = false;
                dragStartX = e.clientX;
                dragStartScrollLeft = track.scrollLeft;
            });
            window.addEventListener('mousemove', function (e) {
                if (!isPointerDown) return;
                const deltaX = e.clientX - dragStartX;
                if (!didDrag && Math.abs(deltaX) > 6) {
                    didDrag = true;
                    track.classList.add('is-dragging');
                }
                if (didDrag) {
                    track.scrollLeft = dragStartScrollLeft - deltaX;
                }
            });
            window.addEventListener('mouseup', function () {
                if (!isPointerDown) return;
                isPointerDown = false;
                if (didDrag) {
                    suppressNextClick = true;
                    setTimeout(function () { suppressNextClick = false; }, 0);
                }
                track.classList.remove('is-dragging');
            });

            track.addEventListener('keydown', function (e) {
                const chips = Array.from(track.querySelectorAll('button:not(:disabled)'));
                const idx = chips.indexOf(document.activeElement);
                if (idx === -1) return;
                if (e.key === 'ArrowRight') {
                    e.preventDefault();
                    const next = chips[(idx + 1) % chips.length];
                    if (next) { next.focus(); next.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' }); }
                } else if (e.key === 'ArrowLeft') {
                    e.preventDefault();
                    const prev = chips[(idx - 1 + chips.length) % chips.length];
                    if (prev) { prev.focus(); prev.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' }); }
                }
            });
        }

        if (typeof ResizeObserver !== 'undefined') {
            const ro = new ResizeObserver(function () {
                updateScrollArrows();
            });
            ro.observe(track);
        }

        const chatWin = document.getElementById('ai-chat-window');
        if (chatWin && typeof MutationObserver !== 'undefined') {
            const winMo = new MutationObserver(function () {
                if (!chatWin.classList.contains('hidden') && chatWin.style.display !== 'none') {
                    requestAnimationFrame(updateScrollArrows);
                }
            });
            winMo.observe(chatWin, { attributes: true, attributeFilter: ['class', 'style', 'hidden'] });
        }

        window.addEventListener('resize', updateScrollArrows, { passive: true });

        // Observe send button aria-busy to keep chips synced with loading state
        const sendBtn = document.getElementById('chat-send-button');
        if (sendBtn && typeof MutationObserver !== 'undefined') {
            const mo = new MutationObserver(function () {
                const busy = sendBtn.disabled || sendBtn.getAttribute('aria-busy') === 'true';
                controller.setBusy(busy);
                syncChipDisabledState(busy);
            });
            mo.observe(sendBtn, { attributes: true, attributeFilter: ['disabled', 'aria-busy'] });
        }

        // Mobile virtual keyboard viewport adaptation so input is never hidden
        if (window.visualViewport) {
            const syncViewport = function () {
                const vh = Math.round(window.visualViewport.height);
                document.documentElement.style.setProperty('--chat-viewport-height', vh + 'px');
            };
            window.visualViewport.addEventListener('resize', syncViewport, { passive: true });
            syncViewport();
        }

        // Auto-resize textarea up to max-height (96px)
        const chatInput = document.getElementById('ai-chat-input');
        if (chatInput && !chatInput.dataset.autoresizeBound) {
            chatInput.dataset.autoresizeBound = '1';
            const autoResize = function () {
                chatInput.style.height = 'auto';
                chatInput.style.height = Math.min(chatInput.scrollHeight, 96) + 'px';
            };
            chatInput.addEventListener('input', autoResize);
            autoResize();
        }

        function foldVietnamese(value) {
            return String(value || '')
                .toLowerCase()
                .normalize('NFD')
                .replace(/[\u0300-\u036f]/g, '')
                .replace(/[đĐ]/g, 'd')
                .trim();
        }

        function closeInlineProvincePicker() {
            const panel = document.getElementById('chat-province-picker');
            if (panel) panel.hidden = true;
        }

        function openInlineProvincePicker() {
            const win = document.getElementById('ai-chat-window');
            if (!win) return;
            let panel = document.getElementById('chat-province-picker');
            if (!panel) {
                panel = document.createElement('div');
                panel.id = 'chat-province-picker';
                panel.className = 'chat-province-picker';
                panel.setAttribute('role', 'dialog');
                panel.setAttribute('aria-label', 'Chọn tỉnh/thành phố');
                panel.innerHTML =
                    '<div class="chat-province-picker-head">' +
                        '<span class="chat-province-picker-title"><i class="fa-solid fa-location-dot" aria-hidden="true"></i> Chọn tỉnh/thành (63 địa phương)</span>' +
                        '<button type="button" class="chat-province-picker-close" aria-label="Đóng bộ chọn tỉnh/thành"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>' +
                    '</div>' +
                    '<div class="chat-province-picker-search-wrap">' +
                        '<input type="search" id="chat-province-picker-search" class="chat-province-picker-search" placeholder="Tìm tỉnh/thành (có dấu hoặc không dấu)..." autocomplete="off">' +
                    '</div>' +
                    '<div class="chat-province-picker-list" id="chat-province-picker-list"></div>';
                const suggestionsBar = win.querySelector('.chat-suggestions-bar');
                if (suggestionsBar && suggestionsBar.parentNode) {
                    suggestionsBar.parentNode.insertBefore(panel, suggestionsBar);
                } else {
                    win.appendChild(panel);
                }
                panel.querySelector('.chat-province-picker-close')?.addEventListener('click', closeInlineProvincePicker);
                panel.addEventListener('keydown', function (ev) {
                    if (ev.key === 'Escape') {
                        ev.stopPropagation();
                        closeInlineProvincePicker();
                    }
                });
                const searchInput = panel.querySelector('#chat-province-picker-search');
                searchInput?.addEventListener('input', function () {
                    renderProvincePickerList(searchInput.value);
                });
            }
            panel.hidden = false;
            const searchInput = panel.querySelector('#chat-province-picker-search');
            if (searchInput) {
                searchInput.value = '';
                renderProvincePickerList('');
                setTimeout(function () { searchInput.focus(); }, 30);
            }
        }

        function renderProvincePickerList(rawQuery) {
            const listEl = document.getElementById('chat-province-picker-list');
            if (!listEl) return;
            const query = foldVietnamese(rawQuery);
            const registry = typeof window !== 'undefined' ? window.OCOPProvinceRegistry : null;
            const provinces = Array.isArray(registry?.provinces) ? registry.provinces : [];
            const frag = document.createDocumentFragment();

            if (!query || foldVietnamese('toàn quốc việt nam 63 tỉnh').includes(query)) {
                const allBtn = document.createElement('button');
                allBtn.type = 'button';
                allBtn.className = 'chat-province-picker-item is-nationwide';
                allBtn.textContent = '🌏 Toàn quốc (tất cả 63 tỉnh/thành)';
                allBtn.addEventListener('click', function () {
                    closeInlineProvincePicker();
                    controller.setContext({ selectedProvince: '' });
                    render();
                    if (typeof window.sendQuickPrompt === 'function') {
                        window.sendQuickPrompt('Tìm sản phẩm OCOP nổi bật trên toàn quốc');
                    }
                });
                frag.appendChild(allBtn);
            }

            const matches = provinces.filter(function (prov) {
                if (!query) return true;
                const haystack = foldVietnamese([prov.canonicalName, prov.shortName, ...(prov.aliases || [])].join(' '));
                return haystack.includes(query);
            });

            if (!matches.length) {
                const empty = document.createElement('p');
                empty.className = 'chat-province-picker-empty';
                empty.textContent = 'Không tìm thấy tỉnh/thành phù hợp.';
                frag.appendChild(empty);
            } else {
                matches.forEach(function (prov) {
                    const btn = document.createElement('button');
                    btn.type = 'button';
                    btn.className = 'chat-province-picker-item';
                    btn.textContent = '📍 ' + prov.canonicalName;
                    btn.addEventListener('click', function () {
                        closeInlineProvincePicker();
                        controller.setContext({ selectedProvince: prov.canonicalName });
                        render();
                        if (typeof window.sendQuickPrompt === 'function') {
                            window.sendQuickPrompt('Đặc sản OCOP ' + prov.canonicalName);
                        }
                    });
                    frag.appendChild(btn);
                });
            }
            listEl.replaceChildren(frag);
        }

        if (typeof window !== 'undefined') {
            window.openChatProvincePicker = openInlineProvincePicker;
            window.closeChatProvincePicker = closeInlineProvincePicker;
        }

        render();

        const instance = {
            render: render,
            setContext: function (partial) {
                controller.setContext(partial);
                render();
            },
            setPending: function (isPending) {
                controller.setBusy(Boolean(isPending));
                syncChipDisabledState(Boolean(isPending));
            },
            updateScrollArrows: updateScrollArrows,
            getSuggestions: controller.getSuggestions
        };
        track._ocopSuggestionsInstance = instance;
        return instance;
    }

    if (typeof document !== 'undefined') {
        const init = function () {
            const instance = mountBrowserBar();
            if (instance && typeof window !== 'undefined') {
                window.OcopChatSuggestionsUI = instance;
            }
        };
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', init, { once: true });
        } else {
            init();
        }
    }

    return {
        BASE_SUGGESTIONS: BASE_SUGGESTIONS,
        buildContextualSuggestions: buildContextualSuggestions,
        createController: createController,
        mountBrowserBar: mountBrowserBar
    };
}));
