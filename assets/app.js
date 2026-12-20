/* Napsugár Virágbolt – oldal működése */
(() => {
    'use strict';

    const $ = (s, r = document) => r.querySelector(s);
    const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    // A képek listáját a build script (scripts/build.py) írja az index.html-be.
    let MEDIA = { slideshow: [], gallery: [], holiday: [], about: null };
    try { Object.assign(MEDIA, JSON.parse($('#media').textContent)); } catch (e) { /* üres marad */ }

    /* =====================================================
       Nyelv (HU / SK)
       ===================================================== */
    const T = {
        hu: {
            title: 'Napsugár Virágbolt | Virágüzlet Udvard / Dvory nad Žitavou',
            desc: 'Napsugár Virágbolt Udvard / Dvory nad Žitavou – egyedi virágcsokrok, gyászdíszek és kompozíciók minden alkalomra helyi virágüzletünkben.',
            photo: 'Napsugár Virágbolt – fotó',
            holiday: 'Ünnepi nyitvatartás',
            zoom: 'Kép nagyítása',
            slide: '{n}. kép',
            sending: 'Küldés…',
            sent: 'Köszönjük! Üzenetét megkaptuk, hamarosan válaszolunk.',
            error: 'Hiba történt a küldéskor. Kérjük, próbálja újra, vagy hívjon minket telefonon.',
            captcha: 'Kérjük, igazolja, hogy nem robot (captcha).',
            empty: 'Hamarosan új képekkel jelentkezünk.'
        },
        sk: {
            title: 'Kvetinárstvo Napsugár | Dvory nad Žitavou',
            desc: 'Kvetinárstvo Napsugár Dvory nad Žitavou – jedinečné kytice, smútočné vence a kompozície na každú príležitosť v našom miestnom kvetinárstve.',
            photo: 'Kvetinárstvo Napsugár – fotka',
            holiday: 'Sviatočné otváracie hodiny',
            zoom: 'Zväčšiť obrázok',
            slide: 'Obrázok {n}',
            sending: 'Odosielam…',
            sent: 'Ďakujeme! Vašu správu sme dostali, čoskoro odpovieme.',
            error: 'Pri odosielaní nastala chyba. Skúste to znova alebo nám zavolajte.',
            captcha: 'Prosím, potvrďte, že nie ste robot (captcha).',
            empty: 'Čoskoro pridáme nové fotky.'
        }
    };
    let lang = 'hu';
    const t = (key, n) => (T[lang][key] || T.hu[key] || '').replace('{n}', n);
    const langListeners = [];
    const onLang = (fn) => { langListeners.push(fn); fn(); };

    function applyLang(next, remember) {
        lang = next === 'sk' ? 'sk' : 'hu';
        document.documentElement.lang = lang;
        $$('[data-sk]').forEach((el) => {
            if (el.dataset.hu === undefined) el.dataset.hu = el.textContent.trim();
            el.textContent = lang === 'sk' ? el.dataset.sk : el.dataset.hu;
        });
        $$('[data-sk-aria-label]').forEach((el) => {
            if (el.dataset.huAriaLabel === undefined) el.dataset.huAriaLabel = el.getAttribute('aria-label') || '';
            el.setAttribute('aria-label', lang === 'sk' ? el.dataset.skAriaLabel : el.dataset.huAriaLabel);
        });
        $$('.lang__btn').forEach((b) => {
            const on = b.dataset.lang === lang;
            b.classList.toggle('is-active', on);
            b.setAttribute('aria-pressed', String(on));
        });
        document.title = t('title');
        const meta = $('meta[name="description"]');
        if (meta) meta.content = t('desc');
        langListeners.forEach((fn) => fn());
        // Csak akkor mentjük, ha a látogató maga választott nyelvet.
        if (remember) {
            try { localStorage.setItem('lang', lang); } catch (e) { /* privát mód */ }
        }
    }

    function initialLang() {
        const q = new URLSearchParams(location.search).get('lang');
        if (q === 'sk' || q === 'hu') return q;
        try {
            const saved = localStorage.getItem('lang');
            if (saved) return saved;
        } catch (e) { /* nincs localStorage */ }
        return (navigator.language || '').toLowerCase().startsWith('sk') ? 'sk' : 'hu';
    }

    /* =====================================================
       Képek segédfüggvényei
       ===================================================== */

    // Ha a fájlnév beszédes (pl. „rozsacsokor.jpg”), az lesz az alt szöveg.
    function nameToAlt(name) {
        const n = String(name || '')
            .replace(/[-_.]+/g, ' ')
            .replace(/\b(img|dsc|dscn|dscf|pxl|photo|image|foto|kep|whatsapp|screenshot|new|edited|copy|final|uj)\b/gi, ' ')
            .replace(/\d+/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
        return /\p{L}{3,}/u.test(n) ? n.charAt(0).toUpperCase() + n.slice(1) : null;
    }

    function makeImg(v, { sizes, alt = '', eager = false } = {}) {
        const img = new Image();
        img.decoding = 'async';
        img.loading = eager ? 'eager' : 'lazy';
        img.width = v.w;
        img.height = v.h;
        img.alt = alt;
        img.className = 'fade-img';
        if (sizes) img.sizes = sizes;
        img.srcset = v.srcset;
        img.src = v.src;
        const done = () => img.classList.add('is-loaded');
        if (img.complete && img.naturalWidth) done();
        else {
            img.addEventListener('load', done, { once: true });
            img.addEventListener('error', done, { once: true });
        }
        return img;
    }

    /* =====================================================
       Lightbox (kattintásra nagyítás)
       ===================================================== */
    const Lightbox = (() => {
        const dlg = $('#lightbox');
        const stage = $('#lbStage');
        const count = $('#lbCount');
        const prevBtn = $('#lbPrev');
        const nextBtn = $('#lbNext');
        let img = $('#lbImg');
        let list = [];
        let idx = 0;
        let zoomed = false;
        const ZOOM = 2.5;

        function available() {
            const cs = getComputedStyle(stage);
            return {
                w: stage.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight),
                h: stage.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom)
            };
        }

        function setSize(w, h) {
            img.style.width = w + 'px';
            img.style.height = h + 'px';
            img.sizes = Math.round(w) + 'px';
        }

        function layout() {
            const v = list[idx].v;
            stage.classList.remove('is-zoomed');
            zoomed = false;
            const a = available();
            const s = Math.min(a.w / v.w, a.h / v.h);
            setSize(Math.max(1, Math.round(v.w * s)), Math.max(1, Math.round(v.h * s)));
        }

        function zoomAt(clientX, clientY) {
            const r = img.getBoundingClientRect();
            const rx = (clientX - r.left) / r.width;
            const ry = (clientY - r.top) / r.height;
            const zw = Math.round(r.width * ZOOM);
            const zh = Math.round(r.height * ZOOM);
            stage.classList.add('is-zoomed');
            zoomed = true;
            setSize(zw, zh);
            const sr = stage.getBoundingClientRect();
            stage.scrollLeft = rx * zw - (clientX - sr.left);
            stage.scrollTop = ry * zh - (clientY - sr.top);
        }

        function preload(i) {
            const it = list[(i + list.length) % list.length];
            if (!it) return;
            const p = new Image();
            const a = available();
            p.sizes = Math.round(Math.min(a.w, a.h * it.v.w / it.v.h)) + 'px';
            p.srcset = it.v.srcset;
        }

        function render() {
            const it = list[idx];
            const el = new Image();
            el.decoding = 'async';
            el.alt = it.alt();
            el.draggable = false;
            el.style.backgroundImage = `url("${it.v.lqip}")`;
            el.classList.add('is-loading');
            el.addEventListener('load', () => {
                el.classList.remove('is-loading');
                el.style.backgroundImage = 'none';
            }, { once: true });
            stage.replaceChildren(el);
            img = el;
            layout();
            el.srcset = it.v.srcset;
            el.src = it.v.src;
            stage.scrollTo(0, 0);

            const many = list.length > 1;
            count.textContent = many ? `${idx + 1} / ${list.length}` : '';
            prevBtn.hidden = nextBtn.hidden = !many;
            if (many) { preload(idx + 1); preload(idx - 1); }
        }

        function go(step) {
            if (list.length < 2) return;
            idx = (idx + step + list.length) % list.length;
            render();
        }

        function open(items, start) {
            list = items;
            idx = start || 0;
            document.body.classList.add('lb-open');
            if (typeof dlg.showModal === 'function') dlg.showModal();
            else dlg.setAttribute('open', '');
            render();
        }

        function close() {
            if (dlg.open) dlg.close();
        }

        dlg.addEventListener('close', () => {
            document.body.classList.remove('lb-open');
            stage.replaceChildren();
        });
        $('#lbClose').addEventListener('click', close);
        prevBtn.addEventListener('click', () => go(-1));
        nextBtn.addEventListener('click', () => go(1));

        dlg.addEventListener('keydown', (e) => {
            if (e.key === 'ArrowRight') { e.preventDefault(); go(1); }
            else if (e.key === 'ArrowLeft') { e.preventDefault(); go(-1); }
        });

        // Kattintás a képre: nagyítás / vissza. Kattintás a kép mellé: bezárás.
        let drag = null;
        let suppressClick = false;
        stage.addEventListener('click', (e) => {
            if (suppressClick) { suppressClick = false; return; }
            if (e.target === img) {
                if (zoomed) layout(); else zoomAt(e.clientX, e.clientY);
            } else if (e.target === stage && !zoomed) {
                close();
            }
        });

        // Nagyítva egérrel húzható a kép
        stage.addEventListener('pointerdown', (e) => {
            if (e.pointerType !== 'mouse' || e.button !== 0) return;
            drag = { x: e.clientX, y: e.clientY, sl: stage.scrollLeft, st: stage.scrollTop, moved: false };
            suppressClick = false;
        });
        window.addEventListener('pointermove', (e) => {
            if (!drag) return;
            const dx = e.clientX - drag.x;
            const dy = e.clientY - drag.y;
            if (Math.abs(dx) + Math.abs(dy) > 6) drag.moved = true;
            if (zoomed) {
                stage.scrollLeft = drag.sl - dx;
                stage.scrollTop = drag.st - dy;
            }
        });
        window.addEventListener('pointerup', () => {
            if (drag && drag.moved) suppressClick = true;
            drag = null;
        });

        // Lapozás húzással telefonon (ha nincs nagyítva)
        let ts = null;
        stage.addEventListener('touchstart', (e) => {
            ts = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
        }, { passive: true });
        stage.addEventListener('touchend', (e) => {
            if (!ts || zoomed) { ts = null; return; }
            const dx = e.changedTouches[0].clientX - ts.x;
            const dy = e.changedTouches[0].clientY - ts.y;
            ts = null;
            if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) go(dx < 0 ? 1 : -1);
        }, { passive: true });

        let rt;
        window.addEventListener('resize', () => {
            if (!dlg.open || zoomed) return;
            clearTimeout(rt);
            rt = setTimeout(layout, 100);
        });

        onLang(() => { if (dlg.open && list[idx]) img.alt = list[idx].alt(); });

        return { open };
    })();

    /* =====================================================
       Nyitókép slideshow
       ===================================================== */
    function initHero() {
        const items = MEDIA.slideshow || [];
        const box = $('#heroSlides');
        if (!items.length) return;

        const SIZES = '(orientation: portrait) 220vw, 100vw'; // = build.py preload
        const slides = items.map((it) => {
            const el = document.createElement('div');
            el.className = 'slide';
            el.style.backgroundImage = `url("${it.slide.lqip}")`;
            box.appendChild(el);
            return { el, it, ready: null };
        });

        function load(i) {
            const s = slides[i];
            if (!s.ready) {
                const img = new Image();
                img.alt = '';
                img.decoding = 'async';
                if (i === 0) img.fetchPriority = 'high';
                img.sizes = SIZES;
                img.srcset = s.it.slide.srcset;
                img.src = s.it.slide.src;
                s.el.appendChild(img);
                s.ready = (img.decode ? img.decode() : new Promise((r) => { img.onload = r; })).catch(() => {});
            }
            return s.ready;
        }

        let cur = 0;
        slides[0].el.classList.add('is-active');
        load(0);
        if (slides.length < 2) return;

        const n = slides.length;
        const controls = $('#heroControls');
        const dotsBox = $('#heroDots');
        controls.hidden = false;
        const dots = slides.map((_, i) => {
            const d = document.createElement('button');
            d.type = 'button';
            d.className = 'hero__dot' + (i === 0 ? ' is-active' : '');
            d.addEventListener('click', () => show(i));
            dotsBox.appendChild(d);
            return d;
        });
        onLang(() => dots.forEach((d, i) => d.setAttribute('aria-label', t('slide', i + 1))));

        let timer = null;
        let pending = 0;
        let inView = true;
        const DELAY = 6000;

        function schedule() {
            clearTimeout(timer);
            if (reduceMotion || !inView || document.hidden) return;
            timer = setTimeout(() => show(cur + 1), DELAY);
        }

        function show(i) {
            i = (i + n) % n;
            pending = i;
            clearTimeout(timer);
            load(i).then(() => {
                if (pending !== i) return;
                if (i !== cur) {
                    slides[cur].el.classList.remove('is-active');
                    dots[cur].classList.remove('is-active');
                    slides[i].el.classList.add('is-active');
                    dots[i].classList.add('is-active');
                    cur = i;
                }
                load((i + 1) % n); // a következőt előre betöltjük
                schedule();
            });
        }

        $$('.hero__arrow').forEach((b) => b.addEventListener('click', () => show(cur + Number(b.dataset.dir))));

        // Húzás telefonon
        const frame = $('.hero__frame');
        let sx = null, sy = 0;
        frame.addEventListener('touchstart', (e) => { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
        frame.addEventListener('touchend', (e) => {
            if (sx === null) return;
            const dx = e.changedTouches[0].clientX - sx;
            const dy = e.changedTouches[0].clientY - sy;
            sx = null;
            if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) show(cur + (dx < 0 ? 1 : -1));
        }, { passive: true });

        // Ne pörögjön, ha nem látszik (kíméli a telefont)
        document.addEventListener('visibilitychange', schedule);
        if ('IntersectionObserver' in window) {
            new IntersectionObserver(([en]) => { inView = en.isIntersecting; schedule(); }).observe(frame);
        }

        load(0).then(() => {
            setTimeout(() => load(1), 1200);
            schedule();
        });
    }

    /* =====================================================
       Galéria
       ===================================================== */
    function initGallery() {
        const grid = $('#gallery');
        const items = MEDIA.gallery || [];
        if (!items.length) {
            const p = document.createElement('p');
            p.className = 'gallery-empty';
            grid.appendChild(p);
            onLang(() => { p.textContent = t('empty'); });
            return;
        }

        const LIMIT = 12;
        const altOf = (it, i) => nameToAlt(it.name) || `${t('photo')} ${i + 1}`;
        const lbList = items.map((it, i) => ({ v: it.full, alt: () => altOf(it, i) }));
        const buttons = [];

        items.forEach((it, i) => {
            const wide = it.thumb.w / it.thumb.h > 1.5;
            // Sima link (nem <button>): iPhone-on is biztosan működik, JS nélkül is megnyitja a képet.
            const b = document.createElement('a');
            b.href = it.full.src;
            b.className = 'gallery__item' + (wide ? ' gallery__item--wide' : '') + (i >= LIMIT ? ' is-hidden' : '');
            b.style.backgroundImage = `url("${it.thumb.lqip}")`;
            const img = makeImg(it.thumb, {
                sizes: wide
                    ? '(max-width: 560px) 94vw, (max-width: 1240px) 50vw, 600px'
                    : '(max-width: 560px) 47vw, (max-width: 1240px) 25vw, 300px'
            });
            const z = document.createElement('span');
            z.className = 'gallery__zoom';
            z.innerHTML = '<svg class="icon"><use href="#i-zoom"/></svg>';
            b.append(img, z);
            b.addEventListener('click', (e) => { e.preventDefault(); Lightbox.open(lbList, i); });
            grid.appendChild(b);
            buttons.push({ b, img, it, i });
        });

        onLang(() => buttons.forEach(({ b, img, it, i }) => {
            img.alt = altOf(it, i);
            b.setAttribute('aria-label', `${t('zoom')}: ${img.alt}`);
        }));

        const rest = items.length - LIMIT;
        if (rest > 0) {
            const wrap = $('#galleryMoreWrap');
            wrap.hidden = false;
            $('#galleryMoreCount').textContent = `(+${rest})`;
            $('#galleryMore').addEventListener('click', () => {
                buttons.forEach(({ b }) => b.classList.remove('is-hidden'));
                wrap.hidden = true;
                buttons[LIMIT].b.focus({ preventScroll: true });
            });
        }
    }

    /* =====================================================
       Ünnepi nyitvatartás (unnepi/ mappa)
       – ha nincs kép, semmi sem jelenik meg
       ===================================================== */
    function initHoliday() {
        const items = MEDIA.holiday || [];
        if (!items.length) return;

        $('#unnepi').hidden = false;
        $('#holidayBar').hidden = false;
        $$('.holiday-note').forEach((el) => { el.hidden = false; });

        const wrap = $('#holidayPosters');
        const lbList = items.map((it) => ({ v: it.poster, alt: () => t('holiday') }));
        const imgs = items.map((it, i) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'holiday__poster';
            const img = makeImg(it.poster, {
                sizes: items.length > 1 ? '(max-width: 860px) 46vw, 260px' : '(max-width: 860px) 92vw, 420px'
            });
            b.appendChild(img);
            b.addEventListener('click', () => Lightbox.open(lbList, i));
            wrap.appendChild(b);
            return { b, img };
        });
        onLang(() => imgs.forEach(({ b, img }) => {
            img.alt = t('holiday');
            b.setAttribute('aria-label', `${t('zoom')}: ${t('holiday')}`);
        }));

        $$('[data-open-holiday]').forEach((el) => el.addEventListener('click', () => Lightbox.open(lbList, 0)));
    }

    /* =====================================================
       Rólunk kép
       ===================================================== */
    function initAbout() {
        const it = MEDIA.about;
        if (!it) {
            $('#aboutGrid').classList.add('no-media');
            return;
        }
        $('#aboutMedia').hidden = false;
        const btn = $('#aboutImgBtn');
        btn.style.backgroundImage = `url("${it.card.lqip}")`;
        const img = makeImg(it.card, { sizes: '(max-width: 860px) 92vw, 480px' });
        btn.appendChild(img);
        const alt = () => nameToAlt(it.name) || 'Napsugár Virágbolt';
        onLang(() => { img.alt = alt(); });
        btn.addEventListener('click', () => Lightbox.open([{ v: it.full, alt }], 0));
    }

    /* =====================================================
       Fejléc, menü, navigáció
       ===================================================== */
    function initNav() {
        const header = $('#siteHeader');
        const nav = $('#mainNav');
        const menuBtn = $('#menuBtn');

        const setMenu = (open) => {
            nav.classList.toggle('is-open', open);
            menuBtn.setAttribute('aria-expanded', String(open));
        };
        menuBtn.addEventListener('click', () => setMenu(!nav.classList.contains('is-open')));
        $$('a', nav).forEach((a) => a.addEventListener('click', () => setMenu(false)));
        document.addEventListener('click', (e) => {
            if (nav.classList.contains('is-open') && !header.contains(e.target)) setMenu(false);
        });
        document.addEventListener('keydown', (e) => { if (e.key === 'Escape') setMenu(false); });

        let scrolled = false;
        const onScroll = () => {
            const s = window.scrollY > 8;
            if (s !== scrolled) { scrolled = s; header.classList.toggle('is-scrolled', s); }
        };
        window.addEventListener('scroll', onScroll, { passive: true });
        onScroll();

        // Aktív menüpont kiemelése görgetéskor
        if ('IntersectionObserver' in window) {
            const links = new Map($$('a', nav).map((a) => [a.getAttribute('href').slice(1), a]));
            const io = new IntersectionObserver((entries) => {
                entries.forEach((en) => {
                    if (!en.isIntersecting) return;
                    links.forEach((a) => a.classList.remove('is-active'));
                    const a = links.get(en.target.id);
                    if (a) a.classList.add('is-active');
                });
            }, { rootMargin: '-45% 0px -50% 0px' });
            ['top', ...links.keys()].forEach((id) => { const el = document.getElementById(id); if (el) io.observe(el); });
        }

        // Régi linkek (#gallery, #contact…) továbbra is működjenek
        const legacy = { home: 'top', about: 'rolunk', gallery: 'galeria', services: 'szolgaltatasok', contact: 'kapcsolat' };
        const target = legacy[location.hash.slice(1)];
        if (target) {
            history.replaceState(null, '', '#' + target);
            requestAnimationFrame(() => document.getElementById(target).scrollIntoView());
        }
    }

    function initReveal() {
        const els = $$('.reveal');
        if (!('IntersectionObserver' in window) || reduceMotion) {
            els.forEach((el) => el.classList.add('is-visible'));
            return;
        }
        const io = new IntersectionObserver((entries) => {
            entries.forEach((en) => {
                if (en.isIntersecting) { en.target.classList.add('is-visible'); io.unobserve(en.target); }
            });
        }, { rootMargin: '0px 0px -8% 0px' });
        els.forEach((el) => io.observe(el));
    }

    function initHours() {
        const day = new Date().getDay();
        $$('#hours tr').forEach((tr) => {
            if (tr.dataset.days.split(',').map(Number).includes(day)) tr.classList.add('is-today');
        });
        $('#year').textContent = new Date().getFullYear();
    }

    /* =====================================================
       Kapcsolati űrlap (Web3Forms) – oldal elhagyása nélkül
       ===================================================== */
    function initForm() {
        const form = $('#contactForm');
        const status = $('#formStatus');
        const btn = $('button[type="submit"]', form);
        let last = null;
        const setStatus = (key, cls) => {
            last = key ? [key, cls] : null;
            status.textContent = key ? t(key) : '';
            status.className = 'form-status' + (cls ? ' ' + cls : '');
        };
        onLang(() => { if (last) setStatus(...last); });

        // A Web3Forms + hCaptcha szkript csak akkor töltődik be, ha az űrlap közel van
        // (gyorsabb oldal, és aki nem görget ide, annak adatai nem kerülnek a hCaptchához).
        let loaded = false;
        const loadScript = () => {
            if (loaded) return;
            loaded = true;
            const sc = document.createElement('script');
            sc.src = 'https://web3forms.com/client/script.js';
            sc.async = true;
            document.body.appendChild(sc);
        };
        if ('IntersectionObserver' in window) {
            const io = new IntersectionObserver((en) => {
                if (en.some((x) => x.isIntersecting)) { io.disconnect(); loadScript(); }
            }, { rootMargin: '600px 0px' });
            io.observe(form);
        } else {
            loadScript();
        }
        form.addEventListener('focusin', loadScript);

        form.addEventListener('submit', async (e) => {
            if (!window.fetch) return; // régi böngésző: normál küldés
            e.preventDefault();
            const cap = form.querySelector('[name="h-captcha-response"]');
            if (cap && !cap.value) { setStatus('captcha', 'err'); return; }

            btn.disabled = true;
            setStatus('sending');
            try {
                const res = await fetch(form.action, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
                    body: JSON.stringify(Object.fromEntries(new FormData(form)))
                });
                const json = await res.json().catch(() => ({}));
                if (res.ok && json.success !== false) {
                    form.reset();
                    setStatus('sent', 'ok');
                } else {
                    setStatus('error', 'err');
                }
            } catch (err) {
                setStatus('error', 'err');
            } finally {
                btn.disabled = false;
                if (window.hcaptcha && typeof window.hcaptcha.reset === 'function') {
                    try { window.hcaptcha.reset(); } catch (err) { /* nincs captcha */ }
                }
            }
        });
    }

    /* =====================================================
       Indítás
       ===================================================== */
    lang = initialLang();
    $$('.lang__btn').forEach((b) => b.addEventListener('click', () => applyLang(b.dataset.lang, true)));

    initHero();
    initHoliday();
    initAbout();
    initGallery();
    initNav();
    initHours();
    initForm();
    applyLang(lang);
    initReveal();
})();
