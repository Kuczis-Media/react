(() => {
  'use strict';

  const navbar = document.querySelector('.navbar');
  const scrollButton = document.querySelector('.scroll-up-btn');
  const menu = document.querySelector('.navbar .menu');
  const menuToggle = document.querySelector('.navbar .menu-toggle');
  const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)');
  const motionToggle = document.getElementById('motion-toggle');
  const progress = document.querySelector('.reading-progress span');
  let userMotionOff = false;
  try { userMotionOff = sessionStorage.getItem('nextmed.motion.off') === '1'; } catch {}
  let motionEnabled = false;
  let frame = 0;
  let revealObserver;
  let parallaxNodes = [];
  let sections = [];
  let currentLink = null;
  const syncNavigation = () => {
    if (!menu) return;
    const links = new Map(Array.from(menu.querySelectorAll('li:not([hidden]) a[href^="#"]'),
      link => [link.getAttribute('href').slice(1), link]));
    sections = Array.from(document.querySelectorAll('main > section[id]:not([hidden])'),
      node => ({ node, link: links.get(node.id) }));
    const first = sections[0]?.node;
    const home = sections.findIndex(item => item.node.id === 'home');
    const next = home < 0 ? null : sections[home + 1]?.node;
    const jump = document.querySelector('.hero-bottom a');
    if (jump) {
      jump.hidden = !next;
      if (next) jump.setAttribute('href', '#' + next.id);
    }
    const packages = document.querySelector('.hero-secondary');
    const primary = document.getElementById('login-cta');
    if (packages) packages.hidden = !sections.some(item => item.node.id === 'pricing')
      || (primary && !primary.hidden && primary.getAttribute('href') === '#pricing');
    document.querySelectorAll('.skip-link, .footer-bottom a[href^="#"]').forEach(link => {
      link.hidden = !first;
      if (first) link.setAttribute('href', '#' + first.id);
    });
    const brand = document.querySelector('.navbar .logo a');
    if (brand?.dataset.logoFallbackName) brand.setAttribute('aria-label', brand.dataset.logoFallbackName + ' — strona główna');
  };
  // Sections are already in the order chosen in Studio. Only read their
  // positions inside the scheduled frame, including after layout changes.
  const markCurrentSection = (atEnd) => {
    const marker = Math.max(100, window.innerHeight * .24);
    let low = 0, high = sections.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (sections[middle].node.getBoundingClientRect().top <= marker) low = middle + 1;
      else high = middle;
    }
    const link = sections[atEnd ? sections.length - 1 : Math.max(0, low - 1)]?.link;
    if (currentLink === link) return;
    currentLink?.removeAttribute('aria-current');
    link?.setAttribute('aria-current', 'location');
    currentLink = link;
  };
  const typingLine = document.querySelector('.hero-typewriter');
  const typingCopy = typingLine?.querySelector('.typewriter-copy');
  const typingInk = typingLine?.querySelector('.typewriter-ink');
  let typingTimer = 0;
  let typingStarted = false;

  const finishTyping = () => {
    if (typingTimer) window.clearTimeout(typingTimer);
    typingTimer = 0;
    typingLine?.classList.remove('is-typing');
    typingLine?.classList.add('is-complete');
  };
  const configureTyping = () => {
    if (!typingLine || !typingCopy || !typingInk) return;
    if (!motionEnabled || document.hidden) { if (typingStarted) finishTyping(); return; }
    if (typingStarted || document.documentElement.dataset.landingLoading === 'true') return;
    typingStarted = true;
    const characters = Array.from(typingCopy.textContent || '');
    let position = 0;
    typingInk.textContent = '';
    typingLine.classList.add('is-typing');
    const type = () => {
      if (!motionEnabled || document.hidden || position >= characters.length) { finishTyping(); return; }
      typingInk.textContent += characters[position++];
      typingTimer = window.setTimeout(type, characters[position - 1] === '.' ? 200 : 35);
    };
    typingTimer = window.setTimeout(type, 250);
  };

  const updateScrollState = () => {
    frame = 0;
    const y = window.scrollY || document.documentElement.scrollTop;
    navbar?.classList.toggle('sticky', y > 20);
    scrollButton?.classList.toggle('show', y > 500);
    if (scrollButton) scrollButton.tabIndex = y > 500 ? 0 : -1;
    const range = document.documentElement.scrollHeight - window.innerHeight;
    markCurrentSection(range > 0 && y >= range - 1);
    if (progress) progress.style.transform = `scaleX(${range > 0 ? Math.min(1, Math.max(0, y / range)) : 0})`;
    if (!motionEnabled) return;
    const height = window.innerHeight;
    const scale = window.innerWidth < 860 ? .35 : 1;
    // Read before writing; do not animate off-screen decorations or poll at rest.
    const positions = parallaxNodes.map((node) => ({ node, rect: node.getBoundingClientRect() }));
    positions.forEach(({ node, rect }) => {
      if (rect.bottom < -150 || rect.top > height + 150) return;
      const phase = Math.max(-1, Math.min(1, (height / 2 - rect.top - rect.height / 2) / height));
      const offset = phase * Number(node.dataset.parallax || 0) * scale;
      node.style.setProperty('--parallax-y', `${offset.toFixed(1)}px`);
    });
  };

  const scheduleScroll = () => {
    if (!frame && !document.hidden) frame = window.requestAnimationFrame(updateScrollState);
  };
  const configureMotion = () => {
    syncNavigation();
    motionEnabled = !motionPreference.matches && !userMotionOff && document.documentElement.dataset.motion !== 'off';
    document.documentElement.classList.toggle('motion-enabled', motionEnabled);
    revealObserver?.disconnect();
    parallaxNodes = Array.from(document.querySelectorAll('[data-parallax]'));
    parallaxNodes.forEach((node) => node.style.removeProperty('--parallax-y'));
    const reveals = document.querySelectorAll('[data-reveal]');
    if (motionEnabled && 'IntersectionObserver' in window) {
      revealObserver = new IntersectionObserver((entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          entry.target.classList.add('is-visible');
          revealObserver.unobserve(entry.target);
        });
      }, { rootMargin: '0px 0px -24px 0px', threshold: .04 });
      reveals.forEach((node) => revealObserver.observe(node));
    } else reveals.forEach((node) => node.classList.add('is-visible'));
    if (motionToggle) {
      motionToggle.hidden = motionPreference.matches || document.documentElement.dataset.motion === 'off';
      motionToggle.textContent = motionEnabled ? 'Wyłącz animacje' : 'Włącz animacje';
      motionToggle.setAttribute('aria-pressed', String(!motionEnabled));
    }
    configureTyping();
    scheduleScroll();
  };
  window.addEventListener('scroll', scheduleScroll, { passive: true });
  window.addEventListener('resize', scheduleScroll, { passive: true });
  document.addEventListener('chemdisk-landing-applied', configureMotion);
  document.addEventListener('nextmed-landing-mounted', configureMotion);
  motionPreference.addEventListener?.('change', configureMotion);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) finishTyping();
    else configureTyping();
    if (document.hidden && frame) { window.cancelAnimationFrame(frame); frame = 0; }
    else scheduleScroll();
  });
  motionToggle?.addEventListener('click', () => {
    userMotionOff = !userMotionOff;
    try { sessionStorage.setItem('nextmed.motion.off', userMotionOff ? '1' : '0'); } catch {}
    configureMotion();
  });
  configureMotion();
  // The source-first renderer reveals the document only after resolving its model.
  // Start the one-shot writing effect then, not behind the loading screen.
  if ('MutationObserver' in window) {
    const loadingObserver = new MutationObserver(() => {
      if (document.documentElement.dataset.landingLoading === 'true') return;
      configureTyping();
      loadingObserver.disconnect();
    });
    loadingObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-landing-loading'] });
  }

  scrollButton?.addEventListener('click', () => {
    window.scrollTo({ top: 0, behavior: motionEnabled ? 'smooth' : 'auto' });
  });

  const setMenu = (open) => {
    if (!menu || !menuToggle) return;
    menu.classList.toggle('active', open);
    menuToggle.setAttribute('aria-expanded', String(open));
    menuToggle.setAttribute('aria-label', open ? 'Zamknij menu' : 'Otwórz menu');
    if (open) menu.querySelector('li:not([hidden]) a:not([hidden])')?.focus({ preventScroll: true });
  };
  menuToggle?.addEventListener('click', () => setMenu(!menu?.classList.contains('active')));

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !menu?.classList.contains('active')) return;
    setMenu(false);
    menuToggle?.focus();
  });

  menu?.addEventListener('click', (event) => {
    if (event.target.closest('a')) setMenu(false);
  });
  const closeOutside = event => {
    if (menu?.classList.contains('active') && !navbar.contains(event.target)) setMenu(false);
  };
  document.addEventListener('click', closeOutside);
  document.addEventListener('focusin', closeOutside);
  if (menu) window.matchMedia('(max-width: 1050px)').addEventListener?.('change', () => setMenu(false));

  const year = document.getElementById('current-year');
  if (year) year.textContent = String(new Date().getFullYear());

  const preview = new URLSearchParams(location.search).get('landing-preview') === '1' && window.parent !== window;
  const exported = Boolean(document.querySelector('meta[name="nextmed-landing-export"]'));
  const offerButton = document.getElementById('load-offer');
  const offerStatus = document.getElementById('offer-status');
  let offerLoading = false;
  let offerAllowed = false;
  let offerObserver = null;
  const loadOffer = () => {
    if (preview || exported) {
      if (offerStatus) offerStatus.textContent = preview
        ? 'Aktualne pakiety pojawią się automatycznie na opublikowanej stronie.'
        : 'Aktualne pakiety i ceny znajdziesz na stronie zakupu.';
      return;
    }
    if (!offerAllowed || offerLoading || !offerButton) return;
    if (document.getElementById('pricing')?.hidden) return;
    offerLoading = true;
    offerObserver?.disconnect();
    offerButton.disabled = true;
    offerButton.hidden = true;
    if (offerStatus) offerStatus.textContent = 'Wczytuję aktualne ceny i dostępne pakiety…';
    if (!document.querySelector('link[data-landing-pricing-style]')) {
      const style = document.createElement('link'); style.rel = 'stylesheet'; style.href = '/assets/payments/payments.css';
      style.dataset.landingPricingStyle = ''; document.head.append(style);
    }
    const script = document.createElement('script');
    script.src = '/assets/payments/payments.js';
    script.async = true;
    const timeout = window.setTimeout(failed, 15000);
    function failed() {
      window.clearTimeout(timeout);
      script.remove();
      offerLoading = false;
      offerButton.disabled = false;
      offerButton.hidden = false;
      offerButton.textContent = 'Spróbuj ponownie';
      if (offerStatus) offerStatus.textContent = 'Nie udało się wczytać cen. Spróbuj ponownie lub otwórz stronę zakupu.';
    }
    script.onerror = failed;
    script.onload = () => { window.clearTimeout(timeout); };
    document.head.append(script);
  };
  offerButton?.addEventListener('click', loadOffer);
  const startOffer = (route) => {
    if (route?.externalEnabled && route.externalUrl) {
      try { if (new URL(route.externalUrl).hostname !== location.hostname) return; } catch { return; }
    }
    offerAllowed = true;
    const pricing = document.getElementById('pricing');
    if (pricing && 'IntersectionObserver' in window) {
      offerObserver = new IntersectionObserver(entries => {
        if (entries.some(entry => entry.isIntersecting)) loadOffer();
      }, { rootMargin: '300px' });
      offerObserver.observe(pricing);
    } else loadOffer();
  };
  if (window.NextMedLandingSource?.ready) {
    window.NextMedLandingSource.ready.then(startOffer).catch(() => startOffer(null));
  } else {
    // script.js runs before deferred source/runtime scripts in the document.
    // Wait for DOMContentLoaded so redirects can be checked before pricing loads.
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => {
      if (window.NextMedLandingSource?.ready) window.NextMedLandingSource.ready.then(startOffer).catch(() => startOffer(null));
      else startOffer(null);
    }, { once: true });
    else startOffer(null);
  }
})();
