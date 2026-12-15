const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const os = require("node:os");
const { DatabaseSync } = require("node:sqlite");

const port = Number(process.env.PORT || 3000);
const databaseFile = process.env.NEWYEAR_DATABASE_FILE || path.join(__dirname, "data.sqlite");
const publicDir = path.join(__dirname, "public");
const defaultSitePassword = "2027-todaysgroup";
const defaultAdminPassword = "safarchik200safar";
const uploadsDir = path.join(publicDir, "uploads");
const bunkerCardsFile = path.join(publicDir, "Bunker", "cards.json");
const categories = {
  ideas: ["place", "trips", "movies", "karaoke", "food", "other"],
  wishes: ["gifts", "experiences", "personal_wishes", "funny_wishes", "adult_19_plus"],
};
const prompts = [
  "Кому я хочу сказать спасибо...",
  "Самый смешной момент этого года...",
  "То, что я никогда не говорил...",
  "Моё желание для нашей группы...",
];
const sessions = new Map();
const adminSessions = new Map();
const accessSessions = new Map();

fs.mkdirSync(path.dirname(databaseFile), { recursive: true });
const database = new DatabaseSync(databaseFile);
database.exec(`
  PRAGMA foreign_keys = ON;
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS members (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    normalized_name TEXT NOT NULL,
    birthdate TEXT NOT NULL,
    UNIQUE(normalized_name, birthdate)
  );
  CREATE TABLE IF NOT EXISTS ideas (
    id TEXT PRIMARY KEY,
    text TEXT NOT NULL,
    category TEXT NOT NULL,
    author_id TEXT NOT NULL REFERENCES members(id),
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS votes (
    idea_id TEXT NOT NULL REFERENCES ideas(id) ON DELETE CASCADE,
    member_id TEXT NOT NULL REFERENCES members(id),
    vote TEXT NOT NULL CHECK(vote IN ('yes', 'no')),
    PRIMARY KEY(idea_id, member_id)
  );
  CREATE TABLE IF NOT EXISTS wishes (
    id TEXT PRIMARY KEY,
    text TEXT NOT NULL,
    category TEXT NOT NULL,
    author_id TEXT NOT NULL REFERENCES members(id),
    shared INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS confessions (
    id TEXT PRIMARY KEY,
    prompt TEXT NOT NULL,
    text TEXT NOT NULL,
    author_id TEXT NOT NULL REFERENCES members(id),
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS kahoot_participants (
    member_id TEXT PRIMARY KEY REFERENCES members(id)
  );
  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS admin_config (
    singleton INTEGER PRIMARY KEY CHECK(singleton = 1),
    path TEXT NOT NULL,
    salt TEXT NOT NULL,
    password_hash TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS site_config (
    singleton INTEGER PRIMARY KEY CHECK(singleton = 1),
    salt TEXT NOT NULL,
    password_hash TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS image_submissions (
    id TEXT PRIMARY KEY,
    original_name TEXT NOT NULL,
    file_name TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    author_id TEXT NOT NULL REFERENCES members(id),
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'rejected')),
    created_at TEXT NOT NULL
  );
`);

const wishColumns = database.prepare("PRAGMA table_info(wishes)").all();
if (!wishColumns.some((column) => column.name === "display_name")) {
  database.exec("ALTER TABLE wishes ADD COLUMN display_name TEXT");
}
const ideaColumns = database.prepare("PRAGMA table_info(ideas)").all();
if (!ideaColumns.some((column) => column.name === "anonymous")) {
  database.exec("ALTER TABLE ideas ADD COLUMN anonymous INTEGER NOT NULL DEFAULT 0");
}
fs.mkdirSync(uploadsDir, { recursive: true });
if (!fs.existsSync(bunkerCardsFile)) fs.writeFileSync(bunkerCardsFile, "[]\n", "utf8");

function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, 64).toString("hex");
}

