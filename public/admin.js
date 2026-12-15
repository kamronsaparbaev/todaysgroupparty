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

function addText(parent, tag, text, className) {
  const element = document.createElement(tag);
  element.textContent = text;
  if (className) element.className = className;
  parent.append(element);
  return element;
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
  } else for (const wish of data.wishes) {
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

  const ideaList = document.querySelector("#admin-ideas");
  ideaList.replaceChildren();
  document.querySelector("#idea-count").textContent = `${data.ideas.length} сохранено`;
  for (const idea of data.ideas) {
    const card = document.createElement("article");
    card.className = "item-card";
    addText(card, "span", idea.anonymous ? "Анонимная идея" : "Идея", "tag");
    addText(card, "p", idea.text, "item-text");
    addText(card, "p", `Автор: ${idea.authorName}`, "byline");
    ideaList.append(card);
  }

  const imageList = document.querySelector("#admin-images");
  imageList.replaceChildren();
  document.querySelector("#image-count").textContent = `${data.imageSubmissions.length} загрузок`;
  for (const image of data.imageSubmissions) {
    const card = document.createElement("article");
    card.className = "item-card";
    const preview = document.createElement("img");
    preview.className = "admin-image";
    preview.src = `/uploads/${image.fileName}`;
    preview.alt = image.originalName;
    addText(card, "p", image.originalName, "item-text");
    addText(card, "p", `Отправил(а): ${image.authorName} · ${image.status}`, "byline");
    const actions = document.createElement("div");
    actions.className = "admin-actions";
    if (image.status === "pending") {
      for (const [action, label, reject] of [["approve", "Одобрить", false], ["reject", "Отклонить", true]]) {
        const button = addText(actions, "button", label, reject ? "reject-button" : "");
        button.type = "button";
        button.addEventListener("click", async () => {
          try {
            await api(`/api/images/${image.id}/${action}`, { method: "POST", body: "{}" });
            status(reject ? "Изображение отклонено." : "Изображение опубликовано.");
            await loadAdminData();
          } catch (error) {
            status(error.message, true);
          }
        });
      }
    }
    card.append(preview, actions);
    imageList.append(card);
  }

  const bunkerList = document.querySelector("#admin-bunker");
  bunkerList.replaceChildren();
  document.querySelector("#bunker-count").textContent = `${data.bunkerCards.length} сохранено`;
  for (const cardData of data.bunkerCards) {
    const card = document.createElement("article");
    card.className = "item-card";
    addText(card, "span", cardData.type, "tag");
    addText(card, "h3", cardData.title, "item-text");
    if (cardData.text) addText(card, "p", cardData.text, "admin-card-text");
    addText(card, "p", `Автор: ${cardData.authorName}`, "byline");
    bunkerList.append(card);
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

    document.querySelector("#export-bunker").addEventListener("click", async () => {
      try {
        const response = await fetch(`${prefix}/api/bunker/cards/export`);
        if (!response.ok) throw new Error("Не удалось экспортировать карточки.");
        const blob = await response.blob();
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = "bunker-cards.json";
        link.click();
        URL.revokeObjectURL(url);
      } catch (error) {
        status(error.message, true);
      }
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
