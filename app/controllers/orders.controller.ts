import { forEach } from "lodash";
import { Request } from "restify";

import { PlanType } from "../constants";

import { getRecords } from "../helpers";

const baseTable = `LG_{FFF}_{DD}_ORFLINE AS OLN`;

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
                !synced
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
  L_CAPIWHOUSE AS WHS,
  LG_{FFF}_CLCARD AS CL,
  LG_{FFF}_ITEMS AS ITM,
  LG_{FFF}_{DD}_ORFICHE AS ORF,
  ${baseTable}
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
  ORF.DOCODE AS docNr,  
  ORF.DATE_ AS orderDate,
  ORF.TRCODE AS orderType,
  CL.LOGICALREF AS [client.id],  
  CL.CODE AS [client.code],  
  CL.DEFINITION_ AS [client.name],
  CL.CODE AS clientCode,    
  CL.DEFINITION_ AS clientName,     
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
  ITM.CARDTYPE AS [item.cardType],
  CAST(
    (
      CASE
        WHEN ITM.TRACKTYPE=0 THEN 0
        ELSE 1
      END
    ) AS BIT
  ) AS [item.tracked],
  WHS.NR AS [warehouse.id],
  WHS.NAME AS [warehouse.name],

  (OLN.AMOUNT * OLN.UINFO2/OLN.UINFO1) AS orderAmount,
  (${shippedAmount} * OLN.UINFO2/OLN.UINFO1) AS shippedAmount,
   
  ROUND(
    ((OLN.AMOUNT - ${shippedAmount}) * OLN.UINFO2/OLN.UINFO1) -
    ISNULL(planOrders.amount, 0), 1
  ) AS remAmount, 

  OLN.PRICE AS price,
  OLN.TOTAL AS total,
  
  ROUND(
    ((OLN.AMOUNT - ${shippedAmount}) * OLN.UINFO2/OLN.UINFO1) -
    ISNULL(planOrders.amount, 0), 1
  ) AS planAmount
`;

const condition = `
  CL.LOGICALREF=ORF.CLIENTREF AND
  ORF.LOGICALREF=OLN.ORDFICHEREF AND        
  ORF.STATUS=4 AND
  ORF.CANCELLED=0 AND        
  ITM.LOGICALREF=OLN.STOCKREF AND
  OLN.LINETYPE=0 AND
  OLN.CANCELLED=0 AND
  OLN.CLOSED=0 AND
  (
    (OLN.AMOUNT-${shippedAmount}) * OLN.UINFO2/OLN.UINFO1
  ) - 
  (
    CASE
      WHEN ORF.CYPHCODE='AT' THEN 0
      ELSE ISNULL(planOrders.amount, 0)
    END
  )>0.001 AND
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
      if (+req.query.orderType === PlanType.Transfer) {
        filter = `${filter} AND ORF.CYPHCODE='AT'`;
      }
      else {      
        filter = `${filter} AND ORF.CYPHCODE<>'AT'`;

        if (+req.query.orderType === PlanType.Purchase) {
          filter = `${filter} AND ORF.TRCODE=2`;
        }
        else {
          filter = `${filter} AND ORF.TRCODE=1`
        }
      }

      filter = `    
        ${filter} AND
          OLN.LOGICALREF NOT IN (${req.query.exclusion || 0})
      `;

      if (+req.query.clientId) {
        filter = `
          ${filter} AND
            ORF.CLIENTREF=${req.query.clientId}    
        `;     
      } 

      if (req.query.q) {
        filter = `    
          ${filter} AND (
            ORF.FICHENO LIKE '%${req.query.q}%' OR
            ORF.DOCODE LIKE '%${req.query.q}%' OR            
            CL.CODE LIKE '%${req.query.q}%' OR
            CL.DEFINITION_ LIKE '%${req.query.q}%' OR              
            ITM.CODE LIKE '%${req.query.q}%' OR
            ITM.NAME LIKE '%${req.query.q}%' OR
            VRNT.CODE LIKE '%${req.query.q}%' OR
            VRNT.NAME LIKE '%${req.query.q}%'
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
        buildSearchInfo("ITM.CODE,ITM.NAME,VRNT.CODE,VRNT.NAME", searchInfo.item);
  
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
