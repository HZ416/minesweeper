# Minesweeper Dice, Persistent Leaderboard, and Revival Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a 2–6-cell decision die, an always-visible current-difficulty leaderboard, and 20-operation rollback revivals for intermediate and expert Minesweeper.

**Architecture:** Extend `MinefieldGame` with bounded pre-operation snapshots and a two-phase `revive-pending` mine state, keeping mine layout, elapsed time, and consumed lives outside rollback. Add a small pure candidate-picker model for the die, then let the existing guarded DOM controller render both systems beside the board while reusing the current local leaderboard store. Keep the three-file offline application and the zero-dependency browser test harness.

**Tech Stack:** HTML5, CSS3, browser-native JavaScript, `localStorage`, macOS JavaScriptCore (`jsc`), local Google Chrome, no packages or network dependencies.

## Global Constraints

- The production application remains exactly `index.html`, `styles.css`, and `game.js`.
- Beginner has 0 revivals, intermediate has 1, and expert has 2.
- A revival requires 20 rollbackable operations including the mine-triggering operation and restores exactly 20 operations.
- Reveal, flag, unflag, and an effective chord each count once; flood expansion counts once; invalid input and die interactions do not count.
- Intermediate retains at most 20 snapshots and expert at most 40; older snapshots are discarded.
- Rollback restores revealed/flagged/exploded cell state and counters, but never restores mine layout, elapsed time, or consumed revival chances.
- The die accepts 2–6 unique hidden, unflagged cells, selects one uniformly, and never reveals or flags it.
- The current difficulty leaderboard remains visible in ready, playing, revive-pending, won, and lost states.
- Only a final win writes a score; loss, revive-pending, and revival do not write scores.
- Existing records continue under `neon-minesweeper.records.v1` without migration or clearing.
- The application continues to work by double-clicking `index.html`, without a server, installation, build, package, or network access.
- The refreshed share folder and ZIP contain only `index.html`, `styles.css`, and `game.js`.

---

### Task 1: Bounded Operation History

**Files:**
- Modify: `game.js:4-305`
- Modify: `tests.js:16-149`

**Interfaces:**
- Consumes: Existing `MinefieldGame`, `PRESETS`, and `fixedMines` test injection.
- Produces: `Minesweeper.REVIVE_ROLLBACK_STEPS: 20`; preset `revives` values; `MinefieldGame.historyLimit: number`; `MinefieldGame.history: Snapshot[]`; internal `createSnapshot()`, `rememberSnapshot(snapshot)`, and `restoreSnapshot(snapshot)` methods.

- [ ] **Step 1: Add failing preset, history, and effective-operation tests**

Insert these tests after `defines the three classic presets` in `tests.js`:

```javascript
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
```

- [ ] **Step 2: Run the suite and verify RED**

Run:

```bash
/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc game.js tests.js
```

Expected: the four new tests fail because `REVIVE_ROLLBACK_STEPS`, preset revival counts, and history do not exist; the existing 23 tests retain their previous results.

- [ ] **Step 3: Add revival configuration and snapshot primitives**

Replace `PRESETS` and add the rollback constant at the top of `game.js`:

```javascript
  const REVIVE_ROLLBACK_STEPS = 20;
  const PRESETS = Object.freeze({
    beginner: Object.freeze({ rows: 9, cols: 9, mines: 10, revives: 0 }),
    intermediate: Object.freeze({ rows: 16, cols: 16, mines: 40, revives: 1 }),
    expert: Object.freeze({ rows: 16, cols: 30, mines: 99, revives: 2 })
  });
```

Update the `MinefieldGame` constructor and `reset()` initialization:

```javascript
    constructor(config, options = {}) {
      const { rows, cols, mines, revives = 0 } = config;
      if (![rows, cols, mines, revives].every(Number.isInteger)) {
        throw new TypeError("Board values must be integers");
      }
      if (rows < 1 || cols < 1 || mines < 1 || mines >= rows * cols || revives < 0) {
        throw new RangeError("Invalid board configuration");
      }
      this.config = Object.freeze({ rows, cols, mines, revives });
      this.random = options.random || Math.random;
      this.fixedMines = options.fixedMines || null;
      this.historyLimit = revives * REVIVE_ROLLBACK_STEPS;
      this.reset();
    }

    reset() {
      this.cells = Array.from({ length: this.config.rows * this.config.cols }, createCell);
      this.status = "ready";
      this.armed = false;
      this.flagCount = 0;
      this.revealedSafeCount = 0;
      this.history = [];
    }
```

