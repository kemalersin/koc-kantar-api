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
  LEFT OUTER JOIN
    LG_XT1110{DD}_{FFF} AS XT
      ON XT.PARLOGREF=STL.LOGICALREF        
`;

const baseFields = `
  STL.LOGICALREF AS id,
  ORF.FICHENO AS orderNr,
  STF.FICHENO AS dispatchNr,
  STF.DATE_ AS dispatchDate,
  (
    CASE STF.SPECODE
      WHEN '' THEN 3
      ELSE CAST(STF.SPECODE AS tinyint)
    END
  ) AS ficheType, 
  Weighing.secondWeightDate AS lastTransactionDate,
  CL.DEFINITION_ AS clientName,
  IT.CODE AS itemCode,
  IT.NAME AS itemName,  
  PlanOrder.realAmount AS selfWeight,
  PlanOrder.realBundleCount AS selfBundleCount,
  STL.AMOUNT * (STL.UINFO2 / STL.UINFO1) AS dispatchWeight,   
  ISNULL(XT.A_BAGS, 0) AS dispatchBundleCount, 
  ISNULL(WeighingFix.customsWeight, 0) AS customsWeight,
  ISNULL(WeighingFix.customsBundleCount, 0) AS customsBundleCount  
`;

const condition = `
  [Plan].planType<>${PlanType.Purchase} AND
  PlanOrder.[plan]=[Plan].id AND
  Weighing.[plan]=[Plan].id AND    
  OLN.LOGICALREF=PlanOrder.[order] AND  
  ORF.LOGICALREF=OLN.ORDFICHEREF AND  
  (STF.SPECODE='0${PlanType.ExportRegistered}' OR STF.SPECODE='0${PlanType.Export}' OR STF.SPECODE='0${PlanType.UsdInvoice}') AND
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
              ISNULL(WeighingFix.customsWeight, 0)<>0 AND
              ISNULL(WeighingFix.customsBundleCount, 0)<>0       
            )
          `;
        } else if (+searchInfo.fixStatus === FixStatus.NonFixed) {
          filter = `
            (
              ${filter}
            ) AND (      
              ISNULL(WeighingFix.customsWeight, 0)=0 OR
              ISNULL(WeighingFix.customsBundleCount, 0)=0               
            )
          `;
        } else if (+searchInfo.fixStatus === FixStatus.Equals) {
          filter = `
            (
              ${filter}
            ) AND (      
              WeighingFix.customsWeight=STL.AMOUNT * (STL.UINFO2 / STL.UINFO1) AND
              WeighingFix.customsBundleCount=XT.A_BAGS
            )
          `;
        } else if (+searchInfo.fixStatus === FixStatus.NonEquals) {
          filter = `
            (
              ${filter}
            ) AND (      
              ISNULL(WeighingFix.customsWeight, 0)<>STL.AMOUNT * (STL.UINFO2 / STL.UINFO1) OR
              ISNULL(WeighingFix.customsBundleCount, 0)<>ISNULL(XT.A_BAGS, 1)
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
          `
            SELECT
              COUNT(id) AS count
            FROM
              Tbl_WB_{FFF}_{DD}_WeighingFixes AS WeighingFix,
              LG_{FFF}_{DD}_STLINE AS STL
              LEFT OUTER JOIN
                LG_XT1110{DD}_{FFF} AS XT
                  ON XT.PARLOGREF=STL.LOGICALREF                  
            WHERE
              STL.LOGICALREF=WeighingFix.syncRef AND
              (
                STL.AMOUNT<>(WeighingFix.customsWeight / STL.UINFO2) OR
                ISNULL(XT.A_BAGS, 0)<>WeighingFix.customsBundleCount
              ) AND (
                ISNULL(WeighingFix.customsWeight, 0)<>0 AND
                ISNULL(WeighingFix.customsBundleCount, 0)<>0                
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
                  customsWeight,
                  customsBundleCount
                )
                VALUES (
                  ${req.params.id},
                  ${req.body.customsWeight},
                  ${req.body.customsBundleCount}
                )
            ELSE
              UPDATE
                Tbl_WB_{FFF}_{DD}_WeighingFixes
              SET
                customsWeight=${req.body.customsWeight},
                customsBundleCount=${req.body.customsBundleCount}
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
  };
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
              AMOUNT=(WeighingFix.customsWeight / STL.UINFO2),
              SPECODE=CAST(WeighingFix.customsBundleCount AS varchar(MAX))
            FROM
              LG_{FFF}_{DD}_STLINE AS STL,
              Tbl_WB_{FFF}_{DD}_WeighingFixes AS WeighingFix
            WHERE
              STL.LOGICALREF=WeighingFix.syncRef AND
              (
                STL.AMOUNT<>(WeighingFix.customsWeight / STL.UINFO2) OR
                STL.SPECODE<>CAST(WeighingFix.customsBundleCount AS varchar(MAX))
              ) AND (
                ISNULL(WeighingFix.customsWeight, 0)<>0 AND
                ISNULL(WeighingFix.customsBundleCount, 0)<>0
              )

            UPDATE
              LG_XT1110{DD}_{FFF}            
            SET
              A_BAGS=WeighingFix.customsBundleCount
            FROM
              LG_XT1110{DD}_{FFF} AS XT,
              Tbl_WB_{FFF}_{DD}_WeighingFixes AS WeighingFix
            WHERE
              XT.PARLOGREF=WeighingFix.syncRef AND
              XT.A_BAGS<>WeighingFix.customsBundleCount AND
              ISNULL(WeighingFix.customsBundleCount, 0)<>0
          `
        )
      )
      .then(respondWithResult(res))
      .catch(handleError);
  };
}
