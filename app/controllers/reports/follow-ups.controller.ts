import { forEach } from "lodash";
import { Request, Response, Next } from "restify";

import config from "../../config";
import { PlanType, RemStatus } from "../../constants";

import {
  getRecords,
  getSQLDate,
  handleError,
  respondWithResult,
  setFirmAndPeriod,
} from "../../helpers";

const baseTable = "LG_{FFF}_{DD}_ORFICHE AS ORF";

const shippedAmount = `(
  CASE
    WHEN ORF.CYPHCODE='AT' THEN ISNULL(syncedOrders.weighingAmount, 0)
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
      ) AS weighingAmount     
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
      PO2.[order] IN (
        SELECT
          LOGICALREF
        FROM
          LG_{FFF}_{DD}_ORFLINE
        WHERE
          LOGICALREF=PO2.[order]
      ) AND      
      PLN.id IN (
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
    GROUP BY
      PO2.[order]
  )
`;

const tables = `
  ${baseTable},
  LG_{FFF}_CLCARD AS CL,
  LG_{FFF}_ITEMS AS IT,
  LG_{FFF}_{DD}_ORFLINE AS OLN
  LEFT OUTER JOIN
    LG_{FFF}_VARIANT AS VRNT
      ON VRNT.LOGICALREF=OLN.VARIANTREF AND ISNULL(OLN.VARIANTREF, 0)>0
  LEFT OUTER JOIN
    ${getPlanOrder(false)} AS planOrders ON planOrders.[order]=OLN.LOGICALREF  
  LEFT OUTER JOIN     
    ${getPlanOrder(
      true
    )} AS syncedOrders ON syncedOrders.[order]=OLN.LOGICALREF 
`;

const baseFields = `
  (
    CASE ORF.CYPHCODE
      WHEN 'AT' THEN ${PlanType.Transfer}
      ELSE
        CASE ORF.TRCODE
          WHEN 1 THEN ${PlanType.Domestic}
          ELSE ${PlanType.Purchase}
        END
      END
  ) AS planType,
  ORF.FICHENO AS orderNr,
  ORF.DOCODE AS docNr,
  ORF.DATE_ AS orderDate,
  OLN.LOGICALREF AS orderRef,
  OLN.CLOSED AS closed,  
  CL.CODE AS clientCode,  
  CL.DEFINITION_ AS clientName,
  CASE
    WHEN ISNULL(OLN.VARIANTREF, 0)>0 THEN VRNT.CODE
    ELSE IT.CODE
  END AS itemCode,
  CASE
    WHEN ISNULL(OLN.VARIANTREF, 0)>0 THEN VRNT.NAME
    ELSE IT.NAME
  END AS itemName,
  OLN.VARIANTREF AS variantRef,
  (
    CASE
      WHEN OLN.TRRATE=0 THEN
        OLN.PRICE
      ELSE
        OLN.PRICE/OLN.TRRATE
    END
  ) AS price,  
  (OLN.AMOUNT * OLN.UINFO2/OLN.UINFO1) AS orderAmount, 
  (
    CASE
      WHEN ${shippedAmount} > OLN.AMOUNT THEN
        0
      ELSE
        (
          OLN.AMOUNT - ${shippedAmount}
        ) * OLN.UINFO2/OLN.UINFO1
      END
  ) AS remAmount,  
  (
    ${shippedAmount} * OLN.UINFO2/OLN.UINFO1
  ) AS shippedAmount,  
  ISNULL(planOrders.weighingAmount, 0) AS weighingAmount,
  (
    CASE 
      WHEN
      ${shippedAmount}<=0 THEN 0
      ELSE
        100 / ((OLN.AMOUNT * OLN.UINFO2/OLN.UINFO1) / (
          ${shippedAmount} * OLN.UINFO2/OLN.UINFO1
        )
      )
    END
  ) AS percentage
`;

const condition = `
  ORF.CANCELLED=0 AND
  OLN.LINETYPE=0 AND    
  OLN.ORDFICHEREF=ORF.LOGICALREF AND  
  IT.LOGICALREF=OLN.STOCKREF AND
  CL.LOGICALREF=ORF.CLIENTREF 
`;

const sort = {
  over: "OLN.LOGICALREF asc",
  orderBy: "orderNr",
  order: "asc",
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
            IT.NAME LIKE '%${req.query.q}%' OR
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
      buildSearchInfo("IT.CODE,IT.NAME,VRNT.CODE,VRNT.NAME", searchInfo.item);

      if (searchQuery) {
        filter = `
          (
            ${filter}
          ) AND (      
            ${searchQuery}
          )
        `;
      }

      if (+searchInfo.planType) {
        if (+searchInfo.planType === PlanType.Transfer) {
          filter = `${filter} AND ORF.CYPHCODE='AT'`;
        } else {
          filter = `${filter} AND ORF.CYPHCODE<>'AT'`;

          if (+searchInfo.planType === PlanType.Purchase) {
            filter = `${filter} AND ORF.TRCODE=2`;
          } else {
            filter = `${filter} AND ORF.TRCODE=1`;
          }
        }
      }

      if (+searchInfo.remStatus) {
        filter =
          +searchInfo.remStatus === RemStatus.Exists
            ? `
            (
              ${filter}
            ) AND
            OLN.CLOSED=0 AND
            ( 
              ORF.CYPHCODE='AT' OR
              OLN.AMOUNT * OLN.UINFO2/OLN.UINFO1 -
              ${shippedAmount} * OLN.UINFO2/OLN.UINFO1>0             
            )
              
          `
            : `
            (
              ${filter}
            ) AND (
              OLN.CLOSED=1 OR
              ( 
                ORF.CYPHCODE<>'AT' AND
                OLN.AMOUNT * OLN.UINFO2/OLN.UINFO1 -
                ${shippedAmount} * OLN.UINFO2/OLN.UINFO1<=0                
              )              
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

export function close() {
  return (req: Request, res: Response, next: Next) => {
    config.sql
      .query(
        setFirmAndPeriod(
          req,
          `
            UPDATE
              LG_{FFF}_{DD}_ORFLINE
            SET
              CLOSED=1
            WHERE
              LOGICALREF=${req.params.orderRef}
          `
        )
      )
      .then(respondWithResult(res))
      .catch(handleError);
  };
}