Add these methods immediately after `get remainingMines()`:

```javascript
    createSnapshot() {
      return {
        cells: this.cells.map((cell) => ({
          revealed: cell.revealed,
          flagged: cell.flagged,
          exploded: cell.exploded
        })),
        flagCount: this.flagCount,
        revealedSafeCount: this.revealedSafeCount
      };
    }

    rememberSnapshot(snapshot) {
      if (this.historyLimit === 0) return;
      this.history.push(snapshot);
      if (this.history.length > this.historyLimit) {
        this.history.splice(0, this.history.length - this.historyLimit);
      }
    }

    restoreSnapshot(snapshot) {
      snapshot.cells.forEach((saved, index) => {
        this.cells[index].revealed = saved.revealed;
        this.cells[index].flagged = saved.flagged;
        this.cells[index].exploded = saved.exploded;
      });
      this.flagCount = snapshot.flagCount;
      this.revealedSafeCount = snapshot.revealedSafeCount;
    }
```

- [ ] **Step 4: Record one pre-operation snapshot in each valid action path**

Replace `toggleFlag`, `reveal`, and `chord` with these versions. Keep `revealSafeArea`, `loseAt`, and `checkWin` unchanged for this task.

```javascript
    toggleFlag(row, col) {
      if (this.status !== "ready" && this.status !== "playing") return false;
      const cell = this.getCell(row, col);
      if (!cell || cell.revealed) return false;

      if (!cell.flagged && this.flagCount >= this.config.mines) return false;
      const snapshot = this.createSnapshot();
      cell.flagged = !cell.flagged;
      this.flagCount += cell.flagged ? 1 : -1;
      this.rememberSnapshot(snapshot);
      return true;
    }

    reveal(row, col) {
      if (!this.inBounds(row, col)
          || (this.status !== "ready" && this.status !== "playing")) {
        return false;
      }

      const cell = this.getCell(row, col);
      if (cell.flagged) return false;
      if (!this.armed) this.arm(row, col);
      if (cell.revealed) return this.chord(row, col);

      const snapshot = this.createSnapshot();
      this.rememberSnapshot(snapshot);
      if (cell.mine) {
        this.loseAt(this.toIndex(row, col));
        return true;
      }

      this.revealSafeArea(this.toIndex(row, col));
      this.checkWin();
      return true;
    }

    chord(row, col) {
      const cell = this.getCell(row, col);
      if (!cell || !cell.revealed || cell.adjacent === 0 || this.status !== "playing") {
        return false;
      }

      const neighborIndexes = this.neighbors(row, col);
      const surroundingFlags = neighborIndexes
        .filter((index) => this.cells[index].flagged).length;
      if (surroundingFlags !== cell.adjacent) return false;

      const targets = neighborIndexes.filter((index) => {
        const neighbor = this.cells[index];
        return !neighbor.flagged && !neighbor.revealed;
      });
      if (targets.length === 0) return false;

      const snapshot = this.createSnapshot();
      this.rememberSnapshot(snapshot);
      const mineIndex = targets.find((index) => this.cells[index].mine);
      if (mineIndex !== undefined) {
        this.loseAt(mineIndex);
        return true;
      }

      targets.forEach((index) => this.revealSafeArea(index));
      this.checkWin();
      return true;
    }
```

Export `REVIVE_ROLLBACK_STEPS` beside `PRESETS` in `global.Minesweeper`.

- [ ] **Step 5: Run all tests and verify GREEN**

Run:

```bash
/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc game.js tests.js
```

Expected: every test passes and the summary has no `FAIL` line.

- [ ] **Step 6: Commit bounded history**

```bash
git add game.js tests.js
git commit -m "feat: track bounded minesweeper history"
```

---

### Task 2: Two-Phase Revival and 20-Step Rollback

**Files:**
- Modify: `game.js:104-305`
- Modify: `tests.js:16-180`

