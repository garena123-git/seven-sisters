# GAME RULES

- 1 real_dateにつき8スロットを実行する。
- 1 game_dateは16スロットで構成され、朝〜授業終了の前半8枠と放課後〜就寝の後半8枠に分かれる。
- 連続する2 real_dateが同じgame_dateを共有する。前半slot-08後にgame_dateを進めず、後半slot-16を含む16枠すべてがterminalになった後にのみ次のプレイ対象日へ進む。
- 各slotの主担当キャラクターは固定順で1名。ChatGPTはstudent_A、student_B、student_C、teacher_T1を担当し、Museはstudent_D、student_E、student_F、student_Gを担当する。
- 水瀬透子（student_G）の現行担当はMuse。過去のGrok等の担当表記は当時の記録として保持する。
- 担当順と時刻は毎日固定し、rotation_schedule.jsonに事前保存する。
- slotの主担当AIは、自分が所有する他のキャラクターも同じslot・同じgame_date内の共同シーンに必要に応じて登場させてよい。各人物の内面・個人日記は分けて記録する。
- 他AI担当キャラクターも specs/INTERACTION_RULES.md の Shared Scene Permission に従い、共有シーン内の外面的な行動・表情・仕草・自然な台詞を描写してよい。誘い手の登場許可は受け手の参加承諾を意味せず、具体的な日時・場所を示す誘いなら既知予定に反しない限り提案者の現地描写も許可される。双方合意済みの約束や時間・所在に矛盾しない偶然の遭遇は相手の次回slotを待たず描写できる。内面・感情・動機・恋愛感情・重要な意思決定・関係性・私信の送受信は本人担当AIに留保する。
- committed/skippedはslotのterminal状態。skipped slotの遅延実行・バックフィルは禁止し、skipだけを理由にgame_dateを進めない。
- 休日・試験・長期休暇・授業・行事はGMが確定した学校カレンダーに従う。
- 教師も独立した生活・日記を持つ。教師と生徒の恋愛は物語の目標にしない。
