import { Request } from "restify";

import { PlanType } from "../../constants";
import { buildSearchInfo, getRecords, getSQLDate } from "../../helpers";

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
`;

const baseFields = `
  STL.LOGICALREF AS id,
  CAST(ORF.SPECODE AS smallint) AS planType,  
  ORF.FICHENO AS orderNr,
  STF.FICHENO AS dispatchNr,
  STF.DATE_ AS dispatchDate,
  INV.FICHENO AS invoiceNr,
  [Plan].planNr AS planNr,
  PlanOrder.realBundleCount AS bundleCount,  
  Driver.name AS driverName,
  Vehicle.plateNr AS plateNr,
  Weighing.secondWeightDate AS lastTransactionDate,
  CL.DEFINITION_ AS clientName,
  IT.CODE AS itemCode,
  IT.NAME AS itemName,
  (
    CASE
      WHEN STL.TRRATE=0 THEN
        STL.PRICE
      ELSE
        STL.PRICE/STL.TRRATE
    END
  ) AS price,  
  STL.AMOUNT * (STL.UINFO2 / STL.UINFO1) AS selfWeight,
  ISNULL(WeighingFix.customsWeight, 0) AS customsWeight
`;

const condition = `
  [Plan].planType<>${PlanType.Purchase} AND
  PlanOrder.[plan]=[Plan].id AND
  Weighing.[plan]=[Plan].id AND    
  VehicleEntrance.id=Weighing.vehicleEntrance AND
  Driver.id=VehicleEntrance.driver AND
  Vehicle.id=VehicleEntrance.vehicle AND    
  OLN.LOGICALREF=PlanOrder.[order] AND  
  ORF.LOGICALREF=OLN.ORDFICHEREF AND  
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
        { fields: "[Plan].planNr", value: searchInfo.planNr },
        { fields: "STF.FICHENO", value: searchInfo.dispatchNr },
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
        filter = `
            ${filter} AND
            ORF.SPECODE='0${searchInfo.planType}'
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
