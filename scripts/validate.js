#!/usr/bin/env node
"use strict";
const fs=require("node:fs"),path=require("node:path");
const {CHARACTERS,addDays,validateSchedule}=require("./rotation");
const ROOT=path.resolve(__dirname,".."),errors=[],jsonFiles=[];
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
check(counts.ChatGPT===3&&counts.Muse===3&&counts.Grok===1,"生徒担当配分はChatGPT 3名、Muse 3名、Grok 1名が必要です。");
check(teachers[0]&&teachers[0].owner_ai==="ChatGPT","教師担当はChatGPTである必要があります。");
const rooms=docs.get("dormitory/room_assignments.json");
if(rooms){const residents=rooms.rooms.flatMap(r=>r.residents);check(residents.length===7,"寮の居住生徒は合計7名必要です。");check(new Set(residents).size===residents.length,"寮の部屋割りに重複があります。");const expected=new Set(students.map(p=>p.character_id));check(residents.every(id=>expected.has(id)),"寮に未知の人物が割り当てられています。");check([...expected].every(id=>residents.includes(id)),"寮に未割当の生徒がいます。");for(const room of rooms.rooms)check(room.residents.length<=room.capacity,room.id+" の定員を超えています。");}
const matrix=docs.get("relationships/relationship_matrix.json");
if(matrix){check(Array.isArray(matrix.directional_relationships),"関係性はdirectional_relationships配列で管理してください。");check(Array.isArray(matrix.dimensions)&&matrix.dimensions.length===6,"関係性の6次元定義がありません。");}
const state=docs.get("system/world_state.json"),rotation=docs.get("system/rotation_schedule.json");
if(state){check(state.turns_per_real_day===8&&state.game_days_per_real_day===8,"1日8ターンの設定が一致しません。");check(state.date_advances_only_after_commit===true,"コミット後のみ日付を進める設定が必要です。");check(state.start_date==="2026-04-01","ゲーム内開始日は2026-04-01である必要があります。");check(typeof state.current_real_date==="string","current_real_dateがありません。");check(typeof state.current_game_date==="string","current_game_dateがありません。");}
if(rotation){
 check(rotation.constraints.max_consecutive_same_ai===2,"ローテーション連続上限が2ではありません。");
 check(rotation.constraints.one_game_day_per_slot===true,"1slot=1ゲーム日設定がありません。");
 const entries=Object.entries(rotation.schedule_by_real_date||{}).sort(([a],[b])=>a.localeCompare(b));
 let priorOwner=null,priorGameDate=null;
 for(const [realDate,entry] of entries){
  for(const msg of validateSchedule(entry,realDate))errors.push(realDate+": "+msg);
  if(entry.previous_day_last_owner!==priorOwner)errors.push(realDate+": previous_day_last_ownerが直前の日程と一致しません。");
  if(priorGameDate){try{if(entry.first_game_date!==addDays(priorGameDate,1))errors.push(realDate+": 前日程からgame_dateが連続していません。");}catch(e){errors.push(realDate+": "+e.message);}}
  priorOwner=entry.slots&&entry.slots.length?entry.slots[entry.slots.length-1].owner_ai:null;
  priorGameDate=entry.last_game_date||null;
 }
 if(state&&entries.length){const entry=rotation.schedule_by_real_date[state.current_real_date];check(!!entry,"current_real_dateに対応するローテーションがありません。");if(entry){const slot=entry.slots[state.next_slot_index];check(!!slot,"next_slot_indexに対応するslotがありません。");if(slot){check(slot.game_date===state.current_game_date,"world_state.current_game_dateと次slotのgame_dateが一致しません。");check(slot.turn_id===entry.real_date+":slot-"+String(state.next_slot_index+1).padStart(2,"0"),"world_stateと次slotのturn_idが一致しません。");}}}
}
const school=docs.get("school/school_profile.json");check(!!school,"school/school_profile.jsonがありません。");
if(school){check(school.school_type==="小規模な私立全寮制女子校","学校種別が基本設定と一致しません。");check(school.location&&school.location.city_status==="fictional","舞台都市は架空設定であることを明示してください。");}
const campus=docs.get("school/campus_map.json"),facilities=docs.get("school/facilities.json");
check(!!campus,"school/campus_map.jsonがありません。");check(!!facilities&&Array.isArray(facilities.facilities),"school/facilities.jsonまたは施設配列がありません。");
if(campus&&facilities){const ids=new Set(facilities.facilities.map(f=>f.id));for(const pair of campus.adjacency||[])check(ids.has(pair[0])&&ids.has(pair[1]),"campus_mapに未知の施設IDがあります: "+pair.join(" / "));}
const publication=docs.get("system/publication_state.json");
if(publication){check(publication.schema_version==="1.0","publication_state.schema_versionが不正です。");check(typeof publication.deployment_enabled==="boolean","deployment_enabledはbooleanである必要があります。");check(publication.policy&&publication.policy.grok_may_deploy===false,"Grokのデプロイは禁止する必要があります。");check(publication.policy&&publication.policy.deploy_only_during_non_grok_turn===true,"デプロイはGrok以外のターンに限定する必要があります。");check(publication.policy&&publication.policy.deploy_includes_all_validated_main_commits===true,"デプロイは前回公開以降の全検証済みmainコミットを対象にする必要があります。");check(publication.policy&&publication.policy.repository_commits_are_public_immediately===true,"Publicリポジトリの注意フラグが必要です。");if(publication.deployment_enabled===false)check(publication.deployment_target===null,"デプロイ無効時のdeployment_targetはnullにしてください。");check(publication.last_deployed_commit===null||/^[0-9a-f]{40}$/.test(publication.last_deployed_commit),"last_deployed_commitはnullまたは40桁のcommit SHAである必要があります。");}
const history=docs.get("system/update_history.json");
if(history){check(Array.isArray(history.committed_turns),"committed_turnsは配列である必要があります。");if(Array.isArray(history.committed_turns)){const ids=history.committed_turns.map(t=>t.turn_id);check(new Set(ids).size===ids.length,"確定済みturn_idが重複しています。");}}
if(errors.length){process.stderr.write("検証失敗 ("+errors.length+"件)\n- "+errors.join("\n- ")+"\n");process.exitCode=1;}
else process.stdout.write("検証成功: JSON "+jsonFiles.length+"件 / キャラクター8名 / 寮 / 学園設定 / 日付分離 / ローテーション\n");
