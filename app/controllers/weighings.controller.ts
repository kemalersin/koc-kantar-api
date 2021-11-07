import { Request, Response, Next } from "restify";

import { updatePlanAndVehicleEntranceStatus } from "./plans.controller";

import {
  getRecords,
  createRecord,
  updateRecord,
  deleteRecord,
} from "../helpers";

const baseTable = "Tbl_WB_Weighings AS Weighing";

const tables = `
  ${baseTable}
  LEFT OUTER JOIN
    Tbl_WB_VehicleEntrances AS VehicleEntrance ON VehicleEntrance.id=Weighing.vehicleEntrance 
  LEFT OUTER JOIN
    Tbl_WB_Weighbridges AS Weighbridge ON Weighbridge.id=VehicleEntrance.weighbridge     
  LEFT OUTER JOIN
    Tbl_WB_Weighbridges AS SecondWeighbridge ON SecondWeighbridge.id=Weighing.secondWeighbridge      
  LEFT OUTER JOIN
    L_SHPAGENT AS Carrier ON Carrier.LOGICALREF=VehicleEntrance.carrier
  LEFT OUTER JOIN
    Tbl_WB_Drivers AS Driver ON Driver.id=VehicleEntrance.driver
  LEFT OUTER JOIN
    Tbl_WB_Vehicles AS Vehicle ON Vehicle.id=VehicleEntrance.vehicle      
  LEFT OUTER JOIN
    Tbl_WB_Plans AS [Plan] ON [Plan].id=Weighing.[plan]   
  LEFT OUTER JOIN
    LG_{FFF}_CLCARD AS Client ON Client.LOGICALREF=[Plan].client 
`;

const baseFields = `
    Weighing.id AS id,
    Weighing.firstWeight AS firstWeight,
    Weighing.secondWeight AS secondWeight,
    Weighing.notes AS notes,
    Weighing.syncRef AS syncRef,    
    ISNULL(
      Weighing.secondWeightDate,
      Weighing.firstWeightDate
    ) AS lastTransactionDate,    
    [Plan].id AS [plan.id],      
    [Plan].planNr AS [plan.planNr],    
    [Plan].planType AS [plan.planType],
    [Plan].status AS [plan.status],           
    [Plan].notes AS [plan.notes],        
    Client.LOGICALREF AS [plan.client.id],
    Client.CODE AS [plan.client.code],
    Client.DEFINITION_ AS [plan.client.name],  
    Weighbridge.id AS [vehicleEntrance.weighbridge.id],       
    Weighbridge.name AS [vehicleEntrance.weighbridge.name],  
    ISNULL(Weighbridge.tolerance, 0) AS [vehicleEntrance.weighbridge.tolerance],      
    SecondWeighbridge.id AS [secondWeighbridge.id],       
    SecondWeighbridge.name AS [secondWeighbridge.name],        
    Carrier.CODE AS [vehicleEntrance.carrier.code],     
    Carrier.TITLE AS [vehicleEntrance.carrier.name],        
    Vehicle.plateNr AS [vehicleEntrance.vehicle.plateNr],
    Vehicle.capacity AS [vehicleEntrance.vehicle.capacity],     
    Driver.driverNr AS [vehicleEntrance.driver.driverNr],    
    Driver.name AS [vehicleEntrance.driver.name],  
    Driver.tckNr AS [vehicleEntrance.driver.tckNr],   
    VehicleEntrance.id AS [vehicleEntrance.id],
    VehicleEntrance.entranceDate AS [vehicleEntrance.entranceDate],    
    VehicleEntrance.status AS [vehicleEntrance.status]
`;

const updateTable = "Tbl_WB_Weighings";

const updateFields = `
    id,
    firstWeight,
    firstWeightDate,
    secondWeighbridge,
    secondWeight,   
    secondWeightDate, 
    notes,
    syncRef,
    [plan],
    vehicleEntrance,
    ISNULL(
      secondWeightDate,
      firstWeightDate
    ) AS lastTransactionDate   
  `;

const sort = {
  over: "Weighing.id",
  orderBy: "lastTransactionDate",
  order: "desc"
}

function updatePlan() {
  return async (req: Request, next: Next) => {

  }
}

export function beforeUpsert() {
  return (req: Request, res: Response, next: Next) => {
    req.body["[plan]"] = req.body.plan;    
    delete req.body.plan;   

    if (req.params.id) {
      req.body.secondWeightDate = new Date();
      return next();
    }
  
    req.body.firstWeightDate = new Date();  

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

      if (req.query.q) {
        filter = `
          [plan].planNr LIKE '%${req.query.q}%' OR        
          Client.CODE LIKE '%${req.query.q}%' OR        
          Client.DEFINITION_ LIKE '%${req.query.q}%' OR        
          Carrier.TITLE LIKE '%${req.query.q}%' OR
          Vehicle.plateNr LIKE '%${req.query.q}%' OR
          Driver.name LIKE '%${req.query.q}%' OR          
          Driver.tckNr LIKE '%${req.query.q}%'             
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
      return `Weighing.id='${req.params.id}'`;
    },
    true
  );
}

export function insert() {
  return createRecord(updateTable, updateFields, "[plan]", updatePlanAndVehicleEntranceStatus("Weighings"));
}

export function update() {
  return updateRecord(updateTable, updateFields, updatePlanAndVehicleEntranceStatus("Weighings"));
}

export function remove() {
  return deleteRecord(updateTable, updatePlanAndVehicleEntranceStatus("Weighings"));
}