**Interfaces:**
- Consumes: Task 1 snapshots, bounded `history`, and `REVIVE_ROLLBACK_STEPS`.
- Produces: `MinefieldGame.remainingRevives: number`; `MinefieldGame.pendingMineIndex: number | null`; status `revive-pending`; `MinefieldGame.canRevive(): boolean`; `MinefieldGame.useRevive(): boolean`; `MinefieldGame.declineRevive(): boolean`.

- [ ] **Step 1: Add failing eligibility, rollback, decline, and consecutive-revival tests**

Insert these tests after `stores one snapshot for an entire flood reveal`:

```javascript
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
```

- [ ] **Step 2: Run the suite and verify RED**

Run:

```bash
/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc game.js tests.js
```

Expected: the new tests fail because mine hits still go directly to `lost` and the revival methods are absent.

- [ ] **Step 3: Initialize revival state and implement two-phase mine handling**

Add these lines to the end of `reset()`:

```javascript
      this.remainingRevives = this.config.revives;
      this.pendingMineIndex = null;
```

Replace both calls to `this.loseAt(...)` in `reveal` and `chord` with `this.triggerMine(...)`, then add these methods immediately before `loseAt`:

```javascript
    canRevive() {
      return this.remainingRevives > 0
        && this.history.length >= REVIVE_ROLLBACK_STEPS;
    }

    triggerMine(index) {
      const mine = this.cells[index];
      mine.revealed = true;
      mine.exploded = true;
      if (this.canRevive()) {
        this.status = "revive-pending";
        this.pendingMineIndex = index;
        return;
      }
      this.loseAt(index);
    }

    useRevive() {
      if (this.status !== "revive-pending" || !this.canRevive()) return false;
      const restoreIndex = this.history.length - REVIVE_ROLLBACK_STEPS;
      const snapshot = this.history[restoreIndex];
      this.history.splice(restoreIndex);
      this.restoreSnapshot(snapshot);
      this.remainingRevives -= 1;
      this.pendingMineIndex = null;
      this.status = "playing";
      return true;
    }

    declineRevive() {
      if (this.status !== "revive-pending" || this.pendingMineIndex === null) return false;
      const mineIndex = this.pendingMineIndex;
      this.loseAt(mineIndex);
      return true;
    }
```

Replace `loseAt` with:

```javascript
    loseAt(index) {
      this.status = "lost";
      this.pendingMineIndex = null;
      this.cells[index].revealed = true;
      this.cells[index].exploded = true;
      this.cells.forEach((cell) => {
        if (cell.mine) cell.revealed = true;
      });
    }
```

- [ ] **Step 4: Run all tests and verify GREEN**

Run:

```bash
/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc game.js tests.js
```

Expected: all engine, record, timer, and asset-contract tests pass with no `FAIL` line.

- [ ] **Step 5: Commit revival behavior**

```bash
git add game.js tests.js
git commit -m "feat: add twenty-step minesweeper revival"
```

---

### Task 3: Candidate Die Model

**Files:**
- Modify: `game.js:93-103, 553-568`
- Modify: `tests.js:205-258`

**Interfaces:**
- Consumes: integer board indexes, cell view state, and an injected random function returning a number in `[0, 1)`.
- Produces: `Minesweeper.isCandidateCell(cell): boolean`; `Minesweeper.pickRandomCandidate(candidates, random?): number`; `Minesweeper.createCandidatePicker(options?): CandidatePicker` with `start()`, `clear()`, `toggle(index)`, `roll()`, and read-only `active`, `selected`, `result`, `resultPosition`, `canRoll` properties.

- [ ] **Step 1: Add failing candidate picker tests**

Insert these tests before `formats elapsed seconds as MM:SS`:

```javascript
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

  test("rejects invalid candidate rolls", () => {
    let threw = false;
    try {
      api.pickRandomCandidate([1], () => 0);
    } catch (error) {
      threw = error instanceof RangeError;
    }
    assert(threw, "fewer than two candidates rejected");
  });

  test("accepts only hidden unflagged cells as die candidates", () => {
    assert(api.isCandidateCell({ revealed: false, flagged: false }), "hidden cell");
    assert(!api.isCandidateCell({ revealed: true, flagged: false }), "revealed cell");
    assert(!api.isCandidateCell({ revealed: false, flagged: true }), "flagged cell");
    assert(!api.isCandidateCell(null), "missing cell");
  });
```

