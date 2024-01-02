import { Router } from "restify-router";

import { checkUser } from "../helpers";
import * as users from "../controllers/users.controller";

const router = new Router();

router.post("/auth", users.auth());
router.post("/set-firm", users.setFirm());

router.get("/users", users.query());
router.get("/users/:id", checkUser(), users.detail());
router.post("/users", users.insert());
router.post("/users/:id", users.update());
router.put("/users/:id", checkUser(), users.update());
router.del("/users/:id", users.remove());

export default router;