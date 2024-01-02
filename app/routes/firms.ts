import { Router } from "restify-router";

import * as firms from "../controllers/firms.controller";

const router = new Router();

router.get("/firms", firms.query());

export default router;