- [ ] **Step 2: Run the suite and verify RED**

Run:

```bash
/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc game.js tests.js
```

Expected: the four new tests fail because the candidate-selection APIs are undefined.

- [ ] **Step 3: Implement the pure random selector and candidate model**

Add these functions immediately before `createCell()` in `game.js`:

```javascript
  function isCandidateCell(cell) {
    return Boolean(cell && !cell.revealed && !cell.flagged);
  }

  function pickRandomCandidate(candidates, random = Math.random) {
    if (!Array.isArray(candidates)
        || candidates.length < 2
        || candidates.length > 6
        || candidates.some((index) => !Number.isInteger(index))
        || new Set(candidates).size !== candidates.length) {
      throw new RangeError("Candidates must contain two to six unique indexes");
    }
    const value = Number(random());
    if (!Number.isFinite(value) || value < 0 || value >= 1) {
      throw new RangeError("Random value must be in [0, 1)");
    }
    return candidates[Math.floor(value * candidates.length)];
  }

  function createCandidatePicker(options = {}) {
    const random = options.random || Math.random;
    let active = false;
    let selected = [];
    let result = null;

    return {
      start() {
        active = true;
        selected = [];
        result = null;
      },
      clear() {
        active = false;
        selected = [];
        result = null;
      },
      toggle(index) {
        if (!active || !Number.isInteger(index)) return false;
        const position = selected.indexOf(index);
        if (position >= 0) {
          selected.splice(position, 1);
          result = null;
          return true;
        }
        if (selected.length >= 6) return false;
        selected.push(index);
        result = null;
        return true;
      },
      roll() {
        if (!active || selected.length < 2) return null;
        result = pickRandomCandidate(selected, random);
        return result;
      },
      get active() { return active; },
      get selected() { return [...selected]; },
      get result() { return result; },
      get resultPosition() { return result === null ? 0 : selected.indexOf(result) + 1; },
      get canRoll() { return active && selected.length >= 2; }
    };
  }
```

Export `isCandidateCell`, `pickRandomCandidate`, and `createCandidatePicker` in `global.Minesweeper`.

- [ ] **Step 4: Run all tests and verify GREEN**

Run:

```bash
/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc game.js tests.js
```

Expected: all tests pass; the candidate test reports deterministic first, last, and middle choices.

- [ ] **Step 5: Commit the candidate die model**

```bash
git add game.js tests.js
git commit -m "feat: add minesweeper decision die model"
```

---

### Task 4: Always-Visible Records and Tool-Rail UI

**Files:**
- Modify: `index.html:27-58`
- Modify: `styles.css:36-402`
- Modify: `game.js:307-568`
- Modify: `tests.js:232-363`

**Interfaces:**
- Consumes: Task 2 revival state/methods, Task 3 `CandidatePicker`, existing `createRecordStore`, `resolveTerminalRecords`, `describeCell`, and `createClock`.
- Produces: DOM hooks `#play-area`, `#tool-rail`, `#revive-count`, `#revive-copy`, `#revive-actions`, `#use-revive`, `#decline-revive`, `#dice-select`, `#dice-roll`, `#dice-exit`, `#dice-copy`, and `#dice-result`; `Minesweeper.renderToolPanel(elements, game, picker): void`; permanently visible `renderRecordPanel(elements, difficulty, records): void`.

- [ ] **Step 1: Add failing DOM and asset-contract tests**

Replace `renders and hides the terminal record panel` with:

```javascript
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
```

Add this test inside `if (typeof readFile === "function")` after the record-panel asset test:

```javascript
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
        ".cell.dice-candidate", ".cell.dice-picked", '[data-state="revive-pending"]'
      ].forEach((selector) => assert(css.includes(selector), `missing selector ${selector}`));
    });
```

- [ ] **Step 2: Run JavaScriptCore and Chrome tests to verify RED**

Run:

```bash
/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc game.js tests.js
```

Expected: the asset-contract test fails for missing tool markup/style; browser-only tests are skipped by JavaScriptCore.

Run:

```bash
/Applications/Google\ Chrome.app/Contents/MacOS/Google\ Chrome --headless=new --disable-gpu --no-sandbox --allow-file-access-from-files --dump-dom file:///Users/zhuhanming/minesweeper/.worktrees/minesweeper-game/tests.html
```

