(function runTests(global) {
  "use strict";

  const results = [];

  function assert(condition, message) {
    if (!condition) throw new Error(message);
  }

  function equal(actual, expected, message) {
    if (actual !== expected) {
      throw new Error(`${message}: expected ${expected}, received ${actual}`);
    }
  }

  function test(name, fn) {
    try {
      fn();
      results.push({ name, passed: true });
    } catch (error) {
      results.push({ name, passed: false, error: error.message });
    }
  }

  const api = global.Minesweeper;

  test("defines the three classic presets", () => {
    equal(api.PRESETS.beginner.rows, 9, "beginner rows");
    equal(api.PRESETS.beginner.cols, 9, "beginner columns");
    equal(api.PRESETS.beginner.mines, 10, "beginner mines");
    equal(api.PRESETS.intermediate.rows, 16, "intermediate rows");
    equal(api.PRESETS.intermediate.cols, 16, "intermediate columns");
    equal(api.PRESETS.intermediate.mines, 40, "intermediate mines");
    equal(api.PRESETS.expert.rows, 16, "expert rows");
    equal(api.PRESETS.expert.cols, 30, "expert columns");
    equal(api.PRESETS.expert.mines, 99, "expert mines");
  });

  test("defines revival counts and bounded history for every difficulty", () => {
    equal(api.REVIVE_ROLLBACK_STEPS, 20, "rollback size");
    equal(api.PRESETS.beginner.revives, 0, "beginner revivals");
    equal(api.PRESETS.intermediate.revives, 1, "intermediate revivals");
    equal(api.PRESETS.expert.revives, 2, "expert revivals");
    equal(new api.MinefieldGame(api.PRESETS.beginner).historyLimit, 0, "beginner history");
    equal(new api.MinefieldGame(api.PRESETS.intermediate).historyLimit, 20, "intermediate history");
    equal(new api.MinefieldGame(api.PRESETS.expert).historyLimit, 40, "expert history");
  });

  test("records only effective board operations", () => {
    const game = new api.MinefieldGame(
      { rows: 2, cols: 3, mines: 1, revives: 1 },
      { fixedMines: [0] }
    );
    game.arm(1, 2);
    assert(!game.reveal(-1, 0), "invalid reveal");
    equal(game.history.length, 0, "invalid reveal history");
    assert(game.toggleFlag(0, 1), "place flag");
    assert(game.toggleFlag(0, 1), "remove flag");
    assert(game.reveal(0, 1), "reveal number");
    equal(game.history.length, 3, "three effective operations");
    assert(!game.reveal(0, 1), "ineffective chord");
    equal(game.history.length, 3, "ineffective chord history");
  });

  test("caps history without changing the newest snapshots", () => {
    const game = new api.MinefieldGame(
      { rows: 1, cols: 3, mines: 1, revives: 2 },
      { fixedMines: [0] }
    );
    game.arm(0, 2);
    for (let step = 0; step < 45; step += 1) {
      assert(game.toggleFlag(0, 1), `toggle ${step + 1}`);
    }
    equal(game.history.length, 40, "expert history cap");
    equal(game.history[39].cells[1].flagged, false, "newest pre-operation snapshot");
  });

  test("stores one snapshot for an entire flood reveal", () => {
    const game = new api.MinefieldGame(
      { rows: 3, cols: 3, mines: 1, revives: 1 },
      { fixedMines: [0] }
    );
    game.reveal(2, 2);
    equal(game.history.length, 1, "flood history count");
    assert(game.armed, "board armed before snapshot is used");
    assert(
      game.history[0].cells.every((cell) => !cell.revealed),
      "snapshot precedes the flood"
    );
  });

  test("requires twenty operations including the mine hit before offering revival", () => {
    const tooEarly = new api.MinefieldGame(
      { rows: 1, cols: 3, mines: 1, revives: 1 },
      { fixedMines: [0] }
    );
    tooEarly.arm(0, 2);
    for (let step = 0; step < 18; step += 1) tooEarly.toggleFlag(0, 1);
    tooEarly.reveal(0, 0);
    equal(tooEarly.status, "lost", "nineteenth operation loses");

    const eligible = new api.MinefieldGame(
      { rows: 1, cols: 3, mines: 1, revives: 1 },
      { fixedMines: [0] }
    );
    eligible.arm(0, 2);
    for (let step = 0; step < 19; step += 1) eligible.toggleFlag(0, 1);
    eligible.reveal(0, 0);
    equal(eligible.status, "revive-pending", "twentieth operation waits");
    equal(eligible.pendingMineIndex, 0, "pending mine index");
    assert(eligible.getCell(0, 0).exploded, "pending mine highlighted");
    assert(!eligible.getCell(0, 2).revealed, "other cells stay hidden");
    assert(!eligible.toggleFlag(0, 1), "pending state locks flags");
    assert(!eligible.reveal(0, 2), "pending state locks reveals");
  });

  test("revives to twenty operations ago without restoring the consumed chance", () => {
    const game = new api.MinefieldGame(
      { rows: 1, cols: 3, mines: 1, revives: 1 },
      { fixedMines: [0] }
    );
    game.arm(0, 2);
    for (let step = 0; step < 19; step += 1) game.toggleFlag(0, 1);
    game.reveal(0, 0);
    assert(game.useRevive(), "revival accepted");
    equal(game.status, "playing", "playing after revival");
    equal(game.remainingRevives, 0, "chance consumed");
    equal(game.history.length, 0, "twenty operations removed");
    assert(!game.getCell(0, 0).revealed, "mine hidden again");
    assert(!game.getCell(0, 1).flagged, "flag state restored");
    assert(game.getCell(0, 0).mine, "mine layout retained");
  });

  test("declining revival completes the normal loss", () => {
    const game = new api.MinefieldGame(
      { rows: 1, cols: 3, mines: 1, revives: 1 },
      { fixedMines: [0] }
    );
    game.arm(0, 2);
    for (let step = 0; step < 19; step += 1) game.toggleFlag(0, 1);
    game.reveal(0, 0);
    assert(game.declineRevive(), "decline accepted");
    equal(game.status, "lost", "lost after decline");
    equal(game.pendingMineIndex, null, "pending mine cleared");
    assert(game.cells.filter((cell) => cell.mine).every((cell) => cell.revealed), "mines revealed");
  });

  test("supports two consecutive expert rollbacks and rejects a third hit", () => {
    const game = new api.MinefieldGame(
      { rows: 1, cols: 3, mines: 1, revives: 2 },
      { fixedMines: [0] }
    );
    game.arm(0, 2);
    for (let step = 0; step < 39; step += 1) game.toggleFlag(0, 1);
    game.reveal(0, 0);
    assert(game.useRevive(), "first expert revival");
    equal(game.history.length, 20, "older twenty snapshots retained");
    game.reveal(0, 0);
    assert(game.useRevive(), "second expert revival");
    equal(game.remainingRevives, 0, "expert chances consumed");
    game.reveal(0, 0);
    equal(game.status, "lost", "third mine loses");
  });

  test("rolls back a mine-triggering chord as one operation", () => {
    const game = new api.MinefieldGame(
      { rows: 4, cols: 4, mines: 2, revives: 2 },
      { fixedMines: [0, 15] }
    );
    game.arm(3, 0);
    game.reveal(1, 1);
    game.toggleFlag(0, 1);
    for (let step = 0; step < 19; step += 1) game.toggleFlag(3, 2);
    game.reveal(1, 1);
    equal(game.status, "revive-pending", "chord waits for revival");
    assert(game.useRevive(), "chord revival");
    assert(game.getCell(1, 1).revealed, "number remains revealed");
    assert(game.getCell(0, 1).flagged, "setup flag remains");
    assert(!game.getCell(3, 2).flagged, "nineteen toggles rolled back");
  });

  test("keeps the generated mine layout when rollback precedes the first reveal", () => {
    const game = new api.MinefieldGame(
      { rows: 1, cols: 4, mines: 2, revives: 1 },
      { fixedMines: [0, 2] }
    );
    for (let step = 0; step < 19; step += 1) game.toggleFlag(0, 1);
    game.reveal(0, 3);
    game.reveal(0, 0);
    assert(game.useRevive(), "rollback across first reveal");
    assert(game.armed, "board stays armed");
    equal(game.status, "playing", "timer-phase status retained");
    assert(game.getCell(0, 0).mine && game.getCell(0, 2).mine, "mine layout retained");
    assert(!game.getCell(0, 3).revealed, "first reveal rolled back");
  });

  test("reset clears revival history and restores the difficulty allowance", () => {
    const game = new api.MinefieldGame(
      { rows: 1, cols: 3, mines: 1, revives: 1 },
      { fixedMines: [0] }
    );
    game.arm(0, 2);
    for (let step = 0; step < 19; step += 1) game.toggleFlag(0, 1);
    game.reveal(0, 0);
    game.useRevive();
    game.reset();
    equal(game.remainingRevives, 1, "revival allowance reset");
    equal(game.history.length, 0, "history reset");
    equal(game.pendingMineIndex, null, "pending mine reset");
  });

  test("places the exact mine count without mining the first cell", () => {
    const game = new api.MinefieldGame(api.PRESETS.beginner, { random: () => 0 });
    game.arm(0, 0);
    equal(game.cells.filter((cell) => cell.mine).length, 10, "mine count");
    assert(!game.getCell(0, 0).mine, "first cell must be safe");
  });

  test("calculates adjacency at corners, edges, and center", () => {
    const game = new api.MinefieldGame(
      { rows: 3, cols: 3, mines: 1 },
      { fixedMines: [0] }
    );
    game.arm(2, 2);
    equal(game.getCell(0, 1).adjacent, 1, "top edge adjacency");
    equal(game.getCell(1, 1).adjacent, 1, "center adjacency");
    equal(game.getCell(2, 2).adjacent, 0, "far corner adjacency");
  });

  test("toggles flags without exceeding the mine count", () => {
    const game = new api.MinefieldGame(
      { rows: 2, cols: 2, mines: 1 },
      { fixedMines: [0] }
    );
    game.arm(1, 1);
    assert(game.toggleFlag(0, 1), "first flag should be placed");
    equal(game.remainingMines, 0, "remaining mine count");
    assert(!game.toggleFlag(1, 0), "second flag should be rejected at the limit");
    assert(game.toggleFlag(0, 1), "existing flag should be removable");
    assert(game.toggleFlag(1, 0), "a new flag should be allowed after removal");
  });

  test("reveals a zero region with a queue and completes a win", () => {
    const game = new api.MinefieldGame(
      { rows: 3, cols: 3, mines: 1 },
      { fixedMines: [0] }
    );
    game.reveal(2, 2);
    equal(game.status, "won", "game status");
    equal(game.revealedSafeCount, 8, "revealed safe cells");
    assert(game.getCell(0, 0).flagged, "remaining mine should be auto-flagged");
  });

  test("chords a revealed number only when surrounding flags match", () => {
    const game = new api.MinefieldGame(
      { rows: 3, cols: 3, mines: 1 },
      { fixedMines: [0] }
    );
    game.arm(2, 2);
    game.reveal(1, 1);
    assert(!game.reveal(1, 1), "chord without a matching flag should not change state");
    game.toggleFlag(0, 0);
    assert(game.reveal(1, 1), "matching flag should trigger chord reveal");
    equal(game.status, "won", "chord should complete the board");
  });

  test("revealing a mine loses and locks the board", () => {
    const game = new api.MinefieldGame(
      { rows: 2, cols: 2, mines: 1 },
      { fixedMines: [0] }
    );
    game.arm(1, 1);
    assert(game.reveal(0, 0), "mine reveal should change state");
    equal(game.status, "lost", "game status");
    assert(game.getCell(0, 0).exploded, "clicked mine should be marked exploded");
    assert(!game.toggleFlag(0, 1), "terminal board must reject flags");
  });

  test("revealing every safe cell wins", () => {
    const game = new api.MinefieldGame(
      { rows: 1, cols: 2, mines: 1 },
      { fixedMines: [0] }
    );
    assert(game.reveal(0, 1), "safe cell should reveal");
    equal(game.status, "won", "game status");
  });

  test("ignores invalid coordinates without mutating state", () => {
    const game = new api.MinefieldGame(api.PRESETS.beginner);
    assert(!game.reveal(-1, 0), "negative row should be ignored");
    assert(!game.toggleFlag(99, 99), "out-of-range flag should be ignored");
    equal(game.status, "ready", "game status");
    equal(game.flagCount, 0, "flag count");
  });

  test("reset removes every previous-game state value", () => {
    const game = new api.MinefieldGame(
      { rows: 2, cols: 2, mines: 1 },
      { fixedMines: [0] }
    );
    game.arm(1, 1);
    game.toggleFlag(0, 0);
    game.reset();
    equal(game.status, "ready", "reset status");
    equal(game.flagCount, 0, "reset flags");
    equal(game.revealedSafeCount, 0, "reset revealed count");
    assert(!game.armed, "reset board should not be armed");
    assert(
      game.cells.every((cell) => !cell.mine && !cell.flagged && !cell.revealed),
      "reset cells should be clean"
    );
  });

  test("normalizes record data into valid sorted top-three lists", () => {
    const normalized = api.normalizeRecords({
      beginner: [58, -1, 42, 58, 3.5, Infinity, "20", 19],
      intermediate: "invalid",
      expert: [300, 200, 100, 50],
      custom: [1]
    });
    equal(JSON.stringify(normalized.beginner), JSON.stringify([19, 42, 58]), "beginner records");
    equal(JSON.stringify(normalized.intermediate), JSON.stringify([]), "intermediate records");
    equal(JSON.stringify(normalized.expert), JSON.stringify([50, 100, 200]), "expert records");
    assert(!Object.prototype.hasOwnProperty.call(normalized, "custom"), "unknown difficulty should be ignored");
  });

  test("keeps duplicate success times as independent records", () => {
    const updated = api.addRecord({ beginner: [42, 58] }, "beginner", 58);
    equal(JSON.stringify(updated.beginner), JSON.stringify([42, 58, 58]), "duplicate records");
  });

  test("keeps only the fastest three success times", () => {
    const slower = api.addRecord({ beginner: [40, 50, 60] }, "beginner", 70);
    equal(JSON.stringify(slower.beginner), JSON.stringify([40, 50, 60]), "slower score");
    const faster = api.addRecord(slower, "beginner", 30);
    equal(JSON.stringify(faster.beginner), JSON.stringify([30, 40, 50]), "faster score");
  });

  test("persists independent record lists through injected storage", () => {
    const values = {};
    const storage = {
      getItem(key) {
        return Object.prototype.hasOwnProperty.call(values, key) ? values[key] : null;
      },
      setItem(key, value) {
        values[key] = value;
      }
    };
    const store = api.createRecordStore(storage);
    store.record("beginner", 58);
    store.record("beginner", 42);
    store.record("intermediate", 135);
    equal(JSON.stringify(store.get("beginner")), JSON.stringify([42, 58]), "beginner store");
    equal(JSON.stringify(store.get("intermediate")), JSON.stringify([135]), "intermediate store");
    equal(JSON.stringify(store.get("expert")), JSON.stringify([]), "expert store");
    const reloaded = api.createRecordStore(storage);
    equal(JSON.stringify(reloaded.get("beginner")), JSON.stringify([42, 58]), "reloaded records");
  });

  test("recovers malformed persisted data and keeps memory when storage fails", () => {
    let repairedValue = null;
    const malformedStore = api.createRecordStore({
      getItem() { return "{not-json"; },
      setItem(key, value) { repairedValue = value; }
    });
    equal(JSON.stringify(malformedStore.get("beginner")), JSON.stringify([]), "malformed data fallback");
    malformedStore.record("beginner", 12);
    assert(repairedValue.includes('"beginner":[12]'), "next write should repair malformed data");

    const failingStore = api.createRecordStore({
      getItem() { throw new Error("read blocked"); },
      setItem() { throw new Error("write blocked"); }
    });
    failingStore.record("expert", 240);
    equal(JSON.stringify(failingStore.get("expert")), JSON.stringify([240]), "memory fallback");
  });

  test("describes a difficulty record list with formatted times", () => {
    const view = api.describeRecords("beginner", [61, 3]);
    equal(view.title, "初级 · 成功前三记录", "record title");
    equal(JSON.stringify(view.times), JSON.stringify(["00:03", "01:01"]), "formatted records");
  });

  test("records only wins and reads existing records after losses", () => {
    const calls = [];
    const store = {
      get(difficulty) {
        calls.push(["get", difficulty]);
        return [30];
      },
      record(difficulty, seconds) {
        calls.push(["record", difficulty, seconds]);
        return [seconds];
      }
    };
    equal(api.resolveTerminalRecords(store, "beginner", "ready", 0), null, "ready records");
    equal(JSON.stringify(api.resolveTerminalRecords(store, "beginner", "lost", 45)), JSON.stringify([30]), "lost records");
    equal(JSON.stringify(api.resolveTerminalRecords(store, "beginner", "won", 22)), JSON.stringify([22]), "won records");
    equal(JSON.stringify(calls), JSON.stringify([
      ["get", "beginner"],
      ["record", "beginner", 22]
    ]), "store calls");
  });

  if (typeof document !== "undefined") {
    function createUIFixture() {
      const fixture = document.createElement("div");
      fixture.innerHTML = `
        <main id="game-shell">
          <nav>
            <button type="button" data-difficulty="beginner"></button>
            <button type="button" data-difficulty="intermediate"></button>
            <button type="button" data-difficulty="expert"></button>
          </nav>
          <strong id="mine-count"></strong>
          <strong id="timer"></strong>
          <button id="restart" type="button"></button>
          <p id="status-text"></p>
          <section id="records-panel">
            <h2 id="records-title"></h2>
            <ol id="records-list"></ol>
            <p id="records-empty"></p>
          </section>
          <div id="board"></div>
          <strong id="revive-count"></strong>
          <p id="revive-copy"></p>
          <div id="revive-actions"></div>
          <button id="use-revive" type="button"></button>
          <button id="decline-revive" type="button"></button>
          <button id="dice-select" type="button"></button>
          <button id="dice-roll" type="button"></button>
          <button id="dice-exit" type="button"></button>
          <p id="dice-copy"></p>
          <p id="dice-result"></p>
        </main>`;
      document.body.append(fixture);
      api.initUI();
      return fixture;
    }

    function enterRevivePending(fixture) {
      const originalRandom = Math.random;
      Math.random = () => 0;
      try {
        fixture.querySelector('[data-difficulty="intermediate"]').click();
      } finally {
        Math.random = originalRandom;
      }

      fixture.querySelector('[data-cell][data-row="0"][data-col="0"]').click();
      for (let step = 0; step < 18; step += 1) {
        const flagCell = fixture.querySelector('[data-cell][data-row="0"][data-col="1"]');
        flagCell.dispatchEvent(new MouseEvent("contextmenu", {
          bubbles: true,
          cancelable: true
        }));
      }
      fixture.querySelector('[data-cell][data-row="0"][data-col="2"]').click();
      equal(fixture.querySelector("#game-shell").dataset.state, "revive-pending", "pending state");
    }

    test("always renders the current difficulty record panel", () => {
      const panel = document.createElement("section");
      panel.hidden = true;
      const title = document.createElement("h2");
      const list = document.createElement("ol");
      const empty = document.createElement("p");
      api.renderRecordPanel({ panel, title, list, empty }, "beginner", [61, 3]);
      assert(!panel.hidden, "record panel remains visible");
      equal(title.textContent, "初级 · 成功前三记录", "rendered title");
      equal(list.children.length, 2, "rendered record rows");
      equal(list.children[0].querySelector(".record-time").textContent, "00:03", "first record");
      assert(empty.hidden, "empty copy hidden with records");
      api.renderRecordPanel({ panel, title, list, empty }, "expert", []);
      equal(title.textContent, "高级 · 成功前三记录", "difficulty refresh");
      assert(list.hidden, "empty list hidden");
      assert(!empty.hidden, "empty copy visible");
    });

    test("renders revival and die tool states", () => {
      const elements = {
        reviveCount: document.createElement("strong"),
        reviveCopy: document.createElement("p"),
        reviveActions: document.createElement("div"),
        diceSelect: document.createElement("button"),
        diceRoll: document.createElement("button"),
        diceExit: document.createElement("button"),
        diceCopy: document.createElement("p"),
        diceResult: document.createElement("p")
      };
      const picker = api.createCandidatePicker({ random: () => 0 });
      picker.start();
      picker.toggle(4);
      picker.toggle(9);
      picker.roll();
      api.renderToolPanel(elements, {
        config: { revives: 2 },
        remainingRevives: 1,
        status: "revive-pending"
      }, picker);
      equal(elements.reviveCount.textContent, "1 / 2", "revival counter");
      assert(!elements.reviveActions.hidden, "revival actions visible");
      assert(elements.diceSelect.disabled, "die disabled while pending");
      equal(elements.diceResult.textContent, "骰子选中第 1 格，仅供决策", "die result");
    });

    test("exposes die candidate grid cells with a supported selection state", () => {
      const fixture = createUIFixture();
      try {
        fixture.querySelector("#dice-select").click();
        const cell = fixture.querySelector('[data-cell][data-row="0"][data-col="0"]');
        equal(cell.getAttribute("aria-selected"), "false", "unselected candidate state");
        assert(!cell.hasAttribute("aria-pressed"), "grid cell does not expose button pressed state");
        cell.click();
        const selectedCell = fixture.querySelector('[data-cell][data-row="0"][data-col="0"]');
        equal(selectedCell.getAttribute("aria-selected"), "true", "selected candidate state");
      } finally {
        fixture.remove();
      }
    });

    test("visually highlights only the active die result", () => {
      const originalRandom = Math.random;
      Math.random = () => 0;
      const fixture = createUIFixture();
      try {
        fixture.querySelector("#dice-select").click();
        fixture.querySelector('[data-row="0"][data-col="0"]').click();
        fixture.querySelector('[data-row="0"][data-col="1"]').click();
        fixture.querySelector("#dice-roll").click();

        const pickedCells = fixture.querySelectorAll(".cell.dice-picked");
        equal(pickedCells.length, 1, "exactly one picked cell rendered");
        const picked = pickedCells[0];
        const pickedStyle = getComputedStyle(picked);
        equal(pickedStyle.backgroundColor, "rgb(76, 69, 96)", "picked background wins cascade");
        equal(pickedStyle.borderColor, "rgb(248, 214, 92)", "picked yellow border wins cascade");
        assert(
          pickedStyle.boxShadow.includes("rgba(248, 214, 92, 0.4) 0px 0px 20px"),
          "picked outer 20px yellow glow wins cascade"
        );

        picked.click();
        assert(!fixture.querySelector(".cell.dice-picked"), "deselecting picked cell clears highlight");
        equal(fixture.querySelector("#dice-result").textContent, "等待摇骰", "deselect clears result copy");

        fixture.querySelector('[data-row="0"][data-col="0"]').click();
        fixture.querySelector("#dice-roll").click();
        assert(fixture.querySelector(".cell.dice-picked"), "picked highlight can render again");
        fixture.querySelector("#dice-exit").click();
        assert(!fixture.querySelector(".cell.dice-picked"), "exit clears picked highlight");
        assert(!fixture.querySelector(".cell.dice-candidate"), "exit clears candidates");
        equal(fixture.querySelector("#dice-result").textContent, "尚未选择", "exit clears result copy");
      } finally {
        Math.random = originalRandom;
        fixture.remove();
      }
    });

    test("keeps focus on a candidate cell after activating it", () => {
      const fixture = createUIFixture();
      try {
        fixture.querySelector("#dice-select").click();
        const cell = fixture.querySelector('[data-cell][data-row="0"][data-col="0"]');
        cell.focus();
        cell.click();
        const selectedCell = fixture.querySelector('[data-cell][data-row="0"][data-col="0"]');
        assert(document.activeElement === selectedCell, "activated candidate retains focus");
      } finally {
        fixture.remove();
      }
    });

    test("keeps focus on an ordinary cell after revealing it", () => {
      const originalRandom = Math.random;
      Math.random = () => 0;
      const fixture = createUIFixture();
      try {
        const cell = fixture.querySelector('[data-cell][data-row="0"][data-col="0"]');
        cell.focus();
        cell.click();
        const revealedCell = fixture.querySelector('[data-cell][data-row="0"][data-col="0"]');
        equal(fixture.querySelector("#game-shell").dataset.state, "playing", "reveal stays nonterminal");
        assert(revealedCell.classList.contains("revealed"), "cell was effectively revealed");
        assert(document.activeElement === revealedCell, "revealed cell retains focus");
      } finally {
        Math.random = originalRandom;
        fixture.remove();
      }
    });

    test("keeps focus on an ordinary cell after flagging and unflagging it", () => {
      const fixture = createUIFixture();
      try {
        let cell = fixture.querySelector('[data-cell][data-row="0"][data-col="0"]');
        cell.focus();
        cell.dispatchEvent(new MouseEvent("contextmenu", {
          bubbles: true,
          cancelable: true
        }));
        cell = fixture.querySelector('[data-cell][data-row="0"][data-col="0"]');
        assert(cell.classList.contains("flagged"), "cell was flagged");
        assert(document.activeElement === cell, "flagged cell retains focus");

        cell.dispatchEvent(new MouseEvent("contextmenu", {
          bubbles: true,
          cancelable: true
        }));
        cell = fixture.querySelector('[data-cell][data-row="0"][data-col="0"]');
        assert(!cell.classList.contains("flagged"), "cell was unflagged");
        assert(document.activeElement === cell, "unflagged cell retains focus");
      } finally {
        fixture.remove();
      }
    });

    test("moves focus to restart and disables cells after a direct loss", () => {
      const originalRandom = Math.random;
      Math.random = () => 0;
      const fixture = createUIFixture();
      try {
        fixture.querySelector('[data-cell][data-row="0"][data-col="0"]').click();
        const mine = fixture.querySelector('[data-cell][data-row="0"][data-col="2"]');
        mine.focus();
        mine.click();

        equal(fixture.querySelector("#game-shell").dataset.state, "lost", "direct mine completes loss");
        assert(document.activeElement === fixture.querySelector("#restart"), "restart receives loss focus");
        const cells = [...fixture.querySelectorAll("[data-cell]")];
        assert(cells.every((cell) => cell.disabled), "lost board cells disabled");
        assert(cells.every((cell) => cell.tabIndex === -1), "lost board cells not tabbable");
      } finally {
        Math.random = originalRandom;
        fixture.remove();
      }
    });

    test("moves focus to restart and disables cells after a direct win", () => {
      const originalRandom = Math.random;
      Math.random = () => 0;
      const fixture = createUIFixture();
      try {
        const probe = new api.MinefieldGame(api.PRESETS.beginner, { random: () => 0 });
        probe.arm(0, 0);
        fixture.querySelector('[data-cell][data-row="0"][data-col="0"]').click();
        for (let index = 0; index < probe.cells.length; index += 1) {
          if (probe.cells[index].mine) continue;
          const { row, col } = probe.fromIndex(index);
          const cell = fixture.querySelector(`[data-cell][data-row="${row}"][data-col="${col}"]`);
          if (!cell.classList.contains("revealed")) cell.click();
        }

        equal(fixture.querySelector("#game-shell").dataset.state, "won", "safe cells complete win");
        assert(document.activeElement === fixture.querySelector("#restart"), "restart receives win focus");
        const cells = [...fixture.querySelectorAll("[data-cell]")];
        assert(cells.every((cell) => cell.disabled), "won board cells disabled");
        assert(cells.every((cell) => cell.tabIndex === -1), "won board cells not tabbable");
      } finally {
        Math.random = originalRandom;
        fixture.remove();
      }
    });

    test("moves focus to revival and removes pending board cells from the tab order", () => {
      const fixture = createUIFixture();
      try {
        enterRevivePending(fixture);
        assert(document.activeElement === fixture.querySelector("#use-revive"), "revival receives focus");
        const cells = [...fixture.querySelectorAll("[data-cell]")];
        assert(cells.length > 0, "board cells rendered");
        assert(cells.every((cell) => cell.disabled), "pending board cells disabled");
        assert(cells.every((cell) => cell.tabIndex === -1), "pending board cells not tabbable");
      } finally {
        fixture.remove();
      }
    });

    test("returns focus to the restored mine cell after revival", () => {
      const fixture = createUIFixture();
      try {
        enterRevivePending(fixture);
        fixture.querySelector("#use-revive").click();
        const restoredCell = fixture.querySelector('[data-cell][data-row="0"][data-col="2"]');
        equal(fixture.querySelector("#game-shell").dataset.state, "playing", "playing state restored");
        assert(!restoredCell.disabled, "restored cell enabled");
        assert(document.activeElement === restoredCell, "restored cell receives focus");
      } finally {
        fixture.remove();
      }
    });

    test("moves focus to restart after declining revival", () => {
      const fixture = createUIFixture();
      try {
        enterRevivePending(fixture);
        fixture.querySelector("#decline-revive").click();
        equal(fixture.querySelector("#game-shell").dataset.state, "lost", "decline completes loss");
        assert(document.activeElement === fixture.querySelector("#restart"), "restart receives focus");
      } finally {
        fixture.remove();
      }
    });
  }

  test("selects a deterministic candidate without mutating input", () => {
    const candidates = [4, 9, 12];
    equal(api.pickRandomCandidate(candidates, () => 0), 4, "first candidate");
    equal(api.pickRandomCandidate(candidates, () => 0.999), 12, "last candidate");
    equal(JSON.stringify(candidates), JSON.stringify([4, 9, 12]), "input unchanged");
  });

  test("manages two to six unique die candidates", () => {
    const picker = api.createCandidatePicker({ random: () => 0.5 });
    picker.start();
    assert(picker.toggle(10), "first candidate");
    assert(!picker.canRoll, "one candidate cannot roll");
    assert(picker.toggle(11), "second candidate");
    assert(picker.canRoll, "two candidates can roll");
    [12, 13, 14, 15].forEach((index) => assert(picker.toggle(index), `candidate ${index}`));
    assert(!picker.toggle(16), "seventh candidate rejected");
    equal(picker.selected.length, 6, "candidate cap");
    equal(picker.roll(), 13, "deterministic middle candidate");
    equal(picker.resultPosition, 4, "one-based result position");
    assert(picker.toggle(13), "selected candidate toggles off");
    equal(picker.result, null, "selection change clears result");
    picker.clear();
    assert(!picker.active, "picker exits");
    equal(picker.selected.length, 0, "picker clears candidates");
  });

  test("rejects invalid candidate lists", () => {
    [
      { name: "fewer than two candidates", candidates: [1] },
      { name: "more than six candidates", candidates: [0, 1, 2, 3, 4, 5, 6] },
      { name: "duplicate indexes", candidates: [2, 2] },
      { name: "fractional indexes", candidates: [2, 3.5] }
    ].forEach(({ name, candidates }) => {
      let threw = false;
      try {
        api.pickRandomCandidate(candidates, () => 0);
      } catch (error) {
        threw = error instanceof RangeError;
      }
      assert(threw, `${name} rejected`);
    });
  });

  test("rejects random values outside the unit interval", () => {
    [
      { name: "NaN", value: NaN },
      { name: "negative", value: -0.01 },
      { name: "one", value: 1 }
    ].forEach(({ name, value }) => {
      let threw = false;
      try {
        api.pickRandomCandidate([4, 9], () => value);
      } catch (error) {
        threw = error instanceof RangeError;
      }
      assert(threw, `${name} random value rejected`);
    });
  });

  test("accepts only hidden unflagged cells as die candidates", () => {
    assert(api.isCandidateCell({ revealed: false, flagged: false }), "hidden cell");
    assert(!api.isCandidateCell({ revealed: true, flagged: false }), "revealed cell");
    assert(!api.isCandidateCell({ revealed: false, flagged: true }), "flagged cell");
    assert(!api.isCandidateCell(null), "missing cell");
  });

  test("formats elapsed seconds as MM:SS", () => {
    equal(api.formatTime(0), "00:00", "zero seconds");
    equal(api.formatTime(61), "01:01", "one minute and one second");
    equal(api.formatTime(3600), "60:00", "sixty minutes");
  });

  test("describes hidden, numbered, exploded, and wrong-flag cells", () => {
    equal(
      api.describeCell(
        { revealed: false, flagged: false, mine: false, exploded: false, adjacent: 0 },
        "playing"
      ).label,
      "未翻开",
      "hidden label"
    );
    equal(
      api.describeCell(
        { revealed: true, flagged: false, mine: false, exploded: false, adjacent: 3 },
        "playing"
      ).text,
      "3",
      "number text"
    );
    assert(
      api.describeCell(
        { revealed: true, flagged: false, mine: true, exploded: true, adjacent: 0 },
        "lost"
      ).classes.includes("exploded"),
      "exploded class"
    );
    assert(
      api.describeCell(
        { revealed: false, flagged: true, mine: false, exploded: false, adjacent: 0 },
        "lost"
      ).classes.includes("wrong-flag"),
      "wrong flag class"
    );
  });

  test("starts, stops, and resets one injected timer", () => {
    let now = 1000;
    let scheduledTick;
    const cleared = [];
    const ticks = [];
    const clock = api.createClock({
      now: () => now,
      setIntervalFn: (fn) => {
        scheduledTick = fn;
        return 7;
      },
      clearIntervalFn: (id) => cleared.push(id),
      onTick: (seconds) => ticks.push(seconds)
    });
    clock.start();
    now = 4500;
    scheduledTick();
    equal(ticks[ticks.length - 1], 3, "elapsed clock seconds");
    clock.reset();
    equal(cleared[0], 7, "cleared timer id");
    equal(ticks[ticks.length - 1], 0, "reset clock display");
    assert(!clock.running, "clock should not run after reset");
  });

  if (typeof readFile === "function") {
    test("ships a fully local three-file application", () => {
      const html = readFile("index.html");
      const css = readFile("styles.css");
      assert(html.includes('href="styles.css"'), "local stylesheet reference");
      assert(html.includes('src="game.js"'), "local script reference");
      assert(!/https?:\/\//.test(html + css), "application assets must not use the network");
      ["board", "mine-count", "timer", "restart", "status-text"].forEach((id) => {
        assert(html.includes(`id="${id}"`), `missing #${id}`);
      });
    });

    test("ships record panel markup and neon styling", () => {
      const html = readFile("index.html");
      const css = readFile("styles.css");
      ["records-panel", "records-title", "records-list", "records-empty"].forEach((id) => {
        assert(html.includes(`id="${id}"`), `missing #${id}`);
      });
      [
        ".records-panel",
        ".records-list",
        ".record-rank",
        ".record-time",
        ".records-empty"
      ].forEach((selector) => {
        assert(css.includes(selector), `missing selector ${selector}`);
      });
      assert(
        !/id="records-panel"[^>]*aria-live/.test(html),
        "unchanged record rows must not be a live region"
      );
    });

    test("ships the revival and decision-die tool rail", () => {
      const html = readFile("index.html");
      const css = readFile("styles.css");
      [
        "play-area", "tool-rail", "revive-count", "revive-actions",
        "use-revive", "decline-revive", "dice-select", "dice-roll",
        "dice-exit", "dice-copy", "dice-result"
      ].forEach((id) => assert(html.includes(`id="${id}"`), `missing #${id}`));
      assert(!/id="records-panel"[^>]*hidden/.test(html), "records panel must be visible by default");
      [
        ".play-area", ".tool-rail", ".tool-card", ".revive-actions",
        ".cell.hidden.dice-candidate", ".cell.hidden.dice-picked", '[data-state="revive-pending"]'
      ].forEach((selector) => assert(css.includes(selector), `missing selector ${selector}`));
    });

    test("documents a resource-fork-free exact share archive", () => {
      const plan = readFile("docs/superpowers/plans/2026-07-17-minesweeper-dice-revival-implementation.md");
      assert(
        plan.includes("ditto -c -k --norsrc --keepParent /Users/zhuhanming/霓虹扫雷-分享版 /Users/zhuhanming/霓虹扫雷-分享版.zip"),
        "share archive command must suppress resource forks"
      );
      assert(!plan.includes("--sequesterRsrc"), "share archive command must not sequester resource forks");
    });

    test("defines every neon game-state selector", () => {
      const css = readFile("styles.css");
      [
        ".cell.hidden",
        ".cell.revealed",
        ".cell.flagged",
        ".cell.mine",
        ".cell.exploded",
        ".cell.wrong-flag",
        '[data-state="won"]',
        '[data-state="lost"]'
      ].forEach((selector) => {
        assert(css.includes(selector), `missing selector ${selector}`);
      });
      ["--violet", "--cyan", "--pink", "--columns"].forEach((token) => {
        assert(css.includes(token), `missing visual token ${token}`);
      });
      assert(!css.includes("min-width: 760px"), "page must not force sub-760px overflow");
    });
  }

  function report() {
    const failed = results.filter((result) => !result.passed);
    const lines = results.map((result) =>
      result.passed ? `PASS ${result.name}` : `FAIL ${result.name}: ${result.error}`
    );
    lines.push(failed.length === 0
      ? `All ${results.length} tests passed.`
      : `${failed.length} of ${results.length} tests failed.`);

    if (typeof document !== "undefined") {
      const output = document.querySelector("#results");
      output.innerHTML = lines.map((line) => {
        const className = line.startsWith("FAIL") ? "fail" : "pass";
        return `<li class="${className}">${line}</li>`;
      }).join("");
      document.body.dataset.testStatus = failed.length === 0 ? "passed" : "failed";
    } else {
      lines.forEach((line) => print(line));
    }

    if (failed.length > 0) throw new Error(lines[lines.length - 1]);
  }

  report();
})(globalThis);
