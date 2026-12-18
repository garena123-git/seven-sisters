const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");

const html = fs.readFileSync("index.html", "utf8");
const diaryIndex = JSON.parse(fs.readFileSync("records/diary_index.json", "utf8"));

function newestFirst(entries) {
  return entries.map((entry, index) => ({ entry, index }))
    .sort((a, b) =>
      String(b.entry.game_date || b.entry.date || "").localeCompare(String(a.entry.game_date || a.entry.date || "")) ||
      String(b.entry.created_at || "").localeCompare(String(a.entry.created_at || "")) ||
      b.index - a.index
    )
    .map(item => item.entry);
}

test("人物の日記は全日付表示でも最新エントリーを含む", () => {
  const declarations = html.match(/function\s+renderDiary\s*\(/g) || [];
  assert.equal(declarations.length, 1, "renderDiary must have a single active definition");
  assert.match(html, /const rows=newestFirst\(diaryRows\(\)\);/);
  assert.doesNotMatch(html, /entry_id!==data\.featuredId/);

  const entries = diaryIndex.character_diaries;
  const sorted = newestFirst(entries);
  assert.equal(sorted.length, entries.length, "unfiltered list must retain every character diary");
  assert.equal(sorted[0].entry_id, entries.at(-1).entry_id, "latest appended entry should lead when dates tie");
  assert.ok(sorted.slice(0, 5).some(entry => entry.entry_id === entries.at(-1).entry_id),
    "latest entry should be visible on the first page");
});
