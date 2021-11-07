import { Router } from "restify-router";

import { convertRefs, convertDates } from "../helpers";

import * as weighings from "../controllers/weighings.controller";

const router = new Router();

const refFields = ["[plan]", "vehicleEntrance"];
const dateFields = ["firstWeightDate", "secondWeightDate"];

router.get("/weighings/:id", weighings.detail());
router.get("/weighings", weighings.query());
router.post("/weighings", weighings.beforeUpsert(), convertDates(dateFields), convertRefs(refFields), weighings.insert());
router.put("/weighings/:id", weighings.beforeUpsert(), convertDates(dateFields), convertRefs(refFields), weighings.update());
router.del("/weighings/:id", weighings.remove());

export default router;