# Local Minesweeper Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a zero-dependency desktop browser Minesweeper with three classic difficulty presets, first-click safety, full mouse interactions, and a neon arcade presentation.

**Architecture:** A single `MinefieldGame` state engine owns board generation and rules, while a guarded DOM controller in the same JavaScript file renders that state and handles browser events. Pure helpers and dependency-injected mine placement keep the engine deterministic under both JavaScriptCore command-line tests and the local browser test page.

**Tech Stack:** HTML5, CSS3, browser-native JavaScript, macOS JavaScriptCore (`jsc`) for automated tests, no packages or network dependencies.

## Global Constraints

- The production application consists of `index.html`, `styles.css`, and `game.js`.
- The application must run by double-clicking `index.html`; no server, installation, build, or network access is allowed.
- Difficulty presets are exactly beginner 9 × 9 with 10 mines, intermediate 16 × 16 with 40 mines, and expert 30 × 16 with 99 mines.
- Desktop mouse interactions only: left-click reveals, right-click toggles a flag, and clicking a revealed number performs chord reveal when flag counts match.
- The first revealed cell is always safe.
- The visual direction is the approved C “neon arcade” design: deep blue-purple surfaces, purple highlight, cyan information, and pink result accents.
- Flood reveal uses a queue, terminal games reject further board input, and every new game clears the prior timer.

## File Map

- Create `game.js`: presets, `MinefieldGame`, presentation helpers, and guarded DOM controller.
- Create `index.html`: semantic game shell and stable DOM hooks consumed by the controller.
- Create `styles.css`: neon arcade theme, difficulty-aware board sizing, cell states, and one-shot result animation.
- Create `tests.js`: framework-free assertions shared by JavaScriptCore and the browser test page.
- Create `tests.html`: local visual test runner that loads `game.js` and `tests.js`.

---

### Task 1: Deterministic Board Engine

**Files:**
- Create: `game.js`
- Create: `tests.js`
- Create: `tests.html`

**Interfaces:**
- Consumes: no application code.
- Produces: `Minesweeper.PRESETS`, `Minesweeper.MinefieldGame`, `MinefieldGame#arm(row, col)`, `MinefieldGame#getCell(row, col)`, `MinefieldGame#neighbors(row, col)`, and the public state properties `cells`, `status`, `armed`, `flagCount`, and `revealedSafeCount`.

- [ ] **Step 1: Write the failing board tests**

Create `tests.js` with the complete harness and the first three tests:

```javascript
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
```

Create `tests.html`:

```html
<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>扫雷测试</title>
  <style>
    body { margin: 40px auto; max-width: 820px; padding: 0 24px; font: 16px/1.6 system-ui; background: #171622; color: #f5f3ff; }
    li { margin: 8px 0; padding: 8px 12px; border-radius: 8px; list-style: none; }
    .pass { background: #163f38; color: #74f0d1; }
    .fail { background: #4d1f35; color: #ff8eb3; }
  </style>
</head>
<body>
  <h1>扫雷自动测试</h1>
  <ul id="results"></ul>
  <script src="game.js"></script>
  <script src="tests.js"></script>
</body>
</html>
```

- [ ] **Step 2: Run the tests and verify the missing engine fails**

Run:

```bash
/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc game.js tests.js
```

Expected: FAIL because `game.js` does not exist and `global.Minesweeper` is undefined.

- [ ] **Step 3: Implement board creation, mine placement, and adjacency**

Create `game.js`:

