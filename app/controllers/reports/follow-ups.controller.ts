import { forEach } from "lodash";
import { Request, Response, Next } from "restify";

import config from "../../config";
import { ItemType, PlanType, RemStatus } from "../../constants";

import { getRecords, getSQLDate, handleError, respondWithResult, setFirmAndPeriod } from "../../helpers";

const baseTable = "LG_{FFF}_{DD}_ORFICHE AS ORF";

const tables = `
  ${baseTable},
  LG_{FFF}_CLCARD AS CL,
  LG_{FFF}_ITEMS AS IT,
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
        ) AS weighingAmount     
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
            syncRef IS NULL OR
            syncRef<=0
        )
      GROUP BY
        PO2.[order]
    ) AS planOrders
      ON planOrders.[order]=OLN.LOGICALREF   
`;

const baseFields = `
  (
    CASE ORF.TRCODE
      WHEN 1 THEN CAST(ORF.SPECODE AS smallint)
      ELSE ${PlanType.Purchase}
    END
  ) AS planType,
  ORF.FICHENO AS orderNr,
  ORF.DATE_ AS orderDate,
  OLN.LOGICALREF AS orderRef,
  OLN.CLOSED AS closed,  
  CL.CODE AS clientCode,  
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
      WHEN OLN.SHIPPEDAMOUNT > OLN.AMOUNT THEN
        0
      ELSE
        (OLN.AMOUNT - OLN.SHIPPEDAMOUNT) * OLN.UINFO2/OLN.UINFO1
      END
  ) AS remAmount,  
  (OLN.SHIPPEDAMOUNT * OLN.UINFO2/OLN.UINFO1) AS shippedAmount,  
  ISNULL(planOrders.weighingAmount, 0) AS weighingAmount,
  (
    CASE ISNULL(XT.A_BAGA, 0)
      WHEN 0 THEN
        CASE ISNULL(XT.A_BAGS, 0)
          WHEN 0 THEN 1
        ELSE
          XT.A_BAGS 
        END 
      ELSE
        CEILING(OLN.AMOUNT * OLN.UINFO2/OLN.UINFO1 / XT.A_BAGA)
    END    
  ) AS bundleCount,
  (
    CASE 
      WHEN
        OLN.SHIPPEDAMOUNT<=0 THEN 0
      ELSE
        100 / ((OLN.AMOUNT * OLN.UINFO2/OLN.UINFO1) / (OLN.SHIPPEDAMOUNT * OLN.UINFO2/OLN.UINFO1))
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

      if (+searchInfo.planType) {
        if (+searchInfo.planType === PlanType.Purchase) {
          filter = `
            ${filter} AND
            ORF.TRCODE=2
          `;
        } else {
          filter =
            +searchInfo.planType === PlanType.DomesticProduct
              ? `
                ${filter} AND
                ORF.TRCODE=1 AND
                IT.CARDTYPE=12 AND
                ORF.SPECODE='0${PlanType.Domestic}'          
              `
          : `
              ${filter} AND
              ORF.TRCODE=1 AND
              ORF.SPECODE='0${searchInfo.planType}'
            `;
        }
      }

      if (+searchInfo.itemType) {
          filter = `
            ${filter} AND (
              (
                ${+searchInfo.itemType}=${ItemType.Contract} AND
                XT.A_FASON=1
              ) OR (
                ${+searchInfo.itemType}=${ItemType.Commercial} AND
                XT.A_TICARI=1
              ) OR (
                ${+searchInfo.itemType}=${ItemType.OwnProduct} AND
                XT.A_FASON=0 AND
                XT.A_TICARI=0
              )
            )   
          `;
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
              OLN.AMOUNT * OLN.UINFO2/OLN.UINFO1 -
              OLN.SHIPPEDAMOUNT * OLN.UINFO2/OLN.UINFO1>0             
            )
              
          `
            : `
            (
              ${filter}
            ) AND (
              OLN.CLOSED=1 OR
              ( 
                OLN.AMOUNT * OLN.UINFO2/OLN.UINFO1 -
                OLN.SHIPPEDAMOUNT * OLN.UINFO2/OLN.UINFO1<=0                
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
