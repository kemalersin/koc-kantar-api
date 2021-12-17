import { Router } from "restify-router";

import * as orderFixes from "../controllers/order-fixes.controller";

const router = new Router();

router.get("/order-fixes", orderFixes.query());
router.post("/order-fixes/:orderNr", orderFixes.fix());

export default router;