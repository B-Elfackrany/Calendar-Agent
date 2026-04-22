const MENU_ID = "calendar-agent-add-to-calendar";
const PENDING_KEY = "ca_pending";

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: MENU_ID,
    title: "Add to Calendar",
    contexts: ["selection"],
  });
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== MENU_ID) return;
  const text = info.selectionText?.trim();
  if (!text) return;
  await chrome.storage.session.set({
    [PENDING_KEY]: {
      text,
      pageTitle: tab?.title,
      pageUrl: tab?.url,
    },
  });
  // chrome.action.openPopup is only available from a user gesture in MV3,
  // and the right-click counts. Fallback: the next time the user opens the
  // popup themselves, the pending text is still in session storage.
  try {
    await chrome.action.openPopup();
  } catch {
    // ignore — user can click the toolbar icon to retrieve.
  }
});