Expected: the record-panel signature test and tool renderer test also fail because the old visibility argument and `renderToolPanel` remain unimplemented.

- [ ] **Step 3: Add semantic tool-rail markup and make records visible by default**

Remove `hidden` from `#records-panel`. Replace the existing `.board-viewport` block in `index.html` with:

```html
    <div class="play-area" id="play-area">
      <div class="board-viewport">
        <div class="board" id="board" role="grid" aria-label="扫雷棋盘"></div>
      </div>
      <aside class="tool-rail" id="tool-rail" aria-label="游戏辅助工具">
        <section class="tool-card revive-card" aria-labelledby="revive-title">
          <p class="tool-eyebrow">SECOND CHANCE</p>
          <h2 id="revive-title">复活机会</h2>
          <strong class="tool-value" id="revive-count">0 / 0</strong>
          <p class="tool-copy" id="revive-copy">此难度无复活</p>
          <div class="revive-actions" id="revive-actions" hidden>
            <p>回退 20 步并消耗 1 次机会</p>
            <button class="tool-button primary" id="use-revive" type="button">使用复活</button>
            <button class="tool-button danger" id="decline-revive" type="button">结束本局</button>
          </div>
        </section>
        <section class="tool-card dice-card" aria-labelledby="dice-title">
          <p class="tool-eyebrow">DECISION DIE</p>
          <h2 id="dice-title">抉择骰子</h2>
          <p class="tool-copy" id="dice-copy">选择 2～6 个隐藏格</p>
          <p class="dice-result" id="dice-result" aria-live="polite">尚未选择</p>
          <div class="tool-actions">
            <button class="tool-button primary" id="dice-select" type="button">选择候选</button>
            <button class="tool-button" id="dice-roll" type="button" disabled>摇骰子</button>
            <button class="tool-button ghost" id="dice-exit" type="button" disabled>退出骰子</button>
          </div>
        </section>
      </aside>
    </div>
```

- [ ] **Step 4: Add the tool view renderer and permanent record renderer**

Replace `renderRecordPanel` with:

```javascript
  function renderRecordPanel({ panel, title, list, empty }, difficulty, records) {
    panel.hidden = false;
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

Add this function immediately after `renderRecordPanel`:

```javascript
  function renderToolPanel(elements, game, picker) {
    const totalRevives = game.config.revives;
    const dieAllowed = game.status === "ready" || game.status === "playing";
    elements.reviveCount.textContent = `${game.remainingRevives} / ${totalRevives}`;
    elements.reviveCopy.textContent = totalRevives === 0
      ? "此难度无复活"
      : `每次复活回退 ${REVIVE_ROLLBACK_STEPS} 步`;
    elements.reviveActions.hidden = game.status !== "revive-pending";
    elements.diceSelect.disabled = !dieAllowed;
    elements.diceRoll.disabled = !dieAllowed || !picker.canRoll;
    elements.diceExit.disabled = !picker.active;
    elements.diceSelect.textContent = picker.active ? "重新选择" : "选择候选";
    elements.diceCopy.textContent = picker.active
      ? `已选择 ${picker.selected.length} / 6 格`
      : "选择 2～6 个隐藏格";
    elements.diceResult.textContent = picker.resultPosition > 0
      ? `骰子选中第 ${picker.resultPosition} 格，仅供决策`
      : picker.active ? "等待摇骰" : "尚未选择";
  }
```

Export `renderToolPanel`.

- [ ] **Step 5: Integrate revivals, candidate cells, and always-visible records in `initUI`**

Inside `initUI`, add these queries after `recordElements`, create the picker after the record store, and replace the existing `terminalRecords` declaration with `let displayedRecords = [];`:

```javascript
    const reviveCount = document.querySelector("#revive-count");
    const reviveCopy = document.querySelector("#revive-copy");
    const reviveActions = document.querySelector("#revive-actions");
    const useRevive = document.querySelector("#use-revive");
    const declineRevive = document.querySelector("#decline-revive");
    const diceSelect = document.querySelector("#dice-select");
    const diceRoll = document.querySelector("#dice-roll");
    const diceExit = document.querySelector("#dice-exit");
    const diceCopy = document.querySelector("#dice-copy");
    const diceResult = document.querySelector("#dice-result");
    const toolElements = {
      reviveCount,
      reviveCopy,
      reviveActions,
      diceSelect,
      diceRoll,
      diceExit,
      diceCopy,
      diceResult
    };
