# Minesweeper Dice Highlight Fix Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the die-picked cell visibly highlighted, then remove that highlight when the picked candidate is deselected or die mode exits.

**Architecture:** Keep the existing candidate-picker state machine unchanged. Add a browser-level regression that loads the production stylesheet and checks the picked cell's computed style plus both clearing transitions, then move and strengthen the CSS selectors so die state styles win the cascade.

**Tech Stack:** Offline HTML, CSS, vanilla JavaScript, JavaScriptCore tests, headless Chrome DOM tests, Chrome DevTools Protocol smoke tests, `ditto` packaging.

## Global Constraints

- Do not change candidate counts, random selection, revival, records, timer, or layout behavior.
- Do not use `!important` or JavaScript inline styles.
- The picked cell must use a yellow border, brighter background, and yellow glow only while the current die result exists.
- Deselecting the picked cell must clear the result highlight and restore the copy to `等待摇骰`.
- Exiting die mode must clear all candidate and picked styling and restore the copy to `尚未选择`.
- The share folder and ZIP must contain exactly `index.html`, `styles.css`, and `game.js`, with byte parity against the repository files and no resource-fork artifacts.

---

## File Structure

- Modify `tests.html` to load `styles.css` so Chrome tests can inspect production computed styles.
- Modify `tests.js` to cover visible picked styling, picked-candidate deselection, and die-mode exit.
- Modify `styles.css` to place die cell states after ordinary cell states and give them explicit hidden-cell selectors.
- Refresh `/Users/zhuhanming/霓虹扫雷-分享版/` and `/Users/zhuhanming/霓虹扫雷-分享版.zip` from the three production files.

### Task 1: Add browser regression and fix the CSS cascade

**Files:**
- Modify: `tests.html:5-8`
- Modify: `tests.js:507-536`
- Modify: `styles.css:337-358, 449-468`

**Interfaces:**
- Consumes: `initUI()`, the existing `#dice-select`, `#dice-roll`, `#dice-exit`, `.dice-candidate`, and `.dice-picked` UI contract.
- Produces: browser-observable picked styles and lifecycle assertions; no new production JavaScript API.

- [ ] **Step 1: Load production CSS in the browser test page**

Add this line inside `tests.html` `<head>`, before the test-only `<style>` block:

```html
  <link rel="stylesheet" href="styles.css">
```

- [ ] **Step 2: Write the failing browser behavior test**

Add this test beside the existing die-candidate DOM tests in `tests.js`:

```javascript
    test("visually highlights only the active die result", () => {
      const originalRandom = Math.random;
      Math.random = () => 0;
      const fixture = createUIFixture();
      try {
        fixture.querySelector("#dice-select").click();
        fixture.querySelector('[data-row="0"][data-col="0"]').click();
        fixture.querySelector('[data-row="0"][data-col="1"]').click();
        fixture.querySelector("#dice-roll").click();

        const picked = fixture.querySelector(".cell.dice-picked");
        assert(picked, "one picked cell rendered");
        const pickedStyle = getComputedStyle(picked);
        equal(pickedStyle.backgroundColor, "rgb(76, 69, 96)", "picked background wins cascade");
        equal(pickedStyle.borderColor, "rgb(248, 214, 92)", "picked yellow border wins cascade");
        assert(pickedStyle.boxShadow.includes("248, 214, 92"), "picked yellow glow wins cascade");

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
```

- [ ] **Step 3: Run Chrome tests to verify RED**

Run:

```bash
/Applications/Google\ Chrome.app/Contents/MacOS/Google\ Chrome \
  --headless=new --disable-gpu --no-sandbox --allow-file-access-from-files \
  --dump-dom file:///Users/zhuhanming/minesweeper/.worktrees/minesweeper-game/tests.html
```

Expected: Chrome exits successfully after dumping the page, but `<body data-test-status="failed">` contains `FAIL visually highlights only the active die result: picked background wins cascade`, proving the test reproduces the reported visual defect.

- [ ] **Step 4: Implement the minimal CSS fix**

Remove the existing `.cell.dice-candidate`, `.cell.dice-candidate::after`, and `.cell.dice-picked` blocks from before `.board-viewport`. Add these blocks after the ordinary `.cell.number-8` rule:

```css
.cell.hidden.dice-candidate {
  position: relative;
  border-color: var(--violet);
  box-shadow: inset 0 0 0 1px rgba(128, 93, 255, 0.65), 0 0 14px rgba(128, 93, 255, 0.3);
}

.cell.hidden.dice-candidate::after {
  content: attr(data-candidate-number);
  position: absolute;
  top: 2px;
  right: 3px;
  color: #fff;
  font-size: 9px;
  line-height: 1;
}

.cell.hidden.dice-picked {
  border-color: var(--yellow);
  background: #4c4560;
  box-shadow: inset 0 0 0 2px rgba(248, 214, 92, 0.72), 0 0 20px rgba(248, 214, 92, 0.4);
}
```

