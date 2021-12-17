import { forEach } from "lodash";
import { Request, Response, Next } from "restify";

import config from "../config";
import { ItemType, PlanType } from "../constants";
import {
  setFirmAndPeriod,
  respondWithResult,
  handleError,
  getRecords,
  getSQLDate,
} from "../helpers";

const baseTable = "LG_{FFF}_{DD}_ORFLINE AS OLN";

const tables = ` 
  LG_{FFF}_CLCARD AS CL,
  LG_{FFF}_ITEMS AS IT,  
  LG_{FFF}_{DD}_ORFICHE AS ORF,
  ${baseTable}
  LEFT OUTER JOIN
    LG_XT1070{DD}_{FFF} AS XT
      ON XT.PARLOGREF=OLN.LOGICALREF    
`;

const baseFields = `
  OLN.LOGICALREF AS id,
  ORF.FICHENO AS orderNr,
  ORF.DOCODE AS docNr,  
  ORF.DATE_ AS orderDate,
  (
    CASE ORF.SPECODE
      WHEN '' THEN 3
      ELSE CAST(ORF.SPECODE AS tinyint)
    END
  ) AS ficheType,   
  CL.DEFINITION_ AS clientName,
  IT.CODE AS itemCode,
  IT.NAME AS itemName,  
  (
    CASE
      WHEN CAST(ISNULL(XT.A_FASON, 0) AS bit)=1 THEN ${ItemType.Contract}
      WHEN CAST(ISNULL(XT.A_TICARI, 0) AS bit)=1 THEN ${ItemType.Commercial}
      ELSE ${ItemType.OwnProduct}
    END         
  ) AS itemType,  
  OLN.AMOUNT * (OLN.UINFO2 / OLN.UINFO1) AS amount, 
  (
    CASE ISNULL(XT.A_BAGS, 0)
      WHEN 0 THEN 1
      ELSE XT.A_BAGS
    END
  ) AS bundleCount,   
  (
    CASE ISNULL(XT.A_BAGS, 0)
      WHEN 0 THEN 1
      ELSE XT.A_BAGS
    END
  ) AS bundleWeight  
`;

const condition = `
  ORF.TRCODE=1 AND
  ORF.LOGICALREF=OLN.ORDFICHEREF AND  
  (
    ORF.SPECODE='0${PlanType.ExportRegistered}' OR
    ORF.SPECODE='0${PlanType.Export}' OR
    ORF.SPECODE='0${PlanType.UsdInvoice}'
  ) AND
  OLN.LINETYPE=0 AND
  IT.LOGICALREF=OLN.STOCKREF AND
  CL.LOGICALREF=ORF.CLIENTREF AND
  OLN.LOGICALREF IN (
    SELECT
      ORDTRANSREF
    FROM
      LG_{FFF}_{DD}_STLINE
    WHERE
      CANCELLED=0 AND
      ORDTRANSREF=OLN.LOGICALREF
  ) AND
  OLN.LOGICALREF NOT IN (
    SELECT
      [order]
    FROM
      Tbl_WB_{FFF}_{DD}_PlanOrders
    WHERE
      [order]=OLN.LOGICALREF
  )
`;

const sort = {
  over: "ORF.DATE_ desc",
  orderBy: "orderDate",
  order: "desc",
};

export function query() {
  return getRecords(baseTable, tables, baseFields, sort, (req: Request) => {
    var filter = condition;

    if (req.query.q) {
      filter = `
          ${filter} AND (
            ORF.FICHENO LIKE '%${req.query.q}%' OR       
            ORF.DOCODE LIKE '%${req.query.q}%' OR            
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
      buildSearchInfo("ORF.DOCODE", searchInfo.docNr);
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

      if (searchInfo.beginDate) {
        filter += searchInfo.endDate
          ? `
                  AND (
                    (
                      CAST(ORF.DATE_ AS date) BETWEEN '${getSQLDate(
                        searchInfo.beginDate
                      )}' AND '${getSQLDate(searchInfo.endDate)}'
                    ) OR (
                      CAST(ORF.DATE_ AS date) BETWEEN '${getSQLDate(
                        searchInfo.beginDate
                      )}' AND '${getSQLDate(searchInfo.endDate)}'
                    )
                  )
                `
          : `
                  AND  (
                    CAST(ORF.DATE_ AS date)='${getSQLDate(
                      searchInfo.beginDate
                    )}' OR
                    CAST(ORF.DATE_ AS date)='${getSQLDate(
                      searchInfo.beginDate
                    )}'
                  )
                `;
      }
    }

    return filter;
  });
}

export function fix() {
  return (req: Request, res: Response, next: Next) => {
    const orderCondition = `
      ORF.TRCODE=1 AND              
      ORF.FICHENO='${req.params.orderNr}' AND
      (
        ORF.SPECODE='0${PlanType.ExportRegistered}' OR
        ORF.SPECODE='0${PlanType.Export}' OR
        ORF.SPECODE='0${PlanType.UsdInvoice}'
      ) AND
      OLN.ORDFICHEREF=ORF.LOGICALREF      
    `;

    config.sql
      .query(
        setFirmAndPeriod(
          `
            BEGIN
              UPDATE
                LG_{FFF}_{DD}_ORFLINE
              SET
                SHIPPEDAMOUNT=0
              FROM
                LG_{FFF}_{DD}_ORFICHE AS ORF,
                LG_{FFF}_{DD}_ORFLINE AS OLN 
              WHERE
                ${orderCondition}                       

              UPDATE
                LG_{FFF}_{DD}_STLINE
              SET
                ORDFICHEREF=0,
                ORDTRANSREF=0              
              FROM
                LG_{FFF}_{DD}_STLINE AS STL,
                LG_{FFF}_{DD}_ORFICHE AS ORF,
                LG_{FFF}_{DD}_ORFLINE AS OLN
              WHERE              
                ${orderCondition} AND
                STL.ORDFICHEREF=ORF.LOGICALREF AND
                STL.ORDTRANSREF=OLN.LOGICALREF
            END
          `
        )
      )
      .then(respondWithResult(res))
      .catch(handleError);
  };
}