```

```javascript
    const recordStore = createRecordStore(storage);
    const picker = createCandidatePicker();
```

Use these exact rendering rules in the existing `render()` function:

```javascript
      const selected = picker.selected;
      board.innerHTML = game.cells.map((cell, index) => {
        const { row, col } = game.fromIndex(index);
        const view = describeCell(cell, game.status);
        const candidatePosition = selected.indexOf(index) + 1;
        const classes = [
          ...view.classes,
          ...(candidatePosition > 0 ? ["dice-candidate"] : []),
          ...(picker.result === index ? ["dice-picked"] : [])
        ].join(" ");
        const candidateAttribute = candidatePosition > 0
          ? ` data-candidate-number="${candidatePosition}"`
          : "";
        const candidateLabel = candidatePosition > 0 ? `，候选 ${candidatePosition}` : "";
        return `<button type="button" class="cell ${classes}" data-cell data-row="${row}" data-col="${col}"${candidateAttribute} role="gridcell" aria-label="第 ${row + 1} 行第 ${col + 1} 列，${view.label}${candidateLabel}">${view.text}</button>`;
      }).join("");
      renderRecordPanel(recordElements, difficulty, displayedRecords);
      renderToolPanel(toolElements, game, picker);
```

Replace `statusCopy()` and the restart-face assignment inside `render()` with:

```javascript
    function statusCopy() {
      if (game.status === "won") return "雷区已清空，漂亮！";
      if (game.status === "lost") return "触雷了，再来一局。";
      if (game.status === "revive-pending") return "触雷！可回退 20 步继续。";
      if (game.status === "playing") return "保持冷静，继续排查。";
      return "点击任意格开始";
    }
```

```javascript
      restart.textContent = game.status === "won"
        ? "🤩"
        : game.status === "lost"
          ? "😵"
          : game.status === "revive-pending" ? "😰" : "😎";
```

Replace `finishAction()` and `newGame()` with:

```javascript
    function finishAction() {
      if (game.status === "won" || game.status === "lost") {
        clock.stop();
        displayedRecords = resolveTerminalRecords(
          recordStore,
          difficulty,
          game.status,
          elapsedSeconds
        );
      }
      render();
    }

    function newGame(nextDifficulty = difficulty) {
      clock.reset();
      elapsedSeconds = 0;
      picker.clear();
      difficulty = nextDifficulty;
      game = new MinefieldGame(PRESETS[difficulty]);
      displayedRecords = recordStore.get(difficulty);
      render();
    }
```

Replace both board handlers with:

```javascript
    board.addEventListener("click", (event) => {
      const target = event.target.closest("[data-cell]");
      if (!target || !board.contains(target)) return;

      const row = Number(target.dataset.row);
      const col = Number(target.dataset.col);
      if (picker.active) {
        const cell = game.getCell(row, col);
        if (isCandidateCell(cell)) {
          picker.toggle(game.toIndex(row, col));
          render();
        }
        return;
      }

      const wasReady = game.status === "ready";
      const changed = game.reveal(row, col);
      if (changed && wasReady && game.status !== "ready") clock.start();
      if (changed) {
        picker.clear();
        finishAction();
      }
    });

    board.addEventListener("contextmenu", (event) => {
      const target = event.target.closest("[data-cell]");
      if (!target || !board.contains(target)) return;

      event.preventDefault();
      if (picker.active) return;
      const row = Number(target.dataset.row);
      const col = Number(target.dataset.col);
      if (game.toggleFlag(row, col)) {
        picker.clear();
        render();
      }
    });
```

Register these button handlers before `newGame()`:

```javascript
    diceSelect.addEventListener("click", () => {
      picker.start();
      render();
    });
    diceRoll.addEventListener("click", () => {
      picker.roll();
      render();
    });
    diceExit.addEventListener("click", () => {
      picker.clear();
      render();
    });
    useRevive.addEventListener("click", () => {
      if (game.useRevive()) {
        picker.clear();
        render();
      }
    });
    declineRevive.addEventListener("click", () => {
      if (game.declineRevive()) {
        picker.clear();
        finishAction();
      }
    });
