/* MVV-Mamba project page interactions */
document.addEventListener('DOMContentLoaded', () => {
  initTabs();
  initLightbox();
  initBibtexCopy();
  initScanFigure();
  initOverviewVideo();
});

function initOverviewVideo() {
  const video = document.querySelector('.overview-video');
  if (!video) return;
  const source = video.querySelector('source');
  let preparing = false;
  const observer = new IntersectionObserver(([entry]) => {
    if (entry.isIntersecting) prepare();
  }, { rootMargin: '320px' });

  async function prepare() {
    if (preparing) return;
    preparing = true;
    observer.disconnect();
    video.removeEventListener('pointerdown', prepare);
    try {
      // GitHub Pages supports ranges. Python's simple local server returns the
      // full file instead, which can be reused as a seekable blob.
      const response = await fetch(source.src, { headers: { Range: 'bytes=0-0' } });
      if (response.status !== 200) {
        await response.body?.cancel();
        return;
      }
      const url = URL.createObjectURL(await response.blob());
      const time = video.currentTime;
      const wasPlaying = !video.paused;
      video.addEventListener('loadedmetadata', () => {
        if (time > 0) video.currentTime = time;
        if (wasPlaying) video.play().catch(() => {});
      }, { once: true });
      window.addEventListener('pagehide', event => {
        if (!event.persisted) URL.revokeObjectURL(url);
      });
      video.preload = 'auto';
      video.src = url;
    } catch (error) {
      console.warn('Overview video seek preparation:', error);
    }
  }

  observer.observe(video);
  video.addEventListener('pointerdown', prepare, { once: true });
}

function initTabs() {
  document.querySelectorAll('[data-tab-group]').forEach((group) => {
    const buttons = Array.from(group.querySelectorAll('.tab-btn'));
    const panels = buttons.map((button) => document.getElementById(button.dataset.tabTarget));

    function activate(index) {
      buttons.forEach((button, i) => {
        const active = i === index;
        button.classList.toggle('active', active);
        button.setAttribute('aria-selected', String(active));
        button.tabIndex = active ? 0 : -1;
        panels[i].classList.toggle('active', active);
        panels[i].hidden = !active;
      });
    }

    buttons.forEach((button, index) => {
      button.addEventListener('click', () => activate(index));
      button.addEventListener('keydown', (event) => {
        let next;
        switch (event.key) {
          case 'ArrowLeft': next = (index - 1 + buttons.length) % buttons.length; break;
          case 'ArrowRight': next = (index + 1) % buttons.length; break;
          case 'Home': next = 0; break;
          case 'End': next = buttons.length - 1; break;
          default: return;
        }
        event.preventDefault();
        activate(next);
        buttons[next].focus();
      });
    });
  });
}

function initLightbox() {
  const dialog = document.getElementById('lightbox');
  const enlarged = dialog.querySelector('img');
  const closeButton = document.getElementById('lightbox-close');
  const zoomButton = document.getElementById('lightbox-zoom');
  let trigger;

  document.querySelectorAll('[data-lightbox]').forEach((button) => {
    button.addEventListener('click', () => {
      const image = button.querySelector('img');
      trigger = button;
      enlarged.src = image ? image.currentSrc || image.src : button.dataset.lightboxSrc;
      enlarged.alt = image ? image.alt : button.dataset.lightboxAlt || '';
      dialog.classList.remove('actual-size');
      zoomButton.setAttribute('aria-pressed', 'false');
      dialog.showModal();
    });
  });

  closeButton.addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => trigger.focus({ preventScroll: true }));
  zoomButton.addEventListener('click', () => {
    const zoomed = dialog.classList.toggle('actual-size');
    zoomButton.setAttribute('aria-pressed', String(zoomed));
  });
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  });
}

function initBibtexCopy() {
  const button = document.getElementById('copy-bibtex-btn');
  const code = document.getElementById('bibtex-code');
  const status = document.getElementById('copy-status');
  let reset;

  button.addEventListener('click', async () => {
    clearTimeout(reset);
    try {
      await navigator.clipboard.writeText(code.textContent.trim());
      button.textContent = 'Copied!';
      status.textContent = 'BibTeX copied to clipboard.';
    } catch {
      const range = document.createRange();
      range.selectNodeContents(code);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      button.textContent = 'BibTeX selected';
      status.textContent = 'Use your keyboard to copy the selected BibTeX.';
    }
    reset = setTimeout(() => {
      button.textContent = 'Copy BibTeX';
      status.textContent = '';
    }, 3500);
  });
}

/* Multi-view video selective scan figure.
   The paper figure is loaded as an inline SVG whose four panels are separate groups.
   Selecting a pattern fades the other panels and replays that scan's token order on its grid. */
