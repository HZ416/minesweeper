# Minesweeper Success Records Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a persistent, per-difficulty top-three success-time leaderboard that appears after every won or lost Minesweeper round.

**Architecture:** Keep `MinefieldGame` unchanged. Add pure record normalization/insertion helpers and a defensive `localStorage` wrapper in `game.js`, then let the guarded DOM controller record the final integer seconds only on wins and render a terminal-only leaderboard panel. Browser storage failures fall back to the store's in-memory snapshot so gameplay never depends on persistence.

**Tech Stack:** HTML5, CSS3, browser-native JavaScript, `localStorage`, macOS JavaScriptCore (`jsc`), local Google Chrome, no packages or network dependencies.

## Global Constraints

- The production application remains exactly `index.html`, `styles.css`, and `game.js`.
- Records are stored under the versioned key `neon-minesweeper.records.v1`.
- Beginner, intermediate, and expert records are independent arrays of non-negative integer seconds.
- Only a win writes a score; both wins and losses display the current difficulty's leaderboard.
- Duplicate elapsed seconds are retained as independent scores.
- Each difficulty is sorted ascending and retains at most three scores.
- The application must continue to work by double-clicking `index.html`, without a server, installation, build, package, or network access.
- Storage errors and malformed persisted data must never prevent gameplay; the record store falls back to in-memory data.
- Do not add player names, millisecond timing, record clearing, import/export, accounts, online ranking, or cross-device sync.
- The refreshed share folder and ZIP contain only `index.html`, `styles.css`, and `game.js`; recipients start with empty records in their own browser.

---

### Task 1: Record Normalization and Persistent Store

**Files:**
- Modify: `game.js`
- Modify: `tests.js`

**Interfaces:**
- Consumes: Task-independent constants `PRESETS` and browser-style storage with `getItem(key)` / `setItem(key, value)`.
- Produces: `Minesweeper.RECORDS_STORAGE_KEY: string`, `Minesweeper.normalizeRecords(value): Record<string, number[]>`, `Minesweeper.addRecord(records, difficulty, seconds): Record<string, number[]>`, and `Minesweeper.createRecordStore(storage, key?): { get(difficulty): number[], record(difficulty, seconds): number[] }`.

- [ ] **Step 1: Add failing record-data tests**

Insert these tests in `tests.js` immediately before the existing `formats elapsed seconds as MM:SS` test:

```javascript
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
```

- [ ] **Step 2: Run the expanded suite and verify the record APIs are absent**

Run:

```bash
/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc game.js tests.js
```

Expected: the existing 15 tests pass, the five new tests fail because the record APIs are undefined, and the summary reports `5 of 20 tests failed.`

- [ ] **Step 3: Implement the pure record helpers and defensive store**

Add these constants and functions in `game.js` immediately after `PRESETS`:

```javascript
  const DIFFICULTIES = Object.freeze(Object.keys(PRESETS));
  const RECORDS_STORAGE_KEY = "neon-minesweeper.records.v1";

  function createEmptyRecords() {
    return {
      beginner: [],
      intermediate: [],
      expert: []
    };
  }

  function normalizeRecords(value) {
    const normalized = createEmptyRecords();
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      return normalized;
    }

    DIFFICULTIES.forEach((difficulty) => {
      const values = Array.isArray(value[difficulty]) ? value[difficulty] : [];
      normalized[difficulty] = values
        .filter((seconds) => Number.isInteger(seconds) && seconds >= 0)
        .sort((left, right) => left - right)
        .slice(0, 3);
    });
    return normalized;
  }

  function addRecord(records, difficulty, seconds) {
    const updated = normalizeRecords(records);
    if (!DIFFICULTIES.includes(difficulty)
        || !Number.isInteger(seconds)
        || seconds < 0) {
      return updated;
    }
    updated[difficulty] = [...updated[difficulty], seconds]
      .sort((left, right) => left - right)
      .slice(0, 3);
    return updated;
  }

  function createRecordStore(storage, key = RECORDS_STORAGE_KEY) {
    let records = createEmptyRecords();
    let loaded = false;

    function ensureLoaded() {
      if (loaded) return;
      loaded = true;
      try {
        const serialized = storage && storage.getItem(key);
        if (typeof serialized === "string") {
          records = normalizeRecords(JSON.parse(serialized));
        }
      } catch (error) {
        records = createEmptyRecords();
      }
    }

    function get(difficulty) {
      ensureLoaded();
      const values = records[difficulty];
      return Array.isArray(values) ? [...values] : [];
    }

    function record(difficulty, seconds) {
      ensureLoaded();
      records = addRecord(records, difficulty, seconds);
      try {
        if (storage && typeof storage.setItem === "function") {
          storage.setItem(key, JSON.stringify(records));
        }
      } catch (error) {
        // Keep the updated in-memory snapshot when persistence is unavailable.
      }
      return get(difficulty);
    }

    return { get, record };
  }
```

