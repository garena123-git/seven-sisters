#!/usr/bin/env node
"use strict";
const CHARACTERS = [
 {id:"student_A",owner:"ChatGPT"},{id:"student_D",owner:"Muse"},
 {id:"student_B",owner:"ChatGPT"},{id:"student_G",owner:"Muse"},
 {id:"student_E",owner:"Muse"},{id:"student_C",owner:"ChatGPT"},
 {id:"student_F",owner:"Muse"},{id:"teacher_T1",owner:"ChatGPT"}
];
const DAILY_SCHEDULE = [
 {time:"06:00",owner:"ChatGPT",character_id:"student_A"},
 {time:"08:00",owner:"Muse",character_id:"student_D"},
 {time:"10:00",owner:"ChatGPT",character_id:"student_B"},
 {time:"12:00",owner:"Muse",character_id:"student_G"},
 {time:"14:00",owner:"Muse",character_id:"student_E"},
 {time:"16:00",owner:"ChatGPT",character_id:"student_C"},
 {time:"18:00",owner:"Muse",character_id:"student_F"},
 {time:"20:00",owner:"ChatGPT",character_id:"teacher_T1"}
];
const ALGORITHM_VERSION="2.0-fixed-order";
const SLOT_WINDOW_MINUTES=60;
function assertDate(v){
 if(typeof v!=="string"||! /^\d{4}-\d{2}-\d{2}$/.test(v))throw new Error("日付はYYYY-MM-DDで指定してください。");
 const d=new Date(v+"T00:00:00.000Z");
 if(!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==v)throw new Error("存在する日付を指定してください: "+v);
}
function addDays(v,n){
 assertDate(v);const d=new Date(v+"T00:00:00.000Z");d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);
}
function timeToMinutes(value){
 if(typeof value!=="string"||! /^([01]\d|2[0-3]):[0-5]\d$/.test(value))throw new Error("時刻はHH:MM形式で指定してください: "+value);
 const [h,m]=value.split(":").map(Number);return h*60+m;
}
function minutesToTime(value){
 if(!Number.isInteger(value)||value<0||value>=24*60)throw new Error("時刻が日付範囲外です: "+value);
 return String(Math.floor(value/60)).padStart(2,"0")+":"+String(value%60).padStart(2,"0");
}
function getSlotWindow(scheduledTime){
 const scheduled=timeToMinutes(scheduledTime);
 const start=scheduled-SLOT_WINDOW_MINUTES,end=scheduled+SLOT_WINDOW_MINUTES;
 if(start<0||end>=24*60)throw new Error("slotの実行許容範囲が日付境界を越えています: "+scheduledTime);
 return {start:minutesToTime(start),end:minutesToTime(end),start_minute:start,end_minute:end,start_inclusive:true,end_exclusive:true};
}
function classifySlotWindow(scheduledTime,nowTime){
 const now=timeToMinutes(nowTime),window=getSlotWindow(scheduledTime);
 if(now<window.start_minute)return "not_open";
 if(now>=window.end_minute)return "expired";
 return "open";
}
function getExpiredPendingSlots(slots,nowTime){
 return slots.filter(slot=>slot.status==="pending"&&classifySlotWindow(slot.time_jst,nowTime)==="expired")
  .slice().sort((a,b)=>a.slot_index-b.slot_index);
}
function generateSchedule(realDate,_previousLastOwner=null,firstGameDate=realDate){
 assertDate(realDate);assertDate(firstGameDate);
 const slots=DAILY_SCHEDULE.map((x,i)=>({slot_index:i,turn_id:realDate+":slot-"+String(i+1).padStart(2,"0"),real_date:realDate,game_date:addDays(firstGameDate,i),time_jst:x.time,character_id:x.character_id,owner_ai:x.owner,status:"pending"}));
 return {real_date:realDate,first_game_date:firstGameDate,last_game_date:slots[7].game_date,algorithm_version:ALGORITHM_VERSION,timezone:"Asia/Tokyo",slots};
}
function validateSchedule(s,expectedRealDate=null){
 const errors=[];if(!s||typeof s!=="object")return ["scheduleがオブジェクトではありません。"];
 if(expectedRealDate&&s.real_date!==expectedRealDate)errors.push("real_dateがキーと一致しません。");
 try{assertDate(s.real_date);assertDate(s.first_game_date);}catch(e){errors.push(e.message);}
 if(!Array.isArray(s.slots)||s.slots.length!==8)return errors.concat(["slotsは8件必要です。"]);
 if(s.timezone!=="Asia/Tokyo")errors.push("timezoneはAsia/Tokyoである必要があります。");
 if(s.algorithm_version!==ALGORITHM_VERSION)errors.push("固定担当順アルゴリズムのバージョンが不正です。");
 const seen=new Set();
 s.slots.forEach((slot,i)=>{const x=DAILY_SCHEDULE[i];
  if(slot.slot_index!==i)errors.push("slot_indexが不正: "+i);
  if(slot.real_date!==s.real_date)errors.push("slot.real_dateが不一致: "+i);
  if(slot.game_date!==addDays(s.first_game_date,i))errors.push("game_dateが連続していません: "+i);
  if(slot.turn_id!==s.real_date+":slot-"+String(i+1).padStart(2,"0"))errors.push("turn_idが不正: "+i);
  const historicalOwner=(i===3&&s.real_date<="2026-12-17")?"Grok":x.owner; // student_G transferred Grok->Muse on 2026-12-17; earlier slots keep the owner of their time.
  if(slot.time_jst!==x.time||slot.owner_ai!==historicalOwner||slot.character_id!==x.character_id)errors.push("固定担当順と一致しません: slot "+(i+1));
  try{getSlotWindow(slot.time_jst);}catch(e){errors.push("slot "+(i+1)+": "+e.message);}
  if(i>0){try{const previous=getSlotWindow(DAILY_SCHEDULE[i-1].time);const current=getSlotWindow(x.time);if(previous.end_minute!==current.start_minute)errors.push("実行許容範囲が連続していません: slot "+(i+1));}catch(e){errors.push(e.message);}}
  if(!["pending","committed","skipped"].includes(slot.status))errors.push("slot statusが不正: "+i);
  if(seen.has(slot.character_id))errors.push("キャラクター重複: "+slot.character_id);seen.add(slot.character_id);
 });
 if(seen.size!==8)errors.push("8人全員が一度ずつ含まれていません。");
 if(s.slots[0].game_date!==s.first_game_date||s.slots[7].game_date!==s.last_game_date)errors.push("日程範囲が不一致です。");
 return errors;
}
if(require.main===module){try{const real=process.argv[2],first=process.argv[4]||real;if(!real)throw new Error("使用法: node scripts/rotation.js REAL_DATE [ignored] [FIRST_GAME_DATE]");const s=generateSchedule(real,null,first),e=validateSchedule(s,real);if(e.length)throw new Error(e.join("\n"));process.stdout.write(JSON.stringify(s,null,2)+"\n");}catch(e){process.stderr.write(e.message+"\n");process.exitCode=1;}}
module.exports={ALGORITHM_VERSION,CHARACTERS,DAILY_SCHEDULE,SLOT_WINDOW_MINUTES,addDays,generateSchedule,validateSchedule,timeToMinutes,minutesToTime,getSlotWindow,classifySlotWindow,getExpiredPendingSlots};
