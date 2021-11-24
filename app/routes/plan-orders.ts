import { Router } from "restify-router";

import { convertRefs } from "../helpers";

import * as planOrders from "../controllers/plan-orders.controller";

const router = new Router();

router.get("/plan-orders/order-info/:planId", planOrders.getOrderInfo());
router.get("/plan-orders/:planId", planOrders.query());
router.post("/plan-orders/:planId/clean", planOrders.clean());
router.post("/plan-orders", planOrders.upsert());
router.del("/plan-orders/:planId/:orderId", planOrders.remove());
router.del("/plan-orders/:planId", planOrders.remove(true));

export default router;