```javascript
(function defineMinesweeper(global) {
  "use strict";

  const PRESETS = Object.freeze({
    beginner: Object.freeze({ rows: 9, cols: 9, mines: 10 }),
    intermediate: Object.freeze({ rows: 16, cols: 16, mines: 40 }),
    expert: Object.freeze({ rows: 16, cols: 30, mines: 99 })
  });

  function createCell() {
    return {
      mine: false,
      adjacent: 0,
      revealed: false,
      flagged: false,
      exploded: false
    };
  }

  class MinefieldGame {
    constructor(config, options = {}) {
      const { rows, cols, mines } = config;
      if (![rows, cols, mines].every(Number.isInteger)) throw new TypeError("Board values must be integers");
      if (rows < 1 || cols < 1 || mines < 1 || mines >= rows * cols) throw new RangeError("Invalid board configuration");
      this.config = Object.freeze({ rows, cols, mines });
      this.random = options.random || Math.random;
      this.fixedMines = options.fixedMines || null;
      this.reset();
    }

    reset() {
      this.cells = Array.from({ length: this.config.rows * this.config.cols }, createCell);
      this.status = "ready";
      this.armed = false;
      this.flagCount = 0;
      this.revealedSafeCount = 0;
    }

    inBounds(row, col) {
      return Number.isInteger(row) && Number.isInteger(col)
        && row >= 0 && row < this.config.rows
        && col >= 0 && col < this.config.cols;
    }

    toIndex(row, col) {
      return row * this.config.cols + col;
    }

    fromIndex(index) {
      return { row: Math.floor(index / this.config.cols), col: index % this.config.cols };
    }

    getCell(row, col) {
      return this.inBounds(row, col) ? this.cells[this.toIndex(row, col)] : null;
    }

    neighbors(row, col) {
      const indexes = [];
      for (let rowOffset = -1; rowOffset <= 1; rowOffset += 1) {
        for (let colOffset = -1; colOffset <= 1; colOffset += 1) {
          if (rowOffset === 0 && colOffset === 0) continue;
          const nextRow = row + rowOffset;
          const nextCol = col + colOffset;
          if (this.inBounds(nextRow, nextCol)) indexes.push(this.toIndex(nextRow, nextCol));
        }
      }
      return indexes;
    }

    arm(safeRow, safeCol) {
      if (this.armed) return;
      if (!this.inBounds(safeRow, safeCol)) throw new RangeError("Safe cell is outside the board");
      const safeIndex = this.toIndex(safeRow, safeCol);
      const total = this.cells.length;
      let mineIndexes;

      if (this.fixedMines) {
        mineIndexes = [...new Set(this.fixedMines)];
        const valid = mineIndexes.length === this.config.mines
          && mineIndexes.every((index) => Number.isInteger(index) && index >= 0 && index < total)
          && !mineIndexes.includes(safeIndex);
        if (!valid) throw new RangeError("Fixed mines must be unique, in bounds, and exclude the safe cell");
      } else {
        const candidates = Array.from({ length: total }, (_, index) => index)
          .filter((index) => index !== safeIndex);
        for (let index = candidates.length - 1; index > 0; index -= 1) {
          const swapIndex = Math.floor(this.random() * (index + 1));
          [candidates[index], candidates[swapIndex]] = [candidates[swapIndex], candidates[index]];
        }
        mineIndexes = candidates.slice(0, this.config.mines);
      }

      mineIndexes.forEach((index) => { this.cells[index].mine = true; });
      this.cells.forEach((cell, index) => {
        if (cell.mine) return;
        const { row, col } = this.fromIndex(index);
        cell.adjacent = this.neighbors(row, col)
          .filter((neighborIndex) => this.cells[neighborIndex].mine).length;
      });
      this.armed = true;
      this.status = "playing";
    }
  }

  global.Minesweeper = { PRESETS, MinefieldGame };
})(globalThis);
```

- [ ] **Step 4: Run the board tests and verify they pass**

Run:

```bash
/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc game.js tests.js
```

Expected: `All 3 tests passed.`

- [ ] **Step 5: Commit the deterministic engine**

```bash
git add game.js tests.js tests.html
git commit -m "feat: add deterministic minefield engine"
```

---

### Task 2: Reveal, Flag, Chord, and Terminal Rules

**Files:**
- Modify: `game.js`
- Modify: `tests.js`

**Interfaces:**
- Consumes: Task 1 `MinefieldGame` board state and coordinate helpers.
- Produces: `MinefieldGame#toggleFlag(row, col): boolean`, `MinefieldGame#reveal(row, col): boolean`, `MinefieldGame#chord(row, col): boolean`, and `MinefieldGame#remainingMines: number`.

- [ ] **Step 1: Add failing tests for every gameplay transition**

Insert these tests in `tests.js` immediately before `function report()`:

