// 管理员解锁按钮：放在站点导航栏。点击弹出密码框，验证通过写入 sessionStorage
// （key 与 /admin/photos 管理页共享），解锁后上传/管理页免输密码。
// 验证通过后会自动跳转管理页。

const SESSION_KEY = "photos-admin-password";

const ADMIN_ICON_UNLOCKED = `
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <rect x="4" y="11" width="16" height="10" rx="2"></rect>
    <path d="M8 11V7a4 4 0 0 1 7.9-.8"></path>
    <circle cx="12" cy="16" r="1" fill="currentColor" stroke="none"></circle>
  </svg>`;

const ADMIN_ICON_LOCKED = `
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <rect x="4" y="11" width="16" height="10" rx="2"></rect>
    <path d="M8 11V7a4 4 0 0 1 8 0v4"></path>
    <circle cx="12" cy="16" r="1" fill="currentColor" stroke="none"></circle>
  </svg>`;

const readSession = (): string | null => {
  try {
    return sessionStorage.getItem(SESSION_KEY);
  } catch {
    return null;
  }
};

const probePassword = async (password: string): Promise<boolean> => {
  try {
    const response = await fetch("/api/photos-upload", {
      method: "PATCH",
      headers: { "Content-Type": "application/json", "x-admin-password": password },
      body: JSON.stringify({ action: "update-photo", key: "__probe__", tags: [] }),
    });
    return response.status !== 401 && response.status !== 500;
  } catch {
    return false;
  }
};

function initAdminToggle(container: HTMLElement) {
  const button = container.querySelector<HTMLButtonElement>("#admin-toggle-button");
  const panel = container.querySelector<HTMLDivElement>("#admin-toggle-panel");
  const input = container.querySelector<HTMLInputElement>("#admin-toggle-input");
  const errorEl = container.querySelector<HTMLParagraphElement>("#admin-toggle-error");

  if (!button || !panel || !input || !errorEl) {
    return;
  }

  const render = () => {
    const unlocked = Boolean(readSession());
    button.innerHTML = unlocked ? ADMIN_ICON_UNLOCKED : ADMIN_ICON_LOCKED;
    button.setAttribute("aria-label", unlocked ? "管理员已解锁" : "管理员解锁");
    button.classList.toggle("admin-toggle-unlocked", unlocked);
  };

  const closePanel = () => {
    panel.hidden = true;
    input.value = "";
    errorEl.hidden = true;
    errorEl.textContent = "";
  };

  button.addEventListener("click", (event) => {
    event.stopPropagation();
    if (readSession()) {
      // 已解锁：再次点击 = 锁定
      sessionStorage.removeItem(SESSION_KEY);
      render();
      return;
    }
    const isHidden = panel.hidden;
    panel.hidden = !isHidden;
    if (!panel.hidden) {
      input.focus();
    }
  });

  document.addEventListener("click", (event) => {
    if (!panel.hidden && !container.contains(event.target as Node)) {
      closePanel();
    }
  });

  const submit = async () => {
    const value = input.value.trim();
    if (!value) {
      errorEl.hidden = false;
      errorEl.textContent = "请输入管理密码";
      return;
    }

    errorEl.hidden = false;
    errorEl.textContent = "验证中...";
    const ok = await probePassword(value);

    if (ok) {
      sessionStorage.setItem(SESSION_KEY, value);
      render();
      closePanel();
      window.location.href = "/admin/photos";
    } else {
      errorEl.textContent = "密码错误或服务端未配置";
    }
  };

  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      submit();
    }
  });

  const submitButton = container.querySelector<HTMLButtonElement>("#admin-toggle-submit");
  submitButton?.addEventListener("click", submit);

  render();
}

const containers = document.querySelectorAll<HTMLElement>("[data-admin-toggle]");
containers.forEach(initAdminToggle);
