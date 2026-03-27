const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * Generate month options for the last N months.
 * @param {number} count
 * @returns {{ value: string, label: string }[]}
 */
export function getMonthOptions(count = 24) {
  const now = new Date();
  const options = [];
  for (let i = 0; i < count; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    const label = `${MONTH_NAMES[d.getMonth()]} ${d.getFullYear()}`;
    options.push({ value, label });
  }
  return options;
}

/**
 * Render from/to month selectors into a container.
 * @param {HTMLElement} container
 * @param {{ fromId?: string, toId?: string, defaultFrom?: string, defaultTo?: string, onChange: (range: { from: string, to: string }) => void }} opts
 */
export function renderMonthSelectors(container, { fromId = "monthFrom", toId = "monthTo", defaultFrom = "", defaultTo = "", onChange }) {
  const months = getMonthOptions(24);

  container.innerHTML = `
    <div class="flex flex-wrap items-end gap-3">
      <div class="grid gap-1.5">
        <span class="font-mono text-[10px] uppercase tracking-[0.24em] text-mist/50">From</span>
        <select id="${fromId}" class="cortex-input rounded-xl px-4 py-2 text-sm text-white outline-none">
          <option value="">All time</option>
          ${months.map((m) => `<option value="${m.value}"${m.value === defaultFrom ? " selected" : ""}>${m.label}</option>`).join("")}
        </select>
      </div>
      <div class="grid gap-1.5">
        <span class="font-mono text-[10px] uppercase tracking-[0.24em] text-mist/50">To</span>
        <select id="${toId}" class="cortex-input rounded-xl px-4 py-2 text-sm text-white outline-none">
          <option value="">Latest</option>
          ${months.map((m) => `<option value="${m.value}"${m.value === defaultTo ? " selected" : ""}>${m.label}</option>`).join("")}
        </select>
      </div>
    </div>
  `;

  const fromEl = container.querySelector(`#${fromId}`);
  const toEl = container.querySelector(`#${toId}`);

  function fireChange() {
    onChange({ from: fromEl.value, to: toEl.value });
  }

  fromEl.addEventListener("change", fireChange);
  toEl.addEventListener("change", fireChange);
}

/**
 * Read current values from month selectors.
 * @param {HTMLElement} container
 * @param {{ fromId?: string, toId?: string }} opts
 * @returns {{ from: string, to: string }}
 */
export function getMonthRange(container, { fromId = "monthFrom", toId = "monthTo" } = {}) {
  return {
    from: container.querySelector(`#${fromId}`)?.value || "",
    to: container.querySelector(`#${toId}`)?.value || "",
  };
}
