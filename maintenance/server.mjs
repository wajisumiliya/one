import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import pg from "pg";
import {createStorage} from "./storage.mjs";
import {createGateway} from "./render-gateway.mjs";

const {MAINTENANCE_DATABASE_URL,MAINTENANCE_CONTROL_KEY}=process.env;
if(!MAINTENANCE_DATABASE_URL||!MAINTENANCE_CONTROL_KEY||MAINTENANCE_CONTROL_KEY.length<32){
 throw Error("Dedicated maintenance database and control key are required");
}
const pool=new pg.Pool({connectionString:MAINTENANCE_DATABASE_URL,ssl:{rejectUnauthorized:true},max:10,connectionTimeoutMillis:5000,query_timeout:5000});
const storage=createStorage(pool);
await storage.get("state"); // Explicit provisioning only; no automatic schema creation.
const artwork="data:image/webp;base64,"+(await readFile(new URL("./src/maintenance.webp",import.meta.url))).toString("base64");
const server=createServer(createGateway({storage,key:MAINTENANCE_CONTROL_KEY,artwork}));
server.listen(Number(process.env.PORT||3000),"0.0.0.0");
