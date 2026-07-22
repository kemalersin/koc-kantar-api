import { set, transform } from "lodash";
import { Request, Response, Next } from "restify";
import restifyErrors from "restify-errors";

import { updatePlanAndVehicleEntranceStatus } from "./plans.controller";
import { getWeighingHistories } from "./weighing-histories.controller";

import config from "../config";
import { WeighingStatus } from "../constants";

import {
  getRecords,
  createRecord,
  updateRecord,
  deleteRecord,
  getSQLDate,
  buildSearchInfo,
  getWeighbridgeFilter,
  archiveWeighingHistory,
  setFirmAndPeriod,
  deepen,
  deleteWeighingHistories,
} from "../helpers";

const baseTable = "Tbl_WB_{FFF}_{DD}_Weighings AS Weighing";

const tables = `
  ${baseTable}
  LEFT OUTER JOIN
    Tbl_WB_VehicleEntrances AS VehicleEntrance ON VehicleEntrance.id=Weighing.vehicleEntrance 
  LEFT OUTER JOIN
    Tbl_WB_Weighbridges AS Weighbridge ON Weighbridge.id=VehicleEntrance.weighbridge    
  LEFT OUTER JOIN
    L_SHPAGENT AS Carrier ON Carrier.LOGICALREF=VehicleEntrance.carrier
  LEFT OUTER JOIN
    Tbl_WB_Drivers AS Driver ON Driver.id=VehicleEntrance.driver
  LEFT OUTER JOIN
    Tbl_WB_Vehicles AS Vehicle ON Vehicle.id=VehicleEntrance.vehicle      
  LEFT OUTER JOIN
    Tbl_WB_{FFF}_{DD}_Plans AS [Plan] ON [Plan].id=Weighing.[plan]       
  LEFT OUTER JOIN
    LG_{FFF}_CLCARD AS Client ON Client.LOGICALREF=[Plan].client 
  LEFT OUTER JOIN
    (
      SELECT
        ORF.DOCODE AS docNr,
        planOrder.[plan]
      FROM
        LG_{FFF}_{DD}_ORFICHE AS ORF,
        LG_{FFF}_{DD}_ORFLINE AS ORL,
        Tbl_WB_{FFF}_{DD}_PlanOrders AS planOrder
      WHERE
        ORF.LOGICALREF=ORL.ORDFICHEREF AND
        ORL.LOGICALREF=planOrder.[order] AND        
        planOrder.id IN (
          SELECT
            MAX(id)
          FROM
            Tbl_WB_{FFF}_{DD}_PlanOrders            
          WHERE
          [plan]=planOrder.[plan] AND
          (
            marked IS NULL OR
            marked=0
          ) AND (
            deleteInWeighing IS NULL OR
            deleteInWeighing=0
          )          
        )
      GROUP BY
        ORF.DOCODE,
        planOrder.[plan]
    ) AS [Order] ON [Order].[plan]=[Plan].id
`;

const baseFields = `
    Weighing.id AS id,
    Weighing.firstWeight AS firstWeight,
    Weighing.secondWeight AS secondWeight,
    Weighing.firstWeightDate AS firstWeightDate,
    Weighing.secondWeightDate AS secondWeightDate,    
    Weighing.notes AS notes,
    Weighing.dispatchNr AS dispatchNr,    
    Weighing.dispatchDate AS dispatchDate,
    ISNULL(Weighing.syncRef, 0) AS syncRef,    
    CAST(ISNULL(Weighing.isContract, 0) AS bit) AS isContract,
    ISNULL(
      Weighing.secondWeightDate,
      Weighing.firstWeightDate
    ) AS lastTransactionDate,    
    [Plan].id AS [plan.id],      
    [Plan].planNr AS [plan.planNr],    
    [Plan].planType AS [plan.planType],
    [Plan].status AS [plan.status],           
    [Plan].notes AS [plan.notes],       
    VehicleEntrance.id AS [plan.vehicleEntrance.id],   
    [Order].docNr AS docNr, 
    Client.LOGICALREF AS [plan.client.id],
    Client.CODE AS [plan.client.code],
    Client.DEFINITION_ AS [plan.client.name],  
    Weighbridge.id AS [vehicleEntrance.weighbridge.id],       
    Weighbridge.name AS [vehicleEntrance.weighbridge.name],      
    Weighbridge.phoneNr1 AS [vehicleEntrance.weighbridge.phoneNr1],       
    Weighbridge.phoneNr2 AS [vehicleEntrance.weighbridge.phoneNr2],           
    Weighbridge.address AS [vehicleEntrance.weighbridge.address],               
    ISNULL(Weighbridge.weighingTolerance, 0) AS [vehicleEntrance.weighbridge.weighingTolerance],     
    ISNULL(Weighbridge.orderTolerance, 0) AS [vehicleEntrance.weighbridge.orderTolerance],      
    Carrier.CODE AS [vehicleEntrance.carrier.code],     
    Carrier.TITLE AS [vehicleEntrance.carrier.name],        
    Vehicle.plateNr AS [vehicleEntrance.vehicle.plateNr],
    Vehicle.trailerNr AS [vehicleEntrance.vehicle.trailerNr],    
    Vehicle.capacity AS [vehicleEntrance.vehicle.capacity],     
    Driver.driverNr AS [vehicleEntrance.driver.driverNr],    
    Driver.name AS [vehicleEntrance.driver.name],  
    Driver.tckNr AS [vehicleEntrance.driver.tckNr],   
    VehicleEntrance.id AS [vehicleEntrance.id],
    VehicleEntrance.entranceDate AS [vehicleEntrance.entranceDate],    
    VehicleEntrance.status AS [vehicleEntrance.status],
    VehicleEntrance.leaveDate AS [vehicleEntrance.leaveDate]
`;

