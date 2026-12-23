#!/usr/bin/env node
"use strict";
const fs=require("node:fs"),path=require("node:path");
const {CHARACTERS,DAILY_SCHEDULE,SLOT_WINDOW_MINUTES,getSlotWindow,addDays,validateSchedule}=require("./rotation");
const {validateCharacterStates}=require("./character-state");
const {validateInteractionLog,validateDayPlanCommitments}=require("./continuity");
const {validateOperationsState}=require("./gm-operations");
const {validateQualityState,validateInterventionQueue,validateEpisodeState,validateEpisodeIndex}=(()=>{const q=require("./narrative-quality"),e=require("./episode-theater");return {...q,...e};})();
const ROOT=path.resolve(__dirname,".."),errors=[],warnings=[],jsonFiles=[];
function walk(dir){for(const entry of fs.readdirSync(dir,{withFileTypes:true})){const full=path.join(dir,entry.name);if(entry.isDirectory())walk(full);else if(entry.isFile()&&entry.name.endsWith(".json"))jsonFiles.push(full);}}
function check(ok,message){if(!ok)errors.push(message);}
walk(ROOT);
const docs=new Map();
for(const full of jsonFiles){const rel=path.relative(ROOT,full).split(path.sep).join("/");try{docs.set(rel,JSON.parse(fs.readFileSync(full,"utf8")));}catch(e){errors.push(rel+": JSON構文エラー: "+e.message);}}
const profiles=CHARACTERS.map(c=>{const p=c.id==="teacher_T1"?"characters/teacher.json":"characters/students/"+c.id+".json";const x=docs.get(p);check(!!x,p+" がありません。");if(!x)return null;check(x.character_id===c.id,p+": character_id不一致。");check(x.owner_ai===c.owner,p+": owner_ai不一致。");return x;}).filter(Boolean);
const students=profiles.filter(p=>p.role==="student"),teachers=profiles.filter(p=>p.role==="teacher");
check(students.length===7,"生徒プロフィールは7名必要です。");check(teachers.length===1,"教師プロフィールは1名必要です。");
check(students.every(p=>p.grade===2&&p.age>=16&&p.age<=17),"生徒は高校2年生・16〜17歳で統一してください。");
const counts=students.reduce((a,p)=>{a[p.owner_ai]=(a[p.owner_ai]||0)+1;return a;},{});
check(counts.ChatGPT===3&&counts.Muse===4,"生徒担当配分はChatGPT 3名、Muse 4名が必要です。");
check(teachers[0]&&teachers[0].owner_ai==="ChatGPT","教師担当はChatGPTである必要があります。");
const rooms=docs.get("dormitory/room_assignments.json");
if(rooms){const residents=rooms.rooms.flatMap(r=>r.residents);check(residents.length===7,"寮の居住生徒は合計7名必要です。");check(new Set(residents).size===residents.length,"寮の部屋割りに重複があります。");const expected=new Set(students.map(p=>p.character_id));check(residents.every(id=>expected.has(id)),"寮に未知の人物が割り当てられています。");check([...expected].every(id=>residents.includes(id)),"寮に未割当の生徒がいます。");for(const room of rooms.rooms)check(room.residents.length<=room.capacity,room.id+" の定員を超えています。");}
const matrix=docs.get("relationships/relationship_matrix.json");
if(matrix){check(Array.isArray(matrix.directional_relationships),"関係性はdirectional_relationships配列で管理してください。");check(Array.isArray(matrix.dimensions)&&matrix.dimensions.length===6,"関係性の6次元定義がありません。");}
const state=docs.get("system/world_state.json"),rotation=docs.get("system/rotation_schedule.json");
if(state){check(state.turns_per_real_day===8&&state.game_days_per_real_day===0.5,"TIME SYSTEM v2.0は現実1日8枠・ゲーム内0.5日である必要があります。");
 check(state.time_system_version==="2.0-half-day"&&state.slots_per_game_day===16&&state.slots_per_phase===8,"TIME SYSTEM v2.0の状態設定が不正です。");check(state.date_advances_after_commit_or_skip===false&&state.date_advances_after_game_day_close===true,"新方式では16slotのゲーム内日確定後のみ日付を進める必要があります。");
 check(state.legacy_date_advances_after_slot_terminal===true,"移行中の旧方式最終slotを閉じるための互換フラグがありません。");check(state.start_date==="2026-04-01","ゲーム内開始日は2026-04-01である必要があります。");check(typeof state.current_real_date==="string","current_real_dateがありません。");check(typeof state.current_game_date==="string","current_game_dateがありません。");}
