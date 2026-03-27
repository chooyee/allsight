const NAV_ITEMS = [
  {
    hash: "#/entities",
    label: "Entities",
    icon: `<svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4"/></svg>`,
  },
  {
    hash: "#/timeline",
    label: "Timeline",
    icon: `<svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M13 17h8m0 0V9m0 8l-8-8-4 4-6-6"/></svg>`,
  },
  {
    hash: "#/risk",
    label: "Risk",
    icon: `<svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"/></svg>`,
  },
  {
    hash: "#/macro",
    label: "Macro",
    icon: `<svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M3 12h18M6 8h12M6 16h12"/><circle cx="18" cy="6" r="2.25" stroke-width="1.5"/><circle cx="6" cy="18" r="2.25" stroke-width="1.5"/></svg>`,
  },
  {
    hash: "#/graph",
    label: "Graph",
    icon: `<svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><circle cx="6" cy="6" r="2.5" stroke-width="1.5"/><circle cx="18" cy="6" r="2.5" stroke-width="1.5"/><circle cx="12" cy="18" r="2.5" stroke-width="1.5"/><path stroke-linecap="round" stroke-width="1.5" d="M8.5 7l3 8.5M15.5 7l-3 8.5"/></svg>`,
  },
  {
    hash: "#/ops",
    label: "Ops",
    icon: `<svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M8 9l3 3-3 3m5 0h3M5 20h14a2 2 0 002-2V6a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"/></svg>`,
  },
];

export function renderNav(container, currentHash) {
  container.innerHTML = `
    <div class="flex flex-col items-center xl:items-stretch gap-1 flex-1">
      <div class="mb-4 flex items-center justify-center xl:justify-start gap-2 px-2 py-3">
        <div class="h-8 w-8 rounded-lg bg-cyan/15 flex items-center justify-center">
          <svg class="h-4 w-4 text-cyan" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"/></svg>
        </div>
        <span class="nav-item-label font-display text-sm font-bold tracking-wide text-white">AllSight</span>
      </div>
      ${NAV_ITEMS.map((item) => `
        <a href="${item.hash}" class="nav-item ${currentHash === item.hash ? "active" : ""}" data-hash="${item.hash}">
          ${item.icon}
          <span class="nav-item-label">${item.label}</span>
        </a>
      `).join("")}
    </div>
    <div class="mt-auto flex flex-col items-center xl:items-stretch gap-2 pb-2">
      <a href="/" class="nav-item text-mist/40 hover:text-mist/70" title="Back to V1">
        <svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M11 17l-5-5m0 0l5-5m-5 5h12"/></svg>
        <span class="nav-item-label">V1 Dashboard</span>
      </a>
    </div>
  `;
}