function initializeAdminConfig() {
  const configuredPath = process.env.ADMIN_PATH;
  const configuredPassword = process.env.ADMIN_PASSWORD || defaultAdminPassword;

  const existing = database.prepare("SELECT path FROM admin_config WHERE singleton = 1").get();
  if (configuredPath) {
    if (!/^[A-Za-z0-9_-]{24,128}$/.test(configuredPath)) {
      throw new Error("ADMIN_PATH должен содержать 24-128 букв, цифр, подчёркиваний или дефисов.");
    }
    if (configuredPassword.length < 12) {
      throw new Error("ADMIN_PASSWORD должен содержать не менее 12 символов.");
    }
    const salt = crypto.randomBytes(16).toString("hex");
    database.prepare(`
      INSERT INTO admin_config(singleton, path, salt, password_hash) VALUES(1, ?, ?, ?)
      ON CONFLICT(singleton) DO UPDATE SET path = excluded.path, salt = excluded.salt, password_hash = excluded.password_hash
    `).run(configuredPath, salt, hashPassword(configuredPassword, salt));
    console.log("Данные администратора загружены из переменных окружения.");
    return configuredPath;
  }
  if (existing) {
    const salt = crypto.randomBytes(16).toString("hex");
    database.prepare(`
      UPDATE admin_config SET salt = ?, password_hash = ? WHERE singleton = 1
    `).run(salt, hashPassword(configuredPassword, salt));
    return existing.path;
  }

  const secretPath = crypto.randomBytes(32).toString("base64url");
  const salt = crypto.randomBytes(16).toString("hex");
  database.prepare("INSERT INTO admin_config(singleton, path, salt, password_hash) VALUES(1, ?, ?, ?)")
    .run(secretPath, salt, hashPassword(configuredPassword, salt));
  console.log(`Ссылка администратора: http://localhost:${port}/admin/${secretPath}`);
  console.log(`Пароль администратора: ${configuredPassword}`);
  return secretPath;
}

const adminPath = initializeAdminConfig();
const adminPrefix = `/admin/${adminPath}`;

function initializeSiteConfig() {
  const configuredPassword = process.env.SITE_PASSWORD || defaultSitePassword;

  if (configuredPassword.length < 12) {
    throw new Error("SITE_PASSWORD должен содержать не менее 12 символов.");
  }
  const salt = crypto.randomBytes(16).toString("hex");
  database.prepare(`
    INSERT INTO site_config(singleton, salt, password_hash) VALUES(1, ?, ?)
    ON CONFLICT(singleton) DO UPDATE SET salt = excluded.salt, password_hash = excluded.password_hash
  `).run(salt, hashPassword(configuredPassword, salt));
  if (process.env.SITE_PASSWORD) {
    console.log("Пароль доступа к сайту загружен из переменной окружения.");
  } else {
    console.log(`Пароль доступа к сайту: ${defaultSitePassword}`);
  }
}

initializeSiteConfig();

function sendJson(response, status, value, headers = {}) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ...headers,
  });
  response.end(JSON.stringify(value));
}

function readJson(request) {
  return new Promise((resolve, reject) => {
    let body = "";
    let tooLarge = false;
    request.on("data", (chunk) => {
      if (tooLarge) return;
      body += chunk;
      if (body.length > 32_768) {
        tooLarge = true;
        reject(Object.assign(new Error("Запрос слишком большой"), { status: 413 }));
      }

    });
    request.on("end", () => {
      if (tooLarge) return;
      try {
        resolve(JSON.parse(body || "{}"));
      } catch {
        reject(Object.assign(new Error("Запрос должен содержать корректный JSON"), { status: 400 }));
      }
    });
    request.on("error", reject);
  });
}

