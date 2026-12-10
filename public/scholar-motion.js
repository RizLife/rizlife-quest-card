// One scheduler for the large previews. Compact avatars only load a static image.
(() => {
  if (!globalThis.customElements || customElements.get('scholar-decoration')) return;

  const builtIn = new Set(['bronze', 'silver', 'gold', 'emerald', 'royal', 'conqueror']);
  const assets = new Map();
  const visible = new Set();
  const active = new Set();
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const compact = matchMedia('(max-width: 620px)');
  let scheduled = false;

  function artworkPath(artwork) {
    const folder = builtIn.has(artwork) ? 'legacy/' : '';
    return `/assets/scholar-frames/${folder}${artwork}.svg`;
  }

  function loadArtwork(artwork) {
    if (!assets.has(artwork)) {
      const pending = fetch(artworkPath(artwork), {cache:'force-cache'}).then(async response => {
        if (!response.ok) throw new Error('Scholar decoration unavailable');
        const svg = new DOMParser().parseFromString(await response.text(), 'image/svg+xml').documentElement;
        if (svg.localName !== 'svg') throw new Error('Invalid scholar decoration');
        return svg;
      }).catch(error => {
        assets.delete(artwork);
        throw error;
      });
      assets.set(artwork, pending);
    }
    return assets.get(artwork);
  }

  function priority(element) {
    const card = element.closest('.scholar-frame-choice');
    return (element.closest('[role="dialog"]') ? 4 : 0) + (card ? 2 : 0) + (card?.getAttribute('aria-pressed') === 'true' ? 1 : 0);
  }

  function updateMotion() {
    scheduled = false;
    const limit = document.hidden || reduced.matches ? 0 : compact.matches ? 3 : 6;
    const next = new Set(limit ? [...visible].sort((a,b) => priority(b)-priority(a)).slice(0,limit) : []);
    for (const element of active) {
      if (!next.has(element)) {
        active.delete(element);
        element.stopMotion();
      }
    }
    for (const element of next) {
      if (!active.has(element)) {
        active.add(element);
        void element.startMotion();
      }
    }
  }

  function scheduleMotion() {
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(updateMotion);
  }

  const observer = globalThis.IntersectionObserver && new IntersectionObserver(entries => {
    for (const {target, isIntersecting, intersectionRatio} of entries) {
      if (target.isConnected && target.hasAttribute('motion') && builtIn.has(target.getAttribute('artwork')) && isIntersecting && intersectionRatio >= .35) visible.add(target);
      else visible.delete(target);
    }
    scheduleMotion();
  }, {threshold:.35});

  function unobserve(element) {
    observer?.unobserve(element);
    visible.delete(element);
    if (active.delete(element)) element.stopMotion();
    scheduleMotion();
  }

  class ScholarDecoration extends HTMLElement {
    static observedAttributes = ['artwork', 'motion'];
    #image;
    #animated;
    #request = 0;

    constructor() {
      super();
      this.attachShadow({mode:'open'});
      this.#image = document.createElement('img');
      this.#image.alt = '';
      this.#image.decoding = 'async';
      this.#image.setAttribute('part', 'artwork');
      this.shadowRoot.append(this.#image);
    }

    connectedCallback() { this.refreshArtwork(); }
    disconnectedCallback() { unobserve(this); }
    attributeChangedCallback() { if (this.isConnected) this.refreshArtwork(); }

    refreshArtwork() {
      unobserve(this);
      const artwork = this.getAttribute('artwork') || '';
      const motion = this.hasAttribute('motion') && builtIn.has(artwork);
      this.#image.loading = motion ? 'eager' : 'lazy';
      if (/^[a-z][a-z0-9-]{0,63}$/.test(artwork)) this.#image.setAttribute('src', artworkPath(artwork));
      else this.#image.removeAttribute('src');
      if (motion) observer?.observe(this);
    }

    async startMotion() {
      const ticket = ++this.#request;
      try {
        const source = await loadArtwork(this.getAttribute('artwork'));
        if (ticket !== this.#request || !this.isConnected || document.hidden || reduced.matches) return;
        const svg = document.importNode(source, true);
        if (compact.matches) for (const detail of svg.querySelectorAll('[data-detail="full"]')) detail.remove();
        svg.setAttribute('part', 'artwork');
        svg.setAttribute('aria-hidden', 'true');
        this.shadowRoot.append(svg);
        this.#animated = svg;
        for (const motion of svg.querySelectorAll('animate,animateTransform,animateMotion')) {
          motion.beginElementAt(Number(motion.dataset.phase || 0));
        }
        this.#image.hidden = true;
      } catch {
        // The still image is independent of the optional motion layer.
        if (ticket === this.#request) this.stopMotion();
      }
    }

    stopMotion() {
      this.#request++;
      this.#animated?.pauseAnimations?.();
      this.#animated?.remove();
      this.#animated = null;
      this.#image.hidden = false;
    }
  }

  document.addEventListener('visibilitychange', scheduleMotion);
  reduced.addEventListener('change', scheduleMotion);
  compact.addEventListener('change', () => {
    for (const element of active) element.stopMotion();
    active.clear();
    scheduleMotion();
  });
  customElements.define('scholar-decoration', ScholarDecoration);
})();