```

When a reveal enters `revive-pending`, leave the clock running and let the existing `finishAction()` render without calling `resolveTerminalRecords`. On a final win or loss, continue using `resolveTerminalRecords`; assign its returned list to `displayedRecords`.

- [ ] **Step 6: Add the responsive neon tool-rail styles**

Change `.game-shell` width to `min(1320px, calc(100% - 48px))`, widen `.records-panel` to `min(700px, 100%)`, remove the unused `.records-panel[hidden]` rule, and add this block before `.board-viewport`:

```css
.play-area {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 240px;
  align-items: start;
  gap: 24px;
  width: 100%;
  margin: 0 auto;
}

.tool-rail {
  display: grid;
  gap: 14px;
  padding-top: 12px;
  text-align: left;
}

.tool-card {
  padding: 18px;
  border: 1px solid var(--line);
  border-radius: 16px;
  background: linear-gradient(145deg, rgba(44, 41, 67, 0.94), rgba(26, 24, 43, 0.94));
  box-shadow: 0 16px 44px rgba(0, 0, 0, 0.22);
}

.tool-eyebrow {
  margin: 0 0 5px;
  color: var(--violet);
  font-size: 9px;
  font-weight: 900;
  letter-spacing: 0.2em;
}

.tool-card h2 {
  margin: 0;
  font-size: 17px;
}

.tool-value {
  display: block;
  margin: 13px 0 6px;
  color: var(--cyan);
  font: 850 26px/1 ui-monospace, SFMono-Regular, Menlo, monospace;
}

.tool-copy,
.revive-actions p,
.dice-result {
  margin: 8px 0 0;
  color: var(--muted);
  font-size: 12px;
  line-height: 1.5;
}

.dice-result {
  min-height: 36px;
  color: var(--yellow);
  font-weight: 750;
}

.tool-actions,
.revive-actions {
  display: grid;
  gap: 8px;
  margin-top: 14px;
}

.revive-actions[hidden] {
  display: none;
}

.tool-button {
  min-height: 38px;
  border: 1px solid var(--line);
  border-radius: 10px;
  color: var(--ink);
  background: rgba(16, 15, 28, 0.55);
  cursor: pointer;
}

.tool-button.primary {
  border-color: #9d85ff;
  background: var(--violet);
}

.tool-button.danger {
  border-color: rgba(255, 93, 148, 0.6);
  color: #fff;
  background: rgba(109, 41, 67, 0.82);
}

.tool-button.ghost {
  color: var(--muted);
  background: transparent;
}

.tool-button:disabled {
  cursor: not-allowed;
  opacity: 0.42;
}

.tool-button:not(:disabled):hover,
.tool-button:focus-visible {
  border-color: var(--cyan);
  filter: brightness(1.08);
}

.cell.dice-candidate {
  position: relative;
  border-color: var(--violet);
  box-shadow: inset 0 0 0 1px rgba(128, 93, 255, 0.65), 0 0 14px rgba(128, 93, 255, 0.3);
}

.cell.dice-candidate::after {
  content: attr(data-candidate-number);
  position: absolute;
  top: 2px;
  right: 3px;
  color: #fff;
  font-size: 9px;
  line-height: 1;
}

.cell.dice-picked {
  border-color: var(--yellow);
  background: #4c4560;
  box-shadow: inset 0 0 0 2px rgba(248, 214, 92, 0.72), 0 0 20px rgba(248, 214, 92, 0.4);
}

[data-state="revive-pending"] .status,
[data-state="revive-pending"] .revive-card {
  color: var(--yellow);
  border-color: rgba(248, 214, 92, 0.62);
}

