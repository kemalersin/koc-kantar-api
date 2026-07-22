import { Router } from "restify-router";

import * as serilots from "../controllers/serilots.controller";

const router = new Router();

router.get("/serilots", serilots.query());

export default router;
