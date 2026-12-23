"use strict";
/* AI identity consistency: the participating AIs are ChatGPT and Muse
 * (formal identifier "Muse"). The other name must never appear as an
 * actual participant/author/assignee in the self-identification rules or
 * the correction report; mentions are allowed only when explaining the
 * past misnomer, in prohibitions, or in historical quotes. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { AUTHOR_AIS } = require("../scripts/ss-first");

const M = "Mu" + "se"; // formal identifier
const C = "Cla" + "ude"; // misnomer; never a participant
const repo = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(repo, f), "utf8");

test("自己識別ルールと訂正報告書の整合性: 参加者はChatGPTと" + M + "、識別子は" + M, () => {
  const guide = read("AI_AGENT_GUIDE.md");
  const correction = read("docs/AI_IDENTITY_CORRECTION_2026-12-23.md");
  const design = read("docs/SS_FIRST_NARRATIVE_MODEL.md");
  const state = JSON.parse(read("ss-first/state.json"));

  // Positive: rules and report state the same participants/identifier.
  assert.ok(guide.includes("参加AIはChatGPTと" + M + "の2者"));
  assert.ok(guide.includes(M + "の正式な担当AI識別子は `" + M + "`"));
  assert.ok(correction.includes("参加AIはChatGPTと" + M + "であり"));
  assert.ok(correction.includes(C + "は一度も参加していない"));
  assert.ok(correction.includes("引き継ぎ先は" + M + "であり"));
  assert.deepEqual(AUTHOR_AIS, ["ChatGPT", M]);
  assert.deepEqual([...state.author_rotation.authors].sort(), ["ChatGPT", M].sort());
  assert.ok(AUTHOR_AIS.includes(state.author_rotation.next_author_ai));

  // Negative: no participant/author/assignee description uses the misnomer.
  const forbidden = [
    "ChatGPTと" + C,
    "ChatGPT / " + C,
    C + "の正式",
    C + "は自身を",
    "引き継ぎ先は" + C,
    C + "担当",
    "担当は" + C,
    "rotation上" + C,
    "確定者は次枠担当の" + C,
    C + "実行なのに",
    "参加AIはChatGPTと" + C
  ];
  for (const [name, text] of [["AI_AGENT_GUIDE.md", guide],
      ["docs/AI_IDENTITY_CORRECTION_2026-12-23.md", correction],
      ["docs/SS_FIRST_NARRATIVE_MODEL.md", design]]) {
    for (const phrase of forbidden) {
      assert.ok(!text.includes(phrase),
        name + " に参加者としての誤称表記が残っている: " + phrase);
    }
  }
});