Replace the existing `global.Minesweeper` export object with this complete object:

```javascript
  global.Minesweeper = {
    PRESETS,
    RECORDS_STORAGE_KEY,
    MinefieldGame,
    normalizeRecords,
    addRecord,
    createRecordStore,
    formatTime,
    describeCell,
    createClock,
    initUI
  };
```

- [ ] **Step 4: Run all logic tests**

Run:

```bash
/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc game.js tests.js
```

Expected: `All 20 tests passed.` with no FAIL lines.

- [ ] **Step 5: Commit the record data layer**

```bash
git add game.js tests.js
git commit -m "feat: add persistent minesweeper records"
```

---

### Task 2: Terminal Leaderboard UI, Browser Verification, and Share Package

**Files:**
- Modify: `index.html`
- Modify: `styles.css`
- Modify: `game.js`
- Modify: `tests.js`
- Refresh outside Git: `/Users/zhuhanming/霓虹扫雷-分享版/index.html`
- Refresh outside Git: `/Users/zhuhanming/霓虹扫雷-分享版/styles.css`
- Refresh outside Git: `/Users/zhuhanming/霓虹扫雷-分享版/game.js`
- Refresh outside Git: `/Users/zhuhanming/霓虹扫雷-分享版.zip`

**Interfaces:**
- Consumes: Task 1 `createRecordStore(storage)`, `recordStore.get(difficulty)`, `recordStore.record(difficulty, seconds)`, and the existing `formatTime(seconds)` / `createClock(dependencies)` helpers.
- Produces: `Minesweeper.describeRecords(difficulty, records): { title: string, times: string[] }`, `Minesweeper.resolveTerminalRecords(store, difficulty, status, seconds): number[] | null`, `Minesweeper.renderRecordPanel(elements, difficulty, records, visible): void`, DOM hooks `#records-panel`, `#records-title`, `#records-list`, and `#records-empty`.

- [ ] **Step 1: Add failing presentation, terminal-rule, DOM, and asset-contract tests**

Insert these tests in `tests.js` immediately after the Task 1 record-store tests and before the existing time-format test:

```javascript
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
    test("renders and hides the terminal record panel", () => {
      const panel = document.createElement("section");
      const title = document.createElement("h2");
      const list = document.createElement("ol");
      const empty = document.createElement("p");
      const elements = { panel, title, list, empty };
      api.renderRecordPanel(elements, "beginner", [61, 3], true);
      assert(!panel.hidden, "visible panel");
      equal(title.textContent, "初级 · 成功前三记录", "rendered title");
      equal(list.children.length, 2, "rendered record rows");
      equal(list.children[0].querySelector(".record-time").textContent, "00:03", "first record time");
      assert(empty.hidden, "empty copy should be hidden");
      api.renderRecordPanel(elements, "beginner", [], true);
      assert(list.hidden, "empty record list should be hidden");
      assert(!empty.hidden, "empty copy should be visible");
      api.renderRecordPanel(elements, "beginner", [], false);
      assert(panel.hidden, "hidden panel");
    });
  }
```

Inside the existing `if (typeof readFile === "function")` block, add this test immediately after `ships a fully local three-file application`:

```javascript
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
    });
```

- [ ] **Step 2: Run JavaScriptCore and Chrome tests to verify the new UI APIs and markup are absent**

