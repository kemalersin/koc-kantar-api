import { Request, Response, Next } from "restify";

import config from "../../config";
import { PlanType } from "../../constants";
import {
  buildSearchInfo,
  getRecords,
  getSQLDate,
  handleError,
  respondWithResult,
  setFirmAndPeriod,
} from "../../helpers";

const baseTable = "Tbl_WB_{FFF}_{DD}_Weighings AS Weighing";

const tables = `
  ${baseTable}, 
  Tbl_WB_{FFF}_{DD}_Plans AS [Plan],   
  Tbl_WB_{FFF}_{DD}_PlanOrders AS PlanOrder,  
  Tbl_WB_VehicleEntrances AS VehicleEntrance,
  Tbl_WB_Drivers AS Driver,
  Tbl_WB_Vehicles AS Vehicle,      
  LG_{FFF}_CLCARD AS CL,
  LG_{FFF}_ITEMS AS IT,  
  LG_{FFF}_{DD}_ORFLINE AS OLN
  LEFT OUTER JOIN
    LG_{FFF}_VARIANT AS VRNT
      ON VRNT.LOGICALREF=OLN.VARIANTREF AND ISNULL(OLN.VARIANTREF, 0)>0,
  LG_{FFF}_{DD}_ORFICHE AS ORF,
  LG_{FFF}_{DD}_STFICHE AS STF,    
  LG_{FFF}_{DD}_STLINE AS STL
  LEFT OUTER JOIN
    LG_{FFF}_{DD}_INVOICE AS INV
      ON INV.LOGICALREF=STL.INVOICEREF
  LEFT OUTER JOIN
    (
      SELECT
        SOURCELINK,
        SUM(
          AMOUNT *
          (
            CASE WHEN UINFO1=0 OR UINFO2=0 THEN 1
            ELSE UINFO2/UINFO1
            END
          )
        ) AS AMOUNT
      FROM
        LG_{FFF}_{DD}_STLINE
      WHERE
        TRCODE=3 AND
        SOURCELINK<>0
      GROUP BY
        SOURCELINK        
    ) AS RTL ON RTL.SOURCELINK=STL.LOGICALREF            
`;

const baseFields = `
  STL.LOGICALREF AS id,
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
  STF.FICHENO AS dispatchNr,
  STF.DATE_ AS dispatchDate,
  INV.FICHENO AS invoiceNr,
  [Plan].planNr AS planNr,  
  Driver.name AS driverName,
  Driver.phoneNr AS phoneNr,  
  Vehicle.plateNr AS plateNr,
  Weighing.secondWeightDate AS lastTransactionDate,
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
      WHEN STL.TRRATE=0 THEN
        STL.PRICE
      ELSE
        STL.PRICE/STL.TRRATE
    END
  ) AS price,  
  PlanOrder.realAmount AS selfWeight,
  (STL.AMOUNT * STL.UINFO2/STL.UINFO1) AS dispatchWeight,
  ISNULL(RTL.AMOUNT, 0) AS returnWeight
`;

const condition = `
  PlanOrder.[plan]=[Plan].id AND
  (
    PlanOrder.marked IS NULL OR
    PlanOrder.marked=0
  ) AND   
  (
    PlanOrder.deleteInWeighing IS NULL OR
    PlanOrder.deleteInWeighing=0
  ) AND
  Weighing.[plan]=[Plan].id AND    
  VehicleEntrance.id=Weighing.vehicleEntrance AND
  Driver.id=VehicleEntrance.driver AND
  Vehicle.id=VehicleEntrance.vehicle AND    
  OLN.LOGICALREF=PlanOrder.[order] AND  
  ORF.LOGICALREF=OLN.ORDFICHEREF AND  
  STF.CANCELLED=0 AND
  STF.LOGICALREF=Weighing.syncRef AND  
  STL.STFICHEREF=Weighing.syncRef AND
  (
    STL.ORDTRANSREF=PlanOrder.[order] OR
    (ORF.CYPHCODE='AT' AND STL.TRCODE=25 AND STL.IOCODE=2)
  ) AND
  STL.LINETYPE=0 AND
  IT.LOGICALREF=STL.STOCKREF AND
  CL.LOGICALREF=STF.CLIENTREF
`;

const sort = {
  over: "Weighing.id asc",
  orderBy: "dispatchDate",
  order: "asc",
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
            IT.NAME LIKE '%${req.query.q}%' OR
            VRNT.CODE LIKE '%${req.query.q}%' OR
            VRNT.NAME LIKE '%${req.query.q}%' OR
            Driver.name LIKE '%${req.query.q}%' OR
            Vehicle.plateNr LIKE '%${req.query.q}%'
          )             
        `;
    }

    if (req.query.searchInfo) {
      const searchInfo = JSON.parse(req.query.searchInfo);

      const searchQuery = buildSearchInfo([
        { fields: "ORF.FICHENO", value: searchInfo.orderNr },
        { fields: "STF.FICHENO", value: searchInfo.dispatchNr },
        { fields: "INV.FICHENO", value: searchInfo.invoiceNr },
        { fields: "CL.CODE,CL.DEFINITION_", value: searchInfo.client },
        { fields: "IT.CODE,IT.NAME,VRNT.CODE,VRNT.NAME", value: searchInfo.item },
        { fields: "Carrier.TITLE", value: searchInfo.carrier },
        { fields: "Vehicle.plateNr", value: searchInfo.plateNr },
        { fields: "Driver.name,Driver.tckNr", value: searchInfo.driver },
      ]);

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
        } else if (+searchInfo.planType === PlanType.Purchase) {
          filter = `${filter} AND ORF.TRCODE=2 AND ORF.CYPHCODE<>'AT'`;
        }
      } else {
        filter = `${filter} AND [Plan].planType NOT IN (${PlanType.Purchase}, ${PlanType.Transfer})`;
      }

      if (+searchInfo.weighbridge) {
        filter = `
              (
                ${filter}
              ) AND ( 
                VehicleEntrance.weighbridge=${searchInfo.weighbridge}
              )
            `;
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

export function cancel() {
  return (req: Request, res: Response, next: Next) => {
    config.sql
      .query(
        setFirmAndPeriod(
          req,
          `
            BEGIN
              UPDATE
                LG_{FFF}_{DD}_INVOICE
              SET
                CANCELLED=1
              FROM
                LG_{FFF}_{DD}_INVOICE AS INV,
                LG_{FFF}_{DD}_STFICHE AS STF
              WHERE
                STF.TRCODE=8 AND 
                STF.FICHENO='${req.params.dispatchNr}' AND
                INV.LOGICALREF=STF.INVOICEREF

              UPDATE
                LG_{FFF}_{DD}_STFICHE
              SET
                CANCELLED=1
              WHERE
                TRCODE=8 AND
                FICHENO='${req.params.dispatchNr}'
            END
          `
        )
      )
      .then(respondWithResult(res))
      .catch(handleError);
  };
}
