import moment from "moment";
import randomstring from "randomstring";
import { Request, Response, Next } from "restify";

import Plan from "../models/plan.model";

import { PlanStatus, VehicleStatus } from "../constants";

import config from "../config";

import {
  getRecords,
  createRecord,
  updateRecord,
  deleteRecord,
} from "../helpers";

const baseTable = "Tbl_WB_Plans AS [Plan]";

const tables = `
  ${baseTable}
  LEFT OUTER JOIN
    LG_{FFF}_CLCARD AS Client ON Client.LOGICALREF=[Plan].client
  LEFT OUTER JOIN
    Tbl_WB_VehicleEntrances AS VehicleEntrance ON VehicleEntrance.id=[Plan].vehicleEntrance 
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
    [Plan].id AS id,
    [Plan].planNr AS planNr,    
    [Plan].planType AS planType,
    [Plan].status AS status,       
    [Plan].notes AS notes, 
    Client.LOGICALREF AS [client.id],
    Client.CODE AS [client.code],
    Client.DEFINITION_ AS [client.name],  
    Weighbridge.id AS [vehicleEntrance.weighbridge.id],       
    Weighbridge.name AS [vehicleEntrance.weighbridge.name],     
    Carrier.CODE AS [vehicleEntrance.carrier.code],     
    Carrier.TITLE AS [vehicleEntrance.carrier.name],        
    Vehicle.plateNr AS [vehicleEntrance.vehicle.plateNr],
    Vehicle.capacity AS [vehicleEntrance.vehicle.capacity],     
    Driver.driverNr AS [vehicleEntrance.driver.driverNr],    
    Driver.name AS [vehicleEntrance.driver.name],  
    Driver.tckNr AS [vehicleEntrance.driver.tckNr],   
    VehicleEntrance.id AS [vehicleEntrance.id],
    VehicleEntrance.entranceDate AS [vehicleEntrance.entranceDate],    
    VehicleEntrance.status AS [vehicleEntrance.status],
    (
      CASE [Plan].status
        WHEN 1 THEN [Plan].planDate
        WHEN 2 THEN [Plan].approveDate
      END
    ) AS lastTransactionDate
`;

const updateTable = "Tbl_WB_Plans";

const updateFields = `
    id,
    planType,
    planNr,
    status,
    planDate,
    approveDate,
    client,
    vehicleEntrance,
    notes,
    (
      CASE status
        WHEN 1 THEN planDate
        WHEN 2 THEN approveDate
      END
    ) AS lastTransactionDate    
  `;

const sort = {
  over: "[Plan].id",
  orderBy: "lastTransactionDate",
  order: "desc"
}

async function updateVehicleEntrance(req: Request, next: Next, cb: Function) {
  const id = req.params.id || 0;
  const vehicleEntrance = req.body?.vehicleEntrance || 0;

  await config.sql.query(
    `
      UPDATE
        Tbl_WB_VehicleEntrances
      SET
        status=${VehicleStatus.Pending}
      WHERE
        id=(
          SELECT
            vehicleEntrance
          FROM
            Tbl_WB_Plans
          WHERE
            id=${id}
        )
    `
  );

  config.sql.query(
    `
      UPDATE
        Tbl_WB_VehicleEntrances
      SET
        status=${VehicleStatus.Used}
      WHERE
        id=${vehicleEntrance}      
    `
  );

  cb();
}

export function beforeUpsert() {
  return (req: Request, res: Response, next: Next) => {
    if (req.params.id) {
      if (req.body.status == PlanStatus.Approved) {
        req.body.approveDate = new Date();
      }

      return next();
    }

    req.body.status = PlanStatus.Pending;
    req.body.planDate = new Date();

    req.body.planNr = moment().format("YYMMDD-HHmm-") +
      randomstring.generate({
        length: 3,
        charset: "alphanumeric",
        capitalization: "uppercase"
      });

    next();
  }
}

export function query() {
  return getRecords(
    baseTable,
    tables,
    baseFields,
    sort,
    (req: Request) => {
      var filter;

      if (req.query.status) {
        filter = `[Plan].status=${req.query.status}`;
      }

      if (req.query.q) {
        filter = `
            ${filter} AND (
              [Plan].planNr LIKE '%${req.query.q}%' OR        
              Client.CODE LIKE '%${req.query.q}%' OR        
              Client.DEFINITION_ LIKE '%${req.query.q}%' OR        
              Carrier.TITLE LIKE '%${req.query.q}%' OR
              Vehicle.plateNr LIKE '%${req.query.q}%' OR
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
    sort,
    (req: Request) => {
      return `[Plan].id='${req.params.id}'`;
    },
    true
  );
}

export function insert() {
  return createRecord(updateTable, updateFields, "planNr", updateVehicleEntrance);
}

export function update() {
  return updateRecord(updateTable, updateFields, updateVehicleEntrance);
}

export function remove() {
  return deleteRecord(updateTable, updateVehicleEntrance);
}