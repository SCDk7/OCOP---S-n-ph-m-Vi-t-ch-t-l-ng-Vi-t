(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.OcopProductGallery = factory();
    }
}(typeof globalThis !== 'undefined' ? globalThis : window, function () {
    'use strict';

    const KIND_LABELS = {
        vi: {
            product: 'Ảnh sản phẩm',
            packaging: 'Bao bì & nhãn',
            ingredients: 'Nguyên liệu',
            process: 'Quy trình sản xuất',
            origin: 'Vùng nguyên liệu',
            'video-intro': 'Video giới thiệu',
            'video-process': 'Video sản xuất',
            'video-packing': 'Video đóng gói',
            'video-review': 'Trải nghiệm thực tế',
            video: 'Video sản phẩm'
        },
        en: {
            product: 'Product photo',
            packaging: 'Packaging & label',
            ingredients: 'Ingredients',
            process: 'Production process',
            origin: 'Origin & region',
            'video-intro': 'Intro video',
            'video-process': 'Production video',
            'video-packing': 'Packing & shipping',
            'video-review': 'Customer experience',
            video: 'Product video'
        }
    };

    function isVideoUrl(url) {
        return /\.(?:mp4|webm|ogg|mov)(?:[?#].*)?$/i.test(String(url || '').trim())
            || /(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/|vimeo\.com\/)/i.test(String(url || '').trim());
    }

    function toSafeEmbedUrl(url) {
        const raw = String(url || '').trim();
        const ytMatch = raw.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{6,15})/);
        if (ytMatch) {
            return 'https://www.youtube-nocookie.com/embed/' + ytMatch[1] + '?rel=0&autoplay=0';
        }
        const vimeoMatch = raw.match(/vimeo\.com\/(?:video\/)?(\d{5,12})/);
        if (vimeoMatch) {
            return 'https://player.vimeo.com/video/' + vimeoMatch[1] + '?autoplay=0';
        }
        return null;
    }

    function getKindLabel(kind, language) {
        if (!kind) return '';
        const dict = KIND_LABELS[language === 'en' ? 'en' : 'vi'] || KIND_LABELS.vi;
        return dict[kind] || '';
    }

    function normalizeMediaEntry(entry, fallbackAlt, fallbackPoster) {
        if (!entry) return null;
        if (typeof entry === 'string') {
            const src = entry.trim();
            if (!src) return null;
            const isVid = isVideoUrl(src);
            return {
                type: isVid ? 'video' : 'image',
                src: src,
                poster: isVid ? (fallbackPoster || '') : src,
                thumb: isVid ? (fallbackPoster || '') : src,
                alt: fallbackAlt || '',
                caption: '',
                kind: isVid ? 'video' : 'product',
                mimeType: ''
            };
        }
        if (typeof entry !== 'object') return null;
        const src = String(entry.src || entry.url || '').trim();
        if (!src) return null;
        const type = entry.type === 'video' || (!entry.type && isVideoUrl(src)) ? 'video' : 'image';
        return {
            type: type,
            src: src,
            poster: String(entry.poster || entry.thumb || (type === 'image' ? src : fallbackPoster || '')).trim(),
            thumb: String(entry.thumb || entry.poster || (type === 'image' ? src : fallbackPoster || '')).trim(),
            alt: String(entry.alt || entry.caption || fallbackAlt || '').trim(),
            caption: String(entry.caption || '').trim(),
            kind: String(entry.kind || (type === 'video' ? 'video' : 'product')).trim(),
            mimeType: String(entry.mimeType || '').trim()
        };
    }

    function normalizeProductMedia(product, options) {
        if (!product || typeof product !== 'object') return [];
        const opts = options || {};
        const fallbackAlt = String(opts.productName || product.name || 'Sản phẩm OCOP').trim();
        const fallbackPoster = String(product.img || '').trim();
        const items = [];
        const seen = new Set();

        function pushItem(raw) {
            const item = normalizeMediaEntry(raw, fallbackAlt, fallbackPoster);
            if (!item || !item.src) return;
            const key = item.type + '|' + item.src;
            if (seen.has(key)) return;
            seen.add(key);
            items.push(item);
        }

        // Primary product image first if present (supports both .img and .image)
        if (product.img) {
            pushItem({ type: 'image', src: product.img, alt: fallbackAlt, kind: 'product' });
        }
        if (product.image) {
            pushItem({ type: 'image', src: product.image, alt: fallbackAlt, kind: 'product' });
        }

        // Explicit product.media array
        if (Array.isArray(product.media)) {
            product.media.forEach(pushItem);
        }

        // Additional images / gallery arrays
        if (Array.isArray(product.images)) {
            product.images.forEach(pushItem);
        }
        if (Array.isArray(product.gallery)) {
            product.gallery.forEach(pushItem);
        }

        // Single video or videos array
        if (product.video) {
            pushItem(typeof product.video === 'string'
                ? { type: 'video', src: product.video, poster: fallbackPoster, kind: 'video-intro' }
                : Object.assign({ type: 'video', poster: fallbackPoster, kind: 'video-intro' }, product.video));
        }
        if (Array.isArray(product.videos)) {
            product.videos.forEach(function (v) {
                pushItem(typeof v === 'string'
                    ? { type: 'video', src: v, poster: fallbackPoster, kind: 'video-intro' }
                    : Object.assign({ type: 'video', poster: fallbackPoster, kind: 'video-intro' }, v));
            });
        }

        // Optional external media registry map (extensible without modifying data.js)
        const externalMap = opts.mediaMap || (typeof window !== 'undefined' && window.OCOP_PRODUCT_MEDIA_MAP) || null;
        if (externalMap && typeof externalMap === 'object') {
            const extra = externalMap[product.id] || (product.productCode ? externalMap[product.productCode] : null);
            if (Array.isArray(extra)) {
                extra.forEach(pushItem);
            }
        }

        return items;
    }

    function createGalleryController(items) {
        const list = Array.isArray(items) ? items.slice() : [];
        let activeIndex = 0;

        function getCount() {
            return list.length;
        }

        function getIndex() {
            return activeIndex;
        }

        function getCurrent() {
            return list[activeIndex] || null;
        }

        function goTo(index) {
            if (!list.length) return null;
            const len = list.length;
            activeIndex = ((index % len) + len) % len;
            return list[activeIndex];
        }

        function next() {
            return goTo(activeIndex + 1);
        }

        function prev() {
            return goTo(activeIndex - 1);
        }

        return {
            items: list,
            getCount: getCount,
            getIndex: getIndex,
            getCurrent: getCurrent,
            goTo: goTo,
            next: next,
            prev: prev
        };
    }

    let activeInstance = null;

    function releaseVideoResources(rootEl) {
        if (!rootEl) return;
        rootEl.querySelectorAll('video').forEach(function (video) {
            try {
                video.pause();
                video.removeAttribute('src');
                video.querySelectorAll('source').forEach(function (srcEl) { srcEl.remove(); });
                video.load();
            } catch (_) {}
        });
        rootEl.querySelectorAll('iframe[data-ocop-video-embed]').forEach(function (iframe) {
            try {
                iframe.src = 'about:blank';
                iframe.remove();
            } catch (_) {}
        });
    }

    function destroy() {
        if (activeInstance && typeof activeInstance.cleanup === 'function') {
            activeInstance.cleanup();
        }
        activeInstance = null;
    }

    function mount(container, product, options) {
        if (typeof document === 'undefined' || !container) return null;
        destroy();

        const opts = options || {};
        const language = opts.language || 'vi';
        const productName = String(opts.productName || product?.name || 'Sản phẩm OCOP').trim();
        const badgeText = String(opts.badgeText || '').trim();
        const items = normalizeProductMedia(product, { productName: productName, mediaMap: opts.mediaMap });
        const ctrl = createGalleryController(items);
        const hasMultiple = ctrl.getCount() > 1;

        container.classList.add('ocop-gallery');
        container.innerHTML = '';

        const stageWrap = document.createElement('div');
        stageWrap.className = 'ocop-gallery-stage';

        if (badgeText) {
            const badge = document.createElement('span');
            badge.className = 'ocop-gallery-badge';
            badge.textContent = badgeText;
            stageWrap.appendChild(badge);
        }

        const mediaViewport = document.createElement('div');
        mediaViewport.className = 'ocop-gallery-viewport';
        stageWrap.appendChild(mediaViewport);

        const zoomBtn = document.createElement('button');
        zoomBtn.type = 'button';
        zoomBtn.className = 'ocop-gallery-zoom-btn';
        zoomBtn.setAttribute('aria-label', language === 'en' ? 'Zoom image' : 'Phóng to ảnh');
        zoomBtn.title = language === 'en' ? 'Zoom image' : 'Phóng to ảnh';
        zoomBtn.innerHTML = '<i class="fa-solid fa-magnifying-glass-plus" aria-hidden="true"></i>';
        stageWrap.appendChild(zoomBtn);

        const captionEl = document.createElement('span');
        captionEl.className = 'ocop-gallery-caption';
        captionEl.hidden = true;
        stageWrap.appendChild(captionEl);

        const counterEl = document.createElement('span');
        counterEl.className = 'ocop-gallery-counter';
        counterEl.setAttribute('aria-live', 'polite');
        counterEl.hidden = !hasMultiple;
        stageWrap.appendChild(counterEl);

        const prevBtn = document.createElement('button');
        prevBtn.type = 'button';
        prevBtn.className = 'ocop-gallery-nav is-prev';
        prevBtn.setAttribute('aria-label', language === 'en' ? 'Previous media' : 'Ảnh trước');
        prevBtn.innerHTML = '<i class="fa-solid fa-chevron-left" aria-hidden="true"></i>';
        prevBtn.hidden = !hasMultiple;
        stageWrap.appendChild(prevBtn);

        const nextBtn = document.createElement('button');
        nextBtn.type = 'button';
        nextBtn.className = 'ocop-gallery-nav is-next';
        nextBtn.setAttribute('aria-label', language === 'en' ? 'Next media' : 'Ảnh tiếp theo');
        nextBtn.innerHTML = '<i class="fa-solid fa-chevron-right" aria-hidden="true"></i>';
        nextBtn.hidden = !hasMultiple;
        stageWrap.appendChild(nextBtn);

        container.appendChild(stageWrap);

        // Thumbnail strip row with Shopee-style desktop left/right scroll arrows (shown only when > 1 item)
        const thumbsRow = document.createElement('div');
        thumbsRow.className = 'ocop-gallery-thumbs-row';
        thumbsRow.hidden = !hasMultiple;

        const thumbPrevBtn = document.createElement('button');
        thumbPrevBtn.type = 'button';
        thumbPrevBtn.className = 'ocop-thumb-nav is-prev';
        thumbPrevBtn.setAttribute('aria-label', language === 'en' ? 'Scroll thumbnails left' : 'Cuộn ảnh thu nhỏ sang trái');
        thumbPrevBtn.innerHTML = '<i class="fa-solid fa-chevron-left" aria-hidden="true"></i>';
        thumbPrevBtn.hidden = true;

        const thumbNextBtn = document.createElement('button');
        thumbNextBtn.type = 'button';
        thumbNextBtn.className = 'ocop-thumb-nav is-next';
        thumbNextBtn.setAttribute('aria-label', language === 'en' ? 'Scroll thumbnails right' : 'Cuộn ảnh thu nhỏ sang phải');
        thumbNextBtn.innerHTML = '<i class="fa-solid fa-chevron-right" aria-hidden="true"></i>';
        thumbNextBtn.hidden = true;

        const thumbsWrap = document.createElement('div');
        thumbsWrap.className = 'ocop-gallery-thumbs';
        thumbsWrap.setAttribute('role', 'tablist');
        thumbsWrap.setAttribute('aria-label', language === 'en' ? 'Product media thumbnails' : 'Danh sách ảnh và video sản phẩm');

        const thumbButtons = [];
        if (hasMultiple) {
            items.forEach(function (item, idx) {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'ocop-gallery-thumb' + (item.type === 'video' ? ' is-video' : '');
                btn.setAttribute('role', 'tab');
                btn.setAttribute('aria-selected', idx === 0 ? 'true' : 'false');
                btn.setAttribute('aria-label', (item.type === 'video' ? 'Video ' : 'Ảnh ') + (idx + 1) + ' / ' + items.length);

                const img = document.createElement('img');
                img.src = item.thumb || item.poster || product.img || product.image || 'assets/ocop-logo.svg';
                img.alt = item.alt || productName;
                img.loading = 'lazy';
                img.decoding = 'async';
                img.onerror = function () {
                    this.onerror = null;
                    this.src = 'assets/ocop-logo.svg';
                };
                btn.appendChild(img);

                if (item.type === 'video') {
                    const playBadge = document.createElement('span');
                    playBadge.className = 'ocop-gallery-thumb-play';
                    playBadge.setAttribute('aria-hidden', 'true');
                    playBadge.innerHTML = '<i class="fa-solid fa-play"></i>';
                    btn.appendChild(playBadge);

                    const videoTag = document.createElement('span');
                    videoTag.className = 'ocop-gallery-thumb-video-tag';
                    videoTag.textContent = 'VIDEO';
                    btn.appendChild(videoTag);
                }

                btn.addEventListener('click', function () {
                    renderSlide(idx);
                });
                thumbButtons.push(btn);
                thumbsWrap.appendChild(btn);
            });
        }

        function updateThumbArrows() {
            if (!hasMultiple) return;
            const maxScroll = Math.max(0, thumbsWrap.scrollWidth - thumbsWrap.clientWidth);
            const hasOverflow = maxScroll > 4;
            thumbPrevBtn.hidden = !hasOverflow || thumbsWrap.scrollLeft <= 4;
            thumbNextBtn.hidden = !hasOverflow || thumbsWrap.scrollLeft >= maxScroll - 4;
        }

        thumbPrevBtn.addEventListener('click', function () {
            thumbsWrap.scrollBy({ left: -180, behavior: 'smooth' });
        });
        thumbNextBtn.addEventListener('click', function () {
            thumbsWrap.scrollBy({ left: 180, behavior: 'smooth' });
        });
        thumbsWrap.addEventListener('scroll', updateThumbArrows, { passive: true });
        if (typeof window !== 'undefined') {
            window.addEventListener('resize', updateThumbArrows, { passive: true });
        }

        thumbsRow.appendChild(thumbPrevBtn);
        thumbsRow.appendChild(thumbsWrap);
        thumbsRow.appendChild(thumbNextBtn);
        container.appendChild(thumbsRow);
        if (typeof requestAnimationFrame === 'function') {
            requestAnimationFrame(updateThumbArrows);
        }

        // Lightbox zoom overlay
        let lightboxEl = null;
        let lightboxZoomed = false;

        function closeLightbox() {
            if (!lightboxEl) return;
            lightboxEl.remove();
            lightboxEl = null;
            lightboxZoomed = false;
        }

        function openLightbox(item) {
            if (!item || item.type !== 'image') return;
            closeLightbox();
            lightboxZoomed = false;

            lightboxEl = document.createElement('div');
            lightboxEl.id = 'ocop-gallery-lightbox';
            lightboxEl.className = 'ocop-gallery-lightbox';
            lightboxEl.setAttribute('role', 'dialog');
            lightboxEl.setAttribute('aria-modal', 'true');
            lightboxEl.setAttribute('aria-label', item.alt || productName);

            const closeBtn = document.createElement('button');
            closeBtn.type = 'button';
            closeBtn.className = 'ocop-lightbox-close';
            closeBtn.setAttribute('aria-label', language === 'en' ? 'Close zoom view' : 'Đóng chế độ phóng to');
            closeBtn.innerHTML = '<i class="fa-solid fa-xmark" aria-hidden="true"></i>';
            closeBtn.addEventListener('click', closeLightbox);

            const zoomToggleBtn = document.createElement('button');
            zoomToggleBtn.type = 'button';
            zoomToggleBtn.className = 'ocop-lightbox-zoom-toggle';
            zoomToggleBtn.setAttribute('aria-label', language === 'en' ? 'Toggle zoom level' : 'Phóng to / Thu nhỏ');
            zoomToggleBtn.innerHTML = '<i class="fa-solid fa-magnifying-glass-plus" aria-hidden="true"></i>';

            const imgWrap = document.createElement('div');
            imgWrap.className = 'ocop-lightbox-stage';

            const fullImg = document.createElement('img');
            fullImg.src = item.src;
            fullImg.alt = item.alt || productName;
            fullImg.className = 'ocop-lightbox-img';
            fullImg.onerror = function () {
                this.onerror = null;
                this.src = 'assets/ocop-logo.svg';
            };

            function toggleZoom() {
                lightboxZoomed = !lightboxZoomed;
                fullImg.classList.toggle('is-zoomed', lightboxZoomed);
                zoomToggleBtn.innerHTML = lightboxZoomed
                    ? '<i class="fa-solid fa-magnifying-glass-minus" aria-hidden="true"></i>'
                    : '<i class="fa-solid fa-magnifying-glass-plus" aria-hidden="true"></i>';
            }

            fullImg.addEventListener('click', function (e) {
                e.stopPropagation();
                toggleZoom();
            });
            zoomToggleBtn.addEventListener('click', function (e) {
                e.stopPropagation();
                toggleZoom();
            });

            imgWrap.appendChild(fullImg);
            lightboxEl.appendChild(closeBtn);
            lightboxEl.appendChild(zoomToggleBtn);

            if (hasMultiple) {
                const lbPrev = document.createElement('button');
                lbPrev.type = 'button';
                lbPrev.className = 'ocop-lightbox-nav is-prev';
                lbPrev.setAttribute('aria-label', language === 'en' ? 'Previous image' : 'Ảnh trước');
                lbPrev.innerHTML = '<i class="fa-solid fa-chevron-left" aria-hidden="true"></i>';
                lbPrev.addEventListener('click', function (e) {
                    e.stopPropagation();
                    const prevItem = ctrl.prev();
                    renderSlide(ctrl.getIndex());
                    if (prevItem && prevItem.type === 'image') openLightbox(prevItem);
                    else closeLightbox();
                });

                const lbNext = document.createElement('button');
                lbNext.type = 'button';
                lbNext.className = 'ocop-lightbox-nav is-next';
                lbNext.setAttribute('aria-label', language === 'en' ? 'Next image' : 'Ảnh tiếp theo');
                lbNext.innerHTML = '<i class="fa-solid fa-chevron-right" aria-hidden="true"></i>';
                lbNext.addEventListener('click', function (e) {
                    e.stopPropagation();
                    const nextItem = ctrl.next();
                    renderSlide(ctrl.getIndex());
                    if (nextItem && nextItem.type === 'image') openLightbox(nextItem);
                    else closeLightbox();
                });

                const lbCounter = document.createElement('span');
                lbCounter.className = 'ocop-lightbox-counter';
                lbCounter.textContent = (ctrl.getIndex() + 1) + ' / ' + ctrl.getCount();

                lightboxEl.appendChild(lbPrev);
                lightboxEl.appendChild(lbNext);
                lightboxEl.appendChild(lbCounter);
            }

            lightboxEl.appendChild(imgWrap);
            lightboxEl.addEventListener('click', function (e) {
                if (e.target === lightboxEl || e.target === imgWrap) closeLightbox();
            });
            document.body.appendChild(lightboxEl);
        }

        function renderSlide(index) {
            // Stop and release any active video before switching slides
            releaseVideoResources(mediaViewport);

            const item = ctrl.goTo(index);
            if (!item) return;

            mediaViewport.innerHTML = '';

            if (item.type === 'video') {
                zoomBtn.hidden = true;
                const embedUrl = toSafeEmbedUrl(item.src);
                if (embedUrl) {
                    // Lazy-load embed only when user clicks play overlay (no autoplay audio)
                    const posterBox = document.createElement('div');
                    posterBox.className = 'ocop-gallery-video-poster';
                    const posterImg = document.createElement('img');
                    posterImg.src = item.poster || product.img || 'assets/ocop-logo.svg';
                    posterImg.alt = item.alt || productName;
                    posterImg.className = 'ocop-gallery-main-img';
                    posterBox.appendChild(posterImg);

                    const playBtn = document.createElement('button');
                    playBtn.type = 'button';
                    playBtn.className = 'ocop-gallery-video-play-cta';
                    playBtn.setAttribute('aria-label', language === 'en' ? 'Load and play video' : 'Tải và phát video sản phẩm');
                    playBtn.innerHTML = '<i class="fa-solid fa-play" aria-hidden="true"></i><span>' + (language === 'en' ? 'Play video' : 'Xem video') + '</span>';
                    playBtn.addEventListener('click', function () {
                        const iframe = document.createElement('iframe');
                        iframe.dataset.ocopVideoEmbed = '1';
                        iframe.src = embedUrl;
                        iframe.className = 'ocop-gallery-video-frame';
                        iframe.title = item.alt || productName;
                        iframe.setAttribute('allow', 'accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen');
                        iframe.setAttribute('allowfullscreen', '');
                        mediaViewport.replaceChildren(iframe);
                    });
                    posterBox.appendChild(playBtn);
                    mediaViewport.appendChild(posterBox);
                } else {
                    // Native HTML5 video: lazy metadata load, user-initiated playback (no autoplay audio)
                    const video = document.createElement('video');
                    video.className = 'ocop-gallery-video';
                    video.controls = true;
                    video.playsInline = true;
                    video.preload = 'none';
                    video.autoplay = false;
                    if (item.poster) video.poster = item.poster;
                    const source = document.createElement('source');
                    source.src = item.src;
                    if (item.mimeType) source.type = item.mimeType;
                    video.appendChild(source);
                    mediaViewport.appendChild(video);
                }
            } else {
                zoomBtn.hidden = false;
                const img = document.createElement('img');
                img.src = item.src;
                img.alt = item.alt || productName;
                img.className = 'ocop-gallery-main-img';
                img.decoding = 'async';
                img.onerror = function () {
                    this.onerror = null;
                    this.src = 'assets/ocop-logo.svg';
                };
                img.addEventListener('click', function () {
                    openLightbox(item);
                });
                mediaViewport.appendChild(img);
            }

            const captionText = item.caption || getKindLabel(item.kind, language);
            if (captionText && (hasMultiple || item.type === 'video' || item.caption)) {
                captionEl.textContent = captionText;
                captionEl.hidden = false;
            } else {
                captionEl.hidden = true;
            }

            if (hasMultiple) {
                counterEl.textContent = (ctrl.getIndex() + 1) + ' / ' + ctrl.getCount();
                thumbButtons.forEach(function (btn, idx) {
                    const active = idx === ctrl.getIndex();
                    btn.classList.toggle('is-active', active);
                    btn.setAttribute('aria-selected', String(active));
                    if (active && typeof btn.scrollIntoView === 'function') {
                        btn.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' });
                    }
                });
            }
        }

        prevBtn.addEventListener('click', function () {
            renderSlide(ctrl.getIndex() - 1);
        });
        nextBtn.addEventListener('click', function () {
            renderSlide(ctrl.getIndex() + 1);
        });
        zoomBtn.addEventListener('click', function () {
            const current = ctrl.getCurrent();
            if (current && current.type === 'image') openLightbox(current);
        });

        // Mobile touch swipe support on stage
        let touchStartX = 0;
        let touchStartY = 0;
        let trackingTouch = false;
        stageWrap.addEventListener('touchstart', function (e) {
            if (!hasMultiple || e.touches.length !== 1) return;
            touchStartX = e.touches[0].clientX;
            touchStartY = e.touches[0].clientY;
            trackingTouch = true;
        }, { passive: true });
        stageWrap.addEventListener('touchend', function (e) {
            if (!trackingTouch || !e.changedTouches.length) return;
            trackingTouch = false;
            const dx = e.changedTouches[0].clientX - touchStartX;
            const dy = e.changedTouches[0].clientY - touchStartY;
            if (Math.abs(dx) >= 40 && Math.abs(dx) > Math.abs(dy)) {
                if (dx < 0) renderSlide(ctrl.getIndex() + 1);
                else renderSlide(ctrl.getIndex() - 1);
            }
        }, { passive: true });

        // Keyboard ArrowLeft / ArrowRight & Escape
        function onKeyDown(e) {
            if (e.key === 'Escape' && lightboxEl) {
                e.preventDefault();
                e.stopPropagation();
                closeLightbox();
                return;
            }
            if (!hasMultiple) return;
            const tag = (document.activeElement?.tagName || '').toLowerCase();
            if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
            if (e.key === 'ArrowRight') {
                e.preventDefault();
                renderSlide(ctrl.getIndex() + 1);
                if (lightboxEl) {
                    const curr = ctrl.getCurrent();
                    if (curr && curr.type === 'image') openLightbox(curr);
                    else closeLightbox();
                }
            } else if (e.key === 'ArrowLeft') {
                e.preventDefault();
                renderSlide(ctrl.getIndex() - 1);
                if (lightboxEl) {
                    const curr = ctrl.getCurrent();
                    if (curr && curr.type === 'image') openLightbox(curr);
                    else closeLightbox();
                }
            }
        }
        document.addEventListener('keydown', onKeyDown, true);

        renderSlide(0);

        const api = {
            controller: ctrl,
            goTo: renderSlide,
            next: function () { renderSlide(ctrl.getIndex() + 1); },
            prev: function () { renderSlide(ctrl.getIndex() - 1); },
            openZoom: function () {
                const curr = ctrl.getCurrent();
                if (curr && curr.type === 'image') openLightbox(curr);
            },
            closeZoom: closeLightbox,
            cleanup: function () {
                releaseVideoResources(mediaViewport);
                closeLightbox();
                document.removeEventListener('keydown', onKeyDown, true);
                if (typeof window !== 'undefined') {
                    window.removeEventListener('resize', updateThumbArrows);
                }
            }
        };
        activeInstance = api;
        return api;
    }

    function hydratePublicMediaMap() {
        if (typeof window === 'undefined' || typeof fetch !== 'function') return Promise.resolve({});
        const endpoint = typeof window.getAIEndpoint === 'function'
            ? window.getAIEndpoint('/api/product-media')
            : '/api/product-media';
        return fetch(endpoint, { headers: { Accept: 'application/json' } })
            .then(function (res) { return res.ok ? res.json() : null; })
            .then(function (body) {
                if (body && body.media && typeof body.media === 'object') {
                    window.OCOP_PRODUCT_MEDIA_MAP = body.media;
                    return body.media;
                }
                return {};
            })
            .catch(function () { return {}; });
    }

    if (typeof window !== 'undefined' && typeof document !== 'undefined') {
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', function () { hydratePublicMediaMap(); }, { once: true });
        } else {
            hydratePublicMediaMap();
        }
    }

    return {
        KIND_LABELS: KIND_LABELS,
        isVideoUrl: isVideoUrl,
        toSafeEmbedUrl: toSafeEmbedUrl,
        normalizeProductMedia: normalizeProductMedia,
        createGalleryController: createGalleryController,
        releaseVideoResources: releaseVideoResources,
        hydratePublicMediaMap: hydratePublicMediaMap,
        mount: mount,
        destroy: destroy
    };
}));
