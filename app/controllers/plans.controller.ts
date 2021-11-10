import moment from "moment";
import randomstring from "randomstring";
import { Request, Response, Next } from "restify";

import { PlanStatus, VehicleStatus } from "../constants";

import config from "../config";

import {
  getRecords,
  createRecord,
  updateRecord,
  deleteRecord,
  setFirmAndPeriod
} from "../helpers";

const baseTable = "Tbl_WB_{FFF}_{DD}_Plans AS [Plan]";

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
        ELSE [Plan].approveDate
      END
    ) AS lastTransactionDate
`;

const updateTable = "Tbl_WB_{FFF}_{DD}_Plans";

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

export function updatePlanAndVehicleEntranceStatus(tableName: string = "Plans") {
  return async (req: Request, next: Next, cb: Function) => {
    const id = req.params.id || 0;
    const vehicleEntrance = req.body?.vehicleEntrance || 0;

    const planCondition = tableName === "Plans" ? "1=1" : setFirmAndPeriod(`
      id<>(
        SELECT
          ISNULL(vehicleEntrance, 0)  
        FROM
          Tbl_WB_{FFF}_{DD}_Plans
        WHERE
          id=(
            SELECT
              [plan]
            FROM
              Tbl_WB_{FFF}_{DD}_Weighings
            WHERE
              id=${id}
          )
      )
    `);

    await config.sql.query(
      setFirmAndPeriod(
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
                Tbl_WB_{FFF}_{DD}_${tableName}
              WHERE
                id=${id}
            ) AND
            ${planCondition}
        `
      )
    );

    await config.sql.query(
      `
        UPDATE
          Tbl_WB_VehicleEntrances
        SET
          status=${VehicleStatus.Used}
        WHERE
          id=${vehicleEntrance}      
      `
    );


    if (tableName === "Weighings") {
      await config.sql.query(
        setFirmAndPeriod(
          `
            UPDATE
              Tbl_WB_{FFF}_{DD}_Plans
            SET
              [status]=${PlanStatus.Approved},
              vehicleEntrance=Weighings.vehicleEntrance
            FROM
              Tbl_WB_{FFF}_{DD}_Plans AS Plans,
              Tbl_WB_{FFF}_{DD}_Weighings AS Weighings
            WHERE
              Weighings.id=${id} AND
              Plans.id=Weighings.[plan]
          `
        )
      );

      config.sql.query(
        setFirmAndPeriod(
          `
            UPDATE
              Tbl_WB_{FFF}_{DD}_Plans
            SET
              status=${PlanStatus.Used},
              approveDate=GETDATE()
            WHERE
              id=(
                SELECT
                  [plan]
                FROM
                  Tbl_WB_{FFF}_{DD}_Weighings
                WHERE
                  id=${id} AND
                  ${req.body ? req.body.secondWeight || 0 : 0}<>0
              )
          `
        )
      );
    }

    cb();
  }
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
      var filter = "1=1";

      if (req.query.useable === "true") {
        filter = `
          [Plan].status=${PlanStatus.Approved} AND
          [Plan].id<>ISNULL((
            SELECT
              TOP 1 [plan]
            FROM
              Tbl_WB_{FFF}_{DD}_Weighings
            WHERE
              [plan]=[Plan].id
          ), 0)
        `;
      }

      if (req.query.q) {
        filter = `
            ${filter} AND (
              [Plan].planNr LIKE '%${req.query.q}%' OR
              Client.CODE LIKE '%${req.query.q}%' OR
              Client.DEFINITION_ LIKE '%${req.query.q}%' OR
              Weighbridge.name LIKE '%${req.query.q}%' OR                 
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
  return createRecord(updateTable, updateFields, "planNr", updatePlanAndVehicleEntranceStatus());
}

export function update() {
  return updateRecord(updateTable, updateFields, updatePlanAndVehicleEntranceStatus());
}

export function remove() {
  return deleteRecord(updateTable, updatePlanAndVehicleEntranceStatus());
}