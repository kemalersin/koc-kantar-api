import { Request, Response, Next } from "restify";

import {
  getRecords,
  createRecord,
  updateRecord,
  deleteRecord,
} from "../helpers";

import { VehicleStatus } from "../constants";

const baseTable = "Tbl_WB_VehicleEntrances AS VehicleEntrance";

const tables = `
  ${baseTable},
  L_SHPAGENT AS Carrier,
  Tbl_WB_Vehicles AS Vehicle,
  Tbl_WB_Drivers AS Driver,
  Tbl_WB_Weighbridges AS Weighbridge
`;

const baseFields = `
    VehicleEntrance.id AS id,
    Vehicle.id AS [vehicle.id],    
    Vehicle.plateNr AS [vehicle.plateNr],
    Vehicle.licenseNr AS [vehicle.licenseNr],
    Vehicle.trailerNr AS [vehicle.trailerNr],
    Vehicle.capacity AS [vehicle.capacity],
    Driver.id AS [driver.id],      
    Driver.driverNr AS [driver.driverNr],    
    Driver.name AS [driver.name],  
    Driver.tckNr AS [driver.tckNr],
    Driver.docNr AS [driver.docNr],    
    Driver.docBeginDate AS [driver.docBeginDate],        
    Driver.docEndDate AS [driver.docEndDate],
    Driver.class AS [driver.class],
    Driver.bloodType AS [driver.bloodType],
    Driver.notes AS [driver.notes],
    Weighbridge.id AS [weighbridge.id],     
    Weighbridge.name AS [weighbridge.name],    
    Weighbridge.tolerance AS [weighbridge.tolerance],     
    Weighbridge.connectKey AS [weighbridge.connectKey],     
    ISNULL(Weighbridge.tolerance, 0) AS [weighbridge.tolerance],      
    Carrier.LOGICALREF AS [carrier.id],      
    Carrier.CODE AS [carrier.code],       
    Carrier.TITLE AS [carrier.name],    
    VehicleEntrance.entranceDate AS entranceDate,    
    VehicleEntrance.status AS status,
    VehicleEntrance.notes AS notes,
    (
      CASE VehicleEntrance.status
        WHEN 1 THEN VehicleEntrance.entranceDate
        ELSE VehicleEntrance.approveDate
      END
    ) AS lastTransactionDate
`;

const condition = `
    Carrier.LOGICALREF=VehicleEntrance.carrier AND     
    Vehicle.id=VehicleEntrance.vehicle AND         
    Driver.id=VehicleEntrance.driver AND          
    Weighbridge.id=VehicleEntrance.weighbridge    
`;

const updateTable = "Tbl_WB_VehicleEntrances";

const updateFields = `
    id,
    carrier,
    vehicle,
    driver,
    weighbridge,
    entranceDate,
    approveDate,
    status,
    notes,
    (
      CASE status
        WHEN 1 THEN entranceDate
        ELSE approveDate
      END
    ) AS lastTransactionDate    
  `;

const sort = { over: "VehicleEntrance.id", orderBy: "lastTransactionDate" };

export function query() {
  return getRecords(
    baseTable,
    tables,
    baseFields,
    sort,
    (req: Request) => {
      var filter = condition;

      if (req.query.notUsed === "true") {
        filter = `
          ${filter} AND (
            (
              SELECT
                TOP 1 id
              FROM
                Tbl_WB_{FFF}_{DD}_Plans
              WHERE
                vehicleEntrance = VehicleEntrance.id
            ) IS NULL
          )
        `;
      }

      if (req.query.q) {
        filter = `
            ${filter} AND (
                Carrier.TITLE LIKE '%${req.query.q}%' OR
                Vehicle.plateNr LIKE '%${req.query.q}%' OR
                Weighbridge.name LIKE '%${req.query.q}%' OR                 
                Driver.name LIKE '%${req.query.q}%' OR          
                Driver.tckNr LIKE '%${req.query.q}%'             
            )
        `;
      }

      return filter;
    }
  );
}

export function detail() {
  return getRecords(
    baseTable,
    tables,
    baseFields,
    { over: "VehicleEntrance.id", orderBy: "id" },
    (req: Request) => {
      return `${condition} AND VehicleEntrance.id='${req.params.id}'`;
    },
    true
  );
}

export function init() {
  return (req: Request, res: Response, next: Next) => {
    if (req.params.id && req.body.status == VehicleStatus.Approved) {
      req.body.approveDate = new Date();
    }

    next();
  }
}

export function getByDriver() {
  return getRecords(
    baseTable,
    tables,
    baseFields,
    sort,
    (req: Request) => {
      return `${condition} AND Driver.${req.query.field}='${req.query.value}'`;
    },
    true
  );
}

export function getByVehicle() {
  return getRecords(
    baseTable,
    tables,
    baseFields,
    { over: "VehicleEntrance.id", orderBy: "lastTransactionDate" },
    (req: Request) => {
      return `Vehicle.${req.query.field}='${req.query.value}'`;
    },
    true
  );
}

export function insert() {
  return createRecord(updateTable, updateFields);
}

export function update() {
  return updateRecord(updateTable, updateFields);
}

export function remove() {
  return deleteRecord(updateTable);
}
