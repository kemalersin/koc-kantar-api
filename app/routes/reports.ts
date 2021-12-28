import { Router } from "restify-router";

import * as shipments from "../controllers/reports/shipments.controller";
import * as followUps from "../controllers/reports/follow-ups.controller";

const router = new Router();

router.get("/reports/shipments", shipments.query());
router.get("/reports/follow-ups", followUps.query());
router.post("/reports/cancel/:dispatchNr", shipments.cancel());
router.post("/reports/close/:orderRef", followUps.close());

export default router;