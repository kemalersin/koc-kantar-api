import { Request, Response, Next } from "restify";
import { transform } from "lodash";

import config from "../config";

import {
  setFirmAndPeriod,
  respondWithResult,
  handleError,
  deepen,
  fetchPlanOrderLotsByPlan,
  attachPlanOrderLotsToRecords,
  replacePlanOrderLots,
  getPlanOrderLotsTable,
  fetchPlanOrderLotsForOrder,
  buildPlanOrderResponse,
} from "../helpers";

const baseTable = "Tbl_WB_{FFF}_{DD}_PlanOrders AS PlanOrder";

const shippedAmount = `(
  CASE
    WHEN ORF.CYPHCODE='AT' THEN ISNULL(syncedOrders.amount, 0)
    ELSE OLN.SHIPPEDAMOUNT
  END
)`;

const getPlanOrder = (synced: boolean) => `
  (
    SELECT
      PO2.[order],
      SUM(
        CASE ISNULL(PO2.realAmount, 0)
          WHEN 0 THEN PO2.planAmount
          ELSE PO2.realAmount
        END
      ) AS amount
    FROM
      Tbl_WB_{FFF}_{DD}_PlanOrders AS PO1
      JOIN Tbl_WB_{FFF}_{DD}_Plans AS PLN
        ON PLN.id=PO1.[plan]        
      JOIN Tbl_WB_{FFF}_{DD}_PlanOrders AS PO2
        ON PO2.[order]=PO1.[order] AND PO2.[plan]=PO1.[plan] AND
        (
          PO2.marked IS NULL OR
          PO2.marked=0
        ) AND (
          PO2.deleteInWeighing IS NULL OR
          PO2.deleteInWeighing=0
        )
    WHERE
      (
        PO1.marked IS NULL OR
        PO1.marked=0
      ) AND (
        PO1.deleteInWeighing IS NULL OR
        PO1.deleteInWeighing=0
      ) AND       
      (            
        PO2.[order] IN (
          SELECT
            LOGICALREF
          FROM
            LG_{FFF}_{DD}_ORFLINE
          WHERE
            LOGICALREF=PO2.[order]
        )
      ) AND (
        PLN.status IN (1, 2) OR (
          PLN.status=3 AND
          PLN.id NOT IN (
            SELECT
              [plan]
            FROM
              Tbl_WB_{FFF}_{DD}_Weighings
            WHERE
              ${
                synced
                  ? "syncRef IS NOT NULL AND syncRef>0"
                  : "syncRef IS NULL OR syncRef<=0"
              }
          )
        )
      )
    GROUP BY
      PO2.[order]
  )
`

const tables = `
  ${baseTable},  
  Tbl_WB_{FFF}_{DD}_Plans AS [Plan],
  L_CAPIWHOUSE AS WHS,
  LG_{FFF}_CLCARD AS CL,
  LG_{FFF}_ITEMS AS ITM,
  LG_{FFF}_{DD}_ORFICHE AS ORF,
  LG_{FFF}_{DD}_ORFLINE AS OLN
  LEFT OUTER JOIN
    LG_{FFF}_VARIANT AS VRNT
      ON VRNT.LOGICALREF=OLN.VARIANTREF AND ISNULL(OLN.VARIANTREF, 0)>0
  LEFT OUTER JOIN
    ${getPlanOrder(false)} AS planOrders ON planOrders.[order]=OLN.LOGICALREF  
  LEFT OUTER JOIN     
    ${getPlanOrder(true)} AS syncedOrders ON syncedOrders.[order]=OLN.LOGICALREF                
`;

