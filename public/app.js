const categoryNames = {
  place: "Место",
  trips: "Поездки",
  movies: "Фильмы",
  karaoke: "Караоке",
  food: "Еда",
  other: "Другое",
  gifts: "Подарки",
  experiences: "Впечатления",
  personal_wishes: "Личные желания",
  funny_wishes: "Смешные желания",
  adult_19_plus: "Желания 19+",
};

const loginView = document.querySelector("#login-view");
const accessView = document.querySelector("#access-view");
const appView = document.querySelector("#app-view");
const statusMessage = document.querySelector("#status");
let currentMember = null;
let currentData = null;
let activeTab = "ideas";

function showStatus(message, isError = false) {
  statusMessage.textContent = message;
  statusMessage.classList.toggle("error", isError);
}

async function api(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { "Content-Type": "application/json", ...options.headers },
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Что-то пошло не так.");
  return result;
}

async function apiForm(url, form) {
  const response = await fetch(url, { method: "POST", body: new FormData(form) });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Что-то пошло не так.");
  return result;
}

function formValues(form) {
  return Object.fromEntries(new FormData(form).entries());
}

function addText(parent, tag, text, className) {
  const element = document.createElement(tag);
  element.textContent = text;
  if (className) element.className = className;
  parent.append(element);
  return element;
}

async function refreshData() {
  currentData = await api("/api/data");
  renderIdeas();
  renderGallery();
  renderBunkerLeaderboard();
  renderWishes();
  renderConfessions();
  renderKahoot();
}

function renderIdeas() {
  const list = document.querySelector("#ideas-list");
  list.replaceChildren();
  const filter = document.querySelector("#idea-filter").value;
  const ideas = currentData.ideas.filter((idea) => filter === "all" || idea.category === filter);
  if (!ideas.length) return addText(list, "p", "Идей пока нет. Добавьте первую.", "empty-state");
  for (const idea of ideas) {
    const card = document.createElement("article");
    card.className = "item-card";
    addText(card, "span", categoryNames[idea.category], "tag");
    addText(card, "p", idea.text, "item-text");
    addText(card, "p", idea.authorName ? `Добавил(а) ${idea.authorName}` : "Анонимная идея", "byline");
    const voteRow = document.createElement("div");
    voteRow.className = "vote-row";
    for (const [vote, label] of [["yes", `Я за · ${idea.yes}`], ["no", `Не для меня · ${idea.no}`]]) {
      const button = addText(voteRow, "button", label, `vote-button${idea.viewerVote === vote ? " selected" : ""}`);
      button.type = "button";
      button.setAttribute("aria-pressed", String(idea.viewerVote === vote));
      button.addEventListener("click", async () => {
        try {
          await api(`/api/ideas/${idea.id}/vote`, {
            method: "POST",
            body: JSON.stringify({ vote: idea.viewerVote === vote ? null : vote }),
          });
          await refreshData();
        } catch (error) {
          showStatus(error.message, true);
        }

      });
    }
    card.append(voteRow);
    list.append(card);
  }
}

function renderGallery() {
  const list = document.querySelector("#gallery-list");
  list.replaceChildren();
  const images = currentData.galleryImages || [];
  document.querySelector("#gallery-count").textContent = `${images.length} изображений`;
  for (const image of images) {
    const card = document.createElement("article");
    card.className = "gallery-card";
    const imageElement = document.createElement("img");
    imageElement.src = image.src;
    imageElement.alt = image.name;
    imageElement.loading = "lazy";
    const footer = document.createElement("div");
    footer.className = "gallery-card-footer";
    addText(footer, "span", image.credit ? `${image.name} · ${image.credit}` : image.name, "gallery-name");
    const download = addText(footer, "a", "Скачать", "download-button");
    download.href = image.src;
    download.download = image.name;
    card.append(imageElement, footer);
    list.append(card);
  }
}

function renderBunkerLeaderboard() {
  const list = document.querySelector("#bunker-leaderboard");
  list.replaceChildren();
  const entries = currentData.bunkerLeaderboard || [];
  if (!entries.length) return addText(list, "p", "Пока нет добавленных карточек.", "empty-state");
  entries.forEach((entry, index) => {
    const row = document.createElement("div");
    row.className = "leaderboard-row";
    addText(row, "span", `#${index + 1}`, "leaderboard-rank");
    addText(row, "strong", entry.name, "leaderboard-name");
    addText(row, "span", `${entry.count} ${entry.count === 1 ? "карточка" : "карточек"}`, "leaderboard-count");
    list.append(row);
  });
}

