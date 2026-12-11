// Ariakit-aligned Tooltip, Dialog Focus Trap, Menu & Tablist Keyboard Ergonomics
(() => {
  'use strict';

  // 1. Single shared delayed Tooltip
  const selector = 'button[title],button[data-suite-hint],[role="button"][title],[role="button"][data-suite-hint]';
  const tooltip = document.createElement('div');
  tooltip.id = 'suite-control-tip';
  tooltip.className = 'suite-tooltip';
  tooltip.setAttribute('role', 'tooltip');
  tooltip.hidden = true;
  document.body.append(tooltip);

  let anchor, pending, leaving, modality = 'keyboard';

  function closeTip() {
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

  function openTip(control, delay) {
    if (control === anchor || control.matches(':disabled,[aria-disabled="true"]')) return;
    const text = control.getAttribute('title') || control.dataset.suiteHint;
    if (!text) return;
    control.dataset.suiteHint = text;
    control.removeAttribute('title');
    if (!control.hasAttribute('aria-label') && !control.hasAttribute('aria-labelledby') && !/\p{L}/u.test(control.textContent))
      control.setAttribute('aria-label', text);
    closeTip();
    anchor = control;
    pending = setTimeout(() => {
      if (!control.isConnected || control.matches(':disabled,[aria-disabled="true"]') || !control.getClientRects().length) {
        closeTip();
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
    leaving = setTimeout(closeTip, 120);
  }

  document.addEventListener('pointerover', e => {
    if (e.pointerType === 'touch') return;
    const control = e.target.closest(selector);
    if (control) { clearTimeout(leaving); openTip(control, tooltip.hidden ? 400 : 0); }
  });
  document.addEventListener('pointerout', e => {
    if (anchor && anchor.contains(e.target) && !anchor.contains(e.relatedTarget)) deferClose();
  });
  tooltip.addEventListener('pointerenter', () => clearTimeout(leaving));
  tooltip.addEventListener('pointerleave', deferClose);
  document.addEventListener('pointerdown', () => { modality = 'pointer'; closeTip(); }, true);
  document.addEventListener('focusin', e => {
    const control = e.target.closest(selector);
    if (control && modality === 'keyboard') openTip(control, 0);
  });
  document.addEventListener('focusout', e => { if (anchor === e.target) closeTip(); });
  window.addEventListener('resize', closeTip);
  window.addEventListener('scroll', closeTip, true);
  window.addEventListener('blur', closeTip);

  // 2. Ariakit WAI-ARIA Dialog Focus Trap + Menu / Tablist / RadioGroup Keyboard Roving
  const FOCUSABLE = 'button:not([disabled]):not([hidden]),[href],input:not([disabled]):not([hidden]),select:not([disabled]):not([hidden]),textarea:not([disabled]):not([hidden]),[tabindex]:not([tabindex="-1"])';

  function visibleFocusables(root) {
    return Array.from(root.querySelectorAll(FOCUSABLE)).filter(el => el.offsetParent !== null && !el.closest('[hidden]'));
  }

  document.addEventListener('keydown', e => {
    modality = 'keyboard';
    if (e.key === 'Escape' && !tooltip.hidden) {
      closeTip();
    }

    // Dialog Tab focus trap
    const openDialog = document.querySelector('[role="dialog"]:not([hidden])');
    if (openDialog && e.key === 'Tab') {
      const list = visibleFocusables(openDialog);
      if (list.length) {
        const first = list[0];
        const last = list[list.length - 1];
        if (e.shiftKey && (document.activeElement === first || !openDialog.contains(document.activeElement))) {
          e.preventDefault();
          last.focus();
          return;
        }
        if (!e.shiftKey && (document.activeElement === last || !openDialog.contains(document.activeElement))) {
          e.preventDefault();
          first.focus();
          return;
        }
      }
    }

    // Menu ArrowUp / ArrowDown / Home / End
    const menu = e.target && e.target.closest && e.target.closest('[role="menu"]:not([hidden])');
    if (menu && ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) {
      const items = Array.from(menu.querySelectorAll('[role="menuitem"]:not([disabled]):not([hidden])')).filter(el => el.offsetParent !== null);
      if (items.length) {
        e.preventDefault();
        const cur = items.indexOf(document.activeElement);
        let next = 0;
        if (e.key === 'ArrowDown') next = cur < 0 ? 0 : (cur + 1) % items.length;
        else if (e.key === 'ArrowUp') next = cur <= 0 ? items.length - 1 : cur - 1;
        else if (e.key === 'End') next = items.length - 1;
        items[next].focus();
        return;
      }
    }

    // Tablist / RadioGroup ArrowLeft / ArrowRight
    const group = e.target && e.target.closest && e.target.closest('[role="tablist"],[role="radiogroup"]');
    if (group && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      const role = group.getAttribute('role') === 'tablist' ? '[role="tab"]' : '[role="radio"]';
      const items = Array.from(group.querySelectorAll(role)).filter(el => !el.disabled && el.offsetParent !== null);
      if (items.length) {
        e.preventDefault();
        const cur = items.indexOf(document.activeElement);
        const next = e.key === 'ArrowRight' ? (cur + 1) % items.length : (cur <= 0 ? items.length - 1 : cur - 1);
        items[next].focus();
        items[next].click();
      }
    }
  }, true);
})();
