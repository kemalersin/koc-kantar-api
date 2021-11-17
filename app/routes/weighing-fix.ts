import { Router } from "restify-router";

import * as weighingFixes from "../controllers/weighing-fixes.controller";

const router = new Router();

router.get("/weighing-fixes", weighingFixes.query());
router.get("/weighing-fixes/count", weighingFixes.getCount());
router.post("/weighing-fixes", weighingFixes.fix());
router.put("/weighing-fixes/:id", weighingFixes.update());

export default router;