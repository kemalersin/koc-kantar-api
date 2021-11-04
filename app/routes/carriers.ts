import { Router } from "restify-router";

import * as carriers from "../controllers/carriers.controller";

const router = new Router();

router.get("/carriers", carriers.query());

export default router;