function renderWishes() {
  const list = document.querySelector("#wishes-list");
  list.replaceChildren();
  if (!currentData.wishes.length) return addText(list, "p", "Желаний пока нет. Добавьте то, о чём мечтаете.", "empty-state");
  for (const wish of currentData.wishes) {
    const card = document.createElement("article");
    card.className = "item-card";
    addText(card, "span", categoryNames[wish.category], "tag");
    addText(card, "p", wish.text, "item-text");
    const author = wish.authorName || "Анонимно";
    const visibility = wish.isOwn && !currentData.wishesVisible ? " · видите только вы" : "";
    addText(card, "p", `${author}${visibility}`, "byline");
    list.append(card);
  }
}

function renderConfessions() {
  const list = document.querySelector("#confessions-list");
  list.replaceChildren();
  if (!currentData.confessionsVisible) {
    return addText(list, "p", "Признания скрыты, пока администратор не решит показать их.", "empty-state");
  }
  if (!currentData.confessions.length) return addText(list, "p", "Пока нет опубликованных признаний.", "empty-state");
  for (const confession of currentData.confessions) {
    const card = document.createElement("article");
    card.className = "item-card confession-card";
    addText(card, "span", confession.prompt, "tag");
    addText(card, "p", confession.text, "item-text");
    if (confession.authorName) addText(card, "p", `Опубликовал(а) ${confession.authorName}`, "byline");
    list.append(card);
  }
}

function renderKahoot() {
  document.querySelector("#kahoot-title").textContent = currentData.kahootTitle;
  const names = currentData.kahootParticipants;
  const list = document.querySelector("#kahoot-list");
  list.replaceChildren();
  if (!names.length) addText(list, "p", "Участников пока нет. Будьте первым!", "empty-state");
  for (const name of names) {
    const card = document.createElement("article");
    card.className = "item-card participant-card";
    addText(card, "span", name, "item-text");
    list.append(card);
  }
  const participating = currentData.kahootParticipating;
  const button = document.querySelector("#kahoot-toggle");
  button.textContent = participating ? "Я передумал(а)" : "Я участвую";
  button.classList.toggle("secondary-button", participating);
  button.classList.toggle("primary-button", !participating);
}

function showApp(member) {
  currentMember = member;
  document.querySelector("#member-name").textContent = member.name;
  document.querySelector("#member-bar").hidden = false;
  loginView.hidden = true;
  appView.hidden = false;
  switchTab("ideas", false);
  window.scrollTo({ top: 0, behavior: "instant" });
  refreshData().catch((error) => showStatus(error.message, true));
}

function showMemberLogin() {
  document.body.classList.remove("access-gate");
  accessView.hidden = true;
  loginView.hidden = false;
}

document.querySelector("#access-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const body = formValues(form);
  try {
    await api("/api/access", { method: "POST", body: JSON.stringify(body) });
    form.reset();
    showStatus("");
    showMemberLogin();
  } catch (error) {
    showStatus(error.message, true);
  }
});

function switchTab(tab, shouldScroll = true) {
  activeTab = tab;
  document.querySelectorAll(".tab").forEach((button) => {
    const selected = button.dataset.tab === tab;
    button.classList.toggle("active", selected);
    button.setAttribute("aria-current", selected ? "page" : "false");
  });
  if (shouldScroll) {
    document.querySelector(`#${tab}-page`).scrollIntoView({ behavior: "smooth", block: "start" });
  }
}

async function submitForm(form, url, makeBody = formValues) {
  try {
    await api(url, { method: "POST", body: JSON.stringify(makeBody(form)) });
    form.reset();
    showStatus("Сохранено.");
    await refreshData();
  } catch (error) {
    showStatus(error.message, true);
  }
}

document.querySelector("#login-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const body = formValues(event.currentTarget);
  try {
    const member = await api("/api/login", { method: "POST", body: JSON.stringify(body) });
    showStatus("");
    showApp(member);
  } catch (error) {
    showStatus(error.message, true);
  }
});

document.querySelector("#logout").addEventListener("click", async () => {
  try {
    await api("/api/logout", { method: "POST", body: "{}" });
    currentMember = null;
    appView.hidden = true;
    document.querySelector("#member-bar").hidden = true;
    loginView.hidden = false;
    showStatus("");
  } catch (error) {
    showStatus(error.message, true);
  }
});