Run:

```bash
/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc game.js tests.js
```

Expected: three failures among 23 tests: missing `describeRecords`, missing `resolveTerminalRecords`, and missing record panel markup/style.

Run:

```bash
/Applications/Google\ Chrome.app/Contents/MacOS/Google\ Chrome --headless=new --disable-gpu --no-sandbox --allow-file-access-from-files --dump-dom "file://$PWD/tests.html"
```

Expected: the browser-only record-panel test also runs; the page ends with `3 of 21 tests failed.` because `describeRecords`, `resolveTerminalRecords`, and `renderRecordPanel` are absent.

- [ ] **Step 3: Add the semantic record panel markup**

In `index.html`, insert this section immediately after `#status-text` and before `.board-viewport`:

```html
    <section class="records-panel" id="records-panel" aria-live="polite" aria-labelledby="records-title" hidden>
      <div class="records-heading">
        <p class="records-eyebrow">LOCAL BEST</p>
        <h2 id="records-title">初级 · 成功前三记录</h2>
      </div>
      <ol class="records-list" id="records-list"></ol>
      <p class="records-empty" id="records-empty">暂无成功记录</p>
    </section>
```

- [ ] **Step 4: Implement record presentation helpers and terminal-only integration**

Add this label constant in `game.js` immediately after `RECORDS_STORAGE_KEY`:

```javascript
  const DIFFICULTY_LABELS = Object.freeze({
    beginner: "初级",
    intermediate: "中级",
    expert: "高级"
  });
```

Add these functions immediately after `formatTime` and before `describeCell`:

```javascript
  function describeRecords(difficulty, records) {
    const normalized = normalizeRecords({ [difficulty]: records });
    const label = DIFFICULTY_LABELS[difficulty] || difficulty;
    return {
      title: `${label} · 成功前三记录`,
      times: (normalized[difficulty] || []).map(formatTime)
    };
  }

  function resolveTerminalRecords(store, difficulty, status, seconds) {
    if (status === "won") return store.record(difficulty, seconds);
    if (status === "lost") return store.get(difficulty);
    return null;
  }

  function renderRecordPanel({ panel, title, list, empty }, difficulty, records, visible) {
    panel.hidden = !visible;
    if (!visible) return;

    const view = describeRecords(difficulty, records);
    title.textContent = view.title;
    list.replaceChildren();
    view.times.forEach((time, index) => {
      const item = document.createElement("li");
      const rank = document.createElement("span");
      const recordTime = document.createElement("strong");
      rank.className = "record-rank";
      rank.textContent = String(index + 1);
      recordTime.className = "record-time";
      recordTime.textContent = time;
      item.append(rank, recordTime);
      list.append(item);
    });
    const hasRecords = view.times.length > 0;
    list.hidden = !hasRecords;
    empty.hidden = hasRecords;
  }
```

Inside `initUI`, add the record element lookups after the existing `shell` lookup:

```javascript
    const recordElements = {
      panel: document.querySelector("#records-panel"),
      title: document.querySelector("#records-title"),
      list: document.querySelector("#records-list"),
      empty: document.querySelector("#records-empty")
    };
```

Replace the current local state declarations (`let difficulty = ...; let game;`) and clock construction with this complete block:

```javascript
    let difficulty = "beginner";
    let game;
    let elapsedSeconds = 0;
    let terminalRecords = [];
    let storage = null;
    try {
      storage = window.localStorage;
    } catch (error) {
      storage = null;
    }
    const recordStore = createRecordStore(storage);

    const clock = createClock({
      now: () => Date.now(),
      setIntervalFn: (fn, delay) => window.setInterval(fn, delay),
      clearIntervalFn: (id) => window.clearInterval(id),
      onTick: (seconds) => {
        elapsedSeconds = seconds;
        timer.textContent = formatTime(seconds);
      }
    });
```

At the end of the existing `render` function, immediately after setting `board.innerHTML`, add:

```javascript
      const terminal = game.status === "won" || game.status === "lost";
      renderRecordPanel(recordElements, difficulty, terminalRecords, terminal);
```

Replace `finishAction` with:

