import { Request, Response, Next } from "restify";

import config from "../config";
import { LogOperationType } from "../constants";
import { setLog, setFirmAndPeriod, respondWithResult, handleError, getRecords } from "../helpers";

const baseTable = "Tbl_WB_{FFF}_{DD}_Weighings AS Weighing";

const tables = `
  ${baseTable}, 
  Tbl_WB_{FFF}_{DD}_Plans AS [Plan],   
  Tbl_WB_{FFF}_{DD}_PlanOrders AS PlanOrder,  
  LG_{FFF}_CLCARD AS CL,
  LG_{FFF}_ITEMS AS IT,  
  LG_{FFF}_{DD}_ORFLINE AS OLN,
  LG_{FFF}_{DD}_ORFICHE AS ORF,
  LG_{FFF}_{DD}_STFICHE AS STF,
  LG_{FFF}_{DD}_STLINE AS STL
  LEFT OUTER JOIN
    Tbl_WB_{FFF}_{DD}_WeighingFixes AS WeighingFix
      ON WeighingFix.syncRef=STL.LOGICALREF
`;

const baseFields = `
  STL.LOGICALREF AS id,
  ORF.FICHENO AS orderNr,
  STF.FICHENO AS dispatchNr,
  STF.DATE_ AS dispatchDate,
  Weighing.secondWeightDate AS lastTransactionDate,
  CL.DEFINITION_ AS clientName,
  IT.CODE AS itemCode,
  IT.NAME AS itemName,
  STL.AMOUNT * (STL.UINFO2 / STL.UINFO1) AS selfWeight,
  ISNULL(WeighingFix.customsWeight, STL.AMOUNT * (STL.UINFO2 / STL.UINFO1)) AS customsWeight
`;

const condition = `
  [Plan].planType=1 AND
  PlanOrder.[plan]=[Plan].id AND
  Weighing.[plan]=[Plan].id AND    
  OLN.LOGICALREF=PlanOrder.[order] AND  
  ORF.LOGICALREF=OLN.ORDFICHEREF AND  
  STF.SPECODE='03' AND
  STF.LOGICALREF=Weighing.syncRef AND  
  STL.STFICHEREF=Weighing.syncRef AND
  STL.ORDTRANSREF=PlanOrder.[order] AND
  STL.LINETYPE=0 AND
  IT.LOGICALREF=STL.STOCKREF AND
  CL.LOGICALREF=STF.CLIENTREF
`;

const sort = {
  over: "Weighing.id desc",
  orderBy: "dispatchDate",
  order: "desc"
}

export function query() {
  return getRecords(
    baseTable,
    tables,
    baseFields,
    sort,
    (req: Request) => {
      var filter = condition;

      if (req.query.q) {
        filter = `
          ${filter} AND (
            ORF.FICHENO LIKE '%${req.query.q}%' OR        
            STF.FICHENO LIKE '%${req.query.q}%' OR        
            CL.DEFINITION_ LIKE '%${req.query.q}%' OR        
            IT.CODE LIKE '%${req.query.q}%' OR
            IT.NAME LIKE '%${req.query.q}%'
          )             
        `;
      }

      return filter;
    }
  );
}

export function getCount() {
  return (req: Request, res: Response, next: Next) => {
    config.sql
      .query(
        setFirmAndPeriod(
          `
            SELECT
              COUNT(id) AS count
            FROM
              Tbl_WB_{FFF}_{DD}_WeighingFixes AS WeighingFix,
              LG_{FFF}_{DD}_STLINE AS STL
            WHERE
              STL.LOGICALREF=WeighingFix.syncRef AND
              STL.AMOUNT<>(WeighingFix.customsWeight / STL.UINFO2)
          `
        )
      )
      .then((result) => result.recordset[0])
      .then(respondWithResult(res))
      .catch(handleError);
  }
}

export function update() {
  return (req: Request, res: Response, next: Next) => {
    config.sql
      .query(
        setFirmAndPeriod(
          `
            IF (
              SELECT
                1
              FROM
                Tbl_WB_{FFF}_{DD}_WeighingFixes
              WHERE
                syncRef=${req.params.id}
            ) IS NULL
              INSERT INTO
                Tbl_WB_{FFF}_{DD}_WeighingFixes
                (
                  syncRef,
                  customsWeight
                )
                VALUES (
                  ${req.params.id},
                  ${req.body.customsWeight}
                )
            ELSE
              UPDATE
                Tbl_WB_{FFF}_{DD}_WeighingFixes
              SET
                customsWeight=${req.body.customsWeight}
              WHERE
                syncRef=${req.params.id}
          `
        )
      )
      .then((res) => {
        setLog(
          setFirmAndPeriod("Tbl_WB_{FFF}_{DD}_WeighingFixes"),
          req.params.id,
          req,
          LogOperationType.Update
        );

        return res;
      })
      .then(respondWithResult(res))
      .catch(handleError);
  }
}

export function fix() {
  return (req: Request, res: Response, next: Next) => {
    config.sql
      .query(
        setFirmAndPeriod(
          `
            UPDATE
              LG_{FFF}_{DD}_STLINE
            SET
              AMOUNT=(WeighingFix.customsWeight / STL.UINFO2)
            FROM
              LG_{FFF}_{DD}_STLINE AS STL,
              Tbl_WB_{FFF}_{DD}_WeighingFixes AS WeighingFix
            WHERE
              STL.LOGICALREF=WeighingFix.syncRef AND
              STL.AMOUNT<>(WeighingFix.customsWeight / STL.UINFO2)
          `
        )
      )
      .then(respondWithResult(res))
      .catch(handleError);
  }
}