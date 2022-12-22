import { Router } from "restify-router";

import { convertRefs, convertDates } from "../helpers";

import * as externalWeighings from "../controllers/external-weighings.controller";

const router = new Router();

const refFields = ["vehicleEntrance"];
const dateFields = ["firstWeightDate", "secondWeightDate"];

router.get("/external-weighings/clients", externalWeighings.clients());
router.get("/external-weighings/items", externalWeighings.items());
router.get("/external-weighings/:id", externalWeighings.detail());
router.get("/external-weighings", externalWeighings.query());
router.post("/external-weighings", externalWeighings.beforeUpsert(), convertDates(dateFields), convertRefs(refFields), externalWeighings.insert());
router.put("/external-weighings/:id", externalWeighings.beforeUpsert(), convertDates(dateFields), convertRefs(refFields), externalWeighings.update());
router.del("/external-weighings/:id", externalWeighings.remove());

export default router;