import { Request } from "restify";
import { getRecords, getRecord, createRecord, updateRecord, deleteRecord } from "../helpers";

const baseTable = "Tbl_WB_Drivers";
const baseFields = "id,driverNr,name,tckNr,docNr,docBeginDate,docEndDate,class,phoneNr,bloodType,notes";

export function query() {
  return getRecords(
    baseTable,
    baseTable,
    baseFields,
    { over: "driverNr DESC", orderBy: "name" },
    (req: Request) => {
      if (req.query.q) {
        return `
          driverNr LIKE '%${req.query.q}%' OR
          name LIKE '%${req.query.q}%' OR
          tckNr LIKE '%${req.query.q}%' OR
          dockNr LIKE '%${req.query.q}%' OR
          class LIKE '%${req.query.q}%' OR
          bloodType LIKE '%${req.query.q}%' OR
        `;
      }
    }
  );
}

export function insert() {
  return createRecord(baseTable, baseFields, "driverNr");
}

export function update() {
  return updateRecord(baseTable, baseFields);
}
