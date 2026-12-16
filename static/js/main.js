/* MVV-Mamba project page interactions */
document.addEventListener('DOMContentLoaded', () => {
  initTabs();
  initLightbox();
  initBibtexCopy();
});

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
      enlarged.src = image.currentSrc || image.src;
      enlarged.alt = image.alt;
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
