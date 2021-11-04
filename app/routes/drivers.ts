import { Router } from "restify-router";

import { convertDates } from "../helpers";
import * as drivers from "../controllers/drivers.controller";

const router = new Router();
const dateFields = ["docBeginDate", "docEndDate"];

router.get("/drivers", drivers.query());
router.post("/drivers", convertDates(dateFields), drivers.insert());
router.put("/drivers/:id", convertDates(dateFields), drivers.update());

export default router;