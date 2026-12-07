const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

test('admin recalculation uses exact hundredths for score rounding and distinguishes timing inconsistency', () => {
  const source = fs.readFileSync(path.join(__dirname, '../admin/admin.js'), 'utf8');
  const helper = source.slice(source.indexOf('function checkGame(game)'), source.indexOf("$('note-form').addEventListener"));
  const context = vm.createContext({}); vm.runInContext(helper, context);
  function stage(accuracy) {
    const distance = 392 - accuracy / 90 * 366;
    let low = 0, high = Math.PI / 2;
    for (let i = 0; i < 80; i++) {
      const a = (low + high) / 2;
      if (Math.hypot(392 * Math.sin(a), 132 * Math.sin(2 * a)) < distance) low = a; else high = a;
    }
    return { accuracy, signedErrorMs: (low + high) / 2 * 2300 / (2 * Math.PI), periodMs: 2300, elapsedMs: 1000, serverMs: 2000 };
  }
  const game = { score: 5734, stages: [...Array.from({ length: 7 }, () => stage(71.67)), stage(71.66)] };
  assert.equal(context.checkGame(game).scoreMismatch, false);
  assert.equal(context.checkGame(game).clockMismatch, false);
  game.stages[0].elapsedMs = 5000;
  assert.equal(context.checkGame(game).clockMismatch, true);
  game.score = 5733;
  assert.equal(context.checkGame(game).scoreMismatch, true);
});
