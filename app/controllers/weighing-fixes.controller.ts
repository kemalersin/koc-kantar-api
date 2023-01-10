import { forEach } from "lodash";
import { Request, Response, Next } from "restify";

import config from "../config";
import { LogOperationType, FixStatus, PlanType } from "../constants";
import {
  setLog,
  setFirmAndPeriod,
  respondWithResult,
  handleError,
  getRecords,
  getSQLDate,
} from "../helpers";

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
  PlanOrder.realAmount AS selfWeight,
  STL.AMOUNT * (STL.UINFO2 / STL.UINFO1) AS dispatchWeight,   
  ISNULL(WeighingFix.customsWeight, 0) AS customsWeight
`;

const condition = `
  [Plan].planType NOT IN (${PlanType.Purchase}, ${PlanType.Transfer}) AND
  PlanOrder.[plan]=[Plan].id AND
  Weighing.[plan]=[Plan].id AND   
  (
    PlanOrder.marked IS NULL OR
    PlanOrder.marked=0
  ) AND            
  (
    PlanOrder.deleteInWeighing IS NULL OR
    PlanOrder.deleteInWeighing=0
  ) AND   
  OLN.LOGICALREF=PlanOrder.[order] AND  
  ORF.LOGICALREF=OLN.ORDFICHEREF AND  
  STF.LOGICALREF=Weighing.syncRef AND
  STF.CANCELLED=0 AND
  STF.BILLED=0 AND  
  STF.EDESPSTATUS=0 AND
  STL.STFICHEREF=Weighing.syncRef AND
  STL.ORDTRANSREF=PlanOrder.[order] AND
  STL.LINETYPE=0 AND
  IT.LOGICALREF=STL.STOCKREF AND
  CL.LOGICALREF=STF.CLIENTREF
