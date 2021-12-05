import { Request, Response, Next } from "restify";

import config from "../config";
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
  PlanOrder.amount AS remAmount,  
  (
    CASE
      WHEN
        ISNULL(PlanOrder.originalAmount, 0)<>0 THEN
          PlanOrder.originalAmount
        ELSE      
          (OLN.AMOUNT - OLN.SHIPPEDAMOUNT)*OLN.UINFO2/OLN.UINFO1
      END
  ) AS amount,

  (OLN.SHIPPEDAMOUNT * OLN.UINFO2/OLN.UINFO1) AS shippedAmount,  
  XT.A_LOT AS lot,
  ISNULL(PlanOrder.warehouse, WHS.NR) AS [warehouse.id],
  WHS.NAME AS [warehouse.name]
`;

const fieldsForPlan = `
  (
    CASE WHEN
      ISNULL([planOrder].bundleCount, 0)=0 THEN
        (
          CASE ISNULL(XT.A_BAGA, 0)
            WHEN 0 THEN 1
            ELSE XT.A_BAGA
          END
        )
      ELSE
        [planOrder].bundleWeight
    END  
  ) AS bundleWeight,
  (
    CASE WHEN
      ISNULL([planOrder].bundleCount, 0)=0 THEN
        [planOrder].amount / (
          CASE ISNULL(XT.A_BAGA, 0)
            WHEN 0 THEN 1
            ELSE XT.A_BAGA
          END
        )
      ELSE
        [planOrder].bundleCount  
      END  
  ) AS bundleCount
`;

const fieldsForWeighing = `
  PlanOrder.bundleWeight AS bundleWeight,
  PlanOrder.bundleCount AS bundleCount
`;

const condition = `
  PlanOrder.marked=0 AND
  [Plan].id=PlanOrder.[plan] AND
  OLN.LOGICALREF=PlanOrder.[order] AND
  ORF.LOGICALREF=OLN.ORDFICHEREF AND             
  ITM.LOGICALREF=OLN.STOCKREF AND
  WHS.NR=ISNULL(PlanOrder.warehouse, OLN.SOURCEINDEX) AND
  WHS.FIRMNR={FFF}
`;

export function query() {
  return (req: Request, res: Response, next: Next) => {
    const _fields = `
      ${fields}, ${req.query.forWeighing === "true" ? fieldsForWeighing : fieldsForPlan
      }
    `;

    getRecords(
      baseTable,
      tables,
      _fields,
      { over: "PlanOrder.id", orderBy: "id", disablePaging: true },
      (req: Request) => {
        var filter = condition;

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
    const query =
      req.query.clear === "true"
        ? setFirmAndPeriod(
          `
              DELETE FROM
                Tbl_WB_{FFF}_{DD}_PlanOrders
              WHERE
                marked=1 AND
                [plan]=${req.params.planId}
            `
        )
        : setFirmAndPeriod(
          `
              UPDATE
                Tbl_WB_{FFF}_{DD}_PlanOrders
              SET
                marked=0
              WHERE
                [plan]=${req.params.planId}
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
                [order]=${order.id}
            ) IS NULL
              INSERT INTO
                Tbl_WB_{FFF}_{DD}_PlanOrders
                (
                  [plan],
                  [order],
                  amount,
                  bundleWeight,
                  bundleCount,
                  warehouse,
                  marked
                )
                VALUES (
                  ${plan.id},
                  ${order.id},
                  ${order.remAmount || 0},
                  ${order.bundleWeight},                
                  ${order.bundleCount},        
                  ${order.warehouse.id},          
                  0
                )
            ELSE
              UPDATE
                Tbl_WB_{FFF}_{DD}_PlanOrders
              SET
                  amount=${order.remAmount || "amount"},
                  bundleWeight=${order.bundleWeight},
                  bundleCount=${order.bundleCount},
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
    config.sql
      .query(
        setFirmAndPeriod(
          `
            UPDATE
              Tbl_WB_${config.erpFirmNr}_${config.erpPeriodNr}_PlanOrders
            SET
              marked=1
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
