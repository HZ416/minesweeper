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