```javascript
    function finishAction() {
      if (game.status === "won" || game.status === "lost") {
        clock.stop();
        terminalRecords = resolveTerminalRecords(
          recordStore,
          difficulty,
          game.status,
          elapsedSeconds
        );
      }
      render();
    }
```

Replace `newGame` with:

```javascript
    function newGame(nextDifficulty = difficulty) {
      clock.reset();
      elapsedSeconds = 0;
      terminalRecords = [];
      difficulty = nextDifficulty;
      game = new MinefieldGame(PRESETS[difficulty]);
      render();
    }
```

Replace the export object with this complete final object:

```javascript
  global.Minesweeper = {
    PRESETS,
    RECORDS_STORAGE_KEY,
    MinefieldGame,
    normalizeRecords,
    addRecord,
    createRecordStore,
    formatTime,
    describeRecords,
    resolveTerminalRecords,
    renderRecordPanel,
    describeCell,
    createClock,
    initUI
  };
```

- [ ] **Step 5: Style the leaderboard in the existing neon theme**

Insert this CSS immediately after the existing `.status` rule and before `.board-viewport`:

```css
.records-panel {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(240px, 1.1fr);
  align-items: center;
  gap: 20px;
  width: min(620px, 100%);
  margin: 0 auto 10px;
  padding: 16px 20px;
  border: 1px solid var(--line);
  border-radius: 16px;
  text-align: left;
  background: linear-gradient(145deg, rgba(44, 41, 67, 0.9), rgba(26, 24, 43, 0.9));
  box-shadow: 0 16px 44px rgba(0, 0, 0, 0.24);
}

.records-panel[hidden] {
  display: none;
}

.records-eyebrow {
  margin: 0 0 4px;
  color: var(--violet);
  font-size: 9px;
  font-weight: 900;
  letter-spacing: 0.22em;
}

.records-heading h2 {
  margin: 0;
  font-size: 15px;
  letter-spacing: 0.02em;
}

.records-list {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.records-list li {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
  padding: 9px 10px;
  border: 1px solid rgba(128, 93, 255, 0.35);
  border-radius: 10px;
  background: rgba(16, 15, 28, 0.48);
}

.record-rank {
  color: var(--muted);
  font-size: 11px;
  font-weight: 800;
}

.record-time {
  color: var(--cyan);
  font: 800 14px/1 ui-monospace, SFMono-Regular, Menlo, monospace;
  text-shadow: 0 0 12px rgba(87, 231, 200, 0.32);
}

.records-empty {
  margin: 0;
  color: var(--muted);
  text-align: right;
  font-size: 13px;
}

[data-state="won"] .records-panel {
  border-color: rgba(87, 231, 200, 0.5);
}

[data-state="lost"] .records-panel {
  border-color: rgba(255, 93, 148, 0.38);
}
```

- [ ] **Step 6: Run the complete automated suites**

Run:

```bash
/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc game.js tests.js
```

Expected: `All 23 tests passed.`

Run:

```bash
/Applications/Google\ Chrome.app/Contents/MacOS/Google\ Chrome --headless=new --disable-gpu --no-sandbox --allow-file-access-from-files --dump-dom "file://$PWD/tests.html"
```

Expected: `<body data-test-status="passed">`, 21 green PASS rows, and `All 21 tests passed.`

- [ ] **Step 7: Perform a real Chrome terminal-state and persistence smoke test**

Open the application:

```bash
open -a "Google Chrome" index.html
```

In Chrome DevTools Console, run this deterministic win script from a fresh ready board:

```javascript
(() => {
  localStorage.removeItem(Minesweeper.RECORDS_STORAGE_KEY);
  Math.random = () => 0;
  document.querySelector('[data-difficulty="beginner"]').click();
  const probe = new Minesweeper.MinefieldGame(
    Minesweeper.PRESETS.beginner,
    { random: () => 0 }
  );
  probe.arm(0, 0);
  probe.cells.forEach((cell, index) => {
    if (cell.mine || document.querySelector('#game-shell').dataset.state === 'won') return;
    const { row, col } = probe.fromIndex(index);
    const target = document.querySelector(`[data-row="${row}"][data-col="${col}"]`);
    if (target && !target.classList.contains('revealed')) target.click();
  });
  console.assert(document.querySelector('#game-shell').dataset.state === 'won');
  console.assert(!document.querySelector('#records-panel').hidden);
  console.assert(document.querySelectorAll('#records-list li').length === 1);
  console.assert(document.querySelector('.record-time').textContent === '00:00');
  return localStorage.getItem(Minesweeper.RECORDS_STORAGE_KEY);
})()
```

