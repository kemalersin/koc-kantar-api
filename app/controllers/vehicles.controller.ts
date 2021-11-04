import { createRecord, updateRecord } from "../helpers";

const baseTable = "Tbl_WB_Vehicles";
const baseFields = "id,plateNr,licenseNr,trailerNr,capacity";

export function insert() {
  return createRecord(baseTable, baseFields, "plateNr");
}

export function update() {
  return updateRecord(baseTable, baseFields);
}