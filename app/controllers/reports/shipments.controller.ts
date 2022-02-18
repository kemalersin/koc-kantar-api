import { Request, Response, Next } from "restify";

import config from "../../config";
import { ItemType, PlanType } from "../../constants";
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
  LG_{FFF}_{DD}_ORFLINE AS OLN,
  LG_{FFF}_{DD}_ORFICHE AS ORF,
  LG_{FFF}_{DD}_STFICHE AS STF,    
  LG_{FFF}_{DD}_STLINE AS STL
  LEFT OUTER JOIN
    Tbl_WB_{FFF}_{DD}_WeighingFixes AS WeighingFix
      ON WeighingFix.syncRef=STL.LOGICALREF
  LEFT OUTER JOIN
    LG_{FFF}_{DD}_INVOICE AS INV
      ON INV.LOGICALREF=STL.INVOICEREF
  LEFT OUTER JOIN
    LG_XT1110{DD}_{FFF} AS XT
      ON XT.PARLOGREF=STL.LOGICALREF 
  LEFT OUTER JOIN
    (
      SELECT
        SOURCELINK,
        SUM(AMOUNT * UINFO2/UINFO1) AS AMOUNT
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
  CAST(ORF.SPECODE AS smallint) AS planType,  
  ORF.FICHENO AS orderNr,
  STF.FICHENO AS dispatchNr,
  STF.DATE_ AS dispatchDate,
  INV.FICHENO AS invoiceNr,
  [Plan].planNr AS planNr,  
  Driver.name AS driverName,
  Vehicle.plateNr AS plateNr,
  Weighing.secondWeightDate AS lastTransactionDate,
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
      WHEN STL.TRRATE=0 THEN
        STL.PRICE
      ELSE
        STL.PRICE/STL.TRRATE
    END
  ) AS price,  
  PlanOrder.realAmount AS selfWeight,
  (
    CASE ISNULL(WeighingFix.customsBundleCount, 0)
      WHEN 0 THEN PlanOrder.realBundleCount
    ELSE
      WeighingFix.customsBundleCount
    END
  ) AS bundleCount,
  ISNULL(WeighingFix.customsWeight, 0) AS customsWeight,
  ISNULL(RTL.AMOUNT, 0) AS returnWeight,
  XT.A_LOT AS lot
`;

const condition = `
  [Plan].planType<>${PlanType.Purchase} AND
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
  STL.ORDTRANSREF=PlanOrder.[order] AND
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
        { fields: "IT.CODE,IT.NAME", value: searchInfo.item },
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
        filter =
          +searchInfo.planType === PlanType.DomesticProduct
            ? `
            ${filter} AND
            IT.CARDTYPE=12 AND
            ORF.SPECODE='0${PlanType.Domestic}'          
          `
            : `
            ${filter} AND
            ORF.SPECODE='0${searchInfo.planType}'
          `;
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