`;

const sort = {
  over: "Weighing.id desc",
  orderBy: "dispatchDate",
  order: "desc",
};

export function query() {
  return getRecords(baseTable, tables, baseFields, sort, (req: Request) => {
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

    if (req.query.searchInfo) {
      const searchInfo = JSON.parse(req.query.searchInfo);

      const buildSearchInfo = (fields: string, value: string) => {
        const fieldList = fields.split(",");

        var orQuery = "";

        forEach(fieldList, (field: string) => {
          orQuery += (orQuery ? " OR " : "") + `${field} LIKE '%${value}%'`;
        });

        if (value) {
          searchQuery += `${searchQuery ? " AND " : ""}(${orQuery})`;
        }
      };

      var searchQuery = "";

      buildSearchInfo("ORF.FICHENO", searchInfo.orderNr);
      buildSearchInfo("STF.FICHENO", searchInfo.dispatchNr);
      buildSearchInfo("CL.CODE,CL.DEFINITION_", searchInfo.client);
      buildSearchInfo("IT.CODE,IT.NAME", searchInfo.item);

      if (searchQuery) {
        filter = `
          (
            ${filter}
          ) AND (      
            ${searchQuery}
          )
        `;
      }

      if (+searchInfo.fixStatus) {
        if (+searchInfo.fixStatus === FixStatus.Fixed) {
          filter = `
            (
              ${filter}
            ) AND (      
              ISNULL(WeighingFix.customsWeight, 0)<>0       
            )
          `;
        } else if (+searchInfo.fixStatus === FixStatus.NonFixed) {
          filter = `
            (
              ${filter}
            ) AND (      
              ISNULL(WeighingFix.customsWeight, 0)=0              
            )
          `;
        } else if (+searchInfo.fixStatus === FixStatus.Equals) {
          filter = `
            (
              ${filter}
            ) AND (      
              WeighingFix.customsWeight=STL.AMOUNT * (STL.UINFO2 / STL.UINFO1)
            )
          `;
        } else if (+searchInfo.fixStatus === FixStatus.NonEquals) {
          filter = `
            (
              ${filter}
            ) AND (      
              ISNULL(WeighingFix.customsWeight, 0)<>STL.AMOUNT * (STL.UINFO2 / STL.UINFO1)
            )
          `;
        }
      }

      if (searchInfo.beginDate) {
        filter += searchInfo.endDate
          ? `
                  AND (
                    (
                      CAST(STF.DATE_ AS date) BETWEEN '${getSQLDate(
                        searchInfo.beginDate
                      )}' AND '${getSQLDate(searchInfo.endDate)}'
                    ) OR (
                      CAST(STF.DATE_ AS date) BETWEEN '${getSQLDate(
                        searchInfo.beginDate
                      )}' AND '${getSQLDate(searchInfo.endDate)}'
                    )
                  )
                `
          : `
                  AND  (
                    CAST(STF.DATE_ AS date)='${getSQLDate(
                      searchInfo.beginDate
                    )}' OR
                    CAST(STF.DATE_ AS date)='${getSQLDate(
                      searchInfo.beginDate
                    )}'
                  )
                `;
      }
    }

    return filter;
  });
}

export function getCount() {
  return (req: Request, res: Response, next: Next) => {
    config.sql
      .query(
        setFirmAndPeriod(
          req,
          `
            SELECT
              COUNT(id) AS count
            FROM
              Tbl_WB_{FFF}_{DD}_WeighingFixes AS WeighingFix,
              LG_{FFF}_{DD}_STLINE AS STL               
            WHERE
              STL.LOGICALREF=WeighingFix.syncRef AND
              (
                STL.AMOUNT<>(WeighingFix.customsWeight / STL.UINFO2)
              ) AND (
                ISNULL(WeighingFix.customsWeight, 0)<>0              
              )
          `
        )
      )
      .then((result) => result.recordset[0])
      .then(respondWithResult(res))
      .catch(handleError);
  };
}

export function update() {
  return (req: Request, res: Response, next: Next) => {
    config.sql
      .query(
        setFirmAndPeriod(
          req,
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
          setFirmAndPeriod(req, "Tbl_WB_{FFF}_{DD}_WeighingFixes"),
          req.params.id,
          req,
          LogOperationType.Update
        );

        return res;
      })
      .then(respondWithResult(res))
      .catch(handleError);
  };
}

export function fix() {
  return (req: Request, res: Response, next: Next) => {
    const weighingFixSql = `                       
        LG_{FFF}_{DD}_STLINE AS STL,
        Tbl_WB_{FFF}_{DD}_WeighingFixes AS WeighingFix
      WHERE
        STL.LOGICALREF=WeighingFix.syncRef AND
        STL.AMOUNT<>(WeighingFix.customsWeight / STL.UINFO2) AND
        ISNULL(WeighingFix.customsWeight, 0)<>0
    `;

    config.sql
      .query(
        setFirmAndPeriod(
          req,
          ` 
            UPDATE
              LG_{FFF}_{DD}_STLINE
            SET
              TOTAL=PRICE*(WeighingFix.customsWeight / STL.UINFO2),
              VATMATRAH=PRICE*(WeighingFix.customsWeight / STL.UINFO2),              
              LINENET=PRICE*(WeighingFix.customsWeight / STL.UINFO2),
              VATAMNT=(
                CASE
                  WHEN VAT=0 THEN 0
                  ELSE (
                    PRICE*(WeighingFix.customsWeight / STL.UINFO2)
                  ) / 100 * VAT
                END
              )  
            FROM                      
              ${weighingFixSql}

            UPDATE
              LG_{FFF}_{DD}_STLINEEXCH
            SET
              TOTALX=PRICEX*(WeighingFix.customsWeight / STL.UINFO2),  
              VATMATRAHX=PRICEX*(WeighingFix.customsWeight / STL.UINFO2), 
              LINENETX=PRICEX*(WeighingFix.customsWeight / STL.UINFO2),
              VATAMNTX=(
                CASE
                  WHEN STL.VAT=0 THEN 0
                  ELSE (
                    PRICEX*(WeighingFix.customsWeight / STL.UINFO2)
                  ) / 100 * STL.VAT
                END
              ) 
            FROM          
              LG_{FFF}_{DD}_STLINEEXCH AS STE,             
              ${weighingFixSql} AND
              STE.TRANSREF=STL.LOGICALREF              

            UPDATE
              LG_{FFF}_{DD}_STFICHE
            SET
              TOTALDISCOUNTED=STL.TOTAL,
              TOTALVAT=STL.VATAMNT,
              GROSSTOTAL=STL.TOTAL,
              NETTOTAL=STL.TOTAL+STL.VATAMNT,
              TRNET=(
                CASE
                  WHEN TRRATE=0 THEN 0
                  ELSE
                    (
                      STL.TOTAL+STL.VATAMNT
                    )/TRRATE
                END
              )
            FROM
              LG_{FFF}_{DD}_STFICHE AS STF,
              (
                SELECT
                  STFICHEREF,
                  SUM(TOTAL) AS TOTAL,
                  SUM(VATAMNT) AS VATAMNT
                FROM
                  ${weighingFixSql}
                GROUP BY
                  STFICHEREF                
              ) AS STL
            WHERE
              STF.LOGICALREF=STL.STFICHEREF

            UPDATE
              LG_{FFF}_{DD}_STLINE
            SET
              AMOUNT=(WeighingFix.customsWeight / STL.UINFO2)   
            FROM                                
              ${weighingFixSql}
          `
        )
      )
      .then(respondWithResult(res))
      .catch(handleError);
  };
}
