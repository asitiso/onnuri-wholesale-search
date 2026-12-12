'use strict';

// All suppliers start immediately. Only a slow search in an inactive, extension-
// owned tab borrows the selected tab slot of a separate, unfocused Chrome window.
// The queue controls rendering only. It never submits or repeats a search.
function createSearchViewport(chromeApi, {delay = 2600, slice = 3800} = {}) {
  const pending = new Set();
  let pumping = false;
  let helper;
  const anchorUrl = () => chromeApi.runtime.getURL('search-standby.html');

  async function getHelper() {
    if (helper) {
      try {
        const current = await chromeApi.windows.get(helper.windowId, {populate: true});
        if (!current.focused && current.tabs?.length === 1 && current.tabs[0].id === helper.anchorId) return helper;
      } catch { /* Staff may close the helper while a search is running. */ }
      await releaseAnchor();
    }
    const created = await chromeApi.windows.create({type: 'normal', url: anchorUrl(), focused: false});
    const [anchor] = await chromeApi.tabs.query({windowId: created.id});
    if (!anchor || (anchor.pendingUrl || anchor.url) !== anchorUrl()) return;
    helper = {windowId: created.id, anchorId: anchor.id};
    return helper;
  }

  async function releaseAnchor() {
    const current = helper;
    helper = undefined;
    if (!current) return;
    try {
      const anchor = await chromeApi.tabs.get(current.anchorId);
      if (anchor.windowId === current.windowId && (anchor.pendingUrl || anchor.url) === anchorUrl()) {
        await chromeApi.tabs.remove(anchor.id);
      }
    } catch { /* Only the blank tab we created is eligible for removal. */ }
  }

  async function render(entry) {
    const {owner, storageKey} = entry;
    if (!entry.live() || !Number.isInteger(owner.tabId)) return;
    const tab = await chromeApi.tabs.get(owner.tabId);
    if (tab.active || tab.highlighted || tab.pinned || (tab.groupId ?? -1) !== -1) return;
    const binding = await chromeApi.storage.local.get(storageKey);
    const origin = await chromeApi.windows.get(tab.windowId);
    if (binding[storageKey] !== tab.id || origin.type !== 'normal' || !entry.live()) return;
    const target = await getHelper();
    if (!target || !entry.live()) return;
    const current = await chromeApi.tabs.get(tab.id);
    if (current.windowId !== tab.windowId || current.active || current.highlighted || !entry.live()) return;
    try {
      await chromeApi.tabs.move(tab.id, {windowId: target.windowId, index: -1});
      if (!entry.live()) return;
      await chromeApi.tabs.update(tab.id, {active: true});
      await new Promise(resolve => {
        const timer = setTimeout(resolve, slice);
        entry.wake = () => { clearTimeout(timer); resolve(); };
        if (!entry.live()) entry.wake();
      });
    } finally {
      entry.wake = null;
      try {
        const located = await chromeApi.tabs.get(tab.id);
        const window = await chromeApi.windows.get(target.windowId);
        // Respect a window/tab the employee moved or started using manually.
        if (located.windowId === target.windowId && !window.focused) {
          // Moving an active tab can select it in its destination. Park the
          // selection on our own anchor before returning the now-inactive tab.
          await chromeApi.tabs.update(target.anchorId, {active: true});
          await chromeApi.tabs.move(tab.id, {windowId: tab.windowId, index: tab.index});
        }
      } catch { /* A closed original window must never cause the shop tab to be closed. */ }
    }
  }

  async function pump() {
    if (pumping) return;
    pumping = true;
    try {
      while (pending.size) {
        const entry = pending.values().next().value;
        pending.delete(entry);
        if (!entry.live()) continue;
        entry.rendering = render(entry).catch(() => { /* Ordinary parallel search continues independently. */ });
        await entry.rendering;
        if (entry.live()) entry.timer = setTimeout(() => enqueue(entry), delay);
      }
      await releaseAnchor();
    } finally {
      pumping = false;
      if (pending.size) void pump();
    }
  }

  function enqueue(entry) {
    if (!entry.live()) return;
    pending.add(entry);
    void pump();
  }

  return function watch(owner, storageKey, deadline) {
    let done = false;
    const entry = {owner, storageKey, live: () => !done && !owner.cancelled && Date.now() < deadline};
    entry.timer = setTimeout(() => enqueue(entry), delay);
    return () => {
      done = true;
      clearTimeout(entry.timer);
      pending.delete(entry);
      entry.wake?.();
      return entry.rendering;
    };
  };
}
if (typeof module !== 'undefined') module.exports = {createSearchViewport};
