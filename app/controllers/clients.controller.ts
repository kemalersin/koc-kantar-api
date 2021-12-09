import { Request } from "restify";

import { getRecords } from "../helpers";

const baseTable = `LG_{FFF}_CLCARD AS CL`;

const tables = `
  ${baseTable},
  L_CAPIFIRM AS FRM,  
  L_CURRENCYLIST AS CURR       
`;

const fields = `
  CL.LOGICALREF AS id,
  CL.CODE AS code,
  CL.DEFINITION_ AS name,
  CL.TAXNR AS taxNr,
  CL.SPECODE AS speCode,  
  CL.CITY AS city,
  CL.COUNTRY AS country,
  CURR.CURCODE AS [currency.code],
  CURR.CURNAME AS [currency.name],  
  CURR.CURSYMBOL AS [currency.symbol]
`;

const condition = `
  FRM.NR={FFF} AND
  CURR.FIRMNR={FFF} AND
  (
    CL.CCURRENCY=0 AND CURR.CURTYPE=FRM.LOCALCTYP OR
    CL.CCURRENCY<>0 AND CURR.CURTYPE=CL.CCURRENCY
  ) AND
  CL.CARDTYPE<>22 AND
  CL.ACTIVE=0 AND
  CL.LOGICALREF IN (
    SELECT
      CLIENTREF
    FROM
      LG_{FFF}_{DD}_ORFICHE AS ORF
    WHERE
      STATUS=4 AND
      CANCELLED=0 AND 
      CLIENTREF=CL.LOGICALREF AND
      LOGICALREF IN (
        SELECT
          ORDFICHEREF
        FROM
          LG_{FFF}_{DD}_ORFLINE AS OLN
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
        WHERE
          CANCELLED=0 AND
          CLOSED=0 AND
          UINFO1<>0 AND
          UINFO2<>0 AND
          ((OLN.AMOUNT-OLN.SHIPPEDAMOUNT) * UINFO2/UINFO1)-ISNULL(planOrders.amount, 0)>0 AND
          ORDFICHEREF=ORF.LOGICALREF
      )
  ) 
`;

const sort = {
  over: "CODE",
  orderBy: "code",
};

export function query() {
  return getRecords(baseTable, tables, fields, sort, (req: Request) => {
    var filter = condition;

    if (req.query.q) {
      filter = `
        ${filter} AND (
          CL.CODE LIKE '%${req.query.q}%' OR
          CL.DEFINITION_ LIKE '%${req.query.q}%' OR
          CL.TAXNR LIKE '%${req.query.q}%' OR  
          CL.CITY LIKE '%${req.query.q}%' OR                   
          CL.COUNTRY LIKE '%${req.query.q}%'           
        )
      `;
    }

    return filter;
  });
}