import { Request, Response, Next } from "restify";

import config from "../config";
import { ItemType } from "../constants";

import {
  setFirmAndPeriod,
  respondWithResult,
  handleError,
  getRecords,
} from "../helpers";

const baseTable = "Tbl_WB_{FFF}_{DD}_PlanOrders AS PlanOrder";

const tables = `
  ${baseTable},  
  Tbl_WB_{FFF}_{DD}_Plans AS [Plan],
  L_CAPIWHOUSE AS WHS,
  LG_{FFF}_CLCARD AS CL,
  LG_{FFF}_ITEMS AS ITM,
  LG_{FFF}_{DD}_ORFICHE AS ORF,
  LG_{FFF}_{DD}_ORFLINE AS OLN
  LEFT OUTER JOIN
    LG_XT1070{DD}_{FFF} AS XT
      ON XT.PARLOGREF=OLN.LOGICALREF   
  LEFT OUTER JOIN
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
        ON PO2.[order]=PO1.[order] AND PO2.[plan]=PO1.[plan]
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
              syncRef IS NOT NULL AND
              syncRef>0
          )
        )
      )
    GROUP BY
      PO2.[order]
  ) AS planOrders
    ON planOrders.[order]=OLN.LOGICALREF             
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
            (OLN.AMOUNT - OLN.SHIPPEDAMOUNT) * OLN.UINFO2/OLN.UINFO1
        END
    ), 1
  ) AS orderAmount,  
  (
    ((OLN.AMOUNT - OLN.SHIPPEDAMOUNT) * OLN.UINFO2/OLN.UINFO1) - ISNULL(planOrders.amount, 0)
  ) AS remAmount,
  ROUND(
    (OLN.SHIPPEDAMOUNT * OLN.UINFO2/OLN.UINFO1) +
    ISNULL(planOrders.amount, 0), 1
  ) AS shippedAmount, 
  (
    CASE ISNULL(XT.A_BAGS, 0)
      WHEN 0 THEN 1
      ELSE XT.A_BAGS
    END
  ) AS orderBundleCount,  
  (
    CASE ISNULL(XT.A_BAGA, 0)
      WHEN 0 THEN 1
      ELSE XT.A_BAGA
    END
  ) AS orderBundleWeight, 
  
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

  XT.A_LOT AS lot,

  (
    CASE
      WHEN CAST(ISNULL(XT.A_FASON, 0) AS bit)=1 THEN ${ItemType.Contract}
      WHEN CAST(ISNULL(XT.A_TICARI, 0) AS bit)=1 THEN ${ItemType.Commercial}
      ELSE ${ItemType.OwnProduct}
    END          
  ) AS [item.type],

  ISNULL(PlanOrder.warehouse, WHS.NR) AS [warehouse.id],
  WHS.NAME AS [warehouse.name]
`;

const fieldsForPlan = `
  (
    CASE WHEN
      ISNULL([planOrder].planBundleCount, 0)=0 THEN
        (
          CASE ISNULL(XT.A_BAGA, 0)
            WHEN 0 THEN 1
            ELSE XT.A_BAGA
          END
        )
      ELSE
        [planOrder].planBundleWeight
    END  
  ) AS planBundleWeight,
  (
    CASE WHEN
      ISNULL([planOrder].planBundleCount, 0)=0 THEN
        [planOrder].planAmount / (
          CASE ISNULL(XT.A_BAGA, 0)
            WHEN 0 THEN 1
            ELSE XT.A_BAGA
          END
        )
      ELSE
        [planOrder].planBundleCount  
      END  
  ) AS planBundleCount
`;

const fieldsForWeighing = `
  PlanOrder.planBundleCount AS planBundleCount,
  PlanOrder.planBundleWeight AS planBundleWeight,  
  (
    CASE ISNULL(PlanOrder.realBundleCount, 0)
      WHEN 0 THEN PlanOrder.planBundleCount
    ELSE
      PlanOrder.realBundleCount
    END
  ) realBundleCount,
  (
    CASE ISNULL(PlanOrder.realBundleWeight, 0)
      WHEN 0 THEN PlanOrder.planBundleWeight
    ELSE
      PlanOrder.realBundleWeight
    END
  ) realBundleWeight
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

    const _fields = `
      ${fields}, ${forWeighing ? fieldsForWeighing : fieldsForPlan}
    `;

    getRecords(
      baseTable,
      tables,
      _fields,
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
                  planBundleCount,                  
                  planBundleWeight, 
                  realAmount,
                  realBundleCount,                  
                  realBundleWeight,                                    
                  createInWeighing,
                  warehouse,
                  marked,
                  deleteInWeighing                  
                )
                VALUES (
                  ${plan.id},
                  ${order.id},
                  ${order.planAmount || 0},                  
                  ${order.planBundleCount},    
                  ${order.planBundleWeight},          
                  ${order.realAmount || order.planAmount},                  
                  ${order.realBundleCount || order.planBundleCount},    
                  ${
                    order.realBundleWeight || order.planBundleWeight
                  },                                               
                  ${order.createInWeighing ? 1 : 0},
                  ${order.warehouse.id},          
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
                  planBundleCount=${order.planBundleCount},
                  planBundleWeight=${order.planBundleWeight},   
                  realAmount=${
                    order.realAmount || "realAmount"
                  },                  
                  realBundleCount=${order.realBundleCount || "realBundleCount"},
                  realBundleWeight=${
                    order.realBundleWeight || "realBundleWeight"
                  },                                  
                  warehouse=${order.warehouse.id}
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
          `
            UPDATE
              Tbl_WB_${config.erpFirmNr}_${config.erpPeriodNr}_PlanOrders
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

export function getOrderInfo() {
  return async (req: Request, res: Response, next: Next) => {
    config.sql
      .query(
        setFirmAndPeriod(
          `
          SELECT
            TOP 1
            ISNULL(LIMAN, '') AS port,
            ORF.SPECODE AS speCode
          FROM
            Tbl_WB_{FFF}_{DD}_Plans AS [Plan],
            Tbl_WB_{FFF}_{DD}_PlanOrders AS PlanOrder,            
            LG_{FFF}_{DD}_ORFLINE AS ORL,
            LG_{FFF}_{DD}_ORFICHE AS ORF         
            LEFT OUTER JOIN LG_XT1140{DD}_{FFF} AS XT ON XT.PARLOGREF=ORF.LOGICALREF
          WHERE
            [Plan].id=${req.params.planId} AND
            PlanOrder.[plan]=[Plan].id AND
            ORL.LOGICALREF=PlanOrder.[order] AND
            ORF.LOGICALREF=ORL.ORDFICHEREF
        `
        )
      )
      .then((result: any) => res.send(result.recordset[0]))
      .catch(handleError(res));
  };
}
