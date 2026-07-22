import { Router } from "restify-router";

import * as weighingHistories from "../controllers/weighing-histories.controller";

const router = new Router();

router.get(
  "/weighings/:weighingId/histories",
  weighingHistories.query()
);

export default router;
