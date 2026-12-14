const prefix = window.location.pathname.replace(/\/$/, "");
const loginView = document.querySelector("#admin-login");
const adminView = document.querySelector("#admin-view");
const logoutButton = document.querySelector("#admin-logout");
const statusMessage = document.querySelector("#admin-status");
const categoryNames = {
  gifts: "Подарки",
  experiences: "Впечатления",
  personal_wishes: "Личные желания",
  funny_wishes: "Смешные желания",
  adult_19_plus: "Желания 19+",
};

function status(message, error = false) {
  statusMessage.textContent = message;
  statusMessage.classList.toggle("error", error);
}

async function api(path, options = {}) {
  const response = await fetch(`${prefix}${path}`, {
    ...options,
    headers: { "Content-Type": "application/json", ...options.headers },
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Что-то пошло не так.");
  return result;
}

function render(data) {
  adminView.hidden = false;
  loginView.hidden = true;
  logoutButton.hidden = false;
  document.querySelector("#answers-visible").checked = data.confessionsVisible;
  document.querySelector("#authors-visible").checked = data.authorsVisible;
  document.querySelector("#wishes-visible").checked = data.wishesVisible;
  document.querySelector("#wish-authors-visible").checked = data.wishAuthorsVisible;
  document.querySelector("#submission-count").textContent = `${data.confessions.length} сохранено`;
  const list = document.querySelector("#admin-confessions");
  list.replaceChildren();
  if (!data.confessions.length) {
    const empty = document.createElement("p");
    empty.className = "empty-state";
    empty.textContent = "Ответов пока нет.";
    list.append(empty);
  } else {
    for (const confession of data.confessions) {
      const card = document.createElement("article");
      card.className = "item-card confession-card";
      const prompt = document.createElement("span");
      prompt.className = "tag";
      prompt.textContent = confession.prompt;
      const text = document.createElement("p");
      text.className = "item-text";
      text.textContent = confession.text;
      const author = document.createElement("p");
      author.className = "byline";
      author.textContent = `Отправил(а) ${confession.authorName}`;
      card.append(prompt, text, author);
      list.append(card);
    }
  }

  const wishList = document.querySelector("#admin-wishes");
  wishList.replaceChildren();
  document.querySelector("#wish-count").textContent = `${data.wishes.length} сохранено`;
  if (!data.wishes.length) {
    const empty = document.createElement("p");
    empty.className = "empty-state";
    empty.textContent = "Желаний пока нет.";
    wishList.append(empty);
    return;
  }
  for (const wish of data.wishes) {
    const card = document.createElement("article");
    card.className = "item-card";
    const category = document.createElement("span");
    category.className = "tag";
    category.textContent = categoryNames[wish.category] || wish.category;
    const text = document.createElement("p");
    text.className = "item-text";
    text.textContent = wish.text;
    const author = document.createElement("p");
    author.className = "byline";
    const publishedName = wish.displayName ? ` · Имя для публикации: ${wish.displayName}` : " · Анонимно";
    author.textContent = `Автор: ${wish.authorName}${publishedName}`;
    card.append(category, text, author);
    wishList.append(card);
  }
}

async function loadAdminData() {
  render(await api("/api/data"));
}

document.querySelector("#admin-login-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const password = new FormData(form).get("password");
  try {
    await api("/api/login", { method: "POST", body: JSON.stringify({ password }) });
    form.reset();
    status("");
    await loadAdminData();
  } catch (error) {
    status(error.message, true);
  }
});

document.querySelector("#save-settings").addEventListener("click", async () => {
  try {
    await api("/api/settings", {
      method: "POST",
      body: JSON.stringify({
        confessionsVisible: document.querySelector("#answers-visible").checked,
        authorsVisible: document.querySelector("#authors-visible").checked,
        wishesVisible: document.querySelector("#wishes-visible").checked,
        wishAuthorsVisible: document.querySelector("#wish-authors-visible").checked,
      }),
    });
    status("Настройки видимости сохранены.");
  } catch (error) {
    status(error.message, true);
  }
});

logoutButton.addEventListener("click", async () => {
  try {
    await api("/api/logout", { method: "POST", body: "{}" });
    adminView.hidden = true;
    loginView.hidden = false;
    logoutButton.hidden = true;
    status("");
  } catch (error) {
    status(error.message, true);
  }
});

api("/api/data")
  .then(render)
  .catch((error) => {
    if (error.message !== "Требуется вход администратора.") status(error.message, true);
  });