```javascript
  test("toggles flags without exceeding the mine count", () => {
    const game = new api.MinefieldGame({ rows: 2, cols: 2, mines: 1 }, { fixedMines: [0] });
    game.arm(1, 1);
    assert(game.toggleFlag(0, 1), "first flag should be placed");
    equal(game.remainingMines, 0, "remaining mine count");
    assert(!game.toggleFlag(1, 0), "second flag should be rejected at the limit");
    assert(game.toggleFlag(0, 1), "existing flag should be removable");
    assert(game.toggleFlag(1, 0), "a new flag should be allowed after removal");
  });

  test("reveals a zero region with a queue and completes a win", () => {
    const game = new api.MinefieldGame({ rows: 3, cols: 3, mines: 1 }, { fixedMines: [0] });
    game.reveal(2, 2);
    equal(game.status, "won", "game status");
    equal(game.revealedSafeCount, 8, "revealed safe cells");
    assert(game.getCell(0, 0).flagged, "remaining mine should be auto-flagged");
  });

  test("chords a revealed number only when surrounding flags match", () => {
    const game = new api.MinefieldGame({ rows: 3, cols: 3, mines: 1 }, { fixedMines: [0] });
    game.arm(2, 2);
    game.reveal(1, 1);
    assert(!game.reveal(1, 1), "chord without a matching flag should not change state");
    game.toggleFlag(0, 0);
    assert(game.reveal(1, 1), "matching flag should trigger chord reveal");
    equal(game.status, "won", "chord should complete the board");
  });

  test("revealing a mine loses and locks the board", () => {
    const game = new api.MinefieldGame({ rows: 2, cols: 2, mines: 1 }, { fixedMines: [0] });
    game.arm(1, 1);
    assert(game.reveal(0, 0), "mine reveal should change state");
    equal(game.status, "lost", "game status");
    assert(game.getCell(0, 0).exploded, "clicked mine should be marked exploded");
    assert(!game.toggleFlag(0, 1), "terminal board must reject flags");
  });

  test("revealing every safe cell wins", () => {
    const game = new api.MinefieldGame({ rows: 1, cols: 2, mines: 1 }, { fixedMines: [0] });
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
    const game = new api.MinefieldGame({ rows: 2, cols: 2, mines: 1 }, { fixedMines: [0] });
    game.arm(1, 1);
    game.toggleFlag(0, 0);
    game.reset();
    equal(game.status, "ready", "reset status");
    equal(game.flagCount, 0, "reset flags");
    equal(game.revealedSafeCount, 0, "reset revealed count");
    assert(!game.armed, "reset board should not be armed");
    assert(game.cells.every((cell) => !cell.mine && !cell.flagged && !cell.revealed), "reset cells should be clean");
  });
```

- [ ] **Step 2: Run the expanded suite and verify the rule methods are missing**

Run:

```bash
/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc game.js tests.js
```

Expected: six FAIL lines mentioning missing `toggleFlag` or `reveal` behavior; the reset test passes against Task 1.

- [ ] **Step 3: Implement the state transitions**

Add this getter and these methods inside `MinefieldGame`, after `arm`:

