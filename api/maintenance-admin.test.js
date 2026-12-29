import test from "node:test";
import assert from "node:assert/strict";
import {createMaintenanceProxy} from "./maintenance-admin.js";
function response(){return {statusCode:200,status(code){this.statusCode=code;return this},json(body){this.body=body;return this}}}
const env={MAINTENANCE_CONTROL_ENABLED:"true",MAINTENANCE_CONTROL_URL:"https://test.example/v1/control",MAINTENANCE_CONTROL_KEY:"a".repeat(40)};
test("unconfigured proxy cannot issue control calls",async()=>{
 const res=response();await createMaintenanceProxy({env:{},equalPassword:()=>true,fetchImpl:()=>assert.fail("unexpected fetch")})({method:"GET"},res);assert.equal(res.statusCode,503);
});
test("password is required; backend key and password never reach client or gateway body",async()=>{
 let sent;const fetchImpl=async(url,options)=>{sent={url,options};return Response.json({revision:1,effective:{},audit:[]})};
 const p=createMaintenanceProxy({env,equalPassword:p=>p==="confirmed",fetchImpl});
 const res=response();await p({method:"POST",body:{password:"bad"}},res);assert.equal(res.statusCode,403);assert.equal(sent,undefined);
 const ok=response();await p({method:"POST",body:{password:"confirmed",scope:"all",enabled:true,revision:0}},ok);assert.equal(ok.statusCode,200);assert.equal(sent.options.headers.Authorization,"Bearer "+env.MAINTENANCE_CONTROL_KEY);assert.equal(JSON.parse(sent.options.body).password,undefined);assert.equal(sent.options.redirect,"error");assert.equal(JSON.stringify(ok.body).includes(env.MAINTENANCE_CONTROL_KEY),false);
});