const fields = `
  OLN.LOGICALREF AS id,
  ORF.FICHENO AS orderNr,
  CL.LOGICALREF AS [client.id],  
  CL.CODE AS [client.code],  
  CL.DEFINITION_ AS [client.name],    
  ITM.LOGICALREF AS [item.id],  
  CASE
    WHEN ISNULL(OLN.VARIANTREF, 0)>0 THEN VRNT.CODE
    ELSE ITM.CODE
  END AS [item.code],
  CASE
    WHEN ISNULL(OLN.VARIANTREF, 0)>0 THEN VRNT.NAME
    ELSE ITM.NAME
  END AS [item.name],
  OLN.VARIANTREF AS [item.variantRef],
  CAST(
    (
      CASE
        WHEN ITM.TRACKTYPE=0 THEN 0
        ELSE 1
      END
    ) AS BIT
  ) AS [item.tracked],
  ROUND(
    (
      CASE
        WHEN
          ISNULL(PlanOrder.originalAmount, 0)<>0 THEN
            PlanOrder.originalAmount
          ELSE      
            (OLN.AMOUNT - ${shippedAmount}) * OLN.UINFO2/OLN.UINFO1
        END
    ), 1
  ) AS orderAmount,  
  (
    ((OLN.AMOUNT - ${shippedAmount}) * OLN.UINFO2/OLN.UINFO1) - ISNULL(planOrders.amount, 0)
  ) AS remAmount,
  ROUND(
    (${shippedAmount} * OLN.UINFO2/OLN.UINFO1) +
    ISNULL(planOrders.amount, 0), 1
  ) AS shippedAmount, 
  
  PlanOrder.id AS planOrderId,
  PlanOrder.createInWeighing AS createInWeighing,
  PlanOrder.deleteInWeighing AS deleteInWeighing,

  PlanOrder.planAmount AS planAmount,
  (
    CASE ISNULL(PlanOrder.realAmount, 0)
      WHEN 0 THEN PlanOrder.planAmount
    ELSE
      PlanOrder.realAmount
    END
  ) realAmount,   

  ISNULL(PlanOrder.warehouse, WHS.NR) AS [warehouse.id],
  WHS.NAME AS [warehouse.name]
`;

const condition = `
  (
    PlanOrder.marked IS NULL OR
    PlanOrder.marked=0
  ) AND
  [Plan].id=PlanOrder.[plan] AND
  CL.LOGICALREF=ORF.CLIENTREF AND  
  OLN.LOGICALREF=PlanOrder.[order] AND
  ORF.LOGICALREF=OLN.ORDFICHEREF AND             
  ITM.LOGICALREF=OLN.STOCKREF AND
  WHS.NR=ISNULL(PlanOrder.warehouse, OLN.SOURCEINDEX) AND
  WHS.FIRMNR={FFF}
`;

export function query() {
  return async (req: Request, res: Response, next: Next) => {
    try {
      const forWeighing = req.query.forWeighing === "true";
      const planId = +req.params.planId;
      const sort = req.query.sort || "planOrderId";
      const order = req.query.order || "asc";

      var filter = condition;

      if (forWeighing) {
        filter = `
          ${filter} AND
          (
            deleteInWeighing IS NULL OR
            deleteInWeighing=0
          )
        `;
      }

      filter = `
        ${filter} AND
        PlanOrder.[plan]=${planId}
      `;

      const filterStr = setFirmAndPeriod(req, filter);
      const tablesStr = setFirmAndPeriod(req, tables);

      const totalCount = (
        await config.sql.query(`
          SELECT
            COUNT(*) AS count
          FROM
            ${tablesStr}
          WHERE
            ${filterStr}
        `)
      ).recordset[0].count;

      const result = await config.sql.query(`
        SELECT
          ${fields}
        FROM
          ${tablesStr}
        WHERE
          ${filterStr}
        ORDER BY
          ${sort} ${order}
      `);

      const recordset = transform(
        result.recordset,
        (records: any[], value: any) => {
          records.push(deepen(value));
        },
        []
      );

      const lots = await fetchPlanOrderLotsByPlan(req, planId);

      attachPlanOrderLotsToRecords(recordset, lots);

      res.setHeader("X-Total-Count", totalCount);
      res.json(recordset);
    } catch (error) {
      handleError(res)(error);
    }
  };
}

