App.views.subject = async function(root, params) {
  const {h: h, mount: mount, btn: btn, crumbs: crumbs, pageHead: pageHead, empty: empty, nameForm: nameForm, confirm: confirm, toast: toast, guard: guard} = App.ui;
  const {countText: countText, FORMS: FORMS} = App.utils;
  const repo = App.repo;
  const subject = await repo.getSubject(params.id);
  if (!subject) return App.views.notFound(root, "Предмет не найден. Возможно, он был удалён.");
  const groups = await repo.listGroups(subject.id);
  const rerender = () => App.router.render();
  const editable = App.editor.canModify(subject);
  async function addGroup() {
    const created = await nameForm({
      title: "Новая группа",
      label: "Название группы",
      placeholder: "Например, Skratky",
      submitText: "Создать",
      save: v => repo.createGroup(subject.id, v)
    });
    if (created) {
      toast("Группа создана");
      rerender();
    }
  }
  async function renameSubject() {
    const saved = await nameForm({
      title: "Переименовать предмет",
      label: "Название предмета",
      value: subject.name,
      save: v => repo.renameSubject(subject.id, v)
    });
    if (saved) {
      toast("Предмет переименован");
      rerender();
    }
  }
  async function rename(group) {
    const saved = await nameForm({
      title: "Переименовать группу",
      label: "Название группы",
      value: group.name,
      save: v => repo.renameGroup(group.id, v)
    });
    if (saved) {
      toast("Группа переименована");
      rerender();
    }
  }
  async function remove(group) {
    const ok = await confirm({
      title: "Удалить группу?",
      message: [ "«" + group.name + "» будет удалена вместе с " + countText(group.cardCount, [ "карточкой", "карточками", "карточками" ]) + ".", group.shared ? "У однокурсников она исчезнет после публикации изменений." : "Это действие нельзя отменить." ],
      confirmText: "Удалить",
      danger: true
    });
    if (!ok) return;
    await guard(async () => {
      await repo.deleteGroup(group.id);
      toast("Группа удалена");
      rerender();
    });
  }
  const total = groups.reduce((s, g) => s + g.cardCount, 0);
  const sid = encodeURIComponent(subject.id);
  const opts = subject.options || {};
  const sections = (opts.sections || []).map(x => ({
    key: "s:" + x.name,
    name: x.name,
    groups: groups.filter(g => x.groups.includes(g.id))
  })).filter(x => x.groups.length);
  const inSection = new Set(sections.flatMap(x => x.groups.map(g => g.id)));
  const cats = sections.concat(groups.filter(g => !inSection.has(g.id)).map(g => ({
    key: "g:" + g.id,
    name: g.name,
    groups: [ g ]
  })));
  const sizes = [].concat(opts.randomQuiz || []);
  const KEY = "studycards.choice." + subject.id;
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(KEY) || "{}");
  } catch (e) {}
  const state = {
    cats: new Set((saved.cats || []).filter(k => cats.some(c => c.key === k))),
    mode: saved.mode || ""
  };
  if (!state.cats.size) cats.forEach(c => state.cats.add(c.key));
  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify({
        cats: Array.from(state.cats),
        mode: state.mode
      }));
    } catch (e) {}
  }
  function chosenGroups() {
    return cats.filter(c => state.cats.has(c.key)).flatMap(c => c.groups);
  }
  function modesFor(list) {
    const sum = k => list.reduce((s, g) => s + g[k], 0);
    const cards = sum("cardCount"), quiz = sum("quizCount"), exam = sum("examCount");
    const out = [];
    if (cards) out.push({
      key: "learn",
      label: "Учёба",
      ready: true,
      text: "карточки: " + countText(cards, FORMS.card)
    });
    if (quiz) out.push({
      key: "all",
      label: "Все сразу, с вариантами",
      ready: true,
      text: "тест: " + countText(quiz, FORMS.question)
    });
    sizes.forEach(n => {
      if (quiz) out.push({
        key: "r" + n,
        label: n + " случайных",
        ready: quiz > n,
        text: quiz > n ? n + " случайных из " + quiz : "для этого режима нужно больше " + n + " вопросов"
      });
    });
    if (exam) out.push({
      key: "exam",
      label: "Экзамен",
      ready: true,
      text: "открытые вопросы: " + exam
    });
    return out;
  }
  function start(mode, list) {
    const all = list.length === groups.length;
    const q = [];
    if (!all) q.push("g=" + list.map(g => encodeURIComponent(g.id)).join(","));
    let path = "/flashcards";
    if (mode.key === "all") path = "/quiz"; else if (mode.key === "exam") path = "/exam"; else if (mode.key[0] === "r") {
      path = "/random-quiz";
      q.push("n=" + mode.key.slice(1));
    }
    App.router.go("#/subject/" + sid + path + (q.length ? "?" + q.join("&") : ""));
  }
  const pill = (label, on, onclick, extra) => h("button", Object.assign({
    type: "button",
    class: "pill" + (on ? " pill--on" : ""),
    "aria-pressed": on ? "true" : "false",
    onclick: onclick
  }, extra || {}), label);
  function chooser() {
    const list = chosenGroups();
    const modes = modesFor(list);
    if (!modes.some(m => m.key === state.mode)) state.mode = (modes.find(m => m.key === "all") || modes[0] || {}).key || "";
    const mode = modes.find(m => m.key === state.mode);
    const err = h("div", {
      class: "chooser__error",
      role: "alert"
    });
    return h("div", {
      class: "chooser"
    }, cats.length > 1 ? [ h("div", {
      class: "chooser__label"
    }, "Что учить"), h("div", {
      class: "pills"
    }, cats.map(c => {
      const n = c.groups.reduce((s, g) => s + (g.quizCount || g.cardCount), 0);
      return pill([ c.name, h("span", {
        class: "pill__n"
      }, String(n)) ], state.cats.has(c.key), () => {
        if (state.cats.has(c.key)) state.cats.delete(c.key); else state.cats.add(c.key);
        save();
        draw();
      });
    })) ] : null, h("div", {
      class: "chooser__label"
    }, "Как проходить"), modes.length ? h("div", {
      class: "pills"
    }, modes.map(m => pill(m.label, m.key === state.mode, () => {
      state.mode = m.key;
      save();
      draw();
    }, m.ready ? null : {
      class: "pill pill--dim" + (m.key === state.mode ? " pill--on" : "")
    }))) : h("div", {
      class: "muted"
    }, list.length ? "В выбранных группах нет карточек." : "Выберите хотя бы одну категорию."), h("div", {
      class: "chooser__foot"
    }, h("span", {
      class: "chooser__sum"
    }, !list.length ? "Выберите хотя бы одну категорию" : mode ? mode.text : ""), h("button", {
      type: "button",
      class: "btn btn--primary btn--pill",
      onclick: () => {
        if (!list.length) return err.textContent = "Сначала выберите категорию.";
        if (!mode) return err.textContent = "В выбранных группах нет карточек.";
        if (!mode.ready) return err.textContent = "Для этого режима мало вопросов. Выберите больше категорий или другой режим.";
        start(mode, list);
      }
    }, "Начать")), err);
  }
  function groupList() {
    const shown = state.cats.size && total ? chosenGroups() : groups;
    return h("div", {
      class: "list"
    }, shown.map(g => h("div", {
      class: "row"
    }, h("a", {
      class: "row__main",
      href: "#/group/" + encodeURIComponent(g.id)
    }, h("div", {
      class: "row__title"
    }, g.name), h("div", {
      class: "row__meta"
    }, countText(g.cardCount, FORMS.card) + (g.quizCount ? ", для теста: " + g.quizCount : ""))), h("span", {
      class: "count",
      title: "Карточек в группе"
    }, String(g.cardCount)), editable ? h("div", {
      class: "row__actions"
    }, btn("Переименовать", () => rename(g), "btn--sm btn--ghost"), btn("Удалить", () => remove(g), "btn--sm btn--ghost btn--danger")) : null)));
  }
  function draw() {
    const nodes = [ crumbs([ {
      label: "Предметы",
      href: "#/"
    }, {
      label: subject.name
    } ]), pageHead(subject.name, countText(groups.length, FORMS.group) + ", " + countText(total, FORMS.card), editable ? [ btn("Добавить группу", addGroup, "btn--primary"), btn("Переименовать", renameSubject) ] : null) ];
    if (total > 0) nodes.push(chooser());
    if (subject.shared && !editable) {
      nodes.push(h("p", {
        class: "notice notice--spaced"
      }, "Это общий предмет с сайта. Его группы и карточки обновляются автоматически, когда автор публикует изменения."));
    }
    if (!groups.length) {
      nodes.push(empty("В этом предмете нет групп", editable ? "Группы помогают разделить материал по темам, например «Mapy», «Skratky», «Výpočty»." : "Автор ещё не добавил группы.", editable ? btn("Добавить группу", addGroup, "btn--primary") : null));
    } else {
      if (total > 0) nodes.push(h("div", {
        class: "chooser__label chooser__label--list"
      }, "Группы"));
      nodes.push(groupList());
    }
    mount(root, nodes);
  }
  draw();
};
