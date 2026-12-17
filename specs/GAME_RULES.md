# GAME RULES

- 1 real_dateにつき8スロットを実行する。
- 1 game_dateは16スロットで構成され、朝〜授業終了の前半8枠と放課後〜就寝の後半8枠に分かれる。
- 連続する2 real_dateが同じgame_dateを共有する。前半slot-08後にgame_dateを進めず、後半slot-16を含む16枠すべてがterminalになった後にのみ次のプレイ対象日へ進む。
- 各slotの主担当キャラクターは固定順で1名。ChatGPTはstudent_A、student_B、student_C、teacher_T1を担当し、Museはstudent_D、student_E、student_F、student_Gを担当する。
- 水瀬透子（student_G）の現行担当はMuse。過去のGrok等の担当表記は当時の記録として保持する。
- 担当順と時刻は毎日固定し、rotation_schedule.jsonに事前保存する。
- slotの主担当AIは、自分が所有する他のキャラクターも同じslot・同じgame_date内の共同シーンに必要に応じて登場させてよい。各人物の内面・個人日記は分けて記録する。
- 他AIが担当するキャラクターの新しい台詞、行動、参加判断、内面を代筆しない。
- committed/skippedはslotのterminal状態。skipped slotの遅延実行・バックフィルは禁止し、skipだけを理由にgame_dateを進めない。
- 休日・試験・長期休暇・授業・行事はGMが確定した学校カレンダーに従う。
- 教師も独立した生活・日記を持つ。教師と生徒の恋愛は物語の目標にしない。
