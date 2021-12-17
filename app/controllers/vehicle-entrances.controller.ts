import { Request, Response, Next } from "restify";

import {
  getRecords,
  createRecord,
  updateRecord,
  deleteRecord,
  getSQLDate,
  buildSearchInfo,
  getWeighbridgeFilter,
} from "../helpers";

import { VehicleStatus } from "../constants";

import app from "../app";
import config from "../config";
import { forEach } from "lodash";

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
    Driver.isForeign AS [driver.isForeign],
    Driver.phoneNr AS [driver.phoneNr],    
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

const sort = {
  over: "VehicleEntrance.approveDate",
  orderBy: "lastTransactionDate",
};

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
  return getRecords(
    baseTable,
    tablesByEntrance,
    baseFields,
    sort,
    (req: Request) => {
      var filter = `${condition} AND (
        ${getWeighbridgeFilter(req.user, "Weighbridge.id")}
      )`;

      if (req.query.notUsed === "true") {
        filter = `
          ${filter} AND VehicleEntrance.[status]<>3
        `;
      }

      if (req.query.q) {
        filter = `
            ${filter} AND (
                Carrier.TITLE LIKE '%${req.query.q}%' OR
                Vehicle.plateNr LIKE '%${req.query.q}%' OR
                Weighbridge.name LIKE '%${req.query.q}%' OR                 
                Driver.name LIKE '%${req.query.q}%' OR          
                Driver.tckNr LIKE '%${req.query.q}%' OR     
                Driver.phoneNr LIKE '%${req.query.q}%'                
            )
        `;
      }

      if (req.query.searchInfo) {
        const searchInfo = JSON.parse(req.query.searchInfo);

        const searchQuery = buildSearchInfo([
          { fields: "Carrier.TITLE", value: searchInfo.carrier },
          { fields: "Vehicle.plateNr", value: searchInfo.plateNr },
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

        if (searchInfo.driver) {
          filter = isNaN(searchInfo.driver)
            ? `
            (
              ${filter}
            ) AND 
            driver.name LIKE '%${searchInfo.driver}%'          
          `
            : `
            (
              ${filter}
            ) AND (
              CAST(Driver.driverNr AS bigint)=${searchInfo.driver} OR
              CAST(Driver.tckNr AS bigint)=${searchInfo.driver} OR
              CAST(Driver.phoneNr AS varchar(30)) LIKE '%${searchInfo.driver}%'
            )
          `;
        }

        if (+searchInfo.vehicleStatus) {
          if (+searchInfo.vehicleStatus === 101) {
            filter = `
              (
                ${filter}
              ) AND
                VehicleEntrance.id IN ( 
                  SELECT
                    vehicleEntrance
                  FROM
                    Tbl_WB_{FFF}_{DD}_Weighings
                  WHERE
                    vehicleEntrance=VehicleEntrance.id AND
                    secondWeight IS NULL OR
                    secondWeight=0
                )
            `;
          } else {
            filter = `
            (
              ${filter}
            ) AND
            VehicleEntrance.status=${searchInfo.vehicleStatus}
          `;
          }
        }

        if (+searchInfo.weighbridge) {
          filter = `
          (
            ${filter}
          ) AND
            Weighbridge.id=${searchInfo.weighbridge}
        `;
        }

        if (searchInfo.beginDate) {
          filter += searchInfo.endDate
            ? `
                  AND (
                    (
                      CAST(VehicleEntrance.entranceDate AS date) BETWEEN '${getSQLDate(
                        searchInfo.beginDate
                      )}' AND '${getSQLDate(searchInfo.endDate)}'
                    ) OR (
                      CAST(VehicleEntrance.approveDate AS date) BETWEEN '${getSQLDate(
                        searchInfo.beginDate
                      )}' AND '${getSQLDate(searchInfo.endDate)}'
                    )
                  )
                `
            : `
                  AND  (
                    CAST(VehicleEntrance.entranceDate AS date)='${getSQLDate(
                      searchInfo.beginDate
                    )}' OR
                    CAST(VehicleEntrance.approveDate AS date)='${getSQLDate(
                      searchInfo.beginDate
                    )}'
                  )
                `;
        }
      }

      return filter;
    }
  );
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
