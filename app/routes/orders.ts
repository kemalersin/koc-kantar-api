import { Router } from "restify-router";

import * as orders from "../controllers/orders.controller";

const router = new Router();

router.get("/orders", orders.query());

export default router;