if(rotation){
 check(rotation.slot_execution_window&&rotation.slot_execution_window.minutes_before===60&&rotation.slot_execution_window.minutes_after===60&&rotation.slot_execution_window.start_inclusive===true&&rotation.slot_execution_window.end_exclusive===true,"slot_execution_windowは前後60分・開始含む・終了含まずである必要があります。");
 check(SLOT_WINDOW_MINUTES===60,"rotation.jsのslot許容幅は60分である必要があります。");
 check(rotation.constraints.fixed_owner_and_character_order===true,"固定担当順の制約がありません。");
 check(rotation.constraints.one_game_day_per_16_slots===true,"16slot=1ゲーム日設定がありません。");
 check(rotation.constraints.same_game_date_across_two_real_dates===true,"前半・後半のgame_date共有設定がありません。");
 const entries=Object.entries(rotation.schedule_by_real_date||{}).sort(([a],[b])=>a.localeCompare(b));
 let priorEntry=null;
 for(const [realDate,entry] of entries){
  for(const msg of validateSchedule(entry,realDate))errors.push(realDate+": "+msg);
  if(entry.timezone!=="Asia/Tokyo")errors.push(realDate+": timezoneがAsia/Tokyoではありません。");
  for(let i=1;i<DAILY_SCHEDULE.length;i++){const a=getSlotWindow(DAILY_SCHEDULE[i-1].time),b=getSlotWindow(DAILY_SCHEDULE[i].time);if(a.end_minute!==b.start_minute)errors.push(realDate+": slot実行許容範囲が連続していません（slot "+(i+1)+"）。");}
  if(priorEntry){try{const pv=priorEntry.algorithm_version||"2.0-fixed-order",cv=entry.algorithm_version||"2.0-fixed-order";if(pv==="2.0-fixed-order"&&cv==="2.0-fixed-order"&&entry.first_game_date!==addDays(priorEntry.last_game_date,1))errors.push(realDate+": legacy日付が連続していません。");else if(pv==="2.0-fixed-order"&&cv==="3.0-half-day"&&entry.phase!=="morning_to_school_end")errors.push(realDate+": legacy移行後は前半phaseから開始してください。");else if(pv==="3.0-half-day"&&cv==="3.0-half-day"&&priorEntry.phase==="morning_to_school_end"&&entry.phase==="after_school_to_sleep"&&entry.game_date!==priorEntry.game_date)errors.push(realDate+": 前半・後半のgame_dateが一致しません。");else if(pv==="3.0-half-day"&&cv==="3.0-half-day"&&priorEntry.phase==="after_school_to_sleep"&&entry.phase==="morning_to_school_end"){const delta=(new Date(entry.first_game_date+"T00:00:00Z")-new Date(priorEntry.last_game_date+"T00:00:00Z"))/86400000;if(!Number.isInteger(delta)||delta<1||delta>7)errors.push(realDate+": GM day planの範囲外の日付進行です。");}}catch(e){errors.push(realDate+": "+e.message);}}

  priorEntry=entry;
 }
 if(state&&entries.length){const entry=rotation.schedule_by_real_date[state.current_real_date];check(!!entry,"current_real_dateに対応するローテーションがありません。");if(entry){if(state.next_slot_index===8){const ops=docs.get("gm/operations_state.json");check(ops&&ops.mode==="active","phase-2 close-wait sentinelはactive modeでのみ許可されます。");check(entry.phase==="after_school_to_sleep","close-wait sentinelはphase 2でのみ許可されます。");check(entry.slots.every(s=>s.status==="committed"||s.status==="skipped"),"close-wait sentinel時はphase 2の全slotがterminalである必要があります。");check(state.current_turn_id===entry.slots[7].turn_id,"close-wait sentinelのcurrent_turn_idが不正です。");check(entry.game_date===state.current_game_date,"close-wait sentinelのgame_dateが不一致です。");}else{const slot=entry.slots[state.next_slot_index];check(!!slot,"next_slot_indexに対応するslotがありません。");if(slot){check(slot.game_date===state.current_game_date,"world_state.current_game_dateと次slotのgame_dateが一致しません。");check(slot.turn_id===entry.real_date+":slot-"+String(state.next_slot_index+1).padStart(2,"0"),"world_stateと次slotのturn_idが一致しません。");}}}}
}
const timeProgression=docs.get("system/time_progression.json"),dayPlan=docs.get("gm/day_plan.json");
if(timeProgression){
 check(timeProgression.time_system_version==="2.0-half-day","time_progression versionが不正です。");
 check(timeProgression.slots_per_game_day===16&&timeProgression.slots_per_phase===8&&timeProgression.real_days_per_game_day===2,"半日構造が不正です。");
 check(timeProgression.days_until_next_played_day.min===1&&timeProgression.days_until_next_played_day.max===7,"日付進行の1〜7日制約がありません。");
 check(timeProgression.migration&&timeProgression.migration.status==="active","time_progression migrationはactiveである必要があります。");
 check(timeProgression.migration&&timeProgression.migration.pending_legacy_turn_id===null,"active migrationにpending_legacy_turn_idが残っています。");
 check(timeProgression.migration&&timeProgression.migration.legacy_closed_turn_id==="2026-12-17:slot-08"&&timeProgression.migration.legacy_close_status==="committed","legacy migration close記録が一致しません。");
}
if(rotation&&timeProgression){
 const rm=rotation.migration||{},tm=timeProgression.migration||{};
 check(rm.status===tm.status,"rotation_scheduleとtime_progressionのmigration statusが不一致です。");
 check(rm.pending_legacy_turn_id===tm.pending_legacy_turn_id,"rotation_scheduleとtime_progressionのpending legacy IDが不一致です。");
 check(rm.legacy_closed_turn_id===tm.legacy_closed_turn_id,"rotation_scheduleとtime_progressionのlegacy close IDが不一致です。");
 check(rotation.time_system_version===timeProgression.time_system_version,"rotation_scheduleとtime_progressionのtime system versionが不一致です。");
}
if(state&&timeProgression&&timeProgression.migration&&timeProgression.migration.status==="active"){
 check(state.time_system_status==="active","world_state.time_system_statusがactiveではありません。");
 check(state.legacy_close_turn_id===timeProgression.migration.legacy_closed_turn_id,"world_stateとtime_progressionのlegacy close IDが不一致です。");
 check(state.legacy_pending_turn_id===null,"active world_stateにlegacy_pending_turn_idが残っています。");
}
if(dayPlan){
 check(["awaiting_migration_completion","awaiting_creation","planned"].includes(dayPlan.status),"gm/day_plan statusが不正です。");
 if(dayPlan.status==="planned"){
  check(typeof dayPlan.game_date==="string"&&Number.isInteger(dayPlan.days_until_next_played_day)&&dayPlan.days_until_next_played_day>=1&&dayPlan.days_until_next_played_day<=7,"GM day planが不正です。");
  try{
   check(dayPlan.next_played_date===addDays(dayPlan.game_date,dayPlan.days_until_next_played_day),"next_played_dateが不一致です。");
   check(Array.isArray(dayPlan.skipped_game_dates)&&dayPlan.skipped_game_dates.length===dayPlan.days_until_next_played_day-1,"skipped_game_dates件数が不正です。");
   for(const d of dayPlan.skipped_game_dates||[])check(!(dayPlan.protected_dates||[]).includes(d),"GM day planが保護対象日をスキップしています: "+d);
   if(state)check(dayPlan.game_date===state.current_game_date,"gm/day_plan.game_dateとworld_state.current_game_dateが不一致です。");
  }catch(e){errors.push("gm/day_plan: "+e.message);}
 }
}
const interactionLog=docs.get("records/interaction_log.json");
if(interactionLog){
 const interactionValidation=validateInteractionLog(interactionLog,{characterIds:profiles.map(p=>p.character_id)});
 errors.push(...interactionValidation.errors.map(x=>"interaction log: "+x));
 if(dayPlan&&dayPlan.status==="planned"&&interactionValidation.errors.length===0){
  errors.push(...validateDayPlanCommitments(dayPlan,interactionLog).map(x=>"commitment/day plan: "+x));
 }
}else check(false,"records/interaction_log.jsonがありません。");
const gmState=docs.get("gm/current_state.json");
if(state&&gmState){
 check(gmState.current_real_date===state.current_real_date&&gmState.current_game_date===state.current_game_date,"gm/current_stateとworld_stateの日付が不一致です。");
 check(gmState.current_phase===state.current_phase,"gm/current_stateとworld_stateのcurrent_phaseが不一致です。");
 check(gmState.next_slot_index===state.next_slot_index,"gm/current_stateとworld_stateのnext_slot_indexが不一致です。");
 check(gmState.current_turn_id===state.current_turn_id,"gm/current_stateとworld_stateのcurrent_turn_idが不一致です。");
 check(gmState.last_committed_turn_id===state.last_committed_turn_id,"gm/current_stateとworld_stateのlast_committed_turn_idが不一致です。");
}
const gmOperationsState=docs.get("gm/operations_state.json");
if(gmOperationsState)errors.push(...validateOperationsState(gmOperationsState));
else check(false,"gm/operations_state.jsonがありません。");
if(state&&rotation){
 const current=rotation.schedule_by_real_date&&rotation.schedule_by_real_date[state.current_real_date];
 check(Number.isInteger(state.next_slot_index)&&state.next_slot_index>=0&&state.next_slot_index<=8,"world_state.next_slot_indexは0〜8である必要があります。");
 if(current){
  check(current.phase===state.current_phase,"world_state.current_phaseとrotation_schedule phaseが不一致です。");
  const currentSlots=Array.isArray(current.slots)?current.slots:[];
  if(state.next_slot_index===8){
   const finalSlot=currentSlots[7];
   check(current.phase==="after_school_to_sleep"&&currentSlots.length===8&&currentSlots.every(x=>x&&["committed","skipped"].includes(x.status)),"close-wait sentinelはphase 2の8枠terminal後だけ許可されます。");
   check(!!gmState&&!!finalSlot&&finalSlot.turn_id===gmState.current_turn_id&&finalSlot.turn_id===state.current_turn_id,"close-wait sentinelとGM/world stateが不一致です。");
   check(!!gmState&&gmState.gm_phase==="awaiting_game_day_close"&&gmState.status==="awaiting_gm_close","close-wait sentinelのGM lifecycle markerが不正です。");
  }else{
   const slot=currentSlots[state.next_slot_index];
   check(!!gmState&&!!slot&&slot.turn_id===gmState.current_turn_id&&slot.game_date===state.current_game_date,"現在slotとGM/world stateが不一致です。");
   if(slot)check(slot.status==="pending","現在cursorのslotはpendingである必要があります。");
   for(let i=0;i<state.next_slot_index;i++)check(!!currentSlots[i]&&["committed","skipped"].includes(currentSlots[i].status),"current cursorより前のslotはすべてterminalである必要があります。");
   for(let i=state.next_slot_index+1;i<8;i++)check(!!currentSlots[i]&&currentSlots[i].status==="pending","current cursorより後のslotはpendingである必要があります。");
   if(current.phase==="after_school_to_sleep"&&state.next_slot_index===0){
    const previous=rotation.schedule_by_real_date&&rotation.schedule_by_real_date[addDays(state.current_real_date,-1)];
    const previousSlots=previous&&Array.isArray(previous.slots)?previous.slots:[];
    check(!!previous&&previous.phase==="morning_to_school_end"&&previous.game_date===state.current_game_date&&previousSlots.length===8&&previousSlots.every(x=>x&&["committed","skipped"].includes(x.status)),"phase 2 slot-01には同じgame_dateのterminal phase 1 scheduleが必要です。");
    check(!!gmState&&gmState.gm_phase==="awaiting_phase_2_slot_01"&&gmState.status==="ready","phase 2 slot-01のGM handoff markerが不正です。");
   }
  }
 }
}
const school=docs.get("school/school_profile.json");check(!!school,"school/school_profile.jsonがありません。");
if(school){check(school.school_type==="小規模な私立全寮制女子校","学校種別が基本設定と一致しません。");check(school.location&&school.location.city_status==="fictional","舞台都市は架空設定であることを明示してください。");}
const campus=docs.get("school/campus_map.json"),facilities=docs.get("school/facilities.json");
check(!!campus,"school/campus_map.jsonがありません。");check(!!facilities&&Array.isArray(facilities.facilities),"school/facilities.jsonまたは施設配列がありません。");
if(campus&&facilities){const ids=new Set(facilities.facilities.map(f=>f.id));for(const pair of campus.adjacency||[])check(ids.has(pair[0])&&ids.has(pair[1]),"campus_mapに未知の施設IDがあります: "+pair.join(" / "));}
const publication=docs.get("system/publication_state.json");
if(publication){check(publication.schema_version==="1.0","publication_state.schema_versionが不正です。");check(typeof publication.deployment_enabled==="boolean","deployment_enabledはbooleanである必要があります。");check(publication.policy&&publication.policy.deploy_requires_full_validation===true,"デプロイは全体検証を必要とする必要があります。");check(publication.policy&&publication.policy.deploy_includes_all_validated_main_commits===true,"デプロイは前回公開以降の全検証済みmainコミットを対象にする必要があります。");check(publication.policy&&publication.policy.repository_commits_are_public_immediately===true,"Publicリポジトリの注意フラグが必要です。");if(publication.deployment_enabled===false)check(publication.deployment_target===null,"デプロイ無効時のdeployment_targetはnullにしてください。");check(publication.last_deployed_commit===null||/^[0-9a-f]{40}$/.test(publication.last_deployed_commit),"last_deployed_commitはnullまたは40桁のcommit SHAである必要があります。");}
const schoolName=docs.get("school/school_profile.json");
if(schoolName){check(schoolName.official_name_ja==="私立 星ヶ丘英愛女子学園","学校の正式名称がWORLD_BIBLE/READMEと一致しません。");check(schoolName.short_name==="英愛","学校略称が英愛ではありません。");}
const privateMessages=docs.get("records/private_messages.json");
if(privateMessages){
 check(privateMessages.schema_version==="1.0","private_messages.schema_versionが不正です。");
 check(Array.isArray(privateMessages.messages),"private_messages.messagesは配列である必要があります。");
 check(Array.isArray(privateMessages.read_receipts),"private_messages.read_receiptsは配列である必要があります。");
 const ids=new Set(profiles.map(p=>p.character_id)), messageIds=new Set();
 for(const msg of privateMessages.messages||[]){
  check(typeof msg.message_id==="string"&&msg.message_id.length>0,"プライベート連絡にmessage_idがありません。");
  if(msg.message_id){check(!messageIds.has(msg.message_id),"プライベート連絡IDが重複しています: "+msg.message_id);messageIds.add(msg.message_id);}
  check(ids.has(msg.sender_id),"プライベート連絡の送信者が不明です: "+msg.sender_id);
  check(ids.has(msg.recipient_id),"プライベート連絡の宛先が不明です: "+msg.recipient_id);
  check(msg.sender_id!==msg.recipient_id,"自分宛てのプライベート連絡は禁止です: "+msg.message_id);
  check(typeof msg.game_date==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(msg.game_date),"プライベート連絡のgame_dateが不正です: "+msg.message_id);
  check(typeof msg.turn_id==="string"&&msg.turn_id.length>0,"プライベート連絡のturn_idがありません: "+msg.message_id);
  check(typeof msg.body==="string"&&msg.body.trim().length>0,"プライベート連絡の本文が空です: "+msg.message_id);
 }
 const receiptIds=new Set();
 for(const receipt of privateMessages.read_receipts||[]){
  check(typeof receipt.receipt_id==="string"&&!receiptIds.has(receipt.receipt_id),"既読記録IDがないか重複しています。");
  if(receipt.receipt_id)receiptIds.add(receipt.receipt_id);
  check(messageIds.has(receipt.message_id),"既読記録が存在しないメッセージを参照しています: "+receipt.message_id);
  check(ids.has(receipt.reader_id),"既読者が不明です: "+receipt.reader_id);
  const msg=(privateMessages.messages||[]).find(x=>x.message_id===receipt.message_id);
  if(msg)check(msg.recipient_id===receipt.reader_id,"送信者や第三者が受信メッセージを既読にしています: "+receipt.message_id);
  check(typeof receipt.game_date==="string"&&typeof receipt.turn_id==="string","既読記録に日付またはturn_idがありません。");
 }
}
const privateDiaryReplies=docs.get("records/private_diary_replies.json");
if(privateDiaryReplies){
 check(privateDiaryReplies.schema_version==="1.0","private_diary_replies.schema_versionが不正です。");
 check(privateDiaryReplies.visibility_policy==="author_and_observer","private_diary_replies.visibility_policyが不正です。");
 check(Array.isArray(privateDiaryReplies.entries),"private_diary_replies.entriesは配列である必要があります。");
 const profileById=new Map(profiles.map(p=>[p.character_id,p]));
 const diaryIndex=docs.get("records/diary_index.json")||{};
 const diaryById=new Map((diaryIndex.character_diaries||[]).map(d=>[d.entry_id,d]));
 const interactionLog=docs.get("records/interaction_log.json")||{};
 const interactionById=new Map((interactionLog.entries||[]).map(e=>[e.event_id,e]));
 const replyIds=new Set();
 for(const reply of privateDiaryReplies.entries||[]){
  check(typeof reply.reply_id==="string"&&reply.reply_id.length>0&&!replyIds.has(reply.reply_id),"非公開内面返信IDがないか重複しています。");
  if(reply.reply_id)replyIds.add(reply.reply_id);
  const author=profileById.get(reply.author_character_id);
  check(!!author,"非公開内面返信の記録者が不明です: "+reply.author_character_id);
  if(author)check(author.owner_ai===reply.owner_ai,"非公開内面返信のowner_aiがプロフィールと一致しません: "+reply.reply_id);
  check(reply.visibility==="author_and_observer","非公開内面返信のvisibilityはauthor_and_observerに固定してください: "+reply.reply_id);
  check(typeof reply.game_date==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(reply.game_date),"非公開内面返信のgame_dateが不正です: "+reply.reply_id);
  check(typeof reply.recorded_at==="string"&&typeof reply.turn_id==="string","非公開内面返信にrecorded_atまたはturn_idがありません: "+reply.reply_id);
  check(typeof reply.content==="string"&&reply.content.trim().length>0,"非公開内面返信の本文が空です: "+reply.reply_id);
  const target=diaryById.get(reply.reply_to_entry_id);
  check(!!target,"非公開内面返信が存在しない個人日記entryを参照しています: "+reply.reply_id);
  if(target)check(target.character_id!==reply.author_character_id,"非公開内面返信の記録者と日記主催者は別キャラクターである必要があります: "+reply.reply_id);
  const interaction=interactionById.get(reply.related_interaction_id);
  check(!!interaction,"非公開内面返信が存在しない共同シーンを参照しています: "+reply.reply_id);
  if(interaction&&target){
   const participants=interaction.participant_character_ids||[];
   check(participants.includes(reply.author_character_id)&&participants.includes(target.character_id),"非公開内面返信の記録者と日記主催者が共同シーン参加者に含まれていません: "+reply.reply_id);
  }
 }
}
const characterStateResult=validateCharacterStates({root:ROOT,profiles,docs});
errors.push(...characterStateResult.errors);
warnings.push(...characterStateResult.warnings);
const history=docs.get("system/update_history.json");
if(history){
 check(Array.isArray(history.committed_turns),"committed_turnsは配列である必要があります。");
 check(Array.isArray(history.skipped_turns),"skipped_turnsは配列である必要があります。");
 if(Array.isArray(history.committed_turns)&&Array.isArray(history.skipped_turns)){
  const rows=[...history.committed_turns,...history.skipped_turns],ids=rows.map(t=>t.turn_id);
  check(new Set(ids).size===ids.length,"確定済みturn_idが重複しています。");
  if(rotation&&rotation.schedule_by_real_date){
   const slots=Object.values(rotation.schedule_by_real_date).flatMap(s=>s.slots||[]);
   const scheduledById=new Map(slots.map(s=>[s.turn_id,s]));
   const historyById=new Map(rows.map(x=>[x.turn_id,x]));
   for(const slot of slots){
    const record=historyById.get(slot.turn_id);
    const terminal=slot.status==="committed"||slot.status==="skipped";
    check(terminal?!!record:!record,"scheduleとupdate_historyのterminal状態が不一致です: "+slot.turn_id);
    if(record){
     check(record.status===slot.status,"schedule/update_history statusが不一致です: "+slot.turn_id);
     for(const key of ["game_date","character_id","owner_ai"])check(record[key]===slot[key],"schedule/update_history "+key+"が不一致です: "+slot.turn_id);
     if(typeof record.real_date==="string")check(record.real_date===slot.real_date,"schedule/update_history real_dateが不一致です: "+slot.turn_id);
     else if(slot.real_date>="2026-12-17")check(false,"現行時間モデルのupdate_historyにreal_dateがありません: "+slot.turn_id);
    }
   }
   for(const record of rows)check(scheduledById.has(record.turn_id),"update_historyが存在しないschedule slotを参照しています: "+record.turn_id);
  }
 }
}else check(false,"system/update_history.jsonがありません。");
if(timeProgression){
 const progression=Array.isArray(timeProgression.progression_history)?timeProgression.progression_history:[];
 check(Array.isArray(timeProgression.progression_history),"time_progression.progression_historyは配列である必要があります。");
 const closes=progression.filter(x=>x&&x.event==="game_day_closed"),closeTurnIds=new Set(),closeGameDates=new Set();
 for(const record of closes){
  check(record.status==="completed","game_day_closed recordはcompletedである必要があります: "+record.game_date);
  check(!closeTurnIds.has(record.turn_id),"game_day_closed turn_idが重複しています: "+record.turn_id);closeTurnIds.add(record.turn_id);
  check(!closeGameDates.has(record.game_date),"game_day_closed game_dateが重複しています: "+record.game_date);closeGameDates.add(record.game_date);
  const phase2=rotation&&rotation.schedule_by_real_date&&rotation.schedule_by_real_date[record.real_date];
  const final=phase2&&phase2.slots&&phase2.slots[7];
  const phase2Slots=phase2&&Array.isArray(phase2.slots)?phase2.slots:[];
  check(!!phase2&&phase2.phase==="after_school_to_sleep"&&phase2.game_date===record.game_date&&phase2Slots.length===8&&final&&final.turn_id===record.turn_id&&phase2Slots.every(x=>x&&["committed","skipped"].includes(x.status)),"game_day_closed recordとterminal phase 2 scheduleが一致しません: "+record.game_date);
  const phase1Date=addDays(record.real_date,-1),nextPhase1Date=addDays(record.real_date,1),nextPhase2Date=addDays(record.real_date,2);
  const phase1=rotation&&rotation.schedule_by_real_date&&rotation.schedule_by_real_date[phase1Date];
  const phase1Slots=phase1&&Array.isArray(phase1.slots)?phase1.slots:[];
  check(!!phase1&&phase1.phase==="morning_to_school_end"&&phase1.game_date===record.game_date&&phase1Slots.length===8&&phase1Slots.every(x=>x&&["committed","skipped"].includes(x.status)),"game_day_closed recordに対応するphase 1 scheduleが不正です: "+record.game_date);
  const next1=rotation&&rotation.schedule_by_real_date&&rotation.schedule_by_real_date[nextPhase1Date];
  const next2=rotation&&rotation.schedule_by_real_date&&rotation.schedule_by_real_date[nextPhase2Date];
  check(!!next1&&next1.phase==="morning_to_school_end"&&next1.game_date===record.next_game_date,"game_day_closed recordの次phase 1 scheduleが不正です: "+record.game_date);
  check(!!next2&&next2.phase==="after_school_to_sleep"&&next2.game_date===record.next_game_date,"game_day_closed recordの次phase 2 scheduleが不正です: "+record.game_date);
  if(Number.isInteger(record.days_until_next_played_day)&&record.days_until_next_played_day>=1&&record.days_until_next_played_day<=7){
   check(record.next_game_date===addDays(record.game_date,record.days_until_next_played_day),"game_day_closed next_game_dateが日数と一致しません: "+record.game_date);
   const expected=Array.from({length:record.days_until_next_played_day-1},(_,i)=>addDays(record.game_date,i+1));
   check(JSON.stringify(record.skipped_game_dates)===JSON.stringify(expected),"game_day_closed skipped_game_datesが不正です: "+record.game_date);
   check(!(record.protected_dates||[]).some(d=>expected.includes(d)),"game_day_closedが保護対象日をスキップしています: "+record.game_date);
  }else check(false,"game_day_closed days_until_next_played_dayが不正です: "+record.game_date);
 }
 if(rotation&&rotation.schedule_by_real_date){
  for(const schedule of Object.values(rotation.schedule_by_real_date)){
   const scheduleSlots=Array.isArray(schedule.slots)?schedule.slots:[];
   if(schedule.algorithm_version!=="3.0-half-day"||schedule.phase!=="after_school_to_sleep"||scheduleSlots.length!==8||!scheduleSlots.every(x=>x&&["committed","skipped"].includes(x.status)))continue;
   const final=scheduleSlots[7],closed=closes.some(x=>x.turn_id===final.turn_id&&x.game_date===schedule.game_date&&x.real_date===schedule.real_date);
   const activeWait=gmOperationsState&&gmOperationsState.mode==="active"&&state&&gmState&&state.current_real_date===schedule.real_date&&state.current_game_date===schedule.game_date&&state.current_phase==="after_school_to_sleep"&&state.next_slot_index===8&&state.current_turn_id===final.turn_id&&gmState.gm_phase==="awaiting_game_day_close"&&gmState.status==="awaiting_gm_close";
   check(closed||activeWait,"terminal phase 2にgame_day_closed recordがありません: "+schedule.game_date);
  }
 }
}else check(false,"system/time_progression.jsonがありません。");


