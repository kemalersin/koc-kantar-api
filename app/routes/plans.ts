import { Router } from "restify-router";

import { convertRefs, convertDates } from "../helpers";

import * as plans from "../controllers/plans.controller";

const router = new Router();

const refFields = ["client", "vehicleEntrance"];
const dateFields = ["planDate", "approveDate"];

router.get("/plans/:id", plans.detail());
router.get("/plans", plans.query());
router.post("/plans/split/fix/:id", plans.fixSplit());
router.post("/plans/split/:id", plans.split());
router.post("/plans", plans.beforeUpsert(), convertDates(dateFields), convertRefs(refFields), plans.insert());
router.put("/plans/:id", plans.beforeUpsert(), convertDates(dateFields), convertRefs(refFields), plans.update());
router.del("/plans/:id", plans.remove());

export default router;