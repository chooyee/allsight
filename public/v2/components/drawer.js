const drawerEl = document.getElementById("detailDrawer");
const drawerTitle = document.getElementById("drawerTitle");
const drawerContent = document.getElementById("drawerContent");
const drawerClose = document.getElementById("drawerClose");

let isOpen = false;

export function openDrawer(title, html) {
  drawerTitle.textContent = title;
  drawerContent.innerHTML = typeof html === "function" ? html() : html;
  drawerEl.classList.add("open");
  isOpen = true;
}

export function closeDrawer() {
  drawerEl.classList.remove("open");
  isOpen = false;
}

export function isDrawerOpen() {
  return isOpen;
}

drawerClose.addEventListener("click", closeDrawer);

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && isOpen) closeDrawer();
});