document.querySelectorAll(".tab").forEach((button) => {
  button.addEventListener("click", () => switchTab(button.dataset.tab));
});
document.querySelector("#idea-filter").addEventListener("change", renderIdeas);
document.querySelector("#idea-form").addEventListener("submit", (event) => {
  event.preventDefault();
  submitForm(event.currentTarget, "/api/ideas", (form) => ({
    ...formValues(form),
    anonymous: form.elements.anonymous.checked,
  }));
});
document.querySelector("#wish-form").addEventListener("submit", (event) => {
  event.preventDefault();
  submitForm(event.currentTarget, "/api/wishes");
});
document.querySelector("#confession-form").addEventListener("submit", (event) => {
  event.preventDefault();
  submitForm(event.currentTarget, "/api/confessions", (form) => {
    const values = formValues(form);
    return { ...values, acknowledged: form.elements.acknowledged.checked };
  });
});
document.querySelector("#kahoot-toggle").addEventListener("click", async () => {
  try {
    await api("/api/kahoot", { method: "POST", body: "{}" });
    showStatus("Ваше участие обновлено.");
    await refreshData();
  } catch (error) {
    showStatus(error.message, true);
  }
});

document.querySelector("#image-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const statusElement = document.querySelector("#image-status");
  const submitButton = form.querySelector('button[type="submit"]');
  statusElement.textContent = "Отправляем изображение...";
  statusElement.classList.remove("error", "success");
  submitButton.disabled = true;
  try {
    await apiForm("/api/images", form);
    form.reset();
    statusElement.textContent = "Изображение успешно отправлено администратору.";
    statusElement.classList.add("success");
  } catch (error) {
    statusElement.textContent = error.message;
    statusElement.classList.add("error");
  } finally {
    submitButton.disabled = false;
  }
});

document.querySelector("#bunker-form").addEventListener("submit", (event) => {
  event.preventDefault();
  submitForm(event.currentTarget, "/api/bunker/cards");
});

document.querySelector("#bunker-form").elements.type.addEventListener("change", (event) => {
  const textLabel = document.querySelector("#bunker-text-label");
  const textInput = textLabel.querySelector("textarea");
  const needsText = event.target.value === "bunker" || event.target.value === "catastrophe";
  textLabel.hidden = !needsText;
  textInput.required = needsText;
  textInput.maxLength = event.target.value === "catastrophe" ? 2000 : 500;
});

api("/api/access/me")
  .then(showMemberLogin)
  .catch(() => {});

api("/api/me")
  .then(showApp)
  .catch((error) => {
    if (
      error.message !== "Сначала войдите в группу."
      && error.message !== "Требуется пароль доступа."
    ) showStatus(error.message, true);
  });

switchTab(activeTab, false);

function initMemoryReel() {
  const reel = document.querySelector(".memory-reel");
  const track = reel?.querySelector(".memory-track");
  if (!track) return;

  let index = 0;
  let dragStart = null;
  let dragOffset = 0;
  let timer;

  const step = () => track.children[0]?.getBoundingClientRect().width || 150;
  const move = () => {
    track.style.transform = `translateX(${-index * step()}px)`;
  };
  const next = () => {
    index = (index + 1) % track.children.length;
    move();
  };
  const restart = () => {
    clearInterval(timer);
    timer = setInterval(next, 2000);
  };

  track.style.transition = "transform .55s cubic-bezier(.22,.61,.36,1)";
  timer = setInterval(next, 2000);

  reel.addEventListener("pointerdown", (event) => {
    dragStart = event.clientX;
    dragOffset = 0;
    track.style.transition = "none";
    reel.setPointerCapture(event.pointerId);
    clearInterval(timer);
  });
  reel.addEventListener("pointermove", (event) => {
    if (dragStart === null) return;
    dragOffset = event.clientX - dragStart;
    track.style.transform = `translateX(${(-index * step()) + dragOffset}px)`;
  });
  reel.addEventListener("pointerup", () => {
    if (dragStart === null) return;
    track.style.transition = "transform .55s cubic-bezier(.22,.61,.36,1)";
    if (Math.abs(dragOffset) > 45) {
      index = dragOffset < 0
        ? (index + 1) % track.children.length
        : (index - 1 + track.children.length) % track.children.length;
    }
    dragStart = null;
    move();
    restart();
  });
  reel.addEventListener("pointercancel", () => {
    dragStart = null;
    move();
    restart();
  });
  window.addEventListener("resize", move);
}

initMemoryReel();

