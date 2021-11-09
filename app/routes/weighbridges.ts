import { Router } from "restify-router";

import * as weighbridges from "../controllers/weighbridges.controller";

const router = new Router();

router.get("/weighbridges", weighbridges.query());
router.get("/weighbridges/:id", weighbridges.detail());
router.post("/weighbridges/set-weight", weighbridges.setWeight());
router.post("/weighbridges", weighbridges.insert());
router.put("/weighbridges/:id", weighbridges.update());
router.del("/weighbridges/:id", weighbridges.remove());

export default router;