function initScanFigure() {
  const figure = document.querySelector('[data-scan-figure]');
  if (!figure) return;
  const options = Array.from(document.querySelectorAll('.scan-option'));
  const NS = 'http://www.w3.org/2000/svg';
  const COLORS = { view: '#0f9ed5', temporal: '#4ea72e', zigzag: '#a02b93', reverse: '#e97132' };
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let svg = null;
  let active = null;
  let timer = null;
  const grids = {};

  options.forEach((option) => option.style.setProperty('--scan-color', COLORS[option.dataset.scan]));

  // Scan orders over a rows (frames) x cols (cameras) grid, as [row, col] pairs.
  const ORDERS = {
    view: (R, C) => Array.from({ length: R * C }, (_, i) => [Math.floor(i / C), i % C]),
    temporal: (R, C) => Array.from({ length: R * C }, (_, i) => [i % R, Math.floor(i / R)]),
    zigzag: (R, C) => Array.from({ length: R * C }, (_, i) => {
      const c = Math.floor(i / R);
      return [c % 2 ? R - 1 - (i % R) : i % R, c];
    }),
    reverse: (R, C) => ORDERS.view(R, C).reverse(),
  };

  function cellsOf(panel) {
    // The 16 frame thumbnails are the photo groups of a panel; cluster them into rows and columns.
    const boxes = Array.from(panel.querySelectorAll('.scan-photo'))
      .map((el) => el.getBBox())
      .filter((b) => b.width > 40 && b.width < 70 && b.height > 40 && b.height < 70);
    const cluster = (values) => values.sort((a, b) => a - b)
      .reduce((acc, v) => (acc.length && v - acc[acc.length - 1] < 15 ? acc : [...acc, v]), []);
    const xs = cluster(boxes.map((b) => b.x));
    const ys = cluster(boxes.map((b) => b.y));
    const grid = ys.map(() => xs.map(() => null));
    boxes.forEach((b) => {
      const r = ys.findIndex((y) => Math.abs(b.y - y) < 15);
      const c = xs.findIndex((x) => Math.abs(b.x - x) < 15);
      grid[r][c] = b;
    });
    return grid;
  }

  function clearOverlay() {
    clearInterval(timer);
    svg?.querySelector('.scan-overlay')?.remove();
  }

  function play(key) {
    clearOverlay();
    const grid = grids[key];
    if (!grid) return;
    const color = COLORS[key];
    const order = ORDERS[key](grid.length, grid[0].length);
    const layer = document.createElementNS(NS, 'g');
    layer.setAttribute('class', 'scan-overlay');
    layer.style.setProperty('--scan-color', color);
    svg.appendChild(layer);

    const marker = document.createElementNS(NS, 'circle');
    marker.setAttribute('class', 'scan-marker');
    marker.setAttribute('r', '7');

    function badge(step) {
      const [r, c] = order[step];
      const b = grid[r][c];
      const cell = document.createElementNS(NS, 'rect');
      Object.entries({ x: b.x + 1, y: b.y + 1, width: b.width - 2, height: b.height - 2, rx: 3, class: 'scan-cell' })
        .forEach(([k, v]) => cell.setAttribute(k, v));
      const g = document.createElementNS(NS, 'g');
      g.setAttribute('class', 'scan-badge');
      g.setAttribute('transform', `translate(${b.x + 10} ${b.y + 10})`);
      const dot = document.createElementNS(NS, 'circle');
      dot.setAttribute('r', '8');
      const label = document.createElementNS(NS, 'text');
      label.setAttribute('dy', '3.2');
      label.textContent = step + 1;
      g.append(dot, label);
      layer.insertBefore(cell, layer.firstChild);
      layer.appendChild(g);
      // CSS geometry properties so the marker glides between cells.
      marker.style.cx = `${b.x + b.width / 2}px`;
      marker.style.cy = `${b.y + b.height / 2}px`;
    }

    if (reduceMotion.matches) {
      order.forEach((_, step) => badge(step));
      return;
    }
    layer.appendChild(marker);
    let step = 0;
    badge(step);
    timer = setInterval(() => {
      step += 1;
      if (step >= order.length) {
        clearInterval(timer);
        marker.remove();
        return;
      }
      badge(step);
      layer.appendChild(marker);
    }, 190);
  }

  function select(key, { animate = true } = {}) {
    if (svg) {
      svg.dataset.active = key || '';
      svg.querySelectorAll('.scan-panel').forEach((panel) => panel.classList.toggle('is-active', panel.dataset.scan === key));
    }
    options.forEach((option) => {
      const on = option.dataset.scan === key;
      option.classList.toggle('is-active', on);
      option.setAttribute('aria-pressed', String(on && active === key));
    });
    if (!animate) return;
    if (key && svg) play(key);
    else clearOverlay();
  }

  function toggle(key) {
    active = active === key ? null : key;
    select(active);
  }

  options.forEach((option) => {
    option.addEventListener('click', () => toggle(option.dataset.scan));
    option.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse' && !active) select(option.dataset.scan, { animate: false }); });
    option.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && !active) select(null, { animate: false }); });
  });

  fetch(figure.dataset.scanSrc)
    .then((response) => (response.ok ? response.text() : Promise.reject(response.status)))
    .then((text) => {
      const frame = figure.querySelector('.scan-figure-frame');
      frame.innerHTML = text;
      svg = frame.querySelector('svg');
      svg.querySelectorAll('.scan-panel').forEach((panel) => {
        grids[panel.dataset.scan] = cellsOf(panel);
        panel.addEventListener('click', () => toggle(panel.dataset.scan));
      });
      figure.classList.add('is-interactive');
      if (active) select(active);
    })
    .catch(() => { /* Keep the static PNG. */ });
}
