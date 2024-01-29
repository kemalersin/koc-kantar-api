import { map, set } from "lodash";
import moment from "moment";

import { Request, Response, Next } from "restify";
import restifyErrors from "restify-errors";

import config from "../config";
import { VehicleStatus, WeighingStatus } from "../constants";

import {
  getRecords,
  createRecord,
  updateRecord,
  deleteRecord,
  getSQLDate,
  buildSearchInfo,
  getWeighbridgeFilter,
  setFirmAndPeriod,
} from "../helpers";

const baseTable = "Tbl_WB_ExternalWeighings AS Weighing";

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
`;

const baseFields = `
    Weighing.id AS id,
    Weighing.weighingNr AS weighingNr,
    Weighing.client AS client,      
    Weighing.item AS item,    
    Weighing.amount AS amount,    
    Weighing.firstWeight AS firstWeight,
    Weighing.secondWeight AS secondWeight,
    Weighing.firstWeightDate AS firstWeightDate,
    Weighing.secondWeightDate AS secondWeightDate,           
    Weighing.notes AS notes,  
    ISNULL(
      Weighing.secondWeightDate,
      Weighing.firstWeightDate
    ) AS lastTransactionDate,     
    Weighbridge.id AS [vehicleEntrance.weighbridge.id],       
    Weighbridge.name AS [vehicleEntrance.weighbridge.name],  
    Weighbridge.phoneNr1 AS [vehicleEntrance.weighbridge.phoneNr1],       
    Weighbridge.phoneNr2 AS [vehicleEntrance.weighbridge.phoneNr2],           
    Weighbridge.address AS [vehicleEntrance.weighbridge.address],         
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

const updateTable = "Tbl_WB_ExternalWeighings";

const updateFields = `
    id,
    weighingNr,
    client,    
    item,
    amount,
    firstWeight,
    firstWeightDate,
    secondWeight,   
    secondWeightDate, 
    notes,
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

async function createWeighingNr(req: Request) {
  const prefix = moment().format("YYMDDHH");

  const weighing = (
    await config.sql.query(
      setFirmAndPeriod(
        req, 
        `
          SELECT
            TOP 1 CAST(REPLACE(weighingNr, '${prefix}', '') AS int) + 1 AS NR
          FROM
            Tbl_WB_ExternalWeighings
          WHERE
            weighingNr LIKE '${prefix}___'  
          ORDER BY
          weighingNr DESC
        `
      )
    )
  ).recordset[0];

  return `${prefix}${weighing ? ("000" + weighing.NR).slice(-3) : "001"}`;
}

function updateVehicleEntranceStatus() {
  return async (req: Request, res: Response, next: Next, cb: Function) => {
    const id = req.params.id || 0;
    const vehicleEntrance = req.body?.vehicleEntrance || 0;

    if (id) {
      await config.sql.query(
        setFirmAndPeriod(
          req,
          `
          UPDATE
            Tbl_WB_VehicleEntrances
          SET
            [status]=${VehicleStatus.Pending}
          WHERE
            id=(
              SELECT
                vehicleEntrance
              FROM
                Tbl_WB_ExternalWeighings
              WHERE
                id=${id}
            )
        `
        )
      );
    }

    if (vehicleEntrance) {
      await config.sql.query(
        `
        UPDATE
          Tbl_WB_VehicleEntrances
        SET
          [status]=${VehicleStatus.Used},
          approveDate=GETDATE(),
          leaveDate=(
            CASE
              WHEN ${req.body.secondWeight}=0 THEN NULL
              ELSE
                CASE
                  WHEN ISNULL(hold, 0)=1 THEN NULL                    
                  WHEN DATEDIFF(n, leaveDate, GETDATE())>60 THEN leaveDate
                  ELSE
                    GETDATE()
                  END
              END
          )
        WHERE
          id=${vehicleEntrance}      
      `
      );
    }

    cb(req, res, next);
  };
}

export function beforeUpsert() {
  return async (req: Request, res: Response, next: Next) => {
    set(req, "manual", req.body.manual || false);

    delete req.body.manual;

    if (req.params.id) {
      req.body.secondWeightDate = new Date();
      return next();
    }

    req.body.firstWeightDate = new Date();
    req.body.weighingNr = await createWeighingNr(req);

    next();
  };
}

export function query() {
  return getRecords(baseTable, tables, baseFields, sort, (req: Request) => {
    var filter = getWeighbridgeFilter(req.user, "Weighbridge.id");

    if (req.query.q) {
      filter = `      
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
        { fields: "Carrier.TITLE", value: searchInfo.carrier },
        { fields: "Vehicle.plateNr", value: searchInfo.plateNr },
        { fields: "Driver.name,Driver.tckNr", value: searchInfo.driver },
        { fields: "Weighing.client", value: searchInfo.client },        
        { fields: "Weighing.item", value: searchInfo.item },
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
        } else {
          filter = `
              (
                ${filter}
              ) AND ( 
                (
                  Weighing.secondWeight IS NOT NULL AND
                  Weighing.secondWeight<>0
                )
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
  return getRecords(
    baseTable,
    tables,
    baseFields,
    sort,
    (req: Request) => {
      return `Weighing.id='${req.params.id}'`;
    },
    true
  );
}

export function insert() {
  return createRecord(
    updateTable,
    updateFields,
    "weighingNr",
    updateVehicleEntranceStatus()
  );
}

export function update() {
  return updateRecord(updateTable, updateFields, updateVehicleEntranceStatus());
}

export function remove() {
  return deleteRecord(updateTable, updateVehicleEntranceStatus());
}

export function clients() {
  return (req: Request, res: Response, next: Next) => {
    config.sql
      .query(
        `
        SELECT
          DISTINCT TOP 10 client
        FROM
          Tbl_WB_ExternalWeighings
        WHERE
          client LIKE '%${req.query.q}%'
      `
      )
      .then((result: any) => {
        res.send(map(result.recordset, (record: any) => record.client))
      })
      .catch((error: Error) =>
        next(new restifyErrors.InternalServerError(error))
      );
  };
}

export function items() {
  return (req: Request, res: Response, next: Next) => {
    config.sql
      .query(
        `
        SELECT
          DISTINCT TOP 10 item
        FROM
          Tbl_WB_ExternalWeighings
        WHERE
          item LIKE '%${req.query.q}%'
      `
      )
      .then((result: any) => {
        res.send(map(result.recordset, (record: any) => record.item))
      })
      .catch((error: Error) =>
        next(new restifyErrors.InternalServerError(error))
      );
  };
}
