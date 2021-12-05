import { Router } from "restify-router";

import { getErpAccessToken } from "../helpers";

import * as sync from "../controllers/sync.controller";

const router = new Router();

router.post("/sync/:id", getErpAccessToken(), sync.init(), sync.insert());
router.del("/sync/:id", getErpAccessToken(), sync.remove(), sync.init(true));

export default router;