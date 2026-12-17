import test from "node:test";
import assert from "node:assert/strict";
import {cleanLabel,orderAccountLabel,browserDevice,deviceType,recordPresence,purgePresenceDetails} from "./presence-monitor.js";
test("keeps readable labels and rejects raw UUIDs and credential-shaped labels",()=>{
 assert.equal(cleanLabel(" Employee001 "),"Employee001");
 assert.equal(cleanLabel("name@example.com"),"name@example.com");
 assert.equal(cleanLabel("00000000-0000-4000-8000-000000000008"),null);
 assert.equal(cleanLabel("a".repeat(100)),null);
 assert.equal(cleanLabel("Bearer secret"),null);
 assert.equal(cleanLabel("A\nB"),"AB");
 assert.equal(orderAccountLabel("shop1@hb-order.internal"),"shop1");
});
test("reports only coarse device type",()=>{
 assert.equal(browserDevice("Mozilla/5.0 (Linux; Android 15)"),"Android");
 assert.equal(browserDevice("Dart/3.5 (dart:io)"),"Native app (OS unknown)");
 assert.equal(browserDevice("node"),null);
 assert.equal(deviceType("arbitrary UA"),null);
});
test("upsert uses bound parameters, existing hashed key and inactivity windows",async()=>{
 const calls=[];await recordPresence({query:async(...parts)=>calls.push(parts)},"app","hash",{account:"staff",name:"Example Employee",device:"Android"});
 assert.equal(calls.length,1);
 assert.match(calls[0][0],/ON CONFLICT\(app_id,user_key\)/);
 assert.deepEqual(calls[0][1],["app","hash","staff","Example Employee","Android"]);
 assert.match(calls[0][0],/interval '90 seconds'/);
 assert.match(calls[0][0],/interval '24 hours'/);
});
test("cleanup removes only expired identity metadata, not aggregate timestamps",async()=>{
 let sql;await purgePresenceDetails({query:async q=>{sql=q}});
 assert.match(sql,/account_label=NULL,display_name=NULL,device_type=NULL,active_since=NULL/);
 assert.match(sql,/last_seen<=now\(\)-interval '24 hours'/);
 assert.doesNotMatch(sql,/DELETE|last_seen=NULL/i);
});
