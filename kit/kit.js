// ui-kit behaviour. Works as a classic script or a module, and picks up elements added later.
// The app keeps deciding what is selected, open or checked; this file only animates it and adds keyboard support.
// Also exposes window.uiKit: toast(), countUp(), transition(), reduced(), scan().
(() => {
  if (globalThis.uiKit) return;
  const root = document.documentElement;
  root.classList.add("ui-js");

  const done = {};
  const once = (el, what) => { const set = (done[what] ??= new WeakSet()); return !set.has(el) && set.add(el); };
  // --ui-move is 0 when motion is reduced (tokens.css), so CSS and this file read one setting.
  const reduced = () => getComputedStyle(root).getPropertyValue("--ui-move").trim() === "0";
  const ms = (name) => parseFloat(getComputedStyle(root).getPropertyValue(name)) || 0;
  const themeOf = (el, target) => {
    for (const key of ["theme", "palette"]) {
      const from = el.closest(`[data-${key}]`);
      if (from) target.dataset[key] = from.dataset[key];
      else delete target.dataset[key];
    }
  };

  // ---------- Tabs and segmented controls: sliding indicator, roving focus, arrow keys
  const SELECTED = ':scope > :is([aria-selected="true"], [aria-checked="true"])';
  const ITEMS = ":scope > :is([role=tab], [role=radio])";

  function tabs(el) {
    const move = () => {
      const on = el.querySelector(SELECTED);
      const items = [...el.querySelectorAll(ITEMS)];
      for (const item of items) {
        const index = item === (on || items[0]) ? "0" : "-1";
        if (item.getAttribute("tabindex") !== index) item.setAttribute("tabindex", index);
      }
      if (!on) return el.classList.remove("is-sliding");
      if (!on.offsetWidth) return; // hidden for now: the resize observer calls again once it shows
      // .ui-tabs is position: relative in CSS, so offsetLeft is measured from the tray, never the page
      el.style.setProperty("--ui-x", `${on.offsetLeft}px`);
      el.style.setProperty("--ui-w", `${on.offsetWidth}px`);
      el.classList.add("is-sliding");
      if (on.offsetLeft < el.scrollLeft || on.offsetLeft + on.offsetWidth > el.scrollLeft + el.clientWidth) {
        el.scrollTo({ left: on.offsetLeft - el.clientWidth / 2 + on.offsetWidth / 2, behavior: el.classList.contains("is-ready") && !reduced() ? "smooth" : "instant" });
      }
      // first placement does not animate
      if (!el.classList.contains("is-ready")) requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add("is-ready")));
    };
    const sizes = new ResizeObserver(move);
    const watch = () => { sizes.disconnect(); sizes.observe(el); for (const child of el.children) sizes.observe(child); };
    new MutationObserver((changes) => { if (changes.some((c) => c.type === "childList")) watch(); move(); })
      .observe(el, { childList: true, attributes: true, subtree: true, attributeFilter: ["aria-selected", "aria-checked"] });
    watch();
    document.fonts?.ready.then(move);
    el.addEventListener("keydown", (e) => {
      const items = [...el.querySelectorAll(ITEMS)].filter((i) => !i.disabled && i.getAttribute("aria-disabled") !== "true");
      const at = items.indexOf(document.activeElement);
      if (at < 0) return;
      const back = getComputedStyle(el).direction === "rtl" ? 1 : -1;
      const step = { ArrowRight: -back, ArrowLeft: back, ArrowDown: 1, ArrowUp: -1 }[e.key];
      const next = e.key === "Home" ? items[0] : e.key === "End" ? items.at(-1) : step ? items[(at + step + items.length) % items.length] : null;
      if (!next) return;
      e.preventDefault();
      next.focus();
      next.click(); // automatic activation: the app's own click handler selects it
    });
    move();
  }

  // ---------- Range slider fill
  const fill = (s) => {
    const min = s.min === "" ? 0 : +s.min, max = s.max === "" ? 100 : +s.max;
    s.style.setProperty("--ui-fill", `${max > min ? ((+s.value - min) / (max - min)) * 100 : 0}%`);
  };
  addEventListener("input", (e) => e.target.matches?.(".ui-slider") && fill(e.target));

  // ---------- Scroll reveal, stagger and count-up, when they come into view
  const appear = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) {
      if (!isIntersecting) continue;
      appear.unobserve(target);
      if (target.hasAttribute("data-countup")) countUp(target, parseFloat(target.dataset.countup));
      else target.classList.add("is-in");
    }
  }, { rootMargin: "0px 0px -8% 0px", threshold: 0.12 });

  function decimalsOf(value) {
    return (String(value).split(".")[1] || "").length;
  }

  /** Counts el's number up to `to`. Options: from, decimals, prefix, suffix, locale, duration (ms). */
  function countUp(el, to, options = {}) {
    const d = el.dataset;
    const decimals = options.decimals ?? (d.decimals ? +d.decimals : decimalsOf(d.countup ?? to));
    const format = new Intl.NumberFormat(options.locale ?? d.locale ?? (document.documentElement.lang || undefined), { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
    const prefix = options.prefix ?? d.prefix ?? "", suffix = options.suffix ?? d.suffix ?? "";
    const from = options.from ?? (parseFloat(el.dataset.value) || 0);
    const show = (n) => { el.textContent = prefix + format.format(n) + suffix; };
    el.dataset.value = to;
    cancelAnimationFrame(el._uiCount);
    const duration = options.duration ?? 2 * ms("--ui-dur-slower");
    if (reduced() || !duration) return show(to);
    const start = performance.now();
    const tick = (now) => {
      const t = Math.min(1, (now - start) / duration);
      show(from + (to - from) * (1 - 2 ** (-10 * t))); // the same expo-out as --ui-ease-out
      if (t < 1) el._uiCount = requestAnimationFrame(tick);
      else show(to);
    };
    el._uiCount = requestAnimationFrame(tick);
  }

  // ---------- Touch ripple on .ui-btn, from the point pressed
  addEventListener("pointerdown", (e) => {
    const btn = e.button === 0 && e.target.closest?.(".ui-btn:not(:disabled)");
    if (!btn || btn.closest('[data-ripple="off"]') || reduced()) return;
    const box = btn.getBoundingClientRect();
    const size = 2.5 * Math.max(box.width, box.height);
    const dot = document.createElement("span");
    dot.className = "ui-ripple";
    dot.style.cssText = `width:${size}px;height:${size}px;left:${e.clientX - box.left - size / 2}px;top:${e.clientY - box.top - size / 2}px`;
    btn.append(dot);
    dot.addEventListener("animationend", () => dot.remove(), { once: true });
    setTimeout(() => dot.remove(), 1500);
  }, { passive: true });

  // ---------- Bottom sheet: a click outside closes it (data-dismiss="off" to keep it open)
  let downOutside = false;
  const outside = (e) => {
    const d = e.target;
    if (!(d instanceof HTMLDialogElement) || !d.open || !d.matches(".ui-sheet") || d.dataset.dismiss === "off") return false;
    const r = d.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  addEventListener("pointerdown", (e) => { downOutside = outside(e); });
  addEventListener("click", (e) => { if (downOutside && outside(e)) e.target.close(); downOutside = false; });

  // ---------- Menus: placed under their button, arrow keys, closed after a choice
  const invokerOf = (menu) => menu.id && document.querySelector(`[popovertarget="${CSS.escape(menu.id)}"]`);
  const menuItems = (menu) => [...menu.querySelectorAll(":scope > :not(hr):not(:disabled)")];
  function place(pop, anchor, gap = 4, prefer = "below") {
    const a = anchor.getBoundingClientRect(), p = pop.getBoundingClientRect();
    const room = { below: innerHeight - a.bottom, above: a.top };
    const side = room[prefer] >= p.height + gap || room[prefer] >= room[prefer === "below" ? "above" : "below"] ? prefer : prefer === "below" ? "above" : "below";
    const top = side === "below" ? a.bottom + gap : a.top - p.height - gap;
    const left = pop.matches(".ui-tip") ? a.left + a.width / 2 - p.width / 2 : a.left;
    pop.style.top = `${Math.max(8, Math.min(top, innerHeight - p.height - 8))}px`;
    pop.style.left = `${Math.max(8, Math.min(left, innerWidth - p.width - 8))}px`;
  }
  function menu(el) {
    el.setAttribute("role", "menu");
    for (const item of menuItems(el)) if (!item.hasAttribute("role")) item.setAttribute("role", "menuitem");
    const invoker = invokerOf(el);
    invoker?.setAttribute("aria-haspopup", "menu");
    el.addEventListener("keydown", (e) => {
      const items = menuItems(el), at = items.indexOf(document.activeElement);
      const next = { ArrowDown: items[(at + 1) % items.length], ArrowUp: items[(at - 1 + items.length) % items.length], Home: items[0], End: items.at(-1) }[e.key];
      if (next) { e.preventDefault(); next.focus(); }
    });
    el.addEventListener("click", (e) => { if (e.target.closest(".ui-menu > :not(hr)")?.parentElement === el) el.hidePopover(); });
  }
  addEventListener("toggle", (e) => {
    const el = e.target;
    if (!(el instanceof HTMLElement) || !el.matches(".ui-menu") || e.newState !== "open") return;
    const invoker = invokerOf(el);
    if (invoker) { themeOf(invoker, el); place(el, invoker); }
    menuItems(el)[0]?.focus();
  }, true);
  const replace = () => {
    for (const el of document.querySelectorAll(".ui-menu:popover-open")) { const i = invokerOf(el); if (i) place(el, i); }
    hideTip();
  };
  addEventListener("resize", replace);
  addEventListener("scroll", replace, true);

  // ---------- Tooltips: data-tip="…" on any element
  let tip, tipFor, tipTimer;
  function showTip(el) {
    clearTimeout(tipTimer);
    if (!tip) {
      tip = Object.assign(document.createElement("div"), { className: "ui ui-tip", id: "ui-tip" });
      tip.setAttribute("role", "tooltip");
      tip.setAttribute("popover", "manual");
      document.body.append(tip);
    }
    tipFor?.removeAttribute("aria-describedby");
    tipFor = el;
    tip.textContent = el.dataset.tip;
    themeOf(el, tip);
    el.setAttribute("aria-describedby", "ui-tip");
    if (!tip.matches(":popover-open")) tip.showPopover();
    place(tip, el, 6, "above");
  }
  function hideTip() {
    clearTimeout(tipTimer);
    tipFor?.removeAttribute("aria-describedby");
    tipFor = null;
    if (tip?.matches(":popover-open")) tip.hidePopover();
  }
  addEventListener("pointerover", (e) => {
    const el = e.target.closest?.("[data-tip]");
    if (!el || el === tipFor) return;
    clearTimeout(tipTimer);
    tipTimer = setTimeout(() => showTip(el), tip?.matches(":popover-open") ? 0 : 400);
  });
  addEventListener("pointerout", (e) => {
    const el = e.target.closest?.("[data-tip]");
    if (el && !el.contains(e.relatedTarget)) { clearTimeout(tipTimer); if (el === tipFor) hideTip(); }
  });
  addEventListener("focusin", (e) => { const el = e.target.closest?.("[data-tip]"); if (el?.matches(":focus-visible")) showTip(el); });
  addEventListener("focusout", (e) => { if (e.target === tipFor) hideTip(); });
  addEventListener("pointerdown", hideTip);
  addEventListener("keydown", (e) => { if (e.key === "Escape") hideTip(); });

  // ---------- Toasts
  let toasts;
  /** Shows a short message at the bottom. Options: tone ("ok" | "danger"), action ({ label, onClick }), duration (ms, 0 = stays). */
  function toast(message, { tone, action, duration = 4000 } = {}) {
    if (!toasts) {
      toasts = Object.assign(document.createElement("div"), { className: "ui ui-toasts" });
      toasts.setAttribute("role", "status");
      toasts.setAttribute("popover", "manual");
      toasts.setAttribute("aria-live", "polite");
      document.body.append(toasts);
    }
    if (!toasts.matches(":popover-open")) toasts.showPopover();
    else if (document.querySelector("dialog:modal")) { toasts.hidePopover(); toasts.showPopover(); } // back above the dialog
    const item = Object.assign(document.createElement("div"), { className: `ui-toast${tone ? ` ui-toast-${tone}` : ""}` });
    item.append(Object.assign(document.createElement("span"), { textContent: message }));
    let timer;
    const close = () => {
      if (item.classList.contains("is-leaving")) return;
      clearTimeout(timer);
      item.classList.add("is-leaving");
      const gone = () => { item.remove(); if (!toasts.children.length && toasts.matches(":popover-open")) toasts.hidePopover(); };
      item.addEventListener("transitionend", gone, { once: true });
      setTimeout(gone, ms("--ui-dur-fast") + 80);
    };
    if (action) {
      const btn = Object.assign(document.createElement("button"), { className: "ui-btn ui-btn-sm ui-btn-ghost", textContent: action.label });
      btn.onclick = () => { action.onClick?.(); close(); };
      item.append(btn);
    }
    const wait = () => { clearTimeout(timer); if (duration) timer = setTimeout(close, duration); };
    item.addEventListener("pointerenter", () => clearTimeout(timer));
    item.addEventListener("pointerleave", wait);
    toasts.append(item);
    while (toasts.querySelectorAll(":scope > :not(.is-leaving)").length > 3) toasts.querySelector(":scope > :not(.is-leaving)").remove();
    wait();
    return { close };
  }

  /** Runs update() as a crossfading view transition where the browser has them. */
  function transition(update) {
    if (!document.startViewTransition) return Promise.resolve(update());
    return document.startViewTransition(update).finished;
  }

  // ---------- Set up everything under a node; runs on load and for every node added later
  function scan(node = document) {
    const all = (selector) => [...(node.matches?.(selector) ? [node] : []), ...(node.querySelectorAll?.(selector) ?? [])];
    for (const el of all(".ui-tabs")) if (once(el, "tabs")) tabs(el);
    for (const el of all(".ui-switch")) if (!el.hasAttribute("role")) el.setAttribute("role", "switch");
    for (const el of all(".ui-slider")) fill(el);
    for (const el of all(".ui-menu")) if (once(el, "menu")) menu(el);
    // icon-only (no letters or digits, e.g. "↻"): the tip becomes its name
    for (const el of all("[data-tip]")) if (!el.hasAttribute("aria-label") && !/[\p{L}\p{N}]/u.test(el.textContent)) el.setAttribute("aria-label", el.dataset.tip);
    for (const el of all(".ui-stagger")) [...el.children].forEach((child, i) => child.style.setProperty("--ui-i", i));
    for (const el of all(".ui-reveal, .ui-stagger, [data-countup]")) if (once(el, "appear")) appear.observe(el);
  }
  const start = () => {
    scan();
    new MutationObserver((changes) => {
      for (const c of changes) for (const n of c.addedNodes) if (n.nodeType === 1 && n !== tip && n !== toasts) scan(n);
    }).observe(root, { childList: true, subtree: true });
  };
  if (document.readyState === "loading") addEventListener("DOMContentLoaded", start, { once: true });
  else start();

  globalThis.uiKit = { scan, toast, countUp, transition, reduced };
})();