@media (max-width: 1180px) {
  .play-area {
    grid-template-columns: minmax(0, 1fr);
  }

  .tool-rail {
    grid-row: 1;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    width: min(700px, 100%);
    margin: 0 auto;
  }
}
```

Keep the existing reduced-motion rule after this responsive block.

- [ ] **Step 7: Run all automated tests and verify GREEN**

Run:

```bash
/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc game.js tests.js
/Applications/Google\ Chrome.app/Contents/MacOS/Google\ Chrome --headless=new --disable-gpu --no-sandbox --allow-file-access-from-files --dump-dom file:///Users/zhuhanming/minesweeper/.worktrees/minesweeper-game/tests.html
```

Expected: JavaScriptCore and Chrome report no failures. The record panel is visible by default, and the browser DOM test confirms revival actions and die disabled state.

- [ ] **Step 8: Commit the complete UI integration**

```bash
git add index.html styles.css game.js tests.js
git commit -m "feat: integrate minesweeper revival tools"
```

---

### Task 5: Browser QA and Share Package Refresh

**Files:**
- Verify: `index.html`
- Verify: `styles.css`
- Verify: `game.js`
- Verify: `tests.html`
- Refresh: `/Users/zhuhanming/霓虹扫雷-分享版/index.html`
- Refresh: `/Users/zhuhanming/霓虹扫雷-分享版/styles.css`
- Refresh: `/Users/zhuhanming/霓虹扫雷-分享版/game.js`
- Refresh: `/Users/zhuhanming/霓虹扫雷-分享版.zip`

**Interfaces:**
- Consumes: the completed repository implementation from Tasks 1–4.
- Produces: passing logic/browser evidence, a 1440-pixel layout screenshot, and a share directory/ZIP byte-for-byte synchronized with the repository production files.

- [ ] **Step 1: Run the final JavaScriptCore suite from a clean command**

```bash
/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc game.js tests.js
```

Expected: every test passes with no `FAIL` line.

- [ ] **Step 2: Run the final browser suite**

```bash
/Applications/Google\ Chrome.app/Contents/MacOS/Google\ Chrome --headless=new --disable-gpu --no-sandbox --allow-file-access-from-files --dump-dom file:///Users/zhuhanming/minesweeper/.worktrees/minesweeper-game/tests.html
```

Expected: `<body data-test-status="passed">` and no element with class `fail`.

- [ ] **Step 3: Capture and inspect the final 1440-pixel game layout**

```bash
/Applications/Google\ Chrome.app/Contents/MacOS/Google\ Chrome --headless=new --disable-gpu --no-sandbox --allow-file-access-from-files --hide-scrollbars --window-size=1440,1400 --screenshot=/private/tmp/minesweeper-dice-revival.png file:///Users/zhuhanming/minesweeper/.worktrees/minesweeper-game/index.html
```

Expected: the current-difficulty records panel is visible, the board and two tool cards do not overlap, all tool buttons are readable, and the expert layout fits the desktop viewport or uses only the intended board scrolling.

- [ ] **Step 4: Manually exercise all three difficulty rules in Chrome**

Open `index.html` in Chrome and verify:

```text
Beginner: revival counter is 0 / 0; select 2–6 candidates; roll and exit without changing the mine counter.
Intermediate: revival counter is 1 / 1; after 20 rollbackable operations a mine hit shows both decisions; use revival and continue.
Expert: revival counter is 2 / 2; two eligible mine hits can each consume one chance and restore 20 operations.
All modes: current difficulty records remain visible before, during, and after play; only a final win inserts a record.
```

- [ ] **Step 5: Refresh the external share directory**

```bash
cp index.html styles.css game.js /Users/zhuhanming/霓虹扫雷-分享版/
```

Expected: the share directory contains exactly the refreshed three production files.

- [ ] **Step 6: Rebuild the ZIP without temporary or record data**

```bash
ditto -c -k --sequesterRsrc --keepParent /Users/zhuhanming/霓虹扫雷-分享版 /Users/zhuhanming/霓虹扫雷-分享版.zip
```

Expected: the ZIP contains one top-level share folder and exactly `index.html`, `styles.css`, and `game.js` beneath it.

- [ ] **Step 7: Verify repository/share parity and final Git state**

Run:

```bash
cmp index.html /Users/zhuhanming/霓虹扫雷-分享版/index.html
cmp styles.css /Users/zhuhanming/霓虹扫雷-分享版/styles.css
cmp game.js /Users/zhuhanming/霓虹扫雷-分享版/game.js
unzip -l /Users/zhuhanming/霓虹扫雷-分享版.zip
git status --short --branch
git log -5 --oneline
```

Expected: each `cmp` is silent with exit code 0; the archive lists only the three production files inside its top-level folder; Git shows no tracked changes after the Task 4 commit. Existing untracked `.DS_Store` files remain untouched.
