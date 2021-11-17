import { Router } from "restify-router";

import * as logs from "../controllers/logs.controller";

const router = new Router();

router.get("/logs/:tableName/:record", logs.query());

export default router;