import { APP_IDS, BRANCH_ONLY, createReportStore, monitorAuthorized } from './monitor-contract.js';
import { getBranchSnapshots } from './command-centre.js';

// Separate credential only permits aggregate report metadata and report upload.
// No administrator session, business data, account identities or database writes.
export function installExternalMonitor(app,pool,presenceAdmin,{key=process.env.WORKSPACE_MONITOR_KEY,store=createReportStore()}={}){
 const authorize=(req,res,next)=>monitorAuthorized(req.headers.authorization,key)?next():res.sendStatus(401);
 app.get('/api/monitor/branches',authorize,async(req,res)=>{
  try{
   const {apps}=await getBranchSnapshots(pool);
   res.json({apps:apps.filter(a=>APP_IDS.includes(a.app_id)).map(a=>({
    app_id:a.app_id, status:BRANCH_ONLY.has(APP_IDS.indexOf(a.app_id))?a.branch_status:'not_applicable'
   }))});
  }catch{res.sendStatus(503)}
 });
 app.post('/api/monitor/report',authorize,(req,res)=>res.sendStatus(store.accept(req.body)?204:400));
 app.get('/api/admin/presence/command-tests',presenceAdmin,(req,res)=>res.json({...store.read(),configured:typeof key==='string'&&key.length>=32,observed_at:new Date().toISOString()}));
}
