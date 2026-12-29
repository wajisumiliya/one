import artwork from "./maintenance.webp";
import {handleController} from "./controller.mjs";
import {json} from "./policy.mjs";

const ART = "data:image/webp;base64," + btoa(Array.from(new Uint8Array(artwork), b => String.fromCharCode(b)).join(""));
export class MaintenanceController {
  constructor(state,env) { this.storage=state.storage; this.env=env; }
  async fetch(request) {
    return handleController(request,this.storage,this.env.MAINTENANCE_CONTROL_KEY,ART);
  }
}
export default {
  async fetch(request, env) {
    try {
      const object=env.CONTROLLER.get(env.CONTROLLER.idFromName("hasani-one"));
      return await object.fetch(request);
    } catch {
      return json({error:"Maintenance controller unavailable"},503);
    }
  },
};
