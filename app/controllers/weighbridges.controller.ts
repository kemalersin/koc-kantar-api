import { Request } from "restify";
import { getRecords, getRecord, createRecord, updateRecord, deleteRecord } from "../helpers";

const baseTable = "Tbl_WB_Weighbridges";
const baseFields = "id, name, description, ISNULL(tolerance, 0) AS tolerance, connectKey";

export function query() {
  return getRecords(
    baseTable,
    baseTable,
    baseFields,
    { over: "id", orderBy: "name" },
    (req: Request) => {
      if (req.query.q) {
        return `
          name LIKE '%${req.query.q}%' OR
          description LIKE '%${req.query.q}%'       
        `;
      }
    }
  );
}

export function detail() {
  return getRecord(baseTable, baseFields);
}

export function insert() {
  return createRecord(baseTable, baseFields, "name");
}

export function update() {
  return updateRecord(baseTable, baseFields);
}

export function remove() {
  return deleteRecord(baseTable);
}
