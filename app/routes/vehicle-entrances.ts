import { Router } from "restify-router";

import { convertRefs, convertDates } from "../helpers";
import * as vehicleEntrances from "../controllers/vehicle-entrances.controller";

const router = new Router();

const refFields = ["carrier", "driver", "vehicle"];
const dateFields = ["entranceDate", "approveDate"];

router.get("/vehicle-entrances/by-driver", vehicleEntrances.getByDriver());
router.get("/vehicle-entrances/by-vehicle", vehicleEntrances.getByVehicle());
router.get("/vehicle-entrances/:id", vehicleEntrances.detail());
router.get("/vehicle-entrances", vehicleEntrances.query());
router.post("/vehicle-entrances", vehicleEntrances.check(), vehicleEntrances.init(), convertDates(dateFields), convertRefs(refFields), vehicleEntrances.insert());
router.post("/vehicle-entrances/call", vehicleEntrances.call());
router.put("/vehicle-entrances/:id", vehicleEntrances.init(), convertDates(dateFields), convertRefs(refFields), vehicleEntrances.update());
router.del("/vehicle-entrances/:id", vehicleEntrances.remove());

export default router;