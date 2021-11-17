import { Request, Response, Next } from "restify";

import {
  getRecords,
  createRecord,
  updateRecord,
  deleteRecord,
} from "../helpers";

import { VehicleStatus } from "../constants";

import app from "../app";
import config from "../config";

const baseTable = "Tbl_WB_VehicleEntrances AS VehicleEntrance";

const tablesByEntrance = `
  ${baseTable},
  L_SHPAGENT AS Carrier,
  Tbl_WB_Vehicles AS Vehicle,
  Tbl_WB_Drivers AS Driver,
  Tbl_WB_Weighbridges AS Weighbridge
`;

const tablesByDriver = `
  Tbl_WB_Drivers AS Driver
    LEFT OUTER JOIN ${baseTable} ON VehicleEntrance.driver=Driver.id
    LEFT OUTER JOIN L_SHPAGENT AS Carrier ON Carrier.LOGICALREF=VehicleEntrance.carrier
    LEFT OUTER JOIN Tbl_WB_Vehicles AS Vehicle ON Vehicle.id=VehicleEntrance.vehicle
    LEFT OUTER JOIN Tbl_WB_Weighbridges AS Weighbridge ON Weighbridge.id=VehicleEntrance.weighbridge
`;

const tablesByVehicle = `
  Tbl_WB_Vehicles AS Vehicle
    LEFT OUTER JOIN ${baseTable} ON VehicleEntrance.vehicle=Vehicle.id
    LEFT OUTER JOIN L_SHPAGENT AS Carrier ON Carrier.LOGICALREF=VehicleEntrance.carrier
    LEFT OUTER JOIN Tbl_WB_Drivers AS Driver ON Driver.id=VehicleEntrance.driver
    LEFT OUTER JOIN Tbl_WB_Weighbridges AS Weighbridge ON Weighbridge.id=VehicleEntrance.weighbridge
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

async function emit(req: Request, next: Next, cb: Function) {
  const status = req.body.status;

  var vehicleEntrance,
    lastTransactionDate,
    weighbridge,
    driver,
    vehicle,
    carrier;

  if (req.params.id) {
    vehicleEntrance = (
      await config.sql.query(
        `
        SELECT                    
          weighbridges.name AS weighbridge,
          drivers.name AS driver,
          vehicles.plateNr AS vehicle,
          carriers.name AS carrier,
          (
            CASE STATUS
              WHEN ${VehicleStatus.Pending} THEN entrances.entranceDate
              ELSE entrances.approveDate
            END
          ) AS lastTransactionDate
        FROM
          Tbl_WB_VehicleEntrances AS entrances,
          Tbl_WB_Weighbridges AS weighbridges,
          Tbl_WB_Drivers AS drivers,
          Tbl_WB_Vehicles AS vehicles,
          L_SHPAGENT AS carriers
        WHERE
          entrances.id=${req.params.id} AND
          weighbridges.id=entrances.weighbridge AND
          drivers.id=entrances.driver AND
          vehicles.id=entrances.vehicle AND
          carriers.LOGICALREF=entrances.carrier
      `
      )
    ).recordset[0];

    weighbridge = vehicleEntrance.weighbridge;
    driver = vehicleEntrance.driver;
    vehicle = vehicleEntrance.vehicle;
    carrier = vehicleEntrance.carrier;

    lastTransactionDate = vehicleEntrance.lastTransactionDate;
  } else {
    lastTransactionDate = req.body.entranceDate;

    weighbridge = (
      await config.sql.query(
        `
          SELECT
            name
          FROM
            Tbl_WB_Weighbridges
          WHERE
            id=${req.body.weighbridge}
        `
      )
    ).recordset[0].name;

    driver = (
      await config.sql.query(
        `
          SELECT
            name
          FROM
            Tbl_WB_Drivers
          WHERE
            id=${req.body.driver}
        `
      )
    ).recordset[0].name;

    vehicle = (
      await config.sql.query(
        `
          SELECT
            plateNr
          FROM
            Tbl_WB_Vehicles
          WHERE
            id=${req.body.vehicle}
        `
      )
    ).recordset[0].plateNr;
    carrier = (
      await config.sql.query(
        `
          SELECT
            TITLE AS name
          FROM
            L_SHPAGENT
          WHERE
            LOGICALREF=${req.body.carrier}
        `
      )
    ).recordset[0].name;
  }

  if (
    !vehicleEntrance ||
    !(
      vehicleEntrance.status === status ||
      vehicleEntrance.status === VehicleStatus.Used
    )
  ) {
    app.io.sockets
      .in("admin")
      .in("planner")
      .in("weigher")
      .emit("vehicleEntrance", {
        user: req.user.username,
        status,
        lastTransactionDate,
        weighbridge,
        driver,
        vehicle,
        carrier,
      });
  }

  cb();
}

export function query() {
  return getRecords(baseTable, tablesByEntrance, baseFields, sort, (req: Request) => {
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
  });
}

export function detail() {
  return getRecords(
    baseTable,
    tablesByEntrance,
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
  };
}

export function getByDriver() {
  return getRecords(
    baseTable,
    tablesByDriver,
    baseFields,
    sort,
    (req: Request) => {
      return `Driver.${req.query.field}='${req.query.value}'`;
    },
    true
  );
}

export function getByVehicle() {
  return getRecords(
    baseTable,
    tablesByVehicle,
    baseFields,
    { over: "VehicleEntrance.id", orderBy: "lastTransactionDate" },
    (req: Request) => {
      return `Vehicle.${req.query.field}='${req.query.value}'`;
    },
    true
  );
}

export function insert() {
  return createRecord(updateTable, updateFields, "entranceDate", emit);
}

export function update() {
  return updateRecord(updateTable, updateFields, emit);
}

export function remove() {
  return deleteRecord(updateTable);
}
