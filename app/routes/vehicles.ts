import { Router } from "restify-router";

import * as vehicles from "../controllers/vehicles.controller";

const router = new Router();

router.post("/vehicles", vehicles.insert());
router.put("/vehicles/:id", vehicles.update());

export default router;