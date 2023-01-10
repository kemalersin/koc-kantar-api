import { Request, Response, Next } from "restify";

import config from "../config";

import {
  setFirmAndPeriod,
  respondWithResult,
  handleError,
  getRecords,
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
  ITM.CODE AS [item.code],  
  ITM.NAME AS [item.name],  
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

  ISNULL(PlanOrder.condition, 1) AS condition,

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
  return (req: Request, res: Response, next: Next) => {
    const forWeighing = req.query.forWeighing === "true";

    getRecords(
      baseTable,
      tables,
      fields,
      { over: "PlanOrder.id", orderBy: "planOrderId", disablePaging: true },
      (req: Request) => {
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
          PlanOrder.[plan]=${req.params.planId}
        `;

        return filter;
      }
    )(req, res, next);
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
  return (req: Request, res: Response, next: Next) => {
    const plan = req.body.plan;
    const order = req.body.order;

    config.sql
      .query(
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
                  condition,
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
                  ${order.condition},         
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
                  warehouse=${order.warehouse.id},
                  condition=${order.condition}
              WHERE
                  [plan]=${plan.id} AND
                  [order]=${order.id}                  
          `
        )
      )
      .then(respondWithResult(res))
      .catch(handleError);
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