import { Router } from "restify-router";

import * as clients from "../controllers/clients.controller";

const router = new Router();

router.get("/clients", clients.query());

export default router;