```javascript
    get remainingMines() {
      return this.config.mines - this.flagCount;
    }

    toggleFlag(row, col) {
      if (this.status === "won" || this.status === "lost") return false;
      const cell = this.getCell(row, col);
      if (!cell || cell.revealed) return false;
      if (cell.flagged) {
        cell.flagged = false;
        this.flagCount -= 1;
        return true;
      }
      if (this.flagCount >= this.config.mines) return false;
      cell.flagged = true;
      this.flagCount += 1;
      return true;
    }

    reveal(row, col) {
      if (!this.inBounds(row, col) || this.status === "won" || this.status === "lost") return false;
      const cell = this.getCell(row, col);
      if (cell.flagged) return false;
      if (!this.armed) this.arm(row, col);
      if (cell.revealed) return this.chord(row, col);
      if (cell.mine) {
        this.loseAt(this.toIndex(row, col));
        return true;
      }
      this.revealSafeArea(this.toIndex(row, col));
      this.checkWin();
      return true;
    }

    revealSafeArea(startIndex) {
      const queue = [startIndex];
      const queued = new Set(queue);
      while (queue.length > 0) {
        const index = queue.shift();
        const cell = this.cells[index];
        if (cell.revealed || cell.flagged || cell.mine) continue;
        cell.revealed = true;
        this.revealedSafeCount += 1;
        if (cell.adjacent !== 0) continue;
        const { row, col } = this.fromIndex(index);
        this.neighbors(row, col).forEach((neighborIndex) => {
          const neighbor = this.cells[neighborIndex];
          if (!queued.has(neighborIndex) && !neighbor.revealed && !neighbor.flagged && !neighbor.mine) {
            queued.add(neighborIndex);
            queue.push(neighborIndex);
          }
        });
      }
    }

    chord(row, col) {
      const cell = this.getCell(row, col);
      if (!cell || !cell.revealed || cell.adjacent === 0 || this.status !== "playing") return false;
      const neighborIndexes = this.neighbors(row, col);
      const surroundingFlags = neighborIndexes.filter((index) => this.cells[index].flagged).length;
      if (surroundingFlags !== cell.adjacent) return false;
      const targets = neighborIndexes.filter((index) => {
        const neighbor = this.cells[index];
        return !neighbor.flagged && !neighbor.revealed;
      });
      const mineIndex = targets.find((index) => this.cells[index].mine);
      if (mineIndex !== undefined) {
        this.loseAt(mineIndex);
        return true;
      }
      targets.forEach((index) => this.revealSafeArea(index));
      this.checkWin();
      return targets.length > 0;
    }

    loseAt(index) {
      this.status = "lost";
      this.cells[index].exploded = true;
      this.cells.forEach((cell) => {
        if (cell.mine) cell.revealed = true;
      });
    }

    checkWin() {
      if (this.revealedSafeCount !== this.cells.length - this.config.mines) return false;
      this.status = "won";
      this.cells.forEach((cell) => {
        if (cell.mine) cell.flagged = true;
      });
      this.flagCount = this.config.mines;
      return true;
    }
```

- [ ] **Step 4: Run all engine tests**

Run:

```bash
/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc game.js tests.js
```

Expected: `All 10 tests passed.`

- [ ] **Step 5: Commit the complete rules engine**

```bash
git add game.js tests.js
git commit -m "feat: add minesweeper reveal and flag rules"
```

---

### Task 3: Local HTML Shell and DOM Controller

**Files:**
- Create: `index.html`
- Modify: `game.js`
- Modify: `tests.js`

**Interfaces:**
- Consumes: Task 2 engine methods and public cell state.
- Produces: `Minesweeper.formatTime(seconds): string`, `Minesweeper.describeCell(cell, status): { text, classes, label }`, `Minesweeper.createClock(dependencies): clock`, and `Minesweeper.initUI(): void`; DOM hooks `#board`, `#mine-count`, `#timer`, `#restart`, `#status-text`, and `[data-difficulty]`.

- [ ] **Step 1: Add failing tests for presentation helpers**

Insert these tests before `function report()` in `tests.js`:

```javascript
  test("formats elapsed seconds as MM:SS", () => {
    equal(api.formatTime(0), "00:00", "zero seconds");
    equal(api.formatTime(61), "01:01", "one minute and one second");
    equal(api.formatTime(3600), "60:00", "sixty minutes");
  });

  test("describes hidden, numbered, exploded, and wrong-flag cells", () => {
    equal(api.describeCell({ revealed: false, flagged: false, mine: false, exploded: false, adjacent: 0 }, "playing").label, "未翻开", "hidden label");
    equal(api.describeCell({ revealed: true, flagged: false, mine: false, exploded: false, adjacent: 3 }, "playing").text, "3", "number text");
    assert(api.describeCell({ revealed: true, flagged: false, mine: true, exploded: true, adjacent: 0 }, "lost").classes.includes("exploded"), "exploded class");
    assert(api.describeCell({ revealed: false, flagged: true, mine: false, exploded: false, adjacent: 0 }, "lost").classes.includes("wrong-flag"), "wrong flag class");
  });

  test("starts, stops, and resets one injected timer", () => {
    let now = 1000;
    let scheduledTick;
    const cleared = [];
    const ticks = [];
    const clock = api.createClock({
      now: () => now,
      setIntervalFn: (fn) => { scheduledTick = fn; return 7; },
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
```

- [ ] **Step 2: Run the tests and verify the helper exports are absent**

Run:

```bash
/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc game.js tests.js
```

Expected: three FAIL lines reporting that the presentation and clock helpers are not functions.

- [ ] **Step 3: Create the semantic local page**

Create `index.html`:

