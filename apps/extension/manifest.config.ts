import { defineManifest } from "@crxjs/vite-plugin";

export default defineManifest({
  manifest_version: 3,
  name: "Calendar Agent",
  description: "Paste or right-click event text → Google Calendar event",
  version: "0.0.1",
  action: {
    default_title: "Calendar Agent",
    default_popup: "src/popup/index.html",
  },
  background: {
    service_worker: "src/background.ts",
    type: "module",
  },
  permissions: ["storage", "contextMenus", "activeTab", "clipboardRead"],
  host_permissions: ["http://localhost:3000/*"],
  commands: {
    _execute_action: {
      suggested_key: {
        default: "Ctrl+Shift+K",
        mac: "Command+Shift+K",
      },
      description: "Open Calendar Agent popup",
    },
  },
});
