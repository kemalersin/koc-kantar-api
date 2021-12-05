import { forEach } from "lodash";
import { Request } from "restify";

import { getRecords } from "../helpers";

const baseTable = `LG_{FFF}_{DD}_ORFLINE AS OLN`;

const tables = `
  L_CAPIWHOUSE AS WHS,
  LG_{FFF}_CLCARD AS CL,
  LG_{FFF}_ITEMS AS ITM,
  LG_{FFF}_{DD}_ORFICHE AS ORF,
  ${baseTable}
  LEFT OUTER JOIN
    LG_XT1070{DD}_{FFF} AS XT
      ON XT.PARLOGREF=OLN.LOGICALREF 
  LEFT OUTER JOIN
    (
      SELECT
        PO2.[order],
        SUM(PO2.amount) AS amount
      FROM
        Tbl_WB_{FFF}_{DD}_PlanOrders AS PO1
        JOIN Tbl_WB_{FFF}_{DD}_Plans AS PLN
          ON PLN.id=PO1.[plan]        
        JOIN Tbl_WB_{FFF}_{DD}_PlanOrders AS PO2
          ON PO2.[order]=PO1.[order] AND PO2.[plan]=PO1.[plan]
      WHERE
        (
            PLN.status IN (1, 2) AND (
            PO2.marked IS NULL OR
            PO2.marked=0
          )
        ) OR (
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
      GROUP BY
        PO2.[order]
    ) AS planOrders
      ON planOrders.[order]=OLN.LOGICALREF
`;

const fields = `
  OLN.LOGICALREF AS id,
  ORF.FICHENO AS orderNr,
  ORF.DATE_ AS orderDate,
  ORF.TRCODE AS orderType,
  CL.LOGICALREF AS [client.id],  
  CL.CODE AS [client.code],  
  CL.DEFINITION_ AS [client.name],   
  ITM.LOGICALREF AS [item.id],  
  ITM.CODE AS [item.code],  
  ITM.NAME AS [item.name],    
  WHS.NR AS [warehouse.id],
  WHS.NAME AS [warehouse.name],
  (OLN.AMOUNT * OLN.UINFO2/OLN.UINFO1) AS amount,
  (OLN.SHIPPEDAMOUNT * OLN.UINFO2/OLN.UINFO1) AS shippedAmount,           
  OLN.PRICE AS price,
  OLN.TOTAL AS total,
  (
    CASE ISNULL(XT.A_BAGA, 0)
      WHEN 0 THEN 1
      ELSE XT.A_BAGA
    END
  ) AS bundleWeight,
  CEILING((
    (OLN.AMOUNT - OLN.SHIPPEDAMOUNT) * OLN.UINFO2/OLN.UINFO1
  ) - ISNULL(planOrders.amount, 0)) AS remAmount, 
  (
    CASE ISNULL(XT.A_BAGA, 0)
      WHEN 0 THEN ISNULL(XT.A_BAGS, 1)
      ELSE
        CEILING(
          (
            (
              (OLN.AMOUNT - OLN.SHIPPEDAMOUNT) * OLN.UINFO2/OLN.UINFO1
            ) - ISNULL(planOrders.amount, 0)
          ) / XT.A_BAGA
        )
    END    
  ) AS bundleCount,
  XT.A_LOT AS lot
`;

const condition = `
  CL.LOGICALREF=ORF.CLIENTREF AND
  ORF.LOGICALREF=OLN.ORDFICHEREF AND        
  ORF.STATUS=4 AND
  ORF.CANCELLED=0 AND        
  ITM.LOGICALREF=OLN.STOCKREF AND
  OLN.CANCELLED=0 AND
  OLN.CLOSED=0 AND
  ((OLN.AMOUNT-OLN.SHIPPEDAMOUNT) * OLN.UINFO2/OLN.UINFO1) - ISNULL(planOrders.amount, 0)>0 AND
  WHS.NR=OLN.SOURCEINDEX AND
  WHS.FIRMNR={FFF} 
`;

const sort = {
  over: "ORF.TRCODE",
  orderBy: "orderNr",
};

export function query() {
  return getRecords(baseTable, tables, fields, sort, (req: Request) => {
    var filter = condition;

    if (req.query) {
      filter = `    
        ${filter} AND (
          ORF.TRCODE=${req.query.orderType} AND
          OLN.LOGICALREF NOT IN (${req.query.exclusion || 0})
        )
      `;

      if (+req.query.clientId) {
        filter = `
          ${filter} AND
          (
            ORF.CLIENTREF=${req.query.clientId}    
          )
        `;     
      } 

      if (req.query.q) {
        filter = `    
          ${filter} AND (
            ORF.FICHENO LIKE '%${req.query.q}%' OR
            CL.CODE LIKE '%${req.query.q}%' OR
            CL.DEFINITION_ LIKE '%${req.query.q}%' OR              
            ITM.CODE LIKE '%${req.query.q}%' OR
            ITM.NAME LIKE '%${req.query.q}%' OR
            XT.A_LOT LIKE '%${req.query.q}%'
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
        buildSearchInfo("CL.CODE,CL.DEFINITION_", searchInfo.client);
        buildSearchInfo("ITM.CODE,ITM.NAME", searchInfo.item);
  
        if (searchQuery) {
          filter = `
            (
              ${filter}
            ) AND (      
              ${searchQuery}
            )
          `;
        }       
      }      
    }

    return filter;
  });
}
