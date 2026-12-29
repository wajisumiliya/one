// Dedicated maintenance database only. Schema must be provisioned explicitly.
export function createStorage(pool){
 return {
  async get(key){
   if(key!=="state")throw Error("Unknown key");
   const result=await pool.query("SELECT state FROM hasani_maintenance_state WHERE singleton = 1");
   if(result.rows.length!==1)throw Error("Maintenance state not provisioned");
   return result.rows[0].state;
  },
  async transaction(fn){
   const client=await pool.connect();
   try{
    await client.query("BEGIN");
    const result=await client.query("SELECT state FROM hasani_maintenance_state WHERE singleton = 1 FOR UPDATE");
    if(result.rows.length!==1)throw Error("Maintenance state not provisioned");
    let pending=result.rows[0].state;
    const value=await fn({get:async key=>{if(key!=="state")throw Error("Unknown key");return pending},put:async(key,state)=>{if(key!=="state")throw Error("Unknown key");await client.query("UPDATE hasani_maintenance_state SET state = $1::jsonb WHERE singleton = 1",[JSON.stringify(state)]);pending=state}});
    await client.query("COMMIT");
    return value;
   }catch(e){await client.query("ROLLBACK").catch(()=>{});throw e}
   finally{client.release()}
  }
 };
}
