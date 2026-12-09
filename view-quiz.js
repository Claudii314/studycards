App.views.quiz = async function(root, params) {
  const {h: h, mount: mount, btn: btn, crumbs: crumbs, empty: empty} = App.ui;
  const {shuffle: shuffle, countText: countText, FORMS: FORMS} = App.utils;
  const repo = App.repo;
  const set = await App.study.load(params);
  if (!set) return App.views.notFound(root, "Не найдено. Возможно, это было удалено.");
  const cards = set.cards;
  const quizCards = cards.filter(repo.isQuizCard);
  const group = {
    name: set.title
  };
  const groupHref = set.backHref;
  const nav = crumbs(set.trail.concat([ {
    label: "Тест"
  } ]));
  if (!quizCards.length) {
    const text = cards.length ? set.where + " " + countText(cards.length, FORMS.card) + (cards.length === 1 ? ", но у неё" : ", но ни у одной") + " нет неправильных вариантов. " + "Откройте карточку через «Изменить» и заполните раздел «Варианты для теста»." : set.where + " нет карточек. Добавьте карточку с правильным ответом и неправильными вариантами.";
    mount(root, nav, empty("Недостаточно карточек для теста", text, h("a", {
      class: "btn btn--primary",
      href: groupHref
    }, set.backLabel)));
    return;
  }
  const KEYS = [ "A", "B", "C", "D", "E", "F", "G", "H" ];
  const state = {
    questions: [],
    index: 0,
    chosen: null,
    picked: new Set,
    correct: 0
  };
  const sizes = [].concat(set.options.randomQuiz || []);
  const randomSize = params.random ? params.n || sizes[0] || 20 : 0;
  let poolInfo = null;
  function start() {
    let list = shuffle(quizCards);
    if (randomSize) {
      const r = App.study.nextRandom(set.poolKey || set.subjectId, quizCards, randomSize);
      list = r.cards;
      poolInfo = r;
    }
    state.questions = list.map(c => {
      const right = c.answers && c.answers.length > 1 ? c.answers : [ c.answer ];
      return {
        card: c,
        multi: right.length > 1,
        right: right,
        options: shuffle(right.map(t => ({
          text: t,
          correct: true
        })).concat(c.wrongAnswers.map(w => ({
          text: w,
          correct: false
        }))))
      };
    });
    state.index = 0;
    state.chosen = null;
    state.picked = new Set;
    state.correct = 0;
    render();
  }
  function choose(i) {
    if (state.chosen !== null) return;
    const q = state.questions[state.index];
    if (q.multi) {
      if (state.picked.has(i)) state.picked.delete(i); else state.picked.add(i);
      return render();
    }
    state.chosen = i;
    q.ok = q.options[i].correct;
    if (q.ok) state.correct++;
    render();
  }
  function check() {
    const q = state.questions[state.index];
    if (!state.picked.size) {
      const err = root.querySelector(".quiz__hint");
      if (err) {
        err.textContent = "Отметьте хотя бы один вариант.";
        err.classList.add("quiz__hint--error");
      }
      return;
    }
    state.chosen = -1;
    q.ok = q.options.every((o, i) => o.correct === state.picked.has(i));
    if (q.ok) state.correct++;
    render();
  }
  function next() {
    state.index++;
    state.chosen = null;
    state.picked = new Set;
    render();
  }
  function render() {
    const total = state.questions.length;
    if (state.index >= total) return renderResult();
    const q = state.questions[state.index];
    const answered = state.chosen !== null;
    const isLast = state.index === total - 1;
    const options = h("div", {
      class: "options"
    }, q.options.map((o, i) => {
      const picked = q.multi ? state.picked.has(i) : i === state.chosen;
      let cls = "option" + (q.multi ? " option--multi" : "");
      if (!answered && picked) cls += " option--picked";
      if (answered && o.correct) cls += picked || !q.multi ? " option--correct" : " option--missed"; else if (answered && picked) cls += " option--wrong";
      return h("button", {
        type: "button",
        class: cls,
        disabled: answered,
        "aria-pressed": q.multi ? picked ? "true" : "false" : null,
        onclick: () => choose(i)
      }, h("span", {
        class: "option__key"
      }, q.multi ? picked ? "✓" : "" : KEYS[i]), h("span", null, (q.multi ? KEYS[i].toLowerCase() + ". " : "") + o.text));
    }));
    const hint = q.multi ? h("div", {
      class: "quiz__hint"
    }, "Отметьте один или несколько вариантов.") : null;
    let feedback = null;
    if (answered) {
      const ok = q.ok;
      feedback = h("div", {
        class: "feedback " + (ok ? "feedback--ok" : "feedback--bad"),
        role: "status"
      }, ok ? "Правильно" : "Неправильно", ok ? null : h("div", {
        class: "feedback__detail"
      }, (q.multi ? "Правильные ответы: " : "Правильный ответ: ") + q.right.join("; ")));
    }
    const navRow = h("div", {
      class: "study__nav"
    }, h("span", {
      class: "study__counter"
    }, "Вопрос " + (state.index + 1) + " из " + total), answered ? btn(isLast ? "Показать результат" : "Следующий вопрос", next, "btn--primary") : q.multi ? btn("Проверить", check, "btn--primary") : h("span"));
    mount(root, nav, h("div", {
      class: "study"
    }, h("div", {
      class: "study__bar"
    }, h("div", {
      class: "study__title"
    }, randomSize ? "Тест: " + randomSize + " случайных вопросов" : "Тест: " + group.name), btn("Начать заново", start, "btn--sm btn--ghost")), h("div", {
      class: "progress",
      "aria-hidden": "true"
    }, h("div", {
      class: "progress__fill",
      style: "width:" + (state.index + (answered ? 1 : 0)) / total * 100 + "%"
    })), h("div", {
      class: "flash"
    }, h("div", {
      class: "flash__head"
    }, h("span", {
      class: "flash__label"
    }, h("span", {
      class: "flash__dot"
    }), "Вопрос")), h("div", {
      class: "flash__q"
    }, set.scope === "subject" ? App.study.stripNumber(q.card.question) : q.card.question)), hint, options, feedback, navRow));
    const focusEl = answered ? root.querySelector(".study__nav .btn") : null;
    if (focusEl) focusEl.focus({
      preventScroll: true
    });
  }
  function renderResult() {
    const total = state.questions.length;
    const pct = Math.round(state.correct / total * 100);
    mount(root, nav, h("div", {
      class: "study"
    }, h("div", {
      class: "result"
    }, h("div", {
      class: "result__big"
    }, pct + " %"), h("div", {
      class: "result__text"
    }, "Правильных ответов: " + state.correct + " из " + total), poolInfo && poolInfo.total > total ? h("div", {
      class: "result__text"
    }, "В этом круге пройдено " + poolInfo.seen + " из " + poolInfo.total + " вопросов. Следующий запуск даст новые вопросы.") : null, h("div", {
      class: "result__stats"
    }, h("div", {
      class: "stat stat--ok"
    }, h("div", {
      class: "stat__value"
    }, String(state.correct)), h("div", {
      class: "stat__label"
    }, "Правильно")), h("div", {
      class: "stat stat--bad"
    }, h("div", {
      class: "stat__value"
    }, String(total - state.correct)), h("div", {
      class: "stat__label"
    }, "Ошибок"))), h("div", {
      class: "study__actions"
    }, btn(randomSize ? "Новые " + randomSize + " вопросов" : "Пройти ещё раз", start, "btn--primary"), h("a", {
      class: "btn",
      href: groupHref
    }, set.backLabel)))));
  }
  start();
};