function readMultipart(request) {
  return new Promise((resolve, reject) => {
    const contentType = request.headers["content-type"] || "";
    const boundaryMatch = contentType.match(/boundary=(?:"([^"]+)"|([^;]+))/i);
    if (!boundaryMatch) {
      reject(Object.assign(new Error("Неверный формат загрузки."), { status: 400 }));
      return;
    }
    const boundary = Buffer.from(`--${boundaryMatch[1] || boundaryMatch[2]}`);
    const chunks = [];
    let size = 0;
    request.on("data", (chunk) => {
      size += chunk.length;
      if (size > 12 * 1024 * 1024) {
        reject(Object.assign(new Error("Изображение слишком большое."), { status: 413 }));
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on("end", () => {
      try {
        const body = Buffer.concat(chunks);
        const parts = {};
        let cursor = 0;
        while (cursor < body.length) {
          const start = body.indexOf(boundary, cursor);
          if (start < 0) break;
          cursor = start + boundary.length;
          if (body.subarray(cursor, cursor + 2).toString() === "--") break;
          if (body.subarray(cursor, cursor + 2).toString() === "\r\n") cursor += 2;
          const headerEnd = body.indexOf(Buffer.from("\r\n\r\n"), cursor);
          if (headerEnd < 0) break;
          const headers = body.subarray(cursor, headerEnd).toString("utf8");
          const dataStart = headerEnd + 4;
          const nextBoundary = body.indexOf(Buffer.concat([Buffer.from("\r\n"), boundary]), dataStart);
          if (nextBoundary < 0) break;
          const data = body.subarray(dataStart, nextBoundary);
          const disposition = headers.match(/content-disposition:[^\r\n]+/i)?.[0] || "";
          const name = disposition.match(/name="([^"]+)"/i)?.[1];
          const filename = disposition.match(/filename="([^"]*)"/i)?.[1];
          if (name) parts[name] = { data, filename, headers };
          cursor = nextBoundary;
        }
        resolve(parts);
      } catch {
        reject(Object.assign(new Error("Не удалось прочитать изображение."), { status: 400 }));
      }
    });
    request.on("error", reject);
  });
}

function cookieValue(request, name) {
  return (request.headers.cookie || "")
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${name}=`))
    ?.slice(name.length + 1);
}

function memberFor(request) {
  const memberId = sessions.get(cookieValue(request, "session"));
  return memberId ? database.prepare("SELECT id, name, birthdate FROM members WHERE id = ?").get(memberId) : null;
}

function adminFor(request) {
  const token = cookieValue(request, "admin_session");
  return token && adminSessions.has(token);
}

function accessFor(request) {
  const token = cookieValue(request, "access_session");
  return token && accessSessions.has(token);
}

function requiredText(value, label, maxLength = 500) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > maxLength) {
    throw Object.assign(new Error(`${label} должен содержать от 1 до ${maxLength} символов`), { status: 400 });
  }

  return value.trim();
}

function optionalText(value, label, maxLength = 60) {
  if (value === undefined || value === null || value === "") return null;
  return requiredText(value, label, maxLength);
}

function validDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

function setting(key) {
  return database.prepare("SELECT value FROM settings WHERE key = ?").get(key)?.value === "true";
}

function readBunkerCards() {
  try {
    const value = JSON.parse(fs.readFileSync(bunkerCardsFile, "utf8"));
    return Array.isArray(value) ? value : [];
  } catch (error) {
    console.error("Не удалось прочитать bunker/cards.json", error);
    return [];
  }
}

function saveBunkerCards(cards) {
  fs.writeFileSync(bunkerCardsFile, `${JSON.stringify(cards, null, 2)}\n`, "utf8");
}

function bunkerLeaderboard(cards) {
  const counts = new Map();
  for (const card of cards) counts.set(card.authorName, (counts.get(card.authorName) || 0) + 1);
  return [...counts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "ru"));
}

function validImage(buffer, mimeType) {
  if (mimeType === "image/jpeg") return buffer.length > 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  if (mimeType === "image/png") return buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  if (mimeType === "image/gif") return /^(GIF87a|GIF89a)/.test(buffer.subarray(0, 6).toString("ascii"));
  if (mimeType === "image/webp") {
    return buffer.length >= 12 && buffer.subarray(0, 4).toString("ascii") === "RIFF"
      && buffer.subarray(8, 12).toString("ascii") === "WEBP";
  }
  return false;
}

function imageExtension(mimeType) {
  return { "image/jpeg": "jpg", "image/png": "png", "image/gif": "gif", "image/webp": "webp" }[mimeType];
}

function publicData(member) {
  const ideas = database.prepare(`
    SELECT i.id, i.text, i.category, i.created_at AS createdAt,
      SUM(CASE WHEN v.vote = 'yes' THEN 1 ELSE 0 END) AS yes,
      SUM(CASE WHEN v.vote = 'no' THEN 1 ELSE 0 END) AS no,
      CASE WHEN i.anonymous = 0 THEN m.name ELSE NULL END AS authorName,
      (SELECT vote FROM votes WHERE idea_id = i.id AND member_id = ?) AS viewerVote
    FROM ideas i
    JOIN members m ON m.id = i.author_id
    LEFT JOIN votes v ON v.idea_id = i.id
    GROUP BY i.id
    ORDER BY i.created_at DESC
  `).all(member.id).map((idea) => ({
    ...idea,
    yes: idea.yes || 0,
    no: idea.no || 0,
    viewerVote: idea.viewerVote || null,
  }));
  const wishesVisible = setting("wishes_visible");
  const wishAuthorsVisible = setting("wish_authors_visible");
  const wishes = database.prepare(`
    SELECT w.id, w.text, w.category, w.created_at AS createdAt,
      w.author_id = ? AS isOwn,
      CASE WHEN ? = 1 THEN w.display_name ELSE NULL END AS authorName
    FROM wishes w
    WHERE ? = 1 OR w.author_id = ?
    ORDER BY w.created_at DESC
  `).all(member.id, wishAuthorsVisible ? 1 : 0, wishesVisible ? 1 : 0, member.id).map((wish) => ({
    ...wish,
    isOwn: Boolean(wish.isOwn),
  }));
  const confessionsVisible = setting("confessions_visible");
  const authorsVisible = setting("confession_authors_visible");
  const confessions = confessionsVisible
    ? database.prepare(`
        SELECT c.prompt, c.text${authorsVisible ? ", m.name AS authorName" : ""}
        FROM confessions c
        JOIN members m ON m.id = c.author_id
        ORDER BY c.created_at DESC
      `).all()
    : [];
  const galleryImages = [];
  for (let number = 1; number <= 20; number += 1) {
    const padded = String(number).padStart(2, "0");
    galleryImages.push({
      id: `project-${padded}`,
      src: `/assets/slide-${padded}.webp`,
      name: `Фото ${padded}`,
      credit: null,
    });
  }
  const approvedImages = database.prepare(`
    SELECT i.id, i.file_name AS fileName, i.original_name AS originalName, m.name AS authorName
    FROM image_submissions i JOIN members m ON m.id = i.author_id
    WHERE i.status = 'approved' ORDER BY i.created_at DESC
  `).all();
  for (const image of approvedImages) {
    galleryImages.push({
      id: image.id,
      src: `/uploads/${image.fileName}`,
      name: image.originalName,
      credit: image.authorName,
    });
  }
  const bunkerCards = readBunkerCards();
  const kahootParticipants = database.prepare(`
    SELECT m.name FROM kahoot_participants k JOIN members m ON m.id = k.member_id ORDER BY m.name COLLATE NOCASE
  `).all().map(({ name }) => name);
  const participating = Boolean(database.prepare("SELECT 1 FROM kahoot_participants WHERE member_id = ?").get(member.id));
  return {
    ideas,
    galleryImages,
    bunkerLeaderboard: bunkerLeaderboard(bunkerCards),
    wishes,
    wishesVisible,
    wishAuthorsVisible,
    confessions,
    confessionsVisible,
    kahootTitle: "Kahoot / Quizes",
    kahootParticipants,
    kahootParticipating: participating,
  };
}

function setSecurityHeaders(response) {
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("Referrer-Policy", "no-referrer");
  response.setHeader("Content-Security-Policy", "default-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'");
}

function verifyAdminPassword(password) {
  if (typeof password !== "string") return false;
  const config = database.prepare("SELECT salt, password_hash FROM admin_config WHERE singleton = 1").get();
  const actual = Buffer.from(hashPassword(password, config.salt), "hex");
  const expected = Buffer.from(config.password_hash, "hex");
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

function verifySitePassword(password) {
  if (typeof password !== "string") return false;
  const config = database.prepare("SELECT salt, password_hash FROM site_config WHERE singleton = 1").get();
  if (!config) return false;
  const actual = Buffer.from(hashPassword(password, config.salt), "hex");
  const expected = Buffer.from(config.password_hash, "hex");
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

async function handleAdminApi(request, response, url) {
  const path = url.pathname.slice(adminPrefix.length);
  if (path === "/api/login" && request.method === "POST") {
    const body = await readJson(request);
    if (!verifyAdminPassword(body.password)) {
      return sendJson(response, 401, { error: "Неверный пароль администратора." });
    }
    const token = crypto.randomBytes(32).toString("hex");
    adminSessions.set(token, true);
    return sendJson(response, 200, { ok: true }, {
      "Set-Cookie": `admin_session=${token}; HttpOnly; SameSite=Strict; Path=${adminPrefix}; Max-Age=28800`,
    });
  }
  if (path === "/api/logout" && request.method === "POST") {
    const token = cookieValue(request, "admin_session");
    if (token) adminSessions.delete(token);
    return sendJson(response, 200, { ok: true }, {
      "Set-Cookie": `admin_session=; HttpOnly; SameSite=Strict; Path=${adminPrefix}; Max-Age=0`,
    });
  }
  if (!adminFor(request)) return sendJson(response, 401, { error: "Требуется вход администратора." });
  if (path === "/api/data" && request.method === "GET") {
    const ideas = database.prepare(`
      SELECT i.id, i.text, i.category, i.anonymous, i.created_at AS createdAt, m.name AS authorName
      FROM ideas i JOIN members m ON m.id = i.author_id ORDER BY i.created_at DESC
    `).all();
    const confessions = database.prepare(`
      SELECT c.id, c.prompt, c.text, c.created_at AS createdAt, m.name AS authorName
      FROM confessions c
      JOIN members m ON m.id = c.author_id
      ORDER BY c.created_at DESC
    `).all();
    const wishes = database.prepare(`
      SELECT w.id, w.text, w.category, w.display_name AS displayName, w.created_at AS createdAt,
        m.name AS authorName
      FROM wishes w
      JOIN members m ON m.id = w.author_id
      ORDER BY w.created_at DESC
    `).all();
    const imageSubmissions = database.prepare(`
      SELECT i.id, i.original_name AS originalName, i.file_name AS fileName,
        i.mime_type AS mimeType, i.status, i.created_at AS createdAt, m.name AS authorName
      FROM image_submissions i JOIN members m ON m.id = i.author_id
      ORDER BY i.created_at DESC
    `).all();
    return sendJson(response, 200, {
      ideas,
      confessions,
      wishes,
      imageSubmissions,
      bunkerCards: readBunkerCards(),
      confessionsVisible: setting("confessions_visible"),
      authorsVisible: setting("confession_authors_visible"),
      wishesVisible: setting("wishes_visible"),
      wishAuthorsVisible: setting("wish_authors_visible"),
    });
  }
  const imageStatusMatch = path.match(/^\/api\/images\/([0-9a-f-]+)\/(approve|reject)$/i);
  if (imageStatusMatch && request.method === "POST") {
    const body = await readJson(request);
    const status = imageStatusMatch[2] === "approve" ? "approved" : "rejected";
    const result = database.prepare("UPDATE image_submissions SET status = ? WHERE id = ?")
      .run(status, imageStatusMatch[1]);
    if (!result.changes) return sendJson(response, 404, { error: "Загрузка не найдена." });
    return sendJson(response, 200, { ok: true });
  }
  if (path === "/api/bunker/cards/export" && request.method === "GET") {
    const cards = readBunkerCards();
    response.writeHead(200, {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": 'attachment; filename="bunker-cards.json"',
      "Cache-Control": "no-store",
    });
    response.end(JSON.stringify(cards, null, 2));
    return;
  }
  if (path === "/api/settings" && request.method === "POST") {
    const body = await readJson(request);
    if (
      typeof body.confessionsVisible !== "boolean"
      || typeof body.authorsVisible !== "boolean"
      || typeof body.wishesVisible !== "boolean"
      || typeof body.wishAuthorsVisible !== "boolean"
    ) {
      return sendJson(response, 400, { error: "Выберите корректные настройки видимости признаний." });
    }
    const saveSetting = database.prepare("INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value");
    saveSetting.run("confessions_visible", String(body.confessionsVisible));
    saveSetting.run("confession_authors_visible", String(body.authorsVisible));
    saveSetting.run("wishes_visible", String(body.wishesVisible));
    saveSetting.run("wish_authors_visible", String(body.wishAuthorsVisible));
    return sendJson(response, 200, { ok: true });
  }
  return sendJson(response, 404, { error: "Не найдено." });
}

async function handleApi(request, response, url) {
  const method = request.method;
  if (url.pathname === "/api/access" && method === "POST") {
    const body = await readJson(request);
    if (!verifySitePassword(body.password)) {
      return sendJson(response, 401, { error: "Неверный пароль доступа." });
    }
    const token = crypto.randomBytes(32).toString("hex");
    accessSessions.set(token, true);
    return sendJson(response, 200, { ok: true }, {
      "Set-Cookie": `access_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=2592000`,
    });
  }
  if (url.pathname === "/api/access/me" && method === "GET") {
    return sendJson(response, accessFor(request) ? 200 : 401, accessFor(request) ? { ok: true } : { error: "Требуется пароль доступа." });
  }
  if (url.pathname === "/api/access/logout" && method === "POST") {
    const token = cookieValue(request, "access_session");
    if (token) accessSessions.delete(token);
    return sendJson(response, 200, { ok: true }, {
      "Set-Cookie": "access_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0",
    });
  }
  if (!accessFor(request)) return sendJson(response, 401, { error: "Требуется пароль доступа." });
  if (url.pathname === "/api/login" && method === "POST") {
    const body = await readJson(request);
    const name = requiredText(body.name, "Имя", 60);
    if (!validDate(body.birthdate)) return sendJson(response, 400, { error: "Введите корректную дату рождения." });
    const normalizedName = name.toLocaleLowerCase();
    let member = database.prepare("SELECT id, name FROM members WHERE normalized_name = ? AND birthdate = ?")
      .get(normalizedName, body.birthdate);
    if (!member) {
      member = { id: crypto.randomUUID(), name };
      database.prepare("INSERT INTO members(id, name, normalized_name, birthdate) VALUES(?, ?, ?, ?)")
        .run(member.id, name, normalizedName, body.birthdate);
    }
    const token = crypto.randomBytes(32).toString("hex");
    sessions.set(token, member.id);
    return sendJson(response, 200, { id: member.id, name: member.name }, {
      "Set-Cookie": `session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000`,
    });
  }

  const member = memberFor(request);
  if (url.pathname === "/api/logout" && method === "POST") {
    const token = cookieValue(request, "session");
    if (token) sessions.delete(token);
    return sendJson(response, 200, { ok: true }, { "Set-Cookie": "session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0" });
  }
  if (!member) return sendJson(response, 401, { error: "Сначала войдите в группу." });

  if (url.pathname === "/api/me" && method === "GET") {
    return sendJson(response, 200, { id: member.id, name: member.name });
  }
  if (url.pathname === "/api/data" && method === "GET") {
    return sendJson(response, 200, publicData(member));
  }
  if (url.pathname === "/api/ideas" && method === "POST") {
    const body = await readJson(request);
    if (!categories.ideas.includes(body.category)) return sendJson(response, 400, { error: "Выберите корректную категорию идеи." });
    if (typeof body.anonymous !== "boolean") return sendJson(response, 400, { error: "Выберите режим видимости имени." });
    database.prepare("INSERT INTO ideas(id, text, category, author_id, anonymous, created_at) VALUES(?, ?, ?, ?, ?, ?)")
      .run(crypto.randomUUID(), requiredText(body.text, "Идея"), body.category, member.id, body.anonymous ? 1 : 0, new Date().toISOString());
    return sendJson(response, 201, { ok: true });
  }

  if (url.pathname === "/api/images" && method === "POST") {
    const parts = await readMultipart(request);
    const image = parts.image;
    const mimeType = (image?.headers.match(/content-type:\s*([^\r\n]+)/i)?.[1] || "").trim().toLowerCase();
    if (!image?.filename || !validImage(image.data, mimeType)) {
      return sendJson(response, 400, { error: "Выберите корректное изображение JPG, PNG, GIF или WEBP." });
    }
    const extension = imageExtension(mimeType);
    const fileName = `${crypto.randomUUID()}.${extension}`;
    fs.writeFileSync(path.join(uploadsDir, fileName), image.data);
    database.prepare(`
      INSERT INTO image_submissions(id, original_name, file_name, mime_type, author_id, status, created_at)
      VALUES(?, ?, ?, ?, ?, 'pending', ?)
    `).run(crypto.randomUUID(), requiredText(image.filename, "Имя файла", 160), fileName, mimeType, member.id, new Date().toISOString());
    return sendJson(response, 201, { ok: true });
  }

  if (url.pathname === "/api/bunker/cards" && method === "POST") {
    const body = await readJson(request);
    const cardTypes = {
      baggage: "title", biology: "title", bunker: "text", health: "title",
      catastrophe: "long", profession: "title", fact: "title", phobia: "title",
      personality: "title", hobby: "title",
    };
    const kind = cardTypes[body.type];
    if (!kind) return sendJson(response, 400, { error: "Выберите корректный тип карточки." });
    const title = requiredText(body.title, "Название", 120);
    let text = "";
    if (kind === "text" || kind === "long") {
      text = requiredText(body.text, "Текст", kind === "long" ? 2000 : 500);
    }
    const cards = readBunkerCards();
    cards.unshift({
      id: crypto.randomUUID(),
      type: body.type,
      title,
      text,
      authorName: member.name,
      createdAt: new Date().toISOString(),
    });
    saveBunkerCards(cards);
    return sendJson(response, 201, { ok: true });
  }

  const voteMatch = url.pathname.match(/^\/api\/ideas\/([0-9a-f-]+)\/vote$/i);
  if (voteMatch && method === "POST") {
    const idea = database.prepare("SELECT 1 FROM ideas WHERE id = ?").get(voteMatch[1]);
    if (!idea) return sendJson(response, 404, { error: "Идея не найдена." });
    const body = await readJson(request);
    if (!["yes", "no", null].includes(body.vote)) return sendJson(response, 400, { error: "Некорректный вариант голоса." });
    if (body.vote === null) {
      database.prepare("DELETE FROM votes WHERE idea_id = ? AND member_id = ?").run(voteMatch[1], member.id);
    } else {
      database.prepare("INSERT INTO votes(idea_id, member_id, vote) VALUES(?, ?, ?) ON CONFLICT(idea_id, member_id) DO UPDATE SET vote = excluded.vote")
        .run(voteMatch[1], member.id, body.vote);
    }
    return sendJson(response, 200, { ok: true });
  }

  if (url.pathname === "/api/wishes" && method === "POST") {
    const body = await readJson(request);
    if (!categories.wishes.includes(body.category)) return sendJson(response, 400, { error: "Выберите корректную категорию желания." });
    database.prepare("INSERT INTO wishes(id, text, category, author_id, display_name, shared, created_at) VALUES(?, ?, ?, ?, ?, ?, ?)")
      .run(
        crypto.randomUUID(),
        requiredText(body.text, "Желание"),
        body.category,
        member.id,
        optionalText(body.displayName, "Имя для публикации"),
        0,
        new Date().toISOString(),
      );
    return sendJson(response, 201, { ok: true });
  }

  if (url.pathname === "/api/confessions" && method === "POST") {
    const body = await readJson(request);
    if (!prompts.includes(body.prompt)) return sendJson(response, 400, { error: "Выберите корректный вопрос." });
    if (body.acknowledged !== true) return sendJson(response, 400, { error: "Подтвердите, что администратор может видеть ваше имя." });
    database.prepare("INSERT INTO confessions(id, prompt, text, author_id, created_at) VALUES(?, ?, ?, ?, ?)")
      .run(crypto.randomUUID(), body.prompt, requiredText(body.text, "Признание"), member.id, new Date().toISOString());
    return sendJson(response, 201, { ok: true });
  }

  if (url.pathname === "/api/kahoot" && method === "POST") {
    const participating = database.prepare("SELECT 1 FROM kahoot_participants WHERE member_id = ?").get(member.id);
    if (participating) database.prepare("DELETE FROM kahoot_participants WHERE member_id = ?").run(member.id);
    else database.prepare("INSERT INTO kahoot_participants(member_id) VALUES(?)").run(member.id);
    return sendJson(response, 200, { participating: !participating });
  }
  return sendJson(response, 404, { error: "Не найдено." });
}

const staticFiles = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/app.js": ["app.js", "text/javascript; charset=utf-8"],
  "/styles.css": ["styles.css", "text/css; charset=utf-8"],
  "/admin.js": ["admin.js", "text/javascript; charset=utf-8"],
};

const server = http.createServer(async (request, response) => {
  setSecurityHeaders(response);
  const url = new URL(request.url, `http://${request.headers.host || "localhost"}`);
  try {
    if (url.pathname.startsWith(`${adminPrefix}/api/`)) {
      await handleAdminApi(request, response, url);
      return;
    }
    if (url.pathname.startsWith("/api/")) {
      await handleApi(request, response, url);
      return;
    }
    if (url.pathname === adminPrefix && request.method === "GET") {
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
      fs.createReadStream(path.join(publicDir, "admin.html")).pipe(response);
      return;
    }
    const slideAsset = url.pathname.match(/^\/assets\/(slide-\d{2}\.webp)$/);
    if (request.method === "GET" && slideAsset) {
      response.writeHead(200, { "Content-Type": "image/webp", "Cache-Control": "no-cache" });
      fs.createReadStream(path.join(publicDir, "assets", slideAsset[1])).pipe(response);
      return;
    }
    const uploadAsset = url.pathname.match(/^\/uploads\/([0-9a-f-]+\.(?:jpg|png|gif|webp))$/i);
    if (request.method === "GET" && uploadAsset) {
      const mimeTypes = { jpg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp" };
      const extension = path.extname(uploadAsset[1]).slice(1).toLowerCase();
      response.writeHead(200, { "Content-Type": mimeTypes[extension], "Cache-Control": "no-cache" });
      fs.createReadStream(path.join(uploadsDir, uploadAsset[1])).pipe(response);
      return;
    }
    if (request.method === "GET" && url.pathname === "/Bunker/ForBunkerGame.jpeg") {
      response.writeHead(200, { "Content-Type": "image/jpeg", "Cache-Control": "no-cache" });
      fs.createReadStream(path.join(publicDir, "Bunker", "ForBunkerGame.jpeg")).pipe(response);
      return;
    }
    const musicAsset = url.pathname.match(/^\/BACKGROUN-music\/(.+\.(?:mp3))$/);
    if (request.method === "GET" && musicAsset) {
      response.writeHead(200, { "Content-Type": "audio/mpeg", "Cache-Control": "no-cache" });
      fs.createReadStream(path.join(publicDir, "BACKGROUN-music", decodeURIComponent(musicAsset[1]))).pipe(response);
      return;
    }
    const asset = staticFiles[url.pathname];
    if (request.method !== "GET" || !asset) {
      response.writeHead(404);
      response.end("Не найдено");
      return;
    }
    response.writeHead(200, { "Content-Type": asset[1], "Cache-Control": "no-store" });
    fs.createReadStream(path.join(publicDir, asset[0])).pipe(response);
  } catch (error) {
    if (response.headersSent || response.destroyed) return;
    if (error.status) return sendJson(response, error.status, { error: error.message });
    console.error(error);
    sendJson(response, 500, { error: "Сервер не смог выполнить запрос." });
  }
});

server.listen(port, "0.0.0.0", () => {
  console.log(`Today's Group работает по адресу http://localhost:${port}`);
  console.log(`Страница администратора: http://localhost:${port}${adminPrefix}`);
  for (const addresses of Object.values(os.networkInterfaces())) {
    for (const address of addresses || []) {
      if (address.family === "IPv4" && !address.internal) {
        console.log(`В локальной сети: http://${address.address}:${port}`);
        console.log(`Администратор в локальной сети: http://${address.address}:${port}${adminPrefix}`);
      }
    }
  }
});