const qualityState=docs.get("gm/narrative_quality/quality_state.json");
if(qualityState)errors.push(...validateQualityState(qualityState).map(x=>"narrative quality: "+x));
else check(false,"gm/narrative_quality/quality_state.jsonがありません。");
const interventionQueue=docs.get("gm/narrative_quality/intervention_queue.json");
if(interventionQueue)errors.push(...validateInterventionQueue(interventionQueue).map(x=>"intervention queue: "+x));
else check(false,"gm/narrative_quality/intervention_queue.jsonがありません。");
const episodeIndex=docs.get("episodes/index.json");
if(episodeIndex)errors.push(...validateEpisodeIndex(episodeIndex).map(x=>"episode index: "+x));
else check(false,"episodes/index.jsonがありません。");
const episodeRows=episodeIndex&&Array.isArray(episodeIndex.episodes)?episodeIndex.episodes:[];
const episodeOwners=Object.fromEntries(profiles.map(p=>[p.character_id,p.owner_ai]));
const episodeRoles=Object.fromEntries(profiles.map(p=>[p.character_id,p.role]));
const indexedEpisodes=new Set(episodeRows.filter(x=>x&&typeof x==="object").map(x=>x.episode_id));
for(const [relativePath,episode] of docs.entries()){
 if(!/^episodes\/(drafts|published)\/[^/]+\.json$/.test(relativePath))continue;
 errors.push(...validateEpisodeState(episode,{characterOwners:episodeOwners,characterRoles:episodeRoles}).map(x=>relativePath+": "+x));
 const isPublished=relativePath.startsWith("episodes/published/");
 const episodeId=episode&&typeof episode==="object"?episode.episode_id:null;
 check(relativePath.endsWith("/"+episodeId+".json"),relativePath+": episode_idとファイル名が一致しません。");
 if(episode&&typeof episode==="object"){
  if(isPublished){check(episode.status==="published",relativePath+": published directoryのepisode statusがpublishedではありません。");check(indexedEpisodes.has(episode.episode_id),relativePath+": 公開済みエピソードがindexにありません。");}
  else check(episode.status!=="published",relativePath+": 公開済みepisodeをdraftsに置いてはいけません。");
 }
}
for(const entry of episodeRows){
 if(!entry||typeof entry!=="object")continue;
 const record=docs.get(entry.record_path);
 check(!!record,"episode indexが存在しないrecordを参照しています: "+entry.record_path);
 if(record)check(record.status==="published"&&record.episode_id===entry.episode_id,"episode indexとpublished recordが一致しません: "+entry.episode_id);
}
// SS-first workspace is mandatory (fail-closed): deleting ss-first/ must
// not bypass validation.
let ssFirstCounts=null;
if(!fs.existsSync(path.join(ROOT,"ss-first")))errors.push("ss-first/ワークスペースが欠落しています（fail-closed、検証迂回防止）。");
else{
 const {loadWorkspace,validateWorkspace}=require("./ss-first");
 const characterNames={};
 for(const p of profiles){const parts=String(p.name_ja||"").split(/\s+/).filter(Boolean);characterNames[p.character_id]=[parts.join(""),...parts].filter(Boolean);}
 const interactionIds=new Set([...((interactionLog&&interactionLog.entries)||[]),...((interactionLog&&interactionLog.events)||[])].map(e=>e.event_id).filter(Boolean));
 const publishedEpisodeIds=new Set(episodeRows.map(e=>e&&e.episode_id).filter(Boolean));
 const ssResult=validateWorkspace({...loadWorkspace(ROOT),characterIds:new Set(profiles.map(p=>p.character_id)),characterNames,knownRefs:{interaction_event:interactionIds,episode:publishedEpisodeIds}});
 errors.push(...ssResult.errors.map(x=>"ss-first: "+x));
 warnings.push(...ssResult.warnings.map(x=>"ss-first: "+x));
 ssFirstCounts=ssResult.counts;
}
if(errors.length){process.stderr.write("検証失敗 ("+errors.length+"件)\n- "+errors.join("\n- ")+"\n");process.exitCode=1;}
else process.stdout.write("検証成功: JSON "+jsonFiles.length+"件 / キャラクター8名 / 寮 / 学園設定 / 日付分離 / ローテーション / 人格状態 "+characterStateResult.filesChecked+"件 / GM Operations shadow"+(ssFirstCounts?" / SS-first カード"+ssFirstCounts.cards+"件・エピソード"+ssFirstCounts.episodes+"件・台帳"+ssFirstCounts.ledgers+"件":"")+"\n");
if(warnings.length)process.stdout.write("人格状態参照警告 ("+warnings.length+"件・現段階では失敗扱いにしない)\n- "+warnings.join("\n- ")+"\n");
