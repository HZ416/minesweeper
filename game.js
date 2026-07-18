(function defineMinesweeper(global) {
  "use strict";

  const REVIVE_ROLLBACK_STEPS = 20;
  const PRESETS = Object.freeze({
    beginner: Object.freeze({ rows: 9, cols: 9, mines: 10, revives: 0 }),
    intermediate: Object.freeze({ rows: 16, cols: 16, mines: 40, revives: 1 }),
    expert: Object.freeze({ rows: 16, cols: 30, mines: 99, revives: 2 })
  });

  const DIFFICULTIES = Object.freeze(Object.keys(PRESETS));
  const RECORDS_STORAGE_KEY = "neon-minesweeper.records.v1";
  const DIFFICULTY_LABELS = Object.freeze({
    beginner: "初级",
    intermediate: "中级",
    expert: "高级"
  });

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
      this.remainingRevives = this.config.revives;
      this.pendingMineIndex = null;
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
      return {
        row: Math.floor(index / this.config.cols),
        col: index % this.config.cols
      };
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
          if (this.inBounds(nextRow, nextCol)) {
            indexes.push(this.toIndex(nextRow, nextCol));
          }
        }
      }
      return indexes;
    }

    arm(safeRow, safeCol) {
      if (this.armed) return;
      if (!this.inBounds(safeRow, safeCol)) {
        throw new RangeError("Safe cell is outside the board");
      }

      const safeIndex = this.toIndex(safeRow, safeCol);
      const total = this.cells.length;
      let mineIndexes;

      if (this.fixedMines) {
        mineIndexes = [...new Set(this.fixedMines)];
        const valid = mineIndexes.length === this.config.mines
          && mineIndexes.every((index) => Number.isInteger(index) && index >= 0 && index < total)
          && !mineIndexes.includes(safeIndex);
        if (!valid) {
          throw new RangeError("Fixed mines must be unique, in bounds, and exclude the safe cell");
        }
      } else {
        const candidates = Array.from({ length: total }, (_, index) => index)
          .filter((index) => index !== safeIndex);
        for (let index = candidates.length - 1; index > 0; index -= 1) {
          const swapIndex = Math.floor(this.random() * (index + 1));
          [candidates[index], candidates[swapIndex]] = [candidates[swapIndex], candidates[index]];
        }
        mineIndexes = candidates.slice(0, this.config.mines);
      }

      mineIndexes.forEach((index) => {
        this.cells[index].mine = true;
      });

      this.cells.forEach((cell, index) => {
        if (cell.mine) return;
        const { row, col } = this.fromIndex(index);
        cell.adjacent = this.neighbors(row, col)
          .filter((neighborIndex) => this.cells[neighborIndex].mine).length;
      });

      this.armed = true;
      this.status = "playing";
    }

    get remainingMines() {
      return this.config.mines - this.flagCount;
    }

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
        this.triggerMine(this.toIndex(row, col));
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
          if (
            !queued.has(neighborIndex)
            && !neighbor.revealed
            && !neighbor.flagged
            && !neighbor.mine
          ) {
            queued.add(neighborIndex);
            queue.push(neighborIndex);
          }
        });
      }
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
        this.triggerMine(mineIndex);
        return true;
      }

      targets.forEach((index) => this.revealSafeArea(index));
      this.checkWin();
      return true;
    }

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

    loseAt(index) {
      this.status = "lost";
      this.pendingMineIndex = null;
      this.cells[index].revealed = true;
      this.cells[index].exploded = true;
      this.cells.forEach((cell) => {
        if (cell.mine) cell.revealed = true;
      });
    }

    checkWin() {
      if (this.revealedSafeCount !== this.cells.length - this.config.mines) {
        return false;
      }

      this.status = "won";
      this.cells.forEach((cell) => {
        if (cell.mine) cell.flagged = true;
      });
      this.flagCount = this.config.mines;
      return true;
    }
  }

  function formatTime(seconds) {
    const safeSeconds = Math.max(0, Math.floor(Number(seconds) || 0));
    const minutes = Math.floor(safeSeconds / 60);
    const remainder = safeSeconds % 60;
    return `${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`;
  }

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

  function describeCell(cell, status) {
    if (status === "lost" && cell.flagged && !cell.mine) {
      return {
        text: "×",
        classes: ["revealed", "wrong-flag"],
        label: "错误旗帜"
      };
    }
    if (cell.flagged) {
      return { text: "⚑", classes: ["flagged"], label: "已插旗" };
    }
    if (!cell.revealed) {
      return { text: "", classes: ["hidden"], label: "未翻开" };
    }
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
        timerId = setIntervalFn(
          () => onTick(Math.floor((now() - startedAt) / 1000)),
          250
        );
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
    const recordElements = {
      panel: document.querySelector("#records-panel"),
      title: document.querySelector("#records-title"),
      list: document.querySelector("#records-list"),
      empty: document.querySelector("#records-empty")
    };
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
    const difficultyButtons = [...document.querySelectorAll("[data-difficulty]")];
    let difficulty = "beginner";
    let game;
    let elapsedSeconds = 0;
    let displayedRecords = [];
    let storage = null;
    try {
      storage = window.localStorage;
    } catch (error) {
      storage = null;
    }
    const recordStore = createRecordStore(storage);
    const picker = createCandidatePicker();

    const clock = createClock({
      now: () => Date.now(),
      setIntervalFn: (fn, delay) => window.setInterval(fn, delay),
      clearIntervalFn: (id) => window.clearInterval(id),
      onTick: (seconds) => {
        elapsedSeconds = seconds;
        timer.textContent = formatTime(seconds);
      }
    });

    function statusCopy() {
      if (game.status === "won") return "雷区已清空，漂亮！";
      if (game.status === "lost") return "触雷了，再来一局。";
      if (game.status === "revive-pending") return "触雷！可回退 20 步继续。";
      if (game.status === "playing") return "保持冷静，继续排查。";
      return "点击任意格开始";
    }

    function render(focusCellIndex = null) {
      mineCount.textContent = String(game.remainingMines).padStart(2, "0");
      statusText.textContent = statusCopy();
      restart.textContent = game.status === "won"
        ? "🤩"
        : game.status === "lost"
          ? "😵"
          : game.status === "revive-pending" ? "😰" : "😎";
      shell.dataset.state = game.status;
      board.style.setProperty("--columns", game.config.cols);
      board.dataset.difficulty = difficulty;

      difficultyButtons.forEach((button) => {
        const active = button.dataset.difficulty === difficulty;
        button.classList.toggle("active", active);
        button.setAttribute("aria-pressed", String(active));
      });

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
        const selectedAttribute = picker.active && isCandidateCell(cell)
          ? ` aria-selected="${candidatePosition > 0}"`
          : "";
        const disabledAttribute = game.status === "revive-pending"
          || game.status === "won"
          || game.status === "lost"
          ? ' disabled tabindex="-1"'
          : "";
        const candidateLabel = candidatePosition > 0 ? `，候选 ${candidatePosition}` : "";
        return `<button type="button" class="cell ${classes}" data-cell data-row="${row}" data-col="${col}"${candidateAttribute}${selectedAttribute}${disabledAttribute} role="gridcell" aria-label="第 ${row + 1} 行第 ${col + 1} 列，${view.label}${candidateLabel}">${view.text}</button>`;
      }).join("");
      if (focusCellIndex !== null) {
        const { row, col } = game.fromIndex(focusCellIndex);
        const focusCell = board.querySelector(`[data-cell][data-row="${row}"][data-col="${col}"]`);
        if (focusCell) focusCell.focus();
      }
      renderRecordPanel(recordElements, difficulty, displayedRecords);
      renderToolPanel(toolElements, game, picker);
    }

    function finishAction(focusCellIndex = null) {
      const terminal = game.status === "won" || game.status === "lost";
      if (terminal) {
        clock.stop();
        displayedRecords = resolveTerminalRecords(
          recordStore,
          difficulty,
          game.status,
          elapsedSeconds
        );
      }
      render(game.status === "playing" ? focusCellIndex : null);
      if (terminal) restart.focus();
      else if (game.status === "revive-pending") useRevive.focus();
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

    board.addEventListener("click", (event) => {
      const target = event.target.closest("[data-cell]");
      if (!target || !board.contains(target)) return;

      const row = Number(target.dataset.row);
      const col = Number(target.dataset.col);
      if (picker.active) {
        const cell = game.getCell(row, col);
        if (isCandidateCell(cell)) {
          const cellIndex = game.toIndex(row, col);
          picker.toggle(cellIndex);
          render(cellIndex);
        }
        return;
      }

      const wasReady = game.status === "ready";
      const changed = game.reveal(row, col);
      if (changed && wasReady && game.status !== "ready") clock.start();
      if (changed) {
        picker.clear();
        finishAction(game.toIndex(row, col));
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
        render(game.toIndex(row, col));
      }
    });

    restart.addEventListener("click", () => newGame());
    difficultyButtons.forEach((button) => {
      button.addEventListener("click", () => newGame(button.dataset.difficulty));
    });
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
      const restoredCellIndex = game.pendingMineIndex;
      if (game.useRevive()) {
        picker.clear();
        render(restoredCellIndex);
      }
    });
    declineRevive.addEventListener("click", () => {
      if (game.declineRevive()) {
        picker.clear();
        finishAction();
        restart.focus();
      }
    });

    newGame();
  }

  global.Minesweeper = {
    REVIVE_ROLLBACK_STEPS,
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
    renderToolPanel,
    isCandidateCell,
    pickRandomCandidate,
    createCandidatePicker,
    describeCell,
    createClock,
    initUI
  };

  if (typeof document !== "undefined") {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", initUI);
    } else {
      initUI();
    }
  }
})(globalThis);
