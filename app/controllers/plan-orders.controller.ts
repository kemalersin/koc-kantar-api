import { Request, Response, Next } from "restify";

import config from "../config";
import { respondWithResult, handleError, getRecords } from "../helpers";

const baseTable = "Tbl_WB_PlanOrders AS planOrder";

const tables = `
  ${baseTable},  
  LG_{FFF}_ITEMS AS ITM,
  LG_{FFF}_{DD}_ORFICHE AS ORF,
  LG_{FFF}_{DD}_ORFLINE AS OLN
  LEFT OUTER JOIN
    LG_XT1070{DD}_{FFF} AS XT
      ON XT.PARLOGREF=OLN.LOGICALREF     
`;

const fields = `
  OLN.LOGICALREF AS id,
  ORF.FICHENO AS orderNr,
  ITM.LOGICALREF AS [item.id],  
  ITM.CODE AS [item.code],  
  ITM.NAME AS [item.name],  
  planOrder.amount AS remAmount,
  (OLN.AMOUNT - OLN.SHIPPEDAMOUNT)*OLN.UINFO2/OLN.UINFO1 AS orderAmount,
  ISNULL(XT.A_BAGA, 0) AS bundleWeight,
  [planOrder].amount / (
    CASE ISNULL(XT.A_BAGA, 1)
      WHEN 0 THEN 1
      ELSE XT.A_BAGA
    END
  ) AS bundleCount
`;

const condition = `
  planOrder.marked=0 AND
  OLN.LOGICALREF=planOrder.[order] AND
  ORF.LOGICALREF=OLN.ORDFICHEREF AND             
  ITM.LOGICALREF=OLN.STOCKREF 
`;

export function query() {
  return getRecords(
    baseTable,
    tables,
    fields,
    { over: "planOrder.id", orderBy: "id", disablePaging: true },
    (req: Request) => {
      var filter = condition;

      filter = `
        ${filter} AND
        planOrder.[plan]=${req.params.planId}
      `;

      return filter;
    }
  );
}

export function clean() {
  return (req: Request, res: Response, next: Next) => {
    const query = req.query.clear === "true"
      ? `
          DELETE FROM
            Tbl_WB_PlanOrders
          WHERE
            marked=1 AND
            [plan]=${req.params.planId}
        `
      : `
          UPDATE
            Tbl_WB_PlanOrders
          SET
            marked=0
          WHERE
            [plan]=${req.params.planId}
        `;

    config.sql.query(query).then(respondWithResult(res)).catch(handleError);
  };
}

export function upsert() {
  return (req: Request, res: Response, next: Next) => {
    const plan = req.body.plan;
    const order = req.body.order;

    config.sql
      .query(
        `
          IF (
            SELECT
              1
            FROM
              Tbl_WB_PlanOrders
            WHERE
              [plan]=${plan.id} AND
              [order]=${order.id}
          ) IS NULL
            INSERT INTO
              Tbl_WB_PlanOrders
              (
                [plan],
                [order],
                amount,
                marked
              )
              VALUES (
                ${plan.id},
                ${order.id},
                ${order.remAmount},
                0
              )
          ELSE
            UPDATE
              Tbl_WB_PlanOrders
            SET
                amount=${order.remAmount}
            WHERE
                [plan]=${plan.id} AND
                [order]=${order.id}
        `
      )
      .then(respondWithResult(res))
      .catch(handleError);
  };
}

export function remove(markAll: boolean = false) {
  return (req: Request, res: Response, next: Next) => {
    config.sql
      .query(
        `
          UPDATE
            Tbl_WB_PlanOrders
          SET
            marked=1
          WHERE            
            [plan]=${req.params.planId} AND (
              '${markAll.toString()}'='true' OR
              [order]=${req.params.orderId || 0}
            )
        `
      )
      .then(respondWithResult(res))
      .catch(handleError);
  };
}
