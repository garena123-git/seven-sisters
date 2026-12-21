"use strict";
const {validateSchedule}=require("./rotation");
const {validateInteractionLog,validateDayPlanCommitments}=require("./continuity");
const T=["06:00","08:00","10:00","12:00","14:00","16:00","18:00","20:00"],O=["ChatGPT","Muse","ChatGPT","Muse","Muse","ChatGPT","Muse","ChatGPT"],C=["student_A","student_D","student_B","student_G","student_E","student_C","student_F","teacher_T1"],K=new Set(["phase1_preflight","phase2_preflight","midpoint_review","game_day_close"]),F=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Tokyo",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
const date=s=>{if(typeof s!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(s)||new Date(s+"T00:00:00Z").toISOString().slice(0,10)!==s)throw Error("invalid date: "+s);};
const add=(s,n)=>{date(s);const d=new Date(s+"T00:00:00Z");d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);};
const min=s=>{if(typeof s!=="string"||!/^([01]\d|2[0-3]):[0-5]\d$/.test(s))throw Error("invalid time: "+s);const p=s.split(":").map(Number);return p[0]*60+p[1];};
function jst(v){if(v&&typeof v==="object"&&v.real_date&&v.time_jst){date(v.real_date);min(v.time_jst);return {real_date:v.real_date,time_jst:v.time_jst};}if(typeof v!=="string"||!Number.isFinite(Date.parse(v)))throw Error("invalid now");const p=Object.fromEntries(F.formatToParts(new Date(v)).map(x=>[x.type,x.value]));return {real_date:p.year+"-"+p.month+"-"+p.day,time_jst:p.hour+":"+p.minute};}
const cid=(t,d)=>{if(!K.has(t))throw Error("invalid checkpoint type");date(d);return t+":"+d;};
function validateOperationsState(s){
 const e=[];
 if(!s||typeof s!=="object"||Array.isArray(s))return ["invalid operations_state"];
 if(s.schema_version!=="1.0")e.push("invalid schema_version");
 if(!["shadow","active"].includes(s.mode))e.push("invalid mode");
 if(s.timezone!=="Asia/Tokyo")e.push("invalid timezone");
 if(!s.schedule_jst||s.schedule_jst.preflight!=="04:00"||s.schedule_jst.review!=="22:00")e.push("invalid schedule_jst");
 const expected=s.mode==="active"?[true,true,true,true,false]:[false,false,false,false,false],g=s.guardrails||{};
 ["may_commit","may_write_world_state","may_finalize_slots","may_advance_game_date","may_write_character_records"].forEach((k,i)=>{if(g[k]!==expected[i])e.push("guardrails."+k+" mismatch");});
 const c=s.cutover_criteria||{};
 if(!Number.isInteger(c.minimum_complete_game_days)||c.minimum_complete_game_days<1)e.push("invalid minimum_complete_game_days");
 ["require_phase1_preflight","require_phase2_preflight","require_midpoint_review","require_game_day_close","zero_unexplained_cursor_mismatches","existing_chatgpt_slots_remain_authoritative_during_shadow"].forEach(k=>{if(c[k]!==true)e.push("cutover_criteria."+k+" must be true");});
 try{date(s.shadow_started_real_date);}catch(x){e.push("invalid shadow_started_real_date");}
 if(typeof s.note!=="string"||!s.note.trim())e.push("missing note");
 if(!Array.isArray(s.completed_checkpoints))e.push("invalid checkpoint ledger");
 else{
  const ids=new Set();
  for(const x of s.completed_checkpoints){
   if(!x||typeof x!=="object"){e.push("invalid checkpoint item");continue;}
   try{if(x.id!==cid(x.type,x.game_date))e.push("checkpoint id mismatch");}catch(z){e.push(z.message);}
   if(ids.has(x.id))e.push("duplicate checkpoint "+x.id);
   ids.add(x.id);
   try{date(x.real_date);}catch(z){e.push("invalid checkpoint real_date");}
   if(typeof x.recorded_at!=="string"||!x.recorded_at.trim())e.push("missing checkpoint recorded_at");
  }
 }
 return e;
}
function addCheckpoint(s,c,at){const e=validateOperationsState(s);if(e.length)throw Error(e.join("; "));const id=cid(c.type,c.game_date);if(s.completed_checkpoints.some(x=>x.id===id))throw Error("checkpoint duplicate");date(c.real_date);if(!at)throw Error("recorded_at required");return {...s,completed_checkpoints:[...s.completed_checkpoints,{id,type:c.type,game_date:c.game_date,real_date:c.real_date,recorded_at:at}]};}
const term=s=>Array.isArray(s)&&s.length===8&&s.every(x=>x.status==="committed"||x.status==="skipped");
function expired(r,v){const n=jst(v),m=min(n.time_jst),a=[];for(const [d,s] of Object.entries(r.schedule_by_real_date||{}))for(const x of s.slots||[])if(x.status==="pending"&&(d<n.real_date||(d===n.real_date&&m>=min(x.time_jst)+60)))a.push({real_date:d,game_date:x.game_date,turn_id:x.turn_id,slot_index:x.slot_index,time_jst:x.time_jst,owner_ai:x.owner_ai,character_id:x.character_id});return a.sort((a,b)=>a.real_date.localeCompare(b.real_date)||a.slot_index-b.slot_index);}
function runtime(a){
 const e=[],w=a.worldState,g=a.gmCurrentState,r=a.rotationSchedule,t=a.timeProgression;
 if(!w||!g||!r||!t)return ["missing runtime state"];
 ["current_real_date","current_game_date","current_phase","next_slot_index","current_turn_id"].forEach(k=>{if(w[k]!==g[k])e.push("cursor mismatch "+k);});
 if(!Array.isArray(t.progression_history))e.push("progression_history missing or invalid");
 const x=r.migration||{},y=t.migration||{};
 if(x.status!=="active"||y.status!=="active"||x.pending_legacy_turn_id!==null||y.pending_legacy_turn_id!==null||x.legacy_closed_turn_id!=="2026-12-17:slot-08"||y.legacy_closed_turn_id!=="2026-12-17:slot-08"||x.status!==y.status||x.pending_legacy_turn_id!==y.pending_legacy_turn_id||x.legacy_closed_turn_id!==y.legacy_closed_turn_id)e.push("migration mismatch");
 if(r.time_system_version!=="2.0-half-day"||t.time_system_version!==r.time_system_version)e.push("time system mismatch");
 const map=r.schedule_by_real_date||{},s=map[w.current_real_date],ix=w.next_slot_index;
 if(!s)e.push("schedule missing");
 else{
  if(s.real_date!==w.current_real_date)e.push("schedule real_date mismatch");
  if(s.algorithm_version!=="3.0-half-day")e.push("current schedule is not half-day version");
  try{for(const issue of validateSchedule(s,w.current_real_date))e.push("current schedule invalid: "+issue);}catch(err){e.push("current schedule invalid: "+err.message);}
  if(s.game_date!==w.current_game_date||s.phase!==w.current_phase)e.push("schedule date/phase mismatch");
  if(!Number.isInteger(ix)||ix<0||ix>8)e.push("cursor index invalid");
  else if(ix===8){
   const f=s.slots&&s.slots[7];
   if(s.phase!=="after_school_to_sleep"||!term(s.slots)||!f||f.turn_id!==w.current_turn_id)e.push("close sentinel invalid");
   if(g.gm_phase!=="awaiting_game_day_close"||g.status!=="awaiting_gm_close")e.push("close sentinel lifecycle marker invalid");
  }else{
   const q=s.slots&&s.slots[ix];
   if(!q||q.turn_id!==w.current_turn_id||q.game_date!==w.current_game_date)e.push("cursor slot mismatch");
   else if(q.status!=="pending")e.push("cursor slot must be pending");
   for(let i=0;i<ix;i++)if(!s.slots||!s.slots[i]||!["committed","skipped"].includes(s.slots[i].status))e.push("slots before cursor must be terminal");
   for(let i=ix+1;i<8;i++)if(!s.slots||!s.slots[i]||s.slots[i].status!=="pending")e.push("slots after cursor must remain pending");
  }
  if(s.phase==="after_school_to_sleep"){
   const previousDate=add(w.current_real_date,-1),p=map[previousDate];
   if(!p||p.real_date!==previousDate||p.algorithm_version!=="3.0-half-day"||p.phase!=="morning_to_school_end"||p.game_date!==w.current_game_date||!term(p.slots))e.push("phase-2 predecessor handoff invalid");
   else{try{for(const issue of validateSchedule(p,previousDate))e.push("phase-2 predecessor schedule invalid: "+issue);}catch(err){e.push("phase-2 predecessor schedule invalid: "+err.message);}}
   if(ix===0&&(g.gm_phase!=="awaiting_phase_2_slot_01"||g.status!=="ready"))e.push("phase-2 slot-01 handoff marker invalid");
  }
 }
 return e;
}
function closeRec(t,d,id){return ((t&&t.progression_history)||[]).find(x=>x&&x.event==="game_day_closed"&&x.game_date===d&&x.turn_id===id&&x.status==="completed")||null;}
function commitmentErrors(a,plan){if(!a||!a.interactionLog)return ["records/interaction_log.json missing from active planner input"];const v=validateInteractionLog(a.interactionLog);if(v.errors.length)return v.errors;return validateDayPlanCommitments(plan,a.interactionLog);}
function makeSchedule(d,g,p){const n=p==="morning_to_school_end"?1:9;return {real_date:d,first_game_date:g,last_game_date:g,game_date:g,algorithm_version:"3.0-half-day",timezone:"Asia/Tokyo",phase:p,phase_index:n===1?1:2,slots_per_phase:8,slots:T.map((time,i)=>({slot_index:i,game_day_slot_index:n+i,phase_slot_index:i+1,turn_id:d+":slot-"+String(i+1).padStart(2,"0"),real_date:d,game_date:g,time_jst:time,character_id:C[i],owner_ai:O[i],status:"pending"}))};}
function planActiveGMOperations(a){const ve=validateOperationsState(a.operationsState),s=a.operationsState;if(ve.length||s.mode!=="active")return {status:"invalid",mode:s&&s.mode||null,errors:ve.length?ve:["mode is not active"],mutations_permitted:false};const n=jst(a.now),re=runtime(a);if(re.length)return {status:"blocked",mode:"active",now_jst:n,recommended_action:"state_reconciliation_required",errors:re,mutations_permitted:false};const miss=expired(a.rotationSchedule,n);if(miss.length){const x=miss[0],w=a.worldState;if(w.current_turn_id!==x.turn_id||w.current_real_date!==x.real_date||w.next_slot_index!==x.slot_index)return {status:"blocked",mode:"active",now_jst:n,recommended_action:"cursor_reconciliation_required",expired_pending_slots:miss,mutations_permitted:false};return {status:"ready",mode:"active",now_jst:n,recommended_action:"skip_slot",next_operation:x,remaining_expired_count:miss.length,mutations_permitted:true};}const m=min(n.time_jst),pre=m>=180&&m<300,rev=m>=1260&&m<1380;if(!pre&&!rev)return {status:"no_action",mode:"active",now_jst:n,recommended_action:"none",mutations_permitted:false};const sch=(a.rotationSchedule.schedule_by_real_date||{})[n.real_date];if(!sch)return {status:"blocked",mode:"active",now_jst:n,recommended_action:"schedule_reconciliation_required",mutations_permitted:false};if(pre){if(a.worldState.current_real_date!==n.real_date||a.worldState.current_game_date!==sch.game_date||a.worldState.current_phase!==sch.phase||a.worldState.next_slot_index!==0||a.worldState.current_turn_id!==sch.slots[0].turn_id)return {status:"blocked",mode:"active",now_jst:n,recommended_action:"cursor_reconciliation_required",mutations_permitted:false};if(!a.dayPlan||a.dayPlan.status!=="planned"||a.dayPlan.game_date!==sch.game_date)return {status:"blocked",mode:"active",now_jst:n,recommended_action:"day_plan_reconciliation_required",mutations_permitted:false};const ce=commitmentErrors(a,a.dayPlan);if(ce.length)return {status:"blocked",mode:"active",now_jst:n,recommended_action:"commitment_day_plan_reconciliation_required",errors:ce,mutations_permitted:false};const t=sch.phase==="morning_to_school_end"?"phase1_preflight":sch.phase==="after_school_to_sleep"?"phase2_preflight":null;if(!t)return {status:"invalid",errors:["phase invalid"],mutations_permitted:false};const c={id:cid(t,sch.game_date),type:t,game_date:sch.game_date,real_date:n.real_date,phase:sch.phase},done=s.completed_checkpoints.some(x=>x.id===c.id);return {status:done?"already_completed":"ready",mode:"active",now_jst:n,checkpoint:c,recommended_action:done?"none":t,mutations_permitted:!done};}if(sch.phase==="morning_to_school_end"){if(!term(sch.slots))return {status:"blocked",mode:"active",now_jst:n,recommended_action:"await_terminal_slots",mutations_permitted:false};if(!a.dayPlan||a.dayPlan.status!=="planned"||a.dayPlan.game_date!==sch.game_date)return {status:"blocked",mode:"active",now_jst:n,recommended_action:"day_plan_reconciliation_required",mutations_permitted:false};const ce=commitmentErrors(a,a.dayPlan);if(ce.length)return {status:"blocked",mode:"active",now_jst:n,recommended_action:"commitment_day_plan_reconciliation_required",errors:ce,mutations_permitted:false};const c={id:cid("midpoint_review",sch.game_date),type:"midpoint_review",game_date:sch.game_date,real_date:n.real_date,phase:sch.phase},done=s.completed_checkpoints.some(x=>x.id===c.id);return {status:done?"already_completed":"ready",mode:"active",now_jst:n,checkpoint:c,recommended_action:done?"none":"midpoint_review",mutations_permitted:!done,advances_game_date:false};}if(sch.phase!=="after_school_to_sleep")return {status:"invalid",mode:"active",errors:["phase invalid"],mutations_permitted:false};const p1=Object.values(a.rotationSchedule.schedule_by_real_date||{}).find(x=>x.game_date===sch.game_date&&x.phase==="morning_to_school_end"&&x.algorithm_version==="3.0-half-day");if(!p1||!term(p1.slots)||!term(sch.slots))return {status:"blocked",mode:"active",now_jst:n,recommended_action:"await_full_game_day",mutations_permitted:false};const f=sch.slots[7],prev=closeRec(a.timeProgression,sch.game_date,f.turn_id);if(prev&&a.dayPlan&&a.dayPlan.game_date===prev.next_game_date&&a.worldState.current_game_date===prev.next_game_date)return {status:"already_applied",mode:"active",now_jst:n,observed_close:prev,recommended_action:"none",mutations_permitted:false};if(!a.dayPlan||a.dayPlan.status!=="planned"||a.dayPlan.game_date!==sch.game_date)return {status:"blocked",mode:"active",now_jst:n,recommended_action:"day_plan_reconciliation_required",mutations_permitted:false};const ce=commitmentErrors(a,a.dayPlan);if(ce.length)return {status:"blocked",mode:"active",now_jst:n,recommended_action:"commitment_day_plan_reconciliation_required",errors:ce,mutations_permitted:false};if(a.worldState.current_real_date!==n.real_date||a.worldState.current_game_date!==sch.game_date||a.worldState.current_phase!==sch.phase||a.worldState.next_slot_index!==8||a.worldState.current_turn_id!==f.turn_id)return {status:"blocked",mode:"active",now_jst:n,recommended_action:"await_phase2_terminal_cursor",mutations_permitted:false};const c={id:cid("game_day_close",sch.game_date),type:"game_day_close",game_date:sch.game_date,real_date:n.real_date,phase:sch.phase},done=s.completed_checkpoints.some(x=>x.id===c.id);return {status:done?"already_completed":"ready",mode:"active",now_jst:n,checkpoint:c,recommended_action:done?"none":"game_day_close",mutations_permitted:!done,close_requirements:{next_game_date:a.dayPlan.next_played_date,next_phase1_real_date:add(n.real_date,1),next_phase2_real_date:add(n.real_date,2)}};}
function buildSkipTransition(a){const p=planActiveGMOperations(a);if(p.status!=="ready"||p.recommended_action!=="skip_slot")throw Error("skip条件を満たしていません。");if(!Array.isArray(a.updateHistory.skipped_turns)||!a.recordedAt)throw Error("skip record missing");const x=p.next_operation,s=a.rotationSchedule.schedule_by_real_date[x.real_date],slot=s.slots[x.slot_index];if(!slot||slot.status!=="pending"||slot.turn_id!==x.turn_id)throw Error("skip対象不一致");if([...(a.updateHistory.committed_turns||[]),...a.updateHistory.skipped_turns].some(q=>q.turn_id===x.turn_id))throw Error("update_history duplicate");const rs={...a.rotationSchedule,schedule_by_real_date:{...a.rotationSchedule.schedule_by_real_date}};rs.schedule_by_real_date[x.real_date]={...s,slots:s.slots.map((q,i)=>i===x.slot_index?{...q,status:"skipped"}:q)};const sk={turn_id:x.turn_id,real_date:x.real_date,game_date:x.game_date,owner_ai:x.owner_ai,character_id:x.character_id,status:"skipped",reason_code:"ai_execution_unavailable",recorded_at:a.recordedAt,finalized_by:"GM Operations",operational_note:"このslotでは担当キャラクターの行動・内面・出来事を確定していない。休養・自由時間などを作中事実として確定しない。"},hist={...a.updateHistory,skipped_turns:[...a.updateHistory.skipped_turns,sk]};let c;if(x.slot_index<7){const q=rs.schedule_by_real_date[x.real_date].slots[x.slot_index+1];c={current_real_date:x.real_date,current_game_date:x.game_date,current_phase:s.phase,next_slot_index:x.slot_index+1,current_turn_id:q.turn_id,gm_phase:"slot_sequence_in_progress",status:"ready"};}else if(s.phase==="morning_to_school_end"){const d=add(x.real_date,1),q=rs.schedule_by_real_date[d];if(!q||q.phase!=="after_school_to_sleep"||q.game_date!==x.game_date)throw Error("phase2 schedule missing");c={current_real_date:d,current_game_date:x.game_date,current_phase:q.phase,next_slot_index:0,current_turn_id:q.slots[0].turn_id,gm_phase:"awaiting_phase_2_slot_01",status:"ready"};}else if(s.phase==="after_school_to_sleep")c={current_real_date:x.real_date,current_game_date:x.game_date,current_phase:s.phase,next_slot_index:8,current_turn_id:x.turn_id,gm_phase:"awaiting_game_day_close",status:"awaiting_gm_close"};else throw Error("phase invalid");return {rotationSchedule:rs,updateHistory:hist,worldState:{...a.worldState,...c,last_terminal_turn_id:x.turn_id},gmCurrentState:{...a.gmCurrentState,...c,last_terminal_turn_id:x.turn_id},skipped:sk,cursor:c};}
function requiredText(value,label){if(typeof value!=="string"||!value.trim())throw Error(label+" required");return value.trim();}
function validateConfirmedEnvironment(env,gameDate){
 if(!env||typeof env!=="object"||Array.isArray(env))throw Error("confirmedEnvironment required");
 if(env.game_date!==gameDate)throw Error("confirmedEnvironment game_date mismatch");
 for(const k of ["weekday","school_status","student_life","campus_access","weather"])requiredText(env[k],"confirmedEnvironment."+k);
 if(typeof env.classes_scheduled!=="boolean")throw Error("confirmedEnvironment.classes_scheduled must be boolean");
 if(!Array.isArray(env.notes)||env.notes.some(x=>typeof x!=="string"||!x.trim()))throw Error("confirmedEnvironment.notes must be a string array");
 return {...env,notes:[...env.notes]};
}
function buildPreflightTransition(a){
 const p=planActiveGMOperations(a);
 if(p.status!=="ready"||!["phase1_preflight","phase2_preflight"].includes(p.recommended_action))throw Error("preflight条件を満たしていません。");
 if(!a.gmCurrentState||!Array.isArray(a.gmCurrentState.gm_notes))throw Error("gm_notes missing");
 const note=requiredText(a.gmNote,"gmNote"),recordedAt=requiredText(a.recordedAt,"recordedAt");
 const env=validateConfirmedEnvironment(a.confirmedEnvironment,p.checkpoint.game_date);
 if(p.recommended_action==="phase2_preflight"){
  const prior=a.gmCurrentState.confirmed_environment;
  if(!prior||prior.game_date!==p.checkpoint.game_date)throw Error("phase-2 preflight requires same-game-date phase-1 environment");
 }
 const operationsState=addCheckpoint(a.operationsState,p.checkpoint,recordedAt);
 const gmCurrentState={...a.gmCurrentState,confirmed_environment:env,gm_notes:[...a.gmCurrentState.gm_notes,note]};
 return {gmCurrentState,operationsState,checkpoint:p.checkpoint,confirmedEnvironment:env};
}
function buildMidpointReviewTransition(a){
 const p=planActiveGMOperations(a);
 if(p.status!=="ready"||p.recommended_action!=="midpoint_review")throw Error("midpoint review条件を満たしていません。");
 if(!a.gmCurrentState||!Array.isArray(a.gmCurrentState.gm_notes))throw Error("gm_notes missing");
 const note=requiredText(a.reviewNote,"reviewNote"),recordedAt=requiredText(a.recordedAt,"recordedAt");
 const operationsState=addCheckpoint(a.operationsState,p.checkpoint,recordedAt);
 const gmCurrentState={...a.gmCurrentState,gm_notes:[...a.gmCurrentState.gm_notes,note]};
 return {gmCurrentState,operationsState,checkpoint:p.checkpoint};
}
function buildCloseTransition(a){const p=planActiveGMOperations(a);if(p.status!=="ready"||p.recommended_action!=="game_day_close")throw Error("close条件を満たしていません。");const nextCommitmentErrors=commitmentErrors(a,a.nextDayPlan);if(nextCommitmentErrors.length)throw Error("next day_plan commitment mismatch: "+nextCommitmentErrors.join("; "));const n=a.nextDayPlan;if(!n||n.status!=="planned"||n.game_date!==a.dayPlan.next_played_date||!Number.isInteger(n.days_until_next_played_day)||n.days_until_next_played_day<1||n.days_until_next_played_day>7||n.next_played_date!==add(n.game_date,n.days_until_next_played_day))throw Error("next day_plan invalid");const d1=add(p.now_jst.real_date,1),d2=add(p.now_jst.real_date,2),map=a.rotationSchedule.schedule_by_real_date;if(map[d1]||map[d2])throw Error("next phase schedule already exists");const old=map[p.now_jst.real_date],turn=old.slots[7].turn_id;if(closeRec(a.timeProgression,a.dayPlan.game_date,turn))throw Error("close record duplicate");const rec={event:"game_day_closed",real_date:p.now_jst.real_date,game_date:a.dayPlan.game_date,turn_id:turn,status:"completed",next_game_date:n.game_date,days_until_next_played_day:a.dayPlan.days_until_next_played_day,skipped_game_dates:[...(a.dayPlan.skipped_game_dates||[])],reason:a.dayPlan.reason,protected_dates:[...(a.dayPlan.protected_dates||[])],recorded_at:a.recordedAt},s1=makeSchedule(d1,n.game_date,"morning_to_school_end"),s2=makeSchedule(d2,n.game_date,"after_school_to_sleep"),rs={...a.rotationSchedule,schedule_by_real_date:{...map,[d1]:s1,[d2]:s2}},c={current_real_date:d1,current_game_date:n.game_date,current_phase:"morning_to_school_end",next_slot_index:0,current_turn_id:s1.slots[0].turn_id,gm_phase:"awaiting_phase_1_preflight",status:"ready"},tp={...a.timeProgression,progression_history:[...(a.timeProgression.progression_history||[]),rec]},ops=addCheckpoint(a.operationsState,p.checkpoint,a.recordedAt);return {rotationSchedule:rs,worldState:{...a.worldState,...c,last_committed_turn_id:turn,last_terminal_turn_id:turn},gmCurrentState:{...a.gmCurrentState,...c,last_committed_turn_id:turn,last_terminal_turn_id:turn,confirmed_environment:null},timeProgression:tp,dayPlan:n,operationsState:ops,closeRecord:rec,cursor:c,schedules_created:[d1,d2]};}
module.exports={validateOperationsState,expiredSlots:expired,checkpointId:cid,appendCheckpoint:addCheckpoint,runtimeErrors:runtime,planActiveGMOperations,buildSkipTransition,buildPreflightTransition,buildMidpointReviewTransition,buildCloseTransition,makeSchedule,nowJST:jst};