export function clean() {
  return (req: Request, res: Response, next: Next) => {
    const planId = req.params.planId;

    const query =
      req.query.clear === "true"
        ? setFirmAndPeriod(
          req,
            `
              DELETE FROM
                ${getPlanOrderLotsTable(req)}
              WHERE
                [plan]=${planId} AND
                [order] IN (
                  SELECT
                    [order]
                  FROM
                    Tbl_WB_{FFF}_{DD}_PlanOrders
                  WHERE
                    marked=1 AND
                    [plan]=${planId} AND (
                      createInWeighing=1 OR
                      deleteInWeighing=0
                    )
                );

              DELETE FROM
                Tbl_WB_{FFF}_{DD}_PlanOrders
              WHERE
                marked=1 AND                                
                [plan]=${planId} AND (
                  createInWeighing=1 OR
                  deleteInWeighing=0
                )
            `
          )
        : setFirmAndPeriod(
            req,
            `
              BEGIN
                UPDATE
                  Tbl_WB_{FFF}_{DD}_PlanOrders
                SET
                  marked=0
                WHERE
                  [plan]=${planId}  

                UPDATE
                  Tbl_WB_{FFF}_{DD}_PlanOrders
                SET
                  deleteInWeighing=0 
                FROM  
                  Tbl_WB_{FFF}_{DD}_PlanOrders AS PlanOrder
                WHERE
                  PlanOrder.createInWeighing=1 AND
                  PlanOrder.[plan]=${planId} AND
                  PlanOrder.[plan]=(
                    SELECT
                      [plan]
                    FROM
                      Tbl_WB_{FFF}_{DD}_Weighings
                    WHERE
                      [plan]=PlanOrder.[plan] AND
                      (
                        syncRef IS NULL OR
                        syncRef<=0
                      )      
                  )
              END
            `
          );

    config.sql.query(query).then(respondWithResult(res)).catch(handleError);
  };
}

export function upsert() {
  return async (req: Request, res: Response, next: Next) => {
    const plan = req.body.plan;
    const order = req.body.order;

    try {
      await config.sql.query(
        setFirmAndPeriod(
          req,
          `
            IF (
              SELECT
                1
              FROM
                Tbl_WB_{FFF}_{DD}_PlanOrders
              WHERE
                [plan]=${plan.id} AND
                [order]=${order.id} AND
                (
                  marked IS NULL OR
                  marked=0
                ) AND            
                (
                  deleteInWeighing IS NULL OR
                  deleteInWeighing=0
                )
            ) IS NULL
              INSERT INTO
                Tbl_WB_{FFF}_{DD}_PlanOrders
                (
                  [plan],
                  [order],
                  planAmount,
                  realAmount,                                  
                  createInWeighing,
                  warehouse,
                  tracked,
                  marked,
                  deleteInWeighing                  
                )
                VALUES (
                  ${plan.id},
                  ${order.id},
                  ${order.planAmount || 0},                 
                  ${order.realAmount || order.planAmount},                 
                  ${order.createInWeighing ? 1 : 0},
                  ${order.warehouse.id}, 
                  ${order.item.tracked ? 1 : 0},
                  0,
                  0
                )
            ELSE
              UPDATE
                Tbl_WB_{FFF}_{DD}_PlanOrders
              SET
                  planAmount=${
                    order.planAmount || "planAmount"
                  },                  
                  realAmount=${
                    order.realAmount || "realAmount"
                  },
                  tracked=${order.item.tracked ? 1 : 0},                         
                  warehouse=${order.warehouse.id}
              WHERE
                  [plan]=${plan.id} AND
                  [order]=${order.id}                  
          `
        )
      );

      await replacePlanOrderLots(
        req,
        plan.id,
        order.id,
        order.item?.tracked,
        order.item?.lots
      );

      const lots = await fetchPlanOrderLotsForOrder(req, plan.id, order.id);

      respondWithResult(res)(buildPlanOrderResponse(order, lots));
    } catch (error) {
      handleError(res)(error);
    }
  };
}

export function remove(markAll: boolean = false) {
  return (req: Request, res: Response, next: Next) => {
    const fromWeighing = req.query.fromWeighing === "true";

    config.sql
      .query(
        setFirmAndPeriod(
          req,
          `
            UPDATE
              Tbl_WB_{FFF}_{DD}_PlanOrders
            SET
              marked=${fromWeighing ? 0 : 1},
              deleteInWeighing=${fromWeighing ? 1 : 0}
            WHERE            
              [plan]=${req.params.planId} AND (
                '${markAll.toString()}'='true' OR
                [order]=${req.params.orderId || 0}
              )
          `
        )
      )
      .then(respondWithResult(res))
      .catch(handleError);
  };
}