- [ ] **Step 5: Run focused and full tests to verify GREEN**

Run:

```bash
/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc game.js tests.js
/Applications/Google\ Chrome.app/Contents/MacOS/Google\ Chrome \
  --headless=new --disable-gpu --no-sandbox --allow-file-access-from-files \
  --dump-dom file:///Users/zhuhanming/minesweeper/.worktrees/minesweeper-game/tests.html
```

Expected: JavaScriptCore reports all 41 non-DOM tests passed. Chrome renders `PASS visually highlights only the active die result`, has no `.fail` test nodes, and reports all 44 tests passed.

- [ ] **Step 6: Run the real-page Chrome smoke test**

Start the instrumented browser:

```bash
/Applications/Google\ Chrome.app/Contents/MacOS/Google\ Chrome \
  --headless=new --disable-gpu --no-sandbox --allow-file-access-from-files \
  --remote-debugging-port=9222 --remote-allow-origins=* \
  --user-data-dir=/private/tmp/minesweeper-cli-chrome --window-size=1440,1400 \
  file:///Users/zhuhanming/minesweeper/.worktrees/minesweeper-game/index.html
```

In another command, run:

```bash
python3 /private/tmp/minesweeper_chrome_smoke.py
```

Expected: the printed `pickedStyle` has background `rgb(76, 69, 96)`, border `rgb(248, 214, 92)`, and a yellow glow; all real-page smoke checks pass.

- [ ] **Step 7: Commit the tested fix**

```bash
git add tests.html tests.js styles.css
git commit -m "fix: show and clear dice result highlight"
```

### Task 2: Refresh and verify the offline share package

**Files:**
- Replace: `/Users/zhuhanming/霓虹扫雷-分享版/index.html`
- Replace: `/Users/zhuhanming/霓虹扫雷-分享版/styles.css`
- Replace: `/Users/zhuhanming/霓虹扫雷-分享版/game.js`
- Replace: `/Users/zhuhanming/霓虹扫雷-分享版.zip`

**Interfaces:**
- Consumes: the verified production files from Task 1.
- Produces: an offline three-file share folder and ZIP with exact repository parity.

- [ ] **Step 1: Refresh the three share files**

```bash
ditto --norsrc index.html /Users/zhuhanming/霓虹扫雷-分享版/index.html
ditto --norsrc styles.css /Users/zhuhanming/霓虹扫雷-分享版/styles.css
ditto --norsrc game.js /Users/zhuhanming/霓虹扫雷-分享版/game.js
```

- [ ] **Step 2: Rebuild the ZIP atomically without resource forks**

```bash
ditto -c -k --norsrc --keepParent /Users/zhuhanming/霓虹扫雷-分享版 /Users/zhuhanming/霓虹扫雷-分享版.next.zip
mv /Users/zhuhanming/霓虹扫雷-分享版.next.zip /Users/zhuhanming/霓虹扫雷-分享版.zip
```

- [ ] **Step 3: Verify exact contents and byte parity**

```bash
find /Users/zhuhanming/霓虹扫雷-分享版 -maxdepth 1 -type f -print | LC_ALL=C sort
cmp index.html /Users/zhuhanming/霓虹扫雷-分享版/index.html
cmp styles.css /Users/zhuhanming/霓虹扫雷-分享版/styles.css
cmp game.js /Users/zhuhanming/霓虹扫雷-分享版/game.js
bsdtar -tf /Users/zhuhanming/霓虹扫雷-分享版.zip
unzip -p /Users/zhuhanming/霓虹扫雷-分享版.zip '霓虹扫雷-分享版/index.html' | cmp - index.html
unzip -p /Users/zhuhanming/霓虹扫雷-分享版.zip '霓虹扫雷-分享版/styles.css' | cmp - styles.css
unzip -p /Users/zhuhanming/霓虹扫雷-分享版.zip '霓虹扫雷-分享版/game.js' | cmp - game.js
```

Expected: the share folder and archive list exactly the three production files, all `cmp` commands exit 0, and no `__MACOSX`, `._*`, `.DS_Store`, test, or record artifact appears.

- [ ] **Step 4: Final repository hygiene check**

```bash
git diff --check
git status --short
git log -3 --oneline
```

Expected: no tracked changes remain; only the pre-existing untracked `.DS_Store` files may appear; the newest functional commit is `fix: show and clear dice result highlight`.
