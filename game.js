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
      if (![rows, cols, mines].every(Number.isInteger)) {
        throw new TypeError("Board values must be integers");
      }
      if (rows < 1 || cols < 1 || mines < 1 || mines >= rows * cols) {
        throw new RangeError("Invalid board configuration");
      }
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
  }

  global.Minesweeper = { PRESETS, MinefieldGame };
})(globalThis);