const updateTable = "Tbl_WB_{FFF}_{DD}_Weighings";

const updateFields = `
    id,
    firstWeight,
    firstWeightDate,
    secondWeight,   
    secondWeightDate, 
    notes,
    dispatchNr,    
    syncRef,
    [plan],
    vehicleEntrance,
    ISNULL(
      secondWeightDate,
      firstWeightDate
    ) AS lastTransactionDate   
  `;

const sort = {
  over: "Weighing.id desc",
  orderBy: "lastTransactionDate",
  order: "desc",
};

export function beforeUpsert() {
  return (req: Request, res: Response, next: Next) => {
    req.body["[plan]"] = req.body.plan;
    set(req, "manual", req.body.manual || false);

    delete req.body.plan;
    delete req.body.manual;

    if (req.params.id && req.body.secondWeight) {
      req.body.secondWeightDate = new Date();
      return next();
    }

    req.body.firstWeightDate = new Date();

    next();
  };
}

export function query() {
  return getRecords(baseTable, tables, baseFields, sort, (req: Request) => {
    var filter = getWeighbridgeFilter(req.user, "Weighbridge.id");

    if (req.query.q) {
      filter = `
          [plan].planNr LIKE '%${req.query.q}%' OR        
          Client.CODE LIKE '%${req.query.q}%' OR        
          Client.DEFINITION_ LIKE '%${req.query.q}%' OR        
          Carrier.TITLE LIKE '%${req.query.q}%' OR
          Weighbridge.name LIKE '%${req.query.q}%' OR           
          Vehicle.plateNr LIKE '%${req.query.q}%' OR
          Driver.name LIKE '%${req.query.q}%' OR          
          Driver.tckNr LIKE '%${req.query.q}%'             
        `;
    }

    if (req.query.searchInfo) {
      const searchInfo = JSON.parse(req.query.searchInfo);

      const searchQuery = buildSearchInfo([
        { fields: "[Plan].planNr", value: searchInfo.planNr },
        { fields: "Client.CODE,Client.DEFINITION_", value: searchInfo.client },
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

      if (searchInfo.planType) {
        filter = `
            (
              ${filter}
            ) AND (
              ${+searchInfo.planType}<=0 OR
              [Plan].planType=${searchInfo.planType}
            )
          `;
      }

      if (+searchInfo.weighingStatus) {
        if (searchInfo.weighingStatus === WeighingStatus.InWeighing) {
          filter = `
              (
                ${filter}
              ) AND ( 
                Weighing.secondWeight IS NULL OR
                Weighing.secondWeight=0
              )
            `;
        } else if (searchInfo.weighingStatus === WeighingStatus.NonDispatched) {
          filter = `
              (
                ${filter}
              ) AND ( 
                (
                  Weighing.secondWeight IS NOT NULL AND
                  Weighing.secondWeight<>0
                ) AND (
                  Weighing.syncRef IS NULL OR
                  Weighing.syncRef=0
                )
              )
            `;
        } else {
          filter = `
              (
                ${filter}
              ) AND ( 
                Weighing.syncRef IS NOT NULL AND
                Weighing.syncRef>0
              )
            `;
        }
      }

      if (+searchInfo.weighbridge) {
        filter = `
            (
              ${filter}
            ) AND ( 
              Weighbridge.id=${searchInfo.weighbridge}
            )
          `;
      }

      if (searchInfo.item) {
        filter = `
            (
              ${filter}
            ) AND (      
              Weighing.[plan] IN (
                SELECT
                  [plan]
                FROM
                  Tbl_WB_{FFF}_{DD}_PlanOrders AS PlanOrder
                WHERE
                  [plan]=Weighing.[plan] AND
                  [order] IN (
                    SELECT
                      OLN.LOGICALREF
                    FROM
                      LG_{FFF}_ITEMS AS ITM,
                      LG_{FFF}_{DD}_ORFLINE AS OLN
                    WHERE
                      OLN.LOGICALREF=PlanOrder.[order] AND
                      ITM.LOGICALREF=OLN.STOCKREF AND (
                        ITM.CODE LIKE '%${searchInfo.item}%' OR
                        ITM.NAME LIKE '%${searchInfo.item}%'
                      )
                  )
              )
            )
          `;
      }

      if (searchInfo.orderNr || searchInfo.docNr) {
        filter = `
            (
              ${filter}
            ) AND (      
              Weighing.[plan] IN (
                SELECT
                  [plan]
                FROM
                  Tbl_WB_{FFF}_{DD}_PlanOrders AS PlanOrder
                WHERE
                  [plan]=Weighing.[plan] AND
                  [order] IN (
                    SELECT
                      OLN.LOGICALREF
                    FROM
                      LG_{FFF}_{DD}_ORFLINE AS OLN
                    WHERE
                      OLN.ORDFICHEREF IN (
                        SELECT
                          LOGICALREF
                        FROM
                          LG_{FFF}_{DD}_ORFICHE AS ORF
                        WHERE
                          ORF.LOGICALREF=OLN.ORDFICHEREF AND
                          (
                            (
                              '${searchInfo.orderNr}'<>'' AND
                              ORF.FICHENO LIKE '%${searchInfo.orderNr}%'
                            ) ${ searchInfo.orderNr && searchInfo.docNr ? "AND" : "OR" }
                            (
                              '${searchInfo.docNr}'<>'' AND
                              ORF.DOCODE LIKE '%${searchInfo.docNr}%'
                            )
                          )
                      )
                  )
              )
            )
          `;
      }


      if (searchInfo.beginDate) {
        filter += searchInfo.endDate
          ? `
                  AND (
                    (
                      Weighing.secondWeightDate IS NULL AND
                      CAST(Weighing.firstWeightDate AS date) BETWEEN '${getSQLDate(
                        searchInfo.beginDate
                      )}' AND '${getSQLDate(searchInfo.endDate)}'
                    ) OR (
                      CAST(VehicleEntrance.leaveDate AS date) BETWEEN '${getSQLDate(
                        searchInfo.beginDate
                      )}' AND '${getSQLDate(searchInfo.endDate)}'
                    )
                  )
                `
          : `
                  AND  (
                    (
                      Weighing.secondWeightDate IS NULL AND
                      CAST(Weighing.firstWeightDate AS date)='${getSQLDate(
                        searchInfo.beginDate
                      )}'
                    ) OR
                    CAST(VehicleEntrance.leaveDate AS date)='${getSQLDate(
                      searchInfo.beginDate
                    )}'
                  )
                `;
      }
    }

    return filter;
  });
}

export function detail() {
  return async (req: Request, res: Response, next: Next) => {
    try {
      const filterStr = setFirmAndPeriod(req, `Weighing.id='${req.params.id}'`);
      const tablesStr = setFirmAndPeriod(req, tables);

      const result = await config.sql.query(`
        SELECT
          ${baseFields}
        FROM
          ${tablesStr}
        WHERE
          ${filterStr}
      `);

      if (!result.recordset.length) {
        return next(new restifyErrors.NotFoundError());
      }

      const recordset = transform(
        result.recordset,
        (records: any[], value: any) => {
          if (!req.user.canSeePrices) {
            delete value["price"];
          }

          records.push(deepen(value));
          return records;
        },
        []
      );

      const weighing = recordset[0];
      weighing.histories = await getWeighingHistories(req, weighing.id);

      res.setHeader("X-Total-Count", 1);
      res.json(weighing);
    } catch (error) {
      next(new restifyErrors.InternalServerError(error));
    }
  };
}

export function insert() {
  return createRecord(
    updateTable,
    updateFields,
    "[plan]",
    updatePlanAndVehicleEntranceStatus("Weighings")
  );
}

function beforeUpdate() {
  return async (req: Request, res: Response, next: Next, cb: Function) => {
    if (
      req.params.id &&
      (req.body.secondWeight || req.body.firstWeight)
    ) {
      await archiveWeighingHistory(req, +req.params.id);
    }

    updatePlanAndVehicleEntranceStatus("Weighings")(req, res, next, cb);
  };
}

export function update() {
  return updateRecord(updateTable, updateFields, beforeUpdate());
}

function beforeDelete() {
  return async (req: Request, res: Response, next: Next, cb: Function) => {
    await deleteWeighingHistories(req, +req.params.id);
    updatePlanAndVehicleEntranceStatus("Weighings", true)(req, res, next, cb);
  };
}

export function remove() {
  return deleteRecord(updateTable, beforeDelete());
}