function initAppPhotoReel() {
  const reel = document.querySelector(".app-photo-reel");
  const track = reel?.querySelector(".app-photo-track");
  if (!track) return;
  const appIntro = reel.closest(".app-intro");

  for (let number = 1; number <= 20; number += 1) {
    const image = document.createElement("img");
    image.src = `/assets/slide-${String(number).padStart(2, "0")}.webp?v=20261214`;
    image.alt = "";
    image.draggable = false;
    track.append(image);
  }

  const setFrameRatio = (image) => {
    if (!image.naturalWidth || !image.naturalHeight) return;
    appIntro.style.aspectRatio = `${image.naturalWidth} / ${image.naturalHeight}`;
  };
  const setCurrentRatio = () => setFrameRatio(track.children[index]);

  let index = 0;
  let dragStart = null;
  let dragOffset = 0;
  let timer;

  const step = () => reel.getBoundingClientRect().width;
  const move = () => {
    track.style.transform = `translateX(${-index * step()}px)`;
  };
  const next = () => {
    index = (index + 1) % track.children.length;
    setCurrentRatio();
    move();
  };
  const restart = () => {
    clearInterval(timer);
    timer = setInterval(next, 2000);
  };

  track.style.transition = "transform .65s cubic-bezier(.22,.61,.36,1)";
  for (const image of track.children) {
    image.addEventListener("load", () => {
      if (image === track.children[index]) setFrameRatio(image);
    }, { once: true });
    if (image.complete && image === track.children[index]) setFrameRatio(image);
  }
  timer = setInterval(next, 2000);

  reel.addEventListener("pointerdown", (event) => {
    dragStart = event.clientX;
    dragOffset = 0;
    track.style.transition = "none";
    reel.setPointerCapture(event.pointerId);
    clearInterval(timer);
  });
  reel.addEventListener("pointermove", (event) => {
    if (dragStart === null) return;
    dragOffset = event.clientX - dragStart;
    track.style.transform = `translateX(${(-index * step()) + dragOffset}px)`;
  });
  reel.addEventListener("pointerup", () => {
    if (dragStart === null) return;
    track.style.transition = "transform .65s cubic-bezier(.22,.61,.36,1)";
    if (Math.abs(dragOffset) > 55) {
      index = dragOffset < 0
        ? (index + 1) % track.children.length
        : (index - 1 + track.children.length) % track.children.length;
    }
    dragStart = null;
    setCurrentRatio();
    move();
    restart();
  });
  reel.addEventListener("pointercancel", () => {
    dragStart = null;
    move();
    restart();
  });
  window.addEventListener("resize", move);
}

initAppPhotoReel();

function initMusic() {
  const audio = document.querySelector("#background-music");
  const button = document.querySelector("#music-toggle");
  let enabled = localStorage.getItem("music-enabled") !== "false";
  const update = () => {
    button.textContent = enabled ? "Музыка: вкл" : "Музыка: выкл";
    button.setAttribute("aria-pressed", String(enabled));
  };
  const play = async () => {
    if (!enabled) return;
    try {
      await audio.play();
    } catch {
      // Browsers may require the first user gesture before autoplay.
    }
  };
  button.addEventListener("click", async () => {
    enabled = !enabled;
    localStorage.setItem("music-enabled", String(enabled));
    if (enabled) await play();
    else audio.pause();
    update();
  });
  const unlock = () => {
    play();
    window.removeEventListener("pointerdown", unlock);
    window.removeEventListener("keydown", unlock);
  };
  window.addEventListener("pointerdown", unlock, { once: true });
  window.addEventListener("keydown", unlock, { once: true });
  update();
  play();
}

function initAmbientEffects() {
  const container = document.querySelector("#ambient-effects");
  for (let index = 0; index < 22; index += 1) {
    const sparkle = document.createElement("span");
    sparkle.style.setProperty("--x", `${Math.random() * 100}%`);
    sparkle.style.setProperty("--delay", `${Math.random() * 12}s`);
    sparkle.style.setProperty("--duration", `${8 + Math.random() * 10}s`);
    sparkle.style.setProperty("--size", `${3 + Math.random() * 7}px`);
    container.append(sparkle);
  }
}

initMusic();
initAmbientEffects();

const sectionObserver = new IntersectionObserver((entries) => {
  const visible = entries
    .filter((entry) => entry.isIntersecting)
    .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
  if (visible) switchTab(visible.target.id.replace("-page", ""), false);
}, { rootMargin: "-20% 0px -55%", threshold: [0, .25, .5] });

document.querySelectorAll(".page").forEach((page) => sectionObserver.observe(page));
