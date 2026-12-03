// One supplementary tooltip per document. Button labels and commands are independent of it.
(() => {
  const selector = 'button[title],button[data-suite-hint],[role="button"][title],[role="button"][data-suite-hint]';
  const tooltip = document.createElement('div');
  tooltip.id = 'suite-control-tip';
  tooltip.className = 'suite-tooltip';
  tooltip.setAttribute('role', 'tooltip');
  tooltip.hidden = true;
  document.body.append(tooltip);

  let anchor, pending, leaving, modality = 'keyboard';

  function close() {
    clearTimeout(pending);
    clearTimeout(leaving);
    if (anchor) {
      const current = (anchor.getAttribute('aria-describedby') || '').split(/\s+/);
      const others = current.filter(id => id && id !== tooltip.id);
      if (others.length) anchor.setAttribute('aria-describedby', others.join(' '));
      else if (current.includes(tooltip.id)) anchor.removeAttribute('aria-describedby');
    }
    anchor = null;
    tooltip.hidden = true;
  }

  function open(control, delay) {
    if (control === anchor || control.matches(':disabled,[aria-disabled="true"]')) return;
    const text = control.getAttribute('title') || control.dataset.suiteHint;
    if (!text) return;
    control.dataset.suiteHint = text;
    control.removeAttribute('title');
    if (!control.hasAttribute('aria-label') && !control.hasAttribute('aria-labelledby') && !/\p{L}/u.test(control.textContent))
      control.setAttribute('aria-label', text);
    close();
    anchor = control;
    pending = setTimeout(() => {
      if (!control.isConnected || control.matches(':disabled,[aria-disabled="true"]') || !control.getClientRects().length) {
        close();
        return;
      }
      const ids = control.getAttribute('aria-describedby');
      control.setAttribute('aria-describedby', ids ? `${ids} ${tooltip.id}` : tooltip.id);
      tooltip.textContent = text;
      tooltip.hidden = false;
      const rect = control.getBoundingClientRect();
      const left = Math.max(8, Math.min(rect.left + (rect.width - tooltip.offsetWidth) / 2, innerWidth - tooltip.offsetWidth - 8));
      const below = rect.bottom + 5;
      const top = below + tooltip.offsetHeight <= innerHeight - 8 ? below : Math.max(8, rect.top - tooltip.offsetHeight - 5);
      tooltip.style.left = `${left}px`;
      tooltip.style.top = `${top}px`;
    }, delay);
  }

  function deferClose() {
    clearTimeout(leaving);
    leaving = setTimeout(close, 120);
  }

  document.addEventListener('pointerover', e => {
    if (e.pointerType === 'touch') return;
    const control = e.target.closest(selector);
    if (control) {
      clearTimeout(leaving);
      open(control, tooltip.hidden ? 400 : 0);
    }
  });
  document.addEventListener('pointerout', e => {
    if (anchor && anchor.contains(e.target) && !anchor.contains(e.relatedTarget)) deferClose();
  });
  tooltip.addEventListener('pointerenter', () => clearTimeout(leaving));
  tooltip.addEventListener('pointerleave', deferClose);
  document.addEventListener('pointerdown', () => { modality = 'pointer'; close(); }, true);
  document.addEventListener('focusin', e => {
    const control = e.target.closest(selector);
    if (control && modality === 'keyboard') open(control, 0);
  });
  document.addEventListener('focusout', e => { if (anchor === e.target) close(); });
  document.addEventListener('keydown', e => {
    modality = 'keyboard';
    if (e.key === 'Escape' && !tooltip.hidden) {
      close();
      e.stopPropagation();
      e.preventDefault();
    }
  }, true);
  window.addEventListener('resize', close);
  window.addEventListener('scroll', close, true);
  window.addEventListener('blur', close);
})();
