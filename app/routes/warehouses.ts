import { Router } from "restify-router";

import * as warehouses from "../controllers/warehouses.controller";

const router = new Router();

router.get("/warehouses", warehouses.query());

export default router;