```html
<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="dark">
  <title>霓虹扫雷</title>
  <link rel="stylesheet" href="styles.css">
</head>
<body>
  <main class="game-shell" id="game-shell">
    <header class="hero">
      <p class="eyebrow">NEON MINEFIELD</p>
      <h1>霓虹扫雷</h1>
      <p class="subtitle">判断数字，标记危险，清空整片雷区。</p>
    </header>

    <nav class="difficulty-picker" aria-label="选择难度">
      <button type="button" data-difficulty="beginner">初级 <small>9×9 · 10雷</small></button>
      <button type="button" data-difficulty="intermediate">中级 <small>16×16 · 40雷</small></button>
      <button type="button" data-difficulty="expert">高级 <small>30×16 · 99雷</small></button>
    </nav>

    <section class="console" aria-label="游戏状态">
      <div class="counter"><span>剩余地雷</span><strong id="mine-count">10</strong></div>
      <button class="restart" id="restart" type="button" aria-label="重新开始">😎</button>
      <div class="counter"><span>用时</span><strong id="timer">00:00</strong></div>
    </section>

    <p class="status" id="status-text" aria-live="polite">点击任意格开始</p>
    <div class="board-viewport">
      <div class="board" id="board" role="grid" aria-label="扫雷棋盘"></div>
    </div>
    <p class="help"><span>左键：翻开</span><span>右键：插旗</span><span>数字格：快速展开</span></p>
  </main>
  <script src="game.js"></script>
</body>
</html>
```

- [ ] **Step 4: Implement presentation helpers and the guarded controller**

Add these functions after the class in `game.js`, then replace the export statement with the final export and browser guard shown here:

```javascript
  function formatTime(seconds) {
    const safeSeconds = Math.max(0, Math.floor(Number(seconds) || 0));
    const minutes = Math.floor(safeSeconds / 60);
    const remainder = safeSeconds % 60;
    return `${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`;
  }

  function describeCell(cell, status) {
    if (status === "lost" && cell.flagged && !cell.mine) {
      return { text: "×", classes: ["revealed", "wrong-flag"], label: "错误旗帜" };
    }
    if (cell.flagged) return { text: "⚑", classes: ["flagged"], label: "已插旗" };
    if (!cell.revealed) return { text: "", classes: ["hidden"], label: "未翻开" };
    if (cell.mine) {
      return {
        text: "✹",
        classes: ["revealed", "mine", ...(cell.exploded ? ["exploded"] : [])],
        label: cell.exploded ? "引爆的地雷" : "地雷"
      };
    }
    return {
      text: cell.adjacent === 0 ? "" : String(cell.adjacent),
      classes: ["revealed", `number-${cell.adjacent}`],
      label: cell.adjacent === 0 ? "空白" : `周围有 ${cell.adjacent} 颗地雷`
    };
  }

  function createClock({ now, setIntervalFn, clearIntervalFn, onTick }) {
    let timerId = null;
    let startedAt = 0;

    function stop() {
      if (timerId !== null) {
        onTick(Math.floor((now() - startedAt) / 1000));
        clearIntervalFn(timerId);
      }
      timerId = null;
    }

    return {
      start() {
        stop();
        startedAt = now();
        timerId = setIntervalFn(() => onTick(Math.floor((now() - startedAt) / 1000)), 250);
      },
      stop,
      reset() {
        stop();
        startedAt = 0;
        onTick(0);
      },
      get running() {
        return timerId !== null;
      }
    };
  }

  function initUI() {
    const board = document.querySelector("#board");
    if (!board) return;
    const mineCount = document.querySelector("#mine-count");
    const timer = document.querySelector("#timer");
    const restart = document.querySelector("#restart");
    const statusText = document.querySelector("#status-text");
    const shell = document.querySelector("#game-shell");
    const difficultyButtons = [...document.querySelectorAll("[data-difficulty]")];
    let difficulty = "beginner";
    let game;
    const clock = createClock({
      now: () => Date.now(),
      setIntervalFn: (fn, delay) => window.setInterval(fn, delay),
      clearIntervalFn: (id) => window.clearInterval(id),
      onTick: (seconds) => { timer.textContent = formatTime(seconds); }
    });

    function statusCopy() {
      if (game.status === "won") return "雷区已清空，漂亮！";
      if (game.status === "lost") return "触雷了，再来一局。";
      if (game.status === "playing") return "保持冷静，继续排查。";
      return "点击任意格开始";
    }

    function render() {
      mineCount.textContent = String(game.remainingMines).padStart(2, "0");
      statusText.textContent = statusCopy();
      restart.textContent = game.status === "won" ? "🤩" : game.status === "lost" ? "😵" : "😎";
      shell.dataset.state = game.status;
      board.style.setProperty("--columns", game.config.cols);
      board.dataset.difficulty = difficulty;
      difficultyButtons.forEach((button) => {
        const active = button.dataset.difficulty === difficulty;
        button.classList.toggle("active", active);
        button.setAttribute("aria-pressed", String(active));
      });
      board.innerHTML = game.cells.map((cell, index) => {
        const { row, col } = game.fromIndex(index);
        const view = describeCell(cell, game.status);
        return `<button type="button" class="cell ${view.classes.join(" ")}" data-cell data-row="${row}" data-col="${col}" role="gridcell" aria-label="第 ${row + 1} 行第 ${col + 1} 列，${view.label}">${view.text}</button>`;
      }).join("");
    }

    function finishAction() {
      if (game.status === "won" || game.status === "lost") {
        clock.stop();
      }
      render();
    }

    function newGame(nextDifficulty = difficulty) {
      clock.reset();
      difficulty = nextDifficulty;
      game = new MinefieldGame(PRESETS[difficulty]);
      render();
    }

    board.addEventListener("click", (event) => {
      const target = event.target.closest("[data-cell]");
      if (!target || !board.contains(target)) return;
      const row = Number(target.dataset.row);
      const col = Number(target.dataset.col);
      const wasReady = game.status === "ready";
      const changed = game.reveal(row, col);
      if (changed && wasReady && game.status !== "ready") clock.start();
      if (changed) finishAction();
    });

    board.addEventListener("contextmenu", (event) => {
      const target = event.target.closest("[data-cell]");
      if (!target || !board.contains(target)) return;
      event.preventDefault();
      const row = Number(target.dataset.row);
      const col = Number(target.dataset.col);
      if (game.toggleFlag(row, col)) render();
    });

    restart.addEventListener("click", () => newGame());
    difficultyButtons.forEach((button) => {
      button.addEventListener("click", () => newGame(button.dataset.difficulty));
    });
    newGame();
  }

  global.Minesweeper = { PRESETS, MinefieldGame, formatTime, describeCell, createClock, initUI };

  if (typeof document !== "undefined") {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", initUI);
    else initUI();
  }
```

- [ ] **Step 5: Run the engine and presentation tests**

Run:

```bash
/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc game.js tests.js
```

Expected: `All 13 tests passed.`

- [ ] **Step 6: Open the unstyled application for an interaction smoke check**

Run:

```bash
open index.html
```

Expected: the local page opens; difficulty buttons create 81, 256, and 480 cells; left-click starts the timer; right-click places a flag without opening the browser menu; restart resets the board and timer.

- [ ] **Step 7: Commit the working local interface**

```bash
git add index.html game.js tests.js
git commit -m "feat: connect minesweeper browser interface"
```

---

### Task 4: Neon Arcade Theme and Offline Verification

**Files:**
- Create: `styles.css`
- Modify: `tests.js`

**Interfaces:**
- Consumes: Task 3 HTML class names, data attributes, and cell presentation classes.
- Produces: a complete neon arcade desktop layout with difficulty-specific cell sizing and visible ready, won, lost, mine, exploded, flag, and wrong-flag states.

- [ ] **Step 1: Add failing offline asset and style-contract tests**

Insert these tests before `function report()` in `tests.js`:

```javascript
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

    test("defines every neon game-state selector", () => {
      const css = readFile("styles.css");
      [".cell.hidden", ".cell.revealed", ".cell.flagged", ".cell.mine", ".cell.exploded", ".cell.wrong-flag", '[data-state="won"]', '[data-state="lost"]'].forEach((selector) => {
        assert(css.includes(selector), `missing selector ${selector}`);
      });
      ["--violet", "--cyan", "--pink", "--columns"].forEach((token) => {
        assert(css.includes(token), `missing visual token ${token}`);
      });
    });
  }
```

- [ ] **Step 2: Run the suite and verify the absent stylesheet fails**

Run:

```bash
/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc game.js tests.js
```

Expected: FAIL because `styles.css` cannot be read.

- [ ] **Step 3: Implement the complete neon arcade stylesheet**

Create `styles.css`:

```css
* { box-sizing: border-box; }

:root {
  color-scheme: dark;
  --ink: #f8f6ff;
  --muted: #aaa6c8;
  --deep: #100f1c;
  --panel: #211f34;
  --panel-2: #2c2943;
  --line: #514b72;
  --violet: #805dff;
  --cyan: #57e7c8;
  --pink: #ff5d94;
  --yellow: #f8d65c;
  font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
}

body {
  margin: 0;
  min-width: 760px;
  min-height: 100vh;
  color: var(--ink);
  background:
    radial-gradient(circle at 15% 10%, rgba(128, 93, 255, .22), transparent 33rem),
    radial-gradient(circle at 90% 80%, rgba(87, 231, 200, .12), transparent 28rem),
    var(--deep);
}

button { font: inherit; }

.game-shell {
  width: min(1120px, calc(100% - 48px));
  margin: 0 auto;
  padding: 42px 0 34px;
  text-align: center;
}

.hero .eyebrow {
  margin: 0 0 8px;
  color: var(--cyan);
  font-size: 12px;
  font-weight: 900;
  letter-spacing: .28em;
}

.hero h1 {
  margin: 0;
  font-size: clamp(38px, 5vw, 64px);
  line-height: 1;
  letter-spacing: -.05em;
  text-shadow: 0 0 28px rgba(128, 93, 255, .45);
}

.subtitle { margin: 12px 0 24px; color: var(--muted); }

.difficulty-picker {
  display: inline-flex;
  gap: 8px;
  padding: 6px;
  border: 1px solid var(--line);
  border-radius: 16px;
  background: rgba(33, 31, 52, .86);
  box-shadow: 0 18px 50px rgba(0, 0, 0, .2);
}

.difficulty-picker button {
  border: 0;
  border-radius: 11px;
  padding: 10px 18px;
  color: var(--muted);
  background: transparent;
  cursor: pointer;
}

.difficulty-picker button:hover { color: var(--ink); background: rgba(255, 255, 255, .06); }
.difficulty-picker button.active { color: #fff; background: var(--violet); box-shadow: 0 0 24px rgba(128, 93, 255, .42); }
.difficulty-picker small { display: block; margin-top: 3px; font-size: 10px; opacity: .72; }

.console {
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  align-items: center;
  gap: 24px;
  width: min(520px, 100%);
  margin: 24px auto 0;
  padding: 14px 20px;
  border: 1px solid var(--line);
  border-radius: 18px;
  background: linear-gradient(145deg, rgba(44, 41, 67, .94), rgba(26, 24, 43, .94));
}

.counter span { display: block; margin-bottom: 2px; color: var(--muted); font-size: 10px; letter-spacing: .15em; }
.counter strong { color: var(--cyan); font: 800 22px/1 ui-monospace, SFMono-Regular, Menlo, monospace; text-shadow: 0 0 14px rgba(87, 231, 200, .45); }

.restart {
  width: 48px;
  height: 48px;
  border: 1px solid #9d85ff;
  border-radius: 12px;
  background: var(--violet);
  box-shadow: 0 0 22px rgba(128, 93, 255, .42);
  cursor: pointer;
  font-size: 23px;
}

.restart:hover { transform: translateY(-1px); filter: brightness(1.08); }
.restart:active { transform: translateY(1px); }

.status { min-height: 24px; margin: 18px 0 10px; color: var(--yellow); font-weight: 750; }

.board-viewport {
  max-width: 100%;
  overflow-x: auto;
  padding: 12px 12px 20px;
}

.board {
  --cell-size: 38px;
  display: grid;
  grid-template-columns: repeat(var(--columns), var(--cell-size));
  gap: 4px;
  width: max-content;
  margin: 0 auto;
  padding: 12px;
  border: 1px solid var(--line);
  border-radius: 18px;
  background: rgba(29, 27, 47, .94);
  box-shadow: 0 24px 70px rgba(0, 0, 0, .36), 0 0 45px rgba(128, 93, 255, .13);
}

.board[data-difficulty="intermediate"] { --cell-size: 31px; }
.board[data-difficulty="expert"] { --cell-size: 27px; }

.cell {
  width: var(--cell-size);
  height: var(--cell-size);
  display: grid;
  place-items: center;
  border: 1px solid transparent;
  border-radius: 6px;
  padding: 0;
  font-size: calc(var(--cell-size) * .52);
  font-weight: 900;
  line-height: 1;
  user-select: none;
}

.cell.hidden {
  border-color: #514c70;
  color: var(--yellow);
  background: linear-gradient(145deg, #3b3757, #302d49);
  box-shadow: inset 0 -3px rgba(10, 9, 19, .2), 0 2px 5px rgba(0, 0, 0, .22);
  cursor: pointer;
}

.cell.hidden:hover { border-color: var(--violet); background: #454061; transform: translateY(-1px); }
.cell.hidden:active { transform: translateY(1px); box-shadow: inset 0 2px rgba(10, 9, 19, .28); }

.cell.revealed { border-color: #37334e; color: #c7c3de; background: #211f32; }
.cell.flagged { border-color: rgba(248, 214, 92, .5); color: var(--yellow); background: #3b3650; text-shadow: 0 0 12px rgba(248, 214, 92, .52); }
.cell.mine { color: var(--pink); background: #372238; text-shadow: 0 0 12px rgba(255, 93, 148, .72); }
.cell.exploded { border-color: #ff91b5; color: #fff; background: var(--pink); animation: pulse-once .48s ease-out; }
.cell.wrong-flag { color: #fff; background: #6d2943; }
.cell.number-1 { color: #68a8ff; }
.cell.number-2 { color: var(--cyan); }
.cell.number-3 { color: var(--pink); }
.cell.number-4 { color: #b28cff; }
.cell.number-5 { color: #ff9468; }
.cell.number-6 { color: #57dce7; }
.cell.number-7 { color: #f5f3ff; }
.cell.number-8 { color: #a9a5bd; }

[data-state="won"] .status { color: var(--cyan); }
[data-state="won"] .board { box-shadow: 0 24px 70px rgba(0, 0, 0, .34), 0 0 48px rgba(87, 231, 200, .28); animation: win-once .6s ease-out; }
[data-state="lost"] .status { color: var(--pink); }
[data-state="lost"] .board { box-shadow: 0 24px 70px rgba(0, 0, 0, .34), 0 0 48px rgba(255, 93, 148, .22); }

.help { display: flex; justify-content: center; gap: 22px; margin: 4px 0 0; color: var(--muted); font-size: 12px; }
.help span::before { content: "◆"; margin-right: 7px; color: var(--violet); font-size: 8px; }

@keyframes pulse-once {
  0% { transform: scale(.75); box-shadow: 0 0 0 0 rgba(255, 93, 148, .7); }
  100% { transform: scale(1); box-shadow: 0 0 0 18px rgba(255, 93, 148, 0); }
}

@keyframes win-once {
  0% { transform: scale(.985); }
  60% { transform: scale(1.008); }
  100% { transform: scale(1); }
}

@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { animation-duration: .01ms !important; transition-duration: .01ms !important; }
}
```

- [ ] **Step 4: Run the full automated suite**

Run:

```bash
/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc game.js tests.js
```

Expected: `All 15 tests passed.`

- [ ] **Step 5: Verify the browser test page**

Run:

```bash
open tests.html
```

Expected: thirteen green PASS rows, a final green `All 13 tests passed.` row, and `document.body.dataset.testStatus` equal to `passed`.

- [ ] **Step 6: Perform the three-difficulty visual and interaction smoke test**

Run:

```bash
open index.html
```

Expected checks:

1. Beginner, intermediate, and expert render 9 × 9, 16 × 16, and 30 × 16 grids without squashed cells.
2. The first left-click never reveals a mine and starts the clock from `00:00`.
3. Right-click toggles a flag and never opens the browser context menu.
4. A revealed number chords only when the surrounding flag count matches.
5. Restart and difficulty changes clear the timer, board state, result state, and old animation.
6. Winning shows cyan feedback and auto-flags remaining mines; losing shows the exploded mine, all mines, and wrong flags in pink/red.

- [ ] **Step 7: Confirm repository state and commit the finished application**

Run:

```bash
git status --short
git add styles.css tests.js
git commit -m "feat: finish neon arcade minesweeper"
git status --short
```

Expected: the first status lists only `styles.css` and `tests.js`; the final status is empty.
