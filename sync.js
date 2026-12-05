App.sync = function() {
  const SHARED_URL = "shared.json";
  const INDEX_FORMAT = "studycards-index";
  const SUBJECT_FORMAT = "studycards-subject";
  const editor = App.editor;
  async function fetchFromSite(path) {
    if (location.protocol === "file:") return null;
    let res;
    try {
      res = await fetch(path + "?t=" + Date.now(), {
        cache: "no-cache"
      });
    } catch (e) {
      return null;
    }
    if (!res.ok) return null;
    return res.text();
  }
  function dirOf(path) {
    const i = path.lastIndexOf("/");
    return i < 0 ? "" : path.slice(0, i + 1);
  }
  function source() {
    if (editor.isEnabled() && editor.hasGithub()) {
      const cfg = editor.github();
      const dir = dirOf(cfg.path);
      return {
        name: "github",
        get: async path => {
          const f = await App.github.getFile(Object.assign({}, cfg, {
            path: path === SHARED_URL ? cfg.path : dir + path
          }));
          return f.exists ? f.text : null;
        }
      };
    }
    return {
      name: "site",
      get: fetchFromSite
    };
  }
  function hashOf(texts) {
    let h = 5381;
    for (const t of texts) for (let i = 0; i < t.length; i++) h = (h * 33 ^ t.charCodeAt(i)) >>> 0;
    return h.toString(36) + ":" + texts.reduce((s, t) => s + t.length, 0);
  }
  function parseJson(text, label) {
    try {
      return JSON.parse(text);
    } catch (e) {
      throw new Error(label + " не является корректным JSON.");
    }
  }
  async function load(src) {
    const indexText = await src.get(SHARED_URL);
    if (indexText == null) return {
      status: src.name === "github" ? "empty" : "offline"
    };
    try {
      const raw = parseJson(indexText, "Файл общего набора");
      let merged = raw;
      let publishedAt = raw && typeof raw.publishedAt === "string" ? raw.publishedAt : null;
      const texts = [ indexText ];
      const files = {};
      if (raw && raw.format === INDEX_FORMAT) {
        if (!Array.isArray(raw.files)) throw new Error("В списке предметов нет перечня файлов.");
        const list = await Promise.all(raw.files.map(f => src.get(f.file)));
        merged = {
          format: App.backup.SHARED_FORMAT,
          version: App.backup.VERSION,
          subjects: [],
          groups: [],
          cards: []
        };
        for (let i = 0; i < raw.files.length; i++) {
          const f = raw.files[i];
          if (list[i] == null) return {
            status: src.name === "github" ? "invalid" : "offline",
            errors: [ "Не удалось загрузить файл " + f.file + "." ]
          };
          const part = parseJson(list[i], "Файл " + f.file);
          if (!part || part.format !== SUBJECT_FORMAT) throw new Error("Файл " + f.file + " не является файлом предмета.");
          [ "subjects", "groups", "cards" ].forEach(k => {
            if (Array.isArray(part[k])) merged[k].push(...part[k]);
          });
          if (typeof part.publishedAt === "string" && (!publishedAt || part.publishedAt > publishedAt)) publishedAt = part.publishedAt;
          texts.push(list[i]);
          files[f.file] = {
            text: list[i],
            publishedAt: part.publishedAt
          };
        }
      }
      const v = App.backup.validate(merged, App.backup.SHARED_FORMAT);
      v.publishedAt = publishedAt;
      v.hash = hashOf(texts);
      v.index = raw && raw.format === INDEX_FORMAT ? raw : null;
      v.files = files;
      v.status = v.ok ? "ok" : "invalid";
      return v;
    } catch (e) {
      return {
        status: "invalid",
        errors: [ e.message ]
      };
    }
  }
  async function pull(options) {
    const force = !!(options && options.force);
    const meta = editor.meta();
    if (meta.dirty && !force) return {
      status: "dirty"
    };
    const parsed = await load(source());
    if (parsed.status !== "ok") return parsed;
    if (!force && meta.hash && parsed.hash === meta.hash) return {
      status: "same"
    };
    if (!force && !meta.hash && parsed.publishedAt && parsed.publishedAt === meta.publishedAt) {
      const local = await App.repo.exportShared();
      if (local.cards.length === parsed.data.cards.length && local.groups.length === parsed.data.groups.length && local.subjects.length === parsed.data.subjects.length) {
        editor.setMeta({
          hash: parsed.hash
        });
        return {
          status: "same"
        };
      }
    }
    await App.repo.replaceShared(parsed.data);
    editor.setMeta({
      publishedAt: parsed.publishedAt,
      hash: parsed.hash,
      dirty: false
    });
    return {
      status: "updated",
      publishedAt: parsed.publishedAt
    };
  }
  class ConflictError extends Error {}
  function slug(name) {
    return String(name).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "predmet";
  }
  function subjectText(subject, groups, cards, publishedAt) {
    return JSON.stringify({
      format: SUBJECT_FORMAT,
      version: App.backup.VERSION,
      publishedAt: publishedAt,
      subjects: [ subject ],
      groups: groups,
      cards: cards
    }, null, 2) + "\n";
  }
  async function publish(options) {
    const overwrite = !!(options && options.overwrite);
    if (!editor.hasGithub()) throw new Error("Сначала укажите репозиторий и токен GitHub на странице «Для автора».");
    const cfg = editor.github();
    const dir = dirOf(cfg.path);
    const src = source();
    const remote = await load(src);
    const meta = editor.meta();
    if (remote.status === "ok" && !overwrite) {
      const changed = meta.hash ? remote.hash !== meta.hash : remote.publishedAt && remote.publishedAt !== meta.publishedAt;
      if (changed) throw Object.assign(new ConflictError("На сайте уже есть другая версия общего набора."), {
        remotePublishedAt: remote.publishedAt
      });
    }
    const now = (new Date).toISOString();
    const data = await App.repo.exportShared();
    const known = {};
    if (remote.index) remote.index.files.forEach(f => known[f.subject] = f.file);
    const used = new Set(Object.values(known));
    const entries = [];
    for (const s of data.subjects) {
      let file = known[s.id];
      if (!file) {
        const base = "data/" + slug(s.name);
        file = base + ".json";
        for (let n = 2; used.has(file); n++) file = base + "-" + n + ".json";
        used.add(file);
      }
      const groups = data.groups.filter(g => g.subjectId === s.id);
      const ids = new Set(groups.map(g => g.id));
      const cards = data.cards.filter(c => ids.has(c.groupId));
      const old = remote.files && remote.files[file];
      let text = old && old.publishedAt ? subjectText(s, groups, cards, old.publishedAt) : null;
      if (!old || text !== old.text) {
        text = subjectText(s, groups, cards, now);
        const current = await App.github.getFile(Object.assign({}, cfg, {
          path: dir + file
        }));
        await App.github.putFile(Object.assign({}, cfg, {
          path: dir + file
        }), text, current.sha, "Обновление предмета «" + s.name + "»");
      }
      entries.push({
        subject: s.id,
        name: s.name,
        file: file
      });
    }
    const index = {
      format: INDEX_FORMAT,
      version: 1,
      publishedAt: now,
      files: entries
    };
    const indexRemote = await App.github.getFile(cfg);
    await App.github.putFile(cfg, JSON.stringify(index, null, 2) + "\n", indexRemote.sha, "Обновление карточек " + now.slice(0, 16).replace("T", " "));
    const fresh = await load(src);
    editor.setMeta({
      publishedAt: fresh.publishedAt || now,
      hash: fresh.hash || null,
      dirty: false
    });
    return {
      publishedAt: now,
      subjects: data.subjects,
      groups: data.groups,
      cards: data.cards
    };
  }
  return {
    pull: pull,
    publish: publish,
    ConflictError: ConflictError,
    SHARED_URL: SHARED_URL
  };
}();