Expected: the game is won, the panel title is `初级 · 成功前三记录`, one `00:00` record appears, and the returned JSON contains `"beginner":[0]`.

Then run this deterministic loss script:

```javascript
(() => {
  const before = localStorage.getItem(Minesweeper.RECORDS_STORAGE_KEY);
  document.querySelector('[data-difficulty="beginner"]').click();
  const probe = new Minesweeper.MinefieldGame(
    Minesweeper.PRESETS.beginner,
    { random: () => 0 }
  );
  probe.arm(0, 0);
  document.querySelector('[data-row="0"][data-col="0"]').click();
  const mineIndex = probe.cells.findIndex((cell) => cell.mine);
  const mine = probe.fromIndex(mineIndex);
  document.querySelector(`[data-row="${mine.row}"][data-col="${mine.col}"]`).click();
  console.assert(document.querySelector('#game-shell').dataset.state === 'lost');
  console.assert(!document.querySelector('#records-panel').hidden);
  console.assert(document.querySelector('.record-time').textContent === '00:00');
  console.assert(localStorage.getItem(Minesweeper.RECORDS_STORAGE_KEY) === before);
  return document.querySelector('#records-panel').textContent;
})()
```

Expected: the loss panel still shows the prior `00:00`, and persisted JSON is unchanged.

Reload the page, then run:

```javascript
console.assert(
  JSON.stringify(Minesweeper.createRecordStore(localStorage).get("beginner")) === "[0]"
);
document.querySelector('[data-difficulty="intermediate"]').click();
console.assert(document.querySelector('#records-panel').hidden);
```

Expected: the beginner record survives reload, and a new intermediate round hides the panel.

Visually confirm the leaderboard uses a deep card, violet border, cyan monospaced times, and does not overlap beginner, intermediate, or expert boards.

- [ ] **Step 8: Commit the terminal leaderboard**

```bash
git add index.html styles.css game.js tests.js
git commit -m "feat: show top minesweeper success times"
```

- [ ] **Step 9: Refresh and verify the distributable folder and ZIP**

From the repository worktree, run:

```bash
cp index.html styles.css game.js /Users/zhuhanming/霓虹扫雷-分享版/
```

From `/Users/zhuhanming`, run:

```bash
zip -FS 霓虹扫雷-分享版.zip \
  霓虹扫雷-分享版/index.html \
  霓虹扫雷-分享版/styles.css \
  霓虹扫雷-分享版/game.js
unzip -t 霓虹扫雷-分享版.zip
```

Expected: the archive contains only `霓虹扫雷-分享版/index.html`, `霓虹扫雷-分享版/styles.css`, and `霓虹扫雷-分享版/game.js`; `unzip` reports `No errors detected`.

Compare the distributable files to the committed production files:

```bash
cmp /Users/zhuhanming/minesweeper/.worktrees/minesweeper-game/index.html /Users/zhuhanming/霓虹扫雷-分享版/index.html
cmp /Users/zhuhanming/minesweeper/.worktrees/minesweeper-game/styles.css /Users/zhuhanming/霓虹扫雷-分享版/styles.css
cmp /Users/zhuhanming/minesweeper/.worktrees/minesweeper-game/game.js /Users/zhuhanming/霓虹扫雷-分享版/game.js
```

Expected: all three `cmp` commands exit 0 with no output.

- [ ] **Step 10: Confirm the finished branch state**

Run:

```bash
git status --short --branch
git log --oneline --decorate -5
```

Expected: `feat/minesweeper-game` is clean and the two newest feature commits are the record store followed by the